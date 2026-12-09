import { useEffect, useState } from 'react';
import { formatRef } from '../bible/reference';
import { BibleMeta, getChapter } from '../bible/store';
import { BiblePassage, ProjItem } from './model';

/**
 * 📖 «Seguir leyendo»: agrega a un pasaje ya proyectado el versículo siguiente
 * (o el anterior), aunque no se haya elegido al principio. Al final de un
 * capítulo sigue con el próximo; al principio, con el último del anterior.
 */

export type Dir = 'prev' | 'next';

export interface Neighbor {
  c: number;
  v: number;
  t: string;
  /** «Juan 3:17» */
  ref: string;
}

/** La Biblia y el libro de un pasaje (los pasajes viejos solo guardaban la abreviatura y el nombre). */
function source(item: ProjItem, bibles: BibleMeta[]) {
  const p = item.bible;
  if (!p) return null;
  const bible =
    bibles.find((b) => b.id === p.bibleId) ??
    bibles.find((b) => (b.abbr || b.name) === item.subtitle) ??
    bibles.find((b) => b.name === item.subtitle);
  const book = bible?.books.find((b) => (p.n ? b.n === p.n : b.name === p.book));
  return bible && book ? { bible, book } : null;
}

/** El versículo de al lado del pasaje, o null si ya es el principio o el final del libro. */
export async function neighbor(item: ProjItem, dir: Dir, bibles: BibleMeta[]): Promise<Neighbor | null> {
  const src = source(item, bibles);
  const p = item.bible;
  if (!src || !p?.parts.length) return null;
  const { bible, book } = src;
  const part = dir === 'next' ? p.parts[p.parts.length - 1] : p.parts[0];
  const edge = dir === 'next' ? part.verses[part.verses.length - 1] : part.verses[0];
  if (!edge) return null;
  let c = part.c;
  let v = edge.v + (dir === 'next' ? 1 : -1);
  for (let guard = 0; guard < 3; guard++) {
    const vs = (await getChapter(bible.id, book.n, c)) ?? [];
    if (v >= 1 && v <= vs.length) {
      // Algunas Biblias dejan huecos (versículos vacíos): saltarlos
      while (v >= 1 && v <= vs.length && !vs[v - 1]) v += dir === 'next' ? 1 : -1;
      if (v >= 1 && v <= vs.length) return { c, v, t: vs[v - 1], ref: formatRef(book.name, c, [v]) };
    }
    // Pasar al capítulo de al lado
    c += dir === 'next' ? 1 : -1;
    if (c < 1 || c > book.chapters) return null;
    if (dir === 'next') v = 1;
    else v = ((await getChapter(bible.id, book.n, c)) ?? []).length;
  }
  return null;
}

/** El pasaje con el versículo agregado, y su título («Juan 3:16-17»). */
export function withVerse(item: ProjItem, dir: Dir, nb: Neighbor, bibles: BibleMeta[]): { bible: BiblePassage; title: string } {
  const p = item.bible!;
  const parts = p.parts.map((x) => ({ c: x.c, verses: [...x.verses] }));
  const verse = { v: nb.v, t: nb.t };
  const at = dir === 'next' ? parts[parts.length - 1] : parts[0];
  if (at.c === nb.c) {
    if (dir === 'next') at.verses.push(verse);
    else at.verses.unshift(verse);
  } else if (dir === 'next') parts.push({ c: nb.c, verses: [verse] });
  else parts.unshift({ c: nb.c, verses: [verse] });
  const src = source(item, bibles);
  const bible: BiblePassage = { ...p, parts, ...(src ? { bibleId: src.bible.id, n: src.book.n } : {}) };
  return { bible, title: parts.map((x) => formatRef(p.book, x.c, x.verses.map((y) => y.v))).join('; ') };
}

/** Vista previa del versículo de al lado (para el botón). `undefined` mientras carga. */
export function useNeighbor(item: ProjItem | null, dir: Dir, bibles: BibleMeta[] | null): Neighbor | null | undefined {
  const [nb, setNb] = useState<Neighbor | null | undefined>(undefined);
  const key = item?.bible ? `${item.id}|${item.title}|${item.subtitle}` : '';
  useEffect(() => {
    let alive = true;
    setNb(undefined);
    if (!item?.bible || !bibles) {
      setNb(null);
      return;
    }
    void neighbor(item, dir, bibles)
      .then((r) => alive && setNb(r))
      .catch(() => alive && setNb(null));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, dir, bibles]);
  return nb;
}
