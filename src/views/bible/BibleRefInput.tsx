import { KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { parseReference } from '../../bible/reference';
import { highlight } from '../../bible/search';
import { BibleMeta } from '../../bible/store';
import { Suggestion, suggestBible } from '../../bible/suggest';
import './bibleRef.css';

const KIND: Record<Suggestion['kind'], string> = { book: 'Libro', chapter: 'Capítulo', verse: 'Versículo', text: 'Texto' };

/**
 * Campo para escribir una cita con autocompletar: libros, capítulos,
 * versículos o palabras de la Biblia elegida. ↑/↓ para moverse, Tab o Enter
 * para elegir; elegir una cita completa (o un versículo encontrado) la agrega.
 */
export function BibleRefInput({
  bible,
  value,
  onChange,
  onSubmit,
  placeholder,
  autoFocus,
  suggest = suggestBible,
}: {
  bible: BibleMeta | undefined;
  value: string;
  onChange(v: string): void;
  onSubmit(v: string): void;
  placeholder?: string;
  autoFocus?: boolean;
  /** De dónde salen las sugerencias (el 📱 control remoto se las pide a la compu). */
  suggest?: (bible: BibleMeta, input: string) => Promise<Suggestion[]>;
}) {
  const [items, setItems] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(true);
  const [loading, setLoading] = useState(false);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!bible || !value.trim()) {
      setItems([]);
      setLoading(false);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      setLoading(true);
      suggest(bible, value)
        .then((r) => {
          if (!alive) return;
          setItems(r);
          // Si ya es una cita completa, Enter la agrega tal cual; si no, Enter toma la primera sugerencia
          const ref = parseReference(value, bible.books.map((b) => ({ n: b.n, name: b.name })));
          setActive(ref && ref.ranges.length ? -1 : r.length ? 0 : -1);
        })
        .catch(() => alive && setItems([]))
        .finally(() => alive && setLoading(false));
    }, 120);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [bible, value]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const shown = open && items.length > 0;

  const pick = (s: Suggestion) => {
    if (s.done) {
      onChange(s.value);
      onSubmit(s.value);
      return;
    }
    onChange(s.value);
    setOpen(true);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return;
      e.preventDefault();
      setOpen(true);
      const d = e.key === 'ArrowDown' ? 1 : -1;
      // -1 = ninguna (Enter agrega lo escrito)
      setActive((a) => {
        const n = a + d;
        return n < -1 ? items.length - 1 : n >= items.length ? -1 : n;
      });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (shown && active >= 0) pick(items[active]);
      else onSubmit(value);
    } else if (e.key === 'Tab' && shown && items.length && !e.shiftKey) {
      e.preventDefault();
      // Tab solo completa el texto (no agrega)
      onChange(items[Math.max(active, 0)].value);
    } else if (e.key === 'Escape' && shown) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className="bible-ac">
      <input
        className="proj-input"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={onKey}
        placeholder={placeholder}
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
      />
      {shown ? (
        <ul className="bible-ac-list" id={listId} role="listbox" ref={listRef}>
          {items.map((s, i) => (
            <li
              key={`${s.kind}-${s.label}`}
              id={`${listId}-${i}`}
              data-i={i}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'on' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => i !== active && setActive(i)}
              onClick={() => pick(s)}
            >
              <span className="bible-ac-top">
                <b>{s.label}</b>
                <span className="bible-ac-kind">{KIND[s.kind]}</span>
                {s.done ? <span className="bible-ac-go">Agregar ↵</span> : null}
              </span>
              {s.detail ? (
                <span className="bible-ac-detail">
                  {s.terms ? highlight(s.detail, s.terms).map(([t, hl], k) => (hl ? <mark key={k}>{t}</mark> : <span key={k}>{t}</span>)) : s.detail}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {loading && !items.length ? <p className="bible-ac-hint">Buscando…</p> : null}
      {!loading && open && value.trim().length >= 3 && !items.length ? <p className="bible-ac-hint">Sin sugerencias. Prueba con una cita («Juan 3:16») o con otras palabras.</p> : null}
    </div>
  );
}
