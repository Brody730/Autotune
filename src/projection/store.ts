import { useEffect, useState, useSyncExternalStore } from 'react';
import { deleteMediaOf } from './media';
import { BiblePassage, charsPerLine, DEFAULT_THEME, passageSlides, ProjItem, Slide, Theme } from './model';
import { repeatTarget, sectionSpans, spanAt } from './sections';

/**
 * Estado de la proyección: el orden de elementos, el tema, qué diapositiva
 * está en vivo y el modo (normal, negro, solo fondo, logo).
 *
 * La pantalla de salida (otra ventana, en el proyector) recibe todo por
 * BroadcastChannel: funciona sin internet y sin servidor, en la misma compu.
 */

export type Mode = 'normal' | 'black' | 'clear' | 'logo';

interface Persisted {
  items: ProjItem[];
  theme: Theme;
  linesPerSlide: number;
  /** Renglones por diapositiva en los pasajes de la Biblia. */
  bibleLines: number;
  logoText: string;
  selected: string | null;
  /** 🕒 Hora en que empieza el culto («10:00»), para la línea del tiempo. */
  startTime: string;
  /** ▶ Culto en curso: cuándo se inició (ms) y la hora que estaba planeada antes de iniciar. */
  run: { startedAt: number; planned: string } | null;
  /** Parte del culto en la que vamos (lo último en vivo, o un momento como la Ofrenda). */
  cursor: string | null;
}

/**
 * «Repetir coro / puente»: al terminar la parte en vivo (diapositiva `fromEnd`)
 * se regresa a la diapositiva `to`. Con pista, la pista también regresa
 * (trackPlayer); sin pista, al pasar a la siguiente diapositiva.
 */
export interface RepeatPlan {
  itemId: string;
  fromEnd: number;
  to: number;
  /** Parte que se repite y parte que tiene que terminar antes. */
  name: string;
  after: string;
}

interface State extends Persisted {
  live: { itemId: string; idx: number } | null;
  mode: Mode;
  bgImage: string | null;
  /** Logo propio (imagen): se guarda solo en este dispositivo, no va en «Guardar orden». */
  logoImage: string | null;
  repeat: RepeatPlan | null;
}

/** Lo que recibe la pantalla de salida. */
export interface OutputState {
  slide: Slide | null;
  footer: string;
  theme: Theme;
  mode: Mode;
  logoText: string;
  bgImage: string | null;
  logoImage: string | null;
}

export type ChannelMsg =
  | { type: 'state'; state: OutputState }
  | { type: 'hello' }
  | { type: 'ping' }
  | { type: 'key'; key: 'next' | 'prev' };

const KEY = 'lsa.proj';
const BG_KEY = 'lsa.proj.bg';
const LOGO_KEY = 'lsa.proj.logo';
export const CHANNEL = 'lsa-proyeccion';

function load(): State {
  let p: Partial<Persisted> = {};
  let bg: string | null = null;
  let logo: string | null = null;
  try {
    p = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Persisted>;
    bg = localStorage.getItem(BG_KEY);
    logo = localStorage.getItem(LOGO_KEY);
  } catch {
    /* noop */
  }
  return {
    items: Array.isArray(p.items) ? p.items : [],
    theme: { ...DEFAULT_THEME, ...(p.theme ?? {}) },
    linesPerSlide: p.linesPerSlide ?? 4,
    bibleLines: p.bibleLines ?? 3,
    logoText: p.logoText ?? 'Bienvenidos',
    selected: p.selected ?? null,
    startTime: /^\d{1,2}:\d{2}$/.test(p.startTime ?? '') ? p.startTime! : '10:00',
    // Un culto iniciado hace más de 6 horas ya terminó
    run: p.run && Date.now() - p.run.startedAt < 6 * 3600_000 ? p.run : null,
    cursor: p.cursor ?? null,
    live: null,
    mode: 'normal',
    bgImage: bg,
    logoImage: logo,
    repeat: null,
  };
}

let state: State = load();
const listeners = new Set<() => void>();

function persist() {
  try {
    const { items, theme, linesPerSlide, bibleLines, logoText, selected, startTime, run, cursor } = state;
    localStorage.setItem(KEY, JSON.stringify({ items, theme, linesPerSlide, bibleLines, logoText, selected, startTime, run, cursor }));
  } catch {
    /* sin espacio: se queda en memoria */
  }
}

const channel: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL) : null;

