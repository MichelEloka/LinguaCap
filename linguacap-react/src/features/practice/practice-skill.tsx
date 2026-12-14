/**
 * Séries d'un type (/espace/exercices/<niveau>/<type>) : progression du type, filtres (Toutes, À revoir, À faire,
 * Réussies) et thèmes ; la liste montre d'abord les séries « à revoir », puis « à faire » dans l'ordre de difficulté,
 * enfin les séries réussies. Productions écrites et orales : grille visible avant, retour du professeur.
 */
import { useMemo, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Flag, ListTodo, Scale, Trophy, UserRound } from 'lucide-react';
import { Callout, Card, Chip, Facts, ProgressRing, Segmented, SkeletonCard } from '../../design/kit';
import {
  isPracticeSkill, practiceGroupOf, practiceGroups, practiceLevelHref, practiceSeriesHref, practiceSkillHints, productionSkills, tagKind, tagLabel,
  type PracticeSeries, type PracticeSkillView,
} from '../../integration/practice';
import { EmptyScene } from '../pilot/learner-common';
import { bucketOf, PracticeError, SeriesMeta, SeriesState, SkillTile, usePractice, type SeriesBucket } from './practice-common';
import '../pilot/learner-session.css';

type Filter = 'all' | SeriesBucket;
const bucketTitles: Record<SeriesBucket, { title: string; icon: typeof Flag }> = {
  review: { title: 'À revoir', icon: Flag }, todo: { title: 'À faire', icon: ListTodo }, done: { title: 'Réussies', icon: Trophy },
};

function SeriesCard({ level, view, series }: { level: string; view: PracticeSkillView; series: PracticeSeries }) {
  const number = view.series.indexOf(series) + 1;
  const bucket = bucketOf(series);
  return (
    <Link className={`xs-series is-${bucket}`} to={practiceSeriesHref(level, view.skill, series.activityId)}>
      <span className="xs-series-num" aria-hidden="true">{String(number).padStart(2, '0')}</span>
      <span className="xs-series-main">
        <strong>{series.title}</strong>
        <SeriesMeta series={series} />
        {series.tags.length > 0 && (
          <span className="xs-series-tags">{series.tags.slice(0, 3).map((tag) => <span key={tag} className={`xs-tag is-${tagKind(tag)}`}>{tagLabel(tag)}</span>)}</span>
        )}
      </span>
      <span className="xs-series-end">
        {series.proposed && <span className="xs-proposed"><UserRound size={12} aria-hidden="true" />Proposée</span>}
        <SeriesState series={series} />
        <ChevronRight size={18} aria-hidden="true" className="xs-chevron" />
      </span>
    </Link>
  );
}

