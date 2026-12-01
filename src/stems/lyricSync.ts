import { splitSections } from '../hymnal/model';
import { Slide } from '../projection/model';
import { parseLrc } from '../song/lyrics';

/**
 * Letra sincronizada de una pista (tipo karaoke): cada renglón con su
 * segundo de inicio y la sección a la que pertenece (Estrofa, Coro…).
 * Los tiempos están en el tiempo ORIGINAL de la canción (sin el cambio de
 * velocidad), igual que el análisis y la letra de LRCLIB.
 */

export interface SyncLine {
  /** Segundo de inicio, o null si todavía no se marcó. */
  t: number | null;
  text: string;
  section: string;
}

export interface LyricSync {
  lines: SyncLine[];
  updated: number;
}

/** Sección por omisión cuando la letra no trae encabezados. */
export const NO_SECTION = 'Letra';

/** Al marcar «al ritmo» se pulsa un poco tarde: se adelanta este tanto. */
export const TAP_LEAD = 0.15;

export function fmtStamp(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

const STAMP = /^\s*\[(\d{1,2}):(\d{1,2}(?:[.:]\d{1,3})?)\]\s*/;
const HEADER = /^\s*\[([^\]\d:][^\]]*)\]\s*$/;

/**
 * Texto para editar a mano:
 *   [Coro]                    ← sección (renglón solo entre corchetes)
 *   [00:42.10] Cuán precioso  ← renglón con tiempo
 *   Sin tiempo todavía        ← renglón sin marcar
 */
export function syncToText(lines: SyncLine[]): string {
  let sec = '';
  const out: string[] = [];
  for (const l of lines) {
    if (l.section !== sec) {
      if (out.length) out.push('');
      if (l.section !== NO_SECTION || sec) out.push(`[${l.section}]`);
      sec = l.section;
    }
    out.push(l.t !== null ? `[${fmtStamp(l.t)}] ${l.text}` : l.text);
  }
  return out.join('\n');
}

export function syncFromText(text: string): SyncLine[] {
  let section = NO_SECTION;
  const out: SyncLine[] = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    if (!raw.trim()) continue;
    const h = HEADER.exec(raw);
    if (h) {
      section = h[1].trim() || NO_SECTION;
      continue;
    }
    const m = STAMP.exec(raw);
    const t = m ? Number(m[1]) * 60 + Number(m[2].replace(':', '.')) : null;
    const body = (m ? raw.slice(m[0].length) : raw).trim();
    if (body) out.push({ t, text: body, section });
  }
  return out;
}

/** LRC estándar (solo los renglones con tiempo), para otros programas y para el resto de la app. */
export function syncToLrc(lines: SyncLine[], meta: { title?: string; artist?: string } = {}): string {
  const head = [meta.title ? `[ti:${meta.title}]` : '', meta.artist ? `[ar:${meta.artist}]` : ''].filter(Boolean);
  const body = lines.filter((l) => l.t !== null).map((l) => `[${fmtStamp(l.t!)}]${l.text}`);
  return [...head, ...body].join('\n');
}

/**
 * Letra inicial de una pista: la sincronización guardada; si no, la de
 * LRCLIB (con tiempos); si no, la del cifrado (con sus secciones, sin tiempos).
 */
export function initialSync(track: { sync?: LyricSync; lrc: string | null; sheet: string }): SyncLine[] {
  if (track.sync?.lines.length) return track.sync.lines;
  if (track.lrc) {
    const lrc = parseLrc(track.lrc);
    if (lrc.length) return lrc.map((l) => ({ t: l.t, text: l.text, section: NO_SECTION }));
  }
  return fromSheet(track.sheet);
}

/** Renglones de letra de un cifrado, con su sección y sin tiempos. */
export function fromSheet(sheet: string): SyncLine[] {
  if (!sheet.trim()) return [];
  return splitSections(sheet).flatMap((s) =>
    s.lines
      .map((l) => l.lyric.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .map((text) => ({ t: null, text, section: s.label })),
  );
}

/** Renglón que suena en el segundo `t` (-1 antes del primero). */
export function lineAt(lines: SyncLine[], t: number): number {
  let idx = -1;
  for (let i = 0; i < lines.length; i++) {
    const lt = lines[i].t;
    if (lt === null) continue;
    if (lt <= t + 0.03) idx = i;
    else break;
  }
  return idx;
}

/** Tiempo en que termina el renglón i (empieza el siguiente con tiempo), o null. */
export function lineEnd(lines: SyncLine[], i: number): number | null {
  for (let k = i + 1; k < lines.length; k++) if (lines[k].t !== null) return lines[k].t;
  return null;
}

/** ¿Los tiempos van en orden? (si no, la letra «salta» hacia atrás) */
export function outOfOrder(lines: SyncLine[]): number[] {
  const bad: number[] = [];
  let last = -1;
  lines.forEach((l, i) => {
    if (l.t === null) return;
    if (l.t < last) bad.push(i);
    else last = l.t;
  });
  return bad;
}

/** Mueve todos los tiempos (p. ej. si la letra va un poco adelantada). */
export const shiftAll = (lines: SyncLine[], d: number): SyncLine[] => lines.map((l) => (l.t === null ? l : { ...l, t: Math.max(0, l.t + d) }));

/**
 * Diapositivas para la Proyección, con el segundo en que empieza cada una.
 * Se corta al cambiar de sección, al llenar los renglones por diapositiva o
 * cuando hay una pausa larga (instrumental) entre renglones.
 */
export function slidesWithTimes(lines: SyncLine[], linesPerSlide = 4, gap = 5): { slides: Slide[]; times: (number | null)[] } {
  const slides: Slide[] = [];
  const times: (number | null)[] = [];
  let cur: SyncLine[] = [];
  const flush = () => {
    if (!cur.length) return;
    slides.push({ section: cur[0].section, text: cur.map((l) => l.text).join('\n') });
    times.push(cur.find((l) => l.t !== null)?.t ?? null);
    cur = [];
  };
  for (const l of lines) {
    const prev = cur[cur.length - 1];
    const longPause = prev && prev.t !== null && l.t !== null && l.t - prev.t > gap;
    if (prev && (prev.section !== l.section || cur.length >= linesPerSlide || longPause)) flush();
    cur.push(l);
  }
  flush();
  return { slides, times };
}

/** Diapositiva que toca en el segundo `t` según sus tiempos de inicio. */
export function slideAt(times: (number | null)[], t: number): number {
  let idx = -1;
  for (let i = 0; i < times.length; i++) {
    const s = times[i];
    if (s === null) continue;
    if (s <= t + 0.05) idx = i;
    else break;
  }
  return idx;
}
