import { useEffect } from 'react';
import { SectionId, sectionById } from '../app/sections';
import { Guide, GUIDES } from './guides';

/** Contenido de una guía (se usa en el panel «Cómo se usa» y en la página de Ayuda). */
export function GuideBody({ guide }: { guide: Guide }) {
  return (
    <div className="guide">
      <p className="guide-what">{guide.what}</p>
      {guide.needs ? <p className="guide-needs">ℹ {guide.needs}</p> : null}
      {guide.steps.length ? (
        <>
          <h3>Paso a paso</h3>
          <ol className="guide-steps">
            {guide.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </>
      ) : null}
      {guide.tips?.length ? (
        <>
          <h3>Consejos</h3>
          <ul className="guide-tips">
            {guide.tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </>
      ) : null}
      {guide.problems?.length ? (
        <>
          <h3>Si algo no funciona</h3>
          {guide.problems.map((p) => (
            <details key={p.q} className="guide-problem">
              <summary>{p.q}</summary>
              <p>{p.a}</p>
            </details>
          ))}
        </>
      ) : null}
    </div>
  );
}

/** Panel lateral «Cómo se usa» de una sección. */
export function HelpDrawer({ section, onClose, extra }: { section: SectionId; onClose(): void; extra?: React.ReactNode }) {
  const def = sectionById(section);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="drawer-wrap" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-label={`Cómo se usa: ${def.label}`} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <span className="drawer-icon" aria-hidden>
            {def.icon}
          </span>
          <div>
            <small>Cómo se usa</small>
            <h2>{def.label}</h2>
          </div>
          <button className="ctl icon" onClick={onClose} aria-label="Cerrar" autoFocus>
            ✕
          </button>
        </div>
        <GuideBody guide={GUIDES[section]} />
        {extra}
      </aside>
    </div>
  );
}
