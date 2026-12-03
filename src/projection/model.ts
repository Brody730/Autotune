import { simplify, splitSections } from '../hymnal/model';

/**
 * Proyección (tipo OpenLP): un «orden» de elementos (canciones, himnos,
 * pasajes bíblicos, avisos), cada uno con sus diapositivas ya armadas y
 * editables. Aquí están los tipos y los generadores de diapositivas.
 */

/** `moment`: un momento del culto (Ofrenda, Oración, Prédica…) para la línea del tiempo; puede no proyectar nada. */
export type ItemType = 'song' | 'hymn' | 'bible' | 'text' | 'moment';

export interface Slide {
  /** Sección a la que pertenece («Estrofa 1», «Coro», «Juan 3:16-17»…). */
  section: string;
  /** Texto de la diapositiva (renglones separados por \n). */
  text: string;
  /** Imagen (PowerPoint importado): id en `projection/media.ts`. Con texto va de fondo. */
  image?: string;
  /** La imagen ES la diapositiva (copia exacta de PowerPoint): se ve completa y sin texto encima. */
  full?: boolean;
}

export interface ProjItem {
  id: string;
  type: ItemType;
  title: string;
  /** Autor, versión de la Biblia, etc. (sale en el pie). */
  subtitle: string;
  slides: Slide[];
  /** Texto de origen (para volver a armar las diapositivas con otra cantidad de renglones). */
  source?: string;
  /** Segundo (de la pista) en que empieza cada diapositiva: la Proyección avanza sola con 🎚 Pistas. */
  timing?: (number | null)[];
  /** Pista de 🎚 Pistas de donde salió (para actualizarla en lugar de duplicarla). */
  trackId?: string;
  /** 🕒 Minutos que dura en el culto (si falta, se calcula: `timeline.ts`). */
  minutes?: number;
  /** Quién lo dirige o notas («Pastor Juan», «Toca: Ana»). */
  note?: string;
  /** Momento que es un bloque («Alabanza, 30 min»): lo que sigue hasta el próximo momento va adentro. */
  block?: boolean;
}

export type BgPreset = 'black' | 'navy' | 'wine' | 'forest' | 'sunrise' | 'image';
export type FontChoice = 'sans' | 'serif' | 'condensed';

export interface Theme {
  bg: BgPreset;
  /** Oscurecer la imagen de fondo (0 – 0.8). */
  dim: number;
  font: FontChoice;
  color: string;
  /** Tamaño de letra relativo (0.7 – 1.3). */
  scale: number;
  align: 'center' | 'left';
  upper: boolean;
  shadow: boolean;
  /** Título o cita pequeños abajo. */
  footer: boolean;
  aspect: '16:9' | '4:3';
}

export const DEFAULT_THEME: Theme = {
  bg: 'navy',
  dim: 0.45,
  font: 'sans',
  color: '#ffffff',
  scale: 1,
  align: 'center',
  upper: false,
  shadow: true,
  footer: true,
  aspect: '16:9',
};

export const BACKGROUNDS: Record<Exclude<BgPreset, 'image'>, { label: string; css: string; pptx: string }> = {
  black: { label: 'Negro', css: '#000', pptx: '000000' },
  navy: { label: 'Azul noche', css: 'radial-gradient(ellipse at 50% 30%, #1d2b55 0%, #0a1024 70%)', pptx: '101A3A' },
  wine: { label: 'Vino', css: 'radial-gradient(ellipse at 50% 30%, #5a1630 0%, #1f0711 75%)', pptx: '3A0E1F' },
  forest: { label: 'Bosque', css: 'radial-gradient(ellipse at 50% 30%, #174a3a 0%, #071a14 75%)', pptx: '0F3328' },
  sunrise: { label: 'Amanecer', css: 'linear-gradient(160deg, #3b1d4a 0%, #a2452f 60%, #e6a23c 100%)', pptx: '7A3A33' },
};

