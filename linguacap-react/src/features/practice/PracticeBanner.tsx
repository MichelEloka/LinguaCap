/**
 * Bandeau de la bibliothèque vers l'espace exercices (Q15) : séries du niveau affiché, modèles d'épreuves, progression.
 * Rien n'est affiché si le niveau n'a pas de banque publiée ou si le service ne répond pas.
 */
import { Link } from 'react-router-dom';
import { ArrowRight, Dumbbell } from 'lucide-react';
import { practiceLevelHref } from '../../integration/practice';
import { plural, usePractice } from './practice-common';

export function PracticeBanner({ token, level }: { token: string; level: string }) {
  const { overview } = usePractice(token, level);
  if (!overview || overview.level !== level) return null;
  const total = overview.skills.reduce((sum, view) => sum + view.seriesCount, 0);
  const done = overview.skills.reduce((sum, view) => sum + view.done, 0);
  const models = overview.certification?.models.length ?? 0;
  if (!total && !models) return null;
  return (
    <Link className="xs-lib-banner lc-enter" to={practiceLevelHref(level)}>
      <span className="xs-lib-banner-icon" aria-hidden="true"><Dumbbell size={19} /></span>
      <span>
        <strong>Espace exercices {level} : {plural(total, 'série')} par compétence{models ? `, ${plural(models, 'modèle')} d’épreuves de type certification` : ''}</strong>
        <small>Compréhension, vocabulaire, grammaire, prononciation, écrit et oral{done ? ` · ${done} série${done > 1 ? 's' : ''} déjà faite${done > 1 ? 's' : ''}` : ''}</small>
      </span>
      <span className="xs-lib-banner-go">S’entraîner<ArrowRight size={16} aria-hidden="true" /></span>
    </Link>
  );
}
