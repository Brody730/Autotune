import { keyLabel } from '../audio/music';
import { pptxBlob } from '../projection/export';
import { uid } from '../projection/model';
import { proj } from '../projection/store';
import { getStems, StoredTrack } from './db';
import { initialSync, NO_SECTION, slidesWithTimes, SyncLine, SyncMarker, syncToEnhancedLrc, syncToLrc, syncToSrt } from './lyricSync';
import { editedKey } from './notes';
import { orderStems, stemInfo } from './stems';
import { createZip, ZipEntry } from './zip';

/**
 * 📦 Paquete multitrack, armado en el navegador (no necesita el motor):
 * cada pista (MP3 o WAV), click, letra (.lrc / .srt), MIDI con marcas, letra
 * y notas, proyecto de Reaper con todo acomodado, diapositivas (.pptx) y un
 * LEEME con cómo abrirlo en cada programa. Todos los tiempos van en el
 * tiempo de la pista tal como está guardada (con su tono y velocidad).
 */

export interface PackOptions {
  audio: 'original' | 'wav';
  click: boolean;
  lyrics: boolean;
  midi: boolean;
  reaper: boolean;
  slides: boolean;
}

const SR = 44100;

// ── Audio ───────────────────────────────────────────────────────────────────

/** WAV de 16 bits a partir de canales de audio. */
export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const n = channels[0]?.length ?? 0;
  const ch = channels.length;
  const buf = new ArrayBuffer(44 + n * ch * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  v.setUint32(4, 36 + n * ch * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, n * ch * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}

async function toWav(blob: Blob): Promise<{ wav: Blob; duration: number }> {
  const ctx = new OfflineAudioContext(2, 1, SR);
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
  const chans = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, c) => audio.getChannelData(c));
  return { wav: encodeWav(chans, audio.sampleRate), duration: audio.duration };
}

async function durationOf(blob: Blob): Promise<number> {
  const ctx = new OfflineAudioContext(1, 1, SR);
  return (await ctx.decodeAudioData(await blob.arrayBuffer())).duration;
}

/** Click (metrónomo) en mono: tiempo fuerte más agudo. */
export function renderClick(beats: number[], downbeat: (i: number) => boolean, duration: number, sampleRate = SR): Blob {
  const out = new Float32Array(Math.ceil(duration * sampleRate));
  const len = Math.round(0.045 * sampleRate);
  beats.forEach((t, i) => {
    const start = Math.round(t * sampleRate);
    const f = downbeat(i) ? 1600 : 1000;
    const amp = downbeat(i) ? 0.9 : 0.6;
    for (let k = 0; k < len && start + k < out.length; k++) {
      out[start + k] += amp * Math.sin((2 * Math.PI * f * k) / sampleRate) * Math.exp(-k / (0.008 * sampleRate));
    }
  });
  return encodeWav([out], sampleRate);
}

// ── MIDI ────────────────────────────────────────────────────────────────────

const PPQ = 480;

function vlq(n: number): number[] {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}

interface MidiEvent {
  tick: number;
  data: number[];
  /** Orden entre eventos del mismo instante (los «note off» primero). */
  pri: number;
}

function trackChunk(events: MidiEvent[]): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.pri - b.pri);
  const body: number[] = [];
  let last = 0;
  for (const e of sorted) {
    body.push(...vlq(Math.max(0, e.tick - last)), ...e.data);
    last = Math.max(last, e.tick);
  }
  body.push(0, 0xff, 0x2f, 0); // fin de pista
  return [0x4d, 0x54, 0x72, 0x6b, (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255, ...body];
}

const meta = (type: number, text: string): number[] => {
  const b = [...new TextEncoder().encode(text)];
  return [0xff, type, ...vlq(b.length), ...b];
};

/**
 * MIDI tipo 1: pista de marcas (secciones y partes instrumentales) + letra
 * (eventos «lyric» por renglón) + notas del bajo y de la melodía.
 */
