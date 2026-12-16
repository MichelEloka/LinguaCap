/**
 * Bibliothèque de l'élève (/espace/bibliotheque) : tous les niveaux de sa langue, dans l'ordre du catalogue (GET /languages ;
 * les niveaux non publiés sont grisés et marqués « Bientôt »),
 * modules et activités avec le dernier score et la marque « À revoir », lexique et missions de chaque module, recherche,
 * entraînement au bilan intermédiaire (corrigé après la remise) et onglet « Ciné-club » du niveau (?vue=cine, EVO-055). L'examen blanc, qui valide un niveau, n'est jamais proposé ici :
 * il se passe dans le parcours. Un bandeau mène à l'espace exercices du niveau (EVO-045, séries par compétence et épreuves de type
 * certification) ; la bibliothèque garde les cours et le Ciné-club.
 */
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, BookA, BookOpen, Check, ChevronRight, Clapperboard, ClipboardCheck, Clock, Dumbbell, Flag, Headphones, LibraryBig, ListChecks, LoaderCircle,
  Lock, Mic, PencilLine, RotateCcw, ShieldCheck, Target, Trophy,
} from 'lucide-react';
import { Badge, PageHeading } from '../../components/ui';
import { Callout, Card, ListItem, ProgressRing, SearchField, Skeleton, SplitView, TabPanel, Tabs, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { catalogueOrder, languageById, useLanguages } from '../../integration/languages';
import {
  competenceLabels, examKindLabels, formatMinutes, type LevelCode, type Library, type LibraryActivityItem,
  type LibraryLevel, type LibraryModule, type PracticeSummary, type PracticeView,
} from '../../integration/v2';
import { missionDecisionLabels, missionStatusLabels, missionStatusTones, type MissionSummary } from '../../integration/v4';
import { errorText, levelName, momentText } from '../onboarding/onboarding-kit';
import { EmptyScene } from '../pilot/learner-common';
import { LexiconLoader } from '../pilot/study-lexicon';
import { CineSection, useCine } from '../cine/CineLibrary';
import { PracticeBanner } from '../practice/PracticeBanner';
import { ModuleReviewCard, reviewedModule } from '../testing/module-reviews';
import { courseTarget, moduleTarget } from '../../integration/feedback';
import { RateButton } from '../feedback/ratings';
import '../pilot/learner-dashboard.css';
import './library.css';
import { useLiveTick } from '../../integration/live';
import { AdSlot } from '../ads/ads';

const kindIcons: Record<LibraryActivityItem['kind'], typeof BookOpen> = { lesson: BookOpen, exercise: PencilLine, mission: Target };
const kindLabels: Record<LibraryActivityItem['kind'], string> = { lesson: 'Leçon', exercise: 'Exercice', mission: 'Mission' };
const competenceIcons: Record<string, typeof BookOpen> = { lecture: BookOpen, ecoute: Headphones, 'expression-ecrite': PencilLine, 'expression-orale': Mic };

export const scorePercent = (result: { correct: number; total: number }) => (result.total ? Math.round((result.correct / result.total) * 100) : 0);

interface LevelTab { code: LevelCode; title: string; level: LibraryLevel | null; published: boolean }

export function activityHref(level: Pick<LibraryLevel, 'trackVersionId'>, activity: Pick<LibraryActivityItem, 'id'>) {
  return `/espace/bibliotheque/${encodeURIComponent(level.trackVersionId)}/${encodeURIComponent(activity.id)}`;
}

/** Dernière mission de l'élève par activité (la liste d'Évaluations arrive de la plus récente à la plus ancienne). */
const LatestMissions = createContext<ReadonlyMap<string, MissionSummary>>(new Map());

function MissionState({ mission }: { mission: MissionSummary }) {
  if (mission.status === 'reviewed' && mission.decision) {
    return <Badge tone={mission.decision === 'validated' ? 'green' : 'amber'}>{missionDecisionLabels[mission.decision]}</Badge>;
  }
  return <Badge tone={missionStatusTones[mission.status]}>{missionStatusLabels[mission.status]}</Badge>;
}

function ActivityRow({ level, activity, module }: { level: LibraryLevel; activity: LibraryActivityItem; module?: string }) {
  const mission = useContext(LatestMissions).get(activity.id);
  const Icon = kindIcons[activity.kind] ?? BookOpen;
  const score = activity.lastResult ? scorePercent(activity.lastResult) : null;
  const toReview = Boolean(activity.toReview);
  return (
    <ListItem as="li" href={activityHref(level, activity)}
      leading={<span className={`lib-kind is-${activity.kind}`} aria-hidden="true"><Icon size={17} /></span>}
      title={activity.title}
      subtitle={<>{module ? `${module} · ` : ''}{kindLabels[activity.kind] ?? 'Activité'} · {activity.estimatedMinutes} min
        {activity.competences.length > 0 && <span className="lib-skills"> · {activity.competences.map((name) => competenceLabels[name] ?? name).join(', ')}</span>}</>}
      trailing={<>
        {toReview && <span className="lib-review-mark"><Flag size={12} aria-hidden="true" /> À revoir</span>}
        {score !== null && activity.lastResult
          ? <Badge tone={score >= 70 ? 'green' : 'amber'}>{activity.lastResult.correct}/{activity.lastResult.total}</Badge>
          : activity.kind === 'mission' && mission ? <MissionState mission={mission} />
          : activity.kind === 'exercise' || activity.kind === 'mission' ? <span className="lib-todo">À faire</span> : null}
        <ChevronRight size={18} aria-hidden="true" />
      </>} />
  );
}

function moduleProgress(module: LibraryModule) {
  const exercises = module.activities.filter((activity) => activity.kind === 'exercise');
  const done = exercises.filter((activity) => activity.lastResult).length;
  return {
    done, total: exercises.length, minutes: module.activities.reduce((sum, activity) => sum + activity.estimatedMinutes, 0),
    toReview: module.activities.filter((activity) => activity.toReview).length,
    missions: module.activities.filter((activity) => activity.kind === 'mission').length,
  };
}

/** Entraînement au bilan intermédiaire : démarrage ou reprise, dernier score et délai avant un nouvel essai. */
function PracticeCard({ level, history, token }: { level: LibraryLevel; history: PracticeSummary[]; token: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const midterm = level.practice.find((entry) => entry.kind === 'midterm');
  const mine = history.filter((entry) => entry.trackVersionId === level.trackVersionId && entry.kind === 'midterm');
  const open = mine.find((entry) => entry.status === 'in_progress');
  const last = mine.find((entry) => entry.status === 'submitted');

  async function start() {
    setBusy(true);
    setError('');
    try {
      const view = await requestApi<PracticeView>('/assessments/practice', token, { method: 'POST', body: { trackVersionId: level.trackVersionId, kind: 'midterm' } });
      toast(view.status === 'in_progress' && open ? 'Reprise de votre entraînement.' : 'Entraînement prêt. Bon courage !');
      navigate(`/espace/bibliotheque/entrainement/${encodeURIComponent(view.id)}`);
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <Card className="lib-practice" title="S’entraîner au bilan" icon={<Dumbbell size={19} />}
      description={`${examKindLabels.midterm} ${level.levelCode}, corrigé automatiquement`}>
      {midterm?.available ? (
        <>
          <ul className="lib-practice-points">
            <li><span className="is-scored"><Check size={13} strokeWidth={2.25} aria-hidden="true" /></span>Lecture et écoute notées</li>
            <li><span className="is-self"><PencilLine size={13} aria-hidden="true" /></span>Écrit et oral en autonomie</li>
            <li><span className="is-hidden"><ListChecks size={13} aria-hidden="true" /></span>Corrigé détaillé après la remise</li>
          </ul>
          {last && (
            <div className="lib-practice-last">
              <ProgressRing value={last.percent ?? 0} size={52} stroke={6} color={(last.percent ?? 0) >= 60 ? 'var(--success)' : 'var(--warning)'} label={`Dernier score : ${last.percent ?? 0} %`}>
                <small className="lib-ring-mini">{last.percent ?? 0}</small>
              </ProgressRing>
              <span><strong>Dernier essai</strong><small>{last.submittedAt ? momentText(last.submittedAt) : '—'}</small></span>
              <Link className="text-link" to={`/espace/bibliotheque/entrainement/${encodeURIComponent(last.id)}`}>Revoir</Link>
            </div>
          )}
          {error && <p className="inline-message warning" role="alert">{error}</p>}
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => open ? navigate(`/espace/bibliotheque/entrainement/${encodeURIComponent(open.id)}`) : void start()}>
            {busy ? <LoaderCircle size={17} className="ld-spin" aria-hidden="true" /> : open ? <RotateCcw size={17} aria-hidden="true" /> : <ClipboardCheck size={17} aria-hidden="true" />}
            {open ? 'Reprendre mon entraînement' : last ? 'Nouvel entraînement' : 'Commencer l’entraînement'}
          </button>
        </>
      ) : <EmptyScene art="chart" compact title="Pas encore d’entraînement" description="Aucun bilan d’entraînement n’est proposé pour ce niveau pour le moment." />}
      <p className="lib-practice-note"><ShieldCheck size={15} aria-hidden="true" /> L’examen blanc, qui valide le niveau, se passe uniquement dans votre parcours.</p>
    </Card>
  );
}

/** `languageId` : langue de la bibliothèque, enregistrée avec l'avis d'un testeur (EVO-058). */
function ModuleDetail({ level, module, token, languageId, onBack }: { level: LibraryLevel; module: LibraryModule; token: string; languageId: string | null; onBack: () => void }) {
  const progress = moduleProgress(module);
  const competences = [...new Set(module.activities.flatMap((activity) => activity.competences))];
  return (
    <section className="kit-card is-flush lib-module" aria-labelledby={`lib-module-${module.id}`}>
      <header className="lib-module-head">
        <button type="button" className="btn btn-ghost btn-sm lib-module-back" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /> Modules</button>
        <div className="lib-module-title">
          <span className="lib-module-num" aria-hidden="true">{module.position}</span>
          <div><p className="lib-module-kicker">Module {module.position} · {level.levelCode}</p><h2 id={`lib-module-${module.id}`}>{module.title}</h2></div>
        </div>
        {module.objective && <p className="lib-module-objective">{module.objective}</p>}
        <div className="lib-module-meta">
          <span><Clock size={15} aria-hidden="true" /> {formatMinutes(progress.minutes)}</span>
          <span><Trophy size={15} aria-hidden="true" /> {progress.done}/{progress.total} exercices faits</span>
          {progress.toReview > 0 && <span className="lib-meta-review"><Flag size={15} aria-hidden="true" /> {progress.toReview} à revoir</span>}
          {progress.missions > 0 && <span><Target size={15} aria-hidden="true" /> {progress.missions} mission{progress.missions > 1 ? 's' : ''}</span>}
          {module.vocabularyCount > 0 && <span><BookA size={15} aria-hidden="true" /> {module.vocabularyCount} mots</span>}
          {competences.map((name) => { const Icon = competenceIcons[name] ?? BookOpen; return <span key={name} className="lib-chip"><Icon size={13} aria-hidden="true" />{competenceLabels[name] ?? name}</span>; })}
        </div>
        <div className="lib-module-tools">
          {module.vocabularyCount > 0 && (
            <LexiconLoader key={`${level.trackVersionId}/${module.id}`} token={token} versionId={level.trackVersionId} moduleId={module.id} notebook />
          )}
          {/* Note du module (EVO-091), lue par l'administration seule. */}
          <RateButton token={token} role="learner" target={moduleTarget(module, level, languageId)} />
        </div>
      </header>
      <ModuleReviewCard token={token} module={reviewedModule(level, module, languageId)} />
      <ul className="kit-list lib-activities lc-stagger">
        {module.activities.map((activity) => <ActivityRow key={activity.id} level={level} activity={activity} />)}
      </ul>
    </section>
  );
}

export function LibraryPage({ token }: { token: string }) {
  const [params, setParams] = useSearchParams();
  const [library, setLibrary] = useState<Library | null>(null);
  // Niveaux du catalogue (publiés ou non), gardés pour la session ; sans eux, les onglets suivent la bibliothèque seule.
  const { languages } = useLanguages(token);
  const [history, setHistory] = useState<PracticeSummary[]>([]);
  const [missions, setMissions] = useState<MissionSummary[]>([]);
  const [failure, setFailure] = useState('');
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  // EVO-080 : cours publié, séance ou remise faite ailleurs : bibliothèque relue en direct.
  const live = useLiveTick(['catalogue', 'learner', 'results', 'path'], { minGapMs: 2000 });

  useEffect(() => {
    let active = true;
    setFailure('');
    Promise.all([
      requestApi<Library>('/learning/library', token),
      requestApi<PracticeSummary[]>('/assessments/practice', token).catch(() => [] as PracticeSummary[]),
      requestApi<MissionSummary[]>('/assessments/missions', token).catch(() => [] as MissionSummary[]),
    ]).then(([lib, practice, sent]) => {
      if (!active) return;
      setLibrary(lib);
      setHistory(practice);
      setMissions(sent);
    }).catch((error: unknown) => { if (active) setFailure(errorText(error)); });
    return () => { active = false; };
  }, [token, retry, live]);

  const latestMissions = useMemo(() => {
    const latest = new Map<string, MissionSummary>();
    for (const mission of missions) if (!latest.has(mission.activityId)) latest.set(mission.activityId, mission);
    return latest;
  }, [missions]);

  // Onglets : niveaux du catalogue dans l'ordre de `position` (un niveau sans version publiée est « Bientôt »), plus un niveau
  // de la bibliothèque que le catalogue ne listerait pas (rangé à la fin, par rang).
  const tabs = useMemo<LevelTab[]>(() => {
    if (!library) return [];
    const catalogue = languageById(languages, library.languageId)?.levels ?? [];
    const extra = library.levels.filter((level) => !catalogue.some((item) => item.code === level.levelCode))
      .map((level) => ({ code: level.levelCode, title: level.levelTitle, position: null }));
    return catalogueOrder<{ code: LevelCode; title: string; position: number | null }>([...catalogue, ...extra]).map(({ code, title }) => {
      const level = library.levels.find((item) => item.levelCode === code) ?? null;
      return { code, title: level?.levelTitle ?? title ?? levelName(code), level, published: Boolean(level) };
    });
  }, [library, languages]);

  const requested = params.get('niveau');
  const selected = tabs.find((tab) => tab.code === requested && tab.level)
    ?? tabs.find((tab) => tab.level?.current) ?? tabs.find((tab) => tab.level?.inPath) ?? tabs.find((tab) => tab.level);
  const level = selected?.level ?? null;
  const moduleParam = params.get('module');
  // Onglet « Ciné-club » du niveau (?vue=cine) : films, séquences et propositions du professeur, lus pour le niveau choisi.
  const view = params.get('vue') === 'cine' ? 'cine' : 'cours';
  const cine = useCine(token, level?.levelCode ?? null);
  const cineSequences = cine.view ? cine.view.films.reduce((sum: number, film) => sum + film.sequences.length, 0) : undefined;
  // Propositions du professeur pour une séquence de ce niveau (bandeau sur l'onglet des cours).
  const activeRecommendations = cine.view?.recommendations.filter((item) => !item.dismissedAt
    && cine.view?.films.some((film) => film.id === item.filmId)).length ?? 0;
  const module = level ? level.modules.find((item) => item.id === moduleParam) ?? level.modules[0] : undefined;

  const select = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) { if (value === null) next.delete(key); else next.set(key, value); }
    setParams(next, { replace: true });
  };

  const results = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text || !level) return null;
    return level.modules.flatMap((item) => item.activities.filter((activity) => activity.title.toLowerCase().includes(text)
      || item.title.toLowerCase().includes(text)).map((activity) => ({ module: item, activity })));
  }, [query, level]);

  const heading = <PageHeading eyebrow="Accès libre" title="Bibliothèque"
    description="Tous les cours de votre langue, à tout moment : revoyez une leçon, refaites un exercice, entraînez-vous au bilan." />;

  if (!library) {
    return (
      <div className="lib-page lc-enter">
        {heading}
        {failure ? (
          <div role="alert"><Callout tone="warning" title="Bibliothèque indisponible">
            <p>{failure}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setRetry((value) => value + 1)}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
          </Callout></div>
        ) : (
          <div className="lib-loading" role="status" aria-label="Chargement de la bibliothèque…">
            <span className="lib-skel-levels" aria-hidden="true">{[0, 1, 2, 3].map((index) => <Skeleton key={index} width={170} height={58} radius={8} />)}</span>
            <span className="lib-skel-summary" aria-hidden="true"><span className="kit-skeleton lib-skel-banner" /><span className="kit-skeleton-card"><Skeleton width="55%" height={18} /><Skeleton width="80%" /><Skeleton width="70%" /><Skeleton width="100%" height={40} radius={6} /></span></span>
            <span className="lib-skel-split" aria-hidden="true">
              <span className="kit-skeleton-card">{[0, 1, 2, 3, 4].map((index) => <span key={index} className="lib-skel-row"><Skeleton width={28} height={28} radius={6} /><Skeleton width={`${80 - index * 8}%`} /></span>)}</span>
              <span className="kit-skeleton-card"><Skeleton width="40%" height={20} /><Skeleton width="90%" /><Skeleton width="76%" />{[0, 1, 2].map((index) => <span key={index} className="lib-skel-row"><Skeleton width={32} height={32} radius={6} /><Skeleton width={`${70 - index * 10}%`} /></span>)}</span>
            </span>
          </div>
        )}
      </div>
    );
  }

  const activities = level ? level.modules.flatMap((item) => item.activities) : [];
  const exercises = activities.filter((activity) => activity.kind === 'exercise');
  const scored = exercises.filter((activity) => activity.lastResult);
  const average = scored.length ? Math.round(scored.reduce((sum, activity) => sum + scorePercent(activity.lastResult ?? { correct: 0, total: 0 }), 0) / scored.length) : null;

  return (
    <LatestMissions.Provider value={latestMissions}>
    <div className="lib-page lc-enter">
      {heading}
      <nav className="lib-levels lc-stagger" aria-label="Niveaux">
        {tabs.map((tab) => (
          tab.level ? (
            <button key={tab.code} type="button" className={`lib-level${tab.level.current ? ' is-current' : ''}`} aria-pressed={tab.code === selected?.code}
              onClick={() => { select({ niveau: tab.code, module: null }); setQuery(''); }}>
              <span className="lib-level-text"><strong>{levelName(tab.code)}</strong><small>{tab.level.current && <span className="lib-level-dot" aria-hidden="true" />}{tab.level.current ? 'Votre niveau en cours' : tab.level.inPath ? 'Dans votre parcours' : `${tab.level.modules.length} modules`}</small></span>
            </button>
          ) : (
            <span key={tab.code} className="lib-level is-soon" aria-disabled="true">
              <span className="lib-level-text"><strong>{tab.code}</strong><small><Lock size={11} aria-hidden="true" /> Bientôt</small><span className="sr-only">{levelName(tab.code)}, bientôt disponible</span></span>
            </span>
          )
        ))}
      </nav>

      {!level ? (
        <Card><EmptyScene art="books" title="Aucun cours publié pour le moment" description="Les cours apparaîtront ici dès leur publication." /></Card>
      ) : (
        <>
          <div className="lib-summary">
            <div className="lib-banner">
              <div className="lib-banner-text">
                <p className="lib-banner-kicker">{level.current ? 'Niveau en cours' : level.inPath ? 'Prévu dans votre parcours' : 'Hors de votre parcours'} · version {level.number}</p>
                <h2>{level.levelTitle}</h2>
                <ul className="lib-banner-facts">
                  <li><strong>{level.modules.length}</strong> modules</li>
                  <li><strong>{activities.length}</strong> activités</li>
                  <li><strong>{scored.length}/{exercises.length}</strong> exercices faits</li>
                  {average !== null && <li><strong>{average} %</strong> de réussite</li>}
                </ul>
                {exercises.length > 0 && (
                  <div className="lib-banner-progress" role="img" aria-label={`${scored.length} exercices faits sur ${exercises.length}`}>
                    <span>{scored.length ? `${Math.round((scored.length / exercises.length) * 100)} % des exercices déjà faits` : 'Aucun exercice fait pour l’instant : lancez-vous !'}</span>
                    <i><b style={{ width: `${Math.max(2, (scored.length / exercises.length) * 100)}%` }} /></i>
                  </div>
                )}
                {library.languageId && (
                  <RateButton token={token} role="learner" className="btn btn-ghost btn-sm lib-rate-course"
                    target={courseTarget(library.languageId, level.levelCode, level.levelTitle, level.trackVersionId)} />
                )}
              </div>
            </div>
            <PracticeCard level={level} history={history} token={token} />
          </div>

          <PracticeBanner token={token} level={level.levelCode} />

          {view !== 'cine' && activeRecommendations > 0 && (
            <Link className="lib-cine-banner lc-enter" to={`/espace/bibliotheque?niveau=${level.levelCode}&vue=cine`}>
              <span className="lib-cine-banner-icon" aria-hidden="true"><Clapperboard size={18} /></span>
              <span><strong>{activeRecommendations > 1 ? `${activeRecommendations} séquences du Ciné-club vous sont proposées` : 'Une séquence du Ciné-club vous est proposée'}</strong>
                <small>Par votre professeur, pour aller plus loin avec un film.</small></span>
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          )}

          <Tabs label={`Contenus du niveau ${level.levelCode}`} idPrefix="lib-vue" value={view} onChange={(id) => { select({ vue: id === 'cine' ? 'cine' : null }); setQuery(''); }} tabs={[
            { id: 'cours', label: 'Cours', icon: <LibraryBig size={17} aria-hidden="true" />, count: level.modules.length },
            { id: 'cine', label: 'Ciné-club', icon: <Clapperboard size={17} aria-hidden="true" />, count: cineSequences },
          ]} />
          <TabPanel id={view} idPrefix="lib-vue">
          {view === 'cine' ? <CineSection token={token} level={level.levelCode} cine={cine} /> : <div className="lib-courses">
          <div className="lib-toolbar">
            <div className="lib-toolbar-intro">
              <h2>Explorer le niveau {level.levelCode}</h2>
            </div>
            <SearchField label={`Rechercher une activité du niveau ${level.levelCode}`} placeholder="Rechercher une leçon, un exercice…" value={query} onChange={setQuery} />
          </div>

          {results ? (
            <Card flush title={`${results.length} résultat${results.length > 1 ? 's' : ''}`} description={`Pour « ${query.trim()} » dans le niveau ${level.levelCode}`}>
              {results.length
                ? <ul className="kit-list lib-activities">{results.map(({ module: item, activity }) => <ActivityRow key={activity.id} level={level} activity={activity} module={item.title} />)}</ul>
                : <EmptyScene art="search" title="Aucune activité trouvée" description="Essayez un autre mot, en français ou en allemand."
                    action={<button type="button" className="btn btn-soft btn-sm" onClick={() => setQuery('')}>Effacer la recherche</button>} />}
            </Card>
          ) : module ? (
            <SplitView hasDetail={Boolean(moduleParam)}
              list={(
                <nav className="kit-card is-flush lib-modules" aria-label={`Modules du niveau ${level.levelCode}`}>
                  <ul className="kit-list">
                    {level.modules.map((item) => {
                      const progress = moduleProgress(item);
                      return (
                        <ListItem as="li" key={item.id} current={item.id === module.id} onClick={() => select({ module: item.id })}
                          leading={<span className="lib-module-badge" aria-hidden="true">{item.position}</span>}
                          title={item.title}
                          subtitle={`${item.activities.length} activités · ${formatMinutes(progress.minutes)}${progress.toReview ? ` · ${progress.toReview} à revoir` : ''}`}
                          trailing={progress.total ? (
                            <ProgressRing value={(progress.done / progress.total) * 100} size={34} stroke={3} color="var(--brand)"
                              label={`${progress.done} exercices faits sur ${progress.total}`}><small className="lib-ring-mini">{progress.done}</small></ProgressRing>
                          ) : <ArrowRight size={16} aria-hidden="true" />} />
                      );
                    })}
                  </ul>
                </nav>
              )}
              detail={<ModuleDetail level={level} module={module} token={token} languageId={library.languageId} onBack={() => select({ module: null })} />} />
          ) : (
            <Card><EmptyScene art="books" title="Ce niveau n’a pas encore de module" description="Ses modules apparaîtront ici dès leur publication." /></Card>
          )}
          </div>}
          </TabPanel>
        </>
      )}
      <AdSlot placement="bibliotheque" />
    </div>
    </LatestMissions.Provider>
  );
}
