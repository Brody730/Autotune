import { useEffect, useState } from 'react';

/**
 * Imágenes de diapositivas importadas (PowerPoint de las prédicas), guardadas
 * en este dispositivo (IndexedDB, no en localStorage: pesan mucho). Cada
 * diapositiva guarda solo el id; la pantalla del proyector, que es del mismo
 * sitio, las lee de aquí también.
 */

const DB = 'lsa-proj-media';
const STORE = 'media';

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return db().then(
    (d) =>
      new Promise((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const r = run(t.objectStore(STORE));
        t.oncomplete = () => resolve(r ? r.result : undefined);
        t.onerror = () => reject(t.error);
      }),
  );
}

export const putMedia = (id: string, blob: Blob) => tx('readwrite', (s) => void s.put(blob, id));

/** Borra las imágenes de un elemento del orden (sus ids empiezan con «idDelElemento/»). */
export async function deleteMediaOf(itemId: string | null) {
  await tx('readwrite', (s) => {
    const range = itemId ? IDBKeyRange.bound(`${itemId}/`, `${itemId}/￿`) : undefined;
    s.delete(range ?? IDBKeyRange.lowerBound(''));
  }).catch(() => undefined);
  for (const k of [...urls.keys()]) if (!itemId || k.startsWith(`${itemId}/`)) urls.delete(k);
}

const urls = new Map<string, Promise<string | null>>();

/** URL para mostrar la imagen (se carga una vez por ventana). */
export function mediaUrl(id: string): Promise<string | null> {
  let u = urls.get(id);
  if (!u) {
    u = tx<Blob>('readonly', (s) => s.get(id))
      .then((b) => (b ? URL.createObjectURL(b) : null))
      .catch(() => null);
    urls.set(id, u);
  }
  return u;
}

export function useMediaUrl(id: string | undefined | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (id) void mediaUrl(id).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [id]);
  return url;
}
