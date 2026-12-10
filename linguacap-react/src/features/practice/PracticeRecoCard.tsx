/**
 * Carte « Exercices pour vous » de l'accueil de l'élève : recommandations de l'espace exercices (série à revoir, type à
 * renforcer, proposition du professeur, sujet d'examen blanc proposé qui mène à sa présentation…), progression du niveau
 * et accès à l'espace. Rien n'est affiché sans banque publiée, ni si le service ne répond pas.
 */
import { Link } from 'react-router-dom';
import { ArrowRight, Award, ChevronRight, ClipboardCheck, Dumbbell } from 'lucide-react';
import { Card } from '../../design/kit';
import { isMockKey } from '../../integration/blancs';
import { isPracticeSkill, practiceLevelHref, reasonLabels } from '../../integration/practice';
import { orderedSkills, recommendationHref, SkillTile, usePractice } from './practice-common';
import './blancs.css';

export function PracticeRecoCard({ token }: { token: string }) {
  const { overview } = usePractice(token, null);
  if (!overview?.level || !overview.levels.length) return null;
  const skills = orderedSkills(overview);
  const total = skills.reduce((sum, view) => sum + view.seriesCount, 0);
  const done = skills.reduce((sum, view) => sum + view.done, 0);
  const items = overview.recommendations.slice(0, 3);
  return (
    <Card className="xs-home-card" title="Exercices pour vous" icon={<Dumbbell size={19} />}
      description={`Espace exercices · niveau ${overview.level}`}>
      {items.length > 0 ? (
        <ul className="xs-home-list">
          {items.map((item) => (
            <li key={`${item.reason}-${item.activityId}`}>
              <Link className="xs-home-item" to={recommendationHref(overview, item)}>
                {isMockKey(item.activityId)
                  ? <span className="xs-tile mk-tile is-sm" aria-hidden="true"><ClipboardCheck size={15} /></span>
                  : item.reason === 'certificate'
                    ? <span className="xs-tile xs-tone-lecture is-sm" aria-hidden="true"><Award size={15} /></span>
                    : <SkillTile skill={isPracticeSkill(item.skill) ? item.skill : 'lecture'} size="sm" />}
                <span><strong>{item.title}</strong><small>{isMockKey(item.activityId) ? 'Examen blanc proposé' : reasonLabels[item.reason]} · {item.text}</small></span>
                <ChevronRight size={17} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="xs-skill-hint">Des séries courtes par compétence, corrigées tout de suite, et des épreuves au format des certifications.</p>}
      <div className="xs-home-foot">
        <span className="xs-home-progress">{done}/{total} séries faites</span>
        <Link className="btn btn-soft btn-sm" to={practiceLevelHref(overview.level)}>Ouvrir l’espace exercices <ArrowRight size={15} aria-hidden="true" /></Link>
      </div>
    </Card>
  );
}
