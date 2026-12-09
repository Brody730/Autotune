import { BOOKS, bookByNum, bookFromOsis, bookFromUsfx, findBook } from './books';
import { parseXml } from './xml';

/**
 * Lectores de Biblias en los formatos que usa OpenLP y compañía:
 * OSIS, Zefania, OpenSong, USFX y Beblia/Holy-Bible-XML (todos XML), más el «paquete» propio de la
 * app (.json), que sirve de respaldo para pasar Biblias a otro dispositivo.
 * Todo se convierte a `BiblePack`: libros → capítulos → versículos.
 */

export type BibleFormat = 'osis' | 'zefania' | 'opensong' | 'usfx' | 'beblia' | 'lsa';

export const FORMAT_NAMES: Record<BibleFormat, string> = {
  osis: 'OSIS',
  zefania: 'Zefania',
  opensong: 'OpenSong',
  usfx: 'USFX',
  beblia: 'Holy-Bible-XML (Beblia)',
  lsa: 'Respaldo de la app (.json)',
};

export interface PackBook {
  /** 1 = Génesis … 66 = Apocalipsis. */
  n: number;
  name: string;
  /** chapters[c - 1][v - 1] = texto del versículo ('' si falta). */
  chapters: string[][];
}

export interface BiblePack {
  format: 'lsa-biblia';
  v: 1;
  name: string;
  abbr: string;
  lang: string;
  /** Derechos / licencia, tal como los trae el archivo. */
  rights: string;
  /** Formato de origen (OSIS, Zefania…). */
  source: string;
  books: PackBook[];
}

export interface ParseResult {
  pack: BiblePack;
  format: BibleFormat;
  verses: number;
  /** Libros que no son de los 66 (deuterocanónicos, etc.) y se omitieron. */
  skippedBooks: string[];
}

/** Lee el archivo respetando su codificación (UTF-8, UTF-16 o Latin-1 en Zefania viejos). */
export function decodeBibleFile(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  const head = new TextDecoder('ascii').decode(b.slice(0, 300));
  const enc = /encoding\s*=\s*["']([\w-]+)["']/i.exec(head)?.[1]?.toLowerCase();
  let label = 'utf-8';
  if (enc && enc !== 'utf-8' && enc !== 'utf8') {
    try {
      new TextDecoder(enc);
      label = enc;
    } catch {
      /* codificación desconocida: se intenta UTF-8 */
    }
  }
  return new TextDecoder(label).decode(buf).replace(/^﻿/, '');
}

export function detectFormat(text: string): BibleFormat | null {
  const t = text.replace(/^﻿/, '').trimStart();
  if (t[0] === '{') return /"format"\s*:\s*"lsa-biblia"/.test(t.slice(0, 400)) ? 'lsa' : null;
  const head = t.slice(0, 6000);
  if (/<XMLBIBLE[\s>]/i.test(head)) return 'zefania';
  if (/<(\w+:)?osis[\s>]/.test(head) || /<(\w+:)?osisText[\s>]/.test(head)) return 'osis';
  if (/<usfx[\s>]/i.test(head)) return 'usfx';
  if (/<bible[\s>]/i.test(head)) {
    const body = t.slice(0, 200000);
    if (/<b\s+n\s*=/i.test(body)) return 'opensong';
    // Beblia / Holy-Bible-XML-Format: <bible translation> → <testament> → <book number> → <chapter number> → <verse number>
    if (/<book\s[^>]*number\s*=/i.test(body)) return 'beblia';
  }
  return null;
}

/** Junta el texto de cada versículo y arma el paquete. */
class Builder {
  private books = new Map<number, { name: string; chapters: Map<number, Map<number, string>> }>();
  skipped = new Set<string>();

  add(book: number, chapter: number, verse: number, text: string) {
    if (!(chapter > 0) || !(verse > 0)) return;
    let b = this.books.get(book);
    if (!b) this.books.set(book, (b = { name: '', chapters: new Map() }));
    let c = b.chapters.get(chapter);
    if (!c) b.chapters.set(chapter, (c = new Map()));
    c.set(verse, (c.get(verse) ?? '') + text);
  }

  setName(book: number, name: string) {
    const n = name.replace(/\s+/g, ' ').trim();
    if (!n) return;
    let b = this.books.get(book);
    if (!b) this.books.set(book, (b = { name: '', chapters: new Map() }));
    if (!b.name) b.name = n;
  }

  build(meta: { name: string; abbr: string; lang: string; rights: string; source: string }): { pack: BiblePack; verses: number } {
    const spanish = /^(es|spa)/i.test(meta.lang) || !meta.lang;
    let verses = 0;
    const books: PackBook[] = [...this.books.entries()]
      .filter(([, b]) => b.chapters.size)
      .sort((a, b) => a[0] - b[0])
      .map(([n, b]) => {
        const maxC = Math.max(...b.chapters.keys());
        const chapters: string[][] = [];
        for (let c = 1; c <= maxC; c++) {
          const vs = b.chapters.get(c);
          const maxV = vs ? Math.max(...vs.keys()) : 0;
          const arr: string[] = [];
          for (let v = 1; v <= maxV; v++) {
            const t = (vs?.get(v) ?? '').replace(/\s+/g, ' ').replace(/\s+([,.;:!?»)])/g, '$1').trim();
            if (t) verses++;
            arr.push(t);
          }
          chapters.push(arr);
        }
        const def = bookByNum(n);
        return { n, name: b.name || (def ? (spanish ? def.es : def.en) : `Libro ${n}`), chapters };
      });
    return { pack: { format: 'lsa-biblia', v: 1, ...meta, books }, verses };
  }
}

