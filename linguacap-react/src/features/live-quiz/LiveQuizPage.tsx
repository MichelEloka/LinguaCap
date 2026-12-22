/**
 * Quiz en direct du professeur (EVO-122) et quiz partagés de l'école (EVO-126), `/espace/quiz` :
 * - onglets « Mes quiz », « Quiz de l'école » (professeur membre d'une école) et « Parties passées » ;
 * - quiz : badges « Partagé avec l'école », « Proposé par LinguaKlar », « Modifié par … le … », historique, copie,
 *   archivage, lancement (fenêtre « Lancer » : classe ou école ; `?classe=<id>` la préremplit depuis la page d'une classe) ;
 * - partie en cours : reprise de l'animation.
 * Éditeur : `/espace/quiz/nouveau`, `/espace/quiz/:quizId` ; écran de l'animateur : `/espace/quiz/partie/:gameId`.
 */
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import { Copy, History, Lightbulb, Pencil, Play, Plus, Radio, Archive } from 'lucide-react';
import { Badge, Dialog, EmptyState, PageHeading } from '../../components/ui';
import { Callout, Drawer, SkeletonCard, TabPanel, Tabs, useToast } from '../../design/kit';
import { errorText, newClientId, plural } from '../exchanges/common';
import { useLive } from '../../integration/live';
import {
  archiveLiveQuiz, createLiveGame, duplicateLiveQuiz, liveGameResults, listLiveGames, listLiveQuizzes, liveQuizHistory, liveScopes,
  liveStatusLabels, type LiveGameSummary, type LiveQuizHistory, type LiveQuizSummary, type LiveResults, type LiveScope,
} from '../../integration/live-quiz';
import type { Profile } from '../../integration/api';
import { HostScreen, ResultsDrawer } from './HostScreen';
import { QuizEditor } from './QuizEditor';
import './live-quiz.css';

const dateTime = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });
export const when = (value: string) => dateTime.format(new Date(value));

export function LiveQuizRoutes({ token, profile }: { token: string; profile: Profile }) {
  // Partage avec l'école : professeur membre actif d'une école (le serveur vérifie aussi que l'école est active).
  const canShare = profile.role === 'teacher' && profile.school?.status === 'active' && profile.school.role !== 'learner';
  return (
    <Routes>
      <Route index element={<QuizLibrary token={token} profile={profile} />} />
      <Route path="nouveau" element={<QuizEditor token={token} canShare={canShare} />} />
      <Route path="partie/:gameId" element={<HostScreen token={token} />} />
      <Route path=":quizId" element={<QuizEditor token={token} canShare={canShare} />} />
    </Routes>
  );
}

type Tab = 'mine' | 'school' | 'past';