export function footerFor(item: ProjItem | undefined, slide: Slide | null): string {
  if (!item || !slide) return '';
  if (item.type === 'bible') return `${slide.section} · ${item.subtitle}`;
  if (item.type === 'text') return '';
  return item.subtitle ? `${item.title} · ${item.subtitle}` : item.title;
}

export function outputState(s: State = state): OutputState {
  const item = s.live ? s.items.find((i) => i.id === s.live!.itemId) : undefined;
  const slide = item && s.live ? item.slides[s.live.idx] ?? null : null;
  return { slide, footer: footerFor(item, slide), theme: s.theme, mode: s.mode, logoText: s.logoText, bgImage: s.bgImage, logoImage: s.logoImage };
}

/**
 * Solo la pestaña que controla la proyección (abrió la sección Proyección o
 * puso algo en vivo) le habla a la pantalla de salida. Así otra pestaña de la
 * app, o la propia ventana del proyector, no la deja en blanco.
 */
let controlling = false;
function broadcast() {
  if (controlling) channel?.postMessage({ type: 'state', state: outputState() } satisfies ChannelMsg);
}

function set(patch: Partial<State>, opts: { save?: boolean } = {}) {
  state = { ...state, ...patch };
  if (opts.save !== false) persist();
  listeners.forEach((l) => l());
  broadcast();
}

// ── Conexión con la pantalla de salida ──
let lastPing = 0;
const pingListeners = new Set<() => void>();
if (channel) {
  channel.onmessage = (e: MessageEvent<ChannelMsg>) => {
    const m = e.data;
    if (m.type === 'hello') {
      lastPing = Date.now();
      pingListeners.forEach((l) => l());
      broadcast();
    } else if (m.type === 'ping') {
      lastPing = Date.now();
      pingListeners.forEach((l) => l());
    } else if (m.type === 'key' && controlling) {
      if (m.key === 'next') proj.next();
      else proj.prev();
    }
  };
}

/** ¿Hay una pantalla de salida abierta ahora? */
export const outputConnected = () => Date.now() - lastPing < 5000;

/** ¿Hay una pantalla de salida abierta? (avisa cada 2 s) */
export function useOutputConnected(): boolean {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1500);
    const l = () => setNow(Date.now());
    pingListeners.add(l);
    return () => {
      window.clearInterval(id);
      pingListeners.delete(l);
    };
  }, []);
  return now - lastPing < 5000;
}

const findIdx = (id: string) => state.items.findIndex((i) => i.id === id);

