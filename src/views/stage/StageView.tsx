import { useEffect, useMemo, useState } from 'react';
import {
  centsOff,
  chordName,
  diatonicChords,
  keyLabel,
  keyUsesFlats,
  MAJOR_SCALE,
  MINOR_SCALE,
  midiToNoteName,
  pc,
  pcName,
  suggestChord,
} from '../../audio/music';
import { HelpButton } from '../../app/HelpButton';
import { fmtDuration } from '../../lib/recordings';
import { useLive } from '../../live/LiveProvider';
import { MicSelect, NotationToggle } from '../../live/controls';
import { chordToString } from '../../song/chords';
import { keyName, SheetEditor } from '../../song/ChordSheet';
import { LyricsStrip, SongBar } from '../../song/SongBar';
import { CueBanner, PeerChips } from '../band/JamView';
import { STAGE_STEPS, Tour } from '../Tour';

const LEDS = 16;

/**
 * 🎤 Escenario: la pantalla en vivo (nota, afinador, tonalidad, acordes
 * transportados, letra que sigue al cantante, REC y la barra de la JAM).
 * El estado vive en `LiveProvider`; esta pantalla solo lo muestra.
 */
export function StageView() {
  const L = useLive();
  const { follower, notation, key, midi, live, histogram, micStatus } = L;
  const { jumpTo, line: lyricLine, song } = follower;
  const [stageTour, setStageTour] = useState(false);

  // Al entrar: encender el micrófono (si no lo estaba) y contar las notas para el rango de la canción
  useEffect(() => {
    L.ensureMic();
    L.setOnStage(true);
    return () => L.setOnStage(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Flechas ↑/↓ o PageUp/PageDown (pedal Bluetooth) para mover la letra
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (!song || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        jumpTo(lyricLine + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        jumpTo(lyricLine - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [song, lyricLine, jumpTo]);

  // Cronómetro de la grabación
  const [, tick] = useState(0);
  useEffect(() => {
    if (!L.recInfo) return;
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [L.recInfo]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  // ── Derivados ─────────────────────────────────────────────────────────────
  const flats = keyUsesFlats(key);
  const note = midi !== null ? midiToNoteName(midi, notation, flats) : null;
  const cents = midi !== null ? centsOff(midi) : 0;
  const notePc = midi !== null ? pc(midi) : null;
  const chords = useMemo(() => (key ? diatonicChords(key) : []), [key]);
  const suggested = live && notePc !== null ? suggestChord(chords, notePc) : null;
  const scalePcs = key ? (key.scale === 'major' ? MAJOR_SCALE : MINOR_SCALE).map((i) => (key.root + i) % 12) : [];
  const inScale = notePc !== null && key ? scalePcs.includes(notePc) : true;
  const histMax = Math.max(...histogram, 1e-6);
  const tuneClass = Math.abs(cents) <= 10 ? 'in-tune' : Math.abs(cents) <= 25 ? 'near' : 'off';
  const { sheetLines, origKey, targetKey, shift, shiftLabel, tp, sheetFor, lineSheet, manualShift, setManualShift, jam, jamEvent, setIndex } = L;
  const litLeds = Math.round(L.level * LEDS);

  return (
    <div className={`stage ${live ? 'is-live' : ''}`}>
      <div className="spotlight" aria-hidden />

      {/* ── Barra del escenario ─────────────────────── */}
      <header className="topbar">
        <div className="brand">
          <span className={`onair ${micStatus === 'active' ? 'on' : ''}`}>ON AIR</span>
          <span className="brand-name">
            Escenario
            <small>Tono, acordes y letra en vivo</small>
          </span>
        </div>

        <button
          className={`ctl rec ${L.recInfo ? 'on' : ''}`}
          data-tour="rec"
          onClick={() => void (L.recInfo ? L.stopRecording() : L.startRecording())}
          disabled={micStatus !== 'active'}
          title={L.recInfo ? 'Detener y guardar la grabación' : 'Grabar en vivo'}
        >
          <span className="rec-dot" />
          {L.recInfo ? `${fmtDuration((Date.now() - L.recInfo.t0) / 1000)} · Detener` : 'REC'}
        </button>

        <div className="meter" title="Nivel de entrada">
          {Array.from({ length: LEDS }, (_, i) => (
            <span key={i} className={`led ${i < litLeds ? 'lit' : ''} ${i >= LEDS - 2 ? 'red' : i >= LEDS - 5 ? 'amber' : ''}`} />
          ))}
        </div>

        <div className="controls" data-tour="controls">
          <MicSelect />
          <NotationToggle />
          <button className="ctl icon" onClick={L.resetSession} title="Reiniciar tonalidad" aria-label="Reiniciar tonalidad">
            ↺
          </button>
          <button className="ctl icon" onClick={toggleFullscreen} title="Pantalla completa" aria-label="Pantalla completa">
            ⛶
          </button>
          <HelpButton
            section="escenario"
            extra={(close) => (
              <button
                className="cta guide-tour"
                onClick={() => {
                  close();
                  setStageTour(true);
                }}
              >
                Ver el recorrido de esta pantalla →
              </button>
            )}
          />
        </div>
      </header>

      <div className="bars" data-tour="song">
        <SongBar f={follower} settings={{ ...L.songCfg, onChange: L.updateSongCfg }} hasSheet={!!L.sheetStored} onEditSheet={() => L.setEditingSheet(true)} />
        {L.jamMode === 'host' ? (
          <section className="jambar">
            <span className={`onair ${jam.connected ? 'on' : ''}`}>JAM</span>
            <PeerChips peers={jam.peers} />
            {jamEvent ? (
              <span className="jb-set">
                <button className="ctl small" disabled={setIndex <= 0} onClick={() => L.pickSetlistSong(setIndex - 1)} title="Canción anterior del servicio">
                  ⏮
                </button>
                <select value={setIndex} onChange={(e) => L.pickSetlistSong(Number(e.target.value))}>
                  {jamEvent.items.map((it, i) => (
                    <option key={i} value={i}>
                      {i + 1}. {L.vaultSongs.find((v) => v.id === it.songId)?.title ?? '—'}
                    </option>
                  ))}
                </select>
                <button
                  className="ctl small"
                  disabled={setIndex >= jamEvent.items.length - 1}
                  onClick={() => L.pickSetlistSong(setIndex + 1)}
                  title="Siguiente canción del servicio"
                >
                  ⏭
                </button>
              </span>
            ) : null}
            <span className="cues">
              {['Coro', 'Repetir', 'Puente', 'Final', 'Subir 🔥', 'Bajar 🙏'].map((c) => (
                <button key={c} className="ctl small" onClick={() => jam.sendCue(c)}>
                  {c}
                </button>
              ))}
            </span>
            <button className="ctl small danger" onClick={L.endJam}>
              Terminar JAM
            </button>
          </section>
        ) : null}
      </div>
      {L.jamMode === 'host' ? <CueBanner cue={jam.cue} /> : null}
      {L.editingSheet && song ? (
        <SheetEditor
          title={song.title}
          artist={song.artist}
          notation={notation}
          onClose={() => L.setEditingSheet(false)}
          onSaved={(s) => {
            L.setSheetStored(s);
            L.setEditingSheet(false);
          }}
        />
      ) : null}

      {/* ── Escenario principal ────────────────────── */}
      <main className="main">
        <section className="hero" data-tour="hero">
          <div className="eyebrow">Nota en vivo</div>
          <div className={`note ${live ? 'live' : 'idle'} ${!inScale ? 'outside' : ''}`}>
            {note ? (
              <>
                <span className="note-name">{note.name}</span>
                <span className="note-oct">{note.octave}</span>
              </>
            ) : (
              <span className="note-wait">Canta…</span>
            )}
          </div>

          <div className={`tuner ${live ? '' : 'dim'} ${tuneClass}`}>
            <div className="tuner-scale">
              {[-50, -25, 0, 25, 50].map((t) => (
                <span key={t} style={{ left: `${50 + t}%` }} className={t === 0 ? 'zero' : ''} />
              ))}
              <div className="tuner-zone" />
              <div className="needle" style={{ left: `${50 + (live ? cents : 0)}%` }} />
            </div>
            <div className="tuner-read">
              <span>♭</span>
              <span className="cents">
                {live ? `${cents > 0 ? '+' : ''}${cents} cents` : '— cents'}
                {L.freq && live ? <em> · {L.freq.toFixed(1)} Hz</em> : null}
              </span>
              <span>♯</span>
            </div>
          </div>

          <LyricsStrip f={follower} sheetFor={sheetFor} t={sheetFor ? tp : undefined} />
        </section>

        <aside className="side">
          <div className={`card key-card ${L.keyLocked ? 'locked' : ''}`} data-tour="key">
            <div className="card-head">
              <span className="eyebrow">Tonalidad</span>
              <button className={`lock ${L.keyLocked ? 'on' : ''}`} onClick={() => L.setKeyLocked((v) => !v)} disabled={!key} title="Fijar tonalidad">
                {L.keyLocked ? '🔒 Fija' : '🔓 Auto'}
              </button>
            </div>
            <div className="key-name">{key ? keyLabel(key, notation) : <span className="muted">Escuchando…</span>}</div>
            <div className="confidence">
              <div className="confidence-bar" style={{ width: `${Math.round((key?.confidence ?? 0) * 100)}%` }} />
            </div>
            <div className="scale-notes">
              {scalePcs.length
                ? scalePcs.map((p, i) => (
                    <span key={p} className={`sn ${p === notePc && live ? 'hit' : ''} ${i === 0 ? 'tonic' : ''}`}>
                      {pcName(p, notation, flats)}
                    </span>
                  ))
                : Array.from({ length: 7 }, (_, i) => <span key={i} className="sn ghost" />)}
            </div>
          </div>

          {sheetLines && origKey ? (
            <div className="card chord-card sheet" data-tour="chord">
              <span className="eyebrow">Acordes · transportados</span>
              <div className={`chord-big ${lineSheet?.chords.length ? 'on' : ''} ${(lineSheet?.chords.length ?? 0) > 2 ? 'many' : ''}`}>
                {lineSheet?.chords.length
                  ? lineSheet.chords.map((c, i) => <span key={i}>{chordToString(c.chord, shift, notation, tp.flats)}</span>)
                  : suggested
                    ? chordName(suggested, notation, flats)
                    : '—'}
              </div>
              <div className="transpose">
                <span className="tr-keys">
                  <span className="tr-orig">{keyName(origKey, notation)}</span>
                  <span className="tr-arrow">→</span>
                  <b>{keyName(targetKey, notation)}</b>
                </span>
                <span className="tr-shift">{key || manualShift !== null ? shiftLabel : 'esperando el tono…'}</span>
                <span className="tr-btns">
                  <button onClick={() => setManualShift(((shift - 1 + 18) % 12) - 6)} title="Bajar un semitono">
                    −
                  </button>
                  <button className={manualShift === null ? 'on' : ''} onClick={() => setManualShift(null)} title="Seguir el tono detectado">
                    auto
                  </button>
                  <button onClick={() => setManualShift(((shift + 1 + 18) % 12) - 6)} title="Subir un semitono">
                    +
                  </button>
                </span>
              </div>
            </div>
          ) : (
            <div className="card chord-card" data-tour="chord">
              <span className="eyebrow">Acorde sugerido</span>
              <div className={`chord-big ${suggested ? 'on' : ''}`}>{suggested ? chordName(suggested, notation, flats) : '—'}</div>
              <div className="chord-roman">{suggested ? suggested.roman : ' '}</div>
            </div>
          )}
        </aside>
      </main>

      {/* ── Campo armónico ─────────────────────────── */}
      <section className="field" data-tour="harmony">
        <div className="field-head">
          <span className="eyebrow">Campo armónico</span>
          <div className="histo" title="Notas cantadas (memoria de tonalidad)">
            {histogram.map((v, i) => (
              <div key={i} className={`hb ${scalePcs.includes(i) ? 'in' : ''}`}>
                <div className="hb-fill" style={{ height: `${(v / histMax) * 100}%` }} />
                <span>{pcName(i, notation, flats).replace(/[#b]$/, (s) => (s === '#' ? '♯' : '♭'))}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="chords">
          {chords.length
            ? chords.map((c) => (
                <div
                  key={c.degree}
                  className={`chord ${c.primary ? 'primary' : ''} ${suggested?.degree === c.degree ? 'active' : ''} ${
                    notePc !== null && live && c.tones.includes(notePc) ? 'fits' : ''
                  }`}
                >
                  <span className="roman">{c.roman}</span>
                  <span className="cname">{chordName(c, notation, flats)}</span>
                </div>
              ))
            : Array.from({ length: 7 }, (_, i) => (
                <div key={i} className="chord ghost">
                  <span className="roman">·</span>
                  <span className="cname">&nbsp;</span>
                </div>
              ))}
        </div>
        <div className="trail">
          {L.trail.map((t) => (
            <span key={t.id} className={`tn ${scalePcs.length && !scalePcs.includes(t.pc) ? 'out' : ''}`}>
              {pcName(t.pc, notation, flats)}
            </span>
          ))}
        </div>
      </section>

      {stageTour ? <Tour steps={STAGE_STEPS} onClose={() => setStageTour(false)} /> : null}

      {/* ── Estados del micrófono (solo tapan el escenario, no el menú) ── */}
      {micStatus !== 'active' && micStatus !== 'idle' && !stageTour ? (
        <div className="overlay local">
          <div className="overlay-box">
            {micStatus === 'starting' ? (
              <>
                <div className="pulse" />
                <p>Conectando micrófono…</p>
              </>
            ) : micStatus === 'suspended' ? (
              <>
                <p>El navegador pausó el audio.</p>
                <button className="cta" onClick={L.resumeAudio}>
                  ▶ Activar audio
                </button>
              </>
            ) : (
              <>
                <p className="err-title">⚠ Sin micrófono</p>
                <p className="err-msg">{L.errorMessage}</p>
                <button className="cta" onClick={L.retryMic}>
                  Reintentar
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
