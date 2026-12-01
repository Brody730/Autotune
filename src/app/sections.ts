import { useEffect, useState } from 'react';

/**
 * Secciones de la app y navegación por la dirección (`#/escenario`, `#/pistas`…).
 * Con `#/` cada sección tiene su propio enlace (se puede guardar en favoritos)
 * y funciona igual en Vercel, en la app instalada (PWA) y sin servidor.
 */

export type SectionId =
  | 'inicio'
  | 'escenario'
  | 'proyeccion'
  | 'repertorio'
  | 'himnario'
  | 'biblia'
  | 'servicios'
  | 'pistas'
  | 'banda'
  | 'practica'
  | 'grabaciones'
  | 'cuenta'
  | 'ayuda';

export type GroupId = 'inicio' | 'preparar' | 'envivo' | 'ensayar' | 'sistema';

export interface SectionDef {
  id: SectionId;
  label: string;
  icon: string;
  group: GroupId;
}

export const SECTIONS: SectionDef[] = [
  { id: 'inicio', label: 'Inicio', icon: '🏠', group: 'inicio' },
  { id: 'repertorio', label: 'Repertorio', icon: '🎵', group: 'preparar' },
  { id: 'himnario', label: 'Himnario', icon: '📖', group: 'preparar' },
  { id: 'biblia', label: 'Biblia', icon: '📜', group: 'preparar' },
  { id: 'servicios', label: 'Servicios', icon: '⛪', group: 'preparar' },
  { id: 'pistas', label: 'Pistas', icon: '🎚', group: 'preparar' },
  { id: 'escenario', label: 'Escenario', icon: '🎤', group: 'envivo' },
  { id: 'proyeccion', label: 'Proyección', icon: '📽', group: 'envivo' },
  { id: 'banda', label: 'Banda y JAM', icon: '👥', group: 'envivo' },
  { id: 'practica', label: 'Práctica', icon: '🎮', group: 'ensayar' },
  { id: 'grabaciones', label: 'Grabaciones', icon: '⏺', group: 'ensayar' },
  { id: 'cuenta', label: 'Cuenta y ajustes', icon: '👤', group: 'sistema' },
  { id: 'ayuda', label: 'Ayuda', icon: '❔', group: 'sistema' },
];

export const GROUPS: { id: GroupId; label: string | null }[] = [
  { id: 'inicio', label: null },
  { id: 'preparar', label: 'Preparar' },
  { id: 'envivo', label: 'En vivo' },
  { id: 'ensayar', label: 'Ensayar' },
  { id: 'sistema', label: null },
];

export const sectionById = (id: SectionId) => SECTIONS.find((s) => s.id === id)!;

const isSection = (s: string): s is SectionId => SECTIONS.some((x) => x.id === s);

/** Sección inicial: la de la dirección, o la de los enlaces viejos (`?vista=himnario`). */
function fromLocation(): SectionId {
  const h = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  if (isSection(h)) return h;
  if (new URLSearchParams(location.search).get('vista') === 'himnario') return 'himnario';
  return 'inicio';
}

let current: SectionId = fromLocation();
const listeners = new Set<(s: SectionId) => void>();

function emit(s: SectionId) {
  if (s === current) return;
  current = s;
  listeners.forEach((l) => l(s));
}

window.addEventListener('hashchange', () => emit(fromLocation()));

/** Ir a una sección (queda en el historial: el botón «atrás» regresa). */
export function go(s: SectionId) {
  if (location.hash !== `#/${s}`) location.hash = `/${s}`;
  emit(s);
}

export function currentSection(): SectionId {
  return current;
}

export function useSection(): SectionId {
  const [s, setS] = useState(current);
  useEffect(() => {
    listeners.add(setS);
    setS(current);
    return () => {
      listeners.delete(setS);
    };
  }, []);
  return s;
}