export const proj = {
  get: () => state,
  /** Esta pestaña pasa a controlar la pantalla de salida (y le manda lo que hay). */
  takeControl() {
    if (controlling) return;
    controlling = true;
    broadcast();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },

  addItem(item: ProjItem, select = true) {
    set({ items: [...state.items, item], selected: select ? item.id : state.selected });
  },
  /** Agregar justo después de lo que está en vivo (o de la parte en curso); si no hay nada, al final. */
  addNext(item: ProjItem) {
    const at = findIdx(state.live?.itemId ?? state.cursor ?? '');
    if (at < 0) return proj.addItem(item, false);
    const items = [...state.items];
    items.splice(at + 1, 0, item);
    set({ items });
  },
  /** Agrega o actualiza el elemento que viene de una pista de 🎚 Pistas (sin duplicarlo). Devuelve su id. */
  upsertTrackItem(item: ProjItem): string {
    const ex = item.trackId ? state.items.find((i) => i.trackId === item.trackId) : undefined;
    if (ex) {
      proj.updateItem(ex.id, { ...item, id: ex.id });
      return ex.id;
    }
    proj.addItem(item, false);
    return item.id;
  },
  addItems(items: ProjItem[]) {
    if (!items.length) return;
    set({ items: [...state.items, ...items], selected: items[0].id });
  },
  updateItem(id: string, patch: Partial<ProjItem>) {
    const items = state.items.map((i) => (i.id === id ? { ...i, ...patch } : i));
    // Si la diapositiva en vivo ya no existe, quedarse en la última
    let live = state.live;
    if (live?.itemId === id) {
      const it = items.find((i) => i.id === id)!;
      live = it.slides.length ? { itemId: id, idx: Math.min(live.idx, it.slides.length - 1) } : null;
    }
    set({ items, live });
  },
  removeItem(id: string) {
    void deleteMediaOf(id);
    const items = state.items.filter((i) => i.id !== id);
    set({
      items,
      selected: state.selected === id ? items[0]?.id ?? null : state.selected,
      live: state.live?.itemId === id ? null : state.live,
    });
  },
  moveItem(id: string, dir: -1 | 1) {
    const i = findIdx(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= state.items.length) return;
    const items = [...state.items];
    [items[i], items[j]] = [items[j], items[i]];
    set({ items });
  },
  /** Mover a una posición (arrastrar en la línea del tiempo). */
  moveTo(id: string, index: number) {
    const i = findIdx(id);
    if (i < 0) return;
    const items = [...state.items];
    const [it] = items.splice(i, 1);
    const to = index > i ? index - 1 : index; // ya se quitó de su lugar
    items.splice(Math.max(0, Math.min(to, items.length)), 0, it);
    set({ items });
  },
  /** Reemplazar el orden completo (plantilla de culto), sin borrar imágenes. */
  replaceItems(items: ProjItem[]) {
    const ids = new Set(items.map((i) => i.id));
    set({
      items,
      selected: state.selected && ids.has(state.selected) ? state.selected : items[0]?.id ?? null,
      live: state.live && ids.has(state.live.itemId) ? state.live : null,
    });
  },
  /** ▶ Iniciar el culto: la línea del tiempo arranca ahora (se recuerda la hora planeada). */
  startRun() {
    const d = new Date();
    set({ run: { startedAt: d.getTime(), planned: state.startTime }, startTime: `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`, cursor: null });
  },
  /** ⏹ Terminar: regresa la hora planeada. */
  endRun() {
    set({ startTime: state.run?.planned ?? state.startTime, run: null, cursor: null });
  },
  /** Ir a una parte sin diapositivas (Ofrenda, Oración…): en la pantalla queda solo el fondo. */
  setCursor(id: string | null) {
    controlling = true;
    set({ cursor: id, selected: id ?? state.selected, mode: 'clear' });
  },
  setStartTime(t: string) {
    if (/^\d{1,2}:\d{2}$/.test(t)) set({ startTime: t });
  },
  select(id: string | null) {
    set({ selected: id });
  },
  clearAll() {
    void deleteMediaOf(null);
    set({ items: [], selected: null, live: null, mode: 'normal', repeat: null });
  },

  goLive(itemId: string, idx: number) {
    controlling = true;
    // Otra canción: lo que se iba a repetir ya no aplica
    const repeat = state.repeat && state.repeat.itemId !== itemId ? null : state.repeat;
    set({ live: { itemId, idx }, selected: itemId, mode: 'normal', repeat, cursor: itemId }, { save: true });
  },
  /** Siguiente diapositiva; al final de un elemento pasa al siguiente. */
  next() {
    const { live, items, repeat } = state;
    // Se pidió repetir una parte y la actual ya terminó: regresar a esa parte
    if (live && repeat && repeat.itemId === live.itemId && live.idx >= repeat.fromEnd) {
      set({ repeat: null }, { save: false });
      return proj.goLive(live.itemId, repeat.to);
    }
    if (!live) {
      const first = items.find((i) => i.id === state.selected) ?? items[0];
      if (first?.slides.length) proj.goLive(first.id, 0);
      return;
    }
    const i = findIdx(live.itemId);
    const it = items[i];
    if (it && live.idx < it.slides.length - 1) return proj.goLive(it.id, live.idx + 1);
    for (let k = i + 1; k < items.length; k++) if (items[k].slides.length) return proj.goLive(items[k].id, 0);
  },
  prev() {
    const { live, items } = state;
    if (!live) return;
    const i = findIdx(live.itemId);
    if (live.idx > 0) return proj.goLive(live.itemId, live.idx - 1);
    for (let k = i - 1; k >= 0; k--) if (items[k].slides.length) return proj.goLive(items[k].id, items[k].slides.length - 1);
  },
  /**
   * Repetir una parte de la canción en vivo al terminar la parte actual.
   * `name` = «Coro», «Puente»…; `null` = la parte que está sonando.
   */
  queueRepeat(name: string | null): boolean {
    const { live, items } = state;
    const item = live ? items.find((i) => i.id === live.itemId) : undefined;
    if (!live || !item) return false;
    const spans = sectionSpans(item.slides);
    const cur = spanAt(spans, live.idx);
    if (!cur) return false;
    const target = name === null ? cur : repeatTarget(spans, name, live.idx);
    if (!target) return false;
    set({ repeat: { itemId: item.id, fromEnd: cur.end, to: target.start, name: target.name, after: cur.name } }, { save: false });
    return true;
  },
  cancelRepeat() {
    if (state.repeat) set({ repeat: null }, { save: false });
  },
  /** Negro / solo fondo / logo: al pulsar otra vez se vuelve a la diapositiva. */
  toggleMode(m: Exclude<Mode, 'normal'>) {
    set({ mode: state.mode === m ? 'normal' : m }, { save: false });
  },
  setMode(m: Mode) {
    set({ mode: m }, { save: false });
  },
  setTheme(patch: Partial<Theme>) {
    set({ theme: { ...state.theme, ...patch } });
  },
  setBgImage(dataUrl: string | null): boolean {
    try {
      if (dataUrl) localStorage.setItem(BG_KEY, dataUrl);
      else localStorage.removeItem(BG_KEY);
    } catch {
      return false;
    }
    set({ bgImage: dataUrl, theme: { ...state.theme, bg: dataUrl ? 'image' : state.theme.bg === 'image' ? 'navy' : state.theme.bg } });
    return true;
  },
  setLinesPerSlide(n: number) {
    set({ linesPerSlide: n });
  },
  /** Cambia los renglones de la Biblia y vuelve a repartir los pasajes del orden (los no editados a mano). */
  setBibleLines(n: number) {
    const per = charsPerLine(state.theme.aspect);
    const items = state.items.map((i) => (i.type === 'bible' && i.bible ? { ...i, slides: passageSlides(i.bible, n, per), timing: undefined } : i));
    let live = state.live;
    if (live) {
      const it = items.find((i) => i.id === live!.itemId);
      live = it && it.slides.length ? { itemId: it.id, idx: Math.min(live.idx, it.slides.length - 1) } : null;
    }
    set({ bibleLines: n, items, live });
  },
  /**
   * Cambia los versículos de un pasaje («Seguir leyendo») y vuelve a armar sus
   * diapositivas. Si se agregó antes (`front`), la diapositiva en vivo se recorre
   * para seguir mostrando el mismo texto.
   */
  setPassage(id: string, bible: BiblePassage, title: string, front = false) {
    const old = state.items.find((i) => i.id === id);
    if (!old) return;
    const slides = passageSlides(bible, state.bibleLines, charsPerLine(state.theme.aspect));
    const items = state.items.map((i) => (i.id === id ? { ...i, bible, title, slides, timing: undefined } : i));
    let live = state.live;
    if (live?.itemId === id) {
      const idx = front ? live.idx + slides.length - old.slides.length : live.idx;
      live = { itemId: id, idx: Math.max(0, Math.min(idx, slides.length - 1)) };
    }
    set({ items, live });
  },
  /** Logo propio (PNG con fondo transparente de preferencia). Solo en este dispositivo. */
  setLogoImage(dataUrl: string | null): boolean {
    try {
      if (dataUrl) localStorage.setItem(LOGO_KEY, dataUrl);
      else localStorage.removeItem(LOGO_KEY);
    } catch {
      return false;
    }
    set({ logoImage: dataUrl, theme: dataUrl ? state.theme : { ...state.theme, logoCorner: false } });
    return true;
  },
  setLogoText(t: string) {
    set({ logoText: t });
  },

  /** Guardar el orden en un archivo (para abrirlo en otra compu). */
  exportOrder(): Blob {
    const { items, theme, logoText, startTime } = state;
    return new Blob([JSON.stringify({ format: 'lsa-proyeccion', v: 1, items, theme, logoText, startTime }, null, 1)], { type: 'application/json' });
  },
  importOrder(text: string, replace: boolean) {
    const d = JSON.parse(text) as { format?: string; items?: ProjItem[]; theme?: Theme; logoText?: string; startTime?: string };
    if (d.format !== 'lsa-proyeccion' || !Array.isArray(d.items)) throw new Error('Ese archivo no es un orden de proyección de esta app.');
    const items = d.items
      .filter((i) => i && Array.isArray(i.slides))
      .map((i) => ({ ...i, id: `${i.id}-${Math.random().toString(36).slice(2, 6)}` }));
    set({
      items: replace ? items : [...state.items, ...items],
      selected: items[0]?.id ?? state.selected,
      live: replace ? null : state.live,
      startTime: replace && d.startTime && /^\d{1,2}:\d{2}$/.test(d.startTime) ? d.startTime : state.startTime,
      theme: d.theme ? { ...DEFAULT_THEME, ...d.theme, bg: d.theme.bg === 'image' && !state.bgImage ? 'navy' : d.theme.bg } : state.theme,
      logoText: d.logoText ?? state.logoText,
    });
  },
};

export function useProj<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(proj.subscribe, () => sel(state));
}
