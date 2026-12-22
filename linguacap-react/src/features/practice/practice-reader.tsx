/**
 * Série d'entraînement (/espace/exercices/<niveau>/<type>/<activité>) et partie d'un modèle de certification
 * (/espace/exercices/<niveau>/certification/<modèle>/<activité>) : composants d'activité de la séance et de la bibliothèque
 * (exercice et son corrigé, production sur grille), questions sur le cours (contexte `practice`), sommaire du type ou de
 * l'épreuve, « Série suivante ». Les parties de certification ont un chronomètre facultatif (« Mode examen ») : souple,
 * il prévient à cinq minutes de la fin et à la fin, la remise reste possible.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  AlarmClock, ArrowLeft, ArrowRight, Award, BookOpen, Check, Dumbbell, Flag, PencilLine, Play, RotateCcw, Square, Target, Timer, UserRound,
} from 'lucide-react';
import { Badge } from '../../components/ui';
import { Callout, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  certificationHref, certificationPartHref, isPracticeSkill, practiceLevelHref, practiceSeriesHref, practiceSkillHref, resultPercent, sectionLabels,
  REVIEW_BELOW_PERCENT, type CertificationPart, type PracticeLastResult,
} from '../../integration/practice';
import type { LibraryActivity } from '../../integration/v2';
import { ExerciseActivity, LessonActivity, MissionActivity, type ActivityDetail, type Grade } from '../pilot/LearnerSession';
import { QuestionAnchorsProvider, QuestionModeButton } from '../exchanges/QuestionAnchors';
import { Difficulty, errorText, isDone, nextSeries, plural, sectionSkill, SkillTile, usePractice } from './practice-common';
import '../pilot/learner-session.css';
import '../library/library.css';
import { exerciseTarget } from '../../integration/feedback';
import { RatingPrompt } from '../feedback/ratings';
import { useFocusMode } from '../exchanges/focus';

const clock = (seconds: number) => {
  const value = Math.abs(Math.round(seconds));
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
};

// ---------------------------------------------------------------------------------------------------------------------
// Chronomètre souple (« Mode examen »)
// ---------------------------------------------------------------------------------------------------------------------

interface TimerRecord { startedAt: number; endedAt: number | null }
const timerKey = (activityId: string) => `lc-mode-examen:${activityId}`;
function readTimer(activityId: string): TimerRecord | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(timerKey(activityId)) ?? 'null') as TimerRecord | null;
    return value && typeof value.startedAt === 'number' ? value : null;
  } catch { return null; }
}
function writeTimer(activityId: string, record: TimerRecord | null) {
  try {
    if (record) window.sessionStorage.setItem(timerKey(activityId), JSON.stringify(record));
    else window.sessionStorage.removeItem(timerKey(activityId));
  } catch { /* stockage indisponible : le chronomètre reste en mémoire */ }
}

/**
 * Chronomètre facultatif d'une partie : bandeau discret collé en haut ; annonce aux lecteurs d'écran à cinq minutes de la
 * fin et à la fin (aria-live) ; au-delà, le temps dépassé s'affiche et la remise reste possible. Arrêté à la remise.
 */
