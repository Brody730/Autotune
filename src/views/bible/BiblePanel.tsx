import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { BOOKS, isOT } from '../../bible/books';
import { decodeBibleFile, FORMAT_NAMES, parseBible, ParseResult } from '../../bible/formats';
import { BibleRef, formatRef, parseReference, versesInChapter } from '../../bible/reference';
import { highlight, Hit, searchWords } from '../../bible/search';
import { BibleMeta, BUILTIN, deleteBible, exportPack, getChapter, installBuiltin, saveBible, updateBible, useBibles } from '../../bible/store';
import { go as goSection } from '../../app/sections';
import { bibleSlides, charsPerLine, uid } from '../../projection/model';
import { proj } from '../../projection/store';
import './bible.css';

/**
 * 📜 Biblia: leer, buscar por cita o por palabras, comparar dos versiones y
 * administrar las versiones instaladas (Reina-Valera 1909 incluida; las demás
 * se importan en XML como en OpenLP). Todo funciona sin internet.
 */

function readPref(k: string, d: string) {
  try {
    return localStorage.getItem(k) ?? d;
  } catch {
    return d;
  }
}
function writePref(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* noop */
  }
}
function usePref(k: string, d: string): [string, (v: string) => void] {
  const [v, setV] = useState(() => readPref(k, d));
  return [
    v,
    (n: string) => {
      setV(n);
      writePref(k, n);
    },
  ];
}

export default function BiblePanel() {
  const bibles = useBibles();
  const [tab, setTab] = useState<'leer' | 'versiones'>('leer');
  const [vid, setVid] = usePref('lsa.bible.v', '');
  const [cmp, setCmp] = usePref('lsa.bible.cmp', '');

  if (bibles === null) return <div className="empty">Cargando…</div>;
  if (!bibles.length) {
    return (
      <div className="bible">
        <div className="bible-welcome">
          <p className="verse">«Lámpara es á mis pies tu palabra, y lumbrera á mi camino.» — Salmo 119:105</p>
          <p>Para empezar, instala una versión de la Biblia en este dispositivo. Después funciona sin internet.</p>
        </div>
        <Versions bibles={bibles} onUse={(id) => setVid(id)} />
      </div>
    );
  }
  const bible = bibles.find((b) => b.id === vid) ?? bibles[0];
  const compare = cmp && cmp !== bible.id ? bibles.find((b) => b.id === cmp) ?? null : null;

  return (
    <div className="bible">
      <div className="tabs">
        <button className={tab === 'leer' ? 'on' : ''} onClick={() => setTab('leer')}>
          📖 Leer y buscar
        </button>
        <button className={tab === 'versiones' ? 'on' : ''} onClick={() => setTab('versiones')}>
          🗂 Versiones ({bibles.length})
        </button>
      </div>
      {tab === 'leer' ? (
        <Reader bibles={bibles} bible={bible} compare={compare} setBible={setVid} setCompare={setCmp} />
      ) : (
        <Versions
          bibles={bibles}
          onUse={(id) => {
            setVid(id);
            setTab('leer');
          }}
        />
      )}
    </div>
  );
}

// ── Leer, buscar y comparar ─────────────────────────────────────────────────

interface Pos {
  b: number;
  c: number;
}

function readPos(): Pos {
  try {
    const p = JSON.parse(localStorage.getItem('lsa.bible.pos') || 'null') as Pos | null;
    if (p && p.b > 0 && p.c > 0) return p;
  } catch {
    /* noop */
  }
  return { b: 43, c: 1 }; // Juan 1
}

