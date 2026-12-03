import { sectionNames } from '../../projection/sections';
import { proj, useProj } from '../../projection/store';

/**
 * «🔁 Repetir»: el director pide repetir el coro, el puente… y al terminar
 * la parte que está sonando se regresa a esa parte (con la pista, la pista
 * también regresa justo a tiempo). Se puede pedir aquí o desde el celular.
 */
export function RepeatControls() {
  const live = useProj((s) => s.live);
  const items = useProj((s) => s.items);
  const repeat = useProj((s) => s.repeat);
  const item = live ? items.find((i) => i.id === live.itemId) : undefined;
  if (!item || (item.type !== 'song' && item.type !== 'hymn') || item.slides.length < 2) return null;
  const names = sectionNames(item.slides);

  return (
    <div className="proj-repeat">
      <span className="eyebrow">🔁 Repetir</span>
      {repeat ? (
        <div className="proj-repeat-plan" role="status">
          <span>
            Al terminar <b>«{repeat.after}»</b> → otra vez <b>«{repeat.name}»</b>
          </span>
          <button className="ctl small" onClick={proj.cancelRepeat} title="Ya no repetir">
            ✕ Cancelar
          </button>
        </div>
      ) : null}
      <div className="proj-repeat-btns">
        <button className="ctl small" onClick={() => proj.queueRepeat(null)} title="Repetir la parte que está sonando (R)">
          ↺ Esta parte
        </button>
        {names.map((n) => (
          <button key={n} className={`ctl small ${repeat?.name === n ? 'active' : ''}`} onClick={() => proj.queueRepeat(n)}>
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}
