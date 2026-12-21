// Langue de l'interface (EVO-070) : en premier, pour que les formats anglais précèdent le chargement de l'application.
import { prepareLocale } from './i18n/boot';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './app/App';
import { watchTheme } from './design/theme';
import { captureInstallPrompt } from './features/install/install';
import './styles.css';
import './design/app-touch.css';

const root = document.getElementById('root');
if (!root) throw new Error('Le point de montage de LinguaKarl est introuvable.');

// Thème clair ou sombre (EVO-075) : déjà posé par index.html, suivi ici (réglage de l'appareil, autres onglets).
watchTheme();

// Application installable sur Android et iPhone : l'invite d'installation du navigateur peut arriver avant le rendu.
captureInstallPrompt();

// Service worker de la version construite seulement, jamais pendant le développement ni les tests (pages toujours relues
// au réseau, fichiers hachés gardés, page hors connexion).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}

void prepareLocale().finally(() => {
  createRoot(root).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  );
});