export function ExamTimer({ activityId, minutes, finished }: { activityId: string; minutes: number; finished: boolean }) {
  const toast = useToast();
  const [record, setRecord] = useState<TimerRecord | null>(() => readTimer(activityId));
  const [now, setNow] = useState(() => Date.now());
  const [announce, setAnnounce] = useState('');
  const warned = useRef<{ five: boolean; end: boolean }>({ five: false, end: false });
  const total = minutes * 60;
  const running = Boolean(record && record.endedAt === null);

  useEffect(() => {
    if (!running) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [running]);

  // Remise : le chronomètre s'arrête et garde le temps passé.
  useEffect(() => {
    if (!finished || !record || record.endedAt !== null) return;
    const ended = { ...record, endedAt: Date.now() };
    setRecord(ended);
    writeTimer(activityId, ended);
  }, [finished, record, activityId]);

  const elapsed = record ? ((record.endedAt ?? now) - record.startedAt) / 1000 : 0;
  const remaining = total - elapsed;

  useEffect(() => {
    if (!running) return;
    if (!warned.current.five && total > 300 && remaining <= 300 && remaining > 0) {
      warned.current.five = true;
      setAnnounce('Mode examen : plus que 5 minutes pour cette partie.');
    }
    if (!warned.current.end && remaining <= 0) {
      warned.current.end = true;
      setAnnounce('Temps écoulé. Vous pouvez tout de même terminer et remettre la partie.');
      toast('Temps écoulé : terminez puis remettez la partie quand vous êtes prêt.', 'warning');
    }
  }, [running, remaining, total, toast]);

  function start() {
    const next = { startedAt: Date.now(), endedAt: null };
    warned.current = { five: total <= 300, end: false };
    setNow(Date.now());
    setRecord(next);
    writeTimer(activityId, next);
    setAnnounce(`Chronomètre lancé : ${minutes} minutes.`);
  }
  function stop() {
    setRecord(null);
    writeTimer(activityId, null);
    setAnnounce('Chronomètre arrêté.');
  }

  const live = <p className="sr-only" aria-live="polite">{announce}</p>;
  if (!record) {
    return (
      <div className="xs-timer is-idle">
        <span className="xs-timer-icon" aria-hidden="true"><AlarmClock size={18} /></span>
        <p><strong>Mode examen</strong><span>{minutes} min prévues pour cette partie. Le chronomètre est indicatif : la remise reste possible après la fin du temps.</span></p>
        <button type="button" className="btn btn-soft btn-sm" onClick={start} disabled={finished}><Play size={15} aria-hidden="true" /> Lancer le chronomètre</button>
        {live}
      </div>
    );
  }
  const done = record.endedAt !== null;
  const tone = done ? 'is-done' : remaining <= 0 ? 'is-over' : remaining <= 300 ? 'is-warning' : 'is-running';
  const progress = Math.min(100, (elapsed / total) * 100);
  return (
    <div className={`xs-timer ${tone}`}>
      <span className="xs-timer-icon" aria-hidden="true">{done ? <Check size={18} strokeWidth={3} /> : <Timer size={18} />}</span>
      <p>
        <strong>{done ? 'Partie remise' : remaining <= 0 ? 'Temps écoulé' : 'Mode examen'}</strong>
        <span>{done ? `en ${clock(elapsed)} (temps prévu : ${minutes} min)` : remaining <= 0 ? 'Vous pouvez tout de même remettre la partie.' : remaining <= 300 ? 'Plus que quelques minutes.' : `Temps prévu : ${minutes} min`}</span>
      </p>
      <span className="xs-timer-clock" role="timer" aria-label={done ? `Temps passé : ${clock(elapsed)}` : remaining <= 0 ? `Temps dépassé de ${clock(-remaining)}` : `Temps restant : ${clock(remaining)}`}>
        {done ? clock(elapsed) : remaining <= 0 ? `+${clock(-remaining)}` : clock(remaining)}
      </span>
      {!done && <button type="button" className="btn btn-ghost btn-sm xs-timer-stop" onClick={stop}><Square size={13} aria-hidden="true" /> <span className="xs-timer-stop-label">Arrêter</span></button>}
      {done && <button type="button" className="btn btn-ghost btn-sm xs-timer-stop" onClick={stop}><RotateCcw size={13} aria-hidden="true" /> <span className="xs-timer-stop-label">Effacer</span></button>}
      <span className="xs-timer-bar" aria-hidden="true"><i style={{ width: `${progress}%` }} /></span>
      {live}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Lecteur d'activité de l'espace
// ---------------------------------------------------------------------------------------------------------------------

interface RailItem { id: string; href: string; title: string; subtitle: string; done: boolean; review?: boolean }
interface StageProps {
  token: string; versionId: string; activityId: string;
  back: { href: string; label: string };
  kicker: ReactNode; badges: ReactNode; tile: ReactNode;
  rail: { title: string; items: RailItem[] } | null;
  next: { href: string; title: string; label: string } | null;
  timerMinutes: number | null;
  last: PracticeLastResult | null;
  onSubmitted: () => void;
}

function ActivityStage({ token, versionId, activityId, back, kicker, badges, tile, rail, next, timerMinutes, last, onSubmitted }: StageProps) {
  const toast = useToast();
  const navigate = useNavigate();
  const [activity, setActivity] = useState<LibraryActivity | null>(null);
  const [failure, setFailure] = useState('');
  const [reload, setReload] = useState(0);
  const [grade, setGrade] = useState<Grade | null>(null);
  const [round, setRound] = useState(0);
  const [sent, setSent] = useState(false);
  const [lessonDone, setLessonDone] = useState(false);
  // EVO-146 : série ou partie d'épreuve en cours (jusqu'à sa remise), écran concentré.
  useFocusMode('exercice', activity !== null && !grade && !sent && !lessonDone);

  useEffect(() => {
    let active = true;
    setFailure('');
    requestApi<LibraryActivity>(`/learning/library/${encodeURIComponent(versionId)}/activities/${encodeURIComponent(activityId)}`, token)
      .then((view) => { if (active) setActivity(view); })
      .catch((error: unknown) => { if (active) setFailure(errorText(error)); });
    return () => { active = false; };
  }, [token, versionId, activityId, reload]);
  // Les adresses des supports sont temporaires : relire l'activité les renouvelle.
  const renew = useCallback(() => setReload((value) => value + 1), []);

  const backLink = <Link className="study-back" to={back.href}><ArrowLeft size={16} aria-hidden="true" /> {back.label}</Link>;
  if (!activity) {
    return (
      <div className="study xs-reader">
        {backLink}
        {failure ? (
          <section className="study-error" aria-labelledby="xs-error-title">
            <h1 id="xs-error-title">Série indisponible</h1>
            <p className="inline-message warning" role="alert">{failure}</p>
            <div className="study-error-actions">
              <button className="btn btn-primary" type="button" onClick={renew}>Réessayer</button>
              <Link className="btn btn-outline" to={back.href}>Retour</Link>
            </div>
          </section>
        ) : <><SkeletonCard lines={2} label="Chargement de la série…" /><div className="study-layout"><SkeletonCard lines={4} /><SkeletonCard lines={8} /></div></>}
      </div>
    );
  }

  const mission = activity.kind === 'mission';
  const exercise = !mission && activity.kind !== 'lesson' && activity.kind !== 'review' && activity.questions.length > 0;
  const finished = Boolean((exercise && grade) || (mission && sent) || (!exercise && !mission && lessonDone));
  const detail: ActivityDetail = {
    id: activity.id, kind: activity.kind, title: activity.title, estimatedMinutes: activity.estimatedMinutes,
    status: finished ? 'completed' : 'todo', state: {}, attemptId: null,
    lesson: activity.lesson, transcript: activity.transcript, questions: activity.questions, placements: activity.placements,
    mission: activity.mission ?? null, contentVersionId: activity.trackVersionId, contentActivityId: activity.id,
  };
  const index = rail ? rail.items.findIndex((item) => item.id === activity.id) : -1;
  const previous = rail && index > 0 ? rail.items[index - 1] : undefined;
  const following = rail && index >= 0 ? rail.items[index + 1] : undefined;
  const percent = grade ? resultPercent(grade) : null;
  const Icon = mission ? Target : exercise ? PencilLine : BookOpen;

  return (
    <div className="study xs-reader lc-enter">
      <header className="study-head">
        {backLink}
        <div className="study-head-row">
          <div className="study-head-text">
            <div className="study-head-tags">{badges}</div>
            <h1 id="xs-activity-title">{activity.title}</h1>
            <p className="study-head-due">{kicker}</p>
          </div>
        </div>
      </header>

      <div className="study-layout">
        {rail ? (
          <nav className="study-rail" aria-label={rail.title}>
            <div className="study-rail-head"><h2>{rail.title}</h2><span>{index + 1}/{rail.items.length}</span></div>
            <ol>
              {rail.items.map((item, position) => {
                const review = Boolean(item.review);
                const done = !review && (item.done || (item.id === activity.id && finished));
                return (
                  <li key={item.id}>
                    <Link className={`study-step is-${review ? 'review' : done ? 'done' : 'todo'}`} to={item.href} aria-current={item.id === activity.id ? 'step' : undefined}>
                      <span className="study-step-mark" aria-hidden="true">{review ? <Flag size={14} strokeWidth={2.4} /> : done ? <Check size={15} strokeWidth={3} /> : position + 1}</span>
                      <span className="study-step-text"><strong>{item.title}</strong><small>{item.subtitle}</small></span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </nav>
        ) : <div className="lib-rail-placeholder" aria-hidden="true" />}

        <div className="study-stage">
          {timerMinutes !== null && <ExamTimer key={activity.id} activityId={activity.id} minutes={timerMinutes} finished={finished} />}
          <QuestionAnchorsProvider token={token} activity={{ trackVersionId: versionId, activityId: activity.id, title: activity.title }} context="practice">
            <article className="study-activity" aria-labelledby="xs-activity-title">
              <header className="study-activity-head">
                {tile ?? <span className={`study-kind is-${exercise ? 'exercise' : activity.kind}`} aria-hidden="true"><Icon size={22} /></span>}
                <div className="study-activity-titles">
                  <p>{mission ? 'Production sur grille' : exercise ? plural(activity.questions.length, 'question') : 'Leçon'} · environ {activity.estimatedMinutes} min</p>
                  {last && !grade && <p className="xs-last">Dernier essai : {last.correct}/{last.total}</p>}
                </div>
                <span className="study-activity-ask"><QuestionModeButton /></span>
                {finished && <span className="study-activity-done"><Badge tone="green"><Check size={13} strokeWidth={3} aria-hidden="true" /> {mission ? 'Envoyée' : 'Terminée'}</Badge></span>}
              </header>
              {mission ? (
                <MissionActivity activity={detail} token={token} onRenew={renew} onSubmitted={() => { setSent(true); onSubmitted(); }} />
              ) : exercise ? (
                <ExerciseActivity key={round} activity={detail} token={token} grade={grade} onRenew={renew} onSaveState={() => undefined}
                  onGraded={async (result) => {
                    setGrade(result);
                    onSubmitted();
                    toast(`Série corrigée : ${result.correct} sur ${result.total}. Le corrigé est affiché.`);
                  }} />
              ) : (
                <LessonActivity activity={detail} busy={false} onRenew={renew} onComplete={() => { setLessonDone(true); toast('Leçon terminée.'); }} />
              )}
              {(grade || (mission && sent)) && (
                <div className={`xs-after${percent !== null && percent < REVIEW_BELOW_PERCENT ? ' is-low' : ''}`}>
                  <div>
                    <strong>{percent === null ? 'Production envoyée' : percent >= 80 ? 'Très bonne série !' : percent >= REVIEW_BELOW_PERCENT ? 'Série réussie' : 'Cette série passe dans « À revoir »'}</strong>
                    <p>{percent === null
                      ? 'Vous retrouverez le retour sur grille dans cette série et dans vos résultats.'
                      : percent < REVIEW_BELOW_PERCENT
                        ? 'Relisez le corrigé et les explications, puis refaites-la : une nouvelle réussite la retire de « À revoir ».'
                        : 'Seul le dernier score compte : refaites-la quand vous voulez pour consolider.'}</p>
                  </div>
                  <div className="xs-after-actions">
                    {grade && (
                      <button type="button" className="btn btn-outline" onClick={() => { setGrade(null); setRound((value) => value + 1); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                        <RotateCcw size={16} aria-hidden="true" /> Refaire
                      </button>
                    )}
                    {next && <button type="button" className="btn btn-primary" onClick={() => navigate(next.href)}>{next.label} <ArrowRight size={16} aria-hidden="true" /></button>}
                  </div>
                </div>
              )}
              {/* Série corrigée (hors examen chronométré) : invitation discrète à la noter (EVO-091). */}
              {exercise && grade && timerMinutes === null && (
                <RatingPrompt token={token} target={exerciseTarget(activity.id, activity.title, activity.levelCode)} />
              )}
            </article>
          </QuestionAnchorsProvider>
          <nav className="study-pager" aria-label="Changer de série">
            {previous ? <Link className="btn btn-ghost" to={previous.href}><ArrowLeft size={18} aria-hidden="true" /> Précédente</Link> : <span />}
            {rail && index >= 0 && <span className="study-pager-count" aria-hidden="true">{index + 1} / {rail.items.length}</span>}
            {following ? <Link className={`btn ${finished ? 'btn-primary' : 'btn-outline'}`} to={following.href}>Suivante <ArrowRight size={18} aria-hidden="true" /></Link>
              : <Link className="btn btn-outline" to={back.href}>{back.label}</Link>}
          </nav>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------------------------------------------------

function Loading({ back }: { back: { href: string; label: string } }) {
  return (
    <div className="study xs-reader">
      <Link className="study-back" to={back.href}><ArrowLeft size={16} aria-hidden="true" /> {back.label}</Link>
      <SkeletonCard lines={2} label="Chargement de la série…" />
      <div className="study-layout"><SkeletonCard lines={4} /><SkeletonCard lines={8} /></div>
    </div>
  );
}
function Unavailable({ back, message, onRetry }: { back: { href: string; label: string }; message: string; onRetry?: () => void }) {
  return (
    <div className="study xs-reader">
      <Link className="study-back" to={back.href}><ArrowLeft size={16} aria-hidden="true" /> {back.label}</Link>
      <div role="alert"><Callout tone="warning" title="Série indisponible">
        <p>{message}</p>
        {onRetry && <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>}
      </Callout></div>
    </div>
  );
}

export function PracticeSeriesPage({ token }: { token: string }) {
  const { level = '', skill = '', activityId = '' } = useParams();
  const { overview, error, reload } = usePractice(token, level);
  if (!isPracticeSkill(skill)) return <Navigate to={practiceLevelHref(level)} replace />;
  const view = overview?.skills.find((item) => item.skill === skill);
  const back = { href: practiceSkillHref(level, skill), label: `${view?.label ?? 'Exercices'} · ${level.toUpperCase()}` };
  if (!overview) return error ? <Unavailable back={back} message={error} onRetry={reload} /> : <Loading back={back} />;
  const versionId = overview.levels.find((item) => item.levelCode === overview.level)?.practiceVersionId;
  const series = view?.series.find((item) => item.activityId === activityId);
  if (!view || !versionId || !series) return <Unavailable back={back} message="Cette série ne fait pas partie de la banque de ce niveau." />;
  const position = view.series.indexOf(series) + 1;
  const following = nextSeries(view, activityId);
  return (
    <ActivityStage key={activityId} token={token} versionId={versionId} activityId={activityId} back={back}
      tile={<SkillTile skill={view.skill} size="lg" />}
      badges={<>
        <Badge tone="neutral">{level.toUpperCase()}</Badge>
        <Badge tone="violet"><Dumbbell size={12} aria-hidden="true" /> Entraînement</Badge>
        {series.lastResult && <Badge tone={series.toReview ? 'amber' : 'green'}>Dernier score {series.lastResult.correct}/{series.lastResult.total}</Badge>}
        {series.toReview && <Badge tone="violet"><Flag size={12} aria-hidden="true" /> À revoir</Badge>}
        {series.proposed && <Badge tone="green"><UserRound size={12} aria-hidden="true" /> Proposée par votre professeur</Badge>}
      </>}
      kicker={<>{view.label} · série {position} sur {view.series.length} · <Difficulty value={series.difficulty} /></>}
      rail={{ title: view.label, items: view.series.map((item) => ({
        id: item.activityId, href: practiceSeriesHref(level, view.skill, item.activityId), title: item.title, done: isDone(item), review: item.toReview,
        subtitle: `${item.estimatedMinutes} min${item.lastResult ? ` · ${item.lastResult.correct}/${item.lastResult.total}` : ''}${item.toReview ? ' · à revoir' : ''}`,
      })) }}
      next={following ? { href: practiceSeriesHref(level, view.skill, following.activityId), title: following.title, label: 'Série suivante' } : null}
      timerMinutes={null} last={series.lastResult} onSubmitted={reload} />
  );
}

export function CertificationPartPage({ token }: { token: string }) {
  const { level = '', model: modelParam = '', activityId = '' } = useParams();
  const { overview, error, reload } = usePractice(token, level);
  const number = Number(modelParam);
  const back = { href: certificationHref(level, number), label: `Modèle ${number} · ${level.toUpperCase()}` };
  if (!overview) return error ? <Unavailable back={back} message={error} onRetry={reload} /> : <Loading back={back} />;
  const model = overview.certification?.models.find((item) => item.model === number);
  const section = model?.sections.find((item) => item.parts.some((part) => part.activityId === activityId));
  const part = section?.parts.find((item) => item.activityId === activityId);
  const versionId = overview.levels.find((item) => item.levelCode === overview.level)?.certificationVersionId;
  if (!model || !section || !part || !versionId) return <Unavailable back={back} message="Cette partie ne fait pas partie de ce modèle." />;
  const all = model.sections.flatMap((entry) => entry.parts.map((item) => ({ section: entry, part: item })));
  const position = all.findIndex((entry) => entry.part.activityId === activityId);
  const following = all.slice(position + 1).find((entry) => !entry.part.lastResult && !(entry.part.mission && entry.part.mission.status !== 'draft'))
    ?? all[position + 1];
  const done = (item: CertificationPart) => Boolean(item.lastResult || (item.mission && item.mission.status !== 'draft'));
  const labels = sectionLabels[section.section];
  return (
    <ActivityStage key={activityId} token={token} versionId={versionId} activityId={activityId} back={back}
      tile={<SkillTile skill={sectionSkill[section.section]} size="lg" />}
      badges={<>
        <Badge tone="neutral">{level.toUpperCase()}</Badge>
        <Badge tone="neutral"><Award size={12} aria-hidden="true" /> Format de type certification</Badge>
        {part.lastResult && <Badge tone={resultPercent(part.lastResult) >= section.passPercent ? 'green' : 'amber'}>Dernier score {part.lastResult.correct}/{part.lastResult.total}</Badge>}
      </>}
      kicker={<>Modèle {model.model} · {labels.de} ({labels.fr}) · Teil {part.teil} · {part.minutes} min · {plural(part.maxPoints, 'point')}</>}
      rail={{ title: `${labels.de} · ${plural(section.parts.length, 'partie')}`, items: section.parts.map((item) => ({
        id: item.activityId, href: certificationPartHref(level, model.model, item.activityId), title: `Teil ${item.teil} · ${item.title}`, done: done(item),
        subtitle: `${item.minutes} min · ${plural(item.maxPoints, 'point')}${item.lastResult ? ` · ${item.lastResult.correct}/${item.lastResult.total}` : ''}`,
      })) }}
      next={following ? { href: certificationPartHref(level, model.model, following.part.activityId), title: following.part.title,
        label: following.section.section === section.section ? 'Partie suivante' : `${sectionLabels[following.section.section].de} : partie ${following.part.teil}` } : null}
      timerMinutes={part.minutes} last={part.lastResult} onSubmitted={reload} />
  );
}
