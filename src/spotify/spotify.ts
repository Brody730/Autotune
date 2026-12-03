/**
 * Spotify: solo para IMPORTAR LISTAS DE CANCIONES (título, artista,
 * duración). El audio de Spotify no se puede descargar: va cifrado y sus
 * reglas lo prohíben, aun con Premium.
 *
 * Inicio de sesión «Authorization Code + PKCE»: todo en el navegador, sin
 * servidor ni secreto. Reglas de Spotify (2026) para apps en modo desarrollo:
 *  - cada ministerio registra su propia app en developer.spotify.com (con
 *    una cuenta Premium) y pega aquí su «Client ID»;
 *  - como máximo 5 personas autorizadas por app (se agregan en el panel);
 *  - solo se leen las canciones de listas propias o colaborativas;
 *  - la dirección de regreso debe ser HTTPS o 127.0.0.1 (no «localhost»).
 */

const API = 'https://api.spotify.com/v1';
const AUTH = 'https://accounts.spotify.com/authorize';
const TOKEN = 'https://accounts.spotify.com/api/token';
const SCOPES = 'playlist-read-private playlist-read-collaborative user-library-read';

const K_CLIENT = 'lsa.spotify.client';
const K_TOKEN = 'lsa.spotify.token';
const K_STATE = 'lsa.spotify.state';
const K_VERIFIER = 'lsa.spotify.verifier';

interface Token {
  access: string;
  refresh: string | null;
  /** ms epoch en que vence. */
  expires: number;
}

const ls = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* noop */
    }
  },
};

/** Dirección a la que Spotify regresa después de iniciar sesión (se registra en su panel). */
export const redirectUri = () => `${location.origin}${location.pathname}`;

/** Spotify no acepta «localhost»: en desarrollo hay que abrir la app con 127.0.0.1. */
export const redirectProblem = (): string | null =>
  location.hostname === 'localhost'
    ? `Spotify no acepta «localhost». Abre la app como http://127.0.0.1:${location.port || '80'}${location.pathname} para conectar.`
    : location.protocol !== 'https:' && !/^(127\.0\.0\.1|\[::1\])$/.test(location.hostname)
      ? 'Spotify solo acepta direcciones HTTPS (o 127.0.0.1).'
      : null;

export const getClientId = () => ls.get(K_CLIENT) ?? '';
export function setClientId(id: string) {
  ls.set(K_CLIENT, id.trim() || null);
  ls.set(K_TOKEN, null);
}
export const isConnected = () => !!ls.get(K_TOKEN);
export function logout() {
  ls.set(K_TOKEN, null);
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

function randomString(n: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const r = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(r, (x) => chars[x % chars.length]).join('');
}

/** Va a la página de Spotify para pedir permiso (regresa a esta misma dirección). */
export async function login(): Promise<void> {
  const clientId = getClientId();
  if (!clientId) throw new Error('Primero pega el Client ID de tu app de Spotify.');
  const verifier = randomString(64);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const state = randomString(16);
  sessionStorage.setItem(K_STATE, state);
  sessionStorage.setItem(K_VERIFIER, verifier);
  const u = new URL(AUTH);
  u.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    redirect_uri: redirectUri(),
    state,
  }).toString();
  location.assign(u.toString());
}

function saveToken(j: { access_token: string; refresh_token?: string; expires_in: number }, prevRefresh: string | null = null) {
  const t: Token = { access: j.access_token, refresh: j.refresh_token ?? prevRefresh, expires: Date.now() + (j.expires_in - 30) * 1000 };
  ls.set(K_TOKEN, JSON.stringify(t));
  return t;
}

async function tokenRequest(body: Record<string, string>): Promise<{ access_token: string; refresh_token?: string; expires_in: number }> {
  const res = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !j.access_token) throw new Error(friendlyAuthError(j.error, j.error_description));
  return j as { access_token: string; refresh_token?: string; expires_in: number };
}

function friendlyAuthError(code?: string, desc?: string): string {
  if (code === 'invalid_client') return 'Spotify no reconoce ese Client ID. Revisa que lo copiaste completo.';
  if (code === 'invalid_grant') return 'El permiso de Spotify ya no es válido. Vuelve a conectar.';
  if (desc && /redirect/i.test(desc)) return `La dirección de regreso no coincide. En el panel de Spotify registra exactamente: ${redirectUri()}`;
  return `Spotify no dio permiso${desc ? `: ${desc}` : ''}.`;
}

/**
 * Al volver de Spotify la dirección trae ?code=…&state=…: se cambia por el
 * permiso y se limpia la dirección. Devuelve null si no había nada que hacer,
 * '' si se conectó, o un mensaje de error.
 */
export async function completeLogin(): Promise<string | null> {
  const q = new URLSearchParams(location.search);
  const code = q.get('code');
  const err = q.get('error');
  const state = q.get('state');
  if (!state || (!code && !err)) return null;
  const expected = sessionStorage.getItem(K_STATE);
  if (state !== expected) return null; // no es nuestro regreso (otro parámetro con ese nombre)
  const verifier = sessionStorage.getItem(K_VERIFIER) ?? '';
  sessionStorage.removeItem(K_STATE);
  sessionStorage.removeItem(K_VERIFIER);
  history.replaceState(null, '', `${redirectUri()}#/repertorio`);
  if (err) return err === 'access_denied' ? 'Cancelaste el permiso en Spotify.' : `Spotify respondió: ${err}`;
  try {
    saveToken(await tokenRequest({ grant_type: 'authorization_code', code: code!, redirect_uri: redirectUri(), client_id: getClientId(), code_verifier: verifier }));
    return '';
  } catch (e) {
    return (e as Error).message;
  }
}