const firstInt = (s: string | undefined) => {
  const m = /\d+/.exec(s ?? '');
  return m ? parseInt(m[0], 10) : 0;
};

/** Elementos cuyo texto no es parte del versículo (notas, títulos, referencias cruzadas…). */
const SKIP_OSIS = new Set(['note', 'title', 'header', 'rdg', 'figure']);
const SKIP_ZEF = new Set(['NOTE', 'XREF', 'CAPTION', 'PROLOG', 'REMARK', 'MEDIA', 'note', 'xref', 'caption', 'prolog', 'remark']);
const SKIP_USFX = new Set(['f', 'fe', 'x', 'ef', 'ex', 'rem', 'id', 'ide', 'h', 'toc', 's', 'd', 'ms', 'mr', 'r', 'sp', 'cl', 'ca', 'va', 'vp', 'fig', 'periph', 'note', 'cp', 'languageCode', 'restype']);

/** Contador para ignorar el texto dentro de los elementos que no son versículo. */
function skipper(skipSet: Set<string>) {
  let depth = 0;
  return {
    get on() {
      return depth > 0;
    },
    open(name: string, selfClosing: boolean) {
      if (selfClosing) return;
      if (depth > 0) depth++;
      else if (skipSet.has(name)) depth = 1;
    },
    close() {
      if (depth > 0) depth--;
    },
  };
}

function parseZefania(xml: string, out: Builder) {
  const meta = { name: '', abbr: '', lang: '', rights: '' };
  let book = 0;
  let chapter = 0;
  let verse = 0;
  let info = false;
  let infoField = '';
  const sk = skipper(SKIP_ZEF);
  parseXml(xml, {
    open(name, a, sc) {
      const u = name.toUpperCase();
      if (u === 'INFORMATION') info = !sc;
      else if (info) infoField = name.toLowerCase();
      sk.open(name, sc);
      if (sk.on) return;
      if (u === 'BIBLEBOOK') {
        const n = firstInt(a.bnumber);
        book = n >= 1 && n <= 66 ? n : 0;
        if (!book) out.skipped.add(a.bname || `n.º ${a.bnumber}`);
        else if (a.bname) out.setName(book, a.bname);
      } else if (u === 'CHAPTER') chapter = firstInt(a.cnumber);
      else if (u === 'VERS') verse = sc ? 0 : firstInt(a.vnumber);
      else if (u === 'BR' && verse && book) out.add(book, chapter, verse, ' ');
    },
    close(name) {
      const u = name.toUpperCase();
      const wasSkipping = sk.on;
      sk.close();
      if (u === 'INFORMATION') info = false;
      else if (info) infoField = '';
      if (wasSkipping) return;
      if (u === 'VERS') verse = 0;
    },
    text(t) {
      if (info && infoField) {
        const v = t.trim();
        if (!v) return;
        if (infoField === 'title' && !meta.name) meta.name = v;
        else if (infoField === 'identifier' && !meta.abbr) meta.abbr = v;
        else if (infoField === 'language' && !meta.lang) meta.lang = v;
        else if (infoField === 'rights' && !meta.rights) meta.rights = v;
        return;
      }
      if (!sk.on && book && verse) out.add(book, chapter, verse, t);
    },
  });
  return meta;
}

