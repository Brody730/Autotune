import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
// Letras del estilo «Galería» (Jóvenes) para la Proyección: van dentro de la app (sin internet)
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './app/shell.css';
import { installExternalLinks } from './platform/desktop';

installExternalLinks();

ReactDOM.createRoot(document.getElementById('root')!).render(<App />);
