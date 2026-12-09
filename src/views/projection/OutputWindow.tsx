import { useEffect, useRef, useState } from 'react';
import { DEFAULT_THEME } from '../../projection/model';
import { SlideView } from '../../projection/SlideView';
import { CHANNEL, ChannelMsg, OutputState } from '../../projection/store';
import { IS_DESKTOP } from '../../platform/desktop';
import './projection.css';

/**
 * Pantalla de salida (`#/salida`): la ventana que va en el proyector o la TV.
 * Solo muestra lo que manda la pantalla de control por BroadcastChannel.
 * F o doble clic: pantalla completa. ← → también cambian de diapositiva.
 * En la app de escritorio la pantalla completa es la de la ventana (la abre Rust ya completa
 * si hay segunda pantalla); Esc la quita.
 */

async function desktopWindow() {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow();
}
export function OutputWindow() {
  const [st, setSt] = useState<OutputState | null>(null);
  const [full, setFull] = useState(false);
  const [idle, setIdle] = useState(false);
  const ch = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    document.title = 'Proyección · Live Stage Assistant';
    if (typeof BroadcastChannel === 'undefined') return;
    const c = new BroadcastChannel(CHANNEL);
    ch.current = c;
    c.onmessage = (e: MessageEvent<ChannelMsg>) => {
      if (e.data.type === 'state') setSt(e.data.state);
    };
    c.postMessage({ type: 'hello' } satisfies ChannelMsg);
    const ping = window.setInterval(() => c.postMessage({ type: 'ping' } satisfies ChannelMsg), 2000);
    return () => {
      window.clearInterval(ping);
      c.close();
    };
  }, []);

  const toggleFull = () => {
    if (IS_DESKTOP) {
      void desktopWindow().then(async (w) => {
        const now = !(await w.isFullscreen());
        await w.setFullscreen(now);
        setFull(now);
      });
      return;
    }
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  useEffect(() => {
    if (IS_DESKTOP) void desktopWindow().then((w) => w.isFullscreen().then(setFull));
    const onFs = () => setFull(!!document.fullscreenElement);
    const onKey = (e: KeyboardEvent) => {
      const send = (key: 'next' | 'prev') => ch.current?.postMessage({ type: 'key', key } satisfies ChannelMsg);
      if (e.key === 'f' || e.key === 'F') toggleFull();
      else if (e.key === 'Escape' && IS_DESKTOP) void desktopWindow().then((w) => w.setFullscreen(false)).then(() => setFull(false));
      else if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) send('next');
      else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) send('prev');
      else return;
      e.preventDefault();
    };
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // Esconder el cursor y el aviso cuando no se mueve el mouse
  useEffect(() => {
    let t = 0;
    const wake = () => {
      setIdle(false);
      window.clearTimeout(t);
      t = window.setTimeout(() => setIdle(true), 2500);
    };
    wake();
    window.addEventListener('mousemove', wake);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('mousemove', wake);
    };
  }, []);

  return (
    <div className={`output ${idle ? 'idle' : ''}`} onDoubleClick={toggleFull}>
      {st ? (
        <SlideView
          fill
          text={st.slide?.text ?? null}
          footer={st.footer}
          theme={st.theme}
          bgImage={st.bgImage}
          mode={st.mode}
          logoText={st.logoText}
          logoImage={st.logoImage}
          image={st.slide?.image}
          full={st.slide?.full}
          rows={st.slide?.rows}
          video={st.slide?.video}
          playVideo
          videoSound
        />
      ) : (
        <SlideView fill text={null} theme={DEFAULT_THEME} bgImage={null} mode="logo" logoText="Esperando la proyección…" />
      )}
      {!full && !idle ? (
        <div className="output-hint">
          <span>Esta ventana va en el proyector. Arrástrala a esa pantalla si no se abrió ahí.</span>
          <button className="cta" onClick={toggleFull}>
            ⛶ Pantalla completa (F)
          </button>
        </div>
      ) : null}
    </div>
  );
}
