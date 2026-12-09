import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { go } from '../../app/sections';
import { useBand } from '../../band/bandStore';
import { BOOKS } from '../../bible/books';
import { formatRef, parseReference } from '../../bible/reference';
import { getChapter, useBibles } from '../../bible/store';
import { useHymns } from '../../hymnal/hymnStore';
import { useStore } from '../../lib/store';
import { download, exportPptx, fileSlug, openLyrics } from '../../projection/export';
import {
  BACKGROUNDS,
  bibleSlides,
  BiblePassage,
  BgPreset,
  charsPerLine,
  editorToSlides,
  FONTS,
  FontChoice,
  ProjItem,
  Slide,
  slidesToEditor,
  songSlides,
  STYLES,
  textSlides,
  Theme,
  uid,
} from '../../projection/model';
import { Dir, neighbor, useNeighbor, withVerse } from '../../projection/bibleMore';
import { openOutput } from '../../projection/output';
import { importPptx, pptxTexts, pptxVideos, slidesFromImages } from '../../projection/pptxImport';
import { footerFor, proj, useOutputConnected, useProj } from '../../projection/store';
import { SlideView } from '../../projection/SlideView';
import { playOrLoad } from '../../projection/trackPlayer';
import { nextPart } from '../../projection/service';
import { IS_DESKTOP, pptxToImages } from '../../platform/desktop';
import { AutoLyricsButton, AutoLyricsEmpty, AutoLyricsStatus } from './AutoLyrics';
import { BibleRefInput } from '../bible/BibleRefInput';
import { Dialog } from './Dialog';
import { TimelineBar, TimelineEditor } from './Timeline';
import { clockAt, layout, momentIcon } from '../../projection/timeline';
import { RemoteButton } from './RemoteHost';
import { RepeatControls } from './RepeatControls';
import { ItemTrackButtons, TrackBar } from './TrackControls';
import './projection.css';

/**
 * 📽 Proyección (tipo OpenLP): arma el orden del servicio (canciones,
 * himnos, pasajes, avisos), pon cada diapositiva en vivo y manda todo a la
 * pantalla del proyector. Exporta a PowerPoint, PDF y OpenLyrics.
 */

const TYPE_ICON: Record<ProjItem['type'], string> = { song: '🎵', hymn: '📖', bible: '📜', text: '📢', moment: '📌' };

