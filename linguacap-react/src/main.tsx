import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './app/App';
import { captureInstallPrompt } from './features/install/install';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Le point de montage de LinguaCap est introuvable.');

// Application installable sur Android et iPhone : l'invite d'installation du navigateur peut arriver avant le rendu.
captureInstallPrompt();

// Service worker de la version construite seulement, jamais pendant le développement ni les tests (pages toujours relues
// au réseau, fichiers hachés gardés, page hors connexion).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
