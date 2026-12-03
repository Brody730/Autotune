import { useEffect, useMemo, useState } from 'react';
import { go } from '../../app/sections';
import { store, useStore } from '../../lib/store';
import { songSlides, uid } from '../../projection/model';
import { proj } from '../../projection/store';
import { fetchLyrics } from '../../song/api';
import { sheetKeyFor } from '../../song/ChordSheet';
import {
  fmtMs,
  getClientId,
  isConnected,
  login,
  logout,
  me,
  myPlaylists,
  playlistTracks,
  redirectProblem,
  redirectUri,
  savedTracks,
  setClientId,
  SpPlaylist,
  SpTrack,
  SpUser,
} from '../../spotify/spotify';
import './spotify.css';

/**
 * 🎧 Spotify en Repertorio: conectar la cuenta (cada ministerio con su
 * propia app de Spotify), ver tus listas y traer sus canciones al
 * Repertorio, con su letra (LRCLIB) y a la Proyección. No se baja audio.
 */
export function SpotifyTab({ notice }: { notice?: string }) {
  const [clientId, setCid] = useState(getClientId);
  const [connected, setConnected] = useState(isConnected);
  const [user, setUser] = useState<SpUser | null>(null);
  const [lists, setLists] = useState<SpPlaylist[] | null>(null);
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);
  const [err, setErr] = useState(notice ?? '');

  useEffect(() => {
    if (!connected) return;
    let off = false;
    setErr((e) => (e && notice ? e : ''));
    Promise.all([me(), myPlaylists()])
      .then(([u, l]) => {
        if (off) return;
        setUser(u);
        setLists(l);
      })
      .catch((e: Error) => {
        if (off) return;
        setErr(e.message);
        if (!isConnected()) setConnected(false);
      });
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  if (!clientId) return <Setup onSaved={(id) => (setClientId(id), setCid(id))} />;

  if (!connected) {
    const problem = redirectProblem();
    return (
      <div className="sp">
        <NoAudio />
        {err ? <p className="err-text">{err}</p> : null}
        {problem ? <p className="err-text">⚠ {problem}</p> : null}
        <div className="row-btns">
          <button className="cta" onClick={() => void login().catch((e: Error) => setErr(e.message))} disabled={!!problem}>
            🎧 Conectar con Spotify
          </button>
          <button
            className="ctl small"
            onClick={() => {
              setClientId('');
              setCid('');
            }}
          >
            Cambiar Client ID
          </button>
        </div>
        <p className="muted-text">Te lleva a Spotify para dar permiso de leer tus listas y regresa aquí.</p>
      </div>
    );
  }

  if (open) return <Tracks list={open} onBack={() => setOpen(null)} />;

  return (
    <div className="sp">
      <div className="sp-head">
        <span>
          Conectado como <b>{user?.name ?? '…'}</b>
        </span>
        <button
          className="ctl small"
          onClick={() => {
            logout();
            setConnected(false);
            setLists(null);
            setUser(null);
          }}
        >
          Desconectar
        </button>
      </div>
      {err ? <p className="err-text">{err}</p> : null}
      <NoAudio />
      {lists === null && !err ? <p className="muted-text">Cargando tus listas…</p> : null}
      {lists ? (
        <ul className="sp-lists">
          <li>
            <button className="sp-list" onClick={() => setOpen({ id: '__saved', name: 'Tus me gusta' })}>
              <span className="sp-cover liked">♥</span>
              <span>
                <b>Tus me gusta</b>
                <small>Canciones guardadas</small>
              </span>
            </button>
          </li>
          {lists.map((l) => {
            const mine = l.ownerId === user?.id || l.collaborative;
            return (
              <li key={l.id}>
                <button
                  className={`sp-list ${mine ? '' : 'locked'}`}
                  onClick={() => mine && setOpen({ id: l.id, name: l.name })}
                  title={mine ? 'Ver sus canciones' : 'Spotify solo deja leer las canciones de listas tuyas o colaborativas'}
                >
                  {l.image ? <img className="sp-cover" src={l.image} alt="" loading="lazy" /> : <span className="sp-cover">♪</span>}
                  <span>
                    <b>{l.name}</b>
                    <small>
                      {l.total !== null ? `${l.total} canciones · ` : ''}
                      {mine ? (l.collaborative ? 'colaborativa' : 'tuya') : `de ${l.owner} · 🔒 no se puede leer`}
                    </small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {lists && lists.some((l) => l.ownerId !== user?.id && !l.collaborative) ? (
        <p className="muted-text">
          🔒 Desde 2026 Spotify solo deja leer las canciones de listas tuyas o colaborativas. Para importar otra, en Spotify «Agrega a otra lista» todas sus canciones a una
          lista tuya.
        </p>
      ) : null}
    </div>
  );
}

function NoAudio() {
  return (
    <p className="sp-note">
      🎧 De Spotify solo se trae la <b>lista de canciones</b> (título, artista, duración). El audio no se puede descargar: va cifrado y las reglas de Spotify lo prohíben, aun
      con Premium. Para pistas, usa 🎚 Pistas con tu propio archivo o un multitrack comprado.
    </p>
  );
}

function Setup({ onSaved }: { onSaved(id: string): void }) {
  const [id, setId] = useState('');
  const [copied, setCopied] = useState(false);
  const uri = redirectUri();
  const problem = redirectProblem();
  return (
    <div className="sp">
      <NoAudio />
      <h3>Conectar Spotify (una sola vez por ministerio)</h3>
      <p className="muted-text">
        Spotify ya no deja que una app pública lea las listas de todos: cada ministerio crea su propia «app» gratis en Spotify (con una cuenta Premium) y la conecta aquí.
      </p>
      <ol className="sp-steps">
        <li>
          Entra a{' '}
          <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">
            developer.spotify.com/dashboard
          </a>{' '}
          con la cuenta <b>Premium</b> del ministerio y pulsa «Create app». Nombre y descripción: los que quieras.
        </li>
        <li>
          En «Redirect URIs» pega exactamente esta dirección y marca «Web API»:
          <span className="sp-uri">
            <code>{uri}</code>
            <button
              className="ctl small"
              onClick={() =>
                void navigator.clipboard.writeText(uri).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                })
              }
            >
              {copied ? '✓ Copiada' : 'Copiar'}
            </button>
          </span>
          {problem ? <span className="err-text">⚠ {problem}</span> : null}
        </li>
        <li>Guarda la app. En «User Management» agrega el correo de Spotify de cada persona que la va a usar (máximo 5: regla de Spotify).</li>
        <li>Copia el «Client ID» (en «Basic Information») y pégalo aquí:</li>
      </ol>
      <div className="row-btns">
        <input className="sp-input" value={id} onChange={(e) => setId(e.target.value)} placeholder="Client ID (32 letras y números)" spellCheck={false} />
        <button className="cta" disabled={!/^[0-9a-f]{32}$/i.test(id.trim())} onClick={() => onSaved(id.trim())}>
          Guardar
        </button>
      </div>
      <p className="muted-text">El Client ID se guarda solo en este dispositivo. No hace falta el «Client secret» (no lo pegues en ningún lado).</p>
    </div>
  );
}

/** «1 canción», «3 canciones» */
const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;

interface Row extends SpTrack {
  key: string;
}

function Tracks({ list, onBack }: { list: { id: string; name: string }; onBack(): void }) {
  const songs = useStore((d) => d.songs);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    let off = false;
    (list.id === '__saved' ? savedTracks() : playlistTracks(list.id))
      .then((ts) => {
        if (off) return;
        const r = ts.map((t) => ({ ...t, key: sheetKeyFor(t.title) }));
        setRows(r);
        setSel(new Set(r.map((x) => x.id)));
      })
      .catch((e: Error) => !off && setMsg(`⚠ ${e.message}`));
    return () => {
      off = true;
    };
  }, [list.id]);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (rows ?? []).filter((r) => !n || `${r.title} ${r.artist}`.toLowerCase().includes(n));
  }, [rows, q]);
  const chosen = (rows ?? []).filter((r) => sel.has(r.id));
  const inRep = (r: Row) => !!songs[r.key] && !songs[r.key].deleted;
  const hasLyrics = (r: Row) => !!songs[r.key]?.sheet?.trim();

  const addToRepertoire = (rs: Row[]) => {
    let n = 0;
    for (const r of rs) {
      if (inRep(r)) continue;
      store.upsertSong(r.key, r.title, r.artist, {});
      n++;
    }
    return n;
  };

  const importAll = async () => {
    const added = addToRepertoire(chosen);
    setMsg(`${n(added, 'canción nueva', 'canciones nuevas')} en tu Repertorio. Buscando letras…`);
    let found = 0;
    const missing: string[] = [];
    for (const [i, r] of chosen.entries()) {
      if (store.get().songs[r.key]?.sheet?.trim()) continue;
      setBusy(`Buscando letra ${i + 1}/${chosen.length}: ${r.title}`);
      try {
        const song = await fetchLyrics({ title: r.title, artist: r.artist.split(',')[0] }, 'manual');
        const text = song ? song.raw.plain || song.lines.map((l) => l.text).join('\n') : '';
        if (text.trim()) {
          store.upsertSong(r.key, r.title, r.artist, { sheet: text });
          found++;
        } else missing.push(r.title);
      } catch {
        missing.push(r.title);
      }
    }
    setBusy(null);
    setMsg(
      `Listo: ${n(added, 'canción nueva', 'canciones nuevas')} en el Repertorio y ${n(found, 'letra encontrada', 'letras encontradas')}.` +
        (missing.length ? ` Sin letra: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''} (agrégala en Repertorio).` : ''),
    );
  };

  const toProjection = () => {
    const withLyrics = chosen.filter(hasLyrics);
    const lps = proj.get().linesPerSlide;
    for (const r of withLyrics) {
      const sheet = store.get().songs[r.key]!.sheet!;
      proj.addItem({ id: uid(), type: 'song', title: r.title, subtitle: r.artist, slides: songSlides(sheet, lps), source: sheet }, false);
    }
    const skipped = chosen.length - withLyrics.length;
    setMsg(
      `${n(withLyrics.length, 'canción agregada', 'canciones agregadas')} al orden de Proyección.` +
        (skipped ? ` ${n(skipped, 'sin letra no se agregó', 'sin letra no se agregaron')} (usa «Traer al Repertorio con letra»).` : ''),
    );
  };

  const copyList = async () => {
    const text = chosen.map((r, i) => `${i + 1}. ${r.title} — ${r.artist}`).join('\n');
    await navigator.clipboard.writeText(`${list.name}\n${text}`);
    setMsg('Lista copiada (para WhatsApp o el grupo de la banda).');
  };

  return (
    <div className="sp">
      <div className="sp-head">
        <button className="ctl small" onClick={onBack}>
          ← Mis listas
        </button>
        <b>{list.name}</b>
        {rows ? <span className="muted-text">{rows.length} canciones</span> : null}
      </div>
      {rows === null && !msg ? <p className="muted-text">Cargando canciones…</p> : null}
      {rows ? (
        <>
          <div className="row-btns">
            <button className="cta" onClick={() => void importAll()} disabled={!!busy || !chosen.length} title="Las agrega al Repertorio y busca su letra en LRCLIB">
              ＋ Traer al Repertorio con letra ({chosen.length})
            </button>
            <button className="ctl" onClick={toProjection} disabled={!!busy || !chosen.length}>
              📽 Agregar a Proyección
            </button>
            <button className="ctl small" onClick={() => void copyList()} disabled={!chosen.length}>
              📋 Copiar lista
            </button>
            <button className="ctl small" onClick={() => go('proyeccion')}>
              Ir a Proyección →
            </button>
          </div>
          {busy ? <p className="muted-text">{busy}</p> : null}
          {msg ? <p className="sp-msg">{msg}</p> : null}
          <div className="row-btns">
            <input className="sp-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar por título o artista" />
            <button className="ctl small" onClick={() => setSel(new Set(rows.map((r) => r.id)))}>
              Todas
            </button>
            <button className="ctl small" onClick={() => setSel(new Set())}>
              Ninguna
            </button>
          </div>
          <ul className="sp-tracks">
            {shown.map((r) => (
              <li key={r.id} className={sel.has(r.id) ? 'on' : ''}>
                <label>
                  <input
                    type="checkbox"
                    checked={sel.has(r.id)}
                    onChange={(e) => {
                      const s = new Set(sel);
                      if (e.target.checked) s.add(r.id);
                      else s.delete(r.id);
                      setSel(s);
                    }}
                  />
                  <span className="sp-t">
                    <b>{r.title}</b>
                    <small>
                      {r.artist} · {fmtMs(r.ms)}
                    </small>
                  </span>
                </label>
                <span className="sp-tags">
                  {hasLyrics(r) ? <span className="tag amber">con letra</span> : inRep(r) ? <span className="tag dim">en Repertorio</span> : null}
                  {r.url ? (
                    <a className="ctl small" href={r.url} target="_blank" rel="noreferrer" title="Escucharla en Spotify">
                      ▶
                    </a>
                  ) : null}
                  <a
                    className="ctl small"
                    href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${r.title} ${r.artist}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    title="Buscar el video para separarla en 🎚 Pistas"
                  >
                    🔎 YouTube
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : msg ? (
        <p className="sp-msg">{msg}</p>
      ) : null}
    </div>
  );
}
