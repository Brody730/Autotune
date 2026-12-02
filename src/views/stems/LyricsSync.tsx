import { useEffect, useMemo, useRef, useState } from 'react';
import { go } from '../../app/sections';
import { download, fileSlug } from '../../projection/export';
import { uid } from '../../projection/model';
import { openOutput } from '../../projection/output';
import { proj, useOutputConnected } from '../../projection/store';
import { fetchLyrics } from '../../song/api';
import { alignLyrics } from '../../stems/api';
import { getStems, StoredTrack, updateTrack } from '../../stems/db';
import {
  activeMarker,
  fmtStamp,
  fromSheet,
  initialSync,
  keepWordTimes,
  lineAt,
  lineEnd,
  LyricSync,
  MARKER_LABELS,
  NO_SECTION,
  outOfOrder,
  shiftAll,
  shiftLine,
  slideAt,
  slidesWithTimes,
  SyncLine,
  SyncMarker,
  syncFromText,
  syncToLrc,
  syncToText,
  TAP_LEAD,
  wordTimes,
} from '../../stems/lyricSync';
import { StemPlayer } from '../../stems/player';
import './lyrics.css';

/**
 * 🎤 Letra y karaoke de una pista: marcar «al ritmo» cuándo empieza cada
 * renglón, ver la letra iluminándose mientras suena, y mandarla a la
 * Proyección para que las diapositivas avancen solas con la pista.
 */
