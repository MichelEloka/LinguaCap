/**
 * Choix de la langue de l'interface (EVO-070).
 *  - `LocaleSwitch` : bascule « FR | EN » des pages d'accès, gardée dans ce navigateur (la question de la première
 *    connexion la propose ensuite d'abord) ;
 *  - `LocalePicker` : boutons radio « Français » / « English » des préférences du profil, enregistrés sur le compte.
 * Les noms des langues s'écrivent dans leur propre langue et ne se traduisent pas.
 */
import { locales, localeNames, switchLocale, useLocale, type Locale } from './locale';

export function LocaleSwitch() {
  const locale = useLocale();
  return (
    <div className="lc-locale-switch" role="group" aria-label="Langue · Language" translate="no">
      {locales.map((option) => (
        <button key={option} type="button" lang={option} aria-pressed={locale === option} title={localeNames[option]}
          onClick={() => switchLocale(option)}>
          {option.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

export function LocalePicker({ value, busy = false, onChange }: { value: Locale; busy?: boolean; onChange: (locale: Locale) => void }) {
  return (
    <div className="lc-theme-picker" role="radiogroup" aria-label="Langue de l’interface" aria-busy={busy || undefined}>
      {locales.map((option) => (
        <button key={option} type="button" role="radio" aria-checked={value === option} lang={option} translate="no"
          disabled={busy} onClick={() => { if (option !== value) onChange(option); }}>
          <span>{localeNames[option]}</span>
        </button>
      ))}
    </div>
  );
}
