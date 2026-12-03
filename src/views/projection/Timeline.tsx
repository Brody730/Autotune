import { useEffect, useMemo, useState } from 'react';
import { ProjItem } from '../../projection/model';
import { proj, useProj } from '../../projection/store';
import { endService, nextPart, nextPartId, startService } from '../../projection/service';
import { clockAt, fmtDuration, layout, minutesOf, minutesSinceStart, MOMENTS, momentIcon, newMoment, pace, Row, TEMPLATE } from '../../projection/timeline';

/**
 * 🕒 Línea del tiempo del culto (en Proyección): a qué hora va cada canto,
 * momento (ofrenda, oración, prédica…) o bloque («Alabanza, 30 min»), editable
 * ahí mismo, y una barra arriba que marca la hora y si vamos atrasados.
 */

const TYPE_ICON: Record<ProjItem['type'], string> = { song: '🎵', hymn: '📖', bible: '📜', text: '📢', moment: '📌' };
const iconOf = (it: ProjItem) => (it.type === 'moment' ? momentIcon(it.title) : TYPE_ICON[it.type]);

/** Minutos desde el inicio, actualizados cada 15 s. */
function useNow(startTime: string): number {
  const [now, setNow] = useState(() => minutesSinceStart(startTime));
  useEffect(() => {
    setNow(minutesSinceStart(startTime));
    const id = window.setInterval(() => setNow(minutesSinceStart(startTime)), 15000);
    return () => window.clearInterval(id);
  }, [startTime]);
  return now;
}

/** Parte en la que vamos: la que se eligió con ⏭ o la última que se puso en vivo. */
const useCurrent = () => useProj((s) => s.cursor ?? s.live?.itemId ?? null);

function PaceChip({ rows, now }: { rows: Row[]; now: number }) {
  const current = useCurrent();
  const p = pace(rows, current, now);
  if (!p) return null;
  if (p.kind === 'late') return <span className="tl-pace late">⏱ Vamos {p.minutes} min atrasados</span>;
  if (p.kind === 'early') return <span className="tl-pace early">⏱ Vamos {p.minutes} min adelantados</span>;
  return <span className="tl-pace ok">✓ A tiempo</span>;
}

