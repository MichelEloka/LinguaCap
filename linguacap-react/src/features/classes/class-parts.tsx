/**
 * Éléments partagés des classes (EVO-120, lot A) : fiche d'une classe en liste, pastilles de niveau et de critère,
 * élèves et progression (tableau pour le personnel, fiches pour l'élève), classement de la classe, classes d'une
 * école (onglet « Classes » de « Mon école »). Données en direct : genre de signal `classes` (et `school`, `learner`
 * pour la progression).
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, EyeOff, School, Trophy, UsersRound } from 'lucide-react';
import { Badge, EmptyState, ProgressBar } from '../../components/ui';
import { Avatar, Callout, Card, Segmented, SkeletonCard } from '../../design/kit';
import { useLive } from '../../integration/live';
import {
  CLASSES_PATH, classModeShort, fetchClasses, fetchClassmates, fetchClassRanking,
  type ClassClassmates, type ClassDetail, type ClassRanking, type ClassRankingPeriod, type ClassSummary,
} from '../../integration/classes';
import { errorText } from '../exchanges/common';
import { ClassmateName } from '../classmate/ClassmateLink';

export function LevelTag({ level }: { level: string | null }) {
  return level ? <span className="cl-level" translate="no">{level}</span> : null;
}

export function ClassTags({ clazz }: { clazz: Pick<ClassSummary, 'mode' | 'levelCode' | 'archivedAt' | 'school'> }) {
  return (
    <span className="cl-tags">
      <LevelTag level={clazz.levelCode} />
      <Badge tone="neutral">{classModeShort[clazz.mode]}</Badge>
      {clazz.archivedAt && <Badge tone="neutral">Archivée</Badge>}
    </span>
  );
}

const learnersText = (count: number) => (count > 1 ? `${count} élèves` : `${count} élève`);

/** Fiche d'une classe en liste : lien vers sa page. */
export function ClassCard({ clazz }: { clazz: ClassSummary }) {
  return (
    <Link to={`${CLASSES_PATH}/${encodeURIComponent(clazz.id)}`} className={`cl-card${clazz.archivedAt ? ' is-archived' : ''}`}>
      <span className="cl-card-head"><strong translate="no">{clazz.name}</strong><ClassTags clazz={clazz} /></span>
      {clazz.description && <p translate="no">{clazz.description}</p>}
      <span className="cl-facts">
        <span><UsersRound size={15} aria-hidden="true" /> {learnersText(clazz.learnerCount)}</span>
        {clazz.school && <span><School size={15} aria-hidden="true" /> <span translate="no">{clazz.school.name}</span></span>}
        <span>Responsable : <span translate="no">{clazz.owner.name}</span></span>
      </span>
    </Link>
  );
}

export function ClassCards({ classes, label }: { classes: ClassSummary[]; label: string }) {
  return (
    <ul className="cl-cards lc-stagger" aria-label={label}>
      {classes.map((clazz) => <li key={clazz.id}><ClassCard clazz={clazz} /></li>)}
    </ul>
  );
}

