import { useRef, useState } from 'react';
import { keyLabel, Notation } from '../../audio/music';
import { saveTrack, StoredTrack } from '../../stems/db';
import { guessStem, STEM_INFO, STEM_ORDER } from '../../stems/stems';

interface Row {
  file: File;
  /** vocals, drums… o «custom» (pista con nombre propio). */
  role: string;
  label: string;
}

const CUSTOM = 'custom';

/** «02 - EG1 (Lead).wav» → «EG1 (Lead)» */
const cleanName = (n: string) =>
  n
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/^[\d\s._-]+/, '')
    .replace(/[_]+/g, ' ')
    .trim() || n;

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'pista';

function audioDuration(f: File): Promise<number> {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(f);
    const done = (d: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(d) ? d : 0);
    };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(0);
    a.src = url;
  });
}

/**
 * 📂 Multitrack propio: las pistas que ya tienes por separado (compradas o de
 * tu propia grabación) entran a 🎚 Pistas sin separar nada. Funciona sin el
 * motor: mezclador, letra y karaoke, proyección y paquete multitrack.
 */
export function ImportMultitrack({ notation, onReady }: { notation: Notation; onReady(id: string): void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [bpm, setBpm] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const pick = (list: FileList | null) => {
    if (!list?.length) return;
    setErr('');
    const files = [...list].filter((f) => f.type.startsWith('audio/') || /\.(wav|mp3|m4a|aac|flac|ogg|aif|aiff)$/i.test(f.name));
    if (!files.length) return setErr('No encontré archivos de audio (WAV, MP3, M4A, FLAC, OGG).');
    files.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
    setRows(
      files.map((file) => {
        const g = guessStem(file.name);
        return { file, role: g ?? CUSTOM, label: g ? STEM_INFO[g].label : cleanName(file.name) };
      }),
    );
    // Título: la carpeta (si se eligió una) o lo que tengan en común los nombres
    const folder = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath?.split('/')[0];
    if (!title) setTitle(folder || '');
  };

  const size = rows.reduce((n, r) => n + r.file.size, 0);

  const save = async () => {
    setErr('');
    if (!title.trim()) return setErr('Escribe el título de la canción.');
    if (!rows.length) return setErr('Elige los archivos de las pistas.');
    setBusy('Leyendo los archivos…');
    try {
      const used = new Set<string>();
      const labels: Record<string, string> = {};
      const audio: Record<string, Blob> = {};
      let duration = 0;
      for (const [i, r] of rows.entries()) {
        setBusy(`Leyendo ${r.file.name} (${i + 1}/${rows.length})…`);
        let k = r.role === CUSTOM ? `x-${slug(r.label)}` : r.role;
        for (let n = 2; used.has(k); n++) k = `${r.role === CUSTOM ? `x-${slug(r.label)}` : r.role}-${n}`;
        used.add(k);
        if (r.role === CUSTOM || k !== r.role) labels[k] = r.label.trim() || cleanName(r.file.name);
        audio[k] = r.file;
        duration = Math.max(duration, await audioDuration(r.file));
      }
      const tempo = Number(bpm) > 0 ? Number(bpm) : 0;
      const [root, scale] = key ? key.split(':') : ['0', 'major'];
      const t: StoredTrack = {
        id: `m${Date.now().toString(36)}`,
        title: title.trim(),
        artist: artist.trim(),
        url: null,
        thumbnail: null,
        model: '4',
        stems: Object.keys(audio),
        created: Date.now(),
        analysis: {
          duration,
          bpm: tempo,
          key: { root: Number(root), scale: scale as 'major' | 'minor' },
          beats: tempo ? Array.from({ length: Math.floor((duration * tempo) / 60) }, (_, i) => (i * 60) / tempo) : [],
          phase: 0,
          chords: [],
          bass: [],
          melody: [],
        },
        edit: { semitones: 0, speed: 1 },
        volumes: {},
        sheet: '',
        lrc: null,
        size: 0,
        labels,
        imported: { keyKnown: !!key },
      };
      setBusy('Guardando en este dispositivo…');
      await saveTrack(t, audio);
      navigator.storage?.persist?.().catch(() => undefined);
      setRows([]);
      setTitle('');
      setArtist('');
      onReady(t.id);
    } catch (e) {
      setErr(`No se pudo guardar: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="acard">
      <h3>📂 Importar un multitrack propio</h3>
      <p className="muted-text">
        ¿Ya tienes las pistas por separado (compradas en MultiTracks.com, Loop Community o de tu propia grabación)? Súbelas aquí: quedan en este dispositivo y se usan
        igual que las separadas —mezclador, letra y karaoke, proyección y paquete multitrack— sin necesitar el motor.
      </p>
      <div className="row-btns">
        <button className="ctl" onClick={() => input.current?.click()} disabled={!!busy}>
          Elegir archivos de audio…
        </button>
        <input ref={input} type="file" accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg,.aif,.aiff" multiple hidden onChange={(e) => (pick(e.target.files), (e.target.value = ''))} />
        {rows.length ? <span className="muted-text">{rows.length} pistas · {(size / 1048576).toFixed(0)} MB</span> : null}
      </div>
      {rows.length ? (
        <>
          <div className="form-grid">
            <label className="field">
              Título
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nombre de la canción" />
            </label>
            <label className="field">
              Artista
              <input value={artist} onChange={(e) => setArtist(e.target.value)} />
            </label>
            <label className="field">
              Tempo (BPM, para el click)
              <input inputMode="decimal" value={bpm} onChange={(e) => setBpm(e.target.value.replace(/[^\d.]/g, ''))} placeholder="Ej. 72" />
            </label>
            <label className="field">
              Tono
              <select value={key} onChange={(e) => setKey(e.target.value)}>
                <option value="">No sé</option>
                {(['major', 'minor'] as const).flatMap((sc) =>
                  Array.from({ length: 12 }, (_, r) => (
                    <option key={`${r}:${sc}`} value={`${r}:${sc}`}>
                      {keyLabel({ root: r, scale: sc, confidence: 1 }, notation)}
                    </option>
                  )),
                )}
              </select>
            </label>
          </div>
          <table className="mt-files">
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.file.name + i}>
                  <td className="mt-name" title={r.file.name}>
                    {r.file.name}
                  </td>
                  <td>
                    <select value={r.role} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, role: e.target.value, label: e.target.value === CUSTOM ? cleanName(x.file.name) : STEM_INFO[e.target.value].label } : x)))}>
                      {STEM_ORDER.map((s) => (
                        <option key={s} value={s}>
                          {STEM_INFO[s].emoji} {STEM_INFO[s].label}
                        </option>
                      ))}
                      <option value={CUSTOM}>🎵 Otra (con su nombre)</option>
                    </select>
                  </td>
                  <td>
                    <input value={r.label} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} aria-label="Nombre de la pista" />
                  </td>
                  <td>
                    <button className="ctl small" onClick={() => setRows(rows.filter((_, k) => k !== i))} aria-label="Quitar">
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {size > 400 * 1048576 ? <p className="muted-text">⚠ Ocupan bastante espacio. Si el dispositivo se llena, el navegador podría no guardarlas.</p> : null}
          {err ? <p className="err-text">{err}</p> : null}
          <div className="row-btns">
            <button className="cta" onClick={() => void save()} disabled={!!busy}>
              {busy ?? 'Guardar multitrack'}
            </button>
            <button className="ctl" onClick={() => setRows([])} disabled={!!busy}>
              Cancelar
            </button>
          </div>
        </>
      ) : err ? (
        <p className="err-text">{err}</p>
      ) : null}
    </div>
  );
}
