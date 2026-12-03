import { useSyncExternalStore } from 'react';
import { getStems, getTrack, updateTrack } from '../stems/db';
import { activeMarker, initialSync, slideAt, SyncLine, SyncMarker } from '../stems/lyricSync';
import { StemPlayer } from '../stems/player';
import { orderStems, stemInfo } from '../stems/stems';
import { firstTime } from './sections';
import { proj } from './store';

/**
 * Pista + letra con una sola acción: desde 📽 Proyección se toca la pista
 * de una canción (la de 🎚 Pistas, con su mezcla guardada) y las
 * diapositivas avanzan solas con ella. Vive fuera de la pantalla: si se
 * cambia de sección, la música y la proyección siguen.
 */

export interface TrackPlayerState {
  /** Elemento del orden que suena. */
  itemId: string | null;
  title: string;
  loading: string | null;
  playing: boolean;
  /** Segundo actual y duración (de la pista tal como está guardada). */
  t: number;
  duration: number;
  error: string | null;
  /** Al terminar, tocar la siguiente canción del orden que tenga pista. */
  autoNext: boolean;
  /** 🎚 Mezcla en vivo: cada instrumento con su volumen, silencio (M) y solo (S). */
  mix: MixStem[];
  /** Volumen general (0 – 1.5). */
  master: number;
  /** La mezcla cambió y no se ha guardado en la pista. */
  mixDirty: boolean;
}

export interface MixStem {
  name: string;
  label: string;
  emoji: string;
  vol: number;
  mute: boolean;
  solo: boolean;
}

let state: TrackPlayerState = {
  itemId: null,
  title: '',
  loading: null,
  playing: false,
  t: 0,
  duration: 0,
  error: null,
  autoNext: readAutoNext(),
  mix: [],
  master: readMaster(),
  mixDirty: false,
};
const listeners = new Set<() => void>();
const set = (p: Partial<TrackPlayerState>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};

function readMaster(): number {
  try {
    const v = Number(localStorage.getItem('lsa.proj.master'));
    return v > 0 && v <= 1.5 ? v : 1;
  } catch {
    return 1;
  }
}

function readAutoNext(): boolean {
  try {
    return localStorage.getItem('lsa.proj.autonext') === '1';
  } catch {
    return false;
  }
}

let player: StemPlayer | null = null;
/** Pista (de 🎚 Pistas) que está cargada, para guardarle la mezcla. */
let trackId: string | null = null;
let speed = 1;
let lines: SyncLine[] = [];
let markers: SyncMarker[] = [];
let timer = 0;
let userStopped = false;
let lastSlide = -1;
/** Salto ya programado para «repetir coro / puente». */
let jumpTimer = 0;

/**
 * Repetir una parte con la pista: cuando falta poco para que termine la parte
 * actual se programa el salto al inicio de la parte a repetir, para que caiga
 * justo a tiempo (el tick va cada 150 ms, el salto no).
 */
function checkRepeat(itemId: string, timing: (number | null)[], src: number) {
  const rep = proj.get().repeat;
  if (!rep || rep.itemId !== itemId || !player || jumpTimer) return;
  const to = firstTime(timing, rep.to);
  const at = firstTime(timing, rep.fromEnd + 1) ?? player.duration * speed;
  if (to === null) return;
  if (src > at + 0.6) return proj.cancelRepeat(); // ya se pasó (alguien adelantó la pista)
  const wait = (at - src) / speed;
  if (wait > 0.35) return;
  jumpTimer = window.setTimeout(() => {
    jumpTimer = 0;
    const still = proj.get().repeat;
    if (!player || !still || still.itemId !== itemId) return;
    proj.cancelRepeat();
    lastSlide = -1;
    player.seek(to / speed);
    proj.goLive(itemId, still.to);
  }, Math.max(0, wait * 1000));
}

function tick() {
  if (!player) return;
  const t = player.time();
  set({ t, playing: player.playing });
  if (!player.playing || !state.itemId) return;
  const item = proj.get().items.find((i) => i.id === state.itemId);
  if (!item?.timing) return; // sin tiempos: las diapositivas se pasan a mano
  const src = t * speed;
  checkRepeat(item.id, item.timing, src);
  const idx = slideAt(item.timing, src);
  const live = proj.get().live;
  if (idx >= 0 && idx !== lastSlide && (live?.itemId !== item.id || live.idx !== idx)) proj.goLive(item.id, idx);
  if (idx >= 0) lastSlide = idx;
  // Partes instrumentales: solo el fondo
  const want = activeMarker(lines, markers, src) ? 'clear' : 'normal';
  const mode = proj.get().mode;
  if ((mode === 'normal' || mode === 'clear') && mode !== want) proj.setMode(want);
}

async function close() {
  window.clearInterval(timer);
  window.clearTimeout(jumpTimer);
  jumpTimer = 0;
  const p = player;
  player = null;
  await p?.close();
}

