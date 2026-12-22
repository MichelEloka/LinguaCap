// Langue de l'interface (EVO-070) : en premier, pour que les formats anglais précèdent le chargement de l'application.
import { prepareLocale } from './i18n/boot';
import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App, { preloadRoute } from './app/App';
import { BootReveal } from './app/hydration';
import { watchTheme } from './design/theme';
import { captureInstallPrompt } from './features/install/install';
import { activeLocale } from './i18n/locale';
import './styles.css';
import './design/app-touch.css';

const root = document.getElementById('root');
if (!root) throw new Error('Le point de montage de LinguaKlar est introuvable.');

// Thème clair ou sombre (EVO-075) : déjà posé par index.html, suivi ici (réglage de l'appareil, autres onglets).
watchTheme();

// Application installable sur Android et iPhone : l'invite d'installation du navigateur peut arriver avant le rendu.
captureInstallPrompt();

// Service worker de la version construite seulement, jamais pendant le développement ni les tests (pages toujours relues
// au réseau, fichiers hachés gardés, page hors connexion).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}

// Même arbre que le prérendu (src/prerender/entry-server.tsx), le routeur du navigateur en plus.
const app = (
  <StrictMode>
    <BrowserRouter>
      <BootReveal><App /></BootReveal>
    </BrowserRouter>
  </StrictMode>
);

/**
 * Page publique prérendue (EVO-107) : l'application reprend le HTML écrit à la construction (hydratation), sans le
 * redessiner ni le décaler, une fois l'écran de la page chargé. Elle le redessine entièrement quand la page doit
 * changer d'aspect : interface en anglais, compte connecté ou application installée sur l'accueil (index.html masque
 * alors la page jusqu'au premier rendu), ou adresse différente de celle prérendue.
 */
async function start(container: HTMLElement) {
  await prepareLocale().catch(() => undefined);
  const html = document.documentElement;
  const prerendered = html.getAttribute('data-prerendered');
  if (prerendered === null) {
    createRoot(container).render(app);
    return;
  }
  await preloadRoute(window.location.pathname);
  if (prerendered === window.location.pathname && !html.hasAttribute('data-boot') && activeLocale() === 'fr') hydrateRoot(container, app);
  else createRoot(container).render(app);
}

void start(root);
