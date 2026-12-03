import { fetchLyrics, searchSongs } from '../song/api';
import type { Song } from '../song/lyrics';
import { normalize } from '../song/text';
import { alignLyrics, engineHealth } from '../stems/api';
import { getStems, getTrack, updateTrack } from '../stems/db';
import { initialSync, NO_SECTION, slidesWithTimes, SyncLine } from '../stems/lyricSync';
import { ProjItem } from './model';
import { proj } from './store';

/**
 * ✨ Letra automática para una canción de la Proyección:
 *  1. la letra de su pista (🎚 Pistas) o, si no tiene, la de LRCLIB (por título y artista);
 *  2. con el motor de pistas abierto, la alinea con la voz de la pista para que
 *     las diapositivas avancen solas;
 *  3. arma las diapositivas (con Estrofas y Coro cuando se pueden reconocer).
 * Lo que encuentra también se guarda en la pista, para el karaoke de 🎚 Pistas.
 * Si la pista no trae letra pero la canción ya tiene diapositivas, se usa ese texto.
 */

/** Título limpio para buscar: «"OVEJA DE TU PRADO" Con Notas Para Guitarra» → «OVEJA DE TU PRADO». */
export function searchTitle(raw: string): string {
  const quoted = /["“«]([^"”»]{3,})["”»]/.exec(raw);
  let t = quoted ? quoted[1] : raw;
  t = t
    .replace(/\s*[([].*?[)\]]\s*/g, ' ')
    .replace(/\s+[-|–—｜]\s+.*$/, '')
    .replace(/\b(con\s+)?(notas|acordes|letra|lyrics?|karaoke|pista|cover|video\s+oficial|official\s+(music\s+)?video|en\s+vivo|live|instrumental|audio\s+oficial)\b.*$/i, '')
    .replace(/["“”«»]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t || raw.trim();
}

/**
 * Estrofas separadas por renglones en blanco, con nombre:
 *  - Coro: la estrofa que se repite (si varias se repiten, la que trae el título
 *    de la canción; si ninguna, la que más se repite);
 *  - Final: la última, si no se repite y es un renglón que se repite al cerrar;
 *  - Estrofa 1, 2…: las demás (la misma letra conserva su número).
 */
export function sectionsFromPlain(plain: string, title = ''): { text: string; section: string; stanza: number }[] {
  const stanzas = plain
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((s) => s.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((s) => s.length);
  if (stanzas.length < 2) return stanzas.flat().map((text) => ({ text, section: NO_SECTION, stanza: 0 }));
  const key = (s: string[]) => normalize(s.join(' '));
  const count = new Map<string, number>();
  const first = new Map<string, number>();
  stanzas.forEach((s, i) => {
    const k = key(s);
    count.set(k, (count.get(k) ?? 0) + 1);
    if (!first.has(k)) first.set(k, i);
  });
  const repeated = [...count.keys()].filter((k) => count.get(k)! > 1);
  const t = normalize(searchTitle(title));
  const chorus =
    repeated.find((k) => t.length > 3 && k.includes(t)) ??
    [...repeated].sort((a, b) => count.get(b)! - count.get(a)! || first.get(b)! - first.get(a)!)[0];

  let verse = 0;
  const names = new Map<string, string>();
  return stanzas.flatMap((s, i) => {
    const k = key(s);
    let section = names.get(k);
    if (!section) {
      const last = i === stanzas.length - 1 && i > 0;
      const oneLine = new Set(s.map(normalize)).size === 1;
      section = k === chorus ? 'Coro' : last && oneLine && count.get(k) === 1 ? 'Final' : `Estrofa ${++verse}`;
      names.set(k, section);
    }
    return s.map((text) => ({ text, section: section!, stanza: i }));
  });
}

/** Renglones de una letra de LRCLIB, con tiempos (si los trae) y secciones (si se pueden reconocer). */
export function linesFromSong(song: Song, withTimes: boolean, title = song.title): SyncLine[] {
  const timed = song.lines.filter((l) => l.text.trim());
  const plain = song.raw.plain ? sectionsFromPlain(song.raw.plain, title) : [];
  if (!plain.length) return timed.map((l) => ({ t: withTimes ? l.t : null, text: l.text.trim(), section: NO_SECTION }));
  // Si la letra con tiempos y la letra simple coinciden renglón por renglón, se juntan
  const same =
    song.synced &&
    timed.length === plain.length &&
    timed.every((l, i) => normalize(l.text) === normalize(plain[i].text));
  if (same) return timed.map((l, i) => ({ t: withTimes ? l.t : null, text: l.text.trim(), section: plain[i].section, stanza: plain[i].stanza }));
  if (song.synced && withTimes) return timed.map((l) => ({ t: l.t, text: l.text.trim(), section: NO_SECTION }));
  return plain.map((p) => ({ t: null, text: p.text, section: p.section, stanza: p.stanza }));
}

async function findOnline(title: string, artist: string): Promise<Song | null> {
  const t = searchTitle(title);
  const byBoth = await fetchLyrics({ title: t, artist }, 'manual').catch(() => null);
  if (byBoth) return byBoth;
  const hits = await searchSongs(artist ? `${t} ${artist}` : t).catch(() => [] as Song[]);
  const want = normalize(t);
  return hits.find((s) => normalize(s.title).includes(want) || want.includes(normalize(s.title))) ?? null;
}

export async function generateLyrics(item: ProjItem, onStep: (msg: string) => void): Promise<string> {
  const track = item.trackId ? await getTrack(item.trackId) : undefined;
  let lines: SyncLine[] = track ? initialSync(track) : [];
  let found = '';

  // Si la pista no trae letra pero la canción ya tiene diapositivas, se usa ese texto
  if (!lines.length && item.slides.length) {
    lines = item.slides.flatMap((sl) =>
      sl.text
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean)
        .map((text) => ({ t: null, text, section: sl.section || NO_SECTION })),
    );
  }

  if (!lines.length) {
    onStep('Buscando la letra en internet…');
    const song = await findOnline(item.title, item.subtitle || track?.artist || '');
    if (!song) {
      throw new Error('No encontré la letra de esta canción. Pégala con «✎ Editar texto» (o en 🎚 Pistas → Letra y karaoke).');
    }
    // Los tiempos de LRCLIB son de una grabación: solo sirven si la pista dura lo mismo
    const sameRecording = !!track && !!song.duration && Math.abs(song.duration - (track.analysis?.duration ?? 0)) < 4;
    lines = linesFromSong(song, sameRecording);
    found = `${song.title} — ${song.artist}`;
  }

  // Con pista: alinear la letra con la voz usando el motor (si no tiene tiempos, o si la
  // letra vino de internet: sus tiempos pueden ser de otra grabación)
  let aligned = false;
  if (track && (found || !lines.some((l) => l.t !== null))) {
    const health = await engineHealth();
    if (health?.features?.includes('align')) {
      onStep('Sincronizando la letra con la voz de la pista… La primera vez el motor descarga el modelo de voz (~1.2 GB) y puede tardar varios minutos.');
      try {
        let src: { track: string } | { audio: Blob };
        if (track.imported) {
          const voice = (await getStems(track)).vocals;
          if (!voice) throw new Error('sin voz');
          src = { audio: voice };
        } else src = { track: track.id };
        const r = await alignLyrics(
          lines.map((l) => l.text),
          src,
        );
        if (r.lines.some((a) => a.t !== null)) {
          lines = lines.map((l, i) => {
            const a = r.lines[i];
            return a && a.t !== null ? { text: l.text, section: l.section, stanza: l.stanza, t: a.t, ...(a.w.length ? { w: a.w } : {}) } : { text: l.text, section: l.section, stanza: l.stanza, t: null };
          });
          aligned = true;
        }
      } catch {
        /* sin alinear: las diapositivas se pasan a mano */
      }
    }
  }

  if (!lines.length) throw new Error('No encontré la letra de esta canción.');
  if (track && (aligned || found || !track.sync?.lines.length)) await updateTrack(track.id, { sync: { lines, updated: Date.now() } });

  const { slides, times } = slidesWithTimes(lines, proj.get().linesPerSlide);
  const timed = times.some((t) => t !== null);
  proj.updateItem(item.id, { slides, timing: track && timed ? times : undefined });

  const what = found ? `Letra encontrada (${found}): ${slides.length} diapositivas.` : `${slides.length} diapositivas armadas con la letra de la pista.`;
  if (!track) return `${what} Revísala con «✎ Editar texto».`;
  if (timed) return `${what} ${aligned ? 'Sincronizadas con la voz: ' : ''}avanzan solas con la pista. Revisa que vayan a tiempo.`;
  return `${what} Para que avancen solas, abre el Motor de pistas y vuelve a pulsar «✨ Generar letra» (o márcala en 🎚 Pistas → Letra y karaoke).`;
}
