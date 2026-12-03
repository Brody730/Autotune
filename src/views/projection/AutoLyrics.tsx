import { useEffect, useReducer } from 'react';
import { generateLyrics } from '../../projection/autoLyrics';
import { ProjItem } from '../../projection/model';
import { proj } from '../../projection/store';

/** ✨ Generar la letra de una canción (buscarla y sincronizarla con su pista). */

interface Status {
  busy: boolean;
  msg: string;
  err?: boolean;
}
const status = new Map<string, Status>();
const subs = new Set<() => void>();
const set = (id: string, s: Status) => {
  status.set(id, s);
  subs.forEach((f) => f());
};
/** Canciones a las que ya se les intentó sacar la letra sola en esta sesión. */
const tried = new Set<string>();

export function runAutoLyrics(item: ProjItem) {
  if (status.get(item.id)?.busy) return;
  tried.add(item.id);
  set(item.id, { busy: true, msg: 'Buscando la letra…' });
  generateLyrics(item, (msg) => set(item.id, { busy: true, msg }))
    .then((msg) => set(item.id, { busy: false, msg }))
    .catch((e: Error) => set(item.id, { busy: false, msg: `⚠ ${e.message}`, err: true }));
}

function useStatus(id: string): Status | undefined {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    subs.add(tick);
    return () => void subs.delete(tick);
  }, []);
  return status.get(id);
}

const isSong = (item: ProjItem) => item.type === 'song' || item.type === 'hymn';
const needsTiming = (item: ProjItem) => !!item.trackId && !item.timing?.some((t) => t !== null);

/** Botón en la cabecera: sin letra, o con pista pero sin avanzar sola. */
export function AutoLyricsButton({ item }: { item: ProjItem }) {
  const st = useStatus(item.id);
  if (!isSong(item) || (item.slides.length && !needsTiming(item))) return null;
  return (
    <button
      className="ctl small"
      disabled={st?.busy}
      onClick={() => {
        if (item.slides.length && !confirm('Se van a rearmar las diapositivas con la letra encontrada (se pierden los cambios a mano). ¿Seguir?')) return;
        runAutoLyrics(proj.get().items.find((i) => i.id === item.id) ?? item);
      }}
      title={item.trackId ? 'Busca la letra y la sincroniza con la pista para que las diapositivas avancen solas' : 'Busca la letra en internet y arma las diapositivas'}
    >
      {st?.busy ? '⏳ Generando…' : '✨ Generar letra'}
    </button>
  );
}

/** Aviso debajo de la cabecera (avance o resultado). */
export function AutoLyricsStatus({ item }: { item: ProjItem }) {
  const st = useStatus(item.id);
  if (!st || !item.slides.length) return null;
  return <p className={`proj-auto-msg ${st.err ? 'err-text' : 'muted-text'}`}>{st.msg}</p>;
}

/** Canción sin diapositivas: la letra se busca sola (una vez) y aquí se ve el avance. */
export function AutoLyricsEmpty({ item }: { item: ProjItem }) {
  const st = useStatus(item.id);
  const song = isSong(item);
  useEffect(() => {
    if (song && !item.slides.length && !tried.has(item.id)) runAutoLyrics(item);
  }, [item, song]);

  if (item.type === 'moment')
    return (
      <p className="muted-text">
        Momento del culto: no proyecta nada y al pasar con → se salta. Si quieres que se vea algo (un versículo para la ofrenda, el nombre de quien predica), agrégalo con «✎ Editar texto».
      </p>
    );
  if (!song) return <p className="muted-text">Este elemento no tiene diapositivas. Agrégalas con «✎ Editar texto».</p>;
  return (
    <div className="proj-auto">
      {st?.busy ? (
        <p>
          <span className="spin" aria-hidden>
            ⏳
          </span>{' '}
          {st.msg}
        </p>
      ) : (
        <>
          <p className={st?.err ? 'err-text' : 'muted-text'}>{st?.msg ?? 'Esta canción todavía no tiene letra.'}</p>
          <button className="cta" onClick={() => runAutoLyrics(item)}>
            ✨ {st?.err ? 'Intentar de nuevo' : 'Generar la letra'}
          </button>
        </>
      )}
    </div>
  );
}
