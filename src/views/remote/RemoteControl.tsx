import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import type { BibleMeta } from '../../bible/store';
import type { Suggestion } from '../../bible/suggest';
import { channelName, servedByLan, normalizeCode, RemoteAdded, RemoteAnswer, RemoteAsk, RemoteCmd, RemoteMore, RemoteSlide, RemoteSong, RemoteState } from '../../remote/remote';
import type { Dir } from '../../projection/bibleMore';
import { sectionNames } from '../../projection/sections';
import { DEFAULT_THEME, ItemType } from '../../projection/model';
import { SlideView } from '../../projection/SlideView';
import { fmtTime } from '../../stems/notes';
import { BibleRefInput } from '../bible/BibleRefInput';
import './remote.css';

/**
 * 📱 Pantalla del celular para el control remoto (`#/control/CÓDIGO`).
 * No carga el resto de la app (ni micrófono ni menú): solo el control.
 * Las diapositivas se ven en miniatura, como en la compu; también se puede
 * agregar al orden un pasaje de la Biblia, una canción o un aviso.
 */

const SAVED = 'lsa.remote.last';
const TYPE_ICON: Record<ItemType, string> = { song: '🎵', hymn: '📖', bible: '📜', text: '📢', moment: '📌' };

function codeFromHash(): string {
  return normalizeCode(location.hash.replace(/^#\/control\/?/, ''));
}

export default function RemoteControl() {
  const [code, setCode] = useState(codeFromHash);
  useEffect(() => {
    const h = () => setCode(codeFromHash());
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  useEffect(() => {
    document.title = 'Control remoto · Live Stage Assistant';
  }, []);
  return <div className="remote">{code.length === 6 ? <Controller key={code} code={code} /> : <EnterCode />}</div>;
}

function EnterCode() {
  const [v, setV] = useState(() => {
    try {
      return localStorage.getItem(SAVED) ?? '';
    } catch {
      return '';
    }
  });
  const ok = normalizeCode(v).length === 6;
  return (
    <form
      className="remote-enter"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) location.hash = `#/control/${normalizeCode(v)}`;
      }}
    >
      <h1>📱 Control remoto</h1>
      <p>En la compu: 📽 Proyección → <b>📱 Control remoto</b>. Escribe aquí el código que aparece (o escanea el QR).</p>
      <input
        value={v}
        onChange={(e) => setV(normalizeCode(e.target.value))}
        placeholder="ABC123"
        autoCapitalize="characters"
        autoComplete="off"
        inputMode="text"
        aria-label="Código"
        autoFocus
      />
      <button className="cta" disabled={!ok}>
        Conectar
      </button>
      <a className="remote-back" href="#/inicio">
        ← Ir a la app
      </a>
    </form>
  );
}

type Ask = <T>(q: RemoteAsk, timeoutMs?: number) => Promise<T>;

/** Por dónde le llega la compu al celular ahora: el Wi-Fi (sin internet) o internet. */
type Via = 'lan' | 'cloud' | null;

/**
 * Conexión con la compu. Si la página la dio la propia compu por el Wi-Fi
 * (app de escritorio), se usa ese camino (funciona sin internet) y la nube
 * queda de respaldo; si vino de internet, solo la nube.
 */
function useRemote(code: string) {
  const [st, setSt] = useState<RemoteState | null>(null);
  const [cloud, setCloud] = useState<'off' | 'connecting' | 'ok' | 'error'>(supabase ? 'connecting' : 'off');
  const [lanOpen, setLanOpen] = useState(false);
  const [seen, setSeen] = useState(0);
  const [media, setMedia] = useState<Record<string, string | null>>({});
  const chan = useRef<RealtimeChannel | null>(null);
  const lanWs = useRef<WebSocket | null>(null);
  const cloudOk = useRef(false);
  const lastTs = useRef(0);
  const waiters = useRef(new Map<string, (a: RemoteAnswer) => void>());
  const asked = useRef(new Set<string>());
  const lan = useMemo(servedByLan, []);
  /** Mismo id por los dos caminos: la compu no lo cuenta dos veces. */
  const pid = useMemo(() => Math.random().toString(36).slice(2, 12), []);

  /** Lo que manda la compu (puede llegar repetido por los dos caminos). */
  const onEvent = useCallback((event: string, payload: unknown) => {
    if (event === 'state') {
      const s = payload as RemoteState;
      if (s.ts < lastTs.current) return; // uno viejo que llegó tarde por el otro camino
      lastTs.current = s.ts;
      setSt(s);
      setSeen(Date.now());
    } else if (event === 'answer') {
      const a = payload as RemoteAnswer;
      waiters.current.get(a.rid)?.(a);
    } else if (event === 'media') {
      const { id, url } = payload as { id: string; url: string | null };
      setMedia((m) => ({ ...m, [id]: url }));
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED, code);
    } catch {
      /* noop */
    }
    lastTs.current = 0;
  }, [code]);

  // 🌐 Por internet (Supabase)
  useEffect(() => {
    if (!supabase) return;
    setCloud('connecting');
    const c = supabase.channel(channelName(code), { config: { broadcast: { self: false, ack: false }, presence: { key: `phone-${pid}` } } });
    for (const ev of ['state', 'answer', 'media']) c.on('broadcast', { event: ev }, ({ payload }) => onEvent(ev, payload));
    c.subscribe(async (s) => {
      if (s === 'SUBSCRIBED') {
        cloudOk.current = true;
        setCloud('ok');
        await c.track({ role: 'phone' });
        void c.send({ type: 'broadcast', event: 'hello', payload: {} });
      } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') {
        cloudOk.current = false;
        setCloud('error');
      }
    });
    chan.current = c;
    return () => {
      chan.current = null;
      cloudOk.current = false;
      void supabase?.removeChannel(c);
    };
  }, [code, pid, onEvent]);

  // 📶 Por el Wi-Fi de la compu (solo si la página vino de ahí)
  useEffect(() => {
    if (!lan) return;
    let alive = true;
    let retry = 0;
    const connect = () => {
      const ws = new WebSocket(`ws://${location.host}/ws?role=phone&code=${code}&id=${pid}`);
      lanWs.current = ws;
      ws.onopen = () => {
        setLanOpen(true);
        ws.send(JSON.stringify({ event: 'hello', payload: {} }));
      };
      ws.onmessage = (e) => {
        try {
          const m = JSON.parse(String(e.data)) as { event: string; payload: unknown };
          onEvent(m.event, m.payload);
        } catch {
          /* mensaje roto */
        }
      };
      ws.onclose = () => {
        if (lanWs.current === ws) lanWs.current = null;
        setLanOpen(false);
        if (alive) retry = window.setTimeout(connect, 2000);
      };
    };
    connect();
    return () => {
      alive = false;
      window.clearTimeout(retry);
      const ws = lanWs.current;
      lanWs.current = null;
      ws?.close();
    };
  }, [lan, code, pid, onEvent]);

  // ¿La compu sigue ahí? (manda su estado al menos cada 4 s)
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const pcAlive = seen > 0 && now - seen < 10000;

  /** Manda por UN solo camino (si fuera por los dos, «Siguiente» avanzaría dos veces). */
  const emit = useCallback((event: string, payload: unknown): boolean => {
    const ws = lanWs.current;
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ event, payload }));
      return true;
    }
    if (chan.current && cloudOk.current) {
      void chan.current.send({ type: 'broadcast', event, payload });
      return true;
    }
    return false;
  }, []);

  const send = useCallback(
    (cmd: RemoteCmd) => {
      emit('cmd', cmd);
      navigator.vibrate?.(15);
    },
    [emit],
  );

  const ask: Ask = useCallback(
    <T,>(q: RemoteAsk, timeoutMs = 10000) =>
      new Promise<T>((resolve, reject) => {
        const rid = Math.random().toString(36).slice(2);
        const t = window.setTimeout(() => {
          waiters.current.delete(rid);
          reject(new Error('La compu no contestó. Revisa la conexión y que la compu tenga la versión más nueva de la app.'));
        }, timeoutMs);
        waiters.current.set(rid, (a) => {
          window.clearTimeout(t);
          waiters.current.delete(rid);
          if (a.ok) resolve(a.data as T);
          else reject(new Error(a.error));
        });
        if (!emit('ask', { rid, q })) {
          window.clearTimeout(t);
          waiters.current.delete(rid);
          reject(new Error('Sin conexión con la compu.'));
        }
      }),
    [emit],
  );

  /** Pide a la compu las imágenes que faltan (llegan una por una como «media»). */
  const need = useCallback(
    (ids: (string | null | undefined)[]) => {
      const missing = [...new Set(ids.filter((x): x is string => !!x && !asked.current.has(x)))];
      if (!missing.length) return;
      missing.forEach((x) => asked.current.add(x));
      ask<number>({ a: 'media', ids: missing }, 120000).catch(() => missing.forEach((x) => asked.current.delete(x)));
    },
    [ask],
  );

  const via: Via = lanOpen ? 'lan' : cloud === 'ok' ? 'cloud' : null;
  // Sin ningún camino: error solo si ya se intentó todo lo que hay
  const status: 'connecting' | 'ok' | 'error' = via ? 'ok' : (cloud === 'error' || cloud === 'off') && !lan ? 'error' : 'connecting';
  return { st, status, via, lan, pcAlive, send, ask, media, need };
}

