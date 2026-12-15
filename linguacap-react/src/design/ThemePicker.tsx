/**
 * Choix du thème (EVO-075) : « Comme l'appareil », « Clair » ou « Sombre », en boutons radio. Version complète (profil,
 * onglet « Préférences ») ou compacte, icônes seules, en éléments de menu (menu du compte).
 */
import { Monitor, Moon, Sun } from 'lucide-react';
import { setThemeChoice, themeChoices, themeLabels, useTheme, type ThemeChoice } from './theme';

const icons: Record<ThemeChoice, typeof Sun> = { system: Monitor, light: Sun, dark: Moon };

export function ThemePicker({ compact = false }: { compact?: boolean }) {
  const { choice } = useTheme();
  return (
    <div className={`lc-theme-picker${compact ? ' is-compact' : ''}`} role={compact ? 'group' : 'radiogroup'} aria-label="Thème de l’application">
      {themeChoices.map((option) => {
        const Icon = icons[option];
        return (
          <button key={option} type="button" role={compact ? 'menuitemradio' : 'radio'} aria-checked={choice === option} onClick={() => setThemeChoice(option)}
            aria-label={compact ? themeLabels[option] : undefined} title={compact ? themeLabels[option] : undefined}>
            <Icon size={compact ? 16 : 17} aria-hidden="true" />
            {!compact && <span>{themeLabels[option]}</span>}
          </button>
        );
      })}
    </div>
  );
}
