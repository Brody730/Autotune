import { bandStore } from '../band/bandStore';
import { BOOKS } from '../bible/books';
import { formatRef, parseReference } from '../bible/reference';
import { BibleMeta, getChapter } from '../bible/store';
import { hymnStore } from '../hymnal/hymnStore';
import { store } from '../lib/store';
import { bibleSlides, BiblePassage, charsPerLine, ProjItem, Slide, songSlides, textSlides, Theme, uid } from './model';

/**
 * Lo que arma un elemento nuevo del orden (pasaje de la Biblia, canción o
 * himno, aviso). Lo usan los diálogos de la Proyección y el 📱 control
 * remoto (el celular pide y la compu lo arma con lo que tiene guardado).
 */

export const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

// ── Biblia ──────────────────────────────────────────────────────────────────

const BIBLE_PREF = 'lsa.bible.v';

/** La versión que se usó la última vez (o la primera instalada). */
export function preferredBible(bibles: BibleMeta[]): BibleMeta | undefined {
  let id = '';
  try {
    id = localStorage.getItem(BIBLE_PREF) ?? '';
  } catch {
    /* sin almacenamiento */
  }
  return bibles.find((b) => b.id === id) ?? bibles[0];
}

/** Cita escrita → pasaje listo para el orden (o el motivo por el que no se pudo). */
export async function bibleItem(bible: BibleMeta, text: string, lines: number, aspect: Theme['aspect']): Promise<ProjItem | { error: string }> {
  const ref = parseReference(text, bible.books.map((b) => ({ n: b.n, name: b.name })));
  if (!ref || !ref.ranges.length) return { error: 'Escribe una cita con capítulo, por ejemplo «Juan 3:16-18» o «Salmo 23».' };
  const bm = bible.books.find((b) => b.n === ref.book);
  if (!bm) return { error: `La ${bible.abbr || bible.name} no trae ${BOOKS[ref.book - 1]?.es ?? 'ese libro'}.` };
  // Libros de un capítulo: «Judas 3» es el versículo 3
  const ranges =
    bm.chapters === 1 && ref.ranges.every((r) => r.v1 === null && r.v2 === null) ? ref.ranges.map((r) => ({ c1: 1, v1: r.c1, c2: 1, v2: r.c2 })) : ref.ranges;
  const slides: Slide[] = [];
  const labelParts: string[] = [];
  const passage: BiblePassage = { book: bm.name, bibleId: bible.id, n: bm.n, parts: [] };
  for (const r of ranges) {
    for (let c = r.c1; c <= Math.min(r.c2, bm.chapters); c++) {
      const vs = (await getChapter(bible.id, bm.n, c)) ?? [];
      const from = c === r.c1 && r.v1 !== null ? r.v1 : 1;
      const to = c === r.c2 && r.v2 !== null ? r.v2 : vs.length;
      const sel = vs.map((t, i) => ({ v: i + 1, t })).filter((x) => x.t && x.v >= from && x.v <= to);
      if (!sel.length) continue;
      passage.parts.push({ c, verses: sel });
      slides.push(...bibleSlides(bm.name, c, sel, lines, charsPerLine(aspect)));
      labelParts.push(formatRef(bm.name, c, from === 1 && to === vs.length ? [] : sel.map((x) => x.v)));
    }
  }
  if (!slides.length) return { error: 'No encontré esos versículos.' };
  return { id: uid(), type: 'bible', title: labelParts.join('; '), subtitle: bible.abbr || bible.name, slides, bible: passage };
}

// ── Canciones e himnos ──────────────────────────────────────────────────────

export interface SongSource {
  key: string;
  type: 'song' | 'hymn';
  title: string;
  subtitle: string;
  text: string;
  origin: string;
}

/** Todo lo que tiene letra: Repertorio, bóveda de la banda e Himnario. */
export function songSources(): SongSource[] {
  const out: SongSource[] = [];
  for (const s of Object.values(store.get().songs))
    if (!s.deleted && s.sheet?.trim()) out.push({ key: `r:${s.key}`, type: 'song', title: s.title, subtitle: s.artist, text: s.sheet, origin: '🎵 Repertorio' });
  for (const v of bandStore.get().songs) if (!v.deleted && v.sheet.trim()) out.push({ key: `b:${v.id}`, type: 'song', title: v.title, subtitle: v.artist, text: v.sheet, origin: '👥 Bóveda' });
  for (const h of Object.values(hymnStore.get().hymns))
    if (h.text.trim()) out.push({ key: `h:${h.num}`, type: 'hymn', title: `${h.num}. ${h.title}`, subtitle: 'Himnos de Gloria y Triunfo', text: h.text, origin: '📖 Himnario' });
  return out;
}

/** Buscar por título, artista o número de himno. */
export function searchSongs(all: SongSource[], q: string, limit = 200): SongSource[] {
  const n = norm(q.trim());
  const num = /^\d+$/.test(q.trim()) ? Number(q.trim()) : null;
  return all
    .filter((s) => !n || norm(`${s.title} ${s.subtitle}`).includes(n) || (num !== null && s.key === `h:${num}`))
    .sort((a, b) => a.title.localeCompare(b.title, 'es', { numeric: true }))
    .slice(0, limit);
}

export function songItem(s: SongSource, linesPerSlide: number): ProjItem {
  return { id: uid(), type: s.type, title: s.title, subtitle: s.subtitle, slides: songSlides(s.text, linesPerSlide), source: s.text };
}

// ── Avisos ──────────────────────────────────────────────────────────────────

export function textItem(title: string, text: string): ProjItem | null {
  const t = title.trim() || 'Aviso';
  const slides = textSlides(t, text);
  return slides.length ? { id: uid(), type: 'text', title: t, subtitle: '', slides } : null;
}
