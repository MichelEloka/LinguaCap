/**
 * Écran de l'animateur (EVO-122), `/espace/quiz/partie/:gameId`, pensé pour le vidéoprojecteur (plein écran, 1440 et
 * 1024 px d'abord). Refait pour EVO-147 :
 * - salle d'attente : code et QR code en grand, adresse de la page « Rejoindre », élèves qui arrivent (« Prénom I. »),
 *   retrait d'un élève ;
 * - question : numéro, temps en chiffres et en barre (échéance du serveur), réponses reçues (canal « live-host: »), tuiles
 *   à lettres A à D ; révélation automatique à l'échéance (plus le délai de grâce) ou quand tous ont répondu, « Passer »
 *   sinon ;
 * - révélation : bonne réponse marquée (signe et mot), part des élèves sur chaque réponse dans la tuile (barre, nombre,
 *   pourcentage), explication ; classement des 5 premiers (points de la question, série) ; podium ;
 * - commandes : « Passer », « Afficher le classement », « Question suivante », « Voir le podium » ; raccourcis (→ ou N la
 *   suite, S passer, F plein écran) ; élèves de la partie à tout moment (retrait d'un élève en cours de partie) ;
 * - résultats pour le professeur : par élève (points, bonnes réponses, meilleure série, réponse à chaque question) et par
 *   question (taux de réussite, les plus difficiles d'abord, répartition).
 * Un professeur du périmètre (ou l'administration) voit la partie sans la conduire (« Lecture seule »).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Check, Expand, Minimize, Minus, Play, SkipForward, Trophy, UserMinus, Users, X } from 'lucide-react';
import { Badge } from '../../components/ui';
import { Drawer, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { useBusyActivity } from '../help/calm';
import { errorText } from '../exchanges/common';
import { useLiveGame } from '../../integration/live-quiz-channel';
import {
  cancelLiveGame, isEnded, joinUrl, liveGameResults, nextLiveGame, removeLivePlayer, startLiveGame, type LiveHostView,
  type LiveResultQuestion, type LiveResults,
} from '../../integration/live-quiz';
import { AnswerTile, Countdown, JoinQr, Podium, StreakBadge, TileLetter, pointsText, rankText, useCountdown } from './live-ui';
import { useFocusMode } from '../exchanges/focus';
import './live-quiz.css';

const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

export function HostScreen({ token }: { token: string }) {
  const { gameId = '' } = useParams();
  useBusyActivity();
  const toast = useToast();
  const { view, error, offset, counts, replace, live } = useLiveGame<LiveHostView>(token, gameId, true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [results, setResults] = useState<LiveResults | null>(null);
  const [showResults, setShowResults] = useState(false);
  const [showPlayers, setShowPlayers] = useState(false);
  const [full, setFull] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const advanced = useRef('');

  const [retry, setRetry] = useState(0);
  const act = useCallback(async (action: () => Promise<LiveHostView>, quiet = false) => {
    setBusy(true);
    if (!quiet) setFailure('');
    try {
      replace(await action());
      return true;
    } catch (problem) {
      if (!quiet) setFailure(errorText(problem));
      return false;
    } finally {
      setBusy(false);
    }
  }, [replace]);

  const state = view?.state;
  const playing = state?.status === 'question' || state?.status === 'reveal' || state?.status === 'leaderboard';
  // EVO-146 : le professeur anime un quiz en direct, écran concentré (hors salle d'attente et fin).
  useFocusMode('quiz', playing);
  const seconds = useCountdown(state?.status === 'question' ? state.deadline : null, offset);
  const answered = counts && state && counts.index === state.index ? counts.answered : view?.answered ?? 0;
  const players = counts?.players ?? view?.activePlayers ?? 0;
  const control = view?.canControl ?? false;

  // Révélation automatique : échéance passée (plus la grâce de 1,5 s) ou tous les joueurs ont répondu.
  useEffect(() => {
    if (!view?.canControl || state?.status !== 'question' || busy) return undefined;
    const key = `${state.seq}`;
    if (advanced.current === key) return undefined;
    const all = players > 0 && answered >= players;
    const due = state.deadline ? Date.parse(state.deadline) + 1600 - (Date.now() + offset) : 0;
    const timer = window.setTimeout(() => {
      advanced.current = key;
      void act(() => nextLiveGame(token, gameId), true).then((done) => {
        // Horloges un peu décalées : nouvel essai une seconde plus tard.
        if (!done) window.setTimeout(() => { advanced.current = ''; setRetry((count) => count + 1); }, 1000);
      });
    }, all ? 600 : Math.max(0, due));
    return () => window.clearTimeout(timer);
  }, [view?.canControl, state?.status, state?.seq, state?.deadline, answered, players, offset, busy, act, token, gameId, retry]);

  useEffect(() => {
    const change = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);

  const toggleFull = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.current?.requestFullscreen();
    } catch {
      toast('Le plein écran n’est pas disponible sur cet appareil.', 'warning');
    }
  }, [toast]);

  // Résultats lus à la fin (bilan sous le podium) ou à la demande.
  const loadResults = useCallback(async () => {
    try {
      setResults(await liveGameResults(token, gameId));
      return true;
    } catch (problem) {
      setFailure(errorText(problem));
      return false;
    }
  }, [token, gameId]);
  useEffect(() => {
    if (view?.status === 'finished') void loadResults();
  }, [view?.status, loadResults]);

  // Raccourcis de l'animateur : → ou N la suite, S passer la question, F plein écran (jamais dans un champ ni une fenêtre).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, dialog, [contenteditable="true"]')) return;
      const key = event.key.toLowerCase();
      if (key === 'f') { event.preventDefault(); void toggleFull(); return; }
      if (!control || busy || !state) return;
      if (state.status === 'question' && key === 's') { event.preventDefault(); void act(() => nextLiveGame(token, gameId, true)); return; }
      if ((state.status === 'reveal' || state.status === 'leaderboard') && (key === 'arrowright' || key === 'n')) {
        event.preventDefault();
        void act(() => nextLiveGame(token, gameId));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [control, busy, state, act, token, gameId, toggleFull]);

  if (!view) {
    return (
      <div className="staff-page lq-page">
        {error ? <p className="inline-message warning" role="alert">{errorText(error)}</p> : <SkeletonCard lines={5} label="Chargement de la partie…" />}
        <Link className="text-link" to="/espace/quiz"><ArrowLeft size={16} aria-hidden="true" /> Retour aux quiz</Link>
      </div>
    );
  }

  const question = state?.question ?? null;
  const last = state ? state.index + 1 >= state.count : false;
  const url = view.code ? joinUrl(view.code) : '';
  const present = view.players.filter((player) => !player.removed);

  return (
    <div className={`lq-host${full ? ' is-full' : ''}${playing ? ' is-playing' : ''}`} ref={root}>
      <header className="lq-host-head">
        <Link className="btn btn-ghost btn-sm" to="/espace/quiz"><ArrowLeft size={16} aria-hidden="true" /> Quiz</Link>
        <div className="lq-host-title">
          <h1>{view.title}</h1>
          <p className="muted">{view.scope.kind === 'class' ? 'Classe' : 'École'} {view.scope.name} · {view.levelCode}
            {state && state.index >= 0 && !isEnded(state.status) && <> · Question {state.index + 1} / {state.count}</>}</p>
        </div>
        <div className="lq-host-tools">
          {!live && !isEnded(view.status) && <Badge tone="amber">Connexion de secours</Badge>}
          {view.role === 'observer' && <Badge>Lecture seule</Badge>}
          {view.status !== 'lobby' && (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowPlayers(true)}>
              <Users size={16} aria-hidden="true" /> {`Élèves (${players})`}
            </button>
          )}
          <button type="button" className="btn btn-outline btn-sm" onClick={toggleFull} aria-pressed={full} aria-keyshortcuts="F">
            {full ? <Minimize size={16} aria-hidden="true" /> : <Expand size={16} aria-hidden="true" />} {full ? 'Quitter le plein écran' : 'Plein écran'}
          </button>
        </div>
      </header>
      {failure && <p className="inline-message warning" role="alert">{failure}</p>}

      {view.status === 'lobby' && (
        <section className="lq-lobby" aria-labelledby="lq-lobby-title">
          <div className="lq-join">
            <h2 id="lq-lobby-title">Rejoignez la partie</h2>
            <p>Sur LinguaKlar : <strong>Rejoindre un quiz</strong>, puis le code</p>
            {view.code && <p className="lq-code" aria-label={`Code de la partie : ${view.code.split('').join(' ')}`}>{spaced(view.code)}</p>}
            {url && <JoinQr url={url} />}
            {url && <p className="lq-url">{url.replace(/^https?:\/\//, '')}</p>}
          </div>
          <div className="lq-players">
            <h2><Users size={20} aria-hidden="true" /> <span className="lq-players-count">{players}</span> {`élève${players > 1 ? 's' : ''} sur ${view.maxPlayers}`}</h2>
            {present.length === 0
              ? <p className="muted">En attente des élèves de {view.scope.kind === 'class' ? 'la classe' : 'l’école'}…</p>
              : (
                <ul className="lq-chips" aria-label="Élèves arrivés">
                  {present.map((player) => (
                    <li key={player.playerId} className="lq-chip">
                      <span>{player.name}</span>
                      {control && (
                        <button type="button" className="icon-button" aria-label={`Retirer ${player.name}`} disabled={busy}
                          onClick={() => act(() => removeLivePlayer(token, gameId, player.playerId))}>
                          <UserMinus size={16} aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            {control && (
              <div className="lq-actions">
                <button type="button" className="btn btn-primary btn-lg" disabled={busy || players === 0}
                  onClick={() => act(() => startLiveGame(token, gameId))}><Play size={18} aria-hidden="true" /> Commencer la partie</button>
                <button type="button" className="btn btn-ghost" disabled={busy}
                  onClick={() => act(() => cancelLiveGame(token, gameId))}><X size={16} aria-hidden="true" /> Annuler la partie</button>
              </div>
            )}
          </div>
        </section>
      )}

      {state && (state.status === 'question' || state.status === 'reveal') && question && (
        <section className={`lq-stage${state.reveal ? ' is-reveal' : ''}`} aria-labelledby="lq-question">
          <div className="lq-stage-top">
            <span className="lq-stage-step">{`Question ${state.index + 1} / ${state.count}`}</span>
            {state.status === 'question'
              ? <Countdown seconds={seconds} total={state.seconds} wide />
              : <span className="lq-stage-label"><Check size={18} strokeWidth={2.5} aria-hidden="true" /> Réponse</span>}
            <p className="lq-answered" aria-live="polite">{state.status === 'question' ? answered : state.reveal?.answered ?? 0} / {players} réponse{players > 1 ? 's' : ''}</p>
            {question.points === 'double' && <Badge tone="amber">Points doubles</Badge>}
          </div>
          <h2 id="lq-question" className="lq-prompt">{question.prompt}</h2>
          <div className={`lq-tiles lq-tiles-${question.options.length}`} role={state.reveal ? 'group' : undefined}
            aria-label={state.reveal ? 'Répartition des réponses' : undefined}>
            {question.options.map((option, index) => (
              <AnswerTile key={option.id} option={option} index={index}
                state={state.reveal ? (state.reveal.correctIds.includes(option.id) ? 'right' : 'faded') : undefined}
                count={state.reveal ? state.reveal.distribution[option.id] ?? 0 : undefined} answered={state.reveal?.answered ?? 0} />
            ))}
          </div>
          {state.reveal?.explanation && <p className="lq-explanation"><BookOpen size={20} aria-hidden="true" /> <span>{state.reveal.explanation}</span></p>}
          {control && (
            <div className="lq-actions">
              {state.status === 'question'
                ? <button type="button" className="btn btn-outline" disabled={busy} aria-keyshortcuts="S" onClick={() => act(() => nextLiveGame(token, gameId, true))}>
                  <SkipForward size={16} aria-hidden="true" /> Passer</button>
                : <button type="button" className="btn btn-primary btn-lg" disabled={busy} autoFocus aria-keyshortcuts="ArrowRight N" onClick={() => act(() => nextLiveGame(token, gameId))}>
                  <Trophy size={18} aria-hidden="true" /> Afficher le classement</button>}
              <ShortcutHint question={state.status === 'question'} />
            </div>
          )}
        </section>
      )}

      {state?.status === 'leaderboard' && (
        <section className="lq-stage" aria-labelledby="lq-board">
          <div className="lq-stage-top"><span className="lq-stage-step">{`Après la question ${state.index + 1} / ${state.count}`}</span></div>
          <h2 id="lq-board" className="lq-prompt">Classement</h2>
          <ol className="lq-board" aria-label="Classement">
            {state.top.map((row) => {
              const result = state.results?.[row.playerId];
              return (
                <li key={row.playerId}>
                  <span className="lq-board-rank">{rankText(row.rank)}</span>
                  <span className="lq-board-name">{row.name}
                    {result && result[0] > 0 && <small>{`+${result[0].toLocaleString('fr-FR')} à cette question`}</small>}</span>
                  <span className="lq-board-score"><StreakBadge streak={result?.[4] ?? 0} compact />{pointsText(row.score)}</span>
                </li>
              );
            })}
          </ol>
          {control && (
            <div className="lq-actions">
              <button type="button" className="btn btn-primary btn-lg" disabled={busy} autoFocus aria-keyshortcuts="ArrowRight N" onClick={() => act(() => nextLiveGame(token, gameId))}>
                {last ? <><Trophy size={18} aria-hidden="true" /> Voir le podium</> : <><Play size={18} aria-hidden="true" /> Question suivante</>}
              </button>
              <ShortcutHint question={false} />
            </div>
          )}
        </section>
      )}

      {view.status === 'finished' && state && (
        <section className="lq-stage lq-final" aria-labelledby="lq-end">
          <h2 id="lq-end" className="lq-prompt">Podium</h2>
          <Podium top={state.top} />
          {results && <ResultsSummary results={results} />}
          <div className="lq-actions">
            <button type="button" className="btn btn-primary" onClick={async () => { if (results || await loadResults()) setShowResults(true); }}>Voir les résultats</button>
            <Link className="btn btn-outline" to="/espace/quiz">Retour aux quiz</Link>
          </div>
        </section>
      )}
      {view.status === 'cancelled' && (
        <section className="lq-stage">
          <h2 className="lq-prompt">Partie annulée</h2>
          <Link className="btn btn-outline" to="/espace/quiz">Retour aux quiz</Link>
        </section>
      )}
      {showResults && results && <ResultsDrawer results={results} onClose={() => setShowResults(false)} />}
      {showPlayers && (
        <Drawer title="Élèves de la partie" onClose={() => setShowPlayers(false)}
          description={control ? `${players} élève${players > 1 ? 's' : ''} dans la partie : un élève retiré ne peut plus répondre.`
            : `${players} élève${players > 1 ? 's' : ''} dans la partie.`}>
          <ul className="lq-roster">
            {[...view.players].sort((a, b) => Number(a.removed) - Number(b.removed) || (a.rank ?? 999) - (b.rank ?? 999) || a.name.localeCompare(b.name, 'fr'))
              .map((player) => (
                <li key={player.playerId} className={player.removed ? 'is-removed' : ''}>
                  <span className="lq-roster-rank">{player.removed ? '—' : rankText(player.rank)}</span>
                  <span className="lq-roster-name">{player.name}<small>{player.removed ? 'Retiré de la partie' : pointsText(player.score)}</small></span>
                  {control && !player.removed && !isEnded(view.status) && (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} aria-label={`Retirer ${player.name}`}
                      onClick={() => act(() => removeLivePlayer(token, gameId, player.playerId))}>
                      <UserMinus size={16} aria-hidden="true" /> Retirer
                    </button>
                  )}
                </li>
              ))}
          </ul>
        </Drawer>
      )}
    </div>
  );
}

/** Raccourcis de l'animateur, rappelés sous les commandes (masqués sur un écran tactile). */
function ShortcutHint({ question }: { question: boolean }) {
  return (
    <p className="lq-shortcuts" aria-hidden="true">
      <span>{question ? <><kbd>S</kbd> Passer</> : <><kbd>→</kbd> Suivant</>}</span> <span><kbd>F</kbd> Plein écran</span>
    </p>
  );
}

