import { Slide } from './model';

/**
 * Las «partes» de una canción para repetir coro, puente, etc.: diapositivas
 * seguidas con la misma sección («Coro», «Puente»…) forman una parte. Una
 * canción puede tener el coro varias veces; cada vez es una parte distinta.
 */

export interface SectionSpan {
  name: string;
  /** Primera y última diapositiva de la parte (incluidas). */
  start: number;
  end: number;
}

export function sectionSpans(slides: Pick<Slide, 'section'>[]): SectionSpan[] {
  const out: SectionSpan[] = [];
  slides.forEach((s, i) => {
    const name = s.section || 'Parte';
    const last = out[out.length - 1];
    if (last && last.name === name && last.end === i - 1) last.end = i;
    else out.push({ name, start: i, end: i });
  });
  return out;
}

export function spanAt(spans: SectionSpan[], idx: number): SectionSpan | null {
  return spans.find((s) => idx >= s.start && idx <= s.end) ?? null;
}

/** Nombres de las partes, sin repetir, en el orden en que aparecen. */
export function sectionNames(slides: Pick<Slide, 'section'>[]): string[] {
  return [...new Set(sectionSpans(slides).map((s) => s.name))];
}

/**
 * ¿A qué parte se regresa al pedir «repetir `name`» estando en la diapositiva `idx`?
 * A la última vez que sonó esa parte (la actual incluida); si todavía no ha sonado, a la primera.
 */
export function repeatTarget(spans: SectionSpan[], name: string, idx: number): SectionSpan | null {
  const same = spans.filter((s) => s.name === name);
  return [...same].reverse().find((s) => s.start <= idx) ?? same[0] ?? null;
}

/** Primer tiempo conocido desde la diapositiva `from` hasta `to` (incluidas). */
export function firstTime(timing: (number | null)[], from: number, to = timing.length - 1): number | null {
  for (let i = from; i <= to && i < timing.length; i++) {
    const t = timing[i];
    if (t !== null && t !== undefined) return t;
  }
  return null;
}