export function buildMidi(o: {
  bpm: number;
  markers: { t: number; label: string }[];
  lines: { t: number; text: string }[];
  bass: { t: number; d: number; midi: number }[];
  melody: { t: number; d: number; midi: number }[];
  title: string;
}): Uint8Array {
  const bpm = o.bpm > 20 ? o.bpm : 120;
  const tick = (sec: number) => Math.round(sec * (bpm / 60) * PPQ);
  const mpqn = Math.round(60_000_000 / bpm);
  const conductor: MidiEvent[] = [
    { tick: 0, pri: 0, data: meta(0x03, o.title) },
    { tick: 0, pri: 0, data: [0xff, 0x51, 0x03, (mpqn >> 16) & 255, (mpqn >> 8) & 255, mpqn & 255] },
    { tick: 0, pri: 0, data: [0xff, 0x58, 0x04, 4, 2, 24, 8] },
    ...o.markers.map((m) => ({ tick: tick(m.t), pri: 1, data: meta(0x06, m.label) })),
  ];
  const lyrics: MidiEvent[] = [{ tick: 0, pri: 0, data: meta(0x03, 'Letra') }, ...o.lines.map((l) => ({ tick: tick(l.t), pri: 1, data: meta(0x05, l.text) }))];
  const notes = (name: string, ch: number, ns: { t: number; d: number; midi: number }[]): MidiEvent[] => [
    { tick: 0, pri: 0, data: meta(0x03, name) },
    ...ns.flatMap((n) => {
      const key = Math.max(0, Math.min(127, Math.round(n.midi)));
      return [
        { tick: tick(n.t), pri: 2, data: [0x90 | ch, key, 96] },
        { tick: tick(n.t + Math.max(0.05, n.d)), pri: 1, data: [0x80 | ch, key, 0] },
      ];
    }),
  ];
  const tracks = [trackChunk(conductor), trackChunk(lyrics)];
  if (o.bass.length) tracks.push(trackChunk(notes('Bajo', 1, o.bass)));
  if (o.melody.length) tracks.push(trackChunk(notes('Melodía', 2, o.melody)));
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, (PPQ >> 8) & 255, PPQ & 255];
  return new Uint8Array([...header, ...tracks.flat()]);
}

// ── Reaper ─────────────────────────────────────────────────────────────────

const q = (s: string) => `"${s.replace(/"/g, "'")}"`;

/** Proyecto de Reaper (.rpp, texto): una pista por archivo, todas en 0 s, con tempo y marcas. */
export function buildRpp(o: { bpm: number; tracks: { name: string; file: string; length: number }[]; markers: { t: number; label: string }[] }): string {
  const lines = ['<REAPER_PROJECT 0.1 "7.0" ' + Math.floor(Date.now() / 1000), `  TEMPO ${o.bpm > 20 ? o.bpm.toFixed(3) : 120} 4 4`, `  SAMPLERATE ${SR} 0 0`];
  o.markers.forEach((m, i) => lines.push(`  MARKER ${i + 1} ${m.t.toFixed(3)} ${q(m.label)} 0`));
  for (const t of o.tracks) {
    const kind = /\.wav$/i.test(t.file) ? 'WAVE' : /\.mp3$/i.test(t.file) ? 'MP3' : /\.flac$/i.test(t.file) ? 'FLAC' : /\.ogg$/i.test(t.file) ? 'VORBIS' : 'WAVE';
    lines.push(
      '  <TRACK',
      `    NAME ${q(t.name)}`,
      '    <ITEM',
      '      POSITION 0',
      `      LENGTH ${t.length.toFixed(3)}`,
      `      NAME ${q(t.name)}`,
      `      <SOURCE ${kind}`,
      `        FILE ${q(t.file)}`,
      '      >',
      '    >',
      '  >',
    );
  }
  lines.push('>');
  return lines.join('\n') + '\n';
}

// ── Paquete ────────────────────────────────────────────────────────────────

const ext = (b: Blob) => (/wav/.test(b.type) ? 'wav' : /mpeg|mp3/.test(b.type) ? 'mp3' : /flac/.test(b.type) ? 'flac' : /ogg/.test(b.type) ? 'ogg' : /aac|mp4|m4a/.test(b.type) ? 'm4a' : 'mp3');
const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'pista';

/** Secciones (primer renglón de cada una) + partes instrumentales, en orden. */
function markerList(lines: SyncLine[], instrumental: SyncMarker[]): { t: number; label: string }[] {
  const out: { t: number; label: string }[] = [];
  let prev = '';
  for (const l of lines) {
    if (l.section !== prev && l.t !== null && l.section !== NO_SECTION) out.push({ t: l.t, label: l.section });
    if (l.t !== null) prev = l.section;
  }
  return [...out, ...instrumental].sort((a, b) => a.t - b.t);
}

