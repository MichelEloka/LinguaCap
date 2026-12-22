/**
 * Lecteur d'une activité de la bibliothèque (/espace/bibliotheque/:versionId/:activityId) : mêmes composants que la
 * séance (LessonActivity, ExerciseActivity sans séance, MissionActivity), sommaire du module et passage à l'activité
 * suivante. Un exercice remis affiche son corrigé ; « Refaire l’exercice » ouvre une nouvelle manche.
 * `LibraryReader` est partagé avec l'espace exercices (`context="practice"`, lot F2) : même lecteur, sans le sommaire ni le
 * passage d'une activité à l'autre de la bibliothèque. L'élève peut y poser une question sur un élément (EVO-013).
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BookOpen, Check, Dumbbell, Flag, LibraryBig, PencilLine, RotateCcw, Target } from 'lucide-react';
import { Badge } from '../../components/ui';
import { Callout, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { competenceLabels, type Library, type LibraryActivity, type LibraryLevel, type LibraryModule } from '../../integration/v2';
import { activityKindLabels, type ActivityKind } from '../../integration/v4';
import { ExerciseActivity, LessonActivity, MissionActivity, type ActivityDetail, type Grade } from '../pilot/LearnerSession';
import { errorText } from '../onboarding/onboarding-kit';
import { activityHref, scorePercent } from './LibraryPage';
import { QuestionAnchorsProvider, QuestionModeButton } from '../exchanges/QuestionAnchors';
import { ConsigneChoice, ConsigneLanguageProvider, useConsigneScope } from '../pilot/consignes';
import { useFocusMode } from '../exchanges/focus';
import '../pilot/learner-session.css';
import './library.css';

const kindName = (kind: string) => activityKindLabels[kind as ActivityKind] ?? 'Activité';
const kindIcon = (kind: string) => (kind === 'mission' ? Target : kind === 'exercise' ? PencilLine : BookOpen);

export function LibraryActivityPage({ token }: { token: string }) {
  const { versionId = '', activityId = '' } = useParams();
  return <LibraryReader key={`${versionId}/${activityId}`} token={token} versionId={versionId} activityId={activityId} />;
}

/**
 * Lecteur d'une activité publiée. `context` : `library` (bibliothèque : sommaire du module, activité précédente et
 * suivante) ou `practice` (espace exercices : le lecteur seul, retour vers `backTo`).
 */
