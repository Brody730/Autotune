import { useSyncExternalStore } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { IS_DESKTOP } from '../platform/desktop';
import { BibleMeta, listBibles } from '../bible/store';
import { Suggestion, suggestBible } from '../bible/suggest';
import { bibleItem, preferredBible, searchSongs, songItem, songSources, textItem } from '../projection/adders';
import { Dir, neighbor, Neighbor, withVerse } from '../projection/bibleMore';
import { mediaUrl } from '../projection/media';
import { ItemType, ProjItem, Slide, Theme } from '../projection/model';
import { footerFor, Mode, outputConnected, proj } from '../projection/store';
import { loadItem, playOrLoad, playPause, stop, trackPlayer } from '../projection/trackPlayer';

/**
 * 📱 Control remoto (como el de Canva): la compu que proyecta muestra un
 * código y un QR; el celular abre `#/control/CÓDIGO` y desde ahí pasa
 * diapositivas, pide «repetir coro», toca la pista, pone negro…
 *
 * Va por un canal de Supabase Realtime (`remote:CÓDIGO`), igual que la JAM:
 * funciona en la web y en la app de escritorio, con el celular en cualquier
 * red (necesita internet). Quien tenga el código controla la proyección,
 * por eso el código cambia cada vez que se activa el control.
 *
 * Protocolo 2 (2026-12-11): el celular ve las diapositivas en miniatura (con
 * el tema y las imágenes de PowerPoint, que la compu manda achicadas) y puede
 * agregar al orden un pasaje de la Biblia, una canción o un aviso. Esas
 * peticiones van por el evento «ask» y la compu contesta con «answer».
 */

/** Versión del protocolo: el celular sabe si la compu ya entiende «ask». */
export const PROTOCOL = 2;

export interface RemoteItem {
  id: string;
  type: ItemType;
  title: string;
  slides: number;
  track: boolean;
  /** Cambia cuando cambian sus diapositivas (el celular vuelve a pedirlas). */
  rev?: string;
}

/** Una diapositiva como la ve el celular. */
export interface RemoteSlide {
  section: string;
  text: string;
  footer?: string;
  /** Id de su imagen (se pide con «media»). */
  image?: string;
  full?: boolean;
  rows?: number;
  /** Tiene video (en el celular se ve solo la portada). */
  video?: boolean;
}

/** Lo que la compu le manda al celular. */
export interface RemoteState {
  /** Versión del protocolo (falta en las compus con la versión anterior). */
  v?: number;
  items: RemoteItem[];
  live: { itemId: string; idx: number } | null;
  /** Diapositivas de la canción en vivo (o de la elegida si no hay nada en vivo). */
  slidesOf: string | null;
  slides: RemoteSlide[];
  mode: Mode;
  theme?: Theme;
  logoText?: string;
  /** Id para pedir la imagen de fondo o el logo («@bg:…», «@logo:…»); null = no hay. */
  bg?: string | null;
  logo?: string | null;
  repeat: { name: string; after: string } | null;
  track: { itemId: string | null; title: string; playing: boolean; t: number; duration: number; loading: boolean };
  /** ¿Está abierta la pantalla del proyector? */
  output: boolean;
  ts: number;
}

/** Lo que el celular le pide a la compu. */
export type RemoteCmd =
  | { c: 'next' }
  | { c: 'prev' }
  | { c: 'go'; itemId: string; idx: number }
  | { c: 'mode'; m: Exclude<Mode, 'normal'> }
  | { c: 'normal' }
  | { c: 'repeat'; name: string | null }
  | { c: 'cancelRepeat' }
  | { c: 'play'; itemId?: string }
  | { c: 'stop' };

/** Lo que el celular le pregunta a la compu (y espera respuesta). */
export type RemoteAsk =
  | { a: 'slides'; itemId: string }
  | { a: 'bibles' }
  | { a: 'suggest'; bibleId: string; text: string }
  | { a: 'addBible'; bibleId: string; text: string; live: boolean }
  | { a: 'songs'; q: string }
  | { a: 'addSong'; key: string; live: boolean }
  | { a: 'addText'; title: string; text: string; live: boolean }
  | { a: 'media'; ids: string[] }
  /** 📖 Versículos de antes y de después de un pasaje (para «Leer anterior» / «Seguir leyendo»). */
  | { a: 'more'; itemId: string }
  /** Agregar al pasaje el versículo de antes o de después. */
  | { a: 'keepReading'; itemId: string; dir: Dir };

