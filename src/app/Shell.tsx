import { lazy, ReactNode, Suspense, useEffect, useState } from 'react';
import { roleById } from '../band/roles';
import { GUIDES } from '../help/guides';
import { HymnalPanel } from '../hymnal/HymnalPanel';
import { Hymn } from '../hymnal/model';
import { songSlides, uid } from '../projection/model';
import { proj } from '../projection/store';
import { completeLogin as completeSpotifyLogin } from '../spotify/spotify';
import { DONATE_URL, showDonations } from '../lib/config';
import { FeedbackHost, openFeedback } from '../views/Feedback';
import { fmtDuration } from '../lib/recordings';
import { useLive, useLiveStatus } from '../live/LiveProvider';
import { MicSelect, NotationToggle } from '../live/controls';
import { AccountPanel } from '../views/AccountPanel';
import { BandPanel } from '../views/band/BandPanel';
import { JamView } from '../views/band/JamView';
import { HelpView } from '../views/help/HelpView';
import { HomeView } from '../views/home/HomeView';
import { LibraryPanel } from '../views/LibraryPanel';
import { PanelEmbed } from '../views/panelEmbed';
import { StageView } from '../views/stage/StageView';
import { Tour, tourPending } from '../views/Tour';
import { HelpButton } from './HelpButton';
import { GROUPS, go, SectionId, sectionById, SECTIONS, useSection } from './sections';

// Las secciones pesadas se cargan solo cuando se abren (la app arranca más rápido)
const PracticePanel = lazy(() => import('../views/practice/PracticePanel').then((m) => ({ default: m.PracticePanel })));
const StemsPanel = lazy(() => import('../views/stems/StemsPanel').then((m) => ({ default: m.StemsPanel })));
const BiblePanel = lazy(() => import('../views/bible/BiblePanel'));
const ProjectionPanel = lazy(() => import('../views/projection/ProjectionPanel'));

const toHome = () => go('inicio');

/** Himnario → Proyección: agrega el himno al orden (con el coro después de cada estrofa). */
const projectHymn = (h: Hymn) => {
  proj.addItem({
    id: uid(),
    type: 'hymn',
    title: `${h.num}. ${h.title}`,
    subtitle: 'Himnos de Gloria y Triunfo',
    slides: songSlides(h.text, proj.get().linesPerSlide),
    source: h.text,
  });
  go('proyeccion');
};

/**
 * Armazón de la app: menú por secciones (a la izquierda en la compu, abajo
 * en el celular), encabezado de cada sección con su «Cómo se usa» y el
 * contenido. Lo que tiene que seguir vivo al cambiar de sección (micrófono,
 * JAM, grabación) está en `LiveProvider`, por encima de todo esto.
 */
