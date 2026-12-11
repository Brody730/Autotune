import { useSyncExternalStore } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { IS_DESKTOP, LanIp, lanIps, lanStart, lanStop } from '../platform/desktop';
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
 *
 * Sin internet (2026-12-11, solo app de escritorio): Rust prende un servidor en
 * el Wi-Fi de la compu (`src-tauri/src/lan.rs`) que le da al celular esta misma
 * página y pasa los mismos mensajes por un WebSocket. La compu manda todo por
 * los dos caminos (`Link`) y el celular usa el que tenga.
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

/** Dirección en el Wi-Fi (app de escritorio, sin internet): la página la da la propia compu. */
export const lanUrl = (ip: string, port: number, code: string) => `http://${ip}:${port}/#/control/${code}`;

/** ¿Esta página la dio la compu por el Wi-Fi? (`http://192.168.x.x:47800/…`) */
export const servedByLan = () => location.protocol === 'http:' && /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname) && !!location.port;

/** La web necesita la nube; la app de escritorio también puede sin internet. */
export const remoteAvailable = () => !!supabase || IS_DESKTOP;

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
 * Imagen achicada para el celular: por internet ~480 px en JPEG (los mensajes
 * de Supabase tienen un límite de tamaño); por la red local (`big`) ~1280 px.
 * El logo va en PNG para no perder lo transparente.
 */
function thumb(id: string, big = false): Promise<string | null> {
  const key = `${big ? 'L' : 'S'}|${id}`;
  let t = thumbs.get(key);
  if (t) return t;
  t = (async () => {
    const s = proj.get();
    const logo = id.startsWith('@logo:');
    const src = id.startsWith('@bg:') ? s.bgImage : logo ? s.logoImage : await mediaUrl(id);
    if (!src) return null;
    const img = await loadImage(src);
    const maxW = logo ? (big ? 640 : 320) : big ? 1280 : 480;
    const maxH = logo ? (big ? 640 : 320) : big ? 720 : 270;
    const k = Math.min(1, maxW / img.width, maxH / img.height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    if (logo) return c.toDataURL('image/png');
    let q = big ? 0.8 : 0.65;
    let url = c.toDataURL('image/jpeg', q);
    while (url.length > (big ? 1_500_000 : 150_000) && q > 0.3) url = c.toDataURL('image/jpeg', (q -= 0.15));
    return url;
  })().catch(() => null);
  if (thumbs.size > 300) thumbs.clear();
  thumbs.set(key, t);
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

async function answer(q: RemoteAsk, link: Link): Promise<unknown> {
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
        const url = await thumb(id, link.kind === 'lan');
        if (!link.ready()) break;
        await link.send('media', { id, url });
        n++;
      }
      return n;
    }
  }
}

// ── La compu (anfitrión) ─────────────────────────────────────────────────────

/**
 * Un camino hacia los celulares. `cloud` = Supabase Realtime (necesita
 * internet en los dos); `lan` = el servidor de la app de escritorio en el Wi-Fi
 * de la compu (`src-tauri/src/lan.rs`), que funciona sin internet. La compu
 * manda todo por los dos; el celular usa el que tenga.
 */
export interface Link {
  kind: 'cloud' | 'lan';
  ready(): boolean;
  send(event: string, payload: unknown): void | Promise<unknown>;
}

/** Cómo va el servidor de la red local (solo en la app de escritorio). */
export interface LanState {
  port: number;
  ips: LanIp[];
  /** La ventana de la app ya está conectada a su servidor. */
  ok: boolean;
}

export interface HostState {
  code: string | null;
  /** Hay al menos un camino listo. */
  connected: boolean;
  /** Celulares conectados ahora (por cualquiera de los dos caminos). */
  phones: number;
  /** La nube: `off` = no hay en esta versión; `error` = sin internet (se reintenta sola). */
  cloud: 'off' | 'connecting' | 'ok' | 'error';
  /** Red local (app de escritorio); null en la web o si no arrancó. */
  lan: LanState | null;
  lanError: string | null;
  error: string | null;
}

const IDLE: HostState = { code: null, connected: false, phones: 0, cloud: 'off', lan: null, lanError: null, error: null };
let host: HostState = IDLE;
const hostListeners = new Set<() => void>();
const setHost = (p: Partial<HostState>) => {
  host = { ...host, ...p };
  host.connected = host.cloud === 'ok' || !!host.lan?.ok;
  hostListeners.forEach((l) => l());
};

let chan: RealtimeChannel | null = null;
let lanWs: WebSocket | null = null;
let lanRetry = 0;
let unsubs: (() => void)[] = [];
let lastKey = '';
let lastSent = 0;
let pending = 0;
let cloudPhones: string[] = [];
let lanPhones: string[] = [];

const updatePhones = () => setHost({ phones: new Set([...cloudPhones, ...lanPhones]).size });

const cloudLink: Link = {
  kind: 'cloud',
  ready: () => !!chan && host.cloud === 'ok',
  send: (event, payload) => chan?.send({ type: 'broadcast', event, payload }),
};

const lanLink: Link = {
  kind: 'lan',
  ready: () => lanWs?.readyState === WebSocket.OPEN,
  send: (event, payload) => {
    if (lanWs?.readyState === WebSocket.OPEN) lanWs.send(JSON.stringify({ event, payload }));
  },
};

