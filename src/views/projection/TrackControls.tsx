import { useState } from 'react';
import { ProjItem } from '../../projection/model';
import { proj } from '../../projection/store';
import {
  loadItem,
  playPause,
  resetMix,
  saveMix,
  seek,
  setAutoNext,
  setMasterVolume,
  setStemVolume,
  stop,
  toggleMute,
  toggleSolo,
  toggleVoice,
  unload,
  useTrackPlayer,
} from '../../projection/trackPlayer';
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
          <MixPanel />
          <label className="proj-inline">
            <input type="checkbox" checked={tp.autoNext} onChange={(e) => setAutoNext(e.target.checked)} />
            Al terminar, tocar la siguiente canción del orden con pista
          </label>
        </>
      ) : null}
    </div>
  );
}

/**
 * 🎚 Mezcla en vivo de la pista que suena: volumen general, «Sin voz» con un
 * clic y, abierta, cada instrumento con su volumen, M (silencio) y S (solo).
 */
function MixPanel() {
  const tp = useTrackPlayer();
  const [open, setOpen] = useState(false);
  if (!tp.mix.length) return null;
  const voice = tp.mix.find((m) => m.name === 'vocals') ?? tp.mix.find((m) => /voz|vocal|voice/i.test(m.label));
  const anySolo = tp.mix.some((m) => m.solo);
  const changed = tp.mix.some((m) => m.mute || m.solo);
  return (
    <div className="proj-mix">
      <div className="proj-mix-top">
        <label className="proj-mix-master" title="Volumen general">
          <span aria-hidden>{tp.master === 0 ? '🔇' : '🔊'}</span>
          <input type="range" min={0} max={1.5} step={0.05} value={tp.master} onChange={(e) => setMasterVolume(Number(e.target.value))} aria-label="Volumen general" />
        </label>
        {voice ? (
          <button className={`ctl small ${voice.mute ? 'active' : ''}`} onClick={toggleVoice} title="Quitar o regresar la voz principal (para que cante el equipo)">
            {voice.mute ? '🎤 Regresar voz' : '🎤 Sin voz'}
          </button>
        ) : null}
        <button className={`ctl small ${open ? 'active' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
          🎚 Mezcla
        </button>
      </div>
      {open ? (
        <div className="proj-mix-rows">
          {tp.mix.map((m) => {
            const silent = anySolo ? !m.solo : m.mute;
            return (
              <div key={m.name} className={`proj-mix-row ${silent ? 'silent' : ''}`}>
                <span className="proj-mix-name" title={m.label}>
                  {m.emoji} {m.label}
                </span>
                <button className={`mix-btn ${m.mute ? 'on mute' : ''}`} onClick={() => toggleMute(m.name)} title="Silenciar" aria-pressed={m.mute}>
                  M
                </button>
                <button className={`mix-btn ${m.solo ? 'on solo' : ''}`} onClick={() => toggleSolo(m.name)} title="Solo: escuchar solo esta" aria-pressed={m.solo}>
                  S
                </button>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={m.vol}
                  onChange={(e) => setStemVolume(m.name, Number(e.target.value))}
                  aria-label={`Volumen de ${m.label}`}
                />
              </div>
            );
          })}
          <div className="proj-mix-foot">
            {changed ? (
              <button className="ctl small" onClick={resetMix}>
                ↺ Todas
              </button>
            ) : null}
            {tp.mixDirty ? (
              <button className="ctl small" onClick={() => void saveMix()} title="Que esta pista se cargue siempre con esta mezcla (también en 🎚 Pistas)">
                💾 Guardar mezcla
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