export function Shell() {
  const section = useSection();
  const s = useLiveStatus();
  const [tour, setTour] = useState(() => tourPending() && !new URLSearchParams(location.search).get('unirse'));
  const [more, setMore] = useState(false);
  const [practiceSong, setPracticeSong] = useState<string | null>(null);

  // «🎮 Practicar» desde la bóveda
  useEffect(() => {
    const h = (e: Event) => {
      setPracticeSong((e as CustomEvent<string>).detail);
      go('practica');
    };
    window.addEventListener('lsa:practice', h);
    return () => window.removeEventListener('lsa:practice', h);
  }, []);

  // Regreso de Spotify (?code=…&state=…): terminar de conectar y abrir la pestaña de Spotify
  const [spotify, setSpotify] = useState<{ n: number; notice?: string }>({ n: 0 });
  useEffect(() => {
    void completeSpotifyLogin().then((r) => {
      if (r === null) return;
      try {
        localStorage.setItem('lsa.libtab', 'spotify');
      } catch {
        /* noop */
      }
      setSpotify((x) => ({ n: x.n + 1, notice: r }));
      go('repertorio');
    });
  }, []);

  // Enlace de invitación (?unirse=CODIGO): abrir la banda (o la cuenta, si falta iniciar sesión)
  useEffect(() => {
    if (new URLSearchParams(location.search).get('unirse')) go(s.loggedIn ? 'banda' : 'cuenta');
  }, [s.loggedIn]);

  // Al cambiar de sección: cerrar el menú del celular y volver arriba
  useEffect(() => {
    setMore(false);
    document.querySelector('.app-main')?.scrollTo({ top: 0 });
  }, [section]);

  let content: ReactNode;
  let actions: ReactNode = null;
  switch (section) {
    case 'inicio':
      content = <HomeView />;
      break;
    case 'repertorio':
      content = (
        <LibraryPanel key={`repertorio-${spotify.n}`} notation={s.notation} onClose={toHome} tabs={['songs', 'medleys', 'spotify']} spotifyNotice={spotify.notice} />
      );
      break;
    case 'grabaciones':
      content = <LibraryPanel key="grabaciones" notation={s.notation} onClose={toHome} tabs={['recordings']} />;
      break;
    case 'himnario':
      content = <HymnalPanel onClose={toHome} onStage={s.sendHymnToStage} onProject={projectHymn} />;
      break;
    case 'biblia':
      content = <BiblePanel />;
      break;
    case 'proyeccion':
      content = <ProjectionPanel />;
      break;
    case 'servicios':
    case 'banda':
      content = (
        <BandPanel
          key={section}
          mode={section === 'servicios' ? 'services' : 'band'}
          notation={s.notation}
          loggedIn={s.loggedIn}
          onClose={toHome}
          onLogin={() => go('cuenta')}
          onHostJam={s.hostJam}
          onJoinJam={s.joinJam}
        />
      );
      break;
    case 'pistas':
      content = <StemsSection />;
      break;
    case 'practica':
      content = <PracticeSection initialSongKey={practiceSong} />;
      actions = <MicSelect />;
      break;
    case 'cuenta':
      content = <AccountSection />;
      actions = <NotationToggle />;
      break;
    case 'ayuda':
      content = <HelpView onTour={() => (go('inicio'), setTour(true))} />;
      break;
    default:
      content = null;
  }

  return (
    <div className="app">
      <nav className="sidenav" aria-label="Secciones">
        <button className="sidenav-brand" onClick={() => go('inicio')}>
          <span className={`onair ${s.micStatus === 'active' ? 'on' : ''}`}>ON AIR</span>
          <span className="brand-name">
            Live Stage Assistant
            <small>Para ministerios de alabanza</small>
          </span>
        </button>
        <NavList current={section} />
      </nav>

      <div className="app-main">
        {section === 'escenario' ? (
          <StageView />
        ) : (
          <SectionPage section={section} actions={actions}>
            <Suspense fallback={<div className="empty">Cargando…</div>}>{content}</Suspense>
          </SectionPage>
        )}
      </div>

      <nav className="bottomnav" aria-label="Secciones principales">
        {(['inicio', 'repertorio', 'escenario', 'himnario'] as SectionId[]).map((id) => {
          const d = sectionById(id);
          return (
            <button key={id} className={section === id && !more ? 'on' : ''} onClick={() => go(id)}>
              <span aria-hidden>{d.icon}</span>
              {d.label}
            </button>
          );
        })}
        <button className={more ? 'on' : ''} onClick={() => setMore((m) => !m)} aria-expanded={more}>
          <span aria-hidden>☰</span>
          Más
        </button>
      </nav>
      {more ? (
        <div className="more-wrap" onClick={() => setMore(false)}>
          <div className="more-sheet" onClick={(e) => e.stopPropagation()}>
            <NavList current={section} />
          </div>
        </div>
      ) : null}

      {s.jamMode === 'listen' ? <JamListen /> : null}
      {tour ? <Tour onClose={() => setTour(false)} /> : null}
      <ToastView />
      <FeedbackHost />
    </div>
  );
}

