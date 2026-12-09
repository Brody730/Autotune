import { BOOKS, findBook, normBookName } from './books';
import { searchWords } from './search';
import { BibleMeta, getChapter } from './store';

/**
 * Sugerencias mientras se escribe una cita o unas palabras:
 * - «jua», «1 co», «sal» → libros («Juan», «1 Corintios», «Salmos»).
 * - «Juan 3» → capítulos (3, 30, 31…) con su primer versículo.
 * - «Juan 3:1» → versículos (1, 10–19…) con su texto; «Juan 3:16-1» → hasta dónde.
 * - «no temas», «jehová es mi pastor» → versículos que tienen esas palabras.
 */

export interface Suggestion {
  kind: 'book' | 'chapter' | 'verse' | 'text';
  /** Lo que se muestra en negritas: «Juan», «Juan 3», «Juan 3:16». */
  label: string;
  /** Texto de apoyo: «21 capítulos» o el versículo. */
  detail: string;
  /** Lo que queda escrito al elegirla. */
  value: string;
  /** true = ya es una cita lista para agregar (no hace falta seguir escribiendo). */
  done: boolean;
  /** Palabras a resaltar en `detail` (búsqueda por texto). */
  terms?: string[];
}

const MAX = 8;
/** Versículos encontrados por palabras (la lista tiene barra para verlos todos). */
const MAX_TEXT = 12;
const clip = (s: string, n = 110) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

/** Libros cuyo nombre (o abreviatura) empieza con lo escrito. */
function matchBooks(bible: BibleMeta, q: string): BibleMeta['books'] {
  const k = normBookName(q);
  if (!k) return [];
  const score = (n: number, name: string) => {
    const def = BOOKS[n - 1];
    const keys = [normBookName(name), def ? normBookName(def.es) : ''].filter(Boolean);
    // «corintios» también encuentra «1 Corintios» y «2 Corintios»
    const bare = keys.map((x) => x.replace(/^[1-3]/, ''));
    if (keys.some((x) => x.startsWith(k))) return 0;
    if (def?.esAbbr.includes(k)) return 1;
    if (k.length >= 3 && bare.some((x) => x.startsWith(k))) return 2;
    return -1;
  };
  return bible.books
    .map((b) => ({ b, s: score(b.n, b.name) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || a.b.n - b.b.n)
    .map((x) => x.b);
}

/** Números del 1 al `max` que empiezan con lo escrito («1» → 1, 10, 11…). */
function numbersStarting(prefix: string, max: number, min = 1): number[] {
  const out: number[] = [];
  for (let i = min; i <= max && out.length < MAX; i++) if (!prefix || String(i).startsWith(prefix)) out.push(i);
  return out;
}

export async function suggestBible(bible: BibleMeta, input: string): Promise<Suggestion[]> {
  const q = input.replace(/\s+/g, ' ').trimStart();
  if (!q.trim()) return [];
  const names = bible.books.map((b) => ({ n: b.n, name: b.name }));

  // ¿Libro + números? «1 Co 13:4-», «Juan 3», «Sal 23 1»
  const bm = /^((?:[1-3]\s*)?[^\d]+?)\s*(\d.*)$/.exec(q);
  const nm = bm ? /^(\d+)\s*(?:([:. ])\s*(\d*)\s*(?:-\s*(\d*))?)?\s*$/.exec(bm[2]) : null;
  if (bm && nm) {
    const n = findBook(bm[1], names);
    const book = n ? bible.books.find((b) => b.n === n) : undefined;
    if (book) {
      const [, chStr, sep, vStr = '', endStr] = nm;
      const hasVerse = sep !== undefined;
      // Libros de un capítulo («Judas 3»): el número es el versículo
      if (book.chapters === 1 && !hasVerse) {
        const vs = (await getChapter(bible.id, book.n, 1)) ?? [];
        return numbersStarting(chStr, vs.length).map((v) => ({
          kind: 'verse',
          label: `${book.name} ${v}`,
          detail: clip(vs[v - 1] ?? ''),
          value: `${book.name} ${v}`,
          done: true,
        }));
      }
      if (!hasVerse) {
        const out: Suggestion[] = [];
        for (const c of numbersStarting(chStr, book.chapters)) {
          const vs = (await getChapter(bible.id, book.n, c)) ?? [];
          out.push({
            kind: 'chapter',
            label: `${book.name} ${c}`,
            detail: `${vs.length} versículos · ${clip(vs[0] ?? '', 80)}`,
            value: `${book.name} ${c}:`,
            done: false,
          });
        }
        return out;
      }
      const c = parseInt(chStr, 10);
      if (!(c >= 1 && c <= book.chapters)) return [];
      const vs = (await getChapter(bible.id, book.n, c)) ?? [];
      if (endStr !== undefined) {
        // «Juan 3:16-1» → 16-17, 16-18, 16-19…
        const v1 = parseInt(vStr, 10);
        if (!(v1 >= 1 && v1 < vs.length)) return [];
        return numbersStarting(endStr, vs.length, v1 + 1).map((v2) => ({
          kind: 'verse',
          label: `${book.name} ${c}:${v1}-${v2}`,
          detail: `${v2 - v1 + 1} versículos · termina: ${clip(vs[v2 - 1] ?? '', 80)}`,
          value: `${book.name} ${c}:${v1}-${v2}`,
          done: true,
        }));
      }
      return numbersStarting(vStr, vs.length).map((v) => ({
        kind: 'verse',
        label: `${book.name} ${c}:${v}`,
        detail: clip(vs[v - 1] ?? ''),
        value: `${book.name} ${c}:${v}`,
        done: true,
      }));
    }
  }

  // Solo letras: libros y, si parece una frase, versículos que la contienen
  const out: Suggestion[] = [];
  if (!/\d.*\d|:/.test(q) && q.trim().length <= 30) {
    for (const b of matchBooks(bible, q.trim()).slice(0, 5)) {
      out.push({
        kind: 'book',
        label: b.name,
        detail: b.chapters === 1 ? '1 capítulo' : `${b.chapters} capítulos`,
        value: `${b.name} `,
        done: false,
      });
    }
  }
  const letters = q.replace(/[^\p{L}]/gu, '');
  // Frases: sin números y más largas que una abreviatura («sal», «jn» solo buscan libros)
  if (letters.length >= 3 && !/\d/.test(q) && !/^\s*\S{1,3}\s*$/.test(q)) {
    // Primero la frase exacta («no temas»), después los que tienen todas las palabras
    const words = q.trim().split(/\s+/);
    const phrase = words.length > 1 && !q.includes('"') ? await searchWords(bible.id, `"${q.trim()}"`, MAX_TEXT) : null;
    const loose = !phrase || phrase.hits.length < MAX_TEXT ? await searchWords(bible.id, q, MAX_TEXT) : null;
    const seen = new Set<string>();
    for (const r of [phrase, loose]) {
      if (!r) continue;
      for (const h of r.hits) {
        const name = bible.books.find((b) => b.n === h.b)?.name ?? BOOKS[h.b - 1]?.es ?? '';
        const ref = `${name} ${h.c}:${h.v}`;
        if (seen.has(ref) || seen.size >= MAX_TEXT) continue;
        seen.add(ref);
        // En la búsqueda suelta no se resaltan «es», «mi»… (salen dentro de otras palabras)
        const terms = r === phrase ? r.terms : r.terms.filter((t) => t.length > 2);
        out.push({ kind: 'text', label: ref, detail: clip(h.text, 140), value: ref, done: true, terms });
      }
    }
  }
  return out;
}
