import { readZip, ZipFile } from '../lib/unzip';
import { putMedia } from './media';
import { ProjItem, Slide, SlideVideo, uid } from './model';

/**
 * 📊 Importar un PowerPoint (.pptx), p. ej. la prédica que manda el pastor.
 * De cada diapositiva (en orden, sin las ocultas) se saca:
 *  - el texto de los cuadros (sin número de página, fecha ni pie);
 *  - una imagen: la foto grande de la diapositiva o, si no hay, su fondo (de la
 *    diapositiva, su diseño o su patrón). Con texto, la imagen va de fondo; sin
 *    texto, se muestra completa.
 *  - su video, si trae (mp4, webm, mov): se guarda y se reproduce encima de su
 *    portada, con la repetición y el sonido que marcó PowerPoint.
 * Para verla idéntica a PowerPoint, la app de escritorio la convierte con el
 * propio PowerPoint (ver `slidesFromImages`); los videos se agregan igual.
 */

const SHOWABLE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' };
/** Videos que el navegador puede reproducir (wmv y avi no). */
const PLAYABLE = /\.(mp4|m4v|webm|mov|ogv)$/i;
const VIDEO_MIME: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/mp4', ogv: 'video/ogg' };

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

interface FoundVideo {
  path: string;
  loop: boolean;
  muted: boolean;
  rect?: [number, number, number, number];
}

interface Parsed {
  /** Diapositiva oculta (no sale en la presentación). */
  hidden: boolean;
  title: string;
  lines: string[];
  image: { path: string } | null;
  video: FoundVideo | null;
  /** Videos que no se pueden reproducir en el navegador (wmv, avi…). */
  badVideos: number;
}

interface SlideSize {
  cx: number;
  cy: number;
}

/**
 * El video más grande de la diapositiva. PowerPoint lo guarda como una imagen
 * (`p:pic`, su portada) con `a:videoFile` / `p14:media`; la repetición y el
 * sonido van en `p:timing` (`p:video` → `p:cMediaNode`), ligados por el id de la forma.
 */
function findVideo(doc: Document, r: Map<string, { target: string; type: string }>, zip: Map<string, ZipFile>, size: SlideSize): { video: FoundVideo | null; bad: number } {
  const opts = new Map<string, { loop: boolean; muted: boolean }>();
  for (const v of all(doc, 'video')) {
    const node = first(v, 'cMediaNode');
    const spid = node ? first(node, 'spTgt')?.getAttribute('spid') : null;
    if (!node || !spid) continue;
    const ctn = first(node, 'cTn');
    opts.set(spid, {
      loop: ctn?.getAttribute('repeatCount') === 'indefinite',
      muted: node.getAttribute('mute') === '1' || node.getAttribute('vol') === '0',
    });
  }
  let best: { v: FoundVideo; area: number } | null = null;
  let bad = 0;
  for (const pic of all(doc, 'pic')) {
    const link = rid(first(pic, 'videoFile'), 'link') ?? rid(first(pic, 'media'));
    if (!link) continue;
    const target = r.get(link)?.target ?? (() => {
      // A veces `videoFile` apunta a la relación «video» y `p14:media` a la «media»: probar las dos
      const alt = rid(first(pic, 'media'));
      return alt ? r.get(alt)?.target : undefined;
    })();
    if (!target || !zip.has(target)) continue;
    if (!PLAYABLE.test(target)) {
      bad++;
      continue;
    }
    const off = first(pic, 'off');
    const ext = first(pic, 'ext');
    const x = Number(off?.getAttribute('x') ?? 0);
    const y = Number(off?.getAttribute('y') ?? 0);
    const w = Number(ext?.getAttribute('cx') ?? size.cx);
    const h = Number(ext?.getAttribute('cy') ?? size.cy);
    const area = w * h;
    const id = first(pic, 'cNvPr')?.getAttribute('id') ?? '';
    const o = opts.get(id) ?? { loop: false, muted: false };
    // Casi toda la diapositiva: que la llene (sin rect)
    const whole = area >= size.cx * size.cy * 0.9;
    const v: FoundVideo = { path: target, ...o, ...(whole ? {} : { rect: [x / size.cx, y / size.cy, w / size.cx, h / size.cy] as [number, number, number, number] }) };
    if (!best || area > best.area) best = { v, area };
  }
  return { video: best?.v ?? null, bad };
}

async function parseSlide(zip: Map<string, ZipFile>, part: string, size: SlideSize, num = 0): Promise<Parsed> {
  const slideArea = size.cx * size.cy;
  const doc = xml(await zip.get(part)!.text());
  const hidden = doc.documentElement.getAttribute('show') === '0';
  const r = await rels(zip, part);
  const { video, bad: badVideos } = findVideo(doc, r, zip, size);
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
  if (best && (best.area >= slideArea * 0.3 || !lines.length)) return { hidden, title, lines, image: { path: best.path }, video, badVideos };

  // Fondo: de la diapositiva, si no de su diseño, si no de su patrón
  let chain: string | null = part;
  for (let depth = 0; chain && depth < 3; depth++) {
    const d = depth === 0 ? doc : xml(await zip.get(chain)!.text());
    const rr: Map<string, { target: string; type: string }> = depth === 0 ? r : await rels(zip, chain);
    const bg = first(d, 'bg');
    const target = bg ? rr.get(rid(first(bg, 'blip')) ?? '')?.target : undefined;
    if (target && SHOWABLE.test(target) && zip.has(target)) return { hidden, title, lines, image: { path: target }, video, badVideos };
    const next: string | null = [...rr.values()].find((x) => /slideLayout$|slideMaster$/.test(x.type))?.target ?? null;
    chain = next && zip.has(next) ? next : null;
  }
  return { hidden, title, lines, image: best ? { path: best.path } : null, video, badVideos };
}

