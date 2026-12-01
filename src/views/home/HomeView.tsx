import { useMemo, useState } from 'react';
import { GROUPS, go, SectionId, SECTIONS } from '../../app/sections';
import { useBand } from '../../band/bandStore';
import { HelpDrawer } from '../../help/HelpDrawer';
import { GUIDES } from '../../help/guides';
import { useLiveStatus } from '../../live/LiveProvider';

const KIND: Record<string, string> = { servicio: 'Servicio', ensayo: 'Ensayo', evento: 'Evento' };

/** Lo que viene en las siguientes fases (para que se vea hacia dónde va la app). */
const SOON = [
  { icon: '📜', label: 'Biblia', text: 'Importar versiones en XML (OSIS, Zefania, OpenSong) y buscar pasajes.' },
  { icon: '📽', label: 'Proyección', text: 'Letras y versículos en el proyector, con diapositivas que tú editas.' },
  { icon: '🎼', label: 'Letra sincronizada', text: 'Marcas tipo karaoke en las pistas y exportar el multitrack completo.' },
  { icon: '💻', label: 'App para la compu', text: 'Versión de escritorio con Rust (Windows y Mac), en análisis.' },
];

function fmtDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** 🏠 Inicio: qué hay en la app, para qué sirve cada sección y el próximo servicio. */
export function HomeView() {
  const s = useLiveStatus();
  const events = useBand((b) => b.events);
  const vault = useBand((b) => b.songs);
  const [help, setHelp] = useState<SectionId | null>(null);

  const next = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return [...events].filter((e) => !e.deleted && e.event_date >= today).sort((a, b) => a.event_date.localeCompare(b.event_date))[0] ?? null;
  }, [events]);

  const name = s.userLabel.split(/[\s@]/)[0];
  const active: string[] = [];
  if (s.micStatus === 'active') active.push('🎤 Micrófono escuchando');
  if (s.songTitle) active.push(`🎵 ${s.songTitle}`);
  if (s.recording) active.push('⏺ Grabando');
  if (s.jamMode === 'host') active.push(`👥 Dirigiendo la JAM (${s.jamPeers})`);

  return (
    <div className="home">
      <section className="home-hero">
        <div>
          <p className="eyebrow">Live Stage Assistant</p>
          <h1>{name ? `Hola, ${name}` : 'Bienvenido'}</h1>
          <p className="home-sub">¿Qué vas a hacer hoy? Elige una sección; cada una tiene su botón «Cómo se usa».</p>
        </div>
        <div className="home-quick">
          <button className="cta" onClick={() => go('escenario')}>
            🎤 Ir al escenario
          </button>
          <button className="ctl" onClick={() => go('himnario')}>
            📖 Abrir himnario
          </button>
          <button className="ctl" onClick={() => go('servicios')}>
            ⛪ Preparar un servicio
          </button>
        </div>
      </section>

      {active.length ? (
        <div className="home-status" role="status">
          {active.map((a) => (
            <span key={a}>{a}</span>
          ))}
          <button className="ctl small" onClick={() => go('escenario')}>
            Ver escenario →
          </button>
        </div>
      ) : null}

      {next ? (
        <section className="home-next">
          <div>
            <p className="eyebrow">Próximo {KIND[next.kind]?.toLowerCase() ?? 'servicio'}</p>
            <h2>{next.title || KIND[next.kind]}</h2>
            <p className="muted-text">
              {fmtDate(next.event_date)} · {next.items.length} canción{next.items.length === 1 ? '' : 'es'}
            </p>
            {next.items.length ? (
              <ol className="home-setlist">
                {next.items.slice(0, 6).map((it, i) => (
                  <li key={i}>{vault.find((v) => v.id === it.songId)?.title ?? '—'}</li>
                ))}
                {next.items.length > 6 ? <li className="muted-text">y {next.items.length - 6} más…</li> : null}
              </ol>
            ) : null}
          </div>
          <div className="home-next-btns">
            <button className="ctl" onClick={() => go('servicios')}>
              Ver servicio
            </button>
            {next.items.length ? (
              <button className="cta" onClick={() => s.hostJam(next)}>
                🎤 Dirigir JAM con esta lista
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {GROUPS.filter((g) => g.id === 'preparar' || g.id === 'envivo' || g.id === 'ensayar').map((g) => (
        <section key={g.id} className="home-group">
          <h2>{g.label}</h2>
          <div className="home-cards">
            {SECTIONS.filter((x) => x.group === g.id).map((x) => (
              <article key={x.id} className="home-card">
                <button className="home-card-main" onClick={() => go(x.id)}>
                  <span className="home-card-icon" aria-hidden>
                    {x.icon}
                  </span>
                  <b>{x.label}</b>
                  <span>{GUIDES[x.id].summary}</span>
                </button>
                <button className="home-card-help" onClick={() => setHelp(x.id)}>
                  Cómo se usa
                </button>
              </article>
            ))}
          </div>
        </section>
      ))}

      <section className="home-group">
        <h2>En camino</h2>
        <div className="home-cards soon">
          {SOON.map((x) => (
            <article key={x.label} className="home-card soon">
              <div className="home-card-main">
                <span className="home-card-icon" aria-hidden>
                  {x.icon}
                </span>
                <b>
                  {x.label} <span className="badge-soon">Pronto</span>
                </b>
                <span>{x.text}</span>
              </div>
            </article>
          ))}
        </div>
      </section>

      {help ? <HelpDrawer section={help} onClose={() => setHelp(null)} /> : null}
    </div>
  );
}