/** Respuesta de «more» y «keepReading»: null = no hay (principio o fin del libro, o pasaje editado a mano). */
export interface RemoteMore {
  prev: Neighbor | null;
  next: Neighbor | null;
}

export type RemoteAnswer = { rid: string; ok: true; data: unknown } | { rid: string; ok: false; error: string };

export interface RemoteSong {
  key: string;
  title: string;
  origin: string;
}

/** Elemento agregado desde el celular. */
export interface RemoteAdded {
  id: string;
  title: string;
  slides: number;
}

/** Sin letras que se confunden (0/O, 1/I/L). */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newCode(len = 6): string {
  const b = new Uint8Array(len);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join('');
}

export function normalizeCode(s: string): string {
  return s
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

/** Dirección que abre el celular. En la app de escritorio, la de la página publicada. */
export function remoteUrl(code: string): string {
  const base = IS_DESKTOP || /^(localhost|127\.)/.test(location.hostname) ? 'https://autotune-nu.vercel.app/' : `${location.origin}${location.pathname}`;
  return `${base}#/control/${code}`;
}

export const remoteAvailable = () => !!supabase;

export const channelName = (code: string) => `lsa-remote:${code}`;

/** Huella corta de un texto (para saber si algo cambió sin mandarlo todo). */
function hash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** Huella de una imagen (dataURL): se calcula una vez por imagen. */
const imageKeys = new Map<string, string>();
function keyOf(dataUrl: string): string {
  let k = imageKeys.get(dataUrl);
  if (!k) {
    if (imageKeys.size > 8) imageKeys.clear();
    k = hash(dataUrl);
    imageKeys.set(dataUrl, k);
  }
  return k;
}

const revs = new WeakMap<Slide[], string>();
function revOf(it: ProjItem): string {
  let r = revs.get(it.slides);
  if (!r) {
    r = hash(it.title + it.subtitle + it.slides.map((x) => [x.section, x.text, x.image ?? '', x.rows ?? 0].join('|')).join('\n'));
    revs.set(it.slides, r);
  }
  return r;
}

export function remoteSlides(it: ProjItem): RemoteSlide[] {
  return it.slides.map((x) => {
    const r: RemoteSlide = { section: x.section, text: x.text, footer: footerFor(it, x) };
    if (x.image) r.image = x.image;
    if (x.full) r.full = true;
    if (x.rows) r.rows = x.rows;
    if (x.video) r.video = true;
    return r;
  });
}

export function snapshot(): RemoteState {
  const s = proj.get();
  const tp = trackPlayer.get();
  const showId = s.live?.itemId ?? s.selected ?? s.items[0]?.id ?? null;
  const show = s.items.find((i) => i.id === showId);
  return {
    v: PROTOCOL,
    items: s.items.map((i) => ({ id: i.id, type: i.type, title: i.title, slides: i.slides.length, track: !!i.trackId, rev: revOf(i) })),
    live: s.live,
    slidesOf: show?.id ?? null,
    slides: show ? remoteSlides(show) : [],
    mode: s.mode,
    theme: s.theme,
    logoText: s.logoText,
    bg: s.theme.bg === 'image' && s.bgImage ? `@bg:${keyOf(s.bgImage)}` : null,
    logo: s.logoImage ? `@logo:${keyOf(s.logoImage)}` : null,
    repeat: s.repeat ? { name: s.repeat.name, after: s.repeat.after } : null,
    track: { itemId: tp.itemId, title: tp.title, playing: tp.playing, t: tp.t, duration: tp.duration, loading: !!tp.loading },
    output: outputConnected(),
    ts: Date.now(),
  };
}

export function runCommand(cmd: RemoteCmd) {
  proj.takeControl();
  switch (cmd.c) {
    case 'next':
      return proj.next();
    case 'prev':
      return proj.prev();
    case 'go': {
      const it = proj.get().items.find((i) => i.id === cmd.itemId);
      if (it && cmd.idx >= 0 && cmd.idx < it.slides.length) proj.goLive(it.id, cmd.idx);
      return;
    }
    case 'mode':
      return proj.toggleMode(cmd.m);
    case 'normal':
      return proj.setMode('normal');
    case 'repeat':
      return void proj.queueRepeat(cmd.name);
    case 'cancelRepeat':
      return proj.cancelRepeat();
    case 'play': {
      const tp = trackPlayer.get();
      if (cmd.itemId && cmd.itemId !== tp.itemId) return void loadItem(cmd.itemId, true);
      return void (tp.itemId ? playPause() : playOrLoad(proj.get().live?.itemId ?? proj.get().selected));
    }
    case 'stop':
      return stop();
  }
}

// ── Miniaturas para el celular ───────────────────────────────────────────────

const thumbs = new Map<string, Promise<string | null>>();

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('imagen'));
    img.src = src;
  });
}

