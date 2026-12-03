import { ProjItem, uid } from './model';

/**
 * 🕒 Línea del tiempo del culto: cada elemento del orden dura unos minutos y
 * empieza cuando termina el anterior, a partir de la hora de inicio.
 *
 * Un momento con `block` (p. ej. «Alabanza y adoración, 30 min») es un bloque:
 * los cantos que siguen, hasta el próximo momento, van ADENTRO. El bloque dura lo
 * que se planeó o, si los cantos suman más, lo que sumen (y avisa que se pasa).
 */

/** Momentos que se agregan con un clic. */
export const MOMENTS: { title: string; minutes: number; block?: boolean; icon: string }[] = [
  { title: 'Bienvenida', minutes: 5, icon: '👋' },
  { title: 'Alabanza y adoración', minutes: 30, block: true, icon: '🎶' },
  { title: 'Oración', minutes: 5, icon: '🙏' },
  { title: 'Ofrenda', minutes: 5, icon: '💝' },
  { title: 'Anuncios', minutes: 5, icon: '📢' },
  { title: 'Lectura de la Biblia', minutes: 5, icon: '📜' },
  { title: 'Prédica', minutes: 40, icon: '🎤' },
  { title: 'Santa Cena', minutes: 15, icon: '🍞' },
  { title: 'Despedida', minutes: 5, icon: '🤝' },
];

/** Un culto típico, para empezar con un clic. */
export const TEMPLATE = ['Bienvenida', 'Alabanza y adoración', 'Oración', 'Ofrenda', 'Anuncios', 'Prédica', 'Despedida'];

export function newMoment(title: string, minutes = 5, block = false): ProjItem {
  return { id: uid(), type: 'moment', title, subtitle: '', slides: [], minutes, ...(block ? { block: true } : {}) };
}

export function momentIcon(title: string): string {
  return MOMENTS.find((m) => m.title === title)?.icon ?? '📌';
}

/** Minutos que dura (los que se escribieron, o un cálculo razonable). */
export function minutesOf(it: ProjItem): number {
  if (typeof it.minutes === 'number' && it.minutes >= 0) return it.minutes;
  if (it.type === 'song' || it.type === 'hymn') {
    // Con pista y tiempos: lo que dura la letra y un poco más
    const last = it.timing?.filter((t): t is number => t !== null).pop();
    return last ? Math.max(2, Math.ceil((last + 30) / 60)) : 5;
  }
  if (it.type === 'bible') return 3;
  if (it.type === 'text') return it.slides.some((s) => s.image) ? 40 : 2; // un PowerPoint suele ser la prédica
  return 5;
}

export interface Row {
  item: ProjItem;
  /** Minutos desde que empieza el culto. */
  start: number;
  end: number;
  /** 1 = va dentro de un bloque. */
  depth: 0 | 1;
  /** Solo en bloques: lo que suman los cantos de adentro y lo planeado. */
  used?: number;
  planned?: number;
  /** Solo en bloques: ids de lo que va adentro. */
  children?: string[];
}

export function layout(items: ProjItem[]): { rows: Row[]; total: number } {
  const rows: Row[] = [];
  let t = 0;
  let block: Row | null = null;
  const close = () => {
    if (!block) return;
    block.end = block.start + Math.max(block.planned!, block.used!);
    t = block.end;
    block = null;
  };
  for (const item of items) {
    const m = minutesOf(item);
    if (item.type === 'moment') {
      close();
      if (item.block) {
        block = { item, start: t, end: t + m, depth: 0, used: 0, planned: m, children: [] };
        rows.push(block);
      } else {
        rows.push({ item, start: t, end: t + m, depth: 0 });
        t += m;
      }
    } else if (block) {
      const b: Row = block;
      const start = b.start + b.used!;
      rows.push({ item, start, end: start + m, depth: 1 });
      b.used! += m;
      b.children!.push(item.id);
    } else {
      rows.push({ item, start: t, end: t + m, depth: 0 });
      t += m;
    }
  }
  close();
  return { rows, total: t };
}

/** «10:00» + 95 min → «11:35». */
export function clockAt(startTime: string, minutes: number): string {
  const [h, m] = startTime.split(':').map(Number);
  const total = Math.round(h * 60 + m + minutes);
  const hh = Math.floor(total / 60) % 24;
  const mm = ((total % 60) + 60) % 60;
  return `${hh}:${String(mm).padStart(2, '0')}`;
}

/** Minutos desde la hora de inicio hasta ahora (negativo si todavía no empieza). */
export function minutesSinceStart(startTime: string, now = new Date()): number {
  const [h, m] = startTime.split(':').map(Number);
  return now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60 - (h * 60 + m);
}

export function fmtDuration(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/**
 * ¿Cómo vamos? Compara lo que está en vivo con la hora: si ya se pasó de su
 * tiempo, vamos atrasados; si todavía no le tocaba, adelantados.
 */
export function pace(rows: Row[], liveId: string | null, now: number): { kind: 'late' | 'early' | 'ok'; minutes: number } | null {
  const row = liveId ? rows.find((r) => r.item.id === liveId) : undefined;
  if (!row || now < -30) return null;
  if (now > row.end + 0.5) return { kind: 'late', minutes: Math.round(now - row.end) };
  if (now < row.start - 0.5) return { kind: 'early', minutes: Math.round(row.start - now) };
  return { kind: 'ok', minutes: 0 };
}