function QuizLibrary({ token, profile }: { token: string; profile: Profile }) {
  const [params, setParams] = useSearchParams();
  const classId = params.get('classe');
  const [tab, setTab] = useState<Tab>((params.get('onglet') as Tab | null) ?? 'mine');
  const mine = useLive(`live-quizzes-mine:${profile.id}`, () => listLiveQuizzes(token, 'mine'), { kinds: ['live'] });
  const school = useLive(profile.school?.status === 'active' ? `live-quizzes-school:${profile.id}` : null,
    () => listLiveQuizzes(token, 'school'), { kinds: ['live', 'school'] });
  const games = useLive(`live-games:${profile.id}`, () => listLiveGames(token), { kinds: ['live'] });
  const [launching, setLaunching] = useState<LiveQuizSummary | null>(null);
  const [history, setHistory] = useState<LiveQuizSummary | null>(null);
  const [results, setResults] = useState<LiveResults | null>(null);
  const [archiving, setArchiving] = useState<LiveQuizSummary | null>(null);
  const [failure, setFailure] = useState('');
  const toast = useToast();
  const navigate = useNavigate();
  const schoolList = school.data?.school ? school.data : mine.data?.school ? mine.data : null;
  const running = (games.data?.games ?? []).find((game) => game.mine && game.status !== 'finished' && game.status !== 'cancelled');

  const reloadAll = useCallback(() => { void mine.reload(); void school.reload(); void games.reload(); }, [mine, school, games]);
  const tabs = [
    { id: 'mine', label: 'Mes quiz', count: mine.data?.quizzes.length },
    ...(schoolList ? [{ id: 'school', label: 'Quiz de l’école', count: school.data?.quizzes.length }] : []),
    { id: 'past', label: 'Parties passées' },
  ];

  async function duplicate(quiz: LiveQuizSummary) {
    setFailure('');
    try {
      const copy = await duplicateLiveQuiz(token, quiz.id, newClientId());
      toast(`Copie enregistrée dans vos quiz : ${copy.title}.`);
      reloadAll();
    } catch (problem) { setFailure(errorText(problem)); }
  }
  async function archive(quiz: LiveQuizSummary) {
    setFailure('');
    try {
      await archiveLiveQuiz(token, quiz.id);
      toast('Quiz archivé.');
      setArchiving(null);
      reloadAll();
    } catch (problem) { setFailure(errorText(problem)); setArchiving(null); }
  }
  async function openResults(game: LiveGameSummary) {
    try { setResults(await liveGameResults(token, game.id)); } catch (problem) { setFailure(errorText(problem)); }
  }

  const list = (data: typeof mine, empty: string) => {
    if (data.error && !data.data) return <p className="inline-message warning" role="alert">{errorText(data.error)}</p>;
    if (!data.data) return <SkeletonCard lines={3} label="Chargement des quiz…" />;
    if (!data.data.quizzes.length) {
      return <EmptyState title="Aucun quiz pour le moment" description={empty}
        action={<Link className="btn btn-primary" to="/espace/quiz/nouveau"><Plus size={16} aria-hidden="true" /> Nouveau quiz</Link>} />;
    }
    return (
      <ul className="lq-quizzes lc-stagger">
        {data.data.quizzes.map((quiz) => (
          <li key={quiz.id} className="lq-quiz">
            <div className="lq-quiz-main">
              <h3><Link to={`/espace/quiz/${quiz.id}`}>{quiz.title}</Link></h3>
              <p className="muted">{quiz.levelCode} · {plural(quiz.questionCount, 'question')} · {quiz.questionSeconds} s par question</p>
              <p className="lq-badges">
                {quiz.shared && <Badge tone="green">Partagé avec l’école</Badge>}
                {quiz.source === 'generated' && <Badge>Proposé par LinguaKlar</Badge>}
              </p>
              <p className="muted lq-meta">
                {quiz.shared ? `Créé par ${quiz.author.name}` : 'Quiz personnel'}
                {quiz.updatedBy ? ` · Modifié par ${quiz.updatedBy.name} le ${day.format(new Date(quiz.updatedAt))}` : ''}
              </p>
            </div>
            <div className="lq-quiz-actions">
              <button type="button" className="btn btn-primary btn-sm" disabled={!quiz.canEdit || quiz.questionCount === 0}
                onClick={() => setLaunching(quiz)}><Play size={15} aria-hidden="true" /> Lancer</button>
              <Link className="btn btn-outline btn-sm" to={`/espace/quiz/${quiz.id}`}><Pencil size={15} aria-hidden="true" /> {quiz.canEdit ? 'Modifier' : 'Ouvrir'}</Link>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setHistory(quiz)}><History size={15} aria-hidden="true" /> Historique</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => duplicate(quiz)}><Copy size={15} aria-hidden="true" /> Dupliquer</button>
              {quiz.canArchive && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setArchiving(quiz)}><Archive size={15} aria-hidden="true" /> Archiver</button>}
            </div>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="staff-page lq-page">
      <PageHeading title="Quiz en direct" description="Préparez un quiz, lancez-le en classe : vos élèves répondent depuis leur téléphone ou leur ordinateur."
        action={(
          <div className="lq-heading-actions">
            <Link className="btn btn-outline" to="/espace/quiz/nouveau?generer=1"><Lightbulb size={16} aria-hidden="true" /> Générer avec LinguaKlar</Link>
            <Link className="btn btn-primary" to="/espace/quiz/nouveau"><Plus size={16} aria-hidden="true" /> Nouveau quiz</Link>
          </div>
        )} />
      {running && (
        <Callout tone="info" title="Partie en cours">
          <span>« {running.title} » · {running.scope.name}{running.code ? ` · code ${running.code}` : ''}</span>{' '}
          <Link className="btn btn-primary btn-sm" to={`/espace/quiz/partie/${running.id}`}><Radio size={15} aria-hidden="true" /> Reprendre l’animation</Link>
        </Callout>
      )}
      {classId && <Callout tone="info" title="Lancer un quiz pour la classe">Choisissez un quiz puis « Lancer » : la classe est déjà choisie.</Callout>}
      {failure && <p className="inline-message warning" role="alert">{failure}</p>}
      <Tabs tabs={tabs} value={tab} onChange={(id) => { setTab(id as Tab); setParams((current) => { const next = new URLSearchParams(current); next.set('onglet', id); return next; }, { replace: true }); }}
        label="Quiz en direct" idPrefix="lq" />
      {tab === 'mine' && <TabPanel id="mine" idPrefix="lq">{list(mine, 'Créez votre premier quiz, ou laissez LinguaKlar en proposer un à partir des cours.')}</TabPanel>}
      {tab === 'school' && <TabPanel id="school" idPrefix="lq">{list(school, 'Les quiz partagés par les professeurs de l’école apparaîtront ici.')}</TabPanel>}
      {tab === 'past' && (
        <TabPanel id="past" idPrefix="lq">
          {!games.data ? <SkeletonCard lines={3} label="Chargement des parties…" /> : !games.data.games.length
            ? <EmptyState title="Aucune partie pour le moment" description="Les parties lancées dans vos classes et votre école apparaîtront ici." />
            : (
              <ul className="lq-games">
                {games.data.games.map((game) => (
                  <li key={game.id} className="lq-game">
                    <span><strong>{game.title}</strong>
                      <small className="muted">{game.scope.kind === 'class' ? 'Classe' : 'École'} {game.scope.name} · {when(game.createdAt)} · {plural(game.players, 'joueur')}</small></span>
                    <Badge tone={game.status === 'finished' ? 'neutral' : game.status === 'cancelled' ? 'red' : 'green'}>{liveStatusLabels[game.status]}</Badge>
                    {game.status === 'finished' || game.status === 'cancelled'
                      ? <button type="button" className="btn btn-outline btn-sm" onClick={() => openResults(game)}>Résultats</button>
                      : <Link className="btn btn-outline btn-sm" to={`/espace/quiz/partie/${game.id}`}>{game.mine ? 'Reprendre' : 'Suivre'}</Link>}
                  </li>
                ))}
              </ul>
            )}
        </TabPanel>
      )}
      {launching && <LaunchDialog token={token} quiz={launching} classId={classId}
        onClose={() => setLaunching(null)} onLaunched={(gameId) => navigate(`/espace/quiz/partie/${gameId}`)} />}
      {history && <HistoryDrawer token={token} quiz={history} onClose={() => setHistory(null)} />}
      {results && <ResultsDrawer results={results} onClose={() => setResults(null)} />}
      {archiving && (
        <Dialog title="Archiver ce quiz ?" onClose={() => setArchiving(null)}>
          <p>« {archiving.title} » quittera {archiving.shared ? 'la bibliothèque de l’école' : 'vos quiz'}. Les parties déjà jouées gardent leurs résultats.</p>
          <div className="lq-dialog-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setArchiving(null)}>Garder</button>
            <button type="button" className="btn btn-danger" onClick={() => archive(archiving)}>Archiver</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** Fenêtre « Lancer » : classe ou école (classe préremplie par `?classe=`), durée des questions. */
export function LaunchDialog({ token, quiz, classId, onClose, onLaunched }: {
  token: string; quiz: { id: string; title: string; questionSeconds: number }; classId?: string | null; onClose: () => void;
  onLaunched: (gameId: string) => void;
}) {
  const groupId = useId();
  const [scopes, setScopes] = useState<LiveScope[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [seconds, setSeconds] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const clientId = useMemo(() => newClientId(), []);
  useEffect(() => {
    liveScopes(token).then(({ scopes: list }) => {
      setScopes(list);
      const preset = list.find((scope) => scope.kind === 'class' && scope.id === classId) ?? list[0];
      if (preset) setChosen(`${preset.kind}:${preset.id}`);
    }, (failure) => { setScopes([]); setProblem(errorText(failure)); });
  }, [token, classId]);

  async function launch() {
    const scope = scopes?.find((item) => `${item.kind}:${item.id}` === chosen);
    if (!scope) return;
    setBusy(true);
    setProblem('');
    try {
      const game = await createLiveGame(token, { quizId: quiz.id, scope: { kind: scope.kind, id: scope.id },
        questionSeconds: seconds ? Number(seconds) : null, clientId });
      onLaunched(game.id);
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Lancer « ${quiz.title} »`} onClose={onClose}>
      {!scopes ? <SkeletonCard lines={2} label="Chargement de vos classes…" /> : !scopes.length ? (
        <p className="muted">Vous n’avez ni classe ni école pour lancer une partie : créez une classe ou rejoignez une école.</p>
      ) : (
        <fieldset className="lq-scopes">
          <legend>Pour qui ?</legend>
          {scopes.map((scope) => (
            <label key={`${scope.kind}:${scope.id}`} className="lq-scope">
              <input type="radio" name={groupId} value={`${scope.kind}:${scope.id}`} checked={chosen === `${scope.kind}:${scope.id}`}
                onChange={(event) => setChosen(event.target.value)} />
              <span>{scope.kind === 'class' ? `Classe ${scope.name}` : `Toute l’école · ${scope.name}`}{scope.levelCode ? ` · ${scope.levelCode}` : ''}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="field">
        <label htmlFor={`${groupId}-seconds`}>Temps par question</label>
        <select id={`${groupId}-seconds`} value={seconds} onChange={(event) => setSeconds(event.target.value)}>
          <option value="">Comme prévu dans le quiz ({quiz.questionSeconds} s)</option>
          {[10, 20, 30, 60, 90].map((value) => <option key={value} value={value}>{value} secondes</option>)}
        </select>
      </div>
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      <div className="lq-dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="button" className="btn btn-primary" disabled={busy || !chosen} onClick={launch}><Play size={16} aria-hidden="true" /> Lancer la partie</button>
      </div>
    </Dialog>
  );
}

const changeLabels: Record<string, string> = {
  created: 'Créé', edited: 'Modifié', shared: 'Partagé avec l’école', unshared: 'Partage retiré', archived: 'Archivé',
  restored: 'Rétabli', duplicated: 'Copié',
};
const fieldLabels: Record<string, string> = { title: 'titre', levelCode: 'niveau', questionSeconds: 'durée', questions: 'questions', shared: 'partage' };

export function HistoryDrawer({ token, quiz, onClose }: { token: string; quiz: { id: string; title: string }; onClose: () => void }) {
  const [history, setHistory] = useState<LiveQuizHistory | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => { liveQuizHistory(token, quiz.id).then(setHistory, (failure) => setProblem(errorText(failure))); }, [token, quiz.id]);
  return (
    <Drawer title="Historique" description={quiz.title} onClose={onClose}>
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      {!history && !problem ? <SkeletonCard lines={3} label="Chargement de l’historique…" /> : (
        <ol className="lq-history">
          {(history?.revisions ?? []).map((revision) => (
            <li key={revision.version}>
              <strong>Version {revision.version} · {changeLabels[revision.change] ?? revision.change}</strong>
              <span className="muted">{revision.editor.name} · {when(revision.editedAt)}
                {revision.fields.length ? ` · ${revision.fields.map((field) => fieldLabels[field] ?? field).join(', ')}` : ''}</span>
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  );
}
