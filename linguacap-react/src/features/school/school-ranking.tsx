/**
 * Camarades et classement de l'école (EVO-101). Classement par niveau visé : « Progression » (part du parcours faite) ou
 * « Cette semaine » (points depuis lundi) ; ex æquo au même rang ; l'élève s'y voit toujours, même retiré du classement
 * (les autres ne le voient plus). Les professeurs le lisent sans y figurer.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, Trophy, UsersRound } from 'lucide-react';
import { EmptyState, ProgressBar } from '../../components/ui';
import { Avatar, Callout, Card, Segmented, SkeletonCard } from '../../design/kit';
import { useLive } from '../../integration/live';
import {
  fetchClassmates, fetchRanking, type ClassmateList, type RankingPeriod, type RankingRow, type SchoolDetail, type SchoolRanking,
} from '../../integration/schools';
import type { LevelCode } from '../../integration/v2';
import { errorText } from '../exchanges/common';
import { ClassmateName } from '../classmate/ClassmateLink';

const periods: { value: RankingPeriod; label: string }[] = [{ value: 'progress', label: 'Progression' }, { value: 'week', label: 'Cette semaine' }];
const valueText = (row: RankingRow, period: RankingPeriod) => (period === 'week' ? `${row.value} pts` : `${row.value} %`);

export function RankingPanel({ token, school, learner }: { token: string; school: SchoolDetail; learner: boolean }) {
  const [period, setPeriod] = useState<RankingPeriod>('progress');
  const [level, setLevel] = useState<LevelCode | null>(null);
  const live = useLive<SchoolRanking>(`school:ranking:${school.id}:${period}:${level ?? 'auto'}`, () => fetchRanking(token, school.id, period, level),
    { kinds: ['school'] });
  const ranking = live.data;

  if (live.loading) return <SkeletonCard lines={5} label="Chargement du classement…" />;
  if (!ranking) return <Callout tone="warning">{live.error ? errorText(live.error) : 'Le classement est momentanément indisponible.'}</Callout>;
  const shared = (rank: number) => ranking.rows.filter((row) => row.rank === rank).length > 1;

  return (
    <Card title="Classement" icon={<Trophy size={18} />}
      description={learner ? 'Entre élèves qui visent le même niveau. Vous vous y voyez toujours.' : 'Entre élèves qui visent le même niveau. Les professeurs n’y figurent pas.'}>
      <div className="sc-ranking-bar">
        {ranking.levels.length > 0 && (
          <Segmented<LevelCode> label="Niveau visé" value={ranking.level ?? ranking.levels[0]}
            options={ranking.levels.map((code) => ({ value: code, label: code }))} onChange={setLevel} />
        )}
        <Segmented<RankingPeriod> label="Période du classement" value={period} options={periods} onChange={setPeriod} />
      </div>
      {learner && ranking.hidden && (
        <Callout tone="info" title="Vous êtes retiré du classement">
          Les autres élèves ne vous y voient pas. <Link to="/espace/profil?onglet=preferences">Modifier dans Mon profil › Préférences</Link>
        </Callout>
      )}
      {ranking.rows.length ? (
        <ol className="sc-ranks" aria-label={period === 'week' ? 'Classement de la semaine' : 'Classement par progression'}>
          {ranking.rows.map((row) => (
            <li key={row.learnerId} className={`sc-rank${row.me ? ' is-me' : ''}`} aria-current={row.me ? 'true' : undefined}>
              <span className="sc-rank-number">{row.rank}{shared(row.rank) && <small>ex æquo</small>}</span>
              <Avatar name={row.name} src={row.photoUrl} id={row.learnerId} size={32} />
              <span className="sc-rank-name"><ClassmateName id={row.learnerId} name={row.name} me={row.me} enabled={learner} />{row.me && <> (vous)</>}</span>
              <span className="sc-rank-value">{valueText(row, period)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState title="Personne n’est encore classé" icon={<Trophy size={26} />}
          description={period === 'progress' ? 'Le classement par progression compte les élèves qui ont un parcours en cours.' : 'Les points de la semaine repartent de zéro chaque lundi.'} />
      )}
    </Card>
  );
}

export function ClassmatesPanel({ token, school, onWrite }: { token: string; school: SchoolDetail; onWrite: (learnerId: string) => void }) {
  const live = useLive<ClassmateList>(`school:classmates:${school.id}`, () => fetchClassmates(token, school.id), { kinds: ['school'] });
  const list = live.data;
  if (live.loading) return <SkeletonCard lines={4} label="Chargement des camarades…" />;
  if (!list) return <Callout tone="warning">{live.error ? errorText(live.error) : 'La liste des camarades est momentanément indisponible.'}</Callout>;
  if (!list.classmates.length) {
    return <EmptyState title="Pas encore de camarades" description="Les élèves de l’école apparaîtront ici." icon={<UsersRound size={26} />} />;
  }
  return (
    <ul className="sc-mates" aria-label="Élèves de l’école">
      {list.classmates.map((mate) => (
        <li key={mate.learnerId} className={`sc-mate${mate.me ? ' is-me' : ''}`}>
          <div className="sc-mate-head">
            <Avatar name={mate.name} src={mate.photoUrl} id={mate.learnerId} size={40} />
            <span>
              <strong><ClassmateName id={mate.learnerId} name={mate.name} me={mate.me} />{mate.me && <> (vous)</>}</strong>
              <small>{mate.targetLevel ? <>Vise le niveau <span className="sc-level">{mate.targetLevel}</span></> : 'Niveau visé non choisi'}</small>
            </span>
          </div>
          <div className="sc-mate-facts">
            {mate.progressPercent !== null ? (
              <>
                <span><span>Progression du parcours</span><strong>{`${mate.progressPercent} %`}</strong></span>
                <ProgressBar value={mate.progressPercent} label={`Progression de ${mate.name}`} />
              </>
            ) : <span><span>Progression du parcours</span><strong>Pas de parcours</strong></span>}
            <span><span>Cette semaine</span><strong>{`${mate.weekPoints} pts`}</strong></span>
          </div>
          {mate.canMessage && (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => onWrite(mate.learnerId)} aria-label={`Écrire à ${mate.name}`}>
              <MessageSquare size={15} aria-hidden="true" /> Écrire
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
