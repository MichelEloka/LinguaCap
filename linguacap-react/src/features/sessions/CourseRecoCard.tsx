/**
 * Carte « Proposé par votre professeur » de l'accueil de l'élève (EVO-014, §3.2 et §3.5) : trois propositions ouvertes au
 * plus, hors planning (sans effet sur les séances ni la durée du parcours). « Commencer » ouvre l'activité dans la
 * bibliothèque ou la ressource dans un panneau ; « C'est fait » la clôt ; « Plus tard » la met de côté jusqu'au lendemain
 * sur cet appareil. Rien n'est affiché sans proposition ouverte, ni si le service ne répond pas.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Clock3, GraduationCap } from 'lucide-react';
import { Card, Drawer, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  isOpenRecommendation, isoDay, recommendationHref, recommendationTarget, resourceKindLabels, shiftDay,
  type CourseRecommendation, type CourseRecommendationList,
} from '../../integration/sessions';
import { errorText, useLoad } from '../pilot/staff-contracts';
import { ResourceKindIcon } from './resource-kinds';
import { ResourceView } from './ResourceView';
import './sessions.css';

const LATER_KEY = 'linguacap:propositions-plus-tard';
/** Propositions mises de côté sur cet appareil : identifiant → jour où elles reviennent. */
function readLater(): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem(LATER_KEY) ?? '{}') as unknown;
    return typeof value === 'object' && value !== null ? value as Record<string, string> : {};
  } catch {
    return {};
  }
}
function writeLater(value: Record<string, string>) {
  try { localStorage.setItem(LATER_KEY, JSON.stringify(value)); } catch { /* stockage indisponible : sans effet */ }
}

const targetLabel = (item: CourseRecommendation) => {
  const target = recommendationTarget(item);
  if (target === 'resource') return item.resource ? `${resourceKindLabels[item.resource.kind]} du professeur` : 'Ressource du professeur';
  return `${target === 'activity' ? 'Activité' : 'Module'}${item.levelCode ? ` ${item.levelCode}` : ''}`;
};

export function CourseRecoCard({ token }: { token: string }) {
  const toast = useToast();
  const [tick, setTick] = useState(0);
  const list = useLoad<CourseRecommendation[]>(
    () => requestApi<CourseRecommendationList>('/learning/course-recommendations', token).then((data) => data.recommendations ?? []),
    [token, tick],
    { kinds: ['recommendations'] },
  );
  const [later, setLater] = useState(readLater);
  const [opened, setOpened] = useState<CourseRecommendation | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const today = isoDay(new Date());
  const open = (list.data ?? []).filter(isOpenRecommendation).filter((item) => !later[item.id] || later[item.id] <= today);
  if (list.error || !open.length) return null;
  const shown = open.slice(0, 3);

  function postpone(item: CourseRecommendation) {
    const next = Object.fromEntries(Object.entries({ ...later, [item.id]: shiftDay(today, 1) }).filter(([, until]) => until > today));
    writeLater(next);
    setLater(next);
    toast(`« ${item.title} » reviendra demain.`);
  }
  async function finish(item: CourseRecommendation) {
    setBusy(item.id);
    try {
      await requestApi<CourseRecommendation>(`/learning/course-recommendations/${encodeURIComponent(item.id)}/done`, token, { method: 'POST', body: {} });
      toast(`Bravo : « ${item.title} » est fait. Votre professeur le verra.`);
      setOpened(null);
      setTick((count) => count + 1);
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="cr-card" title="Proposé par votre professeur" icon={<GraduationCap size={19} />}
      description="En plus de vos séances, sans effet sur votre planning">
      <ul className="cr-list lc-stagger">
        {shown.map((item) => {
          const href = recommendationHref(item);
          return (
            <li key={item.id} className="cr-item">
              <span className="cr-head">
                {item.resource ? <ResourceKindIcon kind={item.resource.kind} /> : <span className="res-kind is-course" aria-hidden="true"><GraduationCap size={16} /></span>}
                <span className="cr-text"><strong>{item.title}</strong><small>{targetLabel(item)}{item.resource ? ` · ${item.resource.estimatedMinutes} min` : ''}</small></span>
              </span>
              {item.note && <q className="cr-note">{item.note}</q>}
              <span className="cr-actions">
                {href ? (
                  <Link className="btn btn-primary btn-sm" to={href}>Commencer <ArrowRight size={15} aria-hidden="true" /></Link>
                ) : (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpened(item)} aria-haspopup="dialog">Commencer <ArrowRight size={15} aria-hidden="true" /></button>
                )}
                <button type="button" className="btn btn-soft btn-sm" onClick={() => void finish(item)} disabled={busy !== null}>
                  <Check size={15} aria-hidden="true" /> C’est fait
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => postpone(item)}><Clock3 size={15} aria-hidden="true" /> Plus tard</button>
              </span>
            </li>
          );
        })}
      </ul>
      {open.length > shown.length && <p className="cr-more">Et {open.length - shown.length} autre{open.length - shown.length > 1 ? 's' : ''} proposition{open.length - shown.length > 1 ? 's' : ''} : elles apparaîtront ici ensuite.</p>}
      {opened && (
        <Drawer title={opened.title} onClose={() => setOpened(null)} description={targetLabel(opened)}
          footer={<div className="res-detail-foot">
            <button type="button" className="btn btn-outline" onClick={() => setOpened(null)}>Fermer</button>
            <button type="button" className="btn btn-primary" onClick={() => void finish(opened)} disabled={busy !== null}><Check size={17} aria-hidden="true" /> C’est fait</button>
          </div>}>
          <div className="cr-drawer">
            {opened.note && <div className="ls-teacher-note"><span className="res-label">Note de votre professeur</span><q>{opened.note}</q></div>}
            <ResourceView resource={opened.resource ?? null} token={token} />
          </div>
        </Drawer>
      )}
    </Card>
  );
}
