import { readZip, ZipFile } from '../lib/unzip';
import { putMedia } from './media';
import { ProjItem, Slide, uid } from './model';

/**
 * 📊 Importar un PowerPoint (.pptx), p. ej. la prédica que manda el pastor.
 * De cada diapositiva (en orden, sin las ocultas) se saca:
 *  - el texto de los cuadros (sin número de página, fecha ni pie);
 *  - una imagen: la foto grande de la diapositiva o, si no hay, su fondo (de la
 *    diapositiva, su diseño o su patrón). Con texto, la imagen va de fondo; sin
 *    texto, se muestra completa.
 * Para verla idéntica a PowerPoint, la app de escritorio la convierte con el
 * propio PowerPoint (ver `slidesFromImages`).
 */

const SHOWABLE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' };

const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const all = (n: Document | Element, tag: string) => Array.from(n.getElementsByTagNameNS('*', tag));
const first = (n: Document | Element, tag: string) => n.getElementsByTagNameNS('*', tag)[0] ?? null;
const rid = (el: Element | null, attr = 'embed') =>
  el ? el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', attr) ?? el.getAttribute(`r:${attr}`) : null;

function dirOf(path: string) {
  return path.slice(0, path.lastIndexOf('/') + 1);
}
/** «ppt/slides/» + «../media/image1.png» → «ppt/media/image1.png» */
function resolve(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (base + target).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.') out.push(p);
  }
  return out.join('/');
}

async function rels(zip: Map<string, ZipFile>, part: string): Promise<Map<string, { target: string; type: string }>> {
  const relPath = `${dirOf(part)}_rels/${part.slice(part.lastIndexOf('/') + 1)}.rels`;
  const f = zip.get(relPath);
  const map = new Map<string, { target: string; type: string }>();
  if (!f) return map;
  for (const r of all(xml(await f.text()), 'Relationship')) {
    if (r.getAttribute('TargetMode') === 'External') continue;
    map.set(r.getAttribute('Id') ?? '', { target: resolve(dirOf(part), r.getAttribute('Target') ?? ''), type: r.getAttribute('Type') ?? '' });
  }
  return map;
}

/** Texto de un cuerpo de texto: un renglón por párrafo (los saltos de línea se respetan). */
function bodyText(body: Element): string[] {
  return all(body, 'p')
    .filter((p) => p.parentElement === body)
    .map((p) => {
      let s = '';
      for (const n of Array.from(p.getElementsByTagNameNS('*', '*'))) {
        if (n.localName === 't') s += n.textContent ?? '';
        else if (n.localName === 'br') s += '\n';
      }
      return s.replace(/[ \t]+/g, ' ').trim();
    })
    .filter(Boolean);
}

const SKIP_PH = new Set(['sldNum', 'dt', 'ftr', 'hdr']);

interface Parsed {
  /** Diapositiva oculta (no sale en la presentación). */
  hidden: boolean;
  title: string;
  lines: string[];
  image: { path: string } | null;
}

async function parseSlide(zip: Map<string, ZipFile>, part: string, slideArea: number, num = 0): Promise<Parsed> {
  const doc = xml(await zip.get(part)!.text());
  const hidden = doc.documentElement.getAttribute('show') === '0';
  const r = await rels(zip, part);
  let title = '';
  const lines: string[] = [];
  for (const body of all(doc, 'txBody')) {
    const sp = body.parentElement;
    const ph = sp ? first(sp, 'ph') : null;
    const type = ph?.getAttribute('type') ?? '';
    if (SKIP_PH.has(type)) continue;
    // Un cuadro que solo tiene el número de la diapositiva no cuenta
    const text = bodyText(body).filter((t) => !(num && t === String(num)));
    if (!text.length) continue;
    if (!title && (type === 'title' || type === 'ctrTitle')) title = text.join(' ');
    lines.push(...text);
  }

  // Foto más grande de la diapositiva
  let best: { path: string; area: number } | null = null;
  for (const pic of all(doc, 'pic')) {
    const target = r.get(rid(first(pic, 'blip')) ?? '')?.target;
    if (!target || !SHOWABLE.test(target) || !zip.has(target)) continue;
    const ext = first(pic, 'ext');
    const area = Number(ext?.getAttribute('cx') ?? 0) * Number(ext?.getAttribute('cy') ?? 0);
    if (!best || area > best.area) best = { path: target, area };
  }
  if (best && (best.area >= slideArea * 0.3 || !lines.length)) return { hidden, title, lines, image: { path: best.path } };

  // Fondo: de la diapositiva, si no de su diseño, si no de su patrón
  let chain: string | null = part;
  for (let depth = 0; chain && depth < 3; depth++) {
    const d = depth === 0 ? doc : xml(await zip.get(chain)!.text());
    const rr: Map<string, { target: string; type: string }> = depth === 0 ? r : await rels(zip, chain);
    const bg = first(d, 'bg');
    const target = bg ? rr.get(rid(first(bg, 'blip')) ?? '')?.target : undefined;
    if (target && SHOWABLE.test(target) && zip.has(target)) return { hidden, title, lines, image: { path: target } };
    const next: string | null = [...rr.values()].find((x) => /slideLayout$|slideMaster$/.test(x.type))?.target ?? null;
    chain = next && zip.has(next) ? next : null;
  }
  return { hidden, title, lines, image: best ? { path: best.path } : null };
}