export default function ProjectionPanel() {
  const items = useProj((s) => s.items);
  const selected = useProj((s) => s.selected);
  const live = useProj((s) => s.live);
  const mode = useProj((s) => s.mode);
  const theme = useProj((s) => s.theme);
  const bgImage = useProj((s) => s.bgImage);
  const logoText = useProj((s) => s.logoText);
  const logoImage = useProj((s) => s.logoImage);
  const connected = useOutputConnected();
  const [dialog, setDialog] = useState<null | 'song' | 'bible' | 'text' | 'service' | 'theme' | { edit: string }>(null);
  const [msg, setMsg] = useState('');
  const [printing, setPrinting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pptRef = useRef<HTMLInputElement>(null);
  const [dropping, setDropping] = useState(false);
  const [view, setView] = useState<'orden' | 'timeline'>('orden');
  const startTime = useProj((s) => s.startTime);
  const cursor = useProj((s) => s.cursor);
  const startOf = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of layout(items).rows) m.set(r.item.id, r.start);
    return m;
  }, [items]);

  const item = items.find((i) => i.id === selected) ?? items[0] ?? null;
  const liveItem = live ? items.find((i) => i.id === live.itemId) : undefined;
  const liveSlide = liveItem && live ? liveItem.slides[live.idx] ?? null : null;
  const nextSlide = useMemo(() => {
    if (!liveItem || !live) return null;
    if (live.idx < liveItem.slides.length - 1) return liveItem.slides[live.idx + 1];
    const i = items.indexOf(liveItem);
    return items.slice(i + 1).find((x) => x.slides.length)?.slides[0] ?? null;
  }, [items, liveItem, live]);

  // Esta pestaña es la que manda a la pantalla del proyector
  useEffect(() => proj.takeControl(), []);

  // Teclado: → / Espacio siguiente, ← anterior, B negro, T solo fondo, L logo, Esc volver
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (dialog || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key;
      if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === ' ') proj.next();
      else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') proj.prev();
      else if (k === 'b' || k === 'B') proj.toggleMode('black');
      else if (k === 't' || k === 'T') proj.toggleMode('clear');
      else if (k === 'l' || k === 'L') proj.toggleMode('logo');
      else if (k === 'Escape') proj.setMode('normal');
      else if (k === 'p' || k === 'P') void playOrLoad(proj.get().selected);
      else if (k === 'r' || k === 'R') proj.queueRepeat(null);
      else if ((k === 'n' || k === 'N') && proj.get().run) void nextPart();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [dialog]);

  const onOpenOrder = async (f: File | undefined) => {
    if (!f) return;
    try {
      proj.importOrder(await f.text(), items.length ? !confirm('¿Agregar al orden actual? (Cancelar = reemplazarlo)') : true);
      setMsg(`Abierto: ${f.name}`);
    } catch (e) {
      setMsg(`⚠ ${(e as Error).message}`);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // 📊 La prédica del pastor en PowerPoint: en la app de escritorio (Windows) la exporta
  // el propio PowerPoint, idéntica; si no, se sacan el texto y las imágenes de cada diapositiva.
  const onImportPpt = async (f: File | undefined) => {
    if (pptRef.current) pptRef.current.value = '';
    if (!f) return;
    if (!/\.pptx?$/i.test(f.name)) return setMsg('⚠ Elige un archivo de PowerPoint (.pptx).');
    try {
      let item: ProjItem | null = null;
      let why = '';
      let badVideos = 0;
      if (IS_DESKTOP && /Windows/i.test(navigator.userAgent)) {
        setMsg(`Abriendo «${f.name}» con PowerPoint para que se vea idéntica… (unos segundos)`);
        try {
          const [images, texts, vids] = await Promise.all([pptxToImages(f), pptxTexts(f), pptxVideos(f).catch(() => null)]);
          item = await slidesFromImages(f.name, images, texts, vids && vids.videos.length === images.length ? vids : null);
        } catch (e) {
          why = (e as Error).message || String(e);
        }
      }
      if (!item) ({ item, badVideos } = await importPptx(f, setMsg));
      proj.addItem(item);
      const n = `${item.slides.length} diapositiva${item.slides.length === 1 ? '' : 's'}`;
      const videos = new Set(item.slides.map((s) => s.video?.id).filter(Boolean)).size;
      const withVideo = videos ? ` ${videos} video${videos === 1 ? '' : 's'} se reproducen solos.` : '';
      const bad = badVideos ? ` ⚠ ${badVideos} video${badVideos === 1 ? '' : 's'} en un formato que el navegador no reproduce (wmv/avi): conviértelos a MP4.` : '';
      setMsg(
        item.slides[0]?.full
          ? `✓ «${item.title}»: ${n}, idénticas a PowerPoint.${withVideo} Ponlas en vivo como cualquier otra (→ / Espacio).`
          : `✓ «${item.title}»: ${n} con su texto e imágenes, con tu tema.${withVideo}${bad}${why ? ` (${why})` : ''} ${IS_DESKTOP || videos ? '' : 'Para que se vea idéntica a PowerPoint usa la app de escritorio en Windows.'}`,
      );
    } catch (e) {
      setMsg(`⚠ ${(e as Error).message}`);
    }
  };

  const exportPowerPoint = async () => {
    if (!items.some((i) => i.slides.length)) return setMsg('Agrega algo al orden para exportar.');
    setMsg('Armando el PowerPoint…');
    try {
      await exportPptx(items, theme, bgImage, `Proyección ${new Date().toLocaleDateString('es-MX')}`);
      setMsg('PowerPoint descargado.');
    } catch (e) {
      setMsg(`⚠ No se pudo armar el PowerPoint: ${(e as Error).message}`);
    }
  };

  return (
    <div className="proj">
      <div className="proj-top">
        <button className="cta" onClick={() => void openOutput().then((m) => m && setMsg(`⚠ ${m}`))}>
          🖥 Abrir pantalla del proyector
        </button>
        <span className={`proj-conn ${connected ? 'on' : ''}`}>{connected ? '● Pantalla conectada' : '○ Sin pantalla de salida'}</span>
        <RemoteButton />
        <button className={`ctl small ${view === 'timeline' ? 'active' : ''}`} onClick={() => setView(view === 'timeline' ? 'orden' : 'timeline')}>
          {view === 'timeline' ? '📽 Volver a las diapositivas' : '🕒 Línea del tiempo'}
        </button>
        <span className="proj-spacer" />
        <button className="ctl small" onClick={() => setDialog('theme')}>
          🎨 Tema
        </button>
        <button className="ctl small" onClick={() => void exportPowerPoint()}>
          ⤓ PowerPoint
        </button>
        <button className="ctl small" onClick={() => (items.length ? setPrinting(true) : setMsg('Agrega algo al orden para imprimir.'))}>
          🖨 PDF / Imprimir
        </button>
      </div>
      {msg ? (
        <p className="proj-msg" role="status">
          {msg}
        </p>
      ) : null}

      <input
        ref={pptRef}
        type="file"
        accept=".pptx,.ppt,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint"
        hidden
        onChange={(e) => void onImportPpt(e.target.files?.[0])}
      />
      {view === 'timeline' ? (
        <TimelineEditor
          onSlides={(id) => {
            proj.select(id);
            setView('orden');
          }}
          onAdd={(w) => (w === 'ppt' ? pptRef.current?.click() : setDialog(w))}
        />
      ) : (
        <TimelineBar onOpen={() => setView('timeline')} />
      )}

      <div className="proj-grid" style={view === 'timeline' ? { display: 'none' } : undefined}>
        {/* ── Orden del servicio ── */}
        <section
          className={`proj-col proj-order ${dropping ? 'dropping' : ''}`}
          onDragOver={(e) => {
            if ([...e.dataTransfer.items].some((x) => x.kind === 'file')) {
              e.preventDefault();
              setDropping(true);
            }
          }}
          onDragLeave={() => setDropping(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDropping(false);
            void onImportPpt(e.dataTransfer.files[0]);
          }}
        >
          <h3>Orden</h3>
          <div className="proj-add">
            <button className="ctl small" onClick={() => setDialog('song')}>
              ＋ Canción / himno
            </button>
            <button className="ctl small" onClick={() => setDialog('bible')}>
              ＋ Biblia
            </button>
            <button className="ctl small" onClick={() => setDialog('text')}>
              ＋ Aviso
            </button>
            <button className="ctl small" onClick={() => pptRef.current?.click()} title="La prédica del pastor u otra presentación (.pptx). También puedes arrastrar el archivo aquí.">
              📊 PowerPoint
            </button>
            <button className="ctl small" onClick={() => setDialog('service')}>
              ⛪ Desde un servicio
            </button>
          </div>
          {items.length ? (
            <ol className="proj-items">
              {items.map((it, i) => (
                <li key={it.id} className={`${item?.id === it.id ? 'on' : ''} ${(cursor ?? live?.itemId) === it.id ? 'live' : ''}`}>
                  <button className="proj-item-main" onClick={() => proj.select(it.id)}>
                    <span aria-hidden>{it.type === 'moment' ? momentIcon(it.title) : TYPE_ICON[it.type]}</span>
                    <span className="proj-item-title">
                      {it.title}
                      <small>
                        <span className="proj-item-time">{clockAt(startTime, startOf.get(it.id) ?? 0)}</span> ·{' '}
                        {it.type === 'moment' ? (it.block ? 'bloque' : 'momento') : `${it.slides.length} diapositiva${it.slides.length === 1 ? '' : 's'}`}
                        {it.subtitle ? ` · ${it.subtitle}` : ''}
                        {it.trackId ? ' · 🎚 con pista' : ''}
                        {it.timing ? ' · ⏱ avanza sola' : ''}
                      </small>
                    </span>
                  </button>
                  <span className="proj-item-btns">
                    <button onClick={() => proj.moveItem(it.id, -1)} disabled={i === 0} aria-label="Subir">
                      ↑
                    </button>
                    <button onClick={() => proj.moveItem(it.id, 1)} disabled={i === items.length - 1} aria-label="Bajar">
                      ↓
                    </button>
                    <button onClick={() => setDialog({ edit: it.id })} aria-label="Editar texto">
                      ✎
                    </button>
                    <button onClick={() => proj.removeItem(it.id)} aria-label="Quitar del orden">
                      ✕
                    </button>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="empty small">
              <p>El orden está vacío.</p>
              <p>Agrega canciones, himnos, pasajes de la Biblia o avisos; o trae la lista de un servicio de tu banda.</p>
              <p>¿La prédica viene en PowerPoint? Arrastra el archivo aquí o usa «📊 PowerPoint».</p>
            </div>
          )}
          <div className="proj-file">
            <button className="ctl small" onClick={() => download(proj.exportOrder(), `orden-${new Date().toISOString().slice(0, 10)}.json`)} disabled={!items.length}>
              💾 Guardar orden
            </button>
            <button className="ctl small" onClick={() => fileRef.current?.click()}>
              📂 Abrir orden
            </button>
            <button className="ctl small danger" onClick={() => items.length && confirm('¿Vaciar el orden?') && proj.clearAll()} disabled={!items.length}>
              Vaciar
            </button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => void onOpenOrder(e.target.files?.[0])} />
          </div>
        </section>

        {/* ── Diapositivas del elemento elegido ── */}
        <section className="proj-col proj-slides">
          <div className="proj-slides-head">
            <h3>{item ? item.title : 'Diapositivas'}</h3>
            {item ? (
              <span className="proj-slides-btns">
                <ItemTrackButtons item={item} />
                <AutoLyricsButton item={item} />
                <button className="ctl small" onClick={() => setDialog({ edit: item.id })}>
                  ✎ Editar texto
                </button>
                {item.type === 'song' || item.type === 'hymn' ? (
                  <button
                    className="ctl small"
                    onClick={() => download(new Blob([openLyrics(item)], { type: 'application/xml' }), `${fileSlug(item.title)}.xml`)}
                    title="Para importarla en OpenLP u otro programa de proyección"
                  >
                    ⤓ OpenLyrics
                  </button>
                ) : null}
              </span>
            ) : null}
          </div>
          {item ? <AutoLyricsStatus item={item} /> : null}
          {item && !item.slides.length ? (
            <AutoLyricsEmpty item={item} />
          ) : item ? (
            <div className="proj-thumbs">
              {item.slides.map((s, i) => {
                const isLive = live?.itemId === item.id && live.idx === i;
                const newSection = i === 0 || item.slides[i - 1].section !== s.section;
                return (
                  <button key={i} className={`proj-thumb ${isLive ? 'live' : ''}`} onClick={() => proj.goLive(item.id, i)} title="Poner en vivo">
                    <span className="proj-thumb-label">{newSection ? s.section : ' '}</span>
                    <SlideView text={s.text} footer={footerFor(item, s)} theme={theme} bgImage={bgImage} image={s.image} full={s.full} rows={s.rows} logoImage={logoImage} />
                    <span className="proj-thumb-text">{s.text}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="muted-text">Elige un elemento del orden para ver sus diapositivas. Un clic en una diapositiva la pone en vivo.</p>
          )}
          {item?.type === 'bible' && item.bible && item.slides.length ? <KeepReading item={item} /> : null}
        </section>

        {/* ── En vivo ── */}
        <section className="proj-col proj-live">
          <h3>
            En vivo <span className={`onair ${liveSlide && mode === 'normal' ? 'on' : ''}`}>{mode === 'black' ? 'NEGRO' : mode === 'clear' ? 'FONDO' : mode === 'logo' ? 'LOGO' : 'LIVE'}</span>
          </h3>
          <SlideView
            text={liveSlide?.text ?? null}
            footer={footerFor(liveItem, liveSlide)}
            theme={theme}
            bgImage={bgImage}
            mode={mode}
            logoText={logoText}
            logoImage={logoImage}
            image={liveSlide?.image}
            full={liveSlide?.full}
            rows={liveSlide?.rows}
            video={liveSlide?.video}
            playVideo
            className="proj-live-view"
          />
          <div className="proj-live-btns">
            <button className="ctl" onClick={proj.prev} title="Anterior (←)">
              ◀ Anterior
            </button>
            <button className="cta" onClick={proj.next} title="Siguiente (→ o Espacio)">
              Siguiente ▶
            </button>
          </div>
          <TrackBar />
          <RepeatControls />
          <div className="proj-modes">
            <button className={`ctl small ${mode === 'black' ? 'active' : ''}`} onClick={() => proj.toggleMode('black')} title="Pantalla en negro (B)">
              ⬛ Negro
            </button>
            <button className={`ctl small ${mode === 'clear' ? 'active' : ''}`} onClick={() => proj.toggleMode('clear')} title="Solo el fondo, sin texto (T)">
              🖼 Solo fondo
            </button>
            <button className={`ctl small ${mode === 'logo' ? 'active' : ''}`} onClick={() => proj.toggleMode('logo')} title="Mostrar el texto de bienvenida (L)">
              ✨ Logo
            </button>
          </div>
          <div className="proj-next">
            <span className="eyebrow">Sigue</span>
            {nextSlide ? <p>{nextSlide.text}</p> : <p className="muted-text">—</p>}
          </div>
          <p className="muted-text proj-keys">Teclado: → / Espacio siguiente · ← anterior · P tocar/pausar la pista · R repetir esta parte · N siguiente parte del culto · B negro · T solo fondo · L logo · Esc volver</p>
        </section>
      </div>

      {dialog === 'song' ? <AddSong onClose={() => setDialog(null)} /> : null}
      {dialog === 'bible' ? <AddBible onClose={() => setDialog(null)} /> : null}
      {dialog === 'text' ? <AddText onClose={() => setDialog(null)} /> : null}
      {dialog === 'service' ? <AddService onClose={() => setDialog(null)} /> : null}
      {dialog === 'theme' ? <ThemeDialog onClose={() => setDialog(null)} /> : null}
      {dialog && typeof dialog === 'object' ? <EditItem id={dialog.edit} onClose={() => setDialog(null)} /> : null}
      {printing ? <PrintSlides items={items} onDone={() => setPrinting(false)} /> : null}
    </div>
  );
}

// ── Diálogos ────────────────────────────────────────────────────────────────


const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

interface SongSource {
  key: string;
  type: 'song' | 'hymn';
  title: string;
  subtitle: string;
  text: string;
  origin: string;
}

function AddSong({ onClose }: { onClose(): void }) {
  const songs = useStore((d) => d.songs);
  const vault = useBand((s) => s.songs);
  const hymns = useHymns((d) => d.hymns);
  const lps = useProj((s) => s.linesPerSlide);
  const [q, setQ] = useState('');
  const [added, setAdded] = useState<string[]>([]);

  const all = useMemo<SongSource[]>(() => {
    const out: SongSource[] = [];
    for (const s of Object.values(songs)) if (!s.deleted && s.sheet?.trim()) out.push({ key: `r:${s.key}`, type: 'song', title: s.title, subtitle: s.artist, text: s.sheet, origin: '🎵 Repertorio' });
    for (const v of vault) if (!v.deleted && v.sheet.trim()) out.push({ key: `b:${v.id}`, type: 'song', title: v.title, subtitle: v.artist, text: v.sheet, origin: '👥 Bóveda' });
    for (const h of Object.values(hymns))
      if (h.text.trim()) out.push({ key: `h:${h.num}`, type: 'hymn', title: `${h.num}. ${h.title}`, subtitle: 'Himnos de Gloria y Triunfo', text: h.text, origin: '📖 Himnario' });
    return out;
  }, [songs, vault, hymns]);

  const list = useMemo(() => {
    const n = norm(q.trim());
    const num = /^\d+$/.test(q.trim()) ? Number(q.trim()) : null;
    return all
      .filter((s) => !n || norm(`${s.title} ${s.subtitle}`).includes(n) || (num !== null && s.key === `h:${num}`))
      .sort((a, b) => a.title.localeCompare(b.title, 'es', { numeric: true }))
      .slice(0, 200);
  }, [all, q]);

  const add = (s: SongSource) => {
    const slides = songSlides(s.text, lps);
    proj.addItem({ id: uid(), type: s.type, title: s.title, subtitle: s.subtitle, slides, source: s.text });
    setAdded((a) => [...a, s.key]);
  };

  return (
    <Dialog title="Agregar canción o himno" onClose={onClose}>
      <input className="proj-input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por título, artista o número de himno" />
      <LinesPerSlide />
      {all.length ? (
        <ul className="proj-pick">
          {list.map((s) => (
            <li key={s.key}>
              <button onClick={() => add(s)} disabled={added.includes(s.key)}>
                <b>{s.title}</b>
                <small>
                  {s.origin}
                  {s.subtitle ? ` · ${s.subtitle}` : ''}
                </small>
                <span>{added.includes(s.key) ? '✓ Agregado' : '＋'}</span>
              </button>
            </li>
          ))}
          {!list.length ? <li className="muted-text">Nada coincide con «{q}».</li> : null}
        </ul>
      ) : (
        <div className="empty small">
          <p>No hay canciones con letra todavía.</p>
          <p>Crea canciones en Repertorio, carga himnos en el Himnario o agrega cifrados a la bóveda de tu banda.</p>
          <button className="ctl" onClick={() => go('repertorio')}>
            Ir a Repertorio
          </button>
        </div>
      )}
      <div className="proj-dialog-foot">
        <button className="cta" onClick={onClose}>
          Listo
        </button>
      </div>
    </Dialog>
  );
}

function LinesPerSlide() {
  const lps = useProj((s) => s.linesPerSlide);
  return (
    <label className="proj-inline">
      Renglones por diapositiva
      <select value={lps} onChange={(e) => proj.setLinesPerSlide(Number(e.target.value))}>
        {[2, 3, 4, 5, 6, 8].map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}

function BibleLines() {
  const n = useProj((s) => s.bibleLines);
  return (
    <label className="proj-inline">
      Renglones por diapositiva
      <select value={n} onChange={(e) => proj.setBibleLines(Number(e.target.value))}>
        {[2, 3, 4, 5, 6].map((k) => (
          <option key={k} value={k}>
            {k === 3 ? '3 (recomendado)' : k}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * 📖 Debajo de un pasaje: agregar el versículo anterior o seguir leyendo (el
 * siguiente), aunque no se hayan elegido al principio.
 */
function KeepReading({ item }: { item: ProjItem }) {
  const bibles = useBibles();
  const prev = useNeighbor(item, 'prev', bibles);
  const next = useNeighbor(item, 'next', bibles);
  const live = useProj((s) => s.live);
  const [busy, setBusy] = useState(false);
  if (prev === null && next === null) return null;

  const add = async (dir: Dir) => {
    if (!bibles || busy) return;
    setBusy(true);
    try {
      const nb = await neighbor(item, dir, bibles);
      if (!nb) return;
      const { bible, title } = withVerse(item, dir, nb, bibles);
      // Si estaba en vivo la última diapositiva, se queda ahí: con → entra el versículo nuevo
      proj.setPassage(item.id, bible, title, dir === 'prev');
    } finally {
      setBusy(false);
    }
  };
  const short = (t: string) => (t.length > 70 ? `${t.slice(0, 68).trimEnd()}…` : t);
  const onLast = live?.itemId === item.id && live.idx === item.slides.length - 1;

  return (
    <div className="proj-more">
      {prev ? (
        <button className="proj-more-btn prev" onClick={() => void add('prev')} disabled={busy} title={`Agregar ${prev.ref} antes del pasaje`}>
          <span className="proj-more-head">◀ Leer el anterior · {prev.ref}</span>
          <span className="proj-more-text">{short(prev.t)}</span>
        </button>
      ) : (
        <span />
      )}
      {next ? (
        <button className={`proj-more-btn next ${onLast ? 'hot' : ''}`} onClick={() => void add('next')} disabled={busy} title={`Agregar ${next.ref} al final del pasaje`}>
          <span className="proj-more-head">Seguir leyendo · {next.ref} ▶</span>
          <span className="proj-more-text">{short(next.t)}</span>
        </button>
      ) : next === null ? (
        <span className="muted-text proj-more-end">Fin del libro</span>
      ) : (
        <span />
      )}
    </div>
  );
}

function AddBible({ onClose }: { onClose(): void }) {
  const bibles = useBibles();
  const bibleLines = useProj((s) => s.bibleLines);
  const aspect = useProj((s) => s.theme.aspect);
  const [vid, setVid] = useState(() => {
    try {
      return localStorage.getItem('lsa.bible.v') ?? '';
    } catch {
      return '';
    }
  });
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  if (bibles === null) return null;
  const bible = bibles.find((b) => b.id === vid) ?? bibles[0];

  const add = async (text = q) => {
    setErr('');
    if (!bible) return;
    const ref = parseReference(text, bible.books.map((b) => ({ n: b.n, name: b.name })));
    if (!ref || !ref.ranges.length) return setErr('Escribe una cita con capítulo, por ejemplo «Juan 3:16-18» o «Salmo 23».');
    const bm = bible.books.find((b) => b.n === ref.book);
    if (!bm) return setErr(`La ${bible.abbr || bible.name} no trae ${BOOKS[ref.book - 1]?.es ?? 'ese libro'}.`);
    // Libros de un capítulo: «Judas 3» es el versículo 3
    const ranges =
      bm.chapters === 1 && ref.ranges.every((r) => r.v1 === null && r.v2 === null) ? ref.ranges.map((r) => ({ c1: 1, v1: r.c1, c2: 1, v2: r.c2 })) : ref.ranges;
    const slides: Slide[] = [];
    const labelParts: string[] = [];
    const passage: BiblePassage = { book: bm.name, bibleId: bible.id, n: bm.n, parts: [] };
    for (const r of ranges) {
      for (let c = r.c1; c <= Math.min(r.c2, bm.chapters); c++) {
        const vs = (await getChapter(bible.id, bm.n, c)) ?? [];
        const from = c === r.c1 && r.v1 !== null ? r.v1 : 1;
        const to = c === r.c2 && r.v2 !== null ? r.v2 : vs.length;
        const sel = vs.map((t, i) => ({ v: i + 1, t })).filter((x) => x.t && x.v >= from && x.v <= to);
        if (!sel.length) continue;
        passage.parts.push({ c, verses: sel });
        slides.push(...bibleSlides(bm.name, c, sel, bibleLines, charsPerLine(aspect)));
        labelParts.push(formatRef(bm.name, c, from === 1 && to === vs.length ? [] : sel.map((x) => x.v)));
      }
    }
    if (!slides.length) return setErr('No encontré esos versículos.');
    proj.addItem({ id: uid(), type: 'bible', title: labelParts.join('; '), subtitle: bible.abbr || bible.name, slides, bible: passage });
    onClose();
  };

  return (
    <Dialog title="Agregar pasaje de la Biblia" onClose={onClose}>
      {bibles.length ? (
        <>
          <div className="proj-row top">
            <select value={bible?.id} onChange={(e) => setVid(e.target.value)} aria-label="Versión">
              {bibles.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.abbr || b.name}
                </option>
              ))}
            </select>
            <BibleRefInput
              bible={bible}
              autoFocus
              value={q}
              onChange={(v) => {
                setQ(v);
                setErr('');
              }}
              onSubmit={(v) => void add(v)}
              placeholder="Cita, libro o palabras: Juan 3:16 · Salmo 23 · no temas"
            />
          </div>
          {err ? <p className="err-text">{err}</p> : null}
          <BibleLines />
          <p className="muted-text">
            Escribe un libro, una cita o unas palabras y elige de la lista (↑ ↓ y Enter, o Tab para completar). Los versículos se
            reparten en diapositivas de máximo {bibleLines} renglones (un versículo largo se parte), con la cita y la versión al pie.
          </p>
          <div className="proj-dialog-foot">
            <button className="cta" onClick={() => void add()}>
              Agregar al orden
            </button>
          </div>
        </>
      ) : (
        <div className="empty small">
          <p>No hay ninguna Biblia instalada en este dispositivo.</p>
          <button className="cta" onClick={() => go('biblia')}>
            Ir a Biblia para instalar la RV1909
          </button>
        </div>
      )}
    </Dialog>
  );
}

function AddText({ onClose }: { onClose(): void }) {
  const [title, setTitle] = useState('Avisos');
  const [text, setText] = useState('');
  const add = () => {
    const slides = textSlides(title.trim() || 'Aviso', text);
    if (!slides.length) return;
    proj.addItem({ id: uid(), type: 'text', title: title.trim() || 'Aviso', subtitle: '', slides });
    onClose();
  };
  return (
    <Dialog title="Agregar aviso o texto" onClose={onClose}>
      <input className="proj-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título (solo para el orden)" />
      <textarea
        className="proj-textarea"
        autoFocus
        rows={10}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'Bienvenidos a la casa de Dios\n\nCulto de oración\nmiércoles 7:00 pm\n\n(Deja un renglón en blanco para empezar otra diapositiva)'}
      />
      <div className="proj-dialog-foot">
        <button className="cta" onClick={add} disabled={!text.trim()}>
          Agregar al orden
        </button>
      </div>
    </Dialog>
  );
}

function AddService({ onClose }: { onClose(): void }) {
  const events = useBand((s) => s.events);
  const vault = useBand((s) => s.songs);
  const lps = useProj((s) => s.linesPerSlide);
  const list = useMemo(() => [...events].filter((e) => !e.deleted).sort((a, b) => b.event_date.localeCompare(a.event_date)).slice(0, 30), [events]);
  const add = (id: string) => {
    const ev = events.find((e) => e.id === id);
    if (!ev) return;
    const items: ProjItem[] = [];
    for (const it of ev.items) {
      const v = vault.find((s) => s.id === it.songId);
      if (!v?.sheet.trim()) continue;
      items.push({ id: uid(), type: 'song', title: v.title, subtitle: v.artist, slides: songSlides(v.sheet, lps), source: v.sheet });
    }
    proj.addItems(items);
    onClose();
  };
  return (
    <Dialog title="Traer la lista de un servicio" onClose={onClose}>
      {list.length ? (
        <ul className="proj-pick">
          {list.map((e) => (
            <li key={e.id}>
              <button onClick={() => add(e.id)}>
                <b>{e.title || 'Servicio'}</b>
                <small>
                  {e.event_date} · {e.items.length} canción{e.items.length === 1 ? '' : 'es'}
                </small>
                <span>＋</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty small">
          <p>No hay servicios. Se arman en ⛪ Servicios (necesita cuenta y banda).</p>
          <button className="ctl" onClick={() => go('servicios')}>
            Ir a Servicios
          </button>
        </div>
      )}
      <p className="muted-text">Se agregan las canciones del servicio que tienen letra en la bóveda. Después puedes sumar lecturas y avisos.</p>
    </Dialog>
  );
}

function EditItem({ id, onClose }: { id: string; onClose(): void }) {
  const item = useProj((s) => s.items.find((i) => i.id === id));
  const lps = useProj((s) => s.linesPerSlide);
  const bibleLines = useProj((s) => s.bibleLines);
  const [title, setTitle] = useState(item?.title ?? '');
  const [text, setText] = useState(() => (item ? slidesToEditor(item.slides) : ''));
  if (!item) return null;
  const save = () => {
    const edited = editorToSlides(text, item.slides[0]?.section ?? item.title);
    // PowerPoint importado: cada diapositiva conserva su imagen si no cambió la cantidad
    const kept =
      edited.length === item.slides.length ? edited.map((s, i) => ({ ...s, image: item.slides[i].image, full: item.slides[i].full })) : edited;
    // Pasajes de la Biblia: siguen con su máximo de renglones
    const slides = item.type === 'bible' ? kept.map((s) => ({ ...s, rows: bibleLines })) : kept;
    // Si cambian las diapositivas, los tiempos de la pista ya no corresponden (y un pasaje editado ya no se vuelve a repartir solo)
    const same = slides.length === item.slides.length && slides.every((s, i) => s.text === item.slides[i].text);
    proj.updateItem(item.id, { title: title.trim() || item.title, slides, ...(same ? {} : { timing: undefined, bible: undefined }) });
    onClose();
  };
  return (
    <Dialog title="Editar diapositivas" onClose={onClose} wide>
      <input className="proj-input" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Título" />
      <p className="muted-text">
        Cada bloque separado por un renglón en blanco es una diapositiva. Un renglón entre corchetes, como <code>[Coro]</code>, nombra la sección.
      </p>
      <textarea className="proj-textarea mono" rows={18} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      {item.source ? (
        <div className="proj-row">
          <LinesPerSlide />
          <button className="ctl small" onClick={() => setText(slidesToEditor(songSlides(item.source!, lps)))}>
            ↺ Volver a armar desde la canción
          </button>
        </div>
      ) : null}
      <div className="proj-dialog-foot">
        <button className="ctl" onClick={onClose}>
          Cancelar
        </button>
        <button className="cta" onClick={save}>
          Guardar
        </button>
      </div>
    </Dialog>
  );
}

/** Reduce una imagen a 1920 px (JPEG) para guardarla como fondo. */
function shrinkImage(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1920 / img.width, 1080 / img.height);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    img.src = URL.createObjectURL(f);
  });
}

/** Logo: PNG (conserva lo transparente), de máximo 1200 px. */
function shrinkLogo(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1200 / img.width, 1200 / img.height);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('No se pudo leer la imagen del logo.'));
    img.src = URL.createObjectURL(f);
  });
}

/** ¿El tema actual es este estilo? (fondo, letra y color iguales) */
const isStyle = (t: Theme, p: Partial<Theme>) => p.bg === t.bg && p.font === t.font && p.color === t.color;

function ThemeDialog({ onClose }: { onClose(): void }) {
  const theme = useProj((s) => s.theme);
  const bgImage = useProj((s) => s.bgImage);
  const logoText = useProj((s) => s.logoText);
  const logoImage = useProj((s) => s.logoImage);
  const [err, setErr] = useState('');
  const imgRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const sample = 'Cantad alegres a Dios,\nhabitantes de toda la tierra';

  const onLogo = async (f: File | undefined) => {
    if (!f) return;
    setErr('');
    try {
      if (!proj.setLogoImage(await shrinkLogo(f))) setErr('El logo es muy pesado para guardarlo. Prueba con un PNG más chico.');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      if (logoRef.current) logoRef.current.value = '';
    }
  };

  const onImage = async (f: File | undefined) => {
    if (!f) return;
    setErr('');
    try {
      if (!proj.setBgImage(await shrinkImage(f))) setErr('La imagen es muy grande para guardarla. Prueba con otra más ligera.');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      if (imgRef.current) imgRef.current.value = '';
    }
  };

  return (
    <Dialog title="Tema de las diapositivas" onClose={onClose} wide>
      <div className="proj-theme">
        <div className="proj-theme-preview">
          <SlideView text={sample} footer="Salmo 66:1 · RV1909" theme={theme} bgImage={bgImage} logoImage={logoImage} rows={3} />
          {logoImage ? <SlideView text={null} theme={theme} bgImage={bgImage} mode="logo" logoText={logoText} logoImage={logoImage} /> : null}
        </div>
        <div className="proj-theme-form">
          <span className="proj-label">Estilos</span>
          <div className="proj-styles">
            {STYLES.map((st) => (
              <button
                key={st.id}
                className={`proj-style ${isStyle(theme, st.theme) ? 'on' : ''}`}
                onClick={() => proj.setTheme(st.theme)}
                title={`Usar el estilo «${st.label}»`}
              >
                <SlideView text="Dios con nosotros" footer="Mateo 1:23 · RVR1960" theme={{ ...theme, ...st.theme, logoCorner: false }} bgImage={null} />
                <span>{st.label}</span>
              </button>
            ))}
          </div>

          <span className="proj-label">Fondo</span>
          <div className="proj-swatches">
            {(Object.keys(BACKGROUNDS) as Exclude<BgPreset, 'image'>[]).map((k) => (
              <button key={k} className={theme.bg === k ? 'on' : ''} style={{ background: BACKGROUNDS[k].css }} onClick={() => proj.setTheme({ bg: k })} title={BACKGROUNDS[k].label} />
            ))}
            <button className={`img ${theme.bg === 'image' ? 'on' : ''}`} onClick={() => (bgImage ? proj.setTheme({ bg: 'image' }) : imgRef.current?.click())} title="Imagen">
              🖼
            </button>
          </div>
          <div className="proj-row">
            <button className="ctl small" onClick={() => imgRef.current?.click()}>
              {bgImage ? 'Cambiar imagen' : 'Subir imagen de fondo'}
            </button>
            {bgImage ? (
              <button className="ctl small" onClick={() => proj.setBgImage(null)}>
                Quitar imagen
              </button>
            ) : null}
            <input ref={imgRef} type="file" accept="image/*" hidden onChange={(e) => void onImage(e.target.files?.[0])} />
          </div>
          {theme.bg === 'image' ? (
            <label className="proj-inline">
              Oscurecer
              <input type="range" min={0} max={0.8} step={0.05} value={theme.dim} onChange={(e) => proj.setTheme({ dim: Number(e.target.value) })} />
            </label>
          ) : null}
          {err ? <p className="err-text">{err}</p> : null}

          <span className="proj-label">Letra</span>
          <div className="proj-row">
            {(Object.keys(FONTS) as FontChoice[]).map((k) => (
              <button key={k} className={`ctl small ${theme.font === k ? 'active' : ''}`} style={{ fontFamily: FONTS[k].css }} onClick={() => proj.setTheme({ font: k })}>
                {FONTS[k].label}
              </button>
            ))}
          </div>
          <div className="proj-row">
            {['#ffffff', '#f1ebdd', '#ffe9b0', '#bfe6ff', '#111111', '#000000'].map((c) => (
              <button key={c} className={`proj-color ${theme.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => proj.setTheme({ color: c })} aria-label={`Color ${c}`} />
            ))}
            <label className="proj-inline">
              Tamaño
              <input type="range" min={0.7} max={1.3} step={0.05} value={theme.scale} onChange={(e) => proj.setTheme({ scale: Number(e.target.value) })} />
            </label>
          </div>
          <div className="proj-row">
            <button className={`ctl small ${theme.align === 'center' ? 'active' : ''}`} onClick={() => proj.setTheme({ align: 'center' })}>
              Centrado
            </button>
            <button className={`ctl small ${theme.align === 'left' ? 'active' : ''}`} onClick={() => proj.setTheme({ align: 'left' })}>
              A la izquierda
            </button>
            <button className={`ctl small ${theme.upper ? 'active' : ''}`} onClick={() => proj.setTheme({ upper: !theme.upper })}>
              MAYÚSCULAS
            </button>
            <button className={`ctl small ${theme.shadow ? 'active' : ''}`} onClick={() => proj.setTheme({ shadow: !theme.shadow })}>
              Sombra
            </button>
            <button className={`ctl small ${theme.footer ? 'active' : ''}`} onClick={() => proj.setTheme({ footer: !theme.footer })}>
              Título / cita al pie
            </button>
          </div>
          <div className="proj-row">
            <span className="proj-label">Pantalla</span>
            <button className={`ctl small ${theme.aspect === '16:9' ? 'active' : ''}`} onClick={() => proj.setTheme({ aspect: '16:9' })}>
              16:9 (TV, proyector nuevo)
            </button>
            <button className={`ctl small ${theme.aspect === '4:3' ? 'active' : ''}`} onClick={() => proj.setTheme({ aspect: '4:3' })}>
              4:3
            </button>
          </div>
          <span className="proj-label">Logo</span>
          <div className="proj-row">
            {logoImage ? (
              <img
                className="proj-logo-thumb"
                src={logoImage}
                alt="Tu logo"
                style={{ background: theme.color === '#000000' || theme.color === '#111111' ? '#f1ebdd' : '#191919' }}
              />
            ) : null}
            <button className="ctl small" onClick={() => logoRef.current?.click()}>
              {logoImage ? 'Cambiar logo' : 'Subir logo (PNG)'}
            </button>
            {logoImage ? (
              <>
                <button className={`ctl small ${theme.logoCorner ? 'active' : ''}`} onClick={() => proj.setTheme({ logoCorner: !theme.logoCorner })}>
                  En la esquina de las diapositivas
                </button>
                <button className="ctl small" onClick={() => proj.setLogoImage(null)}>
                  Quitar logo
                </button>
              </>
            ) : null}
            <input ref={logoRef} type="file" accept="image/*" hidden onChange={(e) => void onLogo(e.target.files?.[0])} />
          </div>
          <p className="muted-text">
            Se guarda solo en este dispositivo (no se comparte ni va en «Guardar orden»). Sale en el botón «✨ Logo» y, si quieres, chiquito
            abajo a la derecha. Usa la versión en blanco para fondos oscuros y la negra para fondos claros.
          </p>
          <label className="proj-inline wide">
            {logoImage ? 'Texto debajo del logo (opcional)' : 'Texto del botón «Logo»'}
            <input className="proj-input" value={logoText} onChange={(e) => proj.setLogoText(e.target.value)} placeholder="Bienvenidos · Iglesia …" />
          </label>
        </div>
      </div>
      <div className="proj-dialog-foot">
        <button className="cta" onClick={onClose}>
          Listo
        </button>
      </div>
    </Dialog>
  );
}

/** Todas las diapositivas, una por página, para imprimir o «Guardar como PDF». */
function PrintSlides({ items, onDone }: { items: ProjItem[]; onDone(): void }) {
  const theme = useProj((s) => s.theme);
  const bgImage = useProj((s) => s.bgImage);
  const logoImage = useProj((s) => s.logoImage);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    document.body.classList.add('printing-slides');
    const after = () => done.current();
    window.addEventListener('afterprint', after);
    // Dar tiempo a que se ajuste el tamaño de letra de cada diapositiva
    const t = window.setTimeout(() => window.print(), 400);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('afterprint', after);
      document.body.classList.remove('printing-slides');
    };
  }, []);
  return createPortal(
    <div className={`print-slides ${theme.aspect === '4:3' ? 'r43' : ''}`}>
      {items.flatMap((it) =>
        it.slides.map((s, i) => (
          <div key={`${it.id}-${i}`} className="print-slide">
            <SlideView text={s.text} footer={footerFor(it, s)} theme={theme} bgImage={bgImage} image={s.image} full={s.full} rows={s.rows} logoImage={logoImage} />
          </div>
        )),
      )}
    </div>,
    document.body,
  );
}
