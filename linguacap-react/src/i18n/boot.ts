/**
 * Démarrage dans la langue de l'interface (EVO-070), importé en premier par main.tsx : en anglais, les formats de dates
 * et de nombres passent en anglais avant le chargement des autres modules, puis le dictionnaire est lu (fichier à part,
 * chargé seulement en anglais) et le traducteur de la page démarre avant le premier rendu.
 */
import { installEnglishFormats } from './intl';
import { activeLocale, onInPlaceSwitch, type Locale } from './locale';
import { loadDictionary, startTranslator } from './translator';

if (typeof document !== 'undefined') {
  document.documentElement.lang = activeLocale();
  if (activeLocale() === 'en') installEnglishFormats();
}

async function startEnglish() {
  installEnglishFormats();
  const { default: dictionary } = await import('./en.json');
  loadDictionary(dictionary as Record<string, string>);
  startTranslator();
}

/** Résolue quand la page peut se dessiner dans sa langue (aussitôt en français). */
export async function prepareLocale(): Promise<void> {
  onInPlaceSwitch((locale: Locale) => { if (locale === 'en') void startEnglish().catch(() => undefined); });
  if (activeLocale() !== 'en') return;
  // Dictionnaire indisponible (hors connexion avant toute mise en cache) : l'interface reste en français.
  await startEnglish().catch(() => undefined);
}
