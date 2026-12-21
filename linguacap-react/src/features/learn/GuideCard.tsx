/** Carte d'une fiche gratuite (EVO-088) : thème, durée, exercice, titre et résumé ; liste des fiches et pages publiques. */
import { Link } from 'react-router-dom';
import { ArrowRight, Clock3, PenLine } from 'lucide-react';
import { guidePath, type Guide } from './guides';
import { guideThemes } from './learn-labels';
import './learn.css';

export function GuideCard({ guide }: { guide: Guide }) {
  return (
    <li>
      <Link className="ln-card" to={guidePath(guide)}>
        <span className="ln-card-meta">
          <span className={`ln-theme is-${guide.theme}`}>{guideThemes[guide.theme]}</span>
          <span><Clock3 size={13} aria-hidden="true" /> {guide.minutes} min</span>
          {guide.exercise && <span><PenLine size={13} aria-hidden="true" /> Exercice</span>}
        </span>
        <strong className="ln-card-title" translate="no" lang="fr">{guide.title}</strong>
        <span className="ln-card-text" translate="no" lang="fr">{guide.summary}</span>
        <span className="ln-card-more" aria-hidden="true">Lire la fiche <ArrowRight size={15} /></span>
      </Link>
    </li>
  );
}