const links = [cloudLink, lanLink];

function publish(force = false) {
  if (!links.some((l) => l.ready())) return;
  const st = snapshot();
  // El tiempo de la pista cambia a cada rato: eso basta mandarlo una vez por segundo
  const key = JSON.stringify({ ...st, ts: 0, track: { ...st.track, t: Math.round(st.track.t / 5) } });
  const now = Date.now();
  if (!force && key === lastKey && now - lastSent < 1000) return;
  lastKey = key;
  lastSent = now;
  for (const l of links) if (l.ready()) void l.send('state', st);
}

/** Junta varios cambios seguidos en un solo envío. */
function schedule() {
  if (pending) return;
  pending = window.setTimeout(() => {
    pending = 0;
    publish();
  }, 120);
}

/** Lo que llega de un celular, por cualquiera de los dos caminos. */
function onEvent(link: Link, event: string, payload: unknown) {
  switch (event) {
    case 'cmd':
      runCommand(payload as RemoteCmd);
      return schedule();
    case 'ask': {
      const { rid, q } = payload as { rid: string; q: RemoteAsk };
      // Se contesta por el mismo camino por el que preguntó
      void answer(q, link)
        .then((data): RemoteAnswer => ({ rid, ok: true, data }))
        .catch((e): RemoteAnswer => ({ rid, ok: false, error: (e as Error).message || 'No se pudo.' }))
        .then((a) => link.send('answer', a));
      return schedule();
    }
    case 'hello':
      return publish(true);
    case 'presence':
      if (link.kind === 'lan') {
        lanPhones = ((payload as { phones?: string[] }).phones ?? []).map((id) => id || 'lan?');
        updatePhones();
      }
  }
}

function startCloud(code: string) {
  if (!supabase) return;
  setHost({ cloud: 'connecting' });
  const c = supabase.channel(channelName(code), { config: { broadcast: { self: false, ack: false }, presence: { key: `pc-${code}` } } });
  for (const ev of ['cmd', 'ask', 'hello']) c.on('broadcast', { event: ev }, ({ payload }) => onEvent(cloudLink, ev, payload));
  c.on('presence', { event: 'sync' }, () => {
    // La llave de cada celular es «phone-ID» (el mismo ID que usa en la red local: así no se cuenta dos veces)
    cloudPhones = Object.keys(c.presenceState())
      .filter((k) => k.startsWith('phone-'))
      .map((k) => k.slice(6));
    updatePhones();
  }).subscribe(async (status) => {
    if (chan !== c) return;
    if (status === 'SUBSCRIBED') {
      setHost({ cloud: 'ok' });
      await c.track({ role: 'pc' });
      publish(true);
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      // Supabase vuelve a intentar solo: cuando regrese el internet, se reconecta
      cloudPhones = [];
      setHost({ cloud: 'error' });
      updatePhones();
    } else if (status === 'CLOSED') {
      setHost({ cloud: 'off' });
    }
  });
  chan = c;
}

/** El servidor del Wi-Fi (app de escritorio): lo prende Rust y la ventana se conecta a él como «pc». */
async function startLan(code: string) {
  try {
    const info = await lanStart(code);
    if (host.code !== code) return;
    setHost({ lan: { ...info, ok: false }, lanError: null });
    connectLan(code, info.port);
  } catch (e) {
    if (host.code === code) setHost({ lanError: (e as Error)?.message ?? String(e) });
  }
}

function connectLan(code: string, port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=pc&code=${code}`);
  lanWs = ws;
  ws.onopen = () => {
    if (lanWs !== ws || !host.lan) return;
    setHost({ lan: { ...host.lan, ok: true } });
    publish(true);
  };
  ws.onmessage = (e) => {
    try {
      const m = JSON.parse(String(e.data)) as { event: string; payload: unknown };
      onEvent(lanLink, m.event, m.payload);
    } catch {
      /* mensaje roto: se ignora */
    }
  };
  ws.onclose = () => {
    if (lanWs !== ws) return;
    lanWs = null;
    lanPhones = [];
    if (host.lan) setHost({ lan: { ...host.lan, ok: false } });
    updatePhones();
    if (host.code === code) lanRetry = window.setTimeout(() => connectLan(code, port), 2000);
  };
}

/** Vuelve a leer las direcciones de la compu (si cambió de Wi-Fi o prendió su zona de cobertura). */
export async function refreshLanIps() {
  if (!host.lan) return;
  const ips = await lanIps().catch(() => null);
  if (ips && host.lan) setHost({ lan: { ...host.lan, ips } });
}

export function startRemote(): string | null {
  if (!supabase && !IS_DESKTOP) {
    setHost({ error: 'El control remoto necesita internet y la nube de la app (Supabase), que no está configurada en esta versión.' });
    return null;
  }
  if (host.code) return host.code;
  const code = newCode();
  setHost({ ...IDLE, code });
  proj.takeControl();
  startCloud(code);
  if (IS_DESKTOP) void startLan(code);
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
  window.clearTimeout(lanRetry);
  pending = 0;
  const c = chan;
  chan = null;
  if (c) void supabase?.removeChannel(c);
  const ws = lanWs;
  lanWs = null;
  ws?.close();
  if (IS_DESKTOP) void lanStop().catch(() => undefined);
  cloudPhones = [];
  lanPhones = [];
  setHost(IDLE);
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