/** Barra compacta arriba de la Proyección: cada parte del culto a lo ancho, con la hora actual. */
export function TimelineBar({ onOpen }: { onOpen(): void }) {
  const items = useProj((s) => s.items);
  const startTime = useProj((s) => s.startTime);
  const current = useCurrent();
  const selected = useProj((s) => s.selected);
  const run = useProj((s) => s.run);
  const { rows, total } = useMemo(() => layout(items), [items]);
  const now = useNow(startTime);
  if (!items.length || total <= 0) return null;
  const nextId = run ? nextPartId() : null;
  const next = nextId ? items.find((i) => i.id === nextId) : null;
  const top = rows.filter((r) => r.depth === 0);
  const nowPct = now >= 0 && now <= total ? (now / total) * 100 : null;

  return (
    <div className="tl-bar">
      <div className="tl-bar-head">
        {run ? (
          <>
            <button className="cta small-cta" onClick={() => void nextPart()} disabled={!next} title="Pasar a la siguiente parte del culto (N)">
              {next ? `⏭ Siguiente: ${next.title}` : '🏁 Es la última parte'}
            </button>
            <Elapsed since={run.startedAt} />
            <button className="ctl small" onClick={() => confirm('¿Terminar el culto? La pantalla queda con el logo.') && void endService()}>
              ⏹ Terminar
            </button>
          </>
        ) : (
          <button className="cta small-cta" onClick={() => void startService()} title="La línea del tiempo arranca ahora y se pone la primera parte">
            ▶ Iniciar culto
          </button>
        )}
        <button className="ctl small" onClick={onOpen} title="Ver y editar la línea del tiempo">
          🕒 {startTime} – {clockAt(startTime, total)} · {fmtDuration(total)}
        </button>
        <PaceChip rows={rows} now={now} />
        {run && run.planned !== startTime ? <LateStart planned={run.planned} started={startTime} /> : null}
        {!run && now < 0 && now > -180 ? <span className="muted-text">Empieza en {fmtDuration(-now)}</span> : null}
      </div>
      <div className="tl-track" role="list">
        {top.map((r) => {
          const kids = r.children ? rows.filter((x) => r.children!.includes(x.item.id)) : [];
          const on = current === r.item.id || kids.some((k) => k.item.id === current);
          return (
            <div
              key={r.item.id}
              role="listitem"
              className={`tl-seg t-${r.item.type} ${r.item.block ? 'block' : ''} ${on ? 'live' : ''} ${selected === r.item.id ? 'sel' : ''}`}
              style={{ flexGrow: Math.max(r.end - r.start, 0.5) }}
              title={`${clockAt(startTime, r.start)} · ${r.item.title} (${fmtDuration(r.end - r.start)})`}
              onClick={() => proj.select(r.item.id)}
            >
              <span className="tl-seg-label">
                {iconOf(r.item)} {r.item.title}
              </span>
              {kids.length ? (
                <span className="tl-kids">
                  {kids.map((k) => (
                    <span
                      key={k.item.id}
                      className={`tl-kid ${current === k.item.id ? 'live' : ''}`}
                      style={{ flexGrow: Math.max(k.end - k.start, 0.3) }}
                      title={`${clockAt(startTime, k.start)} · ${k.item.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        proj.select(k.item.id);
                      }}
                    />
                  ))}
                  {r.planned! > r.used! ? <span className="tl-kid empty" style={{ flexGrow: r.planned! - r.used! }} /> : null}
                </span>
              ) : null}
            </div>
          );
        })}
        {nowPct !== null ? <span className="tl-now" style={{ left: `${nowPct}%` }} title={`Ahora (${clockAt(startTime, now)})`} /> : null}
      </div>
    </div>
  );
}

/** ⏱ Tiempo desde que se inició el culto. */
function Elapsed({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return <span className="tl-elapsed">⏱ {h ? `${h}:${String(m).padStart(2, '0')}` : m}:{ss}</span>;
}

/** «Empezó 7 min tarde» (comparado con la hora planeada). */
function LateStart({ planned, started }: { planned: string; started: string }) {
  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  const d = toMin(started) - toMin(planned);
  if (Math.abs(d) < 1 || Math.abs(d) > 300) return null;
  return <span className="muted-text">Empezó {Math.abs(d)} min {d > 0 ? 'tarde' : 'antes'} (estaba a las {planned})</span>;
}

/** Editor completo: hora, título, minutos y notas de cada parte; arrastrar para reordenar. */
export function TimelineEditor({ onSlides, onAdd }: { onSlides(id: string): void; onAdd(what: 'song' | 'bible' | 'text' | 'ppt'): void }) {
  const items = useProj((s) => s.items);
  const startTime = useProj((s) => s.startTime);
  const current = useCurrent();
  const { rows, total } = useMemo(() => layout(items), [items]);
  const now = useNow(startTime);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [custom, setCustom] = useState('');

  const addMoment = (title: string, minutes: number, block = false) => proj.addItem(newMoment(title, minutes, block), false);
  const useTemplate = () => {
    const songs = items.filter((i) => i.type !== 'moment');
    const others = items.filter((i) => i.type === 'moment');
    // Los cantos que ya están en el orden quedan dentro de «Alabanza y adoración»
    const out: ProjItem[] = [];
    for (const t of TEMPLATE) {
      const m = MOMENTS.find((x) => x.title === t)!;
      out.push(newMoment(m.title, m.minutes, m.block));
      if (m.block) out.push(...songs.filter((s) => s.type === 'song' || s.type === 'hymn'));
      if (t === 'Prédica') out.push(...songs.filter((s) => s.type !== 'song' && s.type !== 'hymn'));
    }
    for (const o of others) out.push(o);
    proj.replaceItems(out);
  };

  const drop = (index: number) => {
    if (drag) proj.moveTo(drag, index);
    setDrag(null);
    setOver(null);
  };

  const hasMoments = items.some((i) => i.type === 'moment');
  const nowRow = rows.find((r) => r.depth === 0 && now >= r.start && now < r.end);

  return (
    <section className="tl-editor">
      <div className="tl-editor-head">
        <label className="tl-start">
          Empieza a las
          <input type="time" value={startTime.padStart(5, '0')} onChange={(e) => proj.setStartTime(e.target.value)} />
        </label>
        <span className="tl-total">
          Termina a las <b>{clockAt(startTime, total)}</b> · dura <b>{fmtDuration(total)}</b>
        </span>
        <PaceChip rows={rows} now={now} />
        {nowRow ? <span className="muted-text">Ahora ({clockAt(startTime, now)}) toca: {nowRow.item.title}</span> : null}
      </div>

      <div className="tl-add">
        <span className="eyebrow">Agregar</span>
        {MOMENTS.map((m) => (
          <button key={m.title} className="ctl small" onClick={() => addMoment(m.title, m.minutes, m.block)} title={m.block ? 'Bloque: los cantos que pongas debajo van adentro' : undefined}>
            ＋ {m.icon} {m.title}
          </button>
        ))}
        <form
          className="tl-custom"
          onSubmit={(e) => {
            e.preventDefault();
            if (custom.trim()) addMoment(custom.trim(), 5);
            setCustom('');
          }}
        >
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Otro momento (p. ej. Bautizos)" aria-label="Otro momento" />
          <button className="ctl small" type="submit" disabled={!custom.trim()}>
            ＋
          </button>
        </form>
        <span className="tl-add-sep" />
        <button className="ctl small" onClick={() => onAdd('song')}>
          ＋ 🎵 Canto / himno
        </button>
        <button className="ctl small" onClick={() => onAdd('bible')}>
          ＋ 📜 Biblia
        </button>
        <button className="ctl small" onClick={() => onAdd('text')}>
          ＋ 📢 Aviso
        </button>
        <button className="ctl small" onClick={() => onAdd('ppt')}>
          ＋ 📊 PowerPoint
        </button>
      </div>

      {!hasMoments ? (
        <div className="tl-template">
          <p>
            Arma el culto completo: <b>Bienvenida · Alabanza y adoración (30 min) · Oración · Ofrenda · Anuncios · Prédica · Despedida</b>.
            {items.length ? ' Los cantos que ya tienes quedan dentro de la alabanza.' : ''}
          </p>
          <button className="cta" onClick={useTemplate}>
            📋 Usar la plantilla de culto
          </button>
        </div>
      ) : null}

      {rows.length ? (
        <ol className="tl-rows" onDragOver={(e) => e.preventDefault()}>
          {rows.map((r, index) => {
            const it = r.item;
            const isLive = current === it.id;
            const past = now >= r.end && now - r.end < 600;
            return (
              <li
                key={it.id}
                className={`tl-row t-${it.type} ${r.depth ? 'inner' : ''} ${it.block ? 'block' : ''} ${isLive ? 'live' : ''} ${past ? 'past' : ''} ${over === index ? 'over' : ''} ${drag === it.id ? 'dragging' : ''}`}
                draggable
                onDragStart={(e) => {
                  setDrag(it.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (drag) setOver(index);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  drop(index);
                }}
                onDragEnd={() => {
                  setDrag(null);
                  setOver(null);
                }}
              >
                <span className="tl-grip" aria-hidden title="Arrastra para mover">
                  ⠿
                </span>
                <span className="tl-time">{clockAt(startTime, r.start)}</span>
                <span className="tl-icon" aria-hidden>
                  {iconOf(it)}
                </span>
                <div className="tl-main">
                  <input
                    className="tl-title"
                    value={it.title}
                    onChange={(e) => proj.updateItem(it.id, { title: e.target.value })}
                    aria-label="Título"
                  />
                  <input
                    className="tl-note"
                    value={it.note ?? ''}
                    onChange={(e) => proj.updateItem(it.id, { note: e.target.value || undefined })}
                    placeholder={it.type === 'moment' ? 'Quién lo dirige / notas' : 'Notas (quién canta, tono…)'}
                    aria-label="Notas"
                  />
                  {it.block ? (
                    <span className={`tl-fill ${r.used! > r.planned! ? 'over' : ''}`}>
                      <span className="tl-fill-bar">
                        <span style={{ width: `${Math.min(100, (r.used! / Math.max(r.planned!, 1)) * 100)}%` }} />
                      </span>
                      {r.children!.length} canto{r.children!.length === 1 ? '' : 's'} · {fmtDuration(r.used!)} de {fmtDuration(r.planned!)}
                      {r.used! > r.planned! ? ` · se pasa ${fmtDuration(r.used! - r.planned!)}` : r.used! < r.planned! ? ` · caben ${fmtDuration(r.planned! - r.used!)} más` : ' · justo'}
                    </span>
                  ) : null}
                </div>
                <label className="tl-min" title="Minutos">
                  <input
                    type="number"
                    min={0}
                    max={300}
                    value={it.minutes ?? minutesOf(it)}
                    onChange={(e) => proj.updateItem(it.id, { minutes: Math.max(0, Math.min(300, Number(e.target.value) || 0)) })}
                    aria-label="Minutos"
                  />
                  min
                </label>
                <span className="tl-btns">
                  <button className="ctl small" onClick={() => proj.moveItem(it.id, -1)} disabled={index === 0} aria-label="Subir">
                    ↑
                  </button>
                  <button className="ctl small" onClick={() => proj.moveItem(it.id, 1)} disabled={index === rows.length - 1} aria-label="Bajar">
                    ↓
                  </button>
                  {it.type === 'moment' ? (
                    <button
                      className={`ctl small ${it.block ? 'active' : ''}`}
                      onClick={() => proj.updateItem(it.id, { block: !it.block || undefined })}
                      title="Bloque: los cantos que siguen van adentro de este tiempo"
                    >
                      ▤ Bloque
                    </button>
                  ) : null}
                  {it.slides.length || it.type !== 'moment' ? (
                    <button className="ctl small" onClick={() => onSlides(it.id)} title="Ver sus diapositivas">
                      📽
                    </button>
                  ) : null}
                  <button className="ctl small" onClick={() => proj.removeItem(it.id)} aria-label="Quitar">
                    ✕
                  </button>
                </span>
              </li>
            );
          })}
          <li
            className={`tl-row tl-end ${over === rows.length ? 'over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              if (drag) setOver(rows.length);
            }}
            onDrop={(e) => {
              e.preventDefault();
              drop(rows.length);
            }}
          >
            <span className="tl-grip" />
            <span className="tl-time">{clockAt(startTime, total)}</span>
            <span className="tl-icon" aria-hidden>
              🏁
            </span>
            <span className="muted-text">Fin del culto</span>
          </li>
        </ol>
      ) : (
        <p className="muted-text">Todavía no hay nada. Agrega momentos y cantos, o usa la plantilla.</p>
      )}
      <p className="muted-text small-note">
        Arrastra (⠿) o usa ↑ ↓ para cambiar el orden. Los cantos que quedan debajo de un bloque (como «Alabanza y adoración») van dentro de su tiempo. Los momentos sin diapositivas no se proyectan: al pasar con → se saltan.
      </p>
    </section>
  );
}
