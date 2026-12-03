import { lazy, Suspense, useEffect, useState } from 'react';
import { Shell } from './app/Shell';
import { LiveProvider } from './live/LiveProvider';
import { OutputWindow } from './views/projection/OutputWindow';

const RemoteControl = lazy(() => import('./views/remote/RemoteControl'));
const isRemote = () => location.hash.startsWith('#/control');

/**
 * La app se divide en:
 * - `LiveProvider` (src/live): micrófono, tonalidad, canción, grabación y JAM.
 *   Sigue funcionando aunque se cambie de sección.
 * - `Shell` (src/app): menú por secciones, Inicio, Ayuda y cada sección.
 */
export default function App() {
  // 📱 Control remoto en el celular: solo el control (se entra y se sale con el enlace)
  const [remote, setRemote] = useState(isRemote);
  useEffect(() => {
    const h = () => setRemote(isRemote());
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  if (remote) {
    return (
      <Suspense fallback={null}>
        <RemoteControl />
      </Suspense>
    );
  }
  // Pantalla del proyector (otra ventana): solo la diapositiva, sin menú ni micrófono
  if (location.hash.startsWith('#/salida')) return <OutputWindow />;
  return (
    <LiveProvider>
      <Shell />
    </LiveProvider>
  );
}
