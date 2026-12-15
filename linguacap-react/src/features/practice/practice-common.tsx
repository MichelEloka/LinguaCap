/**
 * Éléments partagés de l'espace exercices : lecture de GET /learning/practice (toujours relue à l'ouverture d'un écran,
 * l'écran précédent s'affiche en attendant), couleurs et icônes des types, état d'une série, difficulté, mention des
 * certifications.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  AudioLines, BookA, BookOpenText, Check, Clock, Flag, Headphones, Hourglass, Info, Mic, PenLine, ListChecks, Puzzle, RotateCcw, type LucideIcon,
} from 'lucide-react';
import { Callout } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  certificationDisclaimer, certificationMention, certificationPartHref, difficultyLabels, isPracticeSkill, mockRecommendationFamily, practiceLevelHref,
  practiceSeriesHref, practiceSkills, resultPercent, type CertificationSection, type PracticeOverview, type PracticeRecommendationItem, type PracticeSeries,
  type PracticeSkill, type PracticeSkillView,
} from '../../integration/practice';
import { missionDecisionLabels } from '../../integration/v4';
import { isMockKey, mockFamilyHref, mockSubjectHref } from '../../integration/blancs';
import './practice.css';
import { useLiveTick } from '../../integration/live';

export function errorText(error: unknown) {
  return error instanceof Error && error.name !== 'TimeoutError' && error.message ? error.message : 'Le service est momentanément indisponible. Réessayez.';
}
export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;
export function minutesText(total: number) {
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${hours} h ${String(rest).padStart(2, '0')}` : `${hours} h`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Lecture de la vue (cache par élève et par niveau)
// ---------------------------------------------------------------------------------------------------------------------

const cache = new Map<string, PracticeOverview>();
const cacheKey = (learnerId: string | undefined, level: string | null | undefined) => `${learnerId ?? 'moi'}|${(level ?? '').toUpperCase()}`;

/**
 * Vue de l'espace pour un niveau (null : niveau choisi par le serveur). L'écran affiche tout de suite la dernière vue connue
 * du même niveau, puis la vue relue ; `reload()` relit après une remise.
 */
