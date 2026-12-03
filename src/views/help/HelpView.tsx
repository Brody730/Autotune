import { go, SECTIONS } from '../../app/sections';
import { GuideBody } from '../../help/HelpDrawer';
import { FAQ, GUIDES } from '../../help/guides';
import { openFeedback } from '../Feedback';

/** ❔ Ayuda: las guías de todas las secciones en un solo lugar + preguntas frecuentes. */
export function HelpView({ onTour }: { onTour(): void }) {
  return (
    <div className="help-page">
      <div className="help-actions">
        <button className="cta" onClick={onTour}>
          ▶ Ver el recorrido de bienvenida
        </button>
        <button className="ctl" onClick={() => openFeedback('error')}>
          🐞 Reportar un error
        </button>
        <button className="ctl" onClick={() => openFeedback('mejora')}>
          💡 Proponer una mejora
        </button>
      </div>

      <h2>Guías por sección</h2>
      {SECTIONS.filter((s) => s.id !== 'ayuda').map((s) => (
        <details key={s.id} className="help-item">
          <summary>
            <span aria-hidden>{s.icon}</span>
            <b>{s.label}</b>
            <span className="muted-text">{GUIDES[s.id].summary}</span>
          </summary>
          <GuideBody guide={GUIDES[s.id]} />
          {s.id !== 'inicio' ? (
            <button className="ctl small" onClick={() => go(s.id)}>
              Abrir {s.label} →
            </button>
          ) : null}
        </details>
      ))}

      <h2>Preguntas frecuentes</h2>
      {FAQ.map((f) => (
        <details key={f.q} className="help-item faq">
          <summary>
            <b>{f.q}</b>
          </summary>
          <p>{f.a}</p>
        </details>
      ))}
    </div>
  );
}
