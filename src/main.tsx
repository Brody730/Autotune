import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './app/shell.css';
import { installExternalLinks } from './platform/desktop';

installExternalLinks();

ReactDOM.createRoot(document.getElementById('root')!).render(<App />);