export function usePractice(token: string, level?: string | null, learnerId?: string) {
  const key = cacheKey(learnerId, level);
  const [loaded, setLoaded] = useState<{ key: string; view: PracticeOverview } | null>(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  // EVO-080 : propositions, résultats et parcours changés ailleurs (équipe, autre appareil) : relus en direct.
  const live = useLiveTick(['recommendations', 'results', 'learner', 'path'], { learner: learnerId ?? null, minGapMs: 1500 });
  useEffect(() => {
    let active = true;
    setError('');
    const params = new URLSearchParams();
    if (level) params.set('level', level.toUpperCase());
    if (learnerId) params.set('learnerId', learnerId);
    // « ? » littéral et aucun gabarit imbriqué : tests/contract.spec.ts lit ce chemin (une requête vide est sans effet).
    requestApi<PracticeOverview>(`/learning/practice?${params.toString()}`, token).then((view) => {
      if (!active) return;
      cache.set(key, view);
      if (view.level) cache.set(cacheKey(learnerId, view.level), view);
      setLoaded({ key, view });
    }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, key, level, learnerId, version, live]);
  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const overview = loaded?.key === key ? loaded.view : cache.get(key) ?? null;
  return { overview, error, reload, fresh: loaded?.key === key };
}

// ---------------------------------------------------------------------------------------------------------------------
// Types, épreuves, couleurs
// ---------------------------------------------------------------------------------------------------------------------

export const skillIcons: Record<PracticeSkill, LucideIcon> = {
  vocabulaire: BookA, grammaire: Puzzle, lecture: BookOpenText, ecoute: Headphones, prononciation: AudioLines, ecrit: PenLine, oral: Mic,
};
export const sectionSkill: Record<CertificationSection, PracticeSkill> = { lesen: 'lecture', hoeren: 'ecoute', schreiben: 'ecrit', sprechen: 'oral' };

/** Tuile d'icône d'un type (couleur propre à chaque type, `--xs`). */
export function SkillTile({ skill, size = 'md' }: { skill: PracticeSkill; size?: 'sm' | 'md' | 'lg' }) {
  const Icon = skillIcons[skill];
  return <span className={`xs-tile xs-tone-${skill} is-${size}`} aria-hidden="true"><Icon size={size === 'lg' ? 24 : size === 'sm' ? 15 : 19} /></span>;
}

export const orderedSkills = (overview: PracticeOverview | null) =>
  [...(overview?.skills ?? [])].sort((a, b) => practiceSkills.indexOf(a.skill) - practiceSkills.indexOf(b.skill));

/** Repère de difficulté : trois points, le libellé pour les lecteurs d'écran et au survol. */
export function Difficulty({ value }: { value: number }) {
  const label = difficultyLabels[value] ?? 'Niveau';
  return (
    <span className={`xs-difficulty is-${value}`} title={label}>
      <span aria-hidden="true">{[1, 2, 3].map((dot) => <i key={dot} className={dot <= value ? 'is-on' : undefined} />)}</span>
      <span className="xs-difficulty-label">{label}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// État d'une série
// ---------------------------------------------------------------------------------------------------------------------

export type SeriesBucket = 'review' | 'todo' | 'done';
/** Classement d'une série : à revoir, à faire, réussie (une production envoyée compte comme faite). */
export function bucketOf(series: PracticeSeries): SeriesBucket {
  if (series.toReview) return 'review';
  if (series.lastResult) return 'done';
  if (series.mission && series.mission.status !== 'draft') return 'done';
  return 'todo';
}
export const isDone = (series: PracticeSeries) => bucketOf(series) !== 'todo';

/** Pastille d'état d'une série : score, production envoyée ou corrigée, à faire. */
export function SeriesState({ series, compact = false }: { series: PracticeSeries; compact?: boolean }) {
  const mission = series.mission;
  if (series.kind === 'mission' && mission && mission.status !== 'draft') {
    if (mission.status === 'reviewed' && mission.score !== null && mission.maxScore) {
      const ok = !series.toReview;
      return <span className={`xs-state ${ok ? 'is-good' : 'is-low'}`}>{ok ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : <RotateCcw size={13} aria-hidden="true" />}
        {mission.score}/{mission.maxScore}{!compact && !ok ? ` · ${missionDecisionLabels.to_redo}` : ''}</span>;
    }
    return <span className="xs-state is-sent"><Hourglass size={13} aria-hidden="true" />{mission.status === 'sent' ? 'Envoyée' : 'En correction'}</span>;
  }
  if (series.lastResult) {
    const percent = resultPercent(series.lastResult);
    const tone = series.toReview ? 'is-low' : percent >= 80 ? 'is-good' : 'is-mid';
    return <span className={`xs-state ${tone}`}>{series.toReview ? <Flag size={12} aria-hidden="true" /> : <Check size={13} strokeWidth={3} aria-hidden="true" />}
      {series.lastResult.correct}/{series.lastResult.total}</span>;
  }
  if (mission?.status === 'draft') return <span className="xs-state is-todo"><PenLine size={12} aria-hidden="true" />Brouillon</span>;
  return <span className="xs-state is-todo">À faire</span>;
}

/** Série suivante d'un type : une série à revoir, sinon la plus simple à faire ; jamais la série en cours. */
export function nextSeries(skill: PracticeSkillView | undefined, currentId: string): PracticeSeries | undefined {
  if (!skill) return undefined;
  const others = skill.series.filter((item) => item.activityId !== currentId);
  const current = skill.series.findIndex((item) => item.activityId === currentId);
  const after = (item: PracticeSeries) => skill.series.indexOf(item) > current;
  return others.find((item) => bucketOf(item) === 'review')
    ?? others.filter((item) => bucketOf(item) === 'todo').sort((a, b) => Number(!after(a)) - Number(!after(b)) || a.difficulty - b.difficulty)[0];
}

/**
 * Adresse d'une recommandation : série d'un type, partie d'un modèle de certification, examens blancs d'une famille
 * (`mock:telc`, objectif certificat) ou sujet d'examen blanc proposé (`b1-m3`).
 */
export function recommendationHref(overview: PracticeOverview, item: PracticeRecommendationItem): string {
  const level = overview.level ?? '';
  const family = mockRecommendationFamily(item.activityId);
  if (family) return mockFamilyHref(level, family);
  if (isMockKey(item.activityId)) return mockSubjectHref(level, item.activityId);
  if (isPracticeSkill(item.skill)) return practiceSeriesHref(level, item.skill, item.activityId);
  const model = overview.certification?.models.find((entry) => entry.sections.some((section) => section.parts.some((part) => part.activityId === item.activityId)));
  if (model) return certificationPartHref(level, model.model, item.activityId);
  const skill = overview.skills.find((view) => view.series.some((series) => series.activityId === item.activityId));
  return skill ? practiceSeriesHref(level, skill.skill, item.activityId) : practiceLevelHref(level);
}

/** Repères d'une série : durée, nombre de questions ou production, difficulté. */
export function SeriesMeta({ series }: { series: PracticeSeries }) {
  return (
    <span className="xs-meta">
      <span><Clock size={13} aria-hidden="true" />{series.estimatedMinutes} min</span>
      {series.kind === 'mission'
        ? <span><ListChecks size={13} aria-hidden="true" />Grille sur 20 points</span>
        : <span>{plural(series.questionCount, 'question')}</span>}
      <Difficulty value={series.difficulty} />
    </span>
  );
}

/** Mention générique des certifications et avertissement de non-affiliation (décision Q18). */
export function CertificationNotice({ children }: { children?: ReactNode }) {
  return (
    <p className="xs-notice">
      <Info size={14} aria-hidden="true" />
      <span>{children ?? certificationMention}. {certificationDisclaimer} Les formats sont imités d’après les descriptions publiques des épreuves ; aucun sujet officiel n’est repris.</span>
    </p>
  );
}

/** Écran indisponible : message et « Réessayer ». */
export function PracticeError({ message, onRetry, title = 'L’espace exercices est indisponible' }: { message: string; onRetry: () => void; title?: string }) {
  return (
    <div role="alert" className="xs-error">
      <Callout tone="warning" title={title}>
        <p>{message}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
      </Callout>
    </div>
  );
}