/** Lista de secciones agrupadas (menú lateral y menú «Más» del celular). */
function NavList({ current }: { current: SectionId }) {
  const s = useLiveStatus();
  return (
    <div className="navlist">
      {GROUPS.map((g) => (
        <div key={g.id} className="nav-group" data-tour={`grp-${g.id}`}>
          {g.label ? <div className="nav-label">{g.label}</div> : <div className="nav-sep" />}
          {SECTIONS.filter((x) => x.group === g.id).map((x) => (
            <button
              key={x.id}
              className={`nav-item ${current === x.id ? 'on' : ''}`}
              onClick={() => go(x.id)}
              data-tour={`nav-${x.id}`}
              aria-current={current === x.id ? 'page' : undefined}
            >
              <span className="nav-icon" aria-hidden>
                {x.icon}
              </span>
              <span className="nav-text">{x.label}</span>
              {x.id === 'escenario' && s.recording ? <RecBadge t0={s.recording.t0} /> : null}
              {x.id === 'escenario' && !s.recording && s.micStatus === 'active' ? <span className="nav-badge live">en vivo</span> : null}
              {x.id === 'banda' && s.jamMode === 'host' ? <span className="nav-badge amber">JAM · {s.jamPeers}</span> : null}
              {x.id === 'cuenta' && s.userLabel ? (
                <span className="avatar sm" aria-hidden>
                  {s.userLabel.slice(0, 1).toUpperCase()}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ))}
      <div className="nav-group nav-extra">
        <button className="nav-item" onClick={() => openFeedback()}>
          <span className="nav-icon" aria-hidden>
            💬
          </span>
          <span className="nav-text">Enviar comentarios</span>
        </button>
        {showDonations ? (
          <a className="nav-item nav-support" href={DONATE_URL} target="_blank" rel="noreferrer">
            <span className="nav-icon" aria-hidden>
              ❤
            </span>
            <span className="nav-text">Apoyar el proyecto</span>
          </a>
        ) : null}
      </div>
    </div>
  );
}

function RecBadge({ t0 }: { t0: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  return <span className="nav-badge rec">● {fmtDuration((Date.now() - t0) / 1000)}</span>;
}

/** Encabezado de una sección (título, para qué sirve y «Cómo se usa») + contenido. */
function SectionPage({ section, actions, children }: { section: SectionId; actions?: ReactNode; children: ReactNode }) {
  const def = sectionById(section);
  return (
    <div className={`section sec-${section}`}>
      <header className="sec-head">
        <span className="sec-icon" aria-hidden>
          {def.icon}
        </span>
        <div className="sec-title">
          <h1>{def.label}</h1>
          <p>{GUIDES[section].summary}</p>
        </div>
        <div className="sec-actions">
          {actions}
          {section !== 'ayuda' ? <HelpButton section={section} /> : null}
        </div>
      </header>
      <PanelEmbed.Provider value={true}>{children}</PanelEmbed.Provider>
    </div>
  );
}

// ── Secciones que necesitan la nota en vivo (se actualizan con cada nota) ──

function StemsSection() {
  const L = useLive();
  return <StemsPanel notation={L.notation} liveMidi={L.live ? L.midi : null} onClose={toHome} />;
}

function AccountSection() {
  const L = useLive();
  return <AccountPanel notation={L.notation} liveMidi={L.live ? L.midi : null} onClose={toHome} onNeedMic={L.ensureMic} />;
}

function PracticeSection({ initialSongKey }: { initialSongKey: string | null }) {
  const s = useLiveStatus();
  const { ensureMic } = s;
  // La práctica escucha el instrumento por el mismo micrófono/interfaz
  useEffect(() => ensureMic(), [ensureMic]);
  return <PracticePanel key={initialSongKey ?? ''} notation={s.notation} getStream={s.getStream} initialSongKey={initialSongKey} onClose={toHome} />;
}

/** Pantalla de cada integrante en la JAM (encima de todo). */
function JamListen() {
  const L = useLive();
  return (
    <div className="jam-wrap">
      <JamView
        state={L.jam.state}
        cue={L.jam.cue}
        peers={L.jam.peers}
        connected={L.jam.connected}
        role={L.effectiveRole}
        setRole={L.setJamRole}
        onCue={L.jam.sendCue}
        canCue={roleById(L.effectiveRole).id === 'director'}
        onClose={L.endJam}
      />
    </div>
  );
}

function ToastView() {
  const { toast, setToast } = useLiveStatus();
  if (!toast) return null;
  return (
    <div className="toast" role="status">
      <span>{toast.text}</span>
      {toast.recordings ? (
        <button
          className="ctl small"
          onClick={() => {
            go('grabaciones');
            setToast(null);
          }}
        >
          Ver
        </button>
      ) : null}
      {toast.donate ? (
        <span className="toast-donate">
          ¿Te sirvió? La app es gratis;{' '}
          <a href={DONATE_URL} target="_blank" rel="noreferrer">
            apoya con un café ❤
          </a>
        </span>
      ) : null}
      <button className="toast-x" onClick={() => setToast(null)} aria-label="Cerrar">
        ✕
      </button>
    </div>
  );
}