export function LibraryReader({ token, versionId, activityId, context = 'library', backTo }: {
  token: string; versionId: string; activityId: string; context?: 'library' | 'practice'; backTo?: { href: string; label: string };
}) {
  const navigate = useNavigate();
  const practice = context === 'practice';
  const back = backTo ?? (practice ? { href: '/espace/exercices', label: 'Exercices' } : null);
  const toast = useToast();
  const [activity, setActivity] = useState<LibraryActivity | null>(null);
  const [library, setLibrary] = useState<Library | null>(null);
  const [failure, setFailure] = useState('');
  const [reload, setReload] = useState(0);
  const [libraryReload, setLibraryReload] = useState(0);
  const [grade, setGrade] = useState<Grade | null>(null);
  const [round, setRound] = useState(0);
  const [lessonDone, setLessonDone] = useState(false);
  const [missionSent, setMissionSent] = useState(false);
  // Langue des consignes (EVO-128) : choix du module (cours ou série), sinon réglage du profil ou défaut du niveau.
  const consigne = useConsigneScope(token, activity?.moduleId ?? null, activity?.levelCode);
  // EVO-146 : activité en cours (jusqu'à sa remise), écran concentré.
  useFocusMode('exercice', activity !== null && !grade && !lessonDone && !missionSent);

  useEffect(() => {
    let active = true;
    setFailure('');
    requestApi<LibraryActivity>(`/learning/library/${encodeURIComponent(versionId)}/activities/${encodeURIComponent(activityId)}`, token)
      .then((view) => { if (active) setActivity(view); })
      .catch((error: unknown) => { if (active) setFailure(errorText(error)); });
    return () => { active = false; };
  }, [token, versionId, activityId, reload]);

  // Bibliothèque relue après chaque remise : dernier score et marque « À revoir » à jour dans le sommaire.
  useEffect(() => {
    if (practice) return;
    let active = true;
    requestApi<Library>('/learning/library', token).then((view) => { if (active) setLibrary(view); }).catch(() => undefined);
    return () => { active = false; };
  }, [token, libraryReload, practice]);

  // Les adresses des supports sont temporaires : relire l'activité les renouvelle.
  const renew = useCallback(() => setReload((value) => value + 1), []);

  const level: LibraryLevel | undefined = library?.levels.find((item) => item.trackVersionId === versionId);
  const module: LibraryModule | undefined = level?.modules.find((item) => item.activities.some((entry) => entry.id === activityId));
  const index = module ? module.activities.findIndex((entry) => entry.id === activityId) : -1;
  const previous = module && index > 0 ? module.activities[index - 1] : undefined;
  const next = module && index >= 0 ? module.activities[index + 1] : undefined;
  const item = module?.activities[index];
  const backHref = back?.href ?? `/espace/bibliotheque?niveau=${activity?.levelCode ?? level?.levelCode ?? ''}${activity?.moduleId ? `&module=${encodeURIComponent(activity.moduleId)}` : ''}`;
  const backLabel = back?.label ?? 'Bibliothèque';

  if (!activity) {
    return (
      <div className={`study lib-reader${practice ? ' is-practice' : ''}`}>
        <Link className="study-back" to={back?.href ?? '/espace/bibliotheque'}><ArrowLeft size={16} aria-hidden="true" /> {backLabel}</Link>
        {failure ? (
          <section className="study-error" aria-labelledby="lib-error-title">
            <h1 id="lib-error-title">Activité indisponible</h1>
            <p className="inline-message warning" role="alert">{failure}</p>
            <div className="study-error-actions">
              <button className="btn btn-primary" type="button" onClick={renew}>Réessayer</button>
              <Link className="btn btn-outline" to={back?.href ?? '/espace/bibliotheque'}>{practice ? 'Retour aux exercices' : 'Retour à la bibliothèque'}</Link>
            </div>
          </section>
        ) : <><SkeletonCard lines={2} label="Chargement de l’activité…" /><div className="study-layout"><SkeletonCard lines={4} /><SkeletonCard lines={8} /></div></>}
      </div>
    );
  }

  const mission = activity.kind === 'mission';
  const exercise = !mission && activity.kind !== 'lesson' && activity.kind !== 'review' && activity.questions.length > 0;
  const detail: ActivityDetail = {
    id: activity.id, kind: activity.kind, title: activity.title, titleDe: activity.titleDe ?? null, estimatedMinutes: activity.estimatedMinutes,
    status: (exercise && grade) || (!exercise && !mission && lessonDone) || (mission && missionSent) ? 'completed' : 'todo', state: {}, attemptId: null,
    lesson: activity.lesson, transcript: activity.transcript, questions: activity.questions, placements: activity.placements,
    mission: activity.mission ?? null, contentVersionId: activity.trackVersionId, contentActivityId: activity.id,
  };
  const Icon = kindIcon(activity.kind);
  const last = item?.lastResult ?? null;
  const toReview = Boolean(item?.toReview) && !grade;

  function goNext() {
    setLessonDone(true);
    if (next && level) {
      toast('Leçon terminée. Place à la suite !');
      navigate(activityHref(level, next));
    } else {
      toast('Leçon terminée.');
    }
  }

  return (
    <QuestionAnchorsProvider token={token} context={context}
      activity={{ trackVersionId: activity.trackVersionId, activityId: activity.id, title: activity.title }}>
    <div className={`study lib-reader lc-enter${practice ? ' is-practice' : ''}`}>
      <header className="study-head">
        <Link className="study-back" to={backHref}><ArrowLeft size={16} aria-hidden="true" /> {backLabel}</Link>
        <div className="study-head-row">
          <div className="study-head-text">
            <div className="study-head-tags">
              <Badge tone="blue">{activity.levelCode}</Badge>
              {practice ? <Badge tone="violet"><Dumbbell size={12} aria-hidden="true" /> Entraînement</Badge>
                : <Badge tone="violet"><LibraryBig size={12} aria-hidden="true" /> Accès libre</Badge>}
              {last && <Badge tone={scorePercent(last) >= 70 ? 'green' : 'amber'}>Dernier score {last.correct}/{last.total}</Badge>}
              {toReview && <Badge tone="violet"><Flag size={12} aria-hidden="true" /> À revoir</Badge>}
            </div>
            {consigne.language === 'de' && activity.titleDe
              ? <h1 id="library-activity-title" lang="de">{activity.titleDe}</h1>
              : <h1 id="library-activity-title">{activity.title}</h1>}
            <p className="study-head-due"><BookOpen size={15} aria-hidden="true" /> {activity.moduleTitle} · {kindName(activity.kind)} · environ {activity.estimatedMinutes} min</p>
          </div>
        </div>
        <ConsigneChoice state={consigne} label={practice ? 'cette série' : 'ce cours'} />
      </header>

      <ConsigneLanguageProvider language={consigne.language}>
      <div className="study-layout">
        {module ? (
          <nav className="study-rail" aria-label="Activités du module">
            <div className="study-rail-head"><h2>Module {module.position}</h2><span>{index + 1}/{module.activities.length}</span></div>
            <ol>
              {module.activities.map((entry, position) => {
                const done = Boolean(entry.lastResult) || (entry.id === activity.id && detail.status === 'completed');
                const EntryIcon = kindIcon(entry.kind);
                return (
                  <li key={entry.id}>
                    <Link className={`study-step is-${done ? 'done' : 'todo'}`} to={level ? activityHref(level, entry) : '#'}
                      aria-current={entry.id === activity.id ? 'step' : undefined}>
                      <span className="study-step-mark" aria-hidden="true">{done ? <Check size={15} strokeWidth={2.25} /> : position + 1}</span>
                      <span className="study-step-text"><strong>{entry.title}</strong>
                        <small><EntryIcon size={13} aria-hidden="true" /> {kindName(entry.kind)} · {entry.estimatedMinutes} min{entry.toReview ? ' · à revoir' : ''}</small></span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </nav>
        ) : practice ? null : <div className="lib-rail-placeholder" aria-hidden="true" />}

        <div className="study-stage">
          <article className="study-activity" aria-labelledby="library-activity-title">
            <header className="study-activity-head">
              <span className={`study-kind is-${exercise ? 'exercise' : activity.kind}`} aria-hidden="true"><Icon size={22} /></span>
              <div className="study-activity-titles">
                <p>{kindName(activity.kind)} · {activity.estimatedMinutes} min{module ? <span className="study-activity-rank"> · Activité {index + 1} sur {module.activities.length}</span> : null}</p>
                {activity.competences.length > 0 && <p className="lib-reader-skills">Compétences : {activity.competences.map((name) => competenceLabels[name] ?? name).join(' · ')}</p>}
              </div>
              {detail.status === 'completed' && <span className="study-activity-done"><Badge tone="green"><Check size={13} strokeWidth={2.25} aria-hidden="true" /> Terminée</Badge></span>}
              <span className="study-activity-ask"><QuestionModeButton /></span>
            </header>
            {mission ? (
              <MissionActivity activity={detail} token={token} onRenew={renew}
                onSubmitted={() => { setMissionSent(true); setLibraryReload((value) => value + 1); }} />
            ) : exercise ? (
              <ExerciseActivity key={round} activity={detail} token={token} grade={grade} onRenew={renew} onSaveState={() => undefined}
                onGraded={async (result) => {
                  setGrade(result);
                  setLibraryReload((value) => value + 1);
                  toast(`Exercice corrigé : ${result.correct} sur ${result.total}. Le corrigé est affiché.`);
                }} />
            ) : (
              <LessonActivity activity={detail} busy={false} onRenew={renew} onComplete={goNext} />
            )}
            {exercise && grade && (
              <div className="lib-again">
                <p>Envie de progresser encore ? Refaites l’exercice : seul le dernier score compte dans la bibliothèque{grade.flagged?.length ? ', et une nouvelle réussite efface la marque « à revoir »' : ''}.</p>
                <button type="button" className="btn btn-outline" onClick={() => { setGrade(null); setRound((value) => value + 1); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                  <RotateCcw size={16} aria-hidden="true" /> Refaire l’exercice
                </button>
              </div>
            )}
          </article>
          {!module && library && !practice && <Callout tone="info">Cette activité ne figure plus dans la bibliothèque de votre langue.</Callout>}
          {!practice && <nav className="study-pager" aria-label="Changer d’activité">
            {previous && level
              ? <Link className="btn btn-ghost" to={activityHref(level, previous)}><ArrowLeft size={18} aria-hidden="true" /> Précédent</Link>
              : <span />}
            {module && <span className="study-pager-count" aria-hidden="true">{index + 1} / {module.activities.length}</span>}
            {next && level
              ? <Link className={`btn ${detail.status === 'completed' ? 'btn-primary' : 'btn-outline'}`} to={activityHref(level, next)}>Suivant <ArrowRight size={18} aria-hidden="true" /></Link>
              : <Link className="btn btn-outline" to={backHref}>Retour au module</Link>}
          </nav>}
        </div>
      </div>
      </ConsigneLanguageProvider>
    </div>
    </QuestionAnchorsProvider>
  );
}
