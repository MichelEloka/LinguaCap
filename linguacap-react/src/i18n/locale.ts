/**
 * Langue de l'interface (EVO-070) : français (langue d'écriture de LinguaKarl) ou anglais.
 *
 * La langue choisie est celle du profil (`nativeLanguage`, posée à la première connexion et modifiable dans les
 * préférences) ; ce navigateur la garde (`localStorage` « linguacap.locale ») pour l'appliquer dès le chargement, avant
 * même la lecture du profil, et sur les pages d'accès. Une page ne change pas de langue en cours de route : un changement
 * recharge la page, qui se dessine entièrement dans la nouvelle langue (dates comprises).
 */
import { useSyncExternalStore } from 'react';

export type Locale = 'fr' | 'en';
export const LOCALE_KEY = 'linguacap.locale';
export const locales: readonly Locale[] = ['fr', 'en'];
/** Nom de chaque langue dans cette langue : affiché tel quel dans les deux interfaces. */
export const localeNames: Record<Locale, string> = { fr: 'Français', en: 'English' };

export function readStoredLocale(): Locale {
  try {
    return window.localStorage.getItem(LOCALE_KEY) === 'en' ? 'en' : 'fr';
  } catch {
    return 'fr';
  }
}

let active: Locale = typeof window === 'undefined' ? 'fr' : readStoredLocale();
const listeners = new Set<() => void>();
let inPlace: ((locale: Locale) => void) | null = null;

/** Langue de cette page. */
export function activeLocale(): Locale {
  return active;
}

/**
 * Jours abrégés et initiales, lundi d'abord, dans la langue de la page. Écrits ici plutôt que traduits : « Jeu » (jeudi)
 * se lirait « Game » et « M » vaut mardi comme mercredi. Une page ne change pas de langue sans se recharger.
 */
const shortWeekdays: Record<Locale, readonly string[]> = {
  fr: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'],
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
};
const weekdayLetters: Record<Locale, readonly string[]> = {
  fr: ['L', 'M', 'M', 'J', 'V', 'S', 'D'],
  en: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
};
export function weekdayShortNames(): readonly string[] {
  return shortWeekdays[active];
}
export function weekdayInitials(): readonly string[] {
  return weekdayLetters[active];
}

/** Bascule sur place, sans rechargement, quand ce navigateur ne garde rien (navigation privée stricte). */
export function onInPlaceSwitch(handler: (locale: Locale) => void) {
  inPlace = handler;
}

/**
 * Change la langue de l'interface : gardée dans ce navigateur, puis la page se recharge. Le paramètre `reset` du
 * simulateur est retiré de l'adresse : le rechargement ne doit pas effacer ce qui vient d'être enregistré.
 */
export function switchLocale(locale: Locale) {
  if (locale === active) return;
  try { window.localStorage.setItem(LOCALE_KEY, locale); } catch { /* navigation privée : voir plus bas */ }
  if (readStoredLocale() === locale) {
    const url = new URL(window.location.href);
    url.searchParams.delete('reset');
    if (url.href === window.location.href) window.location.reload();
    else window.location.replace(url.href);
    return;
  }
  active = locale;
  document.documentElement.lang = locale;
  inPlace?.(locale);
  listeners.forEach((listener) => listener());
}

/** Profil lu : sa langue l'emporte sur celle gardée par ce navigateur (autre appareil, autre compte). */
export function followProfileLocale(nativeLanguage: Locale | null | undefined) {
  if (nativeLanguage && nativeLanguage !== active) switchLocale(nativeLanguage);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, activeLocale, () => 'fr' as Locale);
}