export function PracticeSkillPage({ token }: { token: string }) {
  const { level = '', skill = '' } = useParams();
  const { overview, error, reload } = usePractice(token, level);
  const [filter, setFilter] = useState<Filter>('all');
  const [tag, setTag] = useState<string | null>(null);
  const view = isPracticeSkill(skill) ? overview?.skills.find((item) => item.skill === skill) : undefined;

  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const series of view?.series ?? []) for (const name of series.tags) counts.set(name, (counts.get(name) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([name]) => name);
  }, [view]);

  if (!isPracticeSkill(skill)) return <Navigate to={practiceLevelHref(level)} replace />;
  const back = <Link className="study-back" to={practiceLevelHref(level)}><ArrowLeft size={16} aria-hidden="true" /> Exercices · {level.toUpperCase()}</Link>;
  if (!overview) {
    return <div className="xs-page lc-enter">{back}{error ? <PracticeError message={error} onRetry={reload} /> : <><SkeletonCard lines={3} label="Chargement des séries…" /><SkeletonCard lines={6} /></>}</div>;
  }
  if (!view) {
    return (
      <div className="xs-page lc-enter">{back}
        <Card><EmptyScene art="books" title="Pas encore de séries de ce type" description={`Ce type d’exercices n’est pas encore proposé au niveau ${level.toUpperCase()}.`}
          action={<Link className="btn btn-soft btn-sm" to={practiceLevelHref(level)}>Voir les autres types</Link>} /></Card>
      </div>
    );
  }

  const production = productionSkills.includes(view.skill);
  const group = practiceGroups.find((item) => item.id === practiceGroupOf[view.skill]);
  const counts: Record<SeriesBucket, number> = { review: 0, todo: 0, done: 0 };
  for (const series of view.series) counts[bucketOf(series)] += 1;
  const visible = view.series.filter((series) => (filter === 'all' || bucketOf(series) === filter) && (!tag || series.tags.includes(tag)));
  const ordered = (bucket: SeriesBucket) => visible.filter((series) => bucketOf(series) === bucket)
    .sort((a, b) => (bucket === 'todo' ? a.difficulty - b.difficulty : 0) || view.series.indexOf(a) - view.series.indexOf(b));
  const groups = (['review', 'todo', 'done'] as const).map((bucket) => ({ bucket, items: ordered(bucket) })).filter((entry) => entry.items.length);

  return (
    <div className="xs-page lc-enter">
      {back}
      <header className={`xs-skill-hero xs-tone-${view.skill}`}>
        <SkillTile skill={view.skill} size="lg" />
        <div className="xs-skill-hero-text">
          <p className="xs-kicker">{level.toUpperCase()} · {group?.label}</p>
          <h1>{view.label}</h1>
          <p>{practiceSkillHints[view.skill]}</p>
        </div>
        <div className="xs-skill-hero-stats">
          <ProgressRing value={view.seriesCount ? (view.done / view.seriesCount) * 100 : 0} size={64} stroke={7} color="var(--brand)"
            label={`${view.done} séries faites sur ${view.seriesCount}`}>
            <span className="xs-ring-big"><strong>{view.done}</strong><small>/{view.seriesCount}</small></span>
          </ProgressRing>
          <Facts items={[
            { label: 'Séries', value: view.seriesCount },
            { label: 'Moyenne', value: view.averagePercent !== null ? `${view.averagePercent} %` : '—' },
            { label: 'À revoir', value: view.toReview },
          ]} />
        </div>
      </header>

      {production && (
        <Callout tone="info" title="Corrigé sur grille">
          Chaque production est notée sur 20 points par votre professeur ou votre correcteur ; la grille est visible avant l’envoi. Sans correcteur, elle vous sert d’auto-évaluation.
        </Callout>
      )}

      <div className="xs-filters">
        <Segmented<Filter> label="Filtrer les séries" value={filter} onChange={setFilter} options={[
          { value: 'all', label: `Toutes · ${view.series.length}` },
          { value: 'review', label: `À revoir · ${counts.review}` },
          { value: 'todo', label: `À faire · ${counts.todo}` },
          { value: 'done', label: `Réussies · ${counts.done}` },
        ]} />
        {tags.length > 1 && (
          <div className="xs-tags" role="group" aria-label="Thèmes et notions">
            {tags.map((name) => <Chip key={name} selected={tag === name} onClick={() => setTag(tag === name ? null : name)}>{tagLabel(name)}</Chip>)}
          </div>
        )}
      </div>

      {groups.length === 0 ? (
        <Card><EmptyScene art="search" compact title="Aucune série dans ce filtre" description="Choisissez un autre filtre ou un autre thème."
          action={<button type="button" className="btn btn-soft btn-sm" onClick={() => { setFilter('all'); setTag(null); }}>Tout afficher</button>} /></Card>
      ) : groups.map(({ bucket, items }) => {
        const Icon = bucketTitles[bucket].icon;
        return (
          <section key={bucket} className={`xs-bucket is-${bucket}`} aria-labelledby={`xs-bucket-${bucket}`}>
            <h2 id={`xs-bucket-${bucket}`} className="xs-bucket-title"><Icon size={16} aria-hidden="true" />{bucketTitles[bucket].title}<span>{items.length}</span></h2>
            <div className="xs-series-list lc-stagger">{items.map((series) => <SeriesCard key={series.activityId} level={level} view={view} series={series} />)}</div>
          </section>
        );
      })}

      {production && <p className="xs-foot-note"><Scale size={14} aria-hidden="true" /> Vos productions d’entraînement arrivent chez votre professeur avec l’étiquette « Entraînement ».</p>}
    </div>
  );
}
