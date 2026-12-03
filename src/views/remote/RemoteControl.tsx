import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { channelName, normalizeCode, RemoteCmd, RemoteState } from '../../remote/remote';
import { sectionNames } from '../../projection/sections';
import { fmtTime } from '../../stems/notes';
import './remote.css';

/**
 * 📱 Pantalla del celular para el control remoto (`#/control/CÓDIGO`).
 * No carga el resto de la app (ni micrófono ni menú): solo el control.
 */

const SAVED = 'lsa.remote.last';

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
  return <div className="remote">{code.length === 6 ? <Controller code={code} /> : <EnterCode />}</div>;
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

function useRemote(code: string) {
  const [st, setSt] = useState<RemoteState | null>(null);
  const [status, setStatus] = useState<'connecting' | 'ok' | 'error'>('connecting');
  const [seen, setSeen] = useState(0);
  const chan = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!supabase) return setStatus('error');
    try {
      localStorage.setItem(SAVED, code);
    } catch {
      /* noop */
    }
    const c = supabase.channel(channelName(code), { config: { broadcast: { self: false, ack: false }, presence: { key: `phone-${Math.random().toString(36).slice(2)}` } } });
    c.on('broadcast', { event: 'state' }, ({ payload }) => {
      setSt(payload as RemoteState);
      setSeen(Date.now());
    }).subscribe(async (s) => {
      if (s === 'SUBSCRIBED') {
        setStatus('ok');
        await c.track({ role: 'phone' });
        void c.send({ type: 'broadcast', event: 'hello', payload: {} });
      } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') setStatus('error');
    });
    chan.current = c;
    return () => {
      chan.current = null;
      void supabase?.removeChannel(c);
    };
  }, [code]);

  // ¿La compu sigue ahí? (manda su estado al menos cada 4 s)
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const pcAlive = seen > 0 && now - seen < 10000;

  const send = (cmd: RemoteCmd) => {
    void chan.current?.send({ type: 'broadcast', event: 'cmd', payload: cmd });
    navigator.vibrate?.(15);
  };
  return { st, status, pcAlive, send };
}

function Controller({ code }: { code: string }) {
  const { st, status, pcAlive, send } = useRemote(code);
  const [tab, setTab] = useState<'live' | 'order'>('live');

  if (!supabase) return <p className="err-text">Esta versión de la app no tiene la nube configurada; el control remoto necesita internet.</p>;

  const head = (
    <header className="remote-head">
      <span className={`remote-dot ${pcAlive ? 'on' : ''}`} />
      <span>{status === 'error' ? 'Sin conexión' : pcAlive ? 'Conectado a la compu' : status === 'ok' ? 'Esperando a la compu…' : 'Conectando…'}</span>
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

  const liveItem = st.live ? st.items.find((i) => i.id === st.live!.itemId) : undefined;
  const showingLive = st.live && st.slidesOf === st.live.itemId;
  const cur = showingLive ? st.slides[st.live!.idx] : undefined;
  const next = showingLive ? st.slides[st.live!.idx + 1] : undefined;
  const names = showingLive && (liveItem?.type === 'song' || liveItem?.type === 'hymn') ? sectionNames(st.slides) : [];
  const trackHere = st.track.itemId;

  return (
    <>
      {head}
      <section className="remote-now">
        <div className="remote-now-meta">
          <b>{liveItem?.title ?? 'Nada en vivo'}</b>
          {cur ? <span>{cur.section}</span> : null}
          <span className={`remote-mode ${st.mode}`}>{st.mode === 'black' ? 'NEGRO' : st.mode === 'clear' ? 'FONDO' : st.mode === 'logo' ? 'LOGO' : 'EN VIVO'}</span>
        </div>
        <p className="remote-now-text">{cur?.text ?? '—'}</p>
        <p className="remote-next">{next ? `Sigue: ${next.text.split('\n')[0]}…` : ' '}</p>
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
        <button role="tab" aria-selected={tab === 'live'} className={tab === 'live' ? 'on' : ''} onClick={() => setTab('live')}>
          Diapositivas
        </button>
        <button role="tab" aria-selected={tab === 'order'} className={tab === 'order' ? 'on' : ''} onClick={() => setTab('order')}>
          Orden ({st.items.length})
        </button>
      </div>
      {tab === 'live' ? (
        <ol className="remote-list">
          {st.slides.map((s, i) => {
            const on = st.live?.itemId === st.slidesOf && st.live?.idx === i;
            const newSection = i === 0 || st.slides[i - 1].section !== s.section;
            return (
              <li key={i}>
                <button className={on ? 'on' : ''} onClick={() => st.slidesOf && send({ c: 'go', itemId: st.slidesOf, idx: i })}>
                  {newSection ? <small>{s.section}</small> : null}
                  {s.text}
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <ol className="remote-list">
          {st.items.map((it) => (
            <li key={it.id}>
              <button className={st.live?.itemId === it.id ? 'on' : ''} onClick={() => it.slides && send({ c: 'go', itemId: it.id, idx: 0 })} disabled={!it.slides}>
                {it.title}
                <small>
                  {it.slides} diapositivas{it.track ? ' · 🎚 con pista' : ''}
                </small>
              </button>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
