import { useState } from 'react';
import { ProjItem } from '../../projection/model';
import { proj } from '../../projection/store';
import { loadItem, playPause, seek, setAutoNext, stop, unload, useTrackPlayer } from '../../projection/trackPlayer';
import { useTracks } from '../../stems/db';
import { initialSync, slidesWithTimes } from '../../stems/lyricSync';
import { fmtTime } from '../../stems/notes';
import { runAutoLyrics } from './AutoLyrics';

/** En la cabecera de las diapositivas: tocar con su pista, o vincular una pista de 🎚 Pistas. */
export function ItemTrackButtons({ item }: { item: ProjItem }) {
  const tracks = useTracks();
  const tp = useTrackPlayer();
  const [msg, setMsg] = useState('');
  if (item.type !== 'song' && item.type !== 'hymn') return null;

  if (item.trackId) {
    const here = tp.itemId === item.id;
    return (
      <>
        <button className="cta small-cta" onClick={() => void (here ? playPause() : loadItem(item.id, true))} title="Toca la pista y las diapositivas avanzan solas (P)">
          {here && tp.playing ? '❚❚ Pausar pista' : '▶ Tocar con su pista'}
        </button>
        <button
          className="ctl small"
          onClick={() => {
            if (here) void unload();
            proj.updateItem(item.id, { trackId: undefined, timing: undefined });
          }}
          title="Quitar la pista de esta canción"
        >
          Desvincular
        </button>
      </>
    );
  }

  if (!tracks?.length) return null;
  return (
    <span className="proj-link">
      <select
        value=""
        onChange={(e) => {
          const t = tracks.find((x) => x.id === e.target.value);
          if (!t) return;
          const lines = initialSync(t);
          if (lines.some((l) => l.t !== null)) {
            const { slides, times } = slidesWithTimes(lines, proj.get().linesPerSlide);
            proj.updateItem(item.id, { trackId: t.id, slides, timing: times });
            setMsg('Vinculada: las diapositivas avanzarán solas con la pista.');
          } else {
            // Sin tiempos: buscar/sincronizar la letra sola (✨), con el motor si está abierto
            proj.updateItem(item.id, { trackId: t.id, timing: undefined });
            setMsg('');
            const linked = proj.get().items.find((i) => i.id === item.id);
            if (linked) runAutoLyrics(linked);
          }
        }}
        aria-label="Vincular una pista"
      >
        <option value="">🎚 Vincular pista…</option>
        {tracks.map((t) => (
          <option key={t.id} value={t.id}>
            {t.title}
            {t.sync?.lines.some((l) => l.t !== null) || t.lrc ? ' · con letra' : ''}
          </option>
        ))}
      </select>
      {msg ? <small className="muted-text">{msg}</small> : null}
    </span>
  );
}

/** En la columna «En vivo»: la pista que suena, con sus controles. */
export function TrackBar() {
  const tp = useTrackPlayer();
  if (!tp.itemId && !tp.error) return null;
  const pct = tp.duration ? Math.min(100, (tp.t / tp.duration) * 100) : 0;
  return (
    <div className="proj-track">
      <div className="proj-track-head">
        <span className="eyebrow">🎚 Pista</span>
        <b>{tp.title}</b>
        {tp.itemId ? (
          <button className="proj-track-x" onClick={() => void unload()} aria-label="Quitar la pista">
            ✕
          </button>
        ) : null}
      </div>
      {tp.error ? <p className="err-text">{tp.error}</p> : null}
      {tp.loading ? (
        <p className="muted-text">{tp.loading}</p>
      ) : tp.itemId ? (
        <>
          <div className="proj-track-btns">
            <button className="cta" onClick={() => void playPause()} title="Tocar / pausar (P)">
              {tp.playing ? '❚❚ Pausa' : '▶ Tocar'}
            </button>
            <button className="ctl" onClick={stop} title="Detener y volver al inicio">
              ⏹
            </button>
            <span className="proj-track-time">
              {fmtTime(tp.t)} / {fmtTime(tp.duration)}
            </span>
          </div>
          <div
            className="proj-track-bar"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              seek(((e.clientX - r.left) / r.width) * tp.duration);
            }}
            role="slider"
            aria-label="Posición de la pista"
            aria-valuemin={0}
            aria-valuemax={Math.round(tp.duration)}
            aria-valuenow={Math.round(tp.t)}
          >
            <span style={{ width: `${pct}%` }} />
          </div>
          <label className="proj-inline">
            <input type="checkbox" checked={tp.autoNext} onChange={(e) => setAutoNext(e.target.checked)} />
            Al terminar, tocar la siguiente canción del orden con pista
          </label>
        </>
      ) : null}
    </div>
  );
}
