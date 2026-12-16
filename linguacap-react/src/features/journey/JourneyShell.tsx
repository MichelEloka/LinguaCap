import { useLayoutEffect, useRef, type FormEventHandler, type ReactNode } from 'react';
import { Logo } from '../../components/Logo';
import { JourneyPath, type JourneyStep } from './JourneyPath';
import { announceJourney } from './journey-presence';
import './journey-shell.css';

/** Ancienne liste des mots qui flottaient dans la toile : gardée pour compatibilité, le cadre « Cahier » ne les affiche plus. */
export const defaultJourneyWords: readonly string[] = ['Willkommen', 'Hallo', 'Danke', 'Bitte', 'Guten Tag', 'Wunderbar', 'Tschüss', 'Los geht’s'];

export interface JourneyShellProps {
  /** Accueil du professeur ou de l'élève (classe `is-teacher` / `is-learner`, même rendu). */
  variant?: 'teacher' | 'learner';
  /** Nom accessible de l'écran d'accueil (fenêtre plein écran). */
  label: string;
  /** Mention à côté du logo, par exemple « Accueil professeur ». */
  kicker?: ReactNode;
  /** Étapes de l'indicateur. */
  steps: readonly JourneyStep[];
  /** Identifiant de l'étape en cours. */
  current: string;
  /** Étapes terminées (par défaut : celles qui précèdent l'étape en cours). */
  completed?: readonly string[];
  /** Fin du parcours : toutes les étapes sont faites. */
  celebrate?: boolean;
  /** Nom accessible de la navigation des étapes (défaut : « Étapes de l’accueil »). */
  navLabel?: string;
  /** Rend cliquables les étapes marquées `reachable`. */
  onSelectStep?: (id: string) => void;
  /** Actions d'en-tête (par exemple « Se déconnecter ») : en haut à droite, dans la bande sur mobile. */
  actions?: ReactNode;
  /** Contenu facultatif de la colonne des étapes, sous l'indicateur (bureau uniquement), par exemple un aperçu de carte. */
  canvas?: ReactNode;
  /** Sans effet (le cadre « Cahier » n'a plus de mots flottants) ; gardé pour compatibilité. */
  words?: readonly string[];
  /** `true` (défaut) : fenêtre modale native au-dessus de l'application ; `false` : calque fixe plein écran. */
  modal?: boolean;
  /** Sortie en fondu (environ 300 ms) avant de démonter l'accueil. */
  leaving?: boolean;
  className?: string;
  /** La scène : en général un `JourneyStage` qui contient `JourneyQuestion` et `JourneyActions`. */
  children: ReactNode;
}

/**
 * Cadre plein écran des accueils, charte « Cahier » : sur papier, la colonne des étapes à gauche (logo, indicateur
 * d'étapes, contenu facultatif) et la scène des questions à droite, séparées par un filet ; sur mobile, une bande en haut
 * (logo, actions, étapes en segments) et la scène dessous.
 */
export function JourneyShell({
  variant = 'learner', label, kicker, steps, current, completed, celebrate = false, navLabel, onSelectStep, actions, canvas,
  modal = true, leaving = false, className = '', children,
}: JourneyShellProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const sceneRef = useRef<HTMLDivElement>(null);

  // Ouverture en modale avant les effets des enfants : le titre de la question peut ensuite recevoir le focus.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!modal || !dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [modal]);

  // Accueil affiché : ce que l'espace propose d'office (« Préparer cet appareil ») attend sa fermeture, pour ne jamais se
  // retrouver dessous, hors d'atteinte.
  useLayoutEffect(() => announceJourney(), []);

  useLayoutEffect(() => { sceneRef.current?.scrollTo?.({ top: 0 }); }, [current]);

  const classes = ['jy', `is-${variant}`, modal ? 'is-modal' : 'is-fixed', leaving ? 'is-leaving' : '', celebrate ? 'is-celebrating' : '', className]
    .filter(Boolean).join(' ');
  const body = (
    <div className="jy-frame">
      <div className="jy-canvas" data-journey-canvas="">
        <div className="jy-brand">
          <Logo size={26} />
        </div>
        {/* Surtitre de la colonne au-dessus des étapes ; sur tablette et mobile, il se range à côté du logo. */}
        {kicker && <p className="jy-kicker">{kicker}</p>}
        <div className="jy-canvas-body">
          <div className="jy-path">
            <JourneyPath steps={steps} current={current} completed={completed} celebrate={celebrate} label={navLabel}
              onSelect={onSelectStep} />
          </div>
          {canvas && <div className="jy-canvas-extra">{canvas}</div>}
        </div>
      </div>
      <div className="jy-scene">
        <div className="jy-scene-scroll" ref={sceneRef}>{children}</div>
      </div>
      {actions && <div className="jy-head-actions">{actions}</div>}
    </div>
  );

  if (modal) {
    return (
      <dialog ref={dialogRef} className={classes} aria-label={label} onCancel={(event) => event.preventDefault()}>
        {body}
      </dialog>
    );
  }
  return <div className={classes} role="region" aria-label={label}>{body}</div>;
}

/**
 * Colonne de la scène : la question, puis les actions collées en bas. Avec `onSubmit`, c'est un formulaire
 * (le bouton principal de `JourneyActions` est alors de type `submit`).
 */
export function JourneyStage({ onSubmit, className = '', children }: {
  onSubmit?: FormEventHandler<HTMLFormElement>; className?: string; children: ReactNode;
}) {
  const classes = `jy-stage${className ? ` ${className}` : ''}`;
  return onSubmit
    ? <form className={classes} onSubmit={onSubmit} noValidate>{children}</form>
    : <div className={classes}>{children}</div>;
}