/** Guarda el video (una vez por archivo, aunque lo usen varias diapositivas) y arma su `SlideVideo`. */
async function saveVideo(zip: Map<string, ZipFile>, v: FoundVideo, itemId: string, saved: Map<string, string>): Promise<SlideVideo> {
  let id = saved.get(v.path);
  if (!id) {
    const ext = v.path.split('.').pop()!.toLowerCase();
    id = `${itemId}/v${saved.size}`;
    await putMedia(id, new Blob([await zip.get(v.path)!.bytes()], { type: VIDEO_MIME[ext] ?? 'video/mp4' }));
    saved.set(v.path, id);
  }
  return { id, loop: v.loop, muted: v.muted, ...(v.rect ? { rect: v.rect } : {}) };
}

async function slideSize(zip: Map<string, ZipFile>): Promise<SlideSize> {
  const pres = zip.get('ppt/presentation.xml');
  const sz = pres ? first(xml(await pres.text()), 'sldSz') : null;
  return { cx: Number(sz?.getAttribute('cx') ?? 12192000) || 12192000, cy: Number(sz?.getAttribute('cy') ?? 6858000) || 6858000 };
}

const titleOf = (fileName: string) => fileName.replace(/\.pptx?$/i, '').replace(/[_]+/g, ' ').trim() || 'Prédica';

const sectionFor = (n: number, title: string) => `${n}. ${title.length > 40 ? title.slice(0, 38) + '…' : title || 'Diapositiva'}`;

/** `badVideos`: videos que el navegador no puede reproducir (wmv, avi…): se quedan con su portada. */
export async function importPptx(file: File, onProgress?: (msg: string) => void): Promise<{ item: ProjItem; badVideos: number }> {
  if (/\.ppt$/i.test(file.name)) throw new Error('Es un PowerPoint viejo (.ppt). Ábrelo en PowerPoint y guárdalo como .pptx.');
  const zip = await readZip(file);
  const pres = zip.get('ppt/presentation.xml');
  if (!pres) throw new Error('Ese archivo no es una presentación de PowerPoint (.pptx).');
  const presDoc = xml(await pres.text());
  const size = await slideSize(zip);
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
  const savedVideos = new Map<string, string>();
  const slides: Slide[] = [];
  let badVideos = 0;
  for (let i = 0; i < slideParts.length; i++) {
    onProgress?.(`Leyendo la diapositiva ${i + 1} de ${slideParts.length}…`);
    const s = await parseSlide(zip, slideParts[i], size, i + 1);
    if (s.hidden) continue;
    badVideos += s.badVideos;
    if (s.video && !savedVideos.has(s.video.path)) onProgress?.(`Guardando el video ${savedVideos.size + 1}…`);
    const video = s.video ? await saveVideo(zip, s.video, id, savedVideos) : undefined;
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
    if (!s.lines.length && !image && !video) continue;
    slides.push({
      section: sectionFor(slides.length + 1, s.title || s.lines[0] || ''),
      text: s.lines.join('\n'),
      ...(image ? { image } : {}),
      ...(video ? { video } : {}),
    });
  }
  if (!slides.length) throw new Error('No encontré texto, imágenes ni videos en las diapositivas.');
  return { item: { id, type: 'text', title: titleOf(file.name), subtitle: '', slides }, badVideos };
}

/** Videos de cada diapositiva visible (para las de la app de escritorio, que llegan como imágenes). */
export async function pptxVideos(file: File): Promise<{ zip: Map<string, ZipFile>; videos: (FoundVideo | null)[] }> {
  const zip = await readZip(file);
  const size = await slideSize(zip);
  const presDoc = xml(await zip.get('ppt/presentation.xml')!.text());
  const presRels = await rels(zip, 'ppt/presentation.xml');
  const parts = all(presDoc, 'sldId')
    .filter((s) => s.getAttribute('show') !== '0')
    .map((s) => presRels.get(rid(s, 'id') ?? '')?.target)
    .filter((p): p is string => !!p && zip.has(p));
  const videos: (FoundVideo | null)[] = [];
  for (const part of parts) {
    const doc = xml(await zip.get(part)!.text());
    if (doc.documentElement.getAttribute('show') === '0') continue;
    videos.push(findVideo(doc, await rels(zip, part), zip, size).video);
  }
  return { zip, videos };
}

/** Diapositivas idénticas a PowerPoint: una imagen por diapositiva (de la app de escritorio). */
export async function slidesFromImages(
  fileName: string,
  images: Blob[],
  texts: Parsed['lines'][] = [],
  vids: { zip: Map<string, ZipFile>; videos: (FoundVideo | null)[] } | null = null,
): Promise<ProjItem> {
  const id = uid();
  const slides: Slide[] = [];
  const savedVideos = new Map<string, string>();
  for (let i = 0; i < images.length; i++) {
    const image = `${id}/${i}`;
    await putMedia(image, images[i]);
    const lines = texts[i] ?? [];
    const found = vids?.videos[i];
    const video = found && vids ? await saveVideo(vids.zip, found, id, savedVideos) : undefined;
    slides.push({ section: sectionFor(i + 1, lines[0] ?? ''), text: lines.join('\n'), image, full: true, ...(video ? { video } : {}) });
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
      const s = await parseSlide(zip, parts[i], { cx: 1, cy: 1 }, i + 1);
      if (!s.hidden) out.push(s.lines);
    }
    return out;
  } catch {
    return [];
  }
}
