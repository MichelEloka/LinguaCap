/**
 * « Mes statistiques » (EVO-130) : temps de travail (jour, semaine, mois, tendance), régularité (série de jours, jours
 * actifs), séances et activités terminées, réussite par type d'exercice et par compétence (lecture, écoute, écrit,
 * oral), progression dans le niveau et vers l'objectif, examens du parcours et examens blancs, cartes (mots appris, à
 * revoir), comparaison avec la période précédente.
 *
 * Données : GET /tracking/stats (Suivi : temps, séances, activités, examens, examens blancs) et les routes existantes
 * (série, cartes, espace exercices, résultats des exercices, parcours), chacune facultative : une source indisponible
 * laisse sa carte vide sans bloquer la page. Graphiques faits maison (barres, calendrier, jauges), chacun avec son texte
 * équivalent et un tableau des données. Le professeur référent voit la même vue pour son élève (onglet « Statistiques »
 * de la fiche, `learnerId`), en lecture seule.
 */
import { useCallback, useEffect, useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Award, BarChart3, CalendarCheck, ClipboardCheck, Clock, Layers, ListChecks, Minus, Target, Timer,
} from 'lucide-react';
import { MeetingStatsCard } from '../meetings/MeetingPages';
import { PageHeading } from '../../components/ui';
import { Bars, Card, ProgressRing, Segmented, SkeletonCard } from '../../design/kit';
import { requestApi } from '../../integration/api';
import type { CardsOverview } from '../../integration/cards';
import { mockFamilyLabels } from '../../integration/followers';
import { useLiveSignal } from '../../integration/live';
import { practiceSkillLabels, type PracticeOverview } from '../../integration/practice';
import {
  competenceSkill, fetchLearnerStats, statsSkillLabels, statsSkills, trend, type LearnerStats, type StatsSkill,
} from '../../integration/stats';
import { examKindLabels, formatMinutes, levelLabel, type PathView } from '../../integration/v2';
import type { Grade } from '../../integration/v4';
import { errorText, plural } from '../exchanges/common';
import { StreakChip, useStreak } from '../streak/streak-ui';
import './stats.css';

type Scale = 'days' | 'weeks' | 'months';

/** Inscription à un niveau sans parcours en plusieurs niveaux (élèves inscrits avant les parcours). */
interface LevelEnrollment { levelCode: string; sessions: { status: string }[] }

interface Sources {
  stats: LearnerStats | null;
  practice: PracticeOverview | null;
  grades: Grade[] | null;
  path: PathView | null;
  enrollment: LevelEnrollment | null;
  cards: CardsOverview | null;
}

const narrowQuery = '(max-width: 620px)';
const subscribeNarrow = (listener: () => void) => {
  const query = window.matchMedia(narrowQuery);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
};
/** Téléphone : graphique des jours resserré sur une semaine. */
const useNarrow = () => useSyncExternalStore(subscribeNarrow, () => window.matchMedia(narrowQuery).matches, () => false);

const weekdayShort = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' });
const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const monthShort = new Intl.DateTimeFormat('fr-FR', { month: 'short' });
const monthLong = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const dayLong = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' });
const dateOf = (value: string) => new Date(value.length === 10 ? `${value}T12:00:00` : value.length === 7 ? `${value}-15T12:00:00` : value);
const clean = (text: string) => text.replace('.', '');

