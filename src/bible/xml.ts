/**
 * Lector de XML «por eventos» (tipo SAX), pequeño y sin dependencias.
 * Las Biblias en XML pesan 5–15 MB: así no se arma todo el árbol en memoria
 * y funciona igual en el navegador y en Node (scripts/build-bible-pack.mjs).
 */

export interface XmlHandlers {
  open(name: string, attrs: Record<string, string>, selfClosing: boolean): void;
  close(name: string): void;
  text(t: string): void;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

const ATTR_RE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!s) return out;
  ATTR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR_RE.exec(s))) out[localName(m[1])] = decodeEntities(m[2] ?? m[3] ?? '');
  return out;
}

/** «osis:verse» → «verse» (los formatos usan nombres con o sin espacio de nombres). */
export const localName = (n: string) => {
  const i = n.indexOf(':');
  return i >= 0 ? n.slice(i + 1) : n;
};

export function parseXml(xml: string, h: XmlHandlers): void {
  const len = xml.length;
  let i = 0;
  while (i < len) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) {
      h.text(decodeEntities(xml.slice(i)));
      break;
    }
    if (lt > i) h.text(decodeEntities(xml.slice(i, lt)));
    // Comentarios, CDATA, DOCTYPE y <?xml ?>
    if (xml.startsWith('<!--', lt)) {
      const e = xml.indexOf('-->', lt + 4);
      i = e < 0 ? len : e + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const e = xml.indexOf(']]>', lt + 9);
      h.text(xml.slice(lt + 9, e < 0 ? len : e));
      i = e < 0 ? len : e + 3;
      continue;
    }
    if (xml[lt + 1] === '?' || xml[lt + 1] === '!') {
      const e = xml.indexOf('>', lt + 2);
      i = e < 0 ? len : e + 1;
      continue;
    }
    // Etiqueta: buscar el «>» que la cierra (saltando comillas de atributos)
    let j = lt + 1;
    let quote = '';
    while (j < len) {
      const c = xml[j];
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      j++;
    }
    const body = xml.slice(lt + 1, j);
    i = j + 1;
    if (body[0] === '/') {
      h.close(localName(body.slice(1).trim()));
      continue;
    }
    const selfClosing = body.endsWith('/');
    const inner = selfClosing ? body.slice(0, -1) : body;
    const sp = inner.search(/\s/);
    const name = localName(sp < 0 ? inner : inner.slice(0, sp));
    h.open(name, parseAttrs(sp < 0 ? '' : inner.slice(sp)), selfClosing);
  }
}