/**
 * Imagen achicada para el celular (los mensajes de Supabase tienen un
 * límite de tamaño): ~480 px en JPEG; el logo en PNG para no perder lo
 * transparente.
 */
function thumb(id: string): Promise<string | null> {
  let t = thumbs.get(id);
  if (t) return t;
  t = (async () => {
    const s = proj.get();
    const logo = id.startsWith('@logo:');
    const src = id.startsWith('@bg:') ? s.bgImage : logo ? s.logoImage : await mediaUrl(id);
    if (!src) return null;
    const img = await loadImage(src);
    const maxW = logo ? 320 : 480;
    const maxH = logo ? 320 : 270;
    const k = Math.min(1, maxW / img.width, maxH / img.height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    if (logo) return c.toDataURL('image/png');
    let q = 0.65;
    let url = c.toDataURL('image/jpeg', q);
    while (url.length > 150_000 && q > 0.3) url = c.toDataURL('image/jpeg', (q -= 0.15));
    return url;
  })().catch(() => null);
  if (thumbs.size > 300) thumbs.clear();
  thumbs.set(id, t);
  return t;
}

// ── Preguntas del celular ────────────────────────────────────────────────────

let biblesCache: Promise<BibleMeta[]> | null = null;
const bibles = () => (biblesCache ??= listBibles().catch(() => []));

async function findBible(id: string): Promise<BibleMeta> {
  const list = await bibles();
  const b = list.find((x) => x.id === id) ?? preferredBible(list);
  if (!b) throw new Error('No hay ninguna Biblia instalada en la compu (📜 Biblia → instalar la RV1909).');
  return b;
}

async function moreOf(itemId: string): Promise<RemoteMore> {
  const it = proj.get().items.find((i) => i.id === itemId);
  if (!it?.bible) return { prev: null, next: null };
  const list = await bibles();
  const [prev, next] = await Promise.all([neighbor(it, 'prev', list), neighbor(it, 'next', list)]);
  return { prev, next };
}

/** Agrega al orden (después de lo que está en vivo) y, si se pide, lo proyecta ya. */
function place(item: ProjItem, live: boolean): RemoteAdded {
  proj.addNext(item);
  if (live && item.slides.length) proj.goLive(item.id, 0);
  return { id: item.id, title: item.title, slides: item.slides.length };
}

async function answer(q: RemoteAsk): Promise<unknown> {
  const s = proj.get();
  switch (q.a) {
    case 'slides': {
      const it = s.items.find((i) => i.id === q.itemId);
      if (!it) throw new Error('Ese elemento ya no está en el orden.');
      return remoteSlides(it);
    }
    case 'bibles': {
      biblesCache = null; // por si instalaron otra
      const list = await bibles();
      return { list, current: preferredBible(list)?.id ?? null };
    }
    case 'suggest': {
      const b = await findBible(q.bibleId);
      return (await suggestBible(b, q.text)).slice(0, 10) satisfies Suggestion[];
    }
    case 'addBible': {
      const b = await findBible(q.bibleId);
      const it = await bibleItem(b, q.text, s.bibleLines, s.theme.aspect);
      if ('error' in it) throw new Error(it.error);
      return place(it, q.live);
    }
    case 'songs':
      return searchSongs(songSources(), q.q, 40).map((x): RemoteSong => ({ key: x.key, title: x.title, origin: x.subtitle ? `${x.origin} · ${x.subtitle}` : x.origin }));
    case 'addSong': {
      const src = songSources().find((x) => x.key === q.key);
      if (!src) throw new Error('Esa canción ya no está en la compu.');
      return place(songItem(src, s.linesPerSlide), q.live);
    }
    case 'addText': {
      const it = textItem(q.title, q.text);
      if (!it) throw new Error('Escribe el texto del aviso.');
      return place(it, q.live);
    }
    case 'more':
      return moreOf(q.itemId);
    case 'keepReading': {
      const it = s.items.find((i) => i.id === q.itemId);
      if (!it?.bible) throw new Error('Este pasaje ya no se puede alargar (se editó a mano).');
      const list = await bibles();
      const nb = await neighbor(it, q.dir, list);
      if (!nb) throw new Error(q.dir === 'next' ? 'Ya es el final del libro.' : 'Ya es el principio del libro.');
      const { bible, title } = withVerse(it, q.dir, nb, list);
      // Igual que en la compu: si la última diapositiva está en vivo, se queda ahí y con «Siguiente» entra el versículo nuevo
      proj.setPassage(it.id, bible, title, q.dir === 'prev');
      return moreOf(it.id);
    }
    case 'media': {
      // Una imagen por mensaje (cada mensaje tiene un límite de tamaño)
      let n = 0;
      for (const id of q.ids.slice(0, 120)) {
        const url = await thumb(id);
        if (!chan) break;
        await chan.send({ type: 'broadcast', event: 'media', payload: { id, url } });
        n++;
      }
      return n;
    }
  }
}

// ── La compu (anfitrión) ─────────────────────────────────────────────────────

export interface HostState {
  code: string | null;
  connected: boolean;
  /** Celulares conectados ahora. */
  phones: number;
  error: string | null;
}

let host: HostState = { code: null, connected: false, phones: 0, error: null };
const hostListeners = new Set<() => void>();
const setHost = (p: Partial<HostState>) => {
  host = { ...host, ...p };
  hostListeners.forEach((l) => l());
};

let chan: RealtimeChannel | null = null;
let unsubs: (() => void)[] = [];
let lastKey = '';
let lastSent = 0;
let pending = 0;

function publish(force = false) {
  if (!chan || !host.connected) return;
  const st = snapshot();
  // El tiempo de la pista cambia a cada rato: eso basta mandarlo una vez por segundo
  const key = JSON.stringify({ ...st, ts: 0, track: { ...st.track, t: Math.round(st.track.t / 5) } });
  const now = Date.now();
  if (!force && key === lastKey && now - lastSent < 1000) return;
  lastKey = key;
  lastSent = now;
  void chan.send({ type: 'broadcast', event: 'state', payload: st });
}

/** Junta varios cambios seguidos en un solo envío. */
function schedule() {
  if (pending) return;
  pending = window.setTimeout(() => {
    pending = 0;
    publish();
  }, 120);
}

export function startRemote(): string | null {
  if (!supabase) {
    setHost({ error: 'El control remoto necesita internet y la nube de la app (Supabase), que no está configurada en esta versión.' });
    return null;
  }
  if (chan && host.code) return host.code;
  const code = newCode();
  setHost({ code, connected: false, phones: 0, error: null });
  proj.takeControl();
  const c = supabase.channel(channelName(code), { config: { broadcast: { self: false, ack: false }, presence: { key: `pc-${code}` } } });
  c.on('broadcast', { event: 'cmd' }, ({ payload }) => {
    runCommand(payload as RemoteCmd);
    schedule();
  })
    .on('broadcast', { event: 'ask' }, ({ payload }) => {
      const { rid, q } = payload as { rid: string; q: RemoteAsk };
      void answer(q)
        .then((data): RemoteAnswer => ({ rid, ok: true, data }))
        .catch((e): RemoteAnswer => ({ rid, ok: false, error: (e as Error).message || 'No se pudo.' }))
        .then((a) => chan?.send({ type: 'broadcast', event: 'answer', payload: a }));
      schedule();
    })
    .on('broadcast', { event: 'hello' }, () => publish(true))
    .on('presence', { event: 'sync' }, () => {
      const ps = c.presenceState<{ role: string }>();
      setHost({ phones: Object.values(ps).flat().filter((p) => p.role === 'phone').length });
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        setHost({ connected: true, error: null });
        await c.track({ role: 'pc' });
        publish(true);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setHost({ connected: false, error: 'No se pudo conectar con la nube. Revisa el internet de la compu.' });
      } else if (status === 'CLOSED') {
        setHost({ connected: false });
      }
    });
  chan = c;
  unsubs = [proj.subscribe(schedule), trackPlayer.subscribe(schedule)];
  // Latido: por si el celular se perdió algún mensaje (y para que vea que la compu sigue ahí)
  const beat = window.setInterval(() => publish(true), 4000);
  unsubs.push(() => window.clearInterval(beat));
  return code;
}

export function stopRemote() {
  unsubs.forEach((u) => u());
  unsubs = [];
  window.clearTimeout(pending);
  pending = 0;
  if (chan) void supabase?.removeChannel(chan);
  chan = null;
  setHost({ code: null, connected: false, phones: 0, error: null });
}

export function useRemoteHost(): HostState {
  return useSyncExternalStore(
    (l) => {
      hostListeners.add(l);
      return () => hostListeners.delete(l);
    },
    () => host,
  );
}