async function accessToken(): Promise<string> {
  const raw = ls.get(K_TOKEN);
  if (!raw) throw new Error('Conecta tu cuenta de Spotify.');
  const t = JSON.parse(raw) as Token;
  if (Date.now() < t.expires) return t.access;
  if (!t.refresh) {
    logout();
    throw new Error('El permiso de Spotify venció. Vuelve a conectar.');
  }
  try {
    return saveToken(await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: getClientId() }), t.refresh).access;
  } catch (e) {
    logout();
    throw e;
  }
}

async function api<T>(path: string, retry = true): Promise<T> {
  const res = await fetch(path.startsWith('http') ? path : API + path, { headers: { Authorization: `Bearer ${await accessToken()}` } });
  if (res.status === 401 && retry) {
    // Venció antes de tiempo: forzar renovación una vez
    const raw = ls.get(K_TOKEN);
    if (raw) ls.set(K_TOKEN, JSON.stringify({ ...(JSON.parse(raw) as Token), expires: 0 }));
    return api<T>(path, false);
  }
  if (res.status === 403)
    throw new Error('Spotify no deja usar la app a esta cuenta. En el panel de tu app de Spotify, en «User Management», agrega el correo de esta cuenta (máximo 5 personas).');
  if (res.status === 429) throw new Error(`Spotify pide esperar un momento (límite de consultas). Intenta de nuevo en ${res.headers.get('Retry-After') ?? 'unos'} segundos.`);
  if (!res.ok) throw new Error(`Spotify respondió ${res.status}.`);
  return (await res.json()) as T;
}

// ── Datos ───────────────────────────────────────────────────────────────────

export interface SpUser {
  id: string;
  name: string;
}

export interface SpPlaylist {
  id: string;
  name: string;
  owner: string;
  ownerId: string;
  collaborative: boolean;
  total: number | null;
  image: string | null;
  url: string | null;
}

export interface SpTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  ms: number;
  url: string | null;
}

interface Page<T> {
  items: T[];
  next: string | null;
}

interface RawTrack {
  id: string | null;
  name: string;
  type?: string;
  duration_ms: number;
  artists?: { name: string }[];
  album?: { name: string };
  external_urls?: { spotify?: string };
}

export async function me(): Promise<SpUser> {
  const u = await api<{ id: string; display_name: string | null }>('/me');
  return { id: u.id, name: u.display_name || u.id };
}

export async function myPlaylists(): Promise<SpPlaylist[]> {
  type Raw = {
    id: string;
    name: string;
    collaborative: boolean;
    owner: { id: string; display_name?: string | null };
    // 2026: «tracks» pasó a llamarse «items» (se aceptan los dos)
    items?: { total?: number } | null;
    tracks?: { total?: number } | null;
    images?: { url: string }[] | null;
    external_urls?: { spotify?: string };
  };
  const out: SpPlaylist[] = [];
  let next: string | null = '/me/playlists?limit=50';
  while (next && out.length < 300) {
    const page: Page<Raw | null> = await api<Page<Raw | null>>(next);
    for (const p of page.items) {
      if (!p) continue;
      out.push({
        id: p.id,
        name: p.name,
        owner: p.owner.display_name || p.owner.id,
        ownerId: p.owner.id,
        collaborative: p.collaborative,
        total: p.items?.total ?? p.tracks?.total ?? null,
        image: p.images?.[0]?.url ?? null,
        url: p.external_urls?.spotify ?? null,
      });
    }
    next = page.next;
  }
  return out;
}

const toTrack = (t: RawTrack | null | undefined): SpTrack | null =>
  t && t.name && (!t.type || t.type === 'track')
    ? {
        id: t.id ?? `${t.name}-${t.duration_ms}`,
        title: t.name,
        artist: (t.artists ?? []).map((a) => a.name).join(', '),
        album: t.album?.name ?? '',
        ms: t.duration_ms,
        url: t.external_urls?.spotify ?? null,
      }
    : null;

/** Canciones de una lista (solo propias o colaborativas, regla de Spotify 2026). */
export async function playlistTracks(id: string): Promise<SpTrack[]> {
  const out: SpTrack[] = [];
  let next: string | null = `/playlists/${encodeURIComponent(id)}/items?limit=100`;
  while (next && out.length < 1000) {
    // 2026: cada elemento trae «item» (antes «track»)
    const page: Page<{ item?: RawTrack | null; track?: RawTrack | null }> = await api<Page<{ item?: RawTrack | null; track?: RawTrack | null }>>(next);
    for (const e of page.items) {
      const t = toTrack(e.item ?? e.track);
      if (t) out.push(t);
    }
    next = page.next;
  }
  return out;
}

/** «Tus me gusta» (canciones guardadas). */
export async function savedTracks(max = 500): Promise<SpTrack[]> {
  const out: SpTrack[] = [];
  let next: string | null = '/me/tracks?limit=50';
  while (next && out.length < max) {
    const page: Page<{ track?: RawTrack | null; item?: RawTrack | null }> = await api<Page<{ track?: RawTrack | null; item?: RawTrack | null }>>(next);
    for (const e of page.items) {
      const t = toTrack(e.track ?? e.item);
      if (t) out.push(t);
    }
    next = page.next;
  }
  return out;
}

export const fmtMs = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
