import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { DetectedFrame, PitchEngine } from '../audio/engine';
import { centsOff, inferKey, keyLabel, keyUsesFlats, midiToNoteName, MusicalKey, Notation, pc } from '../audio/music';
import { BandEvent } from '../band/api';
import { bandStore, useBand, vaultSongByKey } from '../band/bandStore';
import { JamLine, JamMode, JamState, useJam } from '../band/jam';
import { go } from '../app/sections';
import { expandForStage, Hymn } from '../hymnal/model';
import { useAuth } from '../lib/auth';
import { showDonations } from '../lib/config';
import { fmtDuration, LiveRecorder } from '../lib/recordings';
import { useSessionTracker } from '../lib/sessionTracker';
import { store, useStore } from '../lib/store';
import { keyShiftBetween } from '../lib/voice';
import { bassOf, chordToString, inferSheetKey, mapLyricsToSheet, parseSheet, SheetLine, sheetLyrics, shiftedKey, transposeShift } from '../song/chords';
import { loadSheet, sheetKeyFor, StoredSheet, Transpose } from '../song/ChordSheet';
import { librarySongs, setExtraSongs } from '../song/library';
import { buildSong, Song } from '../song/lyrics';
import { useSongFollower } from '../song/useSongFollower';

/**
 * Núcleo «en vivo» de la app: micrófono, nota, tonalidad, canción que se
 * canta, cifrado transportado, grabación y JAM. Vive por encima de todas las
 * secciones, así que sigue funcionando aunque se cambie de pantalla (la JAM
 * sigue transmitiendo y la grabación sigue corriendo).
 *
 * El micrófono ya no se abre al cargar la página: solo cuando una sección lo
 * pide (`ensureMic`) — Escenario, Práctica, la prueba de rango vocal o la JAM.
 */

