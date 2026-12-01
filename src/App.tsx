import { Shell } from './app/Shell';
import { LiveProvider } from './live/LiveProvider';
import { OutputWindow } from './views/projection/OutputWindow';

/**
 * La app se divide en:
 * - `LiveProvider` (src/live): micrófono, tonalidad, canción, grabación y JAM.
 *   Sigue funcionando aunque se cambie de sección.
 * - `Shell` (src/app): menú por secciones, Inicio, Ayuda y cada sección.
 */
export default function App() {
  // Pantalla del proyector (otra ventana): solo la diapositiva, sin menú ni micrófono
  if (location.hash.startsWith('#/salida')) return <OutputWindow />;
  return (
    <LiveProvider>
      <Shell />
    </LiveProvider>
  );
}
