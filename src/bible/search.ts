import { loadAll } from './store';

/** Sin acentos y en minúsculas (para buscar «jehova» y encontrar «JEHOVÁ»). */
export const normText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export interface Hit {
  b: number;
  c: number;
  v: number;
  text: string;
}

const normCache = new Map<string, Map<number, string[][]>>();

/**
 * Busca versículos que contengan todas las palabras (sin importar acentos ni
 * mayúsculas). Entre comillas busca la frase exacta: «"no temas"».
 */
export async function searchWords(id: string, query: string, limit = 300): Promise<{ hits: Hit[]; total: number; terms: string[] }> {
  const phrases = [...query.matchAll(/"([^"]+)"/g)].map((m) => normText(m[1]).trim()).filter(Boolean);
  const words = normText(query.replace(/"[^"]*"/g, ' '))
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1);
  const terms = [...phrases, ...words];
  if (!terms.length) return { hits: [], total: 0, terms };
  const all = await loadAll(id);
  let norm = normCache.get(id);
  if (!norm) {
    norm = new Map([...all].map(([b, chs]) => [b, chs.map((vs) => (vs ?? []).map(normText))]));
    normCache.set(id, norm);
  }
  const hits: Hit[] = [];
  let total = 0;
  for (const b of [...all.keys()].sort((x, y) => x - y)) {
    const chs = norm.get(b)!;
    chs.forEach((vs, ci) =>
      vs.forEach((t, vi) => {
        if (!t || !terms.every((w) => t.includes(w))) return;
        total++;
        if (hits.length < limit) hits.push({ b, c: ci + 1, v: vi + 1, text: all.get(b)![ci][vi] });
      }),
    );
  }
  return { hits, total, terms };
}

/** Partes del texto para resaltar las palabras buscadas: [texto, ¿coincide?][]. */
export function highlight(text: string, terms: string[]): [string, boolean][] {
  if (!terms.length) return [[text, false]];
  // Mapa carácter normalizado → carácter original (la mayoría de letras mide 1)
  let norm = '';
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const n = normText(text[i]);
    for (let k = 0; k < n.length; k++) map.push(i);
    norm += n;
  }
  const marks = new Array(text.length).fill(false);
  for (const t of terms) {
    let from = 0;
    for (let at = norm.indexOf(t, from); at >= 0; at = norm.indexOf(t, from)) {
      for (let k = at; k < at + t.length; k++) marks[map[k]] = true;
      from = at + t.length;
    }
  }
  const out: [string, boolean][] = [];
  for (let i = 0; i < text.length; i++) {
    const last = out[out.length - 1];
    if (last && last[1] === marks[i]) last[0] += text[i];
    else out.push([text[i], marks[i]]);
  }
  return out;
}