const titleOf = (fileName: string) => fileName.replace(/\.pptx?$/i, '').replace(/[_]+/g, ' ').trim() || 'Prédica';

const sectionFor = (n: number, title: string) => `${n}. ${title.length > 40 ? title.slice(0, 38) + '…' : title || 'Diapositiva'}`;

export async function importPptx(file: File, onProgress?: (msg: string) => void): Promise<ProjItem> {
  if (/\.ppt$/i.test(file.name)) throw new Error('Es un PowerPoint viejo (.ppt). Ábrelo en PowerPoint y guárdalo como .pptx.');
  const zip = await readZip(file);
  const pres = zip.get('ppt/presentation.xml');
  if (!pres) throw new Error('Ese archivo no es una presentación de PowerPoint (.pptx).');
  const presDoc = xml(await pres.text());
  const sz = first(presDoc, 'sldSz');
  const slideArea = Number(sz?.getAttribute('cx') ?? 12192000) * Number(sz?.getAttribute('cy') ?? 6858000);
  const presRels = await rels(zip, 'ppt/presentation.xml');
  const parts = all(presDoc, 'sldId')
    .filter((s) => s.getAttribute('show') !== '0')
    .map((s) => presRels.get(rid(s, 'id') ?? '')?.target)
    .filter((p): p is string => !!p && zip.has(p));
  // Algunas presentaciones no traen la lista: por número de archivo
  const slideParts = parts.length
    ? parts
    : [...zip.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  if (!slideParts.length) throw new Error('La presentación no tiene diapositivas.');

  const id = uid();
  const saved = new Map<string, string>();
  const slides: Slide[] = [];
  for (let i = 0; i < slideParts.length; i++) {
    onProgress?.(`Leyendo la diapositiva ${i + 1} de ${slideParts.length}…`);
    const s = await parseSlide(zip, slideParts[i], slideArea, i + 1);
    if (s.hidden) continue;
    let image: string | undefined;
    if (s.image) {
      image = saved.get(s.image.path);
      if (!image) {
        const ext = s.image.path.split('.').pop()!.toLowerCase();
        const blob = new Blob([await zip.get(s.image.path)!.bytes()], { type: MIME[ext] ?? 'image/png' });
        image = `${id}/${saved.size}`;
        await putMedia(image, blob);
        saved.set(s.image.path, image);
      }
    }
    if (!s.lines.length && !image) continue;
    slides.push({ section: sectionFor(slides.length + 1, s.title || s.lines[0] || ''), text: s.lines.join('\n'), ...(image ? { image } : {}) });
  }
  if (!slides.length) throw new Error('No encontré texto ni imágenes en las diapositivas.');
  return { id, type: 'text', title: titleOf(file.name), subtitle: '', slides };
}

/** Diapositivas idénticas a PowerPoint: una imagen por diapositiva (de la app de escritorio). */
export async function slidesFromImages(fileName: string, images: Blob[], texts: Parsed['lines'][] = []): Promise<ProjItem> {
  const id = uid();
  const slides: Slide[] = [];
  for (let i = 0; i < images.length; i++) {
    const image = `${id}/${i}`;
    await putMedia(image, images[i]);
    const lines = texts[i] ?? [];
    slides.push({ section: sectionFor(i + 1, lines[0] ?? ''), text: lines.join('\n'), image, full: true });
  }
  return { id, type: 'text', title: titleOf(fileName), subtitle: '', slides };
}

/** Solo el texto de cada diapositiva (para el «Sigue», el control remoto y la búsqueda). */
export async function pptxTexts(file: File): Promise<string[][]> {
  try {
    const zip = await readZip(file);
    const presDoc = xml(await zip.get('ppt/presentation.xml')!.text());
    const presRels = await rels(zip, 'ppt/presentation.xml');
    const parts = all(presDoc, 'sldId')
      .filter((s) => s.getAttribute('show') !== '0')
      .map((s) => presRels.get(rid(s, 'id') ?? '')?.target)
      .filter((p): p is string => !!p && zip.has(p));
    const out: string[][] = [];
    for (let i = 0; i < parts.length; i++) {
      const s = await parseSlide(zip, parts[i], 1, i + 1);
      if (!s.hidden) out.push(s.lines);
    }
    return out;
  } catch {
    return [];
  }
}
