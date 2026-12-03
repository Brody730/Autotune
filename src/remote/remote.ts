import { useSyncExternalStore } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { IS_DESKTOP } from '../platform/desktop';
import { ItemType } from '../projection/model';
import { Mode, outputConnected, proj } from '../projection/store';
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
 */

export interface RemoteItem {
  id: string;
  type: ItemType;
  title: string;
  slides: number;
  track: boolean;
}

/** Lo que la compu le manda al celular. */
export interface RemoteState {
  items: RemoteItem[];
  live: { itemId: string; idx: number } | null;
  /** Diapositivas de la canción en vivo (o de la elegida si no hay nada en vivo). */
  slidesOf: string | null;
  slides: { section: string; text: string }[];
  mode: Mode;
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

export function snapshot(): RemoteState {
  const s = proj.get();
  const tp = trackPlayer.get();
  const showId = s.live?.itemId ?? s.selected ?? s.items[0]?.id ?? null;
  const show = s.items.find((i) => i.id === showId);
  return {
    items: s.items.map((i) => ({ id: i.id, type: i.type, title: i.title, slides: i.slides.length, track: !!i.trackId })),
    live: s.live,
    slidesOf: show?.id ?? null,
    slides: show?.slides.map((x) => ({ section: x.section, text: x.text })) ?? [],
    mode: s.mode,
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
