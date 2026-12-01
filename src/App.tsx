import { Shell } from './app/Shell';
import { LiveProvider } from './live/LiveProvider';

/**
 * La app se divide en:
 * - `LiveProvider` (src/live): micrófono, tonalidad, canción, grabación y JAM.
 *   Sigue funcionando aunque se cambie de sección.
 * - `Shell` (src/app): menú por secciones, Inicio, Ayuda y cada sección.
 */
export default function App() {
  return (
    <LiveProvider>
      <Shell />
    </LiveProvider>
  );
}