/** Élèves et progression : tableau pour le personnel (retirés du classement marqués), fiches pour l'élève. */
export function ClassmatesPanel({ token, clazz, staff }: { token: string; clazz: ClassDetail; staff: boolean }) {
  const live = useLive<ClassClassmates>(`classes:classmates:${clazz.id}`, () => fetchClassmates(token, clazz.id),
    { kinds: ['classes', 'school', 'learner'], minGapMs: 1500 });
  const list = live.data;
  if (live.loading) return <SkeletonCard lines={4} label="Chargement des élèves…" />;
  if (!list) return <Callout tone="warning">{live.error ? errorText(live.error) : 'La liste des élèves est momentanément indisponible.'}</Callout>;
  if (!list.classmates.length) {
    return <EmptyState title="Pas encore d’élève" icon={<UsersRound size={26} />}
      description={staff ? 'Ajoutez des élèves depuis l’onglet « Réglages ».' : 'Vos camarades apparaîtront ici.'} />;
  }
  if (!staff) {
    return (
      <ul className="sc-mates" aria-label="Élèves de la classe">
        {list.classmates.map((mate) => (
          <li key={mate.learnerId} className={`sc-mate${mate.me ? ' is-me' : ''}`}>
            <div className="sc-mate-head">
              <Avatar name={mate.name} src={mate.photoUrl} id={mate.learnerId} size={40} />
              <span>
                <strong><ClassmateName id={mate.learnerId} name={mate.name} me={mate.me} />{mate.me && <> (vous)</>}</strong>
                <small>{mate.currentLevel ? <>Niveau en cours <LevelTag level={mate.currentLevel} /></> : 'Pas de parcours en cours'}</small>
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
          </li>
        ))}
      </ul>
    );
  }
  return (
    <Card flush aria-label="Élèves et progression">
      <table className="cl-table">
        <caption className="sr-only">Élèves de la classe et leur progression</caption>
        <thead>
          <tr><th scope="col">Élève</th><th scope="col">Niveau en cours</th><th scope="col">Niveau visé</th><th scope="col">Progression</th>
            <th scope="col">Séances</th><th scope="col">Cette semaine</th></tr>
        </thead>
        <tbody>
          {list.classmates.map((mate) => (
            <tr key={mate.learnerId}>
              <td className="cl-name">
                <span className="cl-person">
                  <Avatar name={mate.name} src={mate.photoUrl} id={mate.learnerId} size={32} />
                  <Link to={`/espace/eleves/${encodeURIComponent(mate.learnerId)}`}><strong translate="no">{mate.name}</strong></Link>
                  {mate.hidden && <span title="Retiré du classement : les autres élèves ne le voient pas"><EyeOff size={15} aria-label="Retiré du classement" /></span>}
                </span>
              </td>
              <td><span className="cl-cell-label">Niveau en cours</span>{mate.currentLevel ? <LevelTag level={mate.currentLevel} /> : '—'}</td>
              <td><span className="cl-cell-label">Niveau visé</span>{mate.targetLevel ? <LevelTag level={mate.targetLevel} /> : '—'}</td>
              <td>
                <span className="cl-cell-label">Progression</span>
                {mate.progressPercent !== null ? (
                  <span className="cl-progress"><span>{`${mate.progressPercent} %`}</span>
                    <ProgressBar value={mate.progressPercent} label={`Progression de ${mate.name}`} /></span>
                ) : 'Pas de parcours'}
              </td>
              <td><span className="cl-cell-label">Séances</span>{`${mate.sessionsDone} / ${mate.sessionsPlanned}`}</td>
              <td><span className="cl-cell-label">Cette semaine</span>{`${mate.weekPoints} pts`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

const periods: { value: ClassRankingPeriod; label: string }[] = [{ value: 'progress', label: 'Progression' }, { value: 'week', label: 'Cette semaine' }];

export function ClassRankingPanel({ token, clazz, learner }: { token: string; clazz: ClassDetail; learner: boolean }) {
  const [period, setPeriod] = useState<ClassRankingPeriod>('progress');
  const live = useLive<ClassRanking>(`classes:ranking:${clazz.id}:${period}`, () => fetchClassRanking(token, clazz.id, period),
    { kinds: ['classes', 'school', 'learner'], minGapMs: 1500 });
  const ranking = live.data;
  if (live.loading) return <SkeletonCard lines={5} label="Chargement du classement…" />;
  if (!ranking) return <Callout tone="warning">{live.error ? errorText(live.error) : 'Le classement est momentanément indisponible.'}</Callout>;
  const shared = (rank: number) => ranking.rows.filter((row) => row.rank === rank).length > 1;
  return (
    <Card title="Classement de la classe" icon={<Trophy size={18} />}
      description={learner ? 'Entre les élèves de la classe. Vous vous y voyez toujours.' : 'Entre les élèves de la classe. Les professeurs n’y figurent pas.'}>
      <div className="sc-ranking-bar">
        <Segmented<ClassRankingPeriod> label="Période du classement" value={period} options={periods} onChange={setPeriod} />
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
              <span className="sc-rank-value">{period === 'week' ? `${row.value} pts` : `${row.value} %`}</span>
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

/** Onglet « Classes » de « Mon école » (professeurs) : classes de l'école, archivées à la demande. */
export function SchoolClassesPanel({ token, schoolId }: { token: string; schoolId: string }) {
  const [archived, setArchived] = useState(false);
  const live = useLive<ClassSummary[]>(`classes:school:${schoolId}:${archived}`, () => fetchClasses(token, { schoolId, archived }),
    { kinds: ['classes', 'school'] });
  return (
    <Card title="Classes de l’école" icon={<UsersRound size={18} />}
      description="Tout professeur de l’école peut y mettre tout élève de l’école ; le principal gère toutes les classes."
      action={<Link className="btn btn-outline btn-sm" to={CLASSES_PATH}>Mes classes</Link>}>
      <label className="cl-hint"><input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} /> Afficher les classes archivées</label>
      {live.loading ? <SkeletonCard lines={3} label="Chargement des classes…" />
        : !live.data ? <Callout tone="warning">{live.error ? errorText(live.error) : 'Les classes sont momentanément indisponibles.'}</Callout>
        : live.data.length ? <ClassCards classes={live.data} label="Classes de l’école" />
        : <EmptyState title="Aucune classe pour le moment" icon={<Archive size={26} />}
            description="Les classes créées par les professeurs de l’école apparaîtront ici." />}
    </Card>
  );
}