function parseOsis(xml: string, out: Builder) {
  const meta = { name: '', abbr: '', lang: '', rights: '' };
  let cur: { b: number; c: number; v: number } | null = null;
  let containerVerse = false;
  const sk = skipper(SKIP_OSIS);
  const path: string[] = [];
  let works = 0;
  parseXml(xml, {
    open(name, a, sc) {
      if (!sc) path.push(name);
      if (name === 'osisText' && a.lang) meta.lang = a.lang;
      if (name === 'work') works++;
      sk.open(name, sc);
      if (sk.on) return;
      if (name === 'verse') {
        if (a.eID) {
          cur = null;
          return;
        }
        const id = (a.osisID || a.sID || '').split(/\s+/)[0];
        const [code, c, v] = id.split('.');
        const b = code ? bookFromOsis(code) : null;
        if (!b) {
          if (code) out.skipped.add(code);
          cur = null;
          return;
        }
        cur = { b, c: parseInt(c, 10), v: parseInt(v, 10) };
        containerVerse = !sc && !a.sID;
      } else if (name === 'div' && a.type === 'book' && a.osisID) {
        // Nombre del libro: lo da el <title> de la división, que se ignora; se usa la tabla
        cur = null;
      }
    },
    close(name) {
      path.pop();
      const wasSkipping = sk.on;
      sk.close();
      if (wasSkipping) return;
      if (name === 'verse' && containerVerse) {
        cur = null;
        containerVerse = false;
      }
    },
    text(t) {
      // Datos de la versión en <header><work>
      const n = path.length;
      if (n >= 2 && path[n - 2] === 'work' && works === 1) {
        const v = t.trim();
        if (!v) return;
        const field = path[n - 1];
        if (field === 'title' && !meta.name) meta.name = v;
        else if (field === 'identifier' && !meta.abbr) meta.abbr = v.replace(/^Bible\./i, '');
        else if (field === 'rights' && !meta.rights) meta.rights = v;
        else if (field === 'language' && !meta.lang) meta.lang = v;
        return;
      }
      if (!sk.on && cur) out.add(cur.b, cur.c, cur.v, t);
    },
  });
  return meta;
}

function parseUsfx(xml: string, out: Builder) {
  const meta = { name: '', abbr: '', lang: '', rights: '' };
  let book = 0;
  let chapter = 0;
  let verse = 0;
  let capture: 'h' | 'toc1' | 'toc2' | 'lang' | null = null;
  let buf = '';
  const names = new Map<number, { h?: string; toc1?: string; toc2?: string }>();
  const sk = skipper(SKIP_USFX);
  parseXml(xml, {
    open(name, a, sc) {
      if (!sc && !sk.on) {
        if (name === 'h' && book) capture = 'h';
        else if (name === 'toc' && book && (a.level === '1' || a.level === '2')) capture = a.level === '1' ? 'toc1' : 'toc2';
        else if (name === 'languageCode') capture = 'lang';
        if (capture) {
          buf = '';
          return;
        }
      }
      sk.open(name, sc);
      if (sk.on) return;
      if (name === 'book') {
        const n = bookFromUsfx(a.id || '');
        book = n ?? 0;
        if (!n && a.id) out.skipped.add(a.id);
        chapter = 0;
        verse = 0;
      } else if (name === 'c') {
        chapter = firstInt(a.id);
        verse = 0;
      } else if (name === 'v') verse = firstInt(a.id);
      else if (name === 've') verse = 0;
    },
    close(name) {
      if (capture && (name === 'h' || name === 'toc' || name === 'languageCode')) {
        const v = buf.replace(/\s+/g, ' ').trim();
        if (capture === 'lang') meta.lang = v;
        else if (book) {
          const e = names.get(book) ?? {};
          e[capture] = v;
          names.set(book, e);
        }
        capture = null;
        return;
      }
      sk.close();
      if (name === 'book') verse = 0;
    },
    text(t) {
      if (capture) buf += t;
      else if (!sk.on && book && verse) out.add(book, chapter, verse, t);
    },
  });
  for (const [n, e] of names) out.setName(n, e.h || e.toc2 || e.toc1 || '');
  return meta;
}

function parseOpenSong(xml: string, out: Builder) {
  // El número del libro sale de su nombre; si no se reconoce, de su posición (archivos de 66 libros)
  const bookTags = [...xml.matchAll(/<b\s+n\s*=\s*["']([^"']*)["']/gi)].map((m) => m[1]);
  const full = bookTags.length === 66;
  let idx = 0;
  let book = 0;
  let chapter = 0;
  let verse = 0;
  parseXml(xml, {
    open(name, a, sc) {
      if (name === 'b') {
        idx++;
        const byName = a.n ? findBook(a.n) : null;
        book = full ? byName ?? idx : byName ?? 0;
        if (!book) out.skipped.add(a.n || `#${idx}`);
        else if (a.n) out.setName(book, a.n);
      } else if (name === 'c') chapter = firstInt(a.n);
      else if (name === 'v') verse = sc ? 0 : firstInt(a.n);
    },
    close(name) {
      if (name === 'v') verse = 0;
    },
    text(t) {
      if (book && verse) out.add(book, chapter, verse, t);
    },
  });
  return { name: '', abbr: '', lang: '', rights: '' };
}

