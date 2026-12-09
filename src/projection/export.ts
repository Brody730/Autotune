import { BACKGROUNDS, estimateFontRatio, FONTS, ProjItem, Theme } from './model';
import { footerFor } from './store';

/** Descargar un archivo generado en el navegador. */
export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const fileSlug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'proyeccion';

/**
 * PowerPoint (.pptx) con todas las diapositivas del orden, con el fondo, la
 * letra y el pie del tema. La librería se carga solo al exportar.
 */
export async function exportPptx(items: ProjItem[], theme: Theme, bgImage: string | null, fileName: string) {
  download(await pptxBlob(items, theme, bgImage, fileName), `${fileSlug(fileName)}.pptx`);
}

/** El mismo PowerPoint como archivo (para meterlo en el paquete multitrack). */
export async function pptxBlob(items: ProjItem[], theme: Theme, bgImage: string | null, fileName: string): Promise<Blob> {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  const wide = theme.aspect !== '4:3';
  pptx.layout = wide ? 'LAYOUT_WIDE' : 'LAYOUT_4x3';
  pptx.title = fileName;
  const W = wide ? 13.333 : 10;
  const H = 7.5;
  const color = theme.color.replace('#', '').toUpperCase();
  const font = FONTS[theme.font];
  const face = font.pptx;
  const useImage = theme.bg === 'image' && !!bgImage;

  for (const item of items) {
    for (const s of item.slides) {
      const slide = pptx.addSlide();
      if (useImage) slide.background = { data: bgImage!.replace(/^data:/, '') };
      else slide.background = { color: BACKGROUNDS[theme.bg === 'image' ? 'navy' : theme.bg].pptx };
      if (useImage && theme.dim > 0) {
        slide.addShape(pptx.ShapeType.rect, {
          x: 0,
          y: 0,
          w: W,
          h: H,
          fill: { color: '000000', transparency: Math.round(100 - theme.dim * 100) },
          line: { color: '000000', transparency: 100 },
        });
      }
      const text = theme.upper ? s.text.toUpperCase() : s.text;
      const pt = Math.max(16, Math.min(80, Math.round(estimateFontRatio(text, W / H, s.rows) * H * 72 * theme.scale)));
      slide.addText(text, {
        x: W * 0.06,
        y: H * 0.08,
        w: W * 0.88,
        h: H * 0.78,
        align: theme.align,
        valign: 'middle',
        fontFace: face,
        fontSize: pt,
        italic: !!font.italic,
        color,
        fit: 'shrink',
        shadow: theme.shadow ? { type: 'outer', blur: 6, offset: 2, angle: 90, color: '000000', opacity: 0.6 } : undefined,
      });
      const footer = footerFor(item, s);
      if (theme.footer && footer) {
        slide.addText(font.footerUpper ? footer.toUpperCase() : footer, {
          x: W * 0.06,
          y: H * 0.88,
          w: W * 0.88,
          h: H * 0.08,
          align: theme.align,
          fontFace: font.footerCss ? 'Consolas' : face,
          fontSize: 14,
          charSpacing: font.footerUpper ? 2 : undefined,
          color,
        });
      }
    }
  }
  const out = await pptx.write({ outputType: 'blob' });
  return out instanceof Blob ? out : new Blob([out as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** «Estrofa 2» → v2, «Coro» → c1, «Puente» → b1… (nombres de OpenLyrics/OpenLP). */
function verseName(label: string, counters: Record<string, number>): string {
  const l = label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
  const n = /(\d+)/.exec(l)?.[1];
  const kind = /pre-?coro|precoro/.test(l)
    ? 'p'
    : /coro|estribillo|chorus/.test(l)
      ? 'c'
      : /puente|bridge/.test(l)
        ? 'b'
        : /intro/.test(l)
          ? 'i'
          : /final|outro|coda|ending/.test(l)
            ? 'e'
            : /estrofa|verso|verse/.test(l)
              ? 'v'
              : 'o';
  if (kind === 'v' && n) return `v${n}`;
  counters[kind] = (counters[kind] ?? 0) + 1;
  return `${kind}${counters[kind]}`;
}

/**
 * Canción en OpenLyrics (.xml): el formato que importa OpenLP (y otros).
 * Cada sección es un «verse»; sus diapositivas, un <lines> cada una.
 */
export function openLyrics(item: ProjItem): string {
  const counters: Record<string, number> = {};
  const names = new Map<string, string>();
  const parts = new Map<string, string[]>();
  const order: string[] = [];
  // El texto de cada sección se toma de su primera aparición (el coro repetido no se duplica)
  const done = new Set<string>();
  let prev = '';
  for (const s of item.slides) {
    if (prev && s.section !== prev) done.add(prev);
    let name = names.get(s.section);
    if (!name) {
      name = verseName(s.section, counters);
      names.set(s.section, name);
      parts.set(name, []);
    }
    if (!done.has(s.section)) parts.get(name)!.push(s.text);
    if (s.section !== prev) order.push(name);
    prev = s.section;
  }
  const now = new Date().toISOString().slice(0, 19);
  const verses = [...parts]
    .map(([name, slides]) => `    <verse name="${name}">\n${slides.map((t) => `      <lines>${t.split('\n').map(esc).join('<br/>')}</lines>`).join('\n')}\n    </verse>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<song xmlns="http://openlyrics.info/namespace/2009/song" version="0.8" createdIn="Live Stage Assistant" modifiedDate="${now}">
  <properties>
    <titles>
      <title>${esc(item.title)}</title>
    </titles>${item.subtitle ? `\n    <authors>\n      <author>${esc(item.subtitle)}</author>\n    </authors>` : ''}
    <verseOrder>${order.join(' ')}</verseOrder>
  </properties>
  <lyrics>
${verses}
  </lyrics>
</song>
`;
}