function Controller({ code }: { code: string }) {
  const { st, status, via, lan, pcAlive, send, ask, media, need } = useRemote(code);
  const [tab, setTab] = useState<'slides' | 'order' | 'add'>('slides');
  /** Elemento que se está viendo (null = el que está en vivo o el elegido en la compu). */
  const [viewId, setViewId] = useState<string | null>(null);
  const [viewed, setViewed] = useState<Record<string, { rev: string; slides: RemoteSlide[] }>>({});
  const [viewErr, setViewErr] = useState('');
  const v2 = (st?.v ?? 1) >= 2;

  // Si se ve otro elemento, pedirle a la compu sus diapositivas (y otra vez si cambian)
  const viewItem = st && viewId && viewId !== st.slidesOf ? st.items.find((i) => i.id === viewId) : undefined;
  const fetching = useRef(new Set<string>());
  const wantRev = viewItem?.rev ?? '';
  const haveRev = viewId ? viewed[viewId]?.rev : undefined;
  useEffect(() => {
    if (!st || !viewId || viewId === st.slidesOf) return;
    if (!viewItem) return setViewId(null);
    const key = `${viewId}:${wantRev}`;
    if (haveRev === wantRev || fetching.current.has(key)) return;
    fetching.current.add(key);
    setViewErr('');
    ask<RemoteSlide[]>({ a: 'slides', itemId: viewId })
      .then((slides) => setViewed((v) => ({ ...v, [viewId]: { rev: wantRev, slides } })))
      .catch((e) => setViewErr((e as Error).message))
      .finally(() => fetching.current.delete(key));
  }, [st, viewId, viewItem, wantRev, haveRev, ask]);

  const listId = viewItem ? viewItem.id : st?.slidesOf ?? null;
  const listSlides = viewItem ? viewed[viewItem.id]?.slides : st?.slides;

  const showingLive = !!st?.live && st.slidesOf === st.live.itemId;
  const cur = showingLive ? st!.slides[st!.live!.idx] : undefined;
  const next = showingLive ? st!.slides[st!.live!.idx + 1] : undefined;

  // Imágenes: fondo, logo, la diapositiva en vivo, la que sigue y las de la lista
  useEffect(() => {
    if (!st || !v2) return;
    need([st.bg, st.logo, cur?.image, next?.image, ...(listSlides ?? []).map((s) => s.image)]);
  }, [st, v2, cur, next, listSlides, need]);

  if (!supabase && !lan) return <p className="err-text">Esta versión de la app no tiene la nube configurada; el control remoto necesita internet.</p>;

  const head = (
    <header className="remote-head">
      <span className={`remote-dot ${pcAlive ? 'on' : ''}`} />
      <span>
        {status === 'error' ? 'Sin conexión' : pcAlive ? 'Conectado a la compu' : status === 'ok' ? 'Esperando a la compu…' : 'Conectando…'}
        {via && pcAlive ? <small className="remote-via">{via === 'lan' ? ' · 📶 Wi-Fi' : ' · 🌐 internet'}</small> : null}
      </span>
      <span className="remote-codetag">{code}</span>
      <a href="#/control" className="remote-change" aria-label="Cambiar de código">
        ✕
      </a>
    </header>
  );

  if (!st) {
    return (
      <>
        {head}
        <div className="remote-wait">
          <p>Abre la Proyección en la compu y deja abierta la ventana del control remoto.</p>
          <p className="muted-text">Si el código cambió, toca ✕ y escribe el nuevo.</p>
        </div>
      </>
    );
  }

  const theme = st.theme ?? DEFAULT_THEME;
  const bgImage = st.bg ? media[st.bg] ?? null : null;
  const logoImage = st.logo ? media[st.logo] ?? null : null;
  const pic = (s: RemoteSlide | undefined) => (s?.image ? media[s.image] ?? null : null);
  const liveItem = st.live ? st.items.find((i) => i.id === st.live!.itemId) : undefined;
  const nextItem = showingLive && !next && liveItem ? st.items.slice(st.items.indexOf(liveItem) + 1).find((i) => i.slides) : undefined;
  const names = showingLive && (liveItem?.type === 'song' || liveItem?.type === 'hymn') ? sectionNames(st.slides) : [];
  const trackHere = st.track.itemId;
  const preview = (s: RemoteSlide | undefined, mode = st.mode) => (
    <SlideView
      text={s ? s.text : null}
      footer={s?.footer}
      theme={theme}
      bgImage={bgImage}
      mode={mode}
      logoText={st.logoText ?? ''}
      logoImage={logoImage}
      image={s?.image}
      imageUrl={pic(s)}
      full={s?.full}
      rows={s?.rows}
    />
  );

  const viewSlides = (id: string) => {
    setViewId(id);
    setTab('slides');
  };

  return (
    <>
      {head}
      <section className="remote-now">
        <div className="remote-now-meta">
          <b>{liveItem?.title ?? 'Nada en vivo'}</b>
          {cur ? <span>{cur.section}</span> : null}
          <span className={`remote-mode ${st.mode}`}>{st.mode === 'black' ? 'NEGRO' : st.mode === 'clear' ? 'FONDO' : st.mode === 'logo' ? 'LOGO' : 'EN VIVO'}</span>
        </div>
        <div className="remote-screen">{cur || st.mode !== 'normal' ? preview(cur) : <div className="remote-screen-empty">Nada en vivo: toca una diapositiva o «Siguiente».</div>}</div>
        {next ? (
          <div className="remote-next">
            <span>Sigue</span>
            <div className="remote-next-thumb">{preview(next, 'normal')}</div>
            <p>{next.text.split('\n')[0] || next.section}</p>
          </div>
        ) : nextItem ? (
          <div className="remote-next">
            <span>Sigue</span>
            <p>
              {TYPE_ICON[nextItem.type]} {nextItem.title}
            </p>
          </div>
        ) : null}
        {!st.output ? <p className="remote-warn">La pantalla del proyector no está abierta en la compu.</p> : null}
      </section>

      <div className="remote-nav">
        <button className="ctl" onClick={() => send({ c: 'prev' })} aria-label="Anterior">
          ◀
        </button>
        <button className="cta" onClick={() => send({ c: 'next' })}>
          Siguiente ▶
        </button>
      </div>

      {v2 && liveItem?.type === 'bible' ? (
        <KeepReading key={liveItem.id} ask={ask} itemId={liveItem.id} rev={liveItem.rev ?? ''} onLast={showingLive && st.live!.idx === st.slides.length - 1} />
      ) : null}

      <div className="remote-modes">
        {(['black', 'clear', 'logo'] as const).map((m) => (
          <button key={m} className={`ctl small ${st.mode === m ? 'active' : ''}`} onClick={() => send({ c: 'mode', m })}>
            {m === 'black' ? '⬛ Negro' : m === 'clear' ? '🖼 Solo fondo' : '✨ Logo'}
          </button>
        ))}
      </div>
      {names.length ? (
        <section className="remote-block">
          <span className="eyebrow">🔁 Repetir</span>
          <div className="remote-chips">
            <button className="ctl" onClick={() => send({ c: 'repeat', name: null })}>
              ↺ Esta parte
            </button>
            {names.map((n) => (
              <button key={n} className={`ctl ${st.repeat?.name === n ? 'active' : ''}`} onClick={() => send({ c: 'repeat', name: n })}>
                {n}
              </button>
            ))}
          </div>
          {st.repeat ? (
            <div className="remote-plan" role="status">
              <span>
                Al terminar «{st.repeat.after}» → otra vez <b>«{st.repeat.name}»</b>
              </span>
              <button className="ctl small" onClick={() => send({ c: 'cancelRepeat' })}>
                ✕
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {trackHere || liveItem?.track ? (
        <section className="remote-block remote-track">
          <span className="eyebrow">🎚 Pista {trackHere ? `· ${st.track.title}` : ''}</span>
          <div className="remote-chips">
            <button className="cta" onClick={() => send({ c: 'play', itemId: trackHere ? undefined : liveItem?.id })} disabled={st.track.loading}>
              {st.track.loading ? 'Cargando…' : st.track.playing ? '❚❚ Pausa' : '▶ Tocar'}
            </button>
            {trackHere ? (
              <button className="ctl" onClick={() => send({ c: 'stop' })} aria-label="Detener">
                ⏹
              </button>
            ) : null}
            {trackHere ? (
              <span className="muted-text">
                {fmtTime(st.track.t)} / {fmtTime(st.track.duration)}
              </span>
            ) : null}
          </div>
        </section>
      ) : null}

      <div className="remote-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'slides'} className={tab === 'slides' ? 'on' : ''} onClick={() => setTab('slides')}>
          Diapositivas
        </button>
        <button role="tab" aria-selected={tab === 'order'} className={tab === 'order' ? 'on' : ''} onClick={() => setTab('order')}>
          Orden ({st.items.length})
        </button>
        <button role="tab" aria-selected={tab === 'add'} className={tab === 'add' ? 'on' : ''} onClick={() => setTab('add')}>
          ＋ Agregar
        </button>
      </div>

      {tab === 'slides' ? (
        <>
          {viewItem ? (
            <div className="remote-viewing">
              <span>
                👁 Viendo <b>{viewItem.title}</b> · toca una para ponerla en vivo
              </span>
              <button className="ctl small" onClick={() => setViewId(null)}>
                Volver a lo en vivo
              </button>
            </div>
          ) : null}
          {viewErr ? <p className="err-text">{viewErr}</p> : null}
          {!listSlides ? (
            <p className="muted-text remote-empty">Cargando diapositivas…</p>
          ) : !listSlides.length ? (
            <p className="muted-text remote-empty">Este elemento no tiene diapositivas.</p>
          ) : (
            <ol className="remote-grid">
              {listSlides.map((s, i) => {
                const on = st.live?.itemId === listId && st.live?.idx === i;
                return (
                  <li key={i}>
                    <button className={on ? 'on' : ''} onClick={() => listId && send({ c: 'go', itemId: listId, idx: i })} aria-label={`Diapositiva ${i + 1}: ${s.section}`}>
                      {v2 ? preview(s, 'normal') : <span className="remote-grid-text">{s.text || '—'}</span>}
                      <small>
                        {i + 1}. {s.section}
                        {s.video ? ' · 🎬' : ''}
                      </small>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </>
      ) : tab === 'order' ? (
        <ol className="remote-list">
          {st.items.map((it) => (
            <li key={it.id} className="remote-order-row">
              <button
                className={st.live?.itemId === it.id ? 'on' : ''}
                onClick={() => (v2 ? viewSlides(it.id) : it.slides && send({ c: 'go', itemId: it.id, idx: 0 }))}
                disabled={!it.slides}
              >
                <span>
                  {TYPE_ICON[it.type]} {it.title}
                </span>
                <small>
                  {it.slides ? `${it.slides} diapositiva${it.slides === 1 ? '' : 's'}` : 'sin diapositivas'}
                  {it.track ? ' · 🎚 con pista' : ''}
                  {st.live?.itemId === it.id ? ' · EN VIVO' : ''}
                </small>
              </button>
              {v2 && it.slides ? (
                <button className="remote-golive" onClick={() => send({ c: 'go', itemId: it.id, idx: 0 })} aria-label={`Poner en vivo ${it.title}`}>
                  ▶
                </button>
              ) : null}
            </li>
          ))}
          {!st.items.length ? <li className="muted-text remote-empty">El orden está vacío. Agrega algo en «＋ Agregar».</li> : null}
        </ol>
      ) : v2 ? (
        <AddPanel ask={ask} onView={viewSlides} />
      ) : (
        <p className="remote-warn">Para agregar desde el celular, la compu necesita la versión más nueva de la app (actualízala o abre la página web).</p>
      )}
    </>
  );
}

// ── 📖 Leer anterior / Seguir leyendo ────────────────────────────────────────

/** Con un pasaje en vivo: agregarle el versículo de antes o el de después (los busca la compu en su Biblia). */
function KeepReading({ ask, itemId, rev, onLast }: { ask: Ask; itemId: string; rev: string; onLast: boolean }) {
  const [more, setMore] = useState<RemoteMore | null>(null);
  const [busy, setBusy] = useState<Dir | null>(null);
  const [err, setErr] = useState('');

  // Se vuelve a preguntar cuando cambia el pasaje (también si lo alargaron desde la compu)
  useEffect(() => {
    let alive = true;
    ask<RemoteMore>({ a: 'more', itemId })
      .then((r) => alive && setMore(r))
      .catch(() => alive && setMore(null));
    return () => {
      alive = false;
    };
  }, [ask, itemId, rev]);

  if (!more || (!more.prev && !more.next)) return null;

  const add = async (dir: Dir) => {
    setBusy(dir);
    setErr('');
    try {
      setMore(await ask<RemoteMore>({ a: 'keepReading', itemId, dir }));
      navigator.vibrate?.(20);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const short = (t: string) => (t.length > 60 ? `${t.slice(0, 58).trimEnd()}…` : t);

  return (
    <section className="remote-more">
      {more.prev ? (
        <button className="remote-more-btn" onClick={() => void add('prev')} disabled={!!busy}>
          <b>◀ Leer anterior · {more.prev.ref}</b>
          <span>{busy === 'prev' ? 'Agregando…' : short(more.prev.t)}</span>
        </button>
      ) : (
        <span className="remote-more-end">Principio del libro</span>
      )}
      {more.next ? (
        <button className={`remote-more-btn ${onLast ? 'hot' : ''}`} onClick={() => void add('next')} disabled={!!busy}>
          <b>Seguir leyendo · {more.next.ref} ▶</b>
          <span>{busy === 'next' ? 'Agregando…' : short(more.next.t)}</span>
        </button>
      ) : (
        <span className="remote-more-end">Fin del libro</span>
      )}
      {err ? <p className="err-text">{err}</p> : null}
    </section>
  );
}

// ── ＋ Agregar ───────────────────────────────────────────────────────────────

function AddPanel({ ask, onView }: { ask: Ask; onView(id: string): void }) {
  const [kind, setKind] = useState<'bible' | 'song' | 'text'>('bible');
  const [done, setDone] = useState<{ added: RemoteAdded; live: boolean } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (q: RemoteAsk & { live: boolean }) => {
    setErr('');
    setDone(null);
    setBusy(true);
    try {
      const added = await ask<RemoteAdded>(q);
      setDone({ added, live: q.live });
      navigator.vibrate?.(30);
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="remote-add">
      <div className="remote-chips">
        {(
          [
            ['bible', '📜 Biblia'],
            ['song', '🎵 Canción'],
            ['text', '📢 Aviso'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            className={`ctl small ${kind === k ? 'active' : ''}`}
            onClick={() => {
              setKind(k);
              setErr('');
              setDone(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {kind === 'bible' ? <AddBible ask={ask} run={run} busy={busy} /> : kind === 'song' ? <AddSong ask={ask} run={run} busy={busy} /> : <AddText run={run} busy={busy} />}
      {err ? <p className="err-text">{err}</p> : null}
      {done ? (
        <div className="remote-done" role="status">
          <span>
            ✓ «{done.added.title}» ({done.added.slides} diapositiva{done.added.slides === 1 ? '' : 's'}){' '}
            {done.live ? 'ya está en vivo.' : 'quedó después de lo que está en vivo.'}
          </span>
          <button className="ctl small" onClick={() => onView(done.added.id)}>
            Ver
          </button>
        </div>
      ) : null}
      <p className="muted-text">Lo que agregues queda en el orden justo después de lo que está en vivo (o al final si no hay nada).</p>
    </section>
  );
}

type Run = (q: RemoteAsk & { live: boolean }) => Promise<boolean>;

function AddButtons({ onAdd, disabled }: { onAdd(live: boolean): void; disabled: boolean }) {
  return (
    <div className="remote-add-btns">
      <button className="ctl" onClick={() => onAdd(false)} disabled={disabled}>
        ＋ Agregar al orden
      </button>
      <button className="cta" onClick={() => onAdd(true)} disabled={disabled}>
        ▶ Proyectar ya
      </button>
    </div>
  );
}

function AddBible({ ask, run, busy }: { ask: Ask; run: Run; busy: boolean }) {
  const [bibles, setBibles] = useState<BibleMeta[] | null>(null);
  const [vid, setVid] = useState('');
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    ask<{ list: BibleMeta[]; current: string | null }>({ a: 'bibles' })
      .then((r) => {
        if (!alive) return;
        setBibles(r.list);
        setVid(r.current ?? r.list[0]?.id ?? '');
      })
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [ask]);

  const bible = bibles?.find((b) => b.id === vid);
  const suggest = useCallback((b: BibleMeta, text: string) => ask<Suggestion[]>({ a: 'suggest', bibleId: b.id, text }), [ask]);
  const add = async (live: boolean, text = q) => {
    if (!bible || !text.trim()) return;
    if (await run({ a: 'addBible', bibleId: bible.id, text, live })) setQ('');
  };

  if (err) return <p className="err-text">{err}</p>;
  if (!bibles) return <p className="muted-text">Preguntando a la compu qué Biblias tiene…</p>;
  if (!bibles.length) return <p className="remote-warn">La compu no tiene ninguna Biblia instalada (📜 Biblia → instalar la RV1909).</p>;
  return (
    <div className="remote-form">
      <div className="remote-form-row">
        <select value={vid} onChange={(e) => setVid(e.target.value)} aria-label="Versión">
          {bibles.map((b) => (
            <option key={b.id} value={b.id}>
              {b.abbr || b.name}
            </option>
          ))}
        </select>
        <BibleRefInput bible={bible} value={q} onChange={setQ} onSubmit={(v) => void add(false, v)} suggest={suggest} placeholder="Juan 3:16 · Salmo 23 · no temas" />
      </div>
      <AddButtons onAdd={(live) => void add(live)} disabled={busy || !q.trim()} />
    </div>
  );
}

function AddSong({ ask, run, busy }: { ask: Ask; run: Run; busy: boolean }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<RemoteSong[] | null>(null);
  const [err, setErr] = useState('');
  const [added, setAdded] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    const t = window.setTimeout(() => {
      ask<RemoteSong[]>({ a: 'songs', q })
        .then((r) => {
          if (!alive) return;
          setList(r);
          setErr('');
        })
        .catch((e) => alive && setErr((e as Error).message));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [q, ask]);

  const add = async (s: RemoteSong, live: boolean) => {
    if (await run({ a: 'addSong', key: s.key, live })) setAdded((a) => [...a, s.key]);
  };

  return (
    <div className="remote-form">
      <input className="proj-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Título, artista o número de himno" aria-label="Buscar canción" />
      {err ? <p className="err-text">{err}</p> : null}
      {list === null ? (
        <p className="muted-text">Buscando en la compu…</p>
      ) : !list.length ? (
        <p className="muted-text">{q.trim() ? `Nada coincide con «${q}».` : 'La compu no tiene canciones con letra (Repertorio, Himnario o la bóveda de la banda).'}</p>
      ) : (
        <ul className="remote-songs">
          {list.map((s) => (
            <li key={s.key}>
              <span>
                <b>{s.title}</b>
                <small>{s.origin}</small>
              </span>
              <button className="ctl small" onClick={() => void add(s, false)} disabled={busy} aria-label={`Agregar ${s.title}`}>
                {added.includes(s.key) ? '✓' : '＋'}
              </button>
              <button className="ctl small" onClick={() => void add(s, true)} disabled={busy} aria-label={`Proyectar ${s.title}`}>
                ▶
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AddText({ run, busy }: { run: Run; busy: boolean }) {
  const [title, setTitle] = useState('Avisos');
  const [text, setText] = useState('');
  const add = async (live: boolean) => {
    if (await run({ a: 'addText', title, text, live })) setText('');
  };
  const n = useMemo(() => text.split(/\n\s*\n/).filter((x) => x.trim()).length, [text]);
  return (
    <div className="remote-form">
      <input className="proj-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título (solo para el orden)" aria-label="Título" />
      <textarea
        className="proj-input"
        rows={6}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'Bienvenidos a la casa de Dios\n\nCulto de oración\nmiércoles 7:00 pm\n\n(Un renglón en blanco = otra diapositiva)'}
        aria-label="Texto del aviso"
      />
      {n > 1 ? <p className="muted-text">{n} diapositivas</p> : null}
      <AddButtons onAdd={(live) => void add(live)} disabled={busy || !text.trim()} />
    </div>
  );
}