export function LyricsSync({
  track,
  player,
  speed,
  srcT,
  engine,
  canAlign,
  onChange,
}: {
  track: StoredTrack;
  player: StemPlayer | null;
  /** Velocidad de la pista (los tiempos se guardan en el tiempo original). */
  speed: number;
  /** Segundo actual en el tiempo original de la canción. */
  srcT: number;
  /** ¿Está abierto el Motor de pistas? */
  engine: boolean;
  /** ¿El motor abierto sabe alinear la letra? */
  canAlign: boolean;
  onChange(patch: Partial<StoredTrack>): void;
}) {
  const [lines, setLines] = useState<SyncLine[]>(() => initialSync(track));
  const [markers, setMarkers] = useState<SyncMarker[]>(() => track.sync?.markers ?? []);
  const [dirty, setDirty] = useState(false);
  const [tap, setTap] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [editing, setEditing] = useState(false);
  const [follow, setFollow] = useState(false);
  const [msg, setMsg] = useState('');
  const [aligning, setAligning] = useState(false);
  const connected = useOutputConnected();
  const rowEls = useRef(new Map<number, HTMLElement>());
  const now = () => (player ? player.time() * speed : srcT);

  const change = (next: SyncLine[], note = '') => {
    setLines(next);
    setDirty(true);
    if (note) setMsg(note);
  };
  const changeMarkers = (next: SyncMarker[]) => {
    setMarkers([...next].sort((a, b) => a.t - b.t));
    setDirty(true);
  };
  // Para el ciclo que sigue la pista (lee siempre lo último)
  const latest = useRef({ lines, markers });
  latest.current = { lines, markers };

  // Guardar en el dispositivo (también como LRC, para la Práctica y el cifrado)
  useEffect(() => {
    if (!dirty) return;
    const t = window.setTimeout(() => {
      const sync: LyricSync = { lines, markers, updated: Date.now() };
      const lrc = syncToLrc(lines) || null;
      void updateTrack(track.id, { sync, lrc });
      onChange({ sync, lrc });
      setDirty(false);
    }, 500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, markers, dirty]);

  // ── Marcar tiempos «al ritmo» ──
  const mark = () => {
    if (!lines.length) return;
    const i = Math.min(cursor, lines.length - 1);
    const t = Math.max(0, now() - TAP_LEAD);
    const next = lines.map((l, k) => (k === i ? { text: l.text, section: l.section, t } : l));
    change(next);
    if (i >= lines.length - 1) {
      setTap(false);
      setMsg('¡Listo! Se marcaron todos los renglones. Reprodúcela para revisar y corrige con ⟲ o ±.');
    }
    setCursor(i + 1);
  };
  const back = () => {
    const i = Math.max(0, cursor - 1);
    change(lines.map((l, k) => (k === i ? { text: l.text, section: l.section, t: null } : l)));
    setCursor(i);
    if (lines[i].t !== null) player?.seek(Math.max(0, lines[i].t! - 2) / speed);
  };
  const markRef = useRef({ mark, back });
  markRef.current = { mark, back };
  useEffect(() => {
    if (!tap) return;
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Enter' || e.key === 'ArrowDown') markRef.current.mark();
      else if (e.key === 'ArrowUp' || e.key === 'Backspace') markRef.current.back();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [tap]);

  // Mantener a la vista el renglón por marcar (o el que suena)
  const cur = lineAt(lines, srcT);
  const focusRow = tap ? cursor : cur;
  useEffect(() => {
    rowEls.current.get(focusRow)?.scrollIntoView({ block: 'nearest' });
  }, [focusRow]);

  // ── Proyección que sigue la pista ──
  const sendToProjection = (): string | null => {
    const { slides, times } = slidesWithTimes(lines, proj.get().linesPerSlide);
    if (!slides.length) {
      setMsg('Primero agrega la letra.');
      return null;
    }
    return proj.upsertTrackItem({ id: uid(), type: 'song', title: track.title, subtitle: track.artist, slides, timing: times, trackId: track.id });
  };
  // Si cambia la letra mientras se sigue la pista, actualizar las diapositivas
  useEffect(() => {
    if (follow) sendToProjection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, follow]);
  useEffect(() => {
    if (!follow || !player) return;
    const id = window.setInterval(() => {
      if (!player.playing) return;
      const item = proj.get().items.find((i) => i.trackId === track.id);
      if (!item?.timing) {
        setFollow(false);
        setMsg('La canción ya no está en el orden de Proyección (o se editaron sus diapositivas). Vuelve a activar «Seguir la pista».');
        return;
      }
      const tNow = player.time() * speed;
      const idx = slideAt(item.timing, tNow);
      const live = proj.get().live;
      if (idx >= 0 && (live?.itemId !== item.id || live.idx !== idx)) proj.goLive(item.id, idx);
      // En las partes instrumentales (Intro, Interludio…) se ve solo el fondo
      const want = activeMarker(latest.current.lines, latest.current.markers, tNow) ? 'clear' : 'normal';
      const mode = proj.get().mode;
      if ((mode === 'normal' || mode === 'clear') && mode !== want) proj.setMode(want);
    }, 150);
    return () => window.clearInterval(id);
  }, [follow, player, speed, track.id]);

  const timed = lines.filter((l) => l.t !== null).length;
  const bad = useMemo(() => outOfOrder(lines), [lines]);

  const loadLrclib = async () => {
    setMsg('Buscando letra sincronizada en LRCLIB…');
    try {
      const song = await fetchLyrics({ title: track.title, artist: track.artist }, 'manual');
      const lrc = song?.raw.synced;
      if (!song || !lrc) return setMsg(`No encontré letra sincronizada de «${track.title}». Usa la del cifrado o pégala y marca los tiempos.`);
      if (timed && !confirm('¿Reemplazar la letra y los tiempos actuales por los de LRCLIB?')) return setMsg('');
      change(
        song.lines.filter((l) => l.t !== null).map((l) => ({ t: l.t, text: l.text, section: NO_SECTION })),
        'Letra de LRCLIB cargada. Revisa que vaya a tiempo (con ± mueves todo); agrega secciones en «✎ Editar letra».',
      );
    } catch {
      setMsg('No se pudo buscar la letra (¿sin internet?).');
    }
  };
  // ── Alineación automática con el motor (palabra por palabra) ──
  const autoAlign = async () => {
    const texts = lines.map((l) => l.text);
    if (!texts.length) return setMsg('Primero agrega la letra.');
    if (lines.some((l) => l.t !== null) && !confirm('Se van a reemplazar los tiempos de todos los renglones por los del motor. ¿Seguir?')) return;
    setAligning(true);
    setMsg('Alineando la letra con la voz… La primera vez el motor descarga el modelo de voz (~1.2 GB) y puede tardar varios minutos.');
    try {
      let src: { track: string } | { audio: Blob };
      if (track.imported) {
        const voice = (await getStems(track)).vocals;
        if (!voice) throw new Error('Este multitrack no tiene una pista marcada como «Voz».');
        src = { audio: voice };
      } else src = { track: track.id };
      const r = await alignLyrics(texts, src);
      // Los tiempos ya vienen en el tiempo original: el motor alinea con su voz original
      // y las pistas importadas no se cambian de velocidad.
      const next = lines.map((l, i) => {
        const a = r.lines[i];
        if (!a || a.t === null) return l;
        return { text: l.text, section: l.section, t: a.t, ...(a.w.length ? { w: a.w } : {}) };
      });
      const got = r.lines.filter((a) => a.t !== null).length;
      change(next, `Listo: ${got} de ${lines.length} renglones alineados, palabra por palabra. Revisa reproduciendo y corrige lo que haga falta.`);
    } catch (e) {
      setMsg(`⚠ ${(e as Error).message}`);
    } finally {
      setAligning(false);
    }
  };

  const loadSheet = () => {
    const ls = fromSheet(track.sheet);
    if (!ls.length) return setMsg('El cifrado de esta pista no tiene letra. Pégala en «✎ Editar letra».');
    if (timed && !confirm('¿Reemplazar la letra actual por la del cifrado? (se pierden los tiempos)')) return;
    change(ls, 'Letra del cifrado cargada (con sus secciones). Ahora marca los tiempos.');
    setCursor(0);
  };

  return (
    <div className="ly">
      <Karaoke lines={lines} markers={markers} srcT={srcT} />

      <div className="row-btns">
        <button
          className={`ctl ${tap ? 'amber' : ''}`}
          onClick={(e) => {
            e.currentTarget.blur(); // que Enter marque renglones y no vuelva a pulsar este botón
            setMsg('');
            if (!tap) setCursor(Math.max(0, lines.findIndex((l) => l.t === null)));
            setTap(!tap);
          }}
          disabled={!lines.length}
        >
          {tap ? '■ Terminar de marcar' : '⏺ Marcar tiempos al ritmo'}
        </button>
        <button className="ctl" onClick={() => setEditing(true)}>
          ✎ Editar letra
        </button>
        <button className="ctl small" onClick={() => void loadLrclib()} title="Letra con tiempos de LRCLIB (por renglón)">
          ↻ Buscar en LRCLIB
        </button>
        <button className="ctl small" onClick={loadSheet} title="La letra del cifrado, con sus secciones (sin tiempos)">
          📄 Usar la del cifrado
        </button>
        {engine ? (
          <button
            className="ctl small"
            onClick={() => void autoAlign()}
            disabled={aligning || !lines.length || !canAlign}
            title={
              canAlign
                ? 'El motor escucha la voz separada y marca cuándo empieza cada palabra. La letra debe estar completa, con los coros repetidos tal como se cantan.'
                : 'Actualiza el Motor de pistas (vuelve a correr el instalador) para alinear la letra automáticamente.'
            }
          >
            {aligning ? '🤖 Alineando…' : canAlign ? '🤖 Alinear con el motor' : '🤖 Alinear (actualiza el motor)'}
          </button>
        ) : null}
        <span className="ly-shift" role="group" aria-label="Mover todos los tiempos">
          <button className="ctl small" onClick={() => (change(shiftAll(lines, -0.25)), changeMarkers(markers.map((m) => ({ ...m, t: Math.max(0, m.t - 0.25) }))))} disabled={!timed} title="Toda la letra 0.25 s antes">
            −¼ s
          </button>
          <button className="ctl small" onClick={() => (change(shiftAll(lines, 0.25)), changeMarkers(markers.map((m) => ({ ...m, t: m.t + 0.25 }))))} disabled={!timed} title="Toda la letra 0.25 s después">
            +¼ s
          </button>
        </span>
        <button className="ctl small" onClick={() => download(new Blob([syncToLrc(lines, { title: track.title, artist: track.artist })], { type: 'text/plain;charset=utf-8' }), `${fileSlug(track.title)}.lrc`)} disabled={!timed}>
          ⤓ .lrc
        </button>
      </div>

      <div className="row-btns ly-markers">
        <span className="muted-text">Partes instrumentales (en el proyector se ve solo el fondo):</span>
        {MARKER_LABELS.map((label) => (
          <button key={label} className="ctl small" onClick={() => changeMarkers([...markers, { t: Math.max(0, now() - TAP_LEAD), label }])} title={`Marcar «${label}» en este momento`}>
            ＋ {label}
          </button>
        ))}
        {markers.map((m, i) => (
          <span key={`${m.t}-${i}`} className="ly-chip">
            <button onClick={() => player?.seek(Math.max(0, m.t - 0.5) / speed)} title="Escuchar desde aquí">
              {m.label} · {fmtStamp(m.t)}
            </button>
            <button onClick={() => changeMarkers(markers.filter((_, k) => k !== i))} aria-label={`Quitar ${m.label}`}>
              ✕
            </button>
          </span>
        ))}
      </div>

      {tap ? (
        <div className="ly-tap">
          <button
            className="cta big"
            onClick={(e) => {
              e.currentTarget.blur();
              mark();
            }}
          >
            ⏎ Empieza «{lines[Math.min(cursor, lines.length - 1)]?.text.slice(0, 40)}»
          </button>
          <p className="muted-text">
            Pulsa ▶ Tocar y presiona <b>Enter</b> (o este botón) justo cuando empieza cada renglón. <b>↑</b> regresa uno. Espacio pausa. Para empezar desde otro
            renglón, tócalo en la lista.
          </p>
        </div>
      ) : null}

      <div className="acard ly-proj">
        <h3>📽 Proyección con la pista</h3>
        <div className="row-btns">
          <button
            className={`ctl ${follow ? 'amber' : ''}`}
            onClick={() => {
              if (follow) return setFollow(false);
              if (!timed) return setMsg('Primero marca los tiempos de la letra.');
              if (sendToProjection()) {
                proj.takeControl();
                setFollow(true);
                setMsg('Al reproducir, las diapositivas cambian solas en la pantalla del proyector.');
              }
            }}
          >
            {follow ? '⏱ Siguiendo la pista · detener' : '⏱ Seguir la pista en el proyector'}
          </button>
          <button className="ctl small" onClick={() => void openOutput().then((m) => m && setMsg(`⚠ ${m}`))}>
            🖥 Abrir pantalla del proyector
          </button>
          <button
            className="ctl small"
            onClick={() => {
              if (sendToProjection()) setMsg('Está en el orden de Proyección.');
            }}
          >
            ＋ Agregar al orden
          </button>
          <button className="ctl small" onClick={() => go('proyeccion')}>
            Ir a Proyección →
          </button>
          <span className={`proj-conn ${connected ? 'on' : ''}`}>{connected ? '● Pantalla conectada' : '○ Sin pantalla de salida'}</span>
        </div>
        <p className="muted-text">
          Las diapositivas se arman con la letra (por sección y {proj.get().linesPerSlide} renglones; se cortan también en las partes instrumentales) y cada una
          aparece cuando empieza su primer renglón.
        </p>
      </div>

      {msg ? (
        <p className="ly-msg" role="status">
          {msg}
        </p>
      ) : null}
      {bad.length ? <p className="err-text">⚠ {bad.length} renglón(es) tienen un tiempo anterior al de arriba: revísalos (marcados en rojo).</p> : null}

      {lines.length ? (
        <>
          <p className="muted-text">
            {timed} de {lines.length} renglones con tiempo. Clic en el tiempo para escuchar desde ahí; ⟲ pone el momento actual.
          </p>
          <ol className="ly-lines">
            {lines.map((l, i) => {
              const newSec = i === 0 || lines[i - 1].section !== l.section;
              return (
                <li
                  key={i}
                  ref={(el) => {
                    if (el) rowEls.current.set(i, el);
                    else rowEls.current.delete(i);
                  }}
                  className={`${i === cur ? 'now' : ''} ${tap && i === cursor ? 'cursor' : ''} ${bad.includes(i) ? 'bad' : ''}`}
                >
                  {newSec && l.section !== NO_SECTION ? <span className="ly-sec">{l.section}</span> : null}
                  <button className="ly-time" onClick={() => l.t !== null && player?.seek(Math.max(0, l.t - 0.5) / speed)} disabled={l.t === null} title="Escuchar desde aquí">
                    {l.t !== null ? fmtStamp(l.t) : '— : —'}
                  </button>
                  <span className="ly-text" onClick={() => tap && setCursor(i)}>
                    {l.text}
                  </span>
                  <span className="ly-row-btns">
                    <button onClick={() => change(lines.map((x, k) => (k === i ? { text: x.text, section: x.section, t: Math.max(0, now() - TAP_LEAD) } : x)))} title="Poner el momento actual">
                      ⟲
                    </button>
                    <button onClick={() => change(lines.map((x, k) => (k === i ? shiftLine(x, -0.1) : x)))} disabled={l.t === null} title="0.1 s antes">
                      −
                    </button>
                    <button onClick={() => change(lines.map((x, k) => (k === i ? shiftLine(x, 0.1) : x)))} disabled={l.t === null} title="0.1 s después">
                      +
                    </button>
                    <button onClick={() => change(lines.map((x, k) => (k === i ? { text: x.text, section: x.section, t: null } : x)))} disabled={l.t === null} title="Quitar el tiempo">
                      ✕
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <div className="empty small">
          <p>Esta pista todavía no tiene letra.</p>
          <p>Búscala en LRCLIB (trae los tiempos), usa la del cifrado o pégala en «✎ Editar letra» y marca los tiempos al ritmo.</p>
        </div>
      )}

      {editing ? (
        <EditLyrics
          lines={lines}
          onClose={() => setEditing(false)}
          onSave={(ls) => {
            change(keepWordTimes(lines, ls), 'Letra guardada.');
            setEditing(false);
            setCursor(Math.max(0, ls.findIndex((l) => l.t === null)));
          }}
        />
      ) : null}
    </div>
  );
}

/** Letra que se va iluminando palabra por palabra mientras suena (tipo karaoke). */
function Karaoke({ lines, markers, srcT }: { lines: SyncLine[]; markers: SyncMarker[]; srcT: number }) {
  const i = lineAt(lines, srcT);
  const mk = activeMarker(lines, markers, srcT);
  const firstTimed = lines.findIndex((l) => l.t !== null);
  if (firstTimed < 0) {
    return (
      <div className="ly-karaoke empty-k">
        <p>Marca los tiempos de la letra para verla aquí como karaoke.</p>
      </div>
    );
  }
  const line = i >= 0 ? lines[i] : null;
  const end = i >= 0 ? lineEnd(lines, i) : null;
  const upcoming = lines.slice(i + 1, i + 3);
  const wait = i < 0 ? lines[firstTimed].t! - srcT : null;
  if (mk) {
    return (
      <div className="ly-karaoke">
        <span className="ly-k-sec">Instrumental</span>
        <p className="ly-k-cur">🎸 {mk.label}</p>
        {upcoming[0] ? <p className="ly-k-next">Sigue: {upcoming[0].text}</p> : null}
      </div>
    );
  }
  return (
    <div className="ly-karaoke">
      <span className="ly-k-sec">{line && line.section !== NO_SECTION ? line.section : wait !== null ? `Empieza en ${Math.max(0, Math.ceil(wait))} s` : ' '}</span>
      <p className="ly-k-prev">{i > 0 ? lines[i - 1].text : ' '}</p>
      <p className="ly-k-cur">{line ? <Words line={line} end={end} t={srcT} /> : <span className="dim">{lines[firstTimed].text}</span>}</p>
      {upcoming.map((l, k) => (
        <p key={k} className={`ly-k-next ${k ? 'far' : ''}`}>
          {l.text}
        </p>
      ))}
    </div>
  );
}

/** Cada palabra se llena de color mientras se canta (con los tiempos del motor, o repartidos). */
function Words({ line, end, t }: { line: SyncLine; end: number | null; t: number }) {
  const ws = wordTimes(line, end);
  return (
    <>
      {ws.map((w, k) => {
        const fill = Math.max(0, Math.min(1, (t - w.start) / Math.max(0.08, w.end - w.start)));
        return (
          <span key={k}>
            <span className="ly-w" style={{ backgroundImage: `linear-gradient(90deg, var(--amber) ${fill * 100}%, rgba(247,243,234,0.92) ${fill * 100}%)` }}>
              {w.word}
            </span>{' '}
          </span>
        );
      })}
    </>
  );
}

function EditLyrics({ lines, onClose, onSave }: { lines: SyncLine[]; onClose(): void; onSave(lines: SyncLine[]): void }) {
  const [text, setText] = useState(() => syncToText(lines));
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="ly-dialog" role="dialog" aria-label="Editar letra" onClick={(e) => e.stopPropagation()}>
        <div className="ly-dialog-head">
          <h2>Editar letra</h2>
          <button className="ctl icon" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>
        <p className="muted-text">
          Un renglón por línea. <code>[Coro]</code> sola en una línea marca la sección de lo que sigue. Los tiempos van al principio, como{' '}
          <code>[01:23.45] texto</code>; los renglones sin tiempo se marcan después al ritmo.
        </p>
        <textarea className="ly-textarea" value={text} onChange={(e) => setText(e.target.value)} rows={18} spellCheck={false} autoFocus />
        <div className="row-btns ly-dialog-foot">
          <button className="ctl" onClick={onClose}>
            Cancelar
          </button>
          <button className="cta" onClick={() => onSave(syncFromText(text))}>
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}
