import { useEffect, useState } from 'react';
import { download } from '../../projection/export';
import { StoredTrack } from '../../stems/db';
import { exportMultitrack, PackOptions } from '../../stems/exportPack';
import { initialSync } from '../../stems/lyricSync';

/** Diálogo «📦 Paquete multitrack»: elegir qué incluir y descargar el ZIP. */
export function ExportPackDialog({ track, onClose }: { track: StoredTrack; onClose(): void }) {
  const hasLyrics = initialSync(track).some((l) => l.t !== null);
  const [opts, setOpts] = useState<PackOptions>({ audio: 'original', click: true, lyrics: true, midi: true, reaper: true, slides: hasLyrics });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const minutes = track.analysis.duration / (track.edit.speed || 1) / 60;
  // WAV estéreo de 16 bits a 44.1 kHz ≈ 10 MB por minuto y por pista
  const wavMb = Math.round(minutes * 10.1 * track.stems.length);

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose, busy]);

  const go = async () => {
    setErr('');
    try {
      const blob = await exportMultitrack(track, opts, setBusy);
      download(blob, `${track.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'pista'} - multitrack.zip`);
      onClose();
    } catch (e) {
      setErr(`No se pudo armar el paquete: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  const Check = ({ k, label, hint, disabled }: { k: keyof Omit<PackOptions, 'audio'>; label: string; hint: string; disabled?: boolean }) => (
    <label className={`xp-check ${disabled ? 'off' : ''}`}>
      <input type="checkbox" checked={!!opts[k] && !disabled} disabled={disabled} onChange={(e) => setOpts({ ...opts, [k]: e.target.checked })} />
      <span>
        <b>{label}</b>
        <small>{hint}</small>
      </span>
    </label>
  );

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="ly-dialog" role="dialog" aria-label="Paquete multitrack" onClick={(e) => e.stopPropagation()}>
        <div className="ly-dialog-head">
          <h2>📦 Paquete multitrack</h2>
          <button className="ctl icon" onClick={onClose} disabled={!!busy} aria-label="Cerrar">
            ✕
          </button>
        </div>
        <p className="muted-text">Todo se arma aquí mismo, sin el motor. Las pistas salen con el tono y la velocidad con que están guardadas.</p>

        <div className="xp-audio">
          <label className={opts.audio === 'original' ? 'on' : ''}>
            <input type="radio" name="xp-audio" checked={opts.audio === 'original'} onChange={() => setOpts({ ...opts, audio: 'original' })} />
            <span>
              <b>Como están guardadas</b>
              <small>MP3 (o el formato original si es un multitrack importado). Ligero.</small>
            </span>
          </label>
          <label className={opts.audio === 'wav' ? 'on' : ''}>
            <input type="radio" name="xp-audio" checked={opts.audio === 'wav'} onChange={() => setOpts({ ...opts, audio: 'wav' })} />
            <span>
              <b>WAV</b>
              <small>Para programas de audio (Reaper, Ableton…). Unos {wavMb} MB.</small>
            </span>
          </label>
        </div>

        <Check k="click" label="Click (metrónomo)" hint={track.analysis.bpm > 0 ? `Con los pulsos de la canción, ${Math.round(track.analysis.bpm * track.edit.speed)} BPM.` : 'Esta pista no tiene tempo.'} disabled={!(track.analysis.bpm > 0 || track.analysis.beats.length)} />
        <Check k="lyrics" label="Letra (.lrc, .srt, .txt)" hint={hasLyrics ? 'Con los tiempos de «Letra y karaoke».' : 'Sin tiempos todavía: solo el texto (márcalos en «Letra y karaoke»).'} />
        <Check k="midi" label="MIDI con marcas, letra y notas" hint="Tempo, secciones (Estrofa, Coro, Intro…), la letra y las notas del bajo y la melodía." />
        <Check k="reaper" label="Proyecto de REAPER (.rpp)" hint="Abre todas las pistas acomodadas, con el tempo y las marcas." />
        <Check k="slides" label="Diapositivas (.pptx)" hint="La letra en diapositivas con el tema de la Proyección." disabled={!initialSync(track).length} />

        {err ? <p className="err-text">{err}</p> : null}
        <div className="row-btns ly-dialog-foot">
          {busy ? <span className="muted-text">{busy}</span> : null}
          <button className="ctl" onClick={onClose} disabled={!!busy}>
            Cancelar
          </button>
          <button className="cta" onClick={() => void go()} disabled={!!busy}>
            {busy ? 'Armando…' : 'Descargar ZIP'}
          </button>
        </div>
      </div>
    </div>
  );
}
