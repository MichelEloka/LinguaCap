/**
 * Thème clair ou sombre (EVO-075). Le choix (« Comme l'appareil », « Clair », « Sombre ») est gardé dans ce navigateur
 * (`localStorage` « linguacap.theme ») ; par défaut, LinguaKlar suit le réglage de l'appareil et le suit encore s'il change.
 *
 * Le thème effectif est posé sur <html data-theme="light|dark"> : avant le premier rendu par le script d'index.html (pas
 * d'éclair blanc au chargement), puis ici à chaque changement. La couleur de la barre du navigateur (`theme-color`) suit.
 */
import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'linguacap.theme';
export const themeChoices: readonly ThemeChoice[] = ['system', 'light', 'dark'];
export const themeLabels: Record<ThemeChoice, string> = { system: 'Comme l’appareil', light: 'Clair', dark: 'Sombre' };
/** Fond de la page de chaque thème, pour la barre du navigateur et l'écran de démarrage. */
const BARS: Record<Theme, string> = { light: '#f4f2ec', dark: '#121311' };

const listeners = new Set<() => void>();
const media = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null);

export function readThemeChoice(): ThemeChoice {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

export function resolveTheme(choice: ThemeChoice): Theme {
  if (choice !== 'system') return choice;
  return media()?.matches ? 'dark' : 'light';
}

/** Pose le thème effectif sur la page, sans animer les centaines de couleurs qui changent. */
export function applyTheme(choice: ThemeChoice = readThemeChoice()) {
  const theme = resolveTheme(choice);
  const root = document.documentElement;
  if (root.dataset.theme !== theme) {
    root.classList.add('lc-theme-switching');
    root.dataset.theme = theme;
    // Deux images plus tard : les nouvelles couleurs sont peintes, les transitions reviennent.
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('lc-theme-switching')));
  }
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => { meta.content = BARS[theme]; });
}

export function setThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === 'system') window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, choice);
  } catch { /* navigation privée : le choix vaut pour cet onglet */ }
  current = choice;
  applyTheme(choice);
  listeners.forEach((listener) => listener());
}

let current: ThemeChoice | null = null;
let watching = false;

/** Suit le réglage de l'appareil (« Comme l'appareil ») et les autres onglets ; appelé une fois au démarrage. */
export function watchTheme() {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  current = readThemeChoice();
  applyTheme(current);
  media()?.addEventListener?.('change', () => {
    if ((current ?? readThemeChoice()) === 'system') { applyTheme('system'); listeners.forEach((listener) => listener()); }
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== THEME_KEY && event.key !== null) return;
    current = readThemeChoice();
    applyTheme(current);
    listeners.forEach((listener) => listener());
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Choix courant et thème effectif, mis à jour à chaque changement. */
export function useTheme(): { choice: ThemeChoice; theme: Theme } {
  const choice = useSyncExternalStore(subscribe, () => current ?? readThemeChoice(), () => 'system' as ThemeChoice);
  const theme = useSyncExternalStore(subscribe, () => resolveTheme(current ?? readThemeChoice()), () => 'light' as Theme);
  return { choice, theme };
}