/**
 * Beblia «Holy-Bible-XML-Format» (github.com/Beblia/Holy-Bible-XML-Format):
 * los libros vienen numerados 1–66 (los que pasan de 66 son deuterocanónicos).
 * Los datos de la versión están en los atributos de <bible>: translation, status (derechos), link.
 */
function parseBeblia(xml: string, out: Builder) {
  const meta = { name: '', abbr: '', lang: '', rights: '' };
  let book = 0;
  let chapter = 0;
  let verse = 0;
  parseXml(xml, {
    open(name, a, sc) {
      const u = name.toLowerCase();
      if (u === 'bible') {
        // «Spanish RVR 1960 (Más información sobre…)» → «Spanish RVR 1960»
        meta.name = (a.translation || a.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
        meta.rights = (a.status || a.copyright || '').trim();
        meta.lang = (a.language || a.lang || '').trim();
        // «Spanish RVR 1960» → idioma «es», nombre «RVR 1960»
        if (/^(spanish|español|espanol)\s+\S/i.test(meta.name)) {
          if (!meta.lang) meta.lang = 'es';
          meta.name = meta.name.replace(/^\S+\s+/, '');
        }
        // «…/GEN.3.RVR1960» → «RVR1960»
        const m = /\/[A-Z0-9]{3}\.\d+\.([\w-]+)\s*$/i.exec(a.link || '');
        meta.abbr = (a.abbreviation || a.abbr || m?.[1] || '').trim();
      } else if (u === 'book') {
        const n = firstInt(a.number);
        book = n >= 1 && n <= 66 ? n : 0;
        if (!book) out.skipped.add(a.name || `n.º ${a.number}`);
        else if (a.name) out.setName(book, a.name);
        chapter = 0;
        verse = 0;
      } else if (u === 'chapter') {
        chapter = firstInt(a.number);
        verse = 0;
      } else if (u === 'verse') verse = sc ? 0 : firstInt(a.number);
    },
    close(name) {
      const u = name.toLowerCase();
      if (u === 'verse') verse = 0;
      else if (u === 'book') book = 0;
    },
    text(t) {
      if (book && verse) out.add(book, chapter, verse, t);
    },
  });
  return meta;
}

function fromPack(text: string): ParseResult {
  const p = JSON.parse(text) as BiblePack;
  if (p.format !== 'lsa-biblia' || !Array.isArray(p.books)) throw new Error('El archivo .json no es un respaldo de Biblia de esta app.');
  let verses = 0;
  const books = p.books
    .filter((b) => b && b.n >= 1 && b.n <= 66 && Array.isArray(b.chapters))
    .map((b) => ({
      n: b.n,
      name: String(b.name || BOOKS[b.n - 1].es),
      chapters: b.chapters.map((c) => (Array.isArray(c) ? c.map((v) => String(v ?? '')) : [])),
    }));
  for (const b of books) for (const c of b.chapters) for (const v of c) if (v) verses++;
  return {
    pack: { format: 'lsa-biblia', v: 1, name: p.name || '', abbr: p.abbr || '', lang: p.lang || '', rights: p.rights || '', source: p.source || 'JSON', books },
    format: 'lsa',
    verses,
    skippedBooks: [],
  };
}

/** «spa-rv1909.usfx.xml» → «spa-rv1909» (nombre provisional si el archivo no trae título). */
const baseName = (f: string) => f.replace(/\.(xml|json|txt)$/i, '').replace(/\.(usfx|osis|zefania|opensong|beblia)$/i, '');

export function parseBible(text: string, fileName = ''): ParseResult {
  const format = detectFormat(text);
  if (!format) {
    throw new Error('No reconozco el formato. Acepto Biblias en XML OSIS, Zefania, OpenSong, USFX (las que usa OpenLP) o Holy-Bible-XML (Beblia), y respaldos .json de esta app.');
  }
  if (format === 'lsa') return fromPack(text);
  const out = new Builder();
  const parsers = { zefania: parseZefania, osis: parseOsis, usfx: parseUsfx, opensong: parseOpenSong, beblia: parseBeblia };
  const meta = parsers[format](text, out);
  const { pack, verses } = out.build({
    name: meta.name || baseName(fileName) || 'Biblia sin nombre',
    abbr: meta.abbr,
    lang: meta.lang,
    rights: meta.rights,
    source: FORMAT_NAMES[format],
  });
  if (!verses) throw new Error(`El archivo parece ${FORMAT_NAMES[format]}, pero no encontré versículos.`);
  return { pack, format, verses, skippedBooks: [...out.skipped] };
}
