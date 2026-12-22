/**
 * Écran de l'animateur (EVO-122), `/espace/quiz/partie/:gameId`, pensé pour le vidéoprojecteur (plein écran) :
 * - salle d'attente : code en grand, QR code de la page « Rejoindre », joueurs (« Prénom I. ») et retrait d'un joueur ;
 * - question : compte à rebours tiré de l'échéance du serveur, réponses reçues (canal « live-host: »), tuiles en couleur
 *   et en forme ; révélation automatique à l'échéance (plus le délai de grâce) ou quand tous ont répondu, « Passer » sinon ;
 * - révélation : barres de répartition, bonne réponse, explication ; classement des 5 premiers ; podium et résultats.
 * Un professeur du périmètre (ou l'administration) voit la partie sans la conduire.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Expand, Minimize, Play, SkipForward, Trophy, UserMinus, Users, X } from 'lucide-react';
import { Badge } from '../../components/ui';
import { Drawer, SkeletonCard, useToast } from '../../design/kit';
import { useBusyActivity } from '../help/calm';
import { errorText } from '../exchanges/common';
import { useLiveGame } from '../../integration/live-quiz-channel';
import {
  cancelLiveGame, isEnded, joinUrl, liveGameResults, nextLiveGame, removeLivePlayer, startLiveGame, type LiveHostView,
  type LiveResults,
} from '../../integration/live-quiz';
import { AnswerTile, Countdown, JoinQr, Podium, Shape, pointsText, rankText, useCountdown } from './live-ui';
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
  // EVO-146 : le professeur anime un quiz en direct, écran concentré (hors salle d'attente et fin).
  useFocusMode('quiz', state?.status === 'question' || state?.status === 'reveal' || state?.status === 'leaderboard');
  const seconds = useCountdown(state?.status === 'question' ? state.deadline : null, offset);
  const answered = counts && state && counts.index === state.index ? counts.answered : view?.answered ?? 0;
  const players = counts?.players ?? view?.activePlayers ?? 0;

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

  async function toggleFull() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.current?.requestFullscreen();
    } catch {
      toast('Le plein écran n’est pas disponible sur cet appareil.', 'warning');
    }
  }

  async function showResults() {
    try {
      setResults(await liveGameResults(token, gameId));
    } catch (problem) {
      setFailure(errorText(problem));
    }
  }

  if (!view) {
    return (
      <div className="staff-page lq-page">
        {error ? <p className="inline-message warning" role="alert">{errorText(error)}</p> : <SkeletonCard lines={5} label="Chargement de la partie…" />}
        <Link className="text-link" to="/espace/quiz"><ArrowLeft size={16} aria-hidden="true" /> Retour aux quiz</Link>
      </div>
    );
  }

  const control = view.canControl;
  const question = state?.question ?? null;
  const last = state ? state.index + 1 >= state.count : false;
  const url = view.code ? joinUrl(view.code) : '';

  return (
    <div className={`lq-host${full ? ' is-full' : ''}`} ref={root}>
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
          <button type="button" className="btn btn-outline btn-sm" onClick={toggleFull} aria-pressed={full}>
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
            <h2><Users size={20} aria-hidden="true" /> {players} élève{players > 1 ? 's' : ''} sur {view.maxPlayers}</h2>
            {view.players.filter((player) => !player.removed).length === 0
              ? <p className="muted">En attente des élèves de {view.scope.kind === 'class' ? 'la classe' : 'l’école'}…</p>
              : (
                <ul className="lq-chips">
                  {view.players.filter((player) => !player.removed).map((player) => (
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
        <section className="lq-stage" aria-labelledby="lq-question">
          <div className="lq-stage-top">
            {state.status === 'question'
              ? <Countdown seconds={seconds} total={state.seconds} />
              : <span className="lq-stage-label">Réponse</span>}
            <p className="lq-answered" aria-live="polite">{state.status === 'question' ? answered : state.reveal?.answered ?? 0} / {players} réponse{players > 1 ? 's' : ''}</p>
            {question.points === 'double' && <Badge tone="amber">Points doubles</Badge>}
          </div>
          <h2 id="lq-question" className="lq-prompt">{question.prompt}</h2>
          <div className={`lq-tiles lq-tiles-${question.options.length}`}>
            {question.options.map((option, index) => (
              <AnswerTile key={option.id} option={option} index={index}
                state={state.reveal ? (state.reveal.correctIds.includes(option.id) ? 'right' : 'wrong') : undefined}
                count={state.reveal ? state.reveal.distribution[option.id] ?? 0 : undefined} />
            ))}
          </div>
          {state.reveal && (
            <div className="lq-bars" aria-label="Répartition des réponses">
              {question.options.map((option, index) => {
                const count = state.reveal?.distribution[option.id] ?? 0;
                const total = Math.max(1, state.reveal?.answered ?? 0);
                return (
                  <div key={option.id} className={`lq-bar lq-bar-${index % 4}${state.reveal?.correctIds.includes(option.id) ? ' is-right' : ''}`}>
                    <span className="lq-bar-fill" style={{ height: `${Math.round((count / total) * 100)}%` }} aria-hidden="true" />
                    <span className="lq-bar-legend"><Shape index={index} size={16} /> {count}</span>
                  </div>
                );
              })}
            </div>
          )}
          {state.reveal?.explanation && <p className="lq-explanation">{state.reveal.explanation}</p>}
          {control && (
            <div className="lq-actions">
              {state.status === 'question'
                ? <button type="button" className="btn btn-outline" disabled={busy} onClick={() => act(() => nextLiveGame(token, gameId, true))}>
                  <SkipForward size={16} aria-hidden="true" /> Passer</button>
                : <button type="button" className="btn btn-primary btn-lg" disabled={busy} autoFocus onClick={() => act(() => nextLiveGame(token, gameId))}>
                  <Trophy size={18} aria-hidden="true" /> Afficher le classement</button>}
            </div>
          )}
        </section>
      )}

      {state?.status === 'leaderboard' && (
        <section className="lq-stage" aria-labelledby="lq-board">
          <h2 id="lq-board" className="lq-prompt">Classement</h2>
          <ol className="lq-board">
            {state.top.map((row) => (
              <li key={row.playerId}><span className="lq-board-rank">{rankText(row.rank)}</span><span className="lq-board-name">{row.name}</span>
                <span className="lq-board-score">{pointsText(row.score)}</span></li>
            ))}
          </ol>
          {control && (
            <div className="lq-actions">
              <button type="button" className="btn btn-primary btn-lg" disabled={busy} autoFocus onClick={() => act(() => nextLiveGame(token, gameId))}>
                {last ? <><Trophy size={18} aria-hidden="true" /> Voir le podium</> : <><Play size={18} aria-hidden="true" /> Question suivante</>}
              </button>
            </div>
          )}
        </section>
      )}

      {view.status === 'finished' && state && (
        <section className="lq-stage" aria-labelledby="lq-end">
          <h2 id="lq-end" className="lq-prompt">Podium</h2>
          <Podium top={state.top} />
          <div className="lq-actions">
            <button type="button" className="btn btn-primary" onClick={showResults}>Voir les résultats</button>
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
      {results && <ResultsDrawer results={results} onClose={() => setResults(null)} />}
    </div>
  );
}

/** Résultats d'une partie (animateur, professeurs du périmètre) : joueurs classés, réponses par question. */
export function ResultsDrawer({ results, onClose }: { results: LiveResults; onClose: () => void }) {
  return (
    <Drawer title={`Résultats · ${results.title}`} wide onClose={onClose}
      description={`${results.scope.kind === 'class' ? 'Classe' : 'École'} ${results.scope.name} · ${results.players.length} joueur${results.players.length > 1 ? 's' : ''}`}>
      <div className="lq-results">
        <h3>Joueurs</h3>
        {results.players.length === 0 ? <p className="muted">Aucun joueur.</p> : (
          <table className="lq-table">
            <thead><tr><th scope="col">Rang</th><th scope="col">Élève</th><th scope="col">Points</th><th scope="col">Bonnes réponses</th></tr></thead>
            <tbody>
              {results.players.map((player) => (
                <tr key={player.playerId}>
                  <td>{player.removed ? 'Retiré' : rankText(player.rank)}</td><td>{player.name}</td>
                  <td>{player.score.toLocaleString('fr-FR')}</td><td>{player.correct} / {results.questionCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h3>Questions</h3>
        <ol className="lq-result-questions">
          {results.questions.map((question) => (
            <li key={question.index}>
              <strong>{question.prompt}</strong>
              <span className="muted">{question.correct ?? 0} bonne{(question.correct ?? 0) > 1 ? 's' : ''} réponse{(question.correct ?? 0) > 1 ? 's' : ''} sur {question.answered ?? 0}</span>
              <ul>
                {question.options.map((option, index) => (
                  <li key={option.id} className={question.correctIds.includes(option.id) ? 'is-right' : ''}>
                    <Shape index={index} size={14} /> {option.label} · {question.distribution?.[option.id] ?? 0}
                    {question.correctIds.includes(option.id) && <span className="sr-only"> (bonne réponse)</span>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>
    </Drawer>
  );
}