export async function exportMultitrack(track: StoredTrack, opts: PackOptions, onProgress: (msg: string) => void): Promise<Blob> {
  const speed = track.edit.speed || 1;
  const an = track.analysis;
  const bpm = an.bpm > 0 ? an.bpm * speed : 0;
  const files: ZipEntry[] = [];
  const rppTracks: { name: string; file: string; length: number }[] = [];
  const stems = orderStems(track.stems);
  onProgress('Leyendo las pistas…');
  const blobs = await getStems(track);
  let duration = an.duration / speed;

  for (const [i, s] of stems.entries()) {
    const b = blobs[s];
    if (!b) continue;
    const label = stemInfo(s, track.labels).label;
    const base = `${String(i + 1).padStart(2, '0')} ${safe(label)}`;
    if (opts.audio === 'wav' && ext(b) !== 'wav') {
      onProgress(`Convirtiendo a WAV: ${label} (${i + 1}/${stems.length})…`);
      const { wav, duration: d } = await toWav(b);
      duration = Math.max(duration, d);
      files.push({ name: `pistas/${base}.wav`, data: wav });
      rppTracks.push({ name: label, file: `pistas/${base}.wav`, length: d });
    } else {
      const d = await durationOf(b).catch(() => duration);
      duration = Math.max(duration, d);
      files.push({ name: `pistas/${base}.${ext(b)}`, data: b });
      rppTracks.push({ name: label, file: `pistas/${base}.${ext(b)}`, length: d });
    }
  }

  // Click: con los pulsos detectados (o con el BPM, si es un multitrack importado).
  // Si el multitrack ya trae su propio click, no se agrega otro.
  const ownClick = stems.some((s) => /click|clic|metr[oó]nomo/i.test(stemInfo(s, track.labels).label));
  if (opts.click && !ownClick && (an.beats.length || bpm > 0)) {
    onProgress('Armando el click…');
    const beats = an.beats.length ? an.beats.map((t) => t / speed) : Array.from({ length: Math.floor((duration * bpm) / 60) }, (_, i) => (i * 60) / bpm);
    const phase = an.beats.length ? an.phase : 0;
    files.push({ name: 'pistas/00 Click.wav', data: renderClick(beats, (i) => (((i - phase) % 4) + 4) % 4 === 0, duration) });
    rppTracks.unshift({ name: 'Click', file: 'pistas/00 Click.wav', length: duration });
  }

  // Letra (en el tiempo de la pista exportada)
  const lines = initialSync(track);
  const scaled = lines.map((l) => ({ ...l, t: l.t !== null ? l.t / speed : null, ...(l.w ? { w: l.w.map((x) => x / speed) } : {}) }));
  const instrumental = (track.sync?.markers ?? []).map((m) => ({ ...m, t: m.t / speed }));
  const markers = markerList(scaled, instrumental);
  const timed = scaled.filter((l): l is SyncLine & { t: number } => l.t !== null);
  if (opts.lyrics && timed.length) {
    files.push({ name: 'letra/letra.lrc', data: syncToLrc(scaled, { title: track.title, artist: track.artist }) });
    files.push({ name: 'letra/letra-por-palabra.lrc', data: syncToEnhancedLrc(scaled) });
    files.push({ name: 'letra/letra.srt', data: syncToSrt(scaled) });
  }
  if (opts.lyrics && lines.length) {
    let sec = '';
    const txt: string[] = [];
    for (const l of lines) {
      if (l.section !== sec) {
        if (l.section !== NO_SECTION) txt.push('', `[${l.section}]`);
        sec = l.section;
      }
      txt.push(l.text);
    }
    files.push({ name: 'letra/letra.txt', data: `${track.title}\n${track.artist}\n${txt.join('\n')}\n` });
  }
  if (track.sheet.trim()) files.push({ name: 'cifrado.txt', data: `${track.title}\n${track.artist}\nTono original: ${keyLabel({ ...an.key, confidence: 1 }, 'latin')}\n\n${track.sheet}\n` });

  if (opts.midi) {
    onProgress('Armando el MIDI…');
    const shiftNotes = (ns: typeof an.bass) => ns.map((n) => ({ t: n.t / speed, d: n.d / speed, midi: n.midi + track.edit.semitones }));
    files.push({
      name: 'marcas-y-notas.mid',
      data: buildMidi({ bpm, markers, lines: timed.map((l) => ({ t: l.t, text: l.text })), bass: shiftNotes(an.bass), melody: shiftNotes(an.melody), title: track.title }),
    });
  }

  if (opts.reaper) files.push({ name: `${safe(track.title)}.rpp`, data: buildRpp({ bpm, tracks: rppTracks, markers }) });

  if (opts.slides && lines.length) {
    onProgress('Armando las diapositivas…');
    const { slides } = slidesWithTimes(lines, proj.get().linesPerSlide);
    const st = proj.get();
    files.push({ name: 'diapositivas.pptx', data: await pptxBlob([{ id: uid(), type: 'song', title: track.title, subtitle: track.artist, slides }], st.theme, st.bgImage, track.title) });
  }

  const key = track.imported && !track.imported.keyKnown ? 'sin indicar' : keyLabel(editedKey(an, track.edit.semitones), 'latin');
  files.push({ name: 'LEEME.txt', data: readme(track, { bpm, key, duration, stems: rppTracks.map((t) => t.file), hasLyrics: timed.length > 0, markers: markers.length, opts }) });

  onProgress('Juntando el ZIP…');
  return createZip(files, (d, n) => onProgress(`Juntando el ZIP… (${d}/${n})`));
}