/** Lecture des sources de la page ; une source en échec vaut null (sa carte l'explique). */
function useSources(token: string, learnerId?: string | null) {
  const [sources, setSources] = useState<Sources | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const query = learnerId ? `?learnerId=${encodeURIComponent(learnerId)}` : '';
  useLiveSignal(['learner', 'results', 'cards', 'path', 'streak'], () => setReload((count) => count + 1),
    { learner: learnerId ?? null, minGapMs: 3_000 });
  useEffect(() => {
    let active = true;
    const optional = <T,>(promise: Promise<T>) => promise.catch(() => null);
    Promise.all([
      fetchLearnerStats(token, learnerId).then((value) => ({ value, failure: null }), (failure: unknown) => ({ value: null, failure })),
      optional(requestApi<PracticeOverview>(`/learning/practice${query}`, token)),
      optional(requestApi<Grade[]>(`/assessments/results${query}`, token)),
      optional(requestApi<PathView | null>(`/learning/path${query}`, token)),
      optional(requestApi<LevelEnrollment | null>(`/learning/enrollment${query}`, token)),
      optional(requestApi<CardsOverview>(`/learning/cards/summary${query}`, token)),
    ]).then(([stats, practice, grades, path, enrollment, cards]) => {
      if (!active) return;
      setError(stats.failure ? errorText(stats.failure) : '');
      setSources({ stats: stats.value, practice, grades, path, enrollment, cards });
    });
    return () => { active = false; };
  }, [token, learnerId, query, reload]);
  return { sources, error, retry: useCallback(() => setReload((count) => count + 1), []) };
}

/** Page de l'élève (`/espace/statistiques`). */
export function StatsPage({ token }: { token: string }) {
  return (
    <div className="st-page">
      <PageHeading title="Mes statistiques"
        description="Votre temps de travail, votre régularité et vos réussites, comparés à la période précédente." />
      <LearnerStatsView token={token} />
    </div>
  );
}

