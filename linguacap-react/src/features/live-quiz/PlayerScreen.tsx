/**
 * Écran du joueur (EVO-122), `/espace/quiz/jouer/:gameId`, pensé d'abord pour un téléphone (390 px), thème sombre
 * compris. Refait pour EVO-147 :
 * - question : temps en chiffres et en barre, énoncé lisible, 2 à 4 grandes réponses à portée du pouce (lettres A à D,
 *   touches 1 à 4 ou A à D), l'une sous l'autre sur téléphone ;
 * - réponse envoyée : la réponse choisie reste marquée, « Réponse envoyée », jamais juste ou faux avant la révélation ;
 * - révélation : juste, faux ou pas de réponse en mots et en signe, points gagnés, série, rang, bonne réponse marquée et
 *   explication ;
 * - fin : rang, points, bonnes réponses, meilleure série, podium (sauf seul), questions à revoir d'abord, puis « Rejouer »,
 *   « Revanche » ou « Rejouer en solo » et les classements.
 * Tout vient de l'état public (canal « live: » ou lecture de secours) ; une zone invisible annonce chaque étape aux
 * lecteurs d'écran. Sur téléphone, la barre du bas de l'espace s'efface pendant la partie.
 *
 * EVO-140/141 : partie sans animateur (quiz LinguaKlar d'un niveau, rejeu, partie rapide), au nom de LinguaKlar
 * (pictogramme de la marque) : compte à rebours de la salle jusqu'au début prévu, étapes minutées ; chaque écran relit la
 * partie à la fin de l'étape en cours (avec un léger décalage), ce qui fait avancer la partie côté serveur.
 *
 * EVO-154/155 : parties entre élèves (partie rapide, défi en direct, solo) plus vivantes (LivePulse : qui a répondu et en
 * combien de temps, réponse juste la plus rapide, classement qui bouge) ; seul, ni rang ni podium.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Check, Clock, ListOrdered, Minus, Send, Users, X } from 'lucide-react';
import { LogoMark } from '../../components/Logo';
import { SkeletonCard } from '../../design/kit';
import { Badge } from '../../components/ui';
import { useBusyActivity } from '../help/calm';
import { errorText, newClientId } from '../exchanges/common';
import { GameEndPrompt } from '../feedback/prompts';
import { useLiveGame } from '../../integration/live-quiz-channel';
import { answerLiveGame, liveGameResults, type LivePlayerView, type LiveResults, type LiveState } from '../../integration/live-quiz';
import { levelQuizPath, parisHour, remainingText } from '../../integration/live-linguaklar';
import { Countdown, Podium, StreakBadge, TileLetter, TileMark, pointsText, rankText, tileClass, useCountdown, type TileState } from './live-ui';
import { useFocusMode } from '../exchanges/focus';
import { AnswerStrip, MatchEndActions, MovingBoard, RevealPulse } from './LivePulse';
import { EndStats, LiveReview, bestStreakOf } from './LiveReview';
import './live-quiz.css';

/** Parties entre élèves : nom du périmètre (Évaluations, LiveMatchStore) et phrase de la salle d'attente. */
const matchScopeTexts: Record<string, string> = {
  'Partie rapide': 'Partie rapide entre élèves du même niveau',
  'Défi en direct': 'Défi en direct entre deux camarades',
  'Quiz en solo': 'Seul, sans adversaire : ni rang ni podium',
};

