import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, Lock, Minus } from 'lucide-react';
import { prefersReducedMotion, useMediaQuery } from './motion';
import './journey-path.css';

export type JourneyStepStatus = 'done' | 'current' | 'todo' | 'blocked' | 'skipped';

/** Une étape de l'indicateur. */
export interface JourneyStep {
  id: string;
  /** Libellé court affiché à côté du numéro (« Langues », « Niveaux »…). */
  label: string;
  /** Icône de l'étape (gardée pour compatibilité : l'indicateur affiche le numéro de l'étape). */
  icon?: ReactNode;
  /** Statut imposé ; par défaut il est déduit de `current` et `completed`. */
  status?: JourneyStepStatus;
  /** Avec `onSelect`, l'étape devient un bouton « Revenir à l’étape … ». */
  reachable?: boolean;
}

export interface JourneyPathProps {
  steps: readonly JourneyStep[];
  /** Identifiant de l'étape en cours. */
  current: string;
  /** Étapes terminées (par défaut : toutes celles qui précèdent l'étape en cours). */
  completed?: readonly string[];
  /** Fin du parcours : toutes les étapes faites, filet de progression plein. */
  celebrate?: boolean;
  /** Nom accessible de la navigation. */
  label?: string;
  /** Rend cliquables les étapes `reachable` (sauf l'étape en cours). */
  onSelect?: (id: string) => void;
  /** `auto` : liste verticale sur bureau, segments horizontaux sous 860 px. */
  orientation?: 'auto' | 'vertical' | 'horizontal';
  /** Entrée : le filet se trace et les étapes arrivent l'une après l'autre (une fois, au montage). */
  intro?: boolean;
  className?: string;
}

const statusSuffix: Record<JourneyStepStatus, string> = {
  done: ', terminée', current: ', en cours', todo: ', à venir', blocked: ', bloquée', skipped: ', passée',
};

/**
 * Indicateur d'étapes des accueils : sur bureau, liste numérotée reliée par un filet dont la partie parcourue se remplit
 * d'une étape à l'autre ; sous 860 px, une rangée de segments et la légende « Étape · 2 / 7 ».
 */
export function JourneyPath({
  steps, current, completed, celebrate = false, label = 'Étapes de l’accueil', onSelect, orientation = 'auto', intro = true,
  className = '',
}: JourneyPathProps) {
  const narrow = useMediaQuery('(max-width: 860px)');
  const vertical = orientation === 'vertical' || (orientation === 'auto' && !narrow);
  const [introOn, setIntroOn] = useState(() => intro && !prefersReducedMotion());
  useEffect(() => {
    if (!introOn) return;
    const timer = window.setTimeout(() => setIntroOn(false), 1200);
    return () => window.clearTimeout(timer);
  }, [introOn]);

  const currentIndex = Math.max(0, steps.findIndex((step) => step.id === current));
  const targetIndex = celebrate ? Math.max(0, steps.length - 1) : currentIndex;
  const statuses: JourneyStepStatus[] = steps.map((step, index) => {
    if (celebrate) return step.status === 'skipped' ? 'skipped' : 'done';
    if (step.status) return step.status;
    if (index === currentIndex) return 'current';
    return (completed ? completed.includes(step.id) : index < currentIndex) ? 'done' : 'todo';
  });
  const progress = steps.length > 1 ? targetIndex / (steps.length - 1) : 0;

  const active = steps[targetIndex];
  const announce = celebrate ? 'Accueil terminé : toutes les étapes sont faites.'
    : active ? `Étape ${targetIndex + 1} sur ${steps.length} : ${active.label}` : '';
  const classes = ['jp', vertical ? 'is-vertical' : 'is-horizontal', introOn ? 'is-intro' : '', celebrate ? 'is-celebrating' : '', className]
    .filter(Boolean).join(' ');

  return (
    <nav className={classes} aria-label={label} style={{ '--n': steps.length, '--p': progress } as CSSProperties}>
      <div className="jp-box">
        <span className="jp-track welcome-journey-origin" aria-hidden="true" />
        <span className={`jp-progress welcome-journey-trail${targetIndex > 0 ? ' is-drawn' : ''}`} aria-hidden="true" />
        <ol className="jp-stations">
          {steps.map((step, index) => {
            const status = statuses[index];
            const mark = status === 'done' ? <Check size={14} strokeWidth={2.25} />
              : status === 'skipped' ? <Minus size={14} strokeWidth={2.25} />
              : status === 'blocked' ? <Lock size={12} strokeWidth={2} />
              : <span className="jp-number">{index + 1}</span>;
            const inner = (
              <>
                <span className="jp-dot" aria-hidden="true">{mark}</span>
                <span className="jp-label">{step.label}</span>
              </>
            );
            const clickable = Boolean(onSelect && step.reachable && status !== 'current');
            return (
              <li key={step.id} className={`jp-station is-${status}`} style={{ '--i': index } as CSSProperties}>
                {clickable ? (
                  <button type="button" className="jp-hit" onClick={() => onSelect?.(step.id)}
                    aria-label={`Revenir à l’étape ${step.label}${statusSuffix[status]}`}>
                    {inner}
                  </button>
                ) : (
                  <span className="jp-hit" aria-current={status === 'current' ? 'step' : undefined}>
                    {inner}
                    {status !== 'current' && <span className="sr-only">{statusSuffix[status]}</span>}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
      {!vertical && active && (
        <p className="jp-caption" aria-hidden="true">
          <strong>{celebrate ? 'Tout est prêt' : active.label}</strong>
          <span>{celebrate ? `${steps.length} / ${steps.length}` : `${targetIndex + 1} / ${steps.length}`}</span>
        </p>
      )}
      <p className="sr-only" aria-live="polite">{announce}</p>
    </nav>
  );
}