/** Taux de réussite d'une question (bonnes réponses sur réponses reçues), null sans réponse. */
const successOf = (question: LiveResultQuestion) => (question.answered ? (question.correct ?? 0) / question.answered : null);
const percent = (ratio: number) => `${Math.round(ratio * 100)} %`;

/** Bilan sous le podium : réussite moyenne, question la plus difficile. */
function ResultsSummary({ results }: { results: LiveResults }) {
  const rated = results.questions.map((question) => ({ question, success: successOf(question) }))
    .filter((entry): entry is { question: LiveResultQuestion; success: number } => entry.success !== null);
  if (!rated.length) return null;
  const average = rated.reduce((sum, entry) => sum + entry.success, 0) / rated.length;
  const hardest = [...rated].sort((a, b) => a.success - b.success || a.question.index - b.question.index)[0];
  return (
    <dl className="lq-summary">
      <div><dt>Réussite moyenne</dt><dd>{percent(average)}</dd></div>
      <div><dt>Joueurs</dt><dd>{results.players.filter((player) => !player.removed).length}</dd></div>
      <div className="is-wide"><dt>{`Question la plus difficile (${percent(hardest.success)} de réussite)`}</dt><dd>{`${hardest.question.index + 1}. ${hardest.question.prompt}`}</dd></div>
    </dl>
  );
}

