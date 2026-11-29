import { useEffect, useMemo, useRef, useState } from 'react';
import { keyLabel, Notation } from '../audio/music';
import { inferSheetKey, parseSheet } from '../song/chords';
import { sheetKeyFor } from '../song/ChordSheet';
import { cleanPastedSheet, importFile } from '../song/importSheet';
import { KeyRef, store } from '../lib/store';

/**
 * Crear una canción propia desde texto: se pega (o se sube un .txt / ChordPro)
 * la letra, con o sin acordes, y queda en la biblioteca como cualquier otra.
 */
export function NewSongEditor({
  notation,
  onClose,
  onCreated,
}: {
  notation: Notation;
  onClose(): void;
  onCreated(key: string): void;
}) {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [text, setText] = useState('');
  const [fileKey, setFileKey] = useState<KeyRef | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => parseSheet(text), [text]);
  const chordCount = parsed.reduce((n, l) => n + l.chords.length, 0);
  const guessed = useMemo(() => inferSheetKey(parsed), [parsed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const apply = (r: { title: string; artist: string; key: KeyRef | null; sheet: string }) => {
    setText(r.sheet);
    if (r.title && !title.trim()) setTitle(r.title);
    if (r.artist && !artist.trim()) setArtist(r.artist);
    if (r.key) setFileKey(r.key);
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    apply(importFile(f.name, await f.text()));
  };

  const exists = title.trim() ? !!store.song(sheetKeyFor(title.trim())) : false;
  const canSave = !!title.trim() && !!text.trim();

  const save = () => {
    if (!canSave) return;
    const t = title.trim();
    const key = sheetKeyFor(t);
    if (exists && !confirm(`Ya tienes «${t}» en tu biblioteca. ¿Reemplazar su letra?`)) return;
    store.upsertSong(key, t, artist.trim() || 'Mi canción', {
      title: t,
      artist: artist.trim() || 'Mi canción',
      sheet: text.replace(/\s+$/, ''),
      origKey: fileKey,
    });
    onCreated(key);
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet-editor" onClick={(e) => e.stopPropagation()}>
        <div className="se-head">
          <div>
            <div className="eyebrow">Biblioteca</div>
            <div className="se-title">Crear mi canción</div>
          </div>
          <button className="ctl icon" onClick={onClose} title="Cerrar">
            ✕
          </button>
        </div>
        <p className="se-help">
          Escribe o pega la letra (con acordes encima o <code>[Sol]letra</code>, o solo la letra). También puedes
          subir un archivo <b>.txt</b> o ChordPro. Usa <code>[Coro]</code>, <code>[Estrofa 1]</code> para marcar partes.
        </p>
        <div className="new-song-fields">
          <input className="title-input" placeholder="Título *" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
          <input className="title-input" placeholder="Autor (opcional)" value={artist} onChange={(e) => setArtist(e.target.value)} />
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            // Si pega en el cuadro vacío, limpiar basura de sitios de cifras y sacar título/autor
            if (text.trim()) return;
            const raw = e.clipboardData.getData('text');
            if (!raw) return;
            e.preventDefault();
            apply(cleanPastedSheet(raw));
          }}
          spellCheck={false}
          placeholder={'[Estrofa 1]\nSol              Re\nTu amor me alcanzó\n      Mim        Do\nY mi vida cambió\n\n[Coro]\n...'}
        />
        <div className="se-foot">
          <span className="muted-text">
            {text.trim()
              ? `${parsed.length} líneas · ${chordCount ? `${chordCount} acordes` : 'solo letra'}${
                  chordCount && (fileKey ?? guessed) ? ` · tono ${keyLabel({ ...(fileKey ?? guessed)!, confidence: 1 }, notation)}` : ''
                }`
              : 'Aún sin letra'}
            {exists ? ' · ya existe (se reemplazará)' : ''}
          </span>
          <input
            ref={fileRef}
            type="file"
            accept=".txt,.text,.cho,.chopro,.chordpro,.crd,.pro,text/plain"
            hidden
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button className="ctl" onClick={() => fileRef.current?.click()}>
            📄 Subir archivo de texto
          </button>
          <button className="cta" onClick={save} disabled={!canSave} title={canSave ? '' : 'Pon título y letra'}>
            Guardar en mi biblioteca
          </button>
        </div>
      </div>
    </div>
  );
}