/** Vue des statistiques : l'élève connecté, ou `learnerId` pour son professeur (lecture seule). */
export function LearnerStatsView({ token, learnerId = null }: { token: string; learnerId?: string | null }) {
  const { sources, error, retry } = useSources(token, learnerId);
  const streak = useStreak(token, learnerId);
  if (!sources) {
    return <div className="st-grid" aria-busy="true"><SkeletonCard label="Chargement des statistiques…" /><SkeletonCard /><SkeletonCard /></div>;
  }
  const { stats } = sources;
  const self = !learnerId;
  return (
    <div className="st-view">
      {error && (
        <p className="inline-message warning" role="alert">
          {error} <button type="button" className="text-link" onClick={retry}>Réessayer</button>
        </p>
      )}
      {stats && <Summary stats={stats} />}
      <div className="st-grid">
        {stats && <WorkTime stats={stats} />}
        <Regularity stats={stats} streak={streak} />
        <Progress path={sources.path} enrollment={sources.enrollment} self={self} />
        <Skills stats={stats} practice={sources.practice} />
        <ExerciseTypes practice={sources.practice} grades={sources.grades} today={stats?.today ?? null} />
        <Exams stats={stats} />
        <Cards cards={sources.cards} self={self} />
        {/* EVO-137 : régularité des rencontres en visio avec le professeur (facultative, élève accompagné). */}
        <MeetingStatsCard token={token} learnerId={learnerId ?? undefined} />
      </div>
      {stats?.syncedAt && (
        <p className="st-freshness">Temps et séances actualisés le {dayLong.format(new Date(stats.syncedAt))} à {new Date(stats.syncedAt)
          .toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.</p>
      )}
    </div>
  );
}

// ——— Comparaison avec la période précédente ———

/** Texte de l'évolution, en phrases entières (chaque forme a sa traduction). */
function deltaText(value: number, days: 7 | 30): string {
  const amount = Math.abs(value);
  if (days === 7) {
    return value > 0 ? `en hausse de ${amount} % par rapport aux 7 jours précédents`
      : value < 0 ? `en baisse de ${amount} % par rapport aux 7 jours précédents` : 'stable par rapport aux 7 jours précédents';
  }
  return value > 0 ? `en hausse de ${amount} % par rapport aux 30 jours précédents`
    : value < 0 ? `en baisse de ${amount} % par rapport aux 30 jours précédents` : 'stable par rapport aux 30 jours précédents';
}

function Delta({ current, previous, days }: { current: number; previous: number; days: 7 | 30 }) {
  const value = trend(current, previous);
  if (value === null) return <span className="st-delta is-new">Nouveau</span>;
  const direction = value > 0 ? 'up' : value < 0 ? 'down' : 'same';
  const Icon = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : Minus;
  const text = deltaText(value, days);
  return (
    <span className={`st-delta is-${direction}`} title={text}>
      <Icon size={14} aria-hidden="true" />{direction === 'same' ? '=' : `${value > 0 ? '+' : '−'}${Math.abs(value)} %`}
      <span className="sr-only"> ({text})</span>
    </span>
  );
}

function Summary({ stats }: { stats: LearnerStats }) {
  const { last7, previous7, last30, previous30 } = stats.periods;
  const today = stats.days.at(-1);
  const tiles: { icon: ReactNode; label: string; value: string; current: number; previous: number; days: 7 | 30; note?: string }[] = [
    { icon: <Timer size={17} />, label: 'Temps de travail · 7 jours', value: formatMinutes(last7.minutes), current: last7.minutes, previous: previous7.minutes,
      days: 7, note: today ? `Aujourd’hui : ${formatMinutes(today.minutes)}` : undefined },
    { icon: <CalendarCheck size={17} />, label: 'Séances terminées · 30 jours', value: String(last30.sessions), current: last30.sessions,
      previous: previous30.sessions, days: 30 },
    { icon: <ListChecks size={17} />, label: 'Activités terminées · 30 jours', value: String(last30.activities), current: last30.activities,
      previous: previous30.activities, days: 30 },
    { icon: <Activity size={17} />, label: 'Jours actifs · 30 jours', value: `${last30.activeDays} / 30`, current: last30.activeDays,
      previous: previous30.activeDays, days: 30 },
  ];
  return (
    <section className="st-summary" aria-label="En bref, comparé à la période précédente">
      <ul className="st-tiles">
        {tiles.map((tile) => (
          <li key={tile.label} className="st-tile">
            <span className="st-tile-icon" aria-hidden="true">{tile.icon}</span>
            <span className="st-tile-text">
              <small>{tile.label}</small>
              <strong>{tile.value}</strong>
              <Delta current={tile.current} previous={tile.previous} days={tile.days} />
              {tile.note && <em>{tile.note}</em>}
            </span>
          </li>
        ))}
      </ul>
      <p className="st-total">Depuis le début : <strong>{formatMinutes(stats.totals.minutes)}</strong> de travail,{' '}
        {plural(stats.totals.sessions, 'séance terminée', 'séances terminées')}, {plural(stats.totals.activities, 'activité terminée', 'activités terminées')}.</p>
    </section>
  );
}

// ——— Temps de travail ———

/** Tableau des données d'un graphique, replié (texte équivalent détaillé). */
function DataTable({ caption, headers, rows }: { caption: string; headers: string[]; rows: (string | number)[][] }) {
  return (
    <details className="st-table">
      <summary>Voir les données en tableau</summary>
      <div className="st-table-scroll">
        <table>
          <caption className="sr-only">{caption}</caption>
          <thead><tr>{headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr></thead>
          <tbody>{rows.map((row) => <tr key={String(row[0])}>{row.map((cell, index) => index === 0
            ? <th key={index} scope="row">{cell}</th> : <td key={index}>{cell}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}

function WorkTime({ stats }: { stats: LearnerStats }) {
  const [scale, setScale] = useState<Scale>('days');
  const narrow = useNarrow();
  const shown = narrow ? 7 : 14;
  const series = scale === 'days'
    ? stats.days.slice(-shown).map((day, index, list) => ({ key: day.date, label: index === list.length - 1 ? 'auj.' : clean(weekdayShort.format(dateOf(day.date))),
      long: dayLong.format(dateOf(day.date)), ...day }))
    : scale === 'weeks'
      ? stats.weeks.map((week, index, list) => ({ key: week.weekStart, label: index === list.length - 1 ? 'Cette sem.' : clean(dayMonth.format(dateOf(week.weekStart))),
        long: `Semaine du ${dayLong.format(dateOf(week.weekStart))}`, ...week }))
      : stats.months.map((month) => ({ key: month.month, label: clean(monthShort.format(dateOf(month.month))), long: monthLong.format(dateOf(month.month)), ...month }));
  const title = scale === 'days' ? (narrow ? 'Minutes de travail des 7 derniers jours' : 'Minutes de travail des 14 derniers jours') : scale === 'weeks' ? 'Minutes de travail des 12 dernières semaines'
    : 'Minutes de travail des 6 derniers mois';
  const total = series.reduce((sum, item) => sum + item.minutes, 0);
  const half = Math.floor(series.length / 2);
  const first = series.slice(0, half).reduce((sum, item) => sum + item.minutes, 0);
  const second = series.slice(series.length - half).reduce((sum, item) => sum + item.minutes, 0);
  const direction = trend(second, first);
  return (
    <Card className="st-card st-time" title="Temps de travail" icon={<Clock size={18} />}
      description={`${formatMinutes(total)} sur la période affichée`}
      action={<Segmented<Scale> label="Période du graphique" value={scale} onChange={setScale}
        options={[{ value: 'days', label: 'Jours' }, { value: 'weeks', label: 'Semaines' }, { value: 'months', label: 'Mois' }]} />}>
      {total > 0 ? (
        <>
          <Bars label={title} height={150} data={series.map((item) => ({
            label: item.label, value: item.minutes, display: item.minutes ? formatMinutes(item.minutes).replace(' min', '') : '0', muted: item.minutes === 0,
          }))} />
          <p className="st-trend">{direction === null || direction === 0 ? 'Tendance : stable sur la période.'
            : direction > 0 ? `Tendance : en hausse (+${direction} % sur la seconde moitié de la période).`
            : `Tendance : en baisse (−${Math.abs(direction)} % sur la seconde moitié de la période).`}</p>
          <DataTable caption={title} headers={['Période', 'Temps de travail', 'Séances', 'Activités']}
            rows={series.map((item) => [item.long, formatMinutes(item.minutes), item.sessions, item.activities])} />
        </>
      ) : <p className="st-empty">Aucun temps de travail enregistré sur cette période : il apparaîtra dès vos premières activités.</p>}
    </Card>
  );
}

// ——— Régularité ———

function level(minutes: number) {
  return minutes <= 0 ? 0 : minutes < 15 ? 1 : minutes < 30 ? 2 : 3;
}

function Regularity({ stats, streak }: { stats: LearnerStats | null; streak: ReturnType<typeof useStreak> }) {
  const titleId = useId();
  const days = stats?.days ?? [];
  // Calendrier de cinq semaines, du lundi au dimanche : cases vides avant le premier jour affiché.
  const firstWeekday = days.length ? (dateOf(days[0].date).getDay() + 6) % 7 : 0;
  const active = days.filter((day) => day.minutes > 0 || day.sessions > 0).length;
  return (
    <Card className="st-card st-regularity" title="Régularité" icon={<CalendarCheck size={18} />}
      description={streak ? 'Jours prévus tenus d’affilée et jours de travail des cinq dernières semaines' : 'Jours de travail des cinq dernières semaines'}>
      {streak && (
        <div className="st-streak">
          <StreakChip current={streak.current} best={streak.best} />
          <p>{streak.current ? <>Série en cours : <strong>{plural(streak.current, 'jour', 'jours')}</strong></> : 'Pas de série en cours'}
            {streak.best > 0 && <> · record : {plural(streak.best, 'jour', 'jours')}</>}</p>
        </div>
      )}
      {days.length > 0 && (
        <>
          <div className="st-calendar-head" aria-hidden="true">{['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((day, index) => <span key={index}>{day}</span>)}</div>
          <div className="st-calendar" role="img" aria-labelledby={titleId}>
            {Array.from({ length: firstWeekday }, (_, index) => <span key={`vide-${index}`} className="st-day is-blank" />)}
            {days.map((day) => (
              <span key={day.date} className={`st-day is-${level(day.minutes)}${day.date === stats?.today ? ' is-today' : ''}`}
                title={`${dayLong.format(dateOf(day.date))} : ${day.minutes ? formatMinutes(day.minutes) : 'aucune activité'}`} />
            ))}
          </div>
          <p id={titleId} className="st-calendar-text">{plural(active, 'jour actif', 'jours actifs')} sur les {days.length} derniers jours.</p>
          <p className="st-legend" aria-hidden="true">
            <span><i className="st-day is-0" /> Aucun</span><span><i className="st-day is-1" /> Moins de 15 min</span>
            <span><i className="st-day is-2" /> 15 à 30 min</span><span><i className="st-day is-3" /> 30 min et plus</span>
          </p>
        </>
      )}
      {!streak && !days.length && <p className="st-empty">La régularité apparaîtra avec vos premières séances.</p>}
    </Card>
  );
}

// ——— Progression ———

function Progress({ path, enrollment, self }: { path: PathView | null; enrollment: LevelEnrollment | null; self: boolean }) {
  const started = path && path.status !== 'draft' && path.status !== 'withdrawn';
  if (!started && enrollment?.sessions?.length) {
    const done = enrollment.sessions.filter((session) => session.status === 'completed').length;
    const total = enrollment.sessions.length;
    const percent = Math.round((done / total) * 100);
    return (
      <Card className="st-card st-progress" title="Progression" icon={<Target size={18} />} description={`Niveau ${enrollment.levelCode}`}>
        <div className="st-rings">
          <div className="st-ring">
            <ProgressRing value={percent} size={96} stroke={9} label={`Niveau ${enrollment.levelCode} : ${percent} % des séances terminées`}>
              <span className="st-ring-label"><strong>{percent} %</strong><small>{enrollment.levelCode}</small></span>
            </ProgressRing>
            <p><strong>Niveau en cours</strong><span>{levelLabel(enrollment.levelCode)} · {done} / {plural(total, 'séance', 'séances')}</span></p>
          </div>
        </div>
      </Card>
    );
  }
  if (!path || !started) {
    return (
      <Card className="st-card st-progress" title="Progression" icon={<Target size={18} />}>
        <p className="st-empty">{self ? 'Votre progression apparaîtra quand votre parcours aura commencé.' : 'Pas encore de parcours commencé.'}</p>
        {self && <Link className="text-link" to="/espace/planning">Voir mon planning <ArrowRight size={14} aria-hidden="true" /></Link>}
      </Card>
    );
  }
  const steps = path.steps ?? [];
  const current = steps.find((step) => step.status === 'active') ?? steps.find((step) => step.status === 'planned') ?? steps.at(-1) ?? null;
  const levelPercent = current && current.sessionsTotal ? Math.round((current.sessionsCompleted / current.sessionsTotal) * 100) : 0;
  const done = steps.reduce((sum, step) => sum + step.sessionsCompleted, 0);
  const planned = steps.reduce((sum, step) => sum + step.sessionsTotal, 0);
  const goalPercent = planned ? Math.round((done / planned) * 100) : 0;
  const levelsDone = steps.filter((step) => step.status === 'completed').length;
  return (
    <Card className="st-card st-progress" title="Progression" icon={<Target size={18} />}
      description={path.targetDate ? `Objectif ${path.targetLevel} le ${dayLong.format(dateOf(path.targetDate))}` : `Objectif ${path.targetLevel}`}>
      <div className="st-rings">
        {current && (
          <div className="st-ring">
            <ProgressRing value={levelPercent} size={96} stroke={9} label={`Niveau ${current.levelCode} : ${levelPercent} % des séances terminées`}>
              <span className="st-ring-label"><strong>{levelPercent} %</strong><small>{current.levelCode}</small></span>
            </ProgressRing>
            <p><strong>Niveau en cours</strong><span>{levelLabel(current.levelCode)} · {current.sessionsCompleted} / {plural(current.sessionsTotal, 'séance', 'séances')}</span></p>
          </div>
        )}
        <div className="st-ring">
          <ProgressRing value={goalPercent} size={96} stroke={9} color="var(--accent)" label={`Vers l’objectif ${path.targetLevel} : ${goalPercent} % des séances terminées`}>
            <span className="st-ring-label"><strong>{goalPercent} %</strong><small>{path.targetLevel}</small></span>
          </ProgressRing>
          <p><strong>Vers l’objectif</strong><span>{done} / {plural(planned, 'séance', 'séances')} · {plural(levelsDone, 'niveau validé', 'niveaux validés')}</span></p>
        </div>
      </div>
    </Card>
  );
}

// ——— Réussite par compétence et par type d'exercice ———

function Meter({ value }: { value: number | null }) {
  if (value === null) return <span className="st-none">—<span className="sr-only"> pas encore de résultat</span></span>;
  return (
    <span className={`st-meter${value >= 70 ? ' is-good' : value < 50 ? ' is-low' : ''}`}>
      <i aria-hidden="true" style={{ ['--p' as string]: `${value}%` }} />
      <strong>{value} %</strong>
    </span>
  );
}

function Skills({ stats, practice }: { stats: LearnerStats | null; practice: PracticeOverview | null }) {
  const exam: Partial<Record<StatsSkill, number>> = {};
  for (const item of stats?.competences ?? []) {
    const skill = competenceSkill[item.competence];
    if (skill) exam[skill] = item.percent;
  }
  const mock: Partial<Record<StatsSkill, number>> = {};
  for (const section of stats?.mocks[0]?.sections ?? []) mock[competenceSkill[section.section]] = section.percent;
  const exercises: Partial<Record<StatsSkill, number>> = {};
  for (const skill of practice?.skills ?? []) {
    const target = competenceSkill[skill.skill];
    if (target && skill.averagePercent !== null) exercises[target] = skill.averagePercent;
  }
  const rows = statsSkills.map((skill) => {
    const values = [exercises[skill], exam[skill], mock[skill]].filter((value): value is number => typeof value === 'number');
    return { skill, exercises: exercises[skill] ?? null, exam: exam[skill] ?? null, mock: mock[skill] ?? null,
      average: values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null };
  });
  const any = rows.some((row) => row.average !== null);
  return (
    <Card className="st-card st-skills" title="Réussite par compétence" icon={<BarChart3 size={18} />}
      description="Moyenne des exercices de l’espace exercices, du dernier examen corrigé et du dernier examen blanc">
      {any ? (
        <div className="st-table-scroll">
          <table className="st-skill-table">
            <caption className="sr-only">Réussite par compétence, en pourcentage</caption>
            <thead><tr><th scope="col">Compétence</th><th scope="col">Moyenne</th><th scope="col">Exercices</th><th scope="col">Examen</th><th scope="col">Examen blanc</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.skill}>
                  <th scope="row">{statsSkillLabels[row.skill]}</th>
                  <td><Meter value={row.average} /></td>
                  <td><span className="st-cell-label">Exercices</span>{row.exercises === null ? '—' : `${row.exercises} %`}</td>
                  <td><span className="st-cell-label">Examen</span>{row.exam === null ? '—' : `${row.exam} %`}</td>
                  <td><span className="st-cell-label">Examen blanc</span>{row.mock === null ? '—' : `${row.mock} %`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="st-empty">Les compétences apparaîtront après les premiers exercices notés ou le premier bilan.</p>}
    </Card>
  );
}

function average(grades: Grade[]) {
  const scored = grades.filter((grade) => grade.total > 0);
  return scored.length ? Math.round(scored.reduce((sum, grade) => sum + (grade.correct / grade.total) * 100, 0) / scored.length) : null;
}

function ExerciseTypes({ practice, grades, today }: { practice: PracticeOverview | null; grades: Grade[] | null; today: string | null }) {
  const course = (grades ?? []).filter((grade) => grade.kind === 'quiz');
  const end = today ? dateOf(today).getTime() + 12 * 3_600_000 : Date.now();
  const within = (grade: Grade, from: number, to: number) => {
    const at = end - Date.parse(grade.submittedAt);
    return at >= from * 86_400_000 && at < to * 86_400_000;
  };
  const recent = average(course.filter((grade) => within(grade, 0, 30)));
  const before = average(course.filter((grade) => within(grade, 30, 60)));
  const skills = (practice?.skills ?? []).filter((skill) => skill.done > 0 || skill.averagePercent !== null);
  const rows = [
    ...(course.length ? [{ key: 'cours', label: 'Exercices des cours', value: average(course), detail: plural(course.length, 'exercice corrigé', 'exercices corrigés') }] : []),
    ...skills.map((skill) => ({ key: skill.skill, label: practiceSkillLabels[skill.skill], value: skill.averagePercent,
      detail: `${plural(skill.done, 'série faite', 'séries faites')}${skill.toReview ? ` · ${skill.toReview} à revoir` : ''}` })),
  ];
  return (
    <Card className="st-card st-types" title="Réussite par type d’exercice" icon={<ListChecks size={18} />}
      description="Exercices des cours et séries de l’espace exercices">
      {rows.length ? (
        <>
          <ul className="st-bars-list">
            {rows.map((row) => (
              <li key={row.key}>
                <span className="st-bar-label"><strong>{row.label}</strong><small>{row.detail}</small></span>
                <Meter value={row.value} />
              </li>
            ))}
          </ul>
          {recent !== null && (
            <p className="st-trend">Exercices des cours, 30 derniers jours : <strong>{recent} %</strong>
              {before !== null && <> ({recent >= before ? '+' : '−'}{Math.abs(recent - before)} point{Math.abs(recent - before) > 1 ? 's' : ''} par rapport aux 30 jours précédents)</>}.</p>
          )}
        </>
      ) : <p className="st-empty">Aucun exercice corrigé pour l’instant.</p>}
    </Card>
  );
}

// ——— Examens ———

function Exams({ stats }: { stats: LearnerStats | null }) {
  const exams = [...(stats?.exams ?? [])].reverse();
  const mocks = stats?.mocks ?? [];
  return (
    <Card className="st-card st-exams" title="Examens" icon={<ClipboardCheck size={18} />}
      description="Bilans, examens de passage et examens blancs corrigés">
      {exams.length || mocks.length ? (
        <ul className="st-exam-list">
          {exams.map((exam) => (
            <li key={`${exam.levelCode}-${exam.kind}`}>
              <Award size={16} aria-hidden="true" />
              <span><strong>{examKindLabels[exam.kind]} {exam.levelCode}</strong>
                <small>{exam.gradedAt ? dayLong.format(new Date(exam.gradedAt)) : 'Date inconnue'}{exam.decision === 'validated' ? ' · validé'
                  : exam.decision === 'to_consolidate' ? ' · à consolider' : ''}</small></span>
              <Meter value={exam.percent} />
            </li>
          ))}
          {mocks.map((mock, index) => (
            <li key={`blanc-${index}`}>
              <ClipboardCheck size={16} aria-hidden="true" />
              <span><strong>Examen blanc {mockFamilyLabels[mock.family] ?? mock.family} {mock.levelCode}</strong>
                <small>{mock.gradedAt ? dayLong.format(new Date(mock.gradedAt)) : ''}{mock.passed === true ? ' · réussi' : mock.passed === false ? ' · pas encore réussi'
                  : mock.percent === null ? ' · correction en cours' : ''}</small></span>
              <Meter value={mock.percent} />
            </li>
          ))}
        </ul>
      ) : <p className="st-empty">Aucun examen corrigé pour l’instant : les bilans et les examens blancs s’afficheront ici.</p>}
    </Card>
  );
}

// ——— Cartes ———

function Cards({ cards, self }: { cards: CardsOverview | null; self: boolean }) {
  if (!cards) {
    return (
      <Card className="st-card st-cards" title="Cartes de révision" icon={<Layers size={18} />}>
        <p className="st-empty">Le bilan des cartes est indisponible pour le moment.</p>
      </Card>
    );
  }
  const { summary } = cards;
  const facts = [
    { label: 'Mots appris', value: summary.learned },
    { label: 'À revoir aujourd’hui', value: summary.due },
    { label: 'En apprentissage', value: summary.learning },
    { label: 'Cartes au total', value: summary.total },
  ];
  return (
    <Card className="st-card st-cards" title="Cartes de révision" icon={<Layers size={18} />}
      description={cards.retention30d === null ? 'Aucune révision ces 30 derniers jours'
        : `Réussite des révisions sur 30 jours : ${Math.round(cards.retention30d * 100)} %`}>
      <dl className="st-facts">
        {facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}
      </dl>
      {self && summary.due > 0 && <Link className="btn btn-soft btn-sm" to="/espace/cartes">Réviser mes cartes <ArrowRight size={15} aria-hidden="true" /></Link>}
    </Card>
  );
}