type Mark = 'right' | 'wrong' | 'none';

/** Réponse de chaque élève à chaque question (null : résultats d'un serveur plus ancien, sans le détail). */
function marksOf(results: LiveResults): Map<string, Mark[]> | null {
  if (!results.questions.length || results.questions.some((question) => !question.answers)) return null;
  const marks = new Map<string, Mark[]>();
  const questions = [...results.questions].sort((a, b) => a.index - b.index);
  for (const player of results.players) {
    marks.set(player.playerId, questions.map((question) => {
      const given = question.answers?.find((answer) => answer.playerId === player.playerId);
      return given ? (given.correct ? 'right' : 'wrong') : 'none';
    }));
  }
  return marks;
}

const longest = (marks: Mark[]) => marks.reduce((state, mark) => {
  const streak = mark === 'right' ? state.streak + 1 : 0;
  return { streak, best: Math.max(state.best, streak) };
}, { streak: 0, best: 0 }).best;

const markWords: Record<Mark, string> = { right: 'bonne réponse', wrong: 'mauvaise réponse', none: 'sans réponse' };

/**
 * Résultats d'une partie (animateur, professeurs du périmètre) : par élève (rang, points, bonnes réponses, meilleure série,
 * réponse à chaque question) ou par question (les plus difficiles d'abord : réussite, bonne réponse, répartition).
 */