/** Recordatorio de donación: como mucho una vez cada 14 días, y solo tras grabar. */
function shouldNudge(): boolean {
  if (!showDonations) return false;
  try {
    const last = Number(localStorage.getItem('lsa.nudge') || 0);
    if (Date.now() - last < 14 * 24 * 3600 * 1000) return false;
    localStorage.setItem('lsa.nudge', String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

export type MicStatus = 'idle' | 'starting' | 'active' | 'suspended' | 'error';

const HISTORY_HALF_LIFE_S = 25; // memoria de la tonalidad
const KEY_EVAL_MS = 250;
const KEY_SWITCH_EVALS = 6; // ~1.5 s de consistencia para cambiar de tono
const NOTE_HOLD_MS = 450; // la nota sigue visible tras dejar de cantar
const TRAIL_LEN = 14;

export interface TrailNote {
  id: number;
  pc: number;
}

export interface Toast {
  text: string;
  recordings?: boolean;
  donate?: boolean;
}

export function readPref<T extends string>(k: string, fallback: T): T {
  try {
    return (localStorage.getItem(k) as T) || fallback;
  } catch {
    return fallback;
  }
}
export function writePref(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* noop */
  }
}

function useLiveCore() {
  const engineRef = useRef<PitchEngine | null>(null);

  const [micWanted, setMicWanted] = useState(false);
  const [micStatus, setMicStatus] = useState<MicStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceIdState] = useState<string>(() => readPref('lsa.device', ''));
  const [deviceLabel, setDeviceLabel] = useState('');
  const [restart, setRestart] = useState(0);
  const [notation, setNotationState] = useState<Notation>(() => readPref<Notation>('lsa.notation', 'latin'));
  const setNotation = useCallback((n: Notation) => {
    setNotationState(n);
    writePref('lsa.notation', n);
  }, []);
  const setDeviceId = useCallback((id: string) => {
    setDeviceIdState(id);
    writePref('lsa.device', id);
  }, []);
  const ensureMic = useCallback(() => setMicWanted(true), []);
  const retryMic = useCallback(() => setRestart((r) => r + 1), []);

  // Estado musical
  const [level, setLevel] = useState(0);
  const [midi, setMidi] = useState<number | null>(null);
  const [freq, setFreq] = useState<number | null>(null);
  const [live, setLive] = useState(false); // ¿hay voz ahora mismo?
  const [key, setKey] = useState<MusicalKey | null>(null);
  const [keyLocked, setKeyLocked] = useState(false);
  const [trail, setTrail] = useState<TrailNote[]>([]);
  const [histogram, setHistogram] = useState<number[]>(() => new Array(12).fill(0));

  // Reconocimiento de canción + letra
  const [songCfg, setSongCfg] = useState(() => ({
    listen: readPref('lsa.listen', 'on') === 'on',
    lang: readPref('lsa.lang', 'es-MX'),
    token: readPref('lsa.audd', ''),
  }));
  const updateSongCfg = (p: Partial<typeof songCfg>) => {
    setSongCfg((c) => {
      const n = { ...c, ...p };
      writePref('lsa.listen', n.listen ? 'on' : 'off');
      writePref('lsa.lang', n.lang);
      writePref('lsa.audd', n.token);
      return n;
    });
  };
  const getStream = useCallback(() => engineRef.current?.mediaStream ?? null, []);

  // Cuenta (inicia la sincronización si hay sesión) y grabación
  const { user } = useAuth();
  const profileName = useStore((d) => d.profile.displayName);
  const [jamMode, setJamMode] = useState<JamMode>('off');
  const [jamEvent, setJamEvent] = useState<BandEvent | null>(null);
  const [setIndex, setSetIndex] = useState(0);
  const pendingShift = useRef<number | null>(null);
  const recorderRef = useRef<LiveRecorder | null>(null);
  const [recInfo, setRecInfo] = useState<{ id: string; t0: number } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const keyRef = useRef<MusicalKey | null>(null);
  const noteSink = useRef<((m: number) => void) | null>(null);
  // Solo cuenta para el rango de la canción si se está en el escenario
  // (no durante la prueba de rango vocal u otras pantallas)
  const onStage = useRef(false);
  const setOnStage = useCallback((v: boolean) => {
    onStage.current = v;
  }, []);
  // El reconocimiento por voz también usa el micrófono: solo escucha cuando ya se pidió el micrófono
  const followerCfg = useMemo(() => ({ ...songCfg, listen: songCfg.listen && micWanted }), [songCfg, micWanted]);
  const follower = useSongFollower(getStream, followerCfg);
  const { line: lyricLine, song } = follower;

  // Refs de procesamiento (no disparan renders)
  const recentMidi = useRef<number[]>([]);
  const hist = useRef<number[]>(new Array(12).fill(0));
  const lastFrameAt = useRef(performance.now());
  const lastVoicedAt = useRef(0);
  const stablePc = useRef<{ pc: number; since: number; pushed: boolean } | null>(null);
  const trailId = useRef(0);
  const keyCandidate = useRef<{ k: MusicalKey; count: number } | null>(null);
  const keyLockedRef = useRef(keyLocked);
  keyLockedRef.current = keyLocked;

  const handleFrame = useCallback((f: DetectedFrame) => {
    const now = performance.now();
    const dt = Math.min(0.2, (now - lastFrameAt.current) / 1000);
    lastFrameAt.current = now;
    setLevel((prev) => (f.level > prev ? f.level : prev * 0.85 + f.level * 0.15));

    if (f.midi === null) {
      if (now - lastVoicedAt.current > NOTE_HOLD_MS) {
        setLive(false);
        recentMidi.current = [];
      }
      return;
    }

    lastVoicedAt.current = now;
    // Mediana de las últimas 5 lecturas: elimina saltos de octava espurios
    const buf = recentMidi.current;
    buf.push(f.midi);
    if (buf.length > 5) buf.shift();
    const sorted = [...buf].sort((a, b) => a - b);
    const m = sorted[sorted.length >> 1];
    setMidi(m);
    setFreq(440 * Math.pow(2, (m - 69) / 12));
    setLive(true);
    if (onStage.current) noteSink.current?.(m);

    // Histograma con decaimiento exponencial, ponderado por duración
    const decay = Math.pow(0.5, dt / HISTORY_HALF_LIFE_S);
    const h = hist.current;
    for (let i = 0; i < 12; i++) h[i] *= decay;
    const notePc = pc(m);
    // Notas desafinadas (> 35 cents) cuentan menos: suelen ser transiciones
    h[notePc] += dt * (Math.abs(centsOff(m)) > 35 ? 0.3 : 1);

    // Rastro de notas: solo notas sostenidas > 120 ms
    const s = stablePc.current;
    if (!s || s.pc !== notePc) {
      stablePc.current = { pc: notePc, since: now, pushed: false };
    } else if (!s.pushed && now - s.since > 120) {
      s.pushed = true;
      setTrail((t) => [...t.slice(-(TRAIL_LEN - 1)), { id: trailId.current++, pc: notePc }]);
    }
  }, []);

  // Arranque / reinicio del motor de audio (solo cuando alguna sección lo pide)
  useEffect(() => {
    if (!micWanted) return;
    const engine = new PitchEngine();
    engineRef.current = engine;
    let cancelled = false;

    (async () => {
      setMicStatus('starting');
      setErrorMessage(null);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw Object.assign(new Error('Este navegador no permite acceder al micrófono (¿página sin HTTPS?)'), {
            name: 'NotSupportedError',
          });
        }
        try {
          await engine.start(handleFrame, deviceId || undefined);
        } catch (err) {
          // Si el dispositivo guardado ya no existe, reintentar con el predeterminado
          if (deviceId && (err as Error).name === 'OverconstrainedError') {
            setDeviceId('');
            return;
          }
          throw err;
        }
        if (cancelled) return;
        setDeviceLabel(engine.trackLabel);
        setMicStatus(engine.state === 'running' ? 'active' : 'suspended');
        const list = await navigator.mediaDevices.enumerateDevices();
        if (!cancelled) setDevices(list.filter((d) => d.kind === 'audioinput'));
      } catch (err) {
        if (cancelled) return;
        console.error('[LSA] mic error:', err);
        const name = (err as Error)?.name ?? 'Error';
        const msg =
          name === 'NotAllowedError'
            ? 'Permiso de micrófono denegado. Haz clic en el icono del candado/micrófono de la barra de direcciones y permite el acceso.'
            : name === 'NotFoundError'
              ? 'No se encontró ningún micrófono conectado.'
              : name === 'NotReadableError'
                ? 'El micrófono está siendo usado por otra aplicación.'
                : `${name}: ${(err as Error)?.message ?? 'desconocido'}`;
        setErrorMessage(msg);
        setMicStatus('error');
      }
    })();

    return () => {
      cancelled = true;
      void engine.stop();
    };
  }, [micWanted, deviceId, restart, handleFrame, setDeviceId]);

  // Evaluación periódica de la tonalidad (con histéresis)
  useEffect(() => {
    const id = window.setInterval(() => {
      setHistogram([...hist.current]);
      if (keyLockedRef.current) return;
      const k = inferKey(hist.current);
      if (!k) return;
      setKey((current) => {
        if (!current) return k;
        if (k.root === current.root && k.scale === current.scale) {
          keyCandidate.current = null;
          return { ...current, confidence: k.confidence };
        }
        const c = keyCandidate.current;
        if (c && c.k.root === k.root && c.k.scale === k.scale) {
          c.count++;
          if (c.count >= KEY_SWITCH_EVALS) {
            keyCandidate.current = null;
            return k;
          }
        } else {
          keyCandidate.current = { k, count: 1 };
        }
        return current;
      });
    }, KEY_EVAL_MS);
    return () => window.clearInterval(id);
  }, []);

  // Mantener la pantalla encendida mientras el micrófono está activo
  useEffect(() => {
    if (micStatus !== 'active') return;
    let lock: WakeLockSentinel | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<WakeLockSentinel> } };
    nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => undefined);
    return () => {
      void lock?.release();
    };
  }, [micStatus]);

  const resumeAudio = async () => {
    await engineRef.current?.resume();
    if (engineRef.current?.state === 'running') setMicStatus('active');
  };

  const [sheetStored, setSheetStored] = useState<StoredSheet | null>(null);
  const [editingSheet, setEditingSheet] = useState(false);
  const [manualShift, setManualShift] = useState<number | null>(null);

  const resetSession = () => {
    hist.current = new Array(12).fill(0);
    setHistogram(new Array(12).fill(0));
    setKey(null);
    setKeyLocked(false);
    setTrail([]);
    keyCandidate.current = null;
  };

  // ── Cifrado original + transposición al tono cantado ──────────────────────
  const songId = song?.id;
  // El cifrado de la bóveda de la banda tiene prioridad sobre el personal
  const sheetFromVault = (title: string): StoredSheet | null => {
    const v = vaultSongByKey(sheetKeyFor(title));
    return v?.sheet ? { text: v.sheet, key: v.orig_key, title: v.title, artist: v.artist, updated: Date.parse(v.updated_at) } : null;
  };
  useEffect(() => {
    setSheetStored(song ? sheetFromVault(song.title) ?? loadSheet(song.title) : null);
    // Si se eligió desde la lista del servicio, usar el tono acordado
    setManualShift(pendingShift.current);
    pendingShift.current = null;
    if (song) {
      // Medley: la canción nueva puede ir en otro tono → olvidar casi todo el anterior
      hist.current = hist.current.map((v) => v * 0.2);
      keyCandidate.current = null;
      setKeyLocked(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songId]);
  const sheetLines = useMemo(() => (sheetStored ? parseSheet(sheetStored.text) : null), [sheetStored]);
  const origKey = useMemo<MusicalKey | null>(
    () => (sheetStored?.key ? { ...sheetStored.key, confidence: 1 } : sheetLines ? inferSheetKey(sheetLines) : null),
    [sheetStored, sheetLines],
  );
  const autoShift = origKey && key ? transposeShift(origKey, key) : 0;
  const shift = manualShift ?? autoShift;
  const targetKey = origKey ? shiftedKey(origKey, shift) : null;
  const tp: Transpose = { shift, notation, flats: keyUsesFlats(targetKey) };
  const lyricMap = useMemo(
    () => (song && sheetLines ? mapLyricsToSheet(song.lines.map((l) => l.tokens), sheetLines) : null),
    [song, sheetLines],
  );
  const sheetFor =
    lyricMap && sheetLines ? (i: number) => (lyricMap[i] !== undefined && lyricMap[i] >= 0 ? sheetLines[lyricMap[i]] : null) : undefined;
  const lineSheet = sheetFor && lyricLine >= 0 ? sheetFor(lyricLine) : null;
  const shiftLabel = shift === 0 ? 'mismo tono' : `${shift > 0 ? '+' : '−'}${Math.abs(shift)} semitono${Math.abs(shift) === 1 ? '' : 's'}`;

  // ── Modo banda: bóveda, servicios y JAM en vivo ───────────────────────────
  const userId = user?.id ?? null;
  useEffect(() => {
    void bandStore.setUser(userId);
  }, [userId]);
  const bandId = useBand((s) => s.activeId);
  const vaultSongs = useBand((s) => s.songs);
  const bandMembers = useBand((s) => s.members);
  // Si alguien de la banda edita el cifrado de la canción actual, se actualiza al instante
  useEffect(() => {
    if (song) {
      const v = sheetFromVault(song.title);
      if (v) setSheetStored(v);
    }
    // Las canciones de la bóveda también se reconocen por voz (aunque no estén en internet)
    setExtraSongs(
      vaultSongs
        .map((v) => buildSong({ id: `band:${v.id}`, title: v.title, artist: v.artist, source: 'banda' }, null, sheetLyrics(v.sheet)))
        .filter((s): s is Song => s !== null),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultSongs]);

  const me = bandMembers.find((m) => m.user_id === userId) ?? null;
  const [jamRole, setJamRoleState] = useState<string>(() => readPref('lsa.jamRole', ''));
  const setJamRole = (r: string) => {
    setJamRoleState(r);
    writePref('lsa.jamRole', r);
  };
  const effectiveRole = jamRole || me?.role || 'voz';
  const jamMe = useMemo(
    () => (userId ? { userId, name: me?.display_name || profileName || 'Integrante', role: jamMode === 'host' ? me?.role ?? 'voz' : effectiveRole } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, me?.display_name, me?.role, profileName, jamMode, effectiveRole],
  );
  const jam = useJam({ bandId, mode: jamMode, me: jamMe });

  // Lista del servicio en la JAM: elegir canción a mano (si el reconocimiento no la agarra)
  const pickSetlistSong = (i: number, ev: BandEvent | null = jamEvent) => {
    if (!ev) return;
    const it = ev.items[i];
    const v = vaultSongs.find((s) => s.id === it?.songId);
    if (!it || !v) return;
    setSetIndex(i);
    const lib = librarySongs().find((s) => sheetKeyFor(s.title) === v.song_key && s.synced);
    const built = lib ?? buildSong({ id: `band:${v.id}`, title: v.title, artist: v.artist, source: 'banda' }, null, sheetLyrics(v.sheet));
    const orig =
      v.orig_key ??
      (() => {
        const k = inferSheetKey(parseSheet(v.sheet));
        return k ? { root: k.root, scale: k.scale } : null;
      })();
    pendingShift.current = it.key && orig ? keyShiftBetween(orig, it.key) : null;
    if (built) follower.chooseSong(built);
  };

  /** Dirigir la JAM desde este dispositivo (con o sin la lista de un servicio). */
  const hostJam = (ev: BandEvent | null) => {
    setJamEvent(ev);
    setJamMode('host');
    setMicWanted(true);
    go('escenario');
    if (ev?.items.length) {
      setSetIndex(0);
      // empezar con la primera canción del servicio (después la sigue la voz)
      pickSetlistSong(0, ev);
    }
  };
  const joinJam = () => setJamMode('listen');
  const endJam = () => {
    setJamMode('off');
    setJamEvent(null);
  };

  // Himnario → escenario: guarda el cifrado completo (coros y acordes en cada estrofa) y elige la canción
  const sendHymnToStage = (h: Hymn) => {
    const title = `${h.num}. ${h.title}`;
    const sheet = expandForStage(h.text);
    store.upsertSong(sheetKeyFor(title), title, 'Himnos de Gloria y Triunfo', { sheet, origKey: h.key });
    const built = buildSong({ id: `himno:${h.num}`, title, artist: 'Himnos de Gloria y Triunfo', source: 'manual' }, null, sheetLyrics(sheet));
    if (built) follower.chooseSong(built);
    go('escenario');
  };

  // Si el reconocimiento cambia de canción y está en la lista, avanzar el marcador
  useEffect(() => {
    if (!jamEvent || !song) return;
    const k = sheetKeyFor(song.title);
    const idx = jamEvent.items.findIndex((it) => vaultSongs.find((v) => v.id === it.songId)?.song_key === k);
    if (idx >= 0) setSetIndex(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songId]);

  // Transmitir el estado a la banda (quien dirige)
  const liveNote = live && midi !== null ? midiToNoteName(midi, notation, keyUsesFlats(key)) : null;
  const noteLabel = liveNote ? `${liveNote.name}${liveNote.octave}` : null;
  const lastNotePub = useRef(0);
  const lastSig = useRef('');
  useEffect(() => {
    if (jamMode !== 'host' || !userId) return;
    const now = Date.now();
    const toJamLine = (l: SheetLine | null): JamLine | null =>
      l
        ? {
            lyric: l.lyric,
            chords: l.chords.map((c) => ({
              pos: c.pos,
              name: chordToString(c.chord, shift, notation, tp.flats),
              bass: bassOf(c.chord, shift, notation, tp.flats),
            })),
          }
        : null;
    const s: JamState = {
      host: { userId, name: jamMe?.name ?? '' },
      song: song ? { title: song.title, artist: song.artist, songKey: sheetKeyFor(song.title) } : null,
      line: lyricLine,
      lines: {
        prev: song && lyricLine > 0 ? song.lines[lyricLine - 1]?.text ?? null : null,
        cur: song && lyricLine >= 0 ? song.lines[lyricLine]?.text ?? null : null,
        next: song ? song.lines[lyricLine + 1]?.text ?? null : null,
        next2: song ? song.lines[lyricLine + 2]?.text ?? null : null,
      },
      chordLines: {
        cur: sheetFor && lyricLine >= 0 ? toJamLine(sheetFor(lyricLine)) : null,
        next: sheetFor ? toJamLine(sheetFor(lyricLine + 1)) : null,
      },
      keyLabel: key ? keyLabel(key, notation) : null,
      targetLabel: targetKey ? keyLabel(targetKey, notation) : null,
      shift,
      note: noteLabel,
      live,
      bpm: song ? vaultSongByKey(sheetKeyFor(song.title))?.bpm ?? null : null,
      setlist: jamEvent
        ? {
            title: jamEvent.title,
            songs: jamEvent.items.map((it) => vaultSongs.find((v) => v.id === it.songId)?.title ?? '—'),
            index: setIndex,
          }
        : null,
      ts: now,
    };
    // La nota cambia muy seguido: si SOLO cambió la nota, como mucho 4 envíos por segundo
    const sig = JSON.stringify({ ...s, note: null, live: null, ts: 0 });
    const onlyNote = sig === lastSig.current;
    if (onlyNote && now - lastNotePub.current < 250) return;
    lastSig.current = sig;
    lastNotePub.current = now;
    jam.publish(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jamMode, songId, lyricLine, shift, notation, sheetLines, key?.root, key?.scale, noteLabel, live, jamEvent, setIndex]);

  // ── Sesiones (medleys) y grabación en vivo ────────────────────────────────
  keyRef.current = key;
  const tracker = useSessionTracker({ song, keyRef, noteSink, recordingId: recInfo?.id ?? null });

  const startRecording = async () => {
    const stream = engineRef.current?.mediaStream;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setToast({ text: 'No se puede grabar: el micrófono no está activo en este navegador.' });
      return;
    }
    const d = new Date();
    const r = new LiveRecorder(
      stream,
      `En vivo ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      tracker.sessionId(),
    );
    await r.start();
    if (song) r.mark(song.title);
    recorderRef.current = r;
    setRecInfo({ id: r.id, t0: Date.now() });
    navigator.storage?.persist?.().catch(() => undefined); // pedir que el navegador no borre las grabaciones
  };

  const stopRecording = async () => {
    const r = recorderRef.current;
    if (!r) return;
    recorderRef.current = null;
    setRecInfo(null);
    const meta = await r.stop();
    setToast({ text: `⏺ Grabación guardada (${fmtDuration(meta.duration)}). Está en Ensayar → Grabaciones.`, recordings: true, donate: shouldNudge() });
  };

  // Marcar en la grabación cada canción que se reconoce
  useEffect(() => {
    if (song && recorderRef.current) recorderRef.current.mark(song.title);
  }, [song]);

  // Avisar antes de cerrar la pestaña si se está grabando
  useEffect(() => {
    if (!recInfo) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [recInfo]);

  return {
    // micrófono
    micStatus,
    errorMessage,
    devices,
    deviceId,
    setDeviceId,
    deviceLabel,
    ensureMic,
    retryMic,
    resumeAudio,
    getStream,
    // notación
    notation,
    setNotation,
    // estado musical
    level,
    midi,
    freq,
    live,
    key,
    keyLocked,
    setKeyLocked,
    trail,
    histogram,
    resetSession,
    setOnStage,
    // canción
    follower,
    songCfg,
    updateSongCfg,
    sheetStored,
    setSheetStored,
    editingSheet,
    setEditingSheet,
    manualShift,
    setManualShift,
    sheetLines,
    origKey,
    targetKey,
    shift,
    shiftLabel,
    tp,
    sheetFor,
    lineSheet,
    sendHymnToStage,
    // cuenta
    user,
    profileName,
    // grabación
    recInfo,
    startRecording,
    stopRecording,
    toast,
    setToast,
    // banda / JAM
    jam,
    jamMode,
    jamEvent,
    setIndex,
    pickSetlistSong,
    hostJam,
    joinJam,
    endJam,
    vaultSongs,
    effectiveRole,
    setJamRole,
  };
}

export type Live = ReturnType<typeof useLiveCore>;

/** Lo que casi no cambia (para la navegación y las secciones que no necesitan la nota en vivo). */
export interface LiveStatus {
  notation: Notation;
  setNotation(n: Notation): void;
  micStatus: MicStatus;
  ensureMic(): void;
  getStream(): MediaStream | null;
  devices: MediaDeviceInfo[];
  deviceId: string;
  deviceLabel: string;
  setDeviceId(id: string): void;
  recording: { t0: number } | null;
  jamMode: JamMode;
  jamPeers: number;
  loggedIn: boolean;
  userLabel: string;
  songTitle: string | null;
  sendHymnToStage(h: Hymn): void;
  hostJam(ev: BandEvent | null): void;
  joinJam(): void;
  toast: Toast | null;
  setToast(t: Toast | null): void;
}

const LiveCtx = createContext<Live | null>(null);
const StatusCtx = createContext<LiveStatus | null>(null);

export function LiveProvider({ children }: { children: ReactNode }) {
  const live = useLiveCore();
  // Funciones siempre iguales hacia afuera (las secciones no se vuelven a dibujar en cada nota)
  const fns = useRef(live);
  fns.current = live;
  const stable = useMemo(
    () => ({
      sendHymnToStage: (h: Hymn) => fns.current.sendHymnToStage(h),
      hostJam: (ev: BandEvent | null) => fns.current.hostJam(ev),
      joinJam: () => fns.current.joinJam(),
    }),
    [],
  );
  const status = useMemo<LiveStatus>(
    () => ({
      notation: live.notation,
      setNotation: live.setNotation,
      micStatus: live.micStatus,
      ensureMic: live.ensureMic,
      getStream: live.getStream,
      devices: live.devices,
      deviceId: live.deviceId,
      deviceLabel: live.deviceLabel,
      setDeviceId: live.setDeviceId,
      recording: live.recInfo,
      jamMode: live.jamMode,
      jamPeers: live.jam.peers.length,
      loggedIn: !!live.user,
      userLabel: live.profileName || live.user?.email || '',
      songTitle: live.follower.song?.title ?? null,
      toast: live.toast,
      setToast: live.setToast,
      ...stable,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      live.notation,
      live.micStatus,
      live.devices,
      live.deviceId,
      live.deviceLabel,
      live.recInfo,
      live.jamMode,
      live.jam.peers.length,
      live.user,
      live.profileName,
      live.follower.song?.title,
      live.toast,
    ],
  );
  return (
    <LiveCtx.Provider value={live}>
      <StatusCtx.Provider value={status}>{children}</StatusCtx.Provider>
    </LiveCtx.Provider>
  );
}

/** Todo el estado en vivo (se actualiza con cada nota: úsalo solo donde se muestra la nota). */
export function useLive(): Live {
  const v = useContext(LiveCtx);
  if (!v) throw new Error('useLive fuera de LiveProvider');
  return v;
}

/** Estado que cambia poco: notación, micrófono, grabación, JAM, sesión. */
export function useLiveStatus(): LiveStatus {
  const v = useContext(StatusCtx);
  if (!v) throw new Error('useLiveStatus fuera de LiveProvider');
  return v;
}