async function copyText(t: string) {
  try {
    await navigator.clipboard.writeText(t);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = t;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

function Reader({
  bibles,
  bible,
  compare,
  setBible,
  setCompare,
}: {
  bibles: BibleMeta[];
  bible: BibleMeta;
  compare: BibleMeta | null;
  setBible(id: string): void;
  setCompare(id: string): void;
}) {
  const [pos, setPosState] = useState<Pos>(readPos);
  const [sel, setSel] = useState<number[]>([]);
  const lastClick = useRef<number | null>(null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<{ q: string; hits: Hit[]; total: number; terms: string[] } | null>(null);
  const [picker, setPicker] = useState<null | 'books' | number>(null);
  const [verses, setVerses] = useState<string[] | null>(null);
  const [verses2, setVerses2] = useState<string[] | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [font, setFontState] = useState(() => Number(readPref('lsa.bible.font', '20')) || 20);
  const scrollTo = useRef<number | null>(null);
  const verseEls = useRef(new Map<number, HTMLElement>());

  const setFont = (f: number) => {
    const n = Math.max(14, Math.min(40, f));
    setFontState(n);
    writePref('lsa.bible.font', String(n));
  };

  // El libro tiene que existir en esta versión (p. ej. una que solo trae el Nuevo Testamento)
  const books = bible.books;
  const bookMeta = books.find((x) => x.n === pos.b) ?? books[0];
  const chapter = Math.min(Math.max(1, pos.c), bookMeta?.chapters ?? 1);
  const b = bookMeta?.n ?? 1;

  const go = (p: Pos, select: number[] = []) => {
    setPosState(p);
    writePref('lsa.bible.pos', JSON.stringify(p));
    setSel(select);
    lastClick.current = null;
    scrollTo.current = select[0] ?? null;
    setResults(null);
    setPicker(null);
  };

  useEffect(() => {
    let off = false;
    setVerses(null);
    void getChapter(bible.id, b, chapter).then((v) => !off && setVerses(v ?? []));
    if (compare) void getChapter(compare.id, b, chapter).then((v) => !off && setVerses2(v));
    else setVerses2(null);
    return () => {
      off = true;
    };
  }, [bible.id, compare?.id, b, chapter, compare]);

  // Llevar a la vista el versículo buscado
  useEffect(() => {
    if (!verses || scrollTo.current === null) return;
    verseEls.current.get(scrollTo.current)?.scrollIntoView({ block: 'center' });
    scrollTo.current = null;
  }, [verses]);

  // ← / → cambian de capítulo
  const prev = () => {
    if (chapter > 1) go({ b, c: chapter - 1 });
    else {
      const i = books.findIndex((x) => x.n === b);
      if (i > 0) go({ b: books[i - 1].n, c: books[i - 1].chapters });
    }
  };
  const next = () => {
    if (chapter < (bookMeta?.chapters ?? 1)) go({ b, c: chapter + 1 });
    else {
      const i = books.findIndex((x) => x.n === b);
      if (i >= 0 && i < books.length - 1) go({ b: books[i + 1].n, c: 1 });
    }
  };
  const navRef = useRef({ prev, next });
  navRef.current = { prev, next };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowLeft') navRef.current.prev();
      else if (e.key === 'ArrowRight') navRef.current.next();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const extraNames = useMemo(() => books.map((x) => ({ n: x.n, name: x.name })), [books]);
  const nameOf = (n: number) => books.find((x) => x.n === n)?.name ?? BOOKS[n - 1]?.es ?? `Libro ${n}`;

  const openRef = (ref: BibleRef) => {
    const bm = books.find((x) => x.n === ref.book);
    if (!bm) {
      setMsg(`La ${bible.abbr || bible.name} no trae ${BOOKS[ref.book - 1]?.es ?? 'ese libro'}.`);
      return;
    }
    // Libros de un solo capítulo: «Judas 3», «Abdías 5», «Filemón 6» son versículos
    if (bm.chapters === 1 && ref.ranges.length && ref.ranges.every((r) => r.v1 === null && r.v2 === null)) {
      ref = { ...ref, ranges: ref.ranges.map((r) => ({ c1: 1, v1: r.c1, c2: 1, v2: r.c2 })) };
    }
    const first = ref.ranges[0];
    const c = first ? first.c1 : 1;
    if (c > bm.chapters) {
      setMsg(`${bm.name} tiene ${bm.chapters} capítulo${bm.chapters === 1 ? '' : 's'}.`);
      return;
    }
    // Resaltar los versículos de la cita que caen en ese capítulo
    void getChapter(bible.id, bm.n, c).then((vs) => go({ b: bm.n, c }, versesInChapter(ref, c, vs?.length ?? 0)));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    const text = q.trim();
    if (!text) return;
    const ref = parseReference(text, extraNames);
    if (ref) return openRef(ref);
    setBusy(true);
    try {
      const r = await searchWords(bible.id, text);
      setResults({ q: text, ...r });
      setPicker(null);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (v: number, shift: boolean) => {
    if (shift && lastClick.current !== null) {
      const [a, z] = [Math.min(lastClick.current, v), Math.max(lastClick.current, v)];
      const range = Array.from({ length: z - a + 1 }, (_, i) => a + i);
      setSel((s) => [...new Set([...s, ...range])].sort((x, y) => x - y));
    } else {
      setSel((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v].sort((x, y) => x - y)));
    }
    lastClick.current = v;
  };

  const refLabel = formatRef(bookMeta?.name ?? '', chapter, sel);
  const copySel = async () => {
    if (!verses) return;
    const body =
      sel.length === 1 ? `«${verses[sel[0] - 1] ?? ''}»` : sel.map((v) => `${v} ${verses[v - 1] ?? ''}`).join(' ');
    await copyText(`${body}\n— ${refLabel} (${bible.abbr || bible.name})`);
    setMsg(`Copiado: ${refLabel}`);
  };

  return (
    <div className="bible-reader">
      <div className="bible-bar">
        <label className="bible-pick">
          <span>Versión</span>
          <select value={bible.id} onChange={(e) => setBible(e.target.value)}>
            {bibles.map((x) => (
              <option key={x.id} value={x.id}>
                {x.abbr ? `${x.abbr} — ${x.name}` : x.name}
              </option>
            ))}
          </select>
        </label>
        {bibles.length > 1 ? (
          <label className="bible-pick">
            <span>Comparar con</span>
            <select value={compare?.id ?? ''} onChange={(e) => setCompare(e.target.value)}>
              <option value="">— ninguna —</option>
              {bibles
                .filter((x) => x.id !== bible.id)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.abbr || x.name}
                  </option>
                ))}
            </select>
          </label>
        ) : null}
        <span className="bible-font" role="group" aria-label="Tamaño de letra">
          <button className="ctl small" onClick={() => setFont(font - 2)} aria-label="Letra más chica">
            A−
          </button>
          <button className="ctl small" onClick={() => setFont(font + 2)} aria-label="Letra más grande">
            A+
          </button>
        </span>
      </div>

      <form className="bible-search" onSubmit={submit}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Juan 3:16 · Salmo 23 · 1 Co 13:4-7 · o palabras: «no temas»"
          aria-label="Buscar cita o palabras"
          inputMode="search"
        />
        <button className="cta" type="submit" disabled={busy}>
          {busy ? 'Buscando…' : 'Buscar'}
        </button>
      </form>
      {msg ? <p className="bible-msg">{msg}</p> : null}

      <div className="bible-nav">
        <button className="ctl" onClick={prev} aria-label="Capítulo anterior" title="Capítulo anterior (←)">
          ◀
        </button>
        <button className={`ctl bible-book ${picker === 'books' ? 'active' : ''}`} onClick={() => setPicker(picker === 'books' ? null : 'books')}>
          {bookMeta?.name ?? '—'} ▾
        </button>
        <button className={`ctl ${typeof picker === 'number' ? 'active' : ''}`} onClick={() => setPicker(typeof picker === 'number' ? null : b)}>
          Capítulo {chapter} ▾
        </button>
        <button className="ctl" onClick={next} aria-label="Capítulo siguiente" title="Capítulo siguiente (→)">
          ▶
        </button>
        {results ? (
          <button className="ctl small" onClick={() => setResults(null)}>
            ✕ Cerrar resultados
          </button>
        ) : null}
      </div>

      {picker === 'books' ? (
        <div className="bible-picker">
          {(['Antiguo Testamento', 'Nuevo Testamento'] as const).map((t, ti) => {
            const list = books.filter((x) => (ti === 0 ? isOT(x.n) : !isOT(x.n)));
            if (!list.length) return null;
            return (
              <div key={t}>
                <div className="bible-picker-head">{t}</div>
                <div className="bible-books">
                  {list.map((x) => (
                    <button key={x.n} className={x.n === b ? 'on' : ''} onClick={() => (x.chapters === 1 ? go({ b: x.n, c: 1 }) : setPicker(x.n))}>
                      {x.name}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : typeof picker === 'number' ? (
        <div className="bible-picker">
          <div className="bible-picker-head">{nameOf(picker)} — elige el capítulo</div>
          <div className="bible-chapters">
            {Array.from({ length: books.find((x) => x.n === picker)?.chapters ?? 0 }, (_, i) => (
              <button key={i} className={picker === b && i + 1 === chapter ? 'on' : ''} onClick={() => go({ b: picker, c: i + 1 })}>
                {i + 1}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {results ? (
        <div className="bible-results">
          <p className="muted-text">
            {results.total
              ? `${results.total} versículo${results.total === 1 ? '' : 's'} con «${results.q}»${results.total > results.hits.length ? ` (se muestran los primeros ${results.hits.length})` : ''}`
              : `No encontré versículos con «${results.q}» en la ${bible.abbr || bible.name}.`}
          </p>
          {results.hits.map((h) => (
            <button key={`${h.b}.${h.c}.${h.v}`} className="bible-hit" onClick={() => go({ b: h.b, c: h.c }, [h.v])}>
              <b>{formatRef(nameOf(h.b), h.c, [h.v])}</b>
              <span>
                {highlight(h.text, results.terms).map(([t, on], i) => (on ? <mark key={i}>{t}</mark> : <span key={i}>{t}</span>))}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <article className={`bible-text ${compare ? 'compare' : ''}`} style={{ fontSize: font }}>
          <h2>
            {bookMeta?.name} {chapter}
          </h2>
          {compare ? (
            <div className="bible-cmp-head">
              <span>{bible.abbr || bible.name}</span>
              <span>{compare.abbr || compare.name}</span>
            </div>
          ) : null}
          {verses === null ? (
            <p className="muted-text">Cargando…</p>
          ) : (
            verses.map((t, i) => {
              const v = i + 1;
              if (!t && !verses2?.[i]) return null;
              return (
                <div
                  key={v}
                  ref={(el) => {
                    if (el) verseEls.current.set(v, el);
                    else verseEls.current.delete(v);
                  }}
                  className={`bible-verse ${sel.includes(v) ? 'sel' : ''}`}
                  onClick={(e) => toggle(v, e.shiftKey)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle(v, e.shiftKey))}
                  aria-pressed={sel.includes(v)}
                >
                  <sup>{v}</sup>
                  <span>{t || '—'}</span>
                  {compare ? <span className="bible-v2">{verses2?.[i] || '—'}</span> : null}
                </div>
              );
            })
          )}
          {bible.rights ? <p className="bible-rights">{bible.name} · {bible.rights}</p> : null}
        </article>
      )}

      {sel.length && !results ? (
        <div className="bible-selbar" role="status">
          <b>
            {refLabel} <small>{bible.abbr || bible.name}</small>
          </b>
          <button className="cta" onClick={() => void copySel()}>
            Copiar
          </button>
          <button
            className="ctl"
            onClick={() => {
              if (!verses || !bookMeta) return;
              const { bibleLines, theme } = proj.get();
              const vs = sel.map((v) => ({ v, t: verses[v - 1] ?? '' })).filter((x) => x.t);
              proj.addItem({
                id: uid(),
                type: 'bible',
                title: refLabel,
                subtitle: bible.abbr || bible.name,
                bible: { book: bookMeta.name, bibleId: bible.id, n: bookMeta.n, parts: [{ c: chapter, verses: vs }] },
                slides: bibleSlides(bookMeta.name, chapter, vs, bibleLines, charsPerLine(theme.aspect)),
              });
              goSection('proyeccion');
            }}
            title="Agregar estos versículos al orden de Proyección"
          >
            📽 Proyectar
          </button>
          <button className="ctl small" onClick={() => setSel([])}>
            Quitar selección
          </button>
        </div>
      ) : null}
    </div>
  );
}

// ── Versiones instaladas e importación ───────────────────────────────────────

function Versions({ bibles, onUse }: { bibles: BibleMeta[]; onUse(id: string): void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [pending, setPending] = useState<(ParseResult & { file: string }) | null>(null);
  const [form, setForm] = useState({ name: '', abbr: '', rights: '' });
  const fileRef = useRef<HTMLInputElement>(null);
  const hasBuiltin = bibles.some((b) => b.builtin === BUILTIN.id);

  const install = async () => {
    setErr('');
    setBusy(`Descargando la ${BUILTIN.name}…`);
    try {
      const m = await installBuiltin();
      onUse(m.id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr('');
    setPending(null);
    setBusy(`Leyendo ${f.name}…`);
    try {
      const buf = await f.arrayBuffer();
      await new Promise((r) => setTimeout(r, 30)); // que se vea el aviso antes de leer (puede tardar un segundo)
      const r = parseBible(decodeBibleFile(buf), f.name);
      setPending({ ...r, file: f.name });
      setForm({ name: r.pack.name, abbr: r.pack.abbr, rights: r.pack.rights });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const save = async () => {
    if (!pending) return;
    setBusy('Guardando en este dispositivo…');
    try {
      const m = await saveBible({ ...pending.pack, name: form.name.trim() || pending.pack.name, abbr: form.abbr.trim(), rights: form.rights.trim() });
      setPending(null);
      onUse(m.id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const download = async (m: BibleMeta) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await exportPack(m.id));
    a.download = `biblia-${(m.abbr || m.name).toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <div className="bible-versions">
      {busy ? (
        <div className="notice-box">
          <span className="pulse" /> {busy}
        </div>
      ) : null}
      {err ? <div className="notice-box err-text">⚠ {err}</div> : null}

      {pending ? (
        <section className="bible-card pending">
          <h3>Revisa antes de guardar</h3>
          <p className="muted-text">
            {pending.file} · formato {FORMAT_NAMES[pending.format]} · {pending.pack.books.length} libros · {pending.verses.toLocaleString('es-MX')} versículos
            {pending.skippedBooks.length ? ` · se omitieron ${pending.skippedBooks.length} libros que no son de los 66 (${pending.skippedBooks.slice(0, 5).join(', ')}${pending.skippedBooks.length > 5 ? '…' : ''})` : ''}
          </p>
          <div className="bible-form">
            <label>
              Nombre
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Reina-Valera 1960" />
            </label>
            <label>
              Abreviatura
              <input value={form.abbr} onChange={(e) => setForm({ ...form, abbr: e.target.value })} placeholder="RVR1960" maxLength={12} />
            </label>
            <label className="wide">
              Derechos (sale al pie del texto)
              <input value={form.rights} onChange={(e) => setForm({ ...form, rights: e.target.value })} placeholder="© Sociedades Bíblicas Unidas" />
            </label>
          </div>
          <p className="muted-text">
            Ejemplo: {pending.pack.books.find((x) => x.n === 43)?.name ?? pending.pack.books[0]?.name}{' '}
            {pending.pack.books.find((x) => x.n === 43) ? '3:16' : '1:1'} —{' '}
            «{pending.pack.books.find((x) => x.n === 43)?.chapters[2]?.[15] ?? pending.pack.books[0]?.chapters[0]?.[0] ?? ''}»
          </p>
          <div className="bible-row">
            <button className="cta" onClick={() => void save()} disabled={!!busy}>
              Guardar versión
            </button>
            <button className="ctl" onClick={() => setPending(null)}>
              Cancelar
            </button>
          </div>
        </section>
      ) : null}

      <section className="bible-card">
        <h3>Agregar una versión</h3>
        <div className="bible-row">
          {!hasBuiltin ? (
            <button className="cta" onClick={() => void install()} disabled={!!busy}>
              ⬇ Instalar {BUILTIN.name} <small>({BUILTIN.size}, dominio público)</small>
            </button>
          ) : null}
          <button className="ctl" onClick={() => fileRef.current?.click()} disabled={!!busy}>
            📂 Importar archivo XML
          </button>
          <input ref={fileRef} type="file" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
        </div>
        <p className="muted-text">
          Acepta los formatos que usa OpenLP: <b>OSIS</b>, <b>Zefania</b>, <b>OpenSong</b> y <b>USFX</b>, además de <b>Holy-Bible-XML</b> (Beblia) (archivos .xml), y los respaldos .json de esta app.
        </p>
        <p className="muted-text">
          Importa solo versiones que tu iglesia tenga derecho a usar: la Reina-Valera 1960, NVI, NTV, LBLA y otras tienen derechos de autor. La Reina-Valera 1909 es de
          dominio público.
        </p>
      </section>

      {bibles.length ? (
        <section className="bible-card">
          <h3>En este dispositivo</h3>
          {bibles.map((m) => (
            <div key={m.id} className="bible-installed">
              <div>
                <b>
                  {m.name} {m.abbr ? <span className="badge">{m.abbr}</span> : null}
                </b>
                <p className="muted-text">
                  {m.source} · {m.books.length} libros · {m.verses.toLocaleString('es-MX')} versículos{m.rights ? ` · ${m.rights}` : ''}
                </p>
              </div>
              <div className="bible-row">
                <button className="ctl small" onClick={() => onUse(m.id)}>
                  Leer
                </button>
                <button
                  className="ctl small"
                  onClick={() => {
                    const name = prompt('Nombre de la versión', m.name);
                    if (name === null) return;
                    const abbr = prompt('Abreviatura', m.abbr);
                    void updateBible(m.id, { name: name.trim() || m.name, abbr: (abbr ?? m.abbr).trim() });
                  }}
                >
                  ✎ Renombrar
                </button>
                <button className="ctl small" onClick={() => void download(m)} title="Archivo .json para pasar esta versión a otro dispositivo">
                  ⤓ Respaldo
                </button>
                <button
                  className="ctl small danger"
                  onClick={() => {
                    if (confirm(`¿Borrar la ${m.name} de este dispositivo? Podrás volver a instalarla o importarla.`)) void deleteBible(m.id);
                  }}
                >
                  Borrar
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