export function ResultsDrawer({ results, onClose }: { results: LiveResults; onClose: () => void }) {
  const [tab, setTab] = useState<'players' | 'questions'>('players');
  const marks = useMemo(() => marksOf(results), [results]);
  const questions = useMemo(() => [...results.questions].sort((a, b) => {
    const left = successOf(a) ?? 2;
    const right = successOf(b) ?? 2;
    return left - right || a.index - b.index;
  }), [results.questions]);
  return (
    <Drawer title={`Résultats · ${results.title}`} wide onClose={onClose}
      description={`${results.scope.kind === 'class' ? 'Classe' : 'École'} ${results.scope.name} · ${results.players.length} joueur${results.players.length > 1 ? 's' : ''} · ${results.questionCount} question${results.questionCount > 1 ? 's' : ''}`}>
      <div className="lq-results">
        <Segmented label="Résultats" value={tab} onChange={setTab}
          options={[{ value: 'players', label: 'Par élève' }, { value: 'questions', label: 'Par question' }]} />
        {tab === 'players' ? (
          results.players.length === 0 ? <p className="muted">Aucun joueur.</p> : (
            <div className="lq-table-wrap">
              <table className="lq-table">
                <thead>
                  <tr><th scope="col">Rang</th><th scope="col">Élève</th><th scope="col">Points</th><th scope="col">Bonnes réponses</th>
                    {marks && <><th scope="col">Meilleure série</th><th scope="col">Questions</th></>}</tr>
                </thead>
                <tbody>
                  {results.players.map((player) => {
                    const row = marks?.get(player.playerId) ?? [];
                    return (
                      <tr key={player.playerId} className={player.removed ? 'is-removed' : ''}>
                        <td>{player.removed ? 'Retiré de la partie' : rankText(player.rank)}</td><td>{player.name}</td>
                        <td>{player.score.toLocaleString('fr-FR')}</td><td>{player.correct} / {results.questionCount}</td>
                        {marks && (
                          <>
                            <td>{longest(row)}</td>
                            <td>
                              <span className="lq-marks">
                                {row.map((mark, index) => (
                                  <span key={index} className={`lq-mark is-${mark}`} title={`Question ${index + 1} : ${markWords[mark]}`}>
                                    {mark === 'right' ? <Check size={13} strokeWidth={2.75} aria-hidden="true" />
                                      : mark === 'wrong' ? <X size={13} strokeWidth={2.75} aria-hidden="true" /> : <Minus size={13} strokeWidth={2.75} aria-hidden="true" />}
                                    <span className="sr-only">{`Question ${index + 1} : ${markWords[mark]}`}</span>
                                  </span>
                                ))}
                              </span>
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <>
            <p className="muted lq-results-note">Les questions les moins réussies d’abord.</p>
            <ol className="lq-result-questions">
              {questions.map((question) => {
                const success = successOf(question);
                return (
                  <li key={question.index}>
                    <div className="lq-result-head">
                      <span className="lq-result-number">{question.index + 1}</span>
                      <strong>{question.prompt}</strong>
                      <span className="lq-result-rate">{success === null ? 'Aucune réponse' : `${percent(success)} de réussite`}</span>
                    </div>
                    <span className="lq-rate-track" aria-hidden="true"><span style={{ width: `${Math.round((success ?? 0) * 100)}%` }} /></span>
                    <span className="muted">{`${question.correct ?? 0} bonne${(question.correct ?? 0) > 1 ? 's' : ''} réponse${(question.correct ?? 0) > 1 ? 's' : ''} sur ${question.answered ?? 0}`}</span>
                    <ul>
                      {question.options.map((option, index) => (
                        <li key={option.id} className={question.correctIds.includes(option.id) ? 'is-right' : ''}>
                          <TileLetter index={index} /> <span>{option.label}</span>
                          <span className="lq-result-count">{question.distribution?.[option.id] ?? 0}</span>
                          {question.correctIds.includes(option.id) && <><Check size={14} strokeWidth={2.5} aria-hidden="true" /><span className="sr-only"> (bonne réponse)</span></>}
                        </li>
                      ))}
                    </ul>
                    {question.explanation && <p className="lq-result-explanation">{question.explanation}</p>}
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>
    </Drawer>
  );
}
