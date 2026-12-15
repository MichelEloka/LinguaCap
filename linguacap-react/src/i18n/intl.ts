/**
 * Dates, heures, nombres et noms de langues en anglais (EVO-070). L'interface les met en forme en français (« fr-FR ») ;
 * dans l'interface anglaise, toute mise en forme demandée en français (ou sans langue) passe en anglais britannique
 * (« 15 December 2026 », « 14:30 », « 4.5 »). Installé une fois, avant le chargement de l'application : les formats
 * créés au chargement des modules suivent aussi.
 */
const FRENCH = /^fr(-|$)/i;
const ENGLISH = 'en-GB';

type Locales = string | readonly string[] | undefined;

function swap(locales: Locales): Locales {
  if (locales === undefined) return ENGLISH;
  if (typeof locales === 'string') return FRENCH.test(locales) ? ENGLISH : locales;
  if (Array.isArray(locales)) return locales.map((locale: string) => (FRENCH.test(locale) ? ENGLISH : locale));
  return locales;
}

let installed = false;

export function installEnglishFormats() {
  if (installed) return;
  installed = true;
  const intl = Intl as unknown as Record<string, unknown>;
  for (const name of ['DateTimeFormat', 'NumberFormat', 'RelativeTimeFormat', 'PluralRules', 'ListFormat', 'DisplayNames']) {
    const Original = intl[name] as (new (locales?: Locales, options?: unknown) => unknown) & { supportedLocalesOf?: unknown } | undefined;
    if (typeof Original !== 'function') continue;
    const Wrapped = function wrapped(locales?: Locales, options?: unknown) {
      return new Original(swap(locales), options);
    } as unknown as Record<string, unknown>;
    Wrapped.prototype = Original.prototype;
    if (typeof Original.supportedLocalesOf === 'function') Wrapped.supportedLocalesOf = (Original.supportedLocalesOf as (...args: unknown[]) => unknown).bind(Original);
    Object.defineProperty(Intl, name, { value: Wrapped, configurable: true, writable: true });
  }
  const dates = Date.prototype as unknown as Record<string, (locales?: Locales, options?: unknown) => string>;
  for (const method of ['toLocaleDateString', 'toLocaleTimeString', 'toLocaleString']) {
    const original = dates[method];
    dates[method] = function localized(this: Date, locales?: Locales, options?: unknown) {
      return original.call(this, swap(locales), options);
    };
  }
  const numbers = Number.prototype as unknown as Record<string, (locales?: Locales, options?: unknown) => string>;
  const numberMethod = 'toLocaleString';
  const toLocaleString = numbers[numberMethod];
  numbers[numberMethod] = function localized(this: number, locales?: Locales, options?: unknown) {
    return toLocaleString.call(this, swap(locales), options);
  };
}
