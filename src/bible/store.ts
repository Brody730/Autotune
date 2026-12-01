import { useEffect, useState } from 'react';
import { BiblePack } from './formats';

/**
 * Biblias guardadas en este dispositivo (IndexedDB): funcionan sin internet.
 * Cada capítulo es un registro (una Biblia completa son ~1,189 registros y
 * unos 4–5 MB de texto).
 */

export interface BibleMeta {
  id: string;
  name: string;
  abbr: string;
  lang: string;
  rights: string;
  source: string;
  books: { n: number; name: string; chapters: number }[];
  verses: number;
  added: number;
  /** Viene incluida con la app (p. ej. «rv1909»). */
  builtin?: string;
}

interface ChapterRec {
  id: string;
  b: number;
  c: number;
  verses: string[];
}

const DB = 'lsa-biblias';
const META = 'meta';
const CH = 'chapters';

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META, { keyPath: 'id' });
      req.result.createObjectStore(CH, { keyPath: ['id', 'b', 'c'] });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(stores, mode);
        const r = fn(t);
        t.oncomplete = () => resolve(r ? (r.result as T) : (undefined as T));
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error ?? new Error('No hay espacio para guardar la Biblia en este dispositivo.'));
      }),
  );
}

const range = (id: string) => IDBKeyRange.bound([id, 0, 0], [id, 10000, 10000]);
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'biblia';

export async function listBibles(): Promise<BibleMeta[]> {
  const all = await tx<BibleMeta[]>([META], 'readonly', (t) => t.objectStore(META).getAll());
  return all.sort((a, b) => a.added - b.added);
}

export async function saveBible(pack: BiblePack, builtin?: string): Promise<BibleMeta> {
  const existing = await listBibles();
  let id = builtin ?? slug(pack.abbr || pack.name);
  if (!builtin) {
    const base = id;
    for (let i = 2; existing.some((e) => e.id === id); i++) id = `${base}-${i}`;
  }
  const meta: BibleMeta = {
    id,
    name: pack.name.trim() || 'Biblia',
    abbr: pack.abbr.trim(),
    lang: pack.lang,
    rights: pack.rights.trim(),
    source: pack.source,
    books: pack.books.map((b) => ({ n: b.n, name: b.name, chapters: b.chapters.length })),
    verses: pack.books.reduce((s, b) => s + b.chapters.reduce((t, c) => t + c.filter(Boolean).length, 0), 0),
    added: Date.now(),
    builtin,
  };
  await tx([META, CH], 'readwrite', (t) => {
    const ch = t.objectStore(CH);
    ch.delete(range(id));
    for (const b of pack.books) b.chapters.forEach((verses, i) => ch.put({ id, b: b.n, c: i + 1, verses } satisfies ChapterRec));
    t.objectStore(META).put(meta);
  });
  cache.delete(id);
  notify();
  return meta;
}

export async function updateBible(id: string, patch: Partial<Pick<BibleMeta, 'name' | 'abbr' | 'rights'>>) {
  await tx([META], 'readwrite', (t) => {
    const s = t.objectStore(META);
    const g = s.get(id);
    g.onsuccess = () => g.result && s.put({ ...g.result, ...patch });
  });
  notify();
}

export async function deleteBible(id: string) {
  await tx([META, CH], 'readwrite', (t) => {
    t.objectStore(META).delete(id);
    t.objectStore(CH).delete(range(id));
  });
  cache.delete(id);
  notify();
}

export async function getChapter(id: string, b: number, c: number): Promise<string[] | null> {
  const full = cache.get(id);
  if (full) return full.get(b)?.[c - 1] ?? null;
  const r = await tx<ChapterRec | undefined>([CH], 'readonly', (t) => t.objectStore(CH).get([id, b, c]));
  return r?.verses ?? null;
}

/** Toda la Biblia en memoria (para buscar palabras); se carga una vez por versión. */
const cache = new Map<string, Map<number, string[][]>>();
export async function loadAll(id: string): Promise<Map<number, string[][]>> {
  const hit = cache.get(id);
  if (hit) return hit;
  const recs = await tx<ChapterRec[]>([CH], 'readonly', (t) => t.objectStore(CH).getAll(range(id)));
  const m = new Map<number, string[][]>();
  for (const r of recs) {
    let arr = m.get(r.b);
    if (!arr) m.set(r.b, (arr = []));
    arr[r.c - 1] = r.verses;
  }
  cache.set(id, m);
  return m;
}

/** Respaldo .json de una versión (para pasarla a otro dispositivo). */
export async function exportPack(id: string): Promise<Blob> {
  const meta = (await listBibles()).find((b) => b.id === id);
  if (!meta) throw new Error('No encontré esa versión.');
  const all = await loadAll(id);
  const pack: BiblePack = {
    format: 'lsa-biblia',
    v: 1,
    name: meta.name,
    abbr: meta.abbr,
    lang: meta.lang,
    rights: meta.rights,
    source: meta.source,
    books: meta.books.map((b) => ({ n: b.n, name: b.name, chapters: (all.get(b.n) ?? []).map((c) => c ?? []) })),
  };
  return new Blob([JSON.stringify(pack)], { type: 'application/json' });
}

export function useBibles(): BibleMeta[] | null {
  const [list, setList] = useState<BibleMeta[] | null>(null);
  useEffect(() => {
    const load = () => void listBibles().then(setList).catch(() => setList([]));
    load();
    listeners.add(load);
    return () => {
      listeners.delete(load);
    };
  }, []);
  return list;
}

/** La Reina-Valera 1909 (dominio público) viene con la app y se instala con un clic. */
export const BUILTIN = {
  id: 'rv1909',
  name: 'Reina-Valera 1909',
  url: `${import.meta.env.BASE_URL}biblias/rv1909.json`,
  size: '1.3 MB',
};

export async function installBuiltin(): Promise<BibleMeta> {
  const res = await fetch(BUILTIN.url);
  if (!res.ok) throw new Error(`No se pudo descargar la ${BUILTIN.name} (${res.status}). Revisa tu conexión.`);
  const pack = (await res.json()) as BiblePack;
  navigator.storage?.persist?.().catch(() => undefined);
  return saveBible(pack, BUILTIN.id);
}