export const FONTS: Record<FontChoice, { label: string; css: string; pptx: string }> = {
  sans: { label: 'Moderna', css: "'Segoe UI', system-ui, -apple-system, Roboto, sans-serif", pptx: 'Segoe UI' },
  serif: { label: 'Clásica', css: "Georgia, 'Times New Roman', serif", pptx: 'Georgia' },
  condensed: { label: 'Escenario', css: "'Bahnschrift', 'DIN Alternate', 'Roboto Condensed', 'Arial Narrow', sans-serif", pptx: 'Bahnschrift' },
};

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** Parte una lista en `n` grupos de tamaño parecido (5 renglones con 4 por diapositiva → 3 + 2). */
function balance<T>(arr: T[], max: number): T[][] {
  if (arr.length <= max) return [arr];
  const groups = Math.ceil(arr.length / max);
  const size = Math.ceil(arr.length / groups);
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Canción o himno → diapositivas por sección, sin acordes.
 * Si el coro está escrito una sola vez y hay varias estrofas, se repite
 * después de cada estrofa (como se canta).
 */
export function songSlides(text: string, linesPerSlide = 4): Slide[] {
  const { blocks } = simplify(splitSections(text), { collapseChorus: false, shareVerseChords: false });
  const sections = blocks
    .filter((b) => b.type === 'section')
    .map((b) => ({
      label: b.section.label,
      kind: b.section.kind,
      lines: b.section.lines.map((l) => l.lyric.replace(/\s+/g, ' ').trim()).filter(Boolean),
    }))
    .filter((s) => s.lines.length);

  const choruses = sections.filter((s) => s.kind === 'chorus');
  const verses = sections.filter((s) => s.kind === 'verse');
  let order = sections;
  if (choruses.length === 1 && verses.length > 1) {
    const chorus = choruses[0];
    const chorusAt = sections.indexOf(chorus);
    order = [];
    sections.forEach((s, i) => {
      order.push(s);
      // Estrofas que vienen después del coro escrito: el coro va otra vez después de cada una
      if (s.kind === 'verse' && i > chorusAt && sections[i + 1]?.kind !== 'chorus') order.push(chorus);
    });
  }

  const slides: Slide[] = [];
  for (const s of order) {
    const parts = balance(s.lines, linesPerSlide);
    parts.forEach((p) => slides.push({ section: s.label, text: p.join('\n') }));
  }
  return slides;
}

/** Pasaje bíblico → diapositivas de uno o más versículos (sin pasar de ~260 letras). */
export function bibleSlides(bookName: string, chapter: number, verses: { v: number; t: string }[], maxChars = 260): Slide[] {
  const slides: Slide[] = [];
  let cur: { v: number; t: string }[] = [];
  const flush = () => {
    if (!cur.length) return;
    const a = cur[0].v;
    const z = cur[cur.length - 1].v;
    slides.push({
      section: `${bookName} ${chapter}:${a === z ? a : `${a}-${z}`}`,
      text: cur.map((x) => (cur.length > 1 ? `${x.v} ${x.t}` : x.t)).join(' '),
    });
    cur = [];
  };
  for (const x of verses) {
    const len = cur.reduce((n, y) => n + y.t.length, 0);
    if (cur.length && len + x.t.length > maxChars) flush();
    cur.push(x);
  }
  flush();
  return slides;
}

/** Aviso o texto libre: cada bloque separado por un renglón en blanco es una diapositiva. */
export function textSlides(title: string, text: string): Slide[] {
  const blocks = text
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  return blocks.map((b) => ({ section: title, text: b }));
}

/**
 * Texto del editor: cada bloque separado por un renglón en blanco es una
 * diapositiva; la primera línea entre corchetes es su sección («[Coro]»).
 */
export function slidesToEditor(slides: Slide[]): string {
  let last = '';
  return slides
    .map((s) => {
      const head = s.section && s.section !== last ? `[${s.section}]\n` : '';
      last = s.section;
      return head + s.text;
    })
    .join('\n\n');
}

export function editorToSlides(text: string, fallbackSection: string): Slide[] {
  let section = fallbackSection;
  const out: Slide[] = [];
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n');
    const m = /^\s*\[([^\]]+)\]\s*$/.exec(lines[0] ?? '');
    if (m) {
      section = m[1].trim();
      lines.shift();
    }
    const body = lines.join('\n').trim();
    if (body) out.push({ section, text: body });
  }
  return out;
}

/**
 * Tamaño de letra inicial (en proporción a la altura). Los renglones largos
 * (versículos) se parten solos, así que se busca el tamaño más grande con el
 * que todo el texto, ya partido, cabe en el alto disponible.
 * Alto útil ≈ 78 %, ancho ≈ 88 %, una letra mide ≈ 0.52 em, interlineado 1.25.
 */
export function estimateFontRatio(text: string, aspect: number): number {
  const lines = text.split('\n').map((l) => l.trim().length);
  const fits = (f: number) => {
    const perLine = Math.max(1, Math.floor((0.88 * aspect) / (0.52 * f)));
    const rows = lines.reduce((n, len) => n + Math.max(1, Math.ceil(len / perLine)), 0);
    return rows * 1.25 * f <= 0.78;
  };
  let lo = 0.02;
  let hi = 0.12;
  if (fits(hi)) return hi;
  for (let k = 0; k < 18; k++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}