export function PlayerScreen({ token }: { token: string }) {
  const { gameId = '' } = useParams();
  useBusyActivity();
  const { view, error, offset, reload } = useLiveGame<LivePlayerView>(token, gameId, false);
  const state = view?.state;
  const me = view?.me;
  const auto = state?.auto === true;
  useAutoSteps(auto ? state ?? null : null, offset, reload);
  const lobbyLeft = useRemaining(auto && state?.status === 'lobby' ? state.startsAt ?? null : null, offset);
  const [sent, setSent] = useState<{ index: number; optionId: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const [results, setResults] = useState<LiveResults | null>(null);
  const seconds = useCountdown(state?.status === 'question' ? state.deadline : null, offset);
  const playing = state?.status === 'question' || state?.status === 'reveal' || state?.status === 'leaderboard';
  // EVO-146/147 : partie en cours (questions, réponses, classement), écran concentré ; salle d'attente et fin, non. Une
  // partie entre élèves se dit « votre partie », un quiz (professeur, LinguaKlar) « le quiz ».
  useFocusMode(view?.scope.kind === 'match' ? 'partie' : 'quiz', playing);

  // Réponse déjà donnée (retour sur la page, autre appareil) : lue dans la vue du joueur.
  useEffect(() => {
    if (me?.answered && state && me.answered.questionIndex === state.index) {
      setSent({ index: me.answered.questionIndex, optionId: me.answered.optionId });
    }
  }, [me?.answered, state?.index]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setProblem(''); }, [state?.index, state?.status]);

  const answer = useCallback(async (optionId: string) => {
    if (!state || state.status !== 'question' || sending || (sent && sent.index === state.index)) return;
    setSending(true);
    setProblem('');
    const index = state.index;
    setSent({ index, optionId });
    try {
      await answerLiveGame(token, gameId, index, optionId, newClientId());
    } catch (failure) {
      const status = (failure as { status?: number }).status;
      // Déjà répondu (autre onglet) : la réponse compte ; sinon elle est refusée.
      if (status !== 409 || !errorText(failure).includes('déjà répondu')) {
        setSent(null);
        setProblem(errorText(failure));
      }
    } finally {
      setSending(false);
    }
  }, [state, sending, sent, token, gameId]);

  // Clavier : 1 à 4 ou A à D.
  useEffect(() => {
    const options = state?.status === 'question' ? state.question?.options ?? [] : [];
    if (!options.length) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.metaKey || event.ctrlKey
        || event.altKey || event.repeat) return;
      const index = '1234'.indexOf(event.key) >= 0 ? '1234'.indexOf(event.key) : 'abcd'.indexOf(event.key.toLowerCase());
      if (event.key.length === 1 && index >= 0 && options[index]) {
        event.preventDefault();
        void answer(options[index].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state?.status, state?.question, answer]);

  useEffect(() => {
    if (view?.status !== 'finished') return;
    liveGameResults(token, gameId).then(setResults, () => undefined);
  }, [view?.status, token, gameId]);

  if (!view || !state || !me) {
    return (
      <div className="lq-player">
        {error ? <p className="inline-message warning" role="alert">{errorText(error)}</p> : <SkeletonCard lines={4} label="Connexion à la partie…" />}
        <Link className="text-link" to="/espace/jeux"><ArrowLeft size={16} aria-hidden="true" /> Retour aux jeux</Link>
      </div>
    );
  }

  const mine = state.results?.[me.playerId];
  const total = mine ? mine[1] : me.score;
  const rank = mine ? mine[2] : me.rank;
  // Série en cours (EVO-147) : 5e valeur des résultats, absente d'un serveur plus ancien.
  const streak = mine?.[4] ?? 0;
  const answeredNow = sent && sent.index === state.index ? sent : null;
  const question = state.question;
  const scopeText = view.scope.kind === 'class' ? `Classe ${view.scope.name}` : view.scope.kind === 'school' ? `École ${view.scope.name}`
    : view.scope.kind === 'match' ? (matchScopeTexts[view.scope.name] ?? matchScopeTexts['Partie rapide']) : `Quiz du niveau ${view.levelCode}`;
  // Parties entre élèves (EVO-154) : seul (quiz en solo), ni rang ni podium ; à quatre au plus, le direct se raconte.
  const alone = state.players <= 1;
  const rows = state.live?.rows ?? [];
  // Bonnes réponses de la fin : résultats de la partie, sinon le direct (l'arrivée dans la partie ne les connaît pas).
  const correctCount = results?.me?.correct ?? rows.find((row) => row.playerId === me.playerId)?.correctTotal ?? me.correct;
  // Quiz LinguaKlar : classements du direct et des rejeux (l'identifiant du quiz est celui du périmètre).
  const rankingsPath = view.scope.kind === 'level' ? `${levelQuizPath()}?classements=${view.scope.id}` : null;
  const rankLine = alone ? `Total : ${pointsText(total)}` : `Vous êtes ${rankText(rank)} sur ${state.players}`;
  const correctLabels = question && state.reveal
    ? question.options.filter((option) => state.reveal?.correctIds.includes(option.id)).map((option) => option.label).join(' ou ') : '';
  const outcome = mine?.[3] ? 'right' : answeredNow ? 'wrong' : 'none';
  const late = seconds === 0 && Date.now() + offset > Date.parse(state.deadline ?? '') + 1500;
  const announce = announcement(state, { sent: answeredNow, outcome, points: mine?.[0] ?? 0, rankLine, correctLabels, alone, total, rank });

  return (
    <div className={`lq-player${playing ? ' is-playing' : ''}`} data-status={state.status}>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announce}</p>
      <header className="lq-player-head">
        {auto && <span className="lq-brand-host" title="Partie animée par LinguaKlar"><LogoMark size={22} /><span className="sr-only">LinguaKlar</span></span>}
        <span className="lq-player-name">{me.name}</span>
        {state.index >= 0 && state.status !== 'finished' && state.status !== 'cancelled'
          && <span className="lq-player-step">Question {state.index + 1} / {state.count}</span>}
        <span className="lq-player-score" aria-label={`Total : ${pointsText(total)}`}>{total.toLocaleString('fr-FR')}</span>
      </header>
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}

      {me.removed ? (
        <section className="lq-player-card"><h1>Vous avez été retiré de cette partie</h1>
          <p className="muted">L’animateur vous a retiré de la partie : vos réponses ne comptent plus.</p>
          <Link className="btn btn-outline" to="/espace">Retour à l’accueil</Link></section>
      ) : state.status === 'lobby' ? (
        <section className="lq-player-card lq-lobby-card">
          <h1>Vous êtes dans la partie !</h1>
          <p className="lq-player-title">{view.title}</p>
          <p className="muted">{scopeText}</p>
          {auto ? (
            <>
              <p className="lq-host-line"><LogoMark size={20} /> {`Animé par LinguaKlar · ${state.count} questions`}</p>
              {lobbyLeft !== null && lobbyLeft > 0 ? (
                <p className="lq-wait" role="timer"><Clock size={18} aria-hidden="true" />
                  {lobbyLeft > 120_000 && state.startsAt ? `Début à ${parisHour(state.startsAt)}` : `Début dans ${remainingText(lobbyLeft)}`}</p>
              ) : <p className="lq-wait"><Clock size={18} aria-hidden="true" /> La partie commence…</p>}
              {!alone && <p className="lq-wait-count"><Users size={16} aria-hidden="true" /> {`${state.players} joueurs dans la salle`}</p>}
              {state.replay && <p className="muted">Rejeu en solo : votre score rejoint le classement des rejeux.</p>}
            </>
          ) : <p className="lq-wait"><Clock size={18} aria-hidden="true" /> En attente du début de la partie…</p>}
          <ul className="lq-howto">
            <li>{`${state.count} question${state.count > 1 ? 's' : ''}, une réponse par question.`}</li>
            <li>Plus vous répondez vite, plus vous marquez ; une série de bonnes réponses rapporte un petit bonus.</li>
          </ul>
        </section>
      ) : state.status === 'question' && question ? (
        <section className={`lq-question${answeredNow ? ' is-sent' : ''}`} aria-labelledby="lq-player-prompt">
          <Countdown seconds={seconds} total={state.seconds} wide />
          <AnswerStrip live={state.live} meId={me.playerId} />
          <div className="lq-question-ask">
            {question.points === 'double' && <Badge tone="amber">Points doubles</Badge>}
            <h1 id="lq-player-prompt" className="lq-player-prompt">{question.prompt}</h1>
          </div>
          <div className={`lq-buttons lq-buttons-${question.options.length}`} role="group" aria-labelledby="lq-player-prompt">
            {question.options.map((option, index) => {
              const chosen = answeredNow?.optionId === option.id;
              const tile: TileState | undefined = answeredNow ? (chosen ? 'chosen' : 'faded') : undefined;
              return (
                <button key={option.id} type="button" className={tileClass(index, tile)} disabled={sending || Boolean(answeredNow) || late}
                  onClick={() => answer(option.id)} aria-keyshortcuts={`${index + 1} ${'ABCD'[index]}`} aria-pressed={answeredNow ? chosen : undefined}>
                  <TileLetter index={index} /><span className="lq-tile-label">{option.label}</span>
                  {chosen && <TileMark state="chosen" />}
                </button>
              );
            })}
          </div>
          {answeredNow
            ? <p className="lq-sent-note"><Send size={16} aria-hidden="true" /> <strong>Réponse envoyée</strong> <span>Attendez la fin de la question…</span></p>
            : <p className="lq-keys">Touches 1 à 4 ou A à D</p>}
        </section>
      ) : state.status === 'reveal' ? (
        <section className="lq-reveal" aria-labelledby="lq-verdict">
          <div className={`lq-verdict is-${outcome}`}>
            <span className="lq-verdict-icon" aria-hidden="true">
              {outcome === 'right' ? <Check size={26} strokeWidth={2.5} /> : outcome === 'wrong' ? <X size={26} strokeWidth={2.5} /> : <Minus size={26} strokeWidth={2.5} />}
            </span>
            <div className="lq-verdict-text">
              <h1 id="lq-verdict">{outcome === 'right' ? 'Juste !' : outcome === 'wrong' ? 'Mauvaise réponse' : 'Pas de réponse'}</h1>
              {outcome === 'right'
                ? <p className="lq-points">+{pointsText(mine?.[0] ?? 0)}</p>
                : <p className="lq-verdict-answer">Bonne réponse : <strong>{correctLabels}</strong></p>}
            </div>
            <div className="lq-verdict-side">
              <p className="lq-rank">{rankLine}</p>
              <StreakBadge streak={streak} />
            </div>
          </div>
          {question && state.reveal && (
            <>
              <p className="lq-reveal-prompt">{question.prompt}</p>
              <div className="lq-buttons is-revealed">
                {question.options.map((option, index) => {
                  const right = state.reveal?.correctIds.includes(option.id) ?? false;
                  const chosen = answeredNow?.optionId === option.id;
                  const tile: TileState = right ? 'right' : chosen ? 'wrong' : 'faded';
                  return (
                    <div key={option.id} className={tileClass(index, tile)}>
                      <TileLetter index={index} /><span className="lq-tile-label">{option.label}</span>
                      <TileMark state={tile} mine={chosen} />
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {state.reveal?.explanation && <p className="lq-explanation"><BookOpen size={18} aria-hidden="true" /> <span>{state.reveal.explanation}</span></p>}
          <RevealPulse live={state.live} meId={me.playerId} />
        </section>
      ) : state.status === 'leaderboard' ? (
        <section className="lq-player-card lq-standing">
          <p className="lq-eyebrow">{`Après la question ${state.index + 1} sur ${state.count}`}</p>
          <h1>{alone ? 'Votre total' : `Vous êtes ${rankText(rank)}`}</h1>
          <p className="lq-big-score">{total.toLocaleString('fr-FR')} <small>{total > 1 ? 'points' : 'point'}</small></p>
          <StreakBadge streak={streak} />
          {rows.length > 1 ? <MovingBoard rows={rows} meId={me.playerId} count={state.count} /> : !alone && state.top.length > 0 && (
            <ol className="lq-board lq-board-small" aria-label="Classement">
              {state.top.map((row) => (
                <li key={row.playerId} className={row.playerId === me.playerId ? 'is-me' : ''}>
                  <span className="lq-board-rank">{rankText(row.rank)}</span>
                  <span className="lq-board-name">{row.playerId === me.playerId ? `${row.name} (vous)` : row.name}</span>
                  <span className="lq-board-score">{row.score.toLocaleString('fr-FR')}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      ) : state.status === 'finished' ? (
        <section className="lq-end">
          <header className="lq-end-hero">
            <h1>Partie terminée</h1>
            <p className="lq-end-rank">{alone ? `${pointsText(total)} · ${correctCount} bonne${correctCount > 1 ? 's' : ''} réponse${correctCount > 1 ? 's' : ''} sur ${state.count}`
              : `Vous finissez ${rankText(rank)} sur ${state.players} · ${pointsText(total)}`}</p>
            <EndStats score={total} correct={correctCount} count={state.count} bestStreak={bestStreakOf(results)} />
          </header>
          {!alone && <Podium top={state.top} meId={me.playerId} />}
          {rows.length > 1 && <MovingBoard rows={rows} meId={me.playerId} count={state.count} final />}
          {auto && (
            <div className="lq-end-actions">
              {view.scope.kind === 'match' && <MatchEndActions token={token} matchId={view.scope.id} />}
              {rankingsPath && <Link className="btn btn-primary" to={rankingsPath}><ListOrdered size={16} aria-hidden="true" /> Voir les classements</Link>}
            </div>
          )}
          {results && <LiveReview results={results} />}
          <GameEndPrompt token={token} game="quiz-en-direct" title={auto ? (view.scope.kind === 'match' ? view.scope.name || 'Partie rapide' : 'Quiz LinguaKlar') : 'Quiz en direct'} />
          <Link className="btn btn-outline lq-end-back" to={auto ? '/espace/jeux' : '/espace'}>{auto ? 'Retour aux jeux' : 'Retour à l’accueil'}</Link>
        </section>
      ) : (
        <section className="lq-player-card">
          <h1>Partie annulée</h1>
          <p className="muted">{auto ? 'Cette partie n’a pas eu lieu : un autre quiz LinguaKlar vous attend bientôt.' : 'L’animateur a arrêté la partie.'}</p>
          <Link className="btn btn-outline" to={auto ? '/espace/jeux' : '/espace'}>{auto ? 'Retour aux jeux' : 'Retour à l’accueil'}</Link>
        </section>
      )}
      {(state.status === 'reveal' || state.status === 'leaderboard') && (auto
        ? <StepLeft until={state.stepUntil ?? null} offset={offset} />
        : <p className="lq-step-left muted">La suite quand l’animateur la lance.</p>)}
    </div>
  );
}

/** Phrase annoncée aux lecteurs d'écran à chaque étape (zone invisible, polie). */
function announcement(state: LiveState, facts: {
  sent: { optionId: string } | null; outcome: 'right' | 'wrong' | 'none'; points: number; rankLine: string; correctLabels: string;
  alone: boolean; total: number; rank: number | null;
}) {
  const question = state.question;
  if (state.status === 'question' && question) {
    if (facts.sent) {
      const index = question.options.findIndex((option) => option.id === facts.sent?.optionId);
      return index >= 0 ? `Réponse envoyée : ${'ABCD'[index]}, ${question.options[index].label}.` : 'Réponse envoyée.';
    }
    return `Question ${state.index + 1} sur ${state.count} : ${question.prompt}`;
  }
  if (state.status === 'reveal') {
    const verdict = facts.outcome === 'right' ? `Juste ! +${pointsText(facts.points)}.` : facts.outcome === 'wrong' ? 'Mauvaise réponse.' : 'Pas de réponse.';
    return `${verdict} Bonne réponse : ${facts.correctLabels}. ${facts.rankLine}.`;
  }
  if (state.status === 'leaderboard') return facts.alone ? `Votre total : ${pointsText(facts.total)}.` : `Vous êtes ${rankText(facts.rank)} sur ${state.players}.`;
  if (state.status === 'finished') return 'Partie terminée.';
  return '';
}

/** Millisecondes restantes avant une heure du serveur (relu 4 fois par seconde), null sans heure. */
function useRemaining(at: string | null, offset: number): number | null {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!at) return undefined;
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 250);
    return () => window.clearInterval(timer);
  }, [at]);
  if (!at) return null;
  return Date.parse(at) - (Date.now() + offset);
}

/** Fin de l'étape en cours d'une partie sans animateur : début prévu, échéance (plus 1,5 s de grâce), fin de l'étape. */
function boundaryOf(state: LiveState): number | null {
  const at = state.status === 'lobby' ? state.startsAt : state.status === 'question' ? state.deadline
    : state.status === 'reveal' || state.status === 'leaderboard' ? state.stepUntil : null;
  if (!at) return null;
  return Date.parse(at) + (state.status === 'question' ? 1500 : 0);
}

/**
 * Partie sans animateur : relecture à la fin de chaque étape, décalée de 150 à 650 ms (les joueurs ne lisent pas tous à
 * la même milliseconde), puis toutes les 2 s tant que l'étape n'a pas changé.
 */
function useAutoSteps(state: LiveState | null, offset: number, reload: () => Promise<void>) {
  const jitter = useRef(150 + Math.random() * 500);
  const lastRead = useRef(0);
  const boundary = state && state.status !== 'finished' && state.status !== 'cancelled' ? boundaryOf(state) : null;
  useEffect(() => {
    if (boundary === null) return undefined;
    const tick = () => {
      const now = Date.now();
      if (now + offset < boundary + jitter.current || now - lastRead.current < 2000) return;
      lastRead.current = now;
      void reload();
    };
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [boundary, offset, reload]);
}

function StepLeft({ until, offset }: { until: string | null; offset: number }) {
  const left = useRemaining(until, offset);
  if (left === null || left <= 0) return null;
  return <p className="lq-step-left muted" aria-live="off">{`Suite dans ${Math.ceil(left / 1000)} s`}</p>;
}
