import { findBook } from './books';

/**
 * Citas bíblicas como las escribe la gente:
 * «Juan 3:16», «Jn 3.16-18», «1 Co 13:4-7», «Salmo 23», «Sal 23 1»,
 * «Primera de Juan 4:8», «Mt 5:3-12; 6:9-13», «Ro 8:28, 31», «Hch 2:1-3:5».
 */

export interface VerseRange {
  c1: number;
  /** null = desde el principio del capítulo. */
  v1: number | null;
  c2: number;
  /** null = hasta el final del capítulo. */
  v2: number | null;
}

export interface BibleRef {
  book: number;
  /** Vacío = solo el libro (se abre el capítulo 1). */
  ranges: VerseRange[];
}

/** Separa el nombre del libro de los números: «1 Co 13:4» → [«1 Co», «13:4»]. */
function splitBook(q: string): [string, string] {
  const m = /^(\s*(?:[1-3]\s*|i{1,3}\s+)?[^\d]+?)\s*(\d.*)?$/i.exec(q);
  if (!m) return [q, ''];
  return [m[1], m[2] ?? ''];
}

export function parseReference(input: string, extraNames: { n: number; name: string }[] = []): BibleRef | null {
  const q = input.trim();
  if (!q || q.length > 80) return null;
  const [bookPart, rest0] = splitBook(q);
  const book = findBook(bookPart, extraNames);
  if (!book) return null;
  let rest = rest0
    .toLowerCase()
    .replace(/cap[ií]tulo|cap\.?/g, ' ')
    .replace(/vers[ií]culos?|vers\.?|vv?\.?(?=\s*\d)/g, ':')
    .replace(/[–—]/g, '-')
    .replace(/\s+y\s+/g, ',')
    .replace(/(\d)\s*\.\s*(\d)/g, '$1:$2')
    .trim();
  // «Juan 3 16» → 3:16
  if (!rest.includes(':')) rest = rest.replace(/^(\d+)\s+(\d+)/, '$1:$2');
  rest = rest.replace(/\s+/g, '').replace(/:+/g, ':').replace(/^:/, '');
  if (!rest) return { book, ranges: [] };
  if (!/^[\d:,;-]+$/.test(rest)) return null;

  const ranges: VerseRange[] = [];
  for (const group of rest.split(';').filter(Boolean)) {
    let chapter: number | null = null;
    let verseMode = false;
    for (const part of group.split(',').filter(Boolean)) {
      const [a, b] = part.split('-');
      const pa = a.split(':').map(Number);
      const pb = b !== undefined ? b.split(':').map(Number) : null;
      if (pa.some((x) => !Number.isFinite(x) || x <= 0) || (pb && pb.some((x) => !Number.isFinite(x) || x <= 0))) return null;
      let r: VerseRange;
      if (pa.length === 2) {
        // 3:16 · 3:16-18 · 3:16-4:2
        chapter = pa[0];
        verseMode = true;
        if (!pb) r = { c1: pa[0], v1: pa[1], c2: pa[0], v2: pa[1] };
        else if (pb.length === 2) r = { c1: pa[0], v1: pa[1], c2: pb[0], v2: pb[1] };
        else r = { c1: pa[0], v1: pa[1], c2: pa[0], v2: pb[0] };
      } else if (verseMode && chapter !== null) {
        // «, 20» o «, 20-22» después de 3:16 → versículos del mismo capítulo
        if (!pb) r = { c1: chapter, v1: pa[0], c2: chapter, v2: pa[0] };
        else if (pb.length === 2) r = { c1: chapter, v1: pa[0], c2: pb[0], v2: pb[1] };
        else r = { c1: chapter, v1: pa[0], c2: chapter, v2: pb[0] };
      } else {
        // 23 · 1-3 (capítulos completos) · 1-2:5
        chapter = pa[0];
        if (!pb) r = { c1: pa[0], v1: null, c2: pa[0], v2: null };
        else if (pb.length === 2) r = { c1: pa[0], v1: null, c2: pb[0], v2: pb[1] };
        else r = { c1: pa[0], v1: null, c2: pb[0], v2: null };
      }
      if (r.c2 < r.c1 || (r.c1 === r.c2 && r.v1 !== null && r.v2 !== null && r.v2 < r.v1)) return null;
      ranges.push(r);
    }
  }
  return { book, ranges };
}

/** Versículos de un capítulo que caen dentro de la cita (para resaltarlos). */
export function versesInChapter(ref: BibleRef, chapter: number, verseCount: number): number[] {
  const out = new Set<number>();
  for (const r of ref.ranges) {
    if (chapter < r.c1 || chapter > r.c2) continue;
    const from = chapter === r.c1 && r.v1 !== null ? r.v1 : 1;
    const to = chapter === r.c2 && r.v2 !== null ? r.v2 : verseCount;
    if (r.v1 === null && r.v2 === null) continue; // capítulo completo: nada que resaltar
    for (let v = from; v <= Math.min(to, verseCount); v++) out.add(v);
  }
  return [...out].sort((a, b) => a - b);
}

/** [16, 17, 18, 20] → «16-18, 20». */
export function compressVerses(vs: number[]): string {
  const s = [...new Set(vs)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    parts.push(j > i ? `${s[i]}-${s[j]}` : `${s[i]}`);
    i = j;
  }
  return parts.join(', ');
}

/** «Juan 3:16-18, 20» */
export function formatRef(bookName: string, chapter: number, verses: number[] = []): string {
  return verses.length ? `${bookName} ${chapter}:${compressVerses(verses)}` : `${bookName} ${chapter}`;
}
