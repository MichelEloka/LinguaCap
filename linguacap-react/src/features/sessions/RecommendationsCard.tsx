/**
 * Carte « Cours proposés » de l'onglet « Parcours » (EVO-014, §3.5) : propositions hors planning faites à l'élève, avec
 * leur note et leur suite (ouverte, faite, écartée), et le bouton « Proposer un cours ».
 */
import { useState } from 'react';
import { GraduationCap, Send } from 'lucide-react';
import { Badge, EmptyState, type BadgeTone } from '../../components/ui';
import { Callout, Card, SkeletonCard } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { recommendationTarget, resourceKindLabels, type CourseRecommendation, type CourseRecommendationList } from '../../integration/sessions';
import { formatDay, useLoad } from '../pilot/staff-contracts';
import { plural } from '../pilot/staff-kit';
import { ResourceKindIcon } from './resource-kinds';
import './sessions.css';

const stateOf = (item: CourseRecommendation): { label: string; tone: BadgeTone } => item.doneAt ? { label: 'Faite', tone: 'green' }
  : item.dismissedAt ? { label: 'Écartée', tone: 'neutral' } : { label: 'Ouverte', tone: 'blue' };

export function RecommendationsCard({ learnerId, token, refresh, canPropose, onPropose }: {
  learnerId: string; token: string; refresh: number; canPropose: boolean; onPropose: () => void;
}) {
  const [all, setAll] = useState(false);
  const list = useLoad<CourseRecommendation[]>(
    () => requestApi<CourseRecommendationList>(`/learning/course-recommendations?learnerId=${encodeURIComponent(learnerId)}`, token).then((data) => data.recommendations ?? []),
    [learnerId, token, refresh],
    { kinds: ['recommendations'], learner: learnerId },
  );
  const items = list.data ?? [];
  const open = items.filter((item) => !item.doneAt && !item.dismissedAt).length;
  const shown = all ? items : items.slice(0, 4);
  const action = canPropose ? <button type="button" className="btn btn-soft btn-sm" onClick={onPropose}><Send size={15} aria-hidden="true" /> Proposer</button> : undefined;

  return (
    <Card flush title="Cours proposés" icon={<GraduationCap size={18} />} className="spx-recos" action={items.length > 0 ? action : undefined}
      description={items.length ? `${plural(open, 'proposition ouverte', 'propositions ouvertes')} · hors planning` : 'Hors planning, sans effet sur les séances'}>
      {list.error ? <div className="spx-card-message"><Callout tone="warning">{list.error}</Callout></div>
        : !list.data ? <div className="spx-card-message"><SkeletonCard lines={2} label="Chargement des propositions…" /></div>
        : items.length === 0 ? (
          <EmptyState icon={<GraduationCap size={26} />} title="Aucun cours proposé"
            description="Suggérez une activité, un module ou une de vos ressources : l’élève la retrouve sur son accueil, sans changer son planning."
            action={canPropose ? <button type="button" className="btn btn-primary btn-sm" onClick={onPropose}><Send size={15} aria-hidden="true" /> Proposer un cours</button> : undefined} />
        ) : (
          <>
            <ul className="adj-list lc-stagger">
              {shown.map((item) => {
                const state = stateOf(item);
                const target = recommendationTarget(item);
                return (
                  <li key={item.id} className="adj-row">
                    {item.resource ? <ResourceKindIcon kind={item.resource.kind} /> : <span className="res-kind is-course" aria-hidden="true"><GraduationCap size={16} /></span>}
                    <span className="adj-main">
                      <strong>{item.title}</strong>
                      <small>{target === 'resource' ? (item.resource ? resourceKindLabels[item.resource.kind] : 'Ressource') : target === 'activity' ? 'Activité' : 'Module'}
                        {item.levelCode ? ` ${item.levelCode}` : ''} · proposée le {formatDay(item.createdAt)}
                        {item.doneAt ? ` · faite le ${formatDay(item.doneAt)}` : ''}</small>
                      {item.note && <q>{item.note}</q>}
                    </span>
                    <Badge tone={state.tone}>{state.label}</Badge>
                  </li>
                );
              })}
            </ul>
            {items.length > 4 && <button type="button" className="text-link spx-more adj-more" onClick={() => setAll(!all)}>{all ? 'Réduire' : `Voir les ${items.length} propositions`}</button>}
          </>
        )}
    </Card>
  );
}