/** Carga la pista de un elemento del orden (y la toca si `play`). */
export async function loadItem(itemId: string, play = true) {
  const item = proj.get().items.find((i) => i.id === itemId);
  if (!item?.trackId) return set({ error: 'Esta canción no tiene pista vinculada.' });
  userStopped = true;
  await close();
  set({ itemId, title: item.title, loading: 'Cargando la pista…', playing: false, t: 0, duration: 0, error: null, mix: [], mixDirty: false });
  try {
    const track = await getTrack(item.trackId);
    if (!track) throw new Error('La pista ya no está en este dispositivo (🎚 Pistas).');
    const blobs = await getStems(track);
    const p = new StemPlayer();
    await p.load(blobs, (d, n) => set({ loading: `Cargando la pista… (${d}/${n})` }));
    trackId = track.id;
    const mix: MixStem[] = orderStems(track.stems).map((s) => {
      const v = track.volumes?.[s] ?? 1;
      return { name: s, ...stemInfo(s, track.labels), vol: v > 0 ? v : 1, mute: v === 0, solo: false };
    });
    set({ mix, mixDirty: false });
    applyMix(p, mix);
    p.setMaster(state.master);
    speed = track.edit.speed || 1;
    lines = initialSync(track);
    markers = track.sync?.markers ?? [];
    player = p;
    lastSlide = -1;
    p.onChange = () => {
      // Al terminar, el reproductor se pausa y vuelve a 0 sin que nadie lo pida
      const ended = !p.playing && !userStopped && p.time() < 0.05;
      if (ended) userStopped = true;
      set({ playing: p.playing, t: p.time() });
      if (ended) void onEnded();
    };
    set({ loading: null, duration: p.duration });
    timer = window.setInterval(tick, 150);
    proj.takeControl();
    if (play) await playPause();
    else if (item.slides.length) proj.goLive(item.id, 0);
  } catch (e) {
    await close();
    set({ loading: null, error: (e as Error).message });
  }
}

async function onEnded() {
  set({ playing: false, t: 0 });
  if (!state.autoNext || !state.itemId) return;
  const items = proj.get().items;
  const i = items.findIndex((x) => x.id === state.itemId);
  const next = items.slice(i + 1).find((x) => x.trackId);
  if (next) await loadItem(next.id, true);
}

export async function playPause() {
  if (!player) {
    if (state.itemId) await loadItem(state.itemId, true);
    return;
  }
  if (player.playing) {
    userStopped = true;
    player.pause();
  } else {
    userStopped = false;
    // Al empezar desde el principio, la primera diapositiva ya en pantalla
    if (player.time() < 0.05) {
      const item = proj.get().items.find((x) => x.id === state.itemId);
      if (item?.slides.length && !item.timing) proj.goLive(item.id, 0);
    }
    await player.play();
  }
}

/** Tecla P: si no hay pista cargada, toca la de la canción elegida en el orden. */
export async function playOrLoad(selectedId: string | null) {
  if (!state.itemId) {
    const items = proj.get().items;
    const it = items.find((i) => i.id === selectedId) ?? items[0];
    if (it?.trackId) return loadItem(it.id, true);
    return;
  }
  return playPause();
}

export function stop() {
  if (!player) return;
  userStopped = true;
  player.pause();
  player.seek(0);
  lastSlide = -1;
  set({ playing: false, t: 0 });
}

export function seek(t: number) {
  if (!player) return;
  lastSlide = -1;
  player.seek(t);
  set({ t: player.time() });
}

/** Quitar la pista (dejar de sonar y soltar la memoria). */
export async function unload() {
  userStopped = true;
  await close();
  trackId = null;
  set({ itemId: null, title: '', playing: false, t: 0, duration: 0, loading: null, error: null, mix: [], mixDirty: false });
}

// ── 🎚 Mezcla en vivo ──

/** Volumen real de cada pista: con algún «solo» suenan solo esas; si no, todas menos las silenciadas. */
function applyMix(p: StemPlayer | null, mix: MixStem[]) {
  if (!p) return;
  const anySolo = mix.some((m) => m.solo);
  for (const m of mix) p.setGain(m.name, anySolo ? (m.solo ? m.vol : 0) : m.mute ? 0 : m.vol);
}

function changeMix(name: string, patch: Partial<MixStem>) {
  const mix = state.mix.map((m) => (m.name === name ? { ...m, ...patch } : m));
  set({ mix, mixDirty: true });
  applyMix(player, mix);
}

export const setStemVolume = (name: string, vol: number) => changeMix(name, { vol: Math.max(0, Math.min(1.5, vol)), mute: false });
export const toggleMute = (name: string) => changeMix(name, { mute: !state.mix.find((m) => m.name === name)?.mute });
export const toggleSolo = (name: string) => changeMix(name, { solo: !state.mix.find((m) => m.name === name)?.solo });

/** 🎤 Sin voz: silenciar (o volver a poner) la voz principal. */
export function toggleVoice() {
  const v = state.mix.find((m) => m.name === 'vocals') ?? state.mix.find((m) => /voz|vocal|voice/i.test(m.label));
  if (v) toggleMute(v.name);
}

/** Quitar silencios y solos (todas las pistas a como estaban). */
export function resetMix() {
  const mix = state.mix.map((m) => ({ ...m, mute: false, solo: false }));
  set({ mix, mixDirty: true });
  applyMix(player, mix);
}

export function setMasterVolume(v: number) {
  const master = Math.max(0, Math.min(1.5, v));
  player?.setMaster(master);
  try {
    localStorage.setItem('lsa.proj.master', String(master));
  } catch {
    /* noop */
  }
  set({ master });
}

/** Guardar esta mezcla en la pista (la próxima vez se carga así, también en 🎚 Pistas). */
export async function saveMix() {
  if (!trackId) return;
  const volumes = Object.fromEntries(state.mix.map((m) => [m.name, m.mute ? 0 : m.vol]));
  await updateTrack(trackId, { volumes });
  set({ mixDirty: false });
}

export function setAutoNext(v: boolean) {
  try {
    localStorage.setItem('lsa.proj.autonext', v ? '1' : '0');
  } catch {
    /* noop */
  }
  set({ autoNext: v });
}

export const trackPlayer = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

export function useTrackPlayer(): TrackPlayerState {
  return useSyncExternalStore(trackPlayer.subscribe, () => state);
}