function readme(
  track: StoredTrack,
  i: { bpm: number; key: string; duration: number; stems: string[]; hasLyrics: boolean; markers: number; opts: PackOptions },
): string {
  const mm = Math.floor(i.duration / 60);
  const ss = String(Math.round(i.duration % 60)).padStart(2, '0');
  const L: string[] = [
    `${track.title}${track.artist ? ` — ${track.artist}` : ''}`,
    `Paquete multitrack de Live Stage Assistant (${new Date().toLocaleDateString('es-MX')})`,
    '',
    `Tono: ${i.key}   ·   Tempo: ${i.bpm > 0 ? `${Math.round(i.bpm)} BPM` : 'sin indicar'}   ·   Duración: ${mm}:${ss}`,
    track.edit.semitones || track.edit.speed !== 1
      ? `Pistas con cambios: ${track.edit.semitones > 0 ? '+' : ''}${track.edit.semitones} semitonos, velocidad ${Math.round(track.edit.speed * 100)} %.`
      : 'Pistas en el tono y la velocidad originales.',
    '',
    'QUÉ HAY',
    `- pistas/: ${i.stems.length} archivos de audio. TODOS empiezan en el segundo 0: colócalos alineados al inicio.`,
  ];
  if (i.opts.click) L.push('- pistas/00 Click.wav: metrónomo con los pulsos de la canción (el tiempo fuerte suena más agudo).');
  if (i.hasLyrics) L.push('- letra/: letra.lrc (por renglón), letra-por-palabra.lrc (karaoke), letra.srt (subtítulos), letra.txt.');
  if (i.opts.midi) L.push(`- marcas-y-notas.mid: tempo, ${i.markers} marcas de sección, la letra (eventos «lyric») y las notas del bajo y la melodía.`);
  if (i.opts.reaper) L.push('- *.rpp: proyecto de REAPER con todas las pistas acomodadas, el tempo y las marcas.');
  if (i.opts.slides) L.push('- diapositivas.pptx: la letra en diapositivas (PowerPoint, Google Slides, LibreOffice, OpenLP).');
  L.push(
    '',
    'CÓMO ABRIRLO',
    '- REAPER: descomprime todo en una carpeta y abre el archivo .rpp (las pistas se buscan en «pistas/»).',
    '- Ableton Live, Logic, Studio One, Pro Tools, Cubase: crea un proyecto al tempo indicado, arrastra los archivos de «pistas/» al inicio (compás 1) y arrastra marcas-y-notas.mid para tener las marcas y la letra.',
    '- Apps de secuencias para iglesia (Playback, Prime, etc.): importa los archivos de «pistas/» como canción nueva; el click va aparte.',
    '- Proyección: diapositivas.pptx, o en la app: 🎚 Pistas → 🎤 Letra y karaoke → «Seguir la pista en el proyector».',
    '',
    'Usa este material solo para tu ministerio y con música que tengas derecho a usar.',
  );
  return L.join('\r\n') + '\r\n';
}
