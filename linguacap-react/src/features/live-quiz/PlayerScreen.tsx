/**
 * Écran du joueur (EVO-122), `/espace/quiz/jouer/:gameId`, pensé d'abord pour un téléphone (390 px), thème sombre
 * compris : attente, 2 à 4 grands boutons (forme ET texte, touches 1 à 4 ou A à D), « Réponse envoyée », juste ou faux
 * avec les points et le rang, classement, rang final et podium. Tout vient de l'état public (canal « live: » ou lecture
 * de secours) : la réponse envoyée ne dit jamais si elle est juste avant la révélation.
 *
 * EVO-140/141 : partie sans animateur (quiz LinguaKlar d'un niveau, rejeu, partie rapide), au nom de LinguaKlar
 * (pictogramme de la marque) : compte à rebours de la salle jusqu'au début prévu, étapes minutées ; chaque écran relit la
 * partie à la fin de l'étape en cours (avec un léger décalage), ce qui fait avancer la partie côté serveur.
 *
 * EVO-154/155 : parties entre élèves (partie rapide, défi en direct, solo) plus vivantes (LivePulse : qui a répondu et en
 * combien de temps, réponse juste la plus rapide, classement qui bouge) ; seul, ni rang ni podium ; à la fin, « Rejouer »,
 * « Revanche » ou « Rejouer en solo ».
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Clock, ListOrdered, X } from 'lucide-react';
import { LogoMark } from '../../components/Logo';
import { SkeletonCard } from '../../design/kit';
import { Badge } from '../../components/ui';
import { useBusyActivity } from '../help/calm';
import { errorText, newClientId } from '../exchanges/common';
import { GameEndPrompt } from '../feedback/prompts';
import { useLiveGame } from '../../integration/live-quiz-channel';
import { answerLiveGame, liveGameResults, type LivePlayerView, type LiveResults, type LiveState } from '../../integration/live-quiz';
import { levelQuizPath, parisHour, remainingText } from '../../integration/live-linguaklar';
import { Countdown, Podium, Shape, pointsText, rankText, tileClass, useCountdown } from './live-ui';
import { useFocusMode } from '../exchanges/focus';
import { AnswerStrip, MatchEndActions, MovingBoard, RevealPulse } from './LivePulse';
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
  // EVO-146 : partie en cours (questions, réponses, classement), écran concentré ; salle d'attente et fin, non.
  useFocusMode('quiz', state?.status === 'question' || state?.status === 'reveal' || state?.status === 'leaderboard');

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
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.metaKey || event.ctrlKey) return;
      const index = '1234'.indexOf(event.key) >= 0 ? '1234'.indexOf(event.key) : 'abcd'.indexOf(event.key.toLowerCase());
      if (index >= 0 && options[index]) {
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
  const answeredNow = sent && sent.index === state.index ? sent : null;
  const question = state.question;
  const scopeText = view.scope.kind === 'class' ? `Classe ${view.scope.name}` : view.scope.kind === 'school' ? `École ${view.scope.name}`
    : view.scope.kind === 'match' ? (matchScopeTexts[view.scope.name] ?? matchScopeTexts['Partie rapide']) : `Quiz du niveau ${view.levelCode}`;
  // Parties entre élèves (EVO-154) : seul (quiz en solo), ni rang ni podium ; à quatre au plus, le direct se raconte.
  const alone = state.players <= 1;
  const rows = state.live?.rows ?? [];
  // Quiz LinguaKlar : classements du direct et des rejeux (l'identifiant du quiz est celui du périmètre).
  const rankingsPath = view.scope.kind === 'level' ? `${levelQuizPath()}?classements=${view.scope.id}` : null;

  return (
    <div className="lq-player" data-status={state.status}>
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
        <section className="lq-player-card" aria-live="polite">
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
              {state.replay && <p className="muted">Rejeu en solo : votre score rejoint le classement des rejeux.</p>}
            </>
          ) : <p className="lq-wait"><Clock size={18} aria-hidden="true" /> En attente du début de la partie…</p>}
        </section>
      ) : state.status === 'question' && question ? (
        answeredNow ? (
          <section className="lq-player-card" aria-live="polite">
            <h1>Réponse envoyée</h1>
            <SentAnswer options={question.options} optionId={answeredNow.optionId} />
            <p className="muted">Attendez la fin de la question…</p>
            <Countdown seconds={seconds} total={state.seconds} />
            <AnswerStrip live={state.live} meId={me.playerId} />
          </section>
        ) : (
          <section className="lq-question" aria-labelledby="lq-player-prompt">
            <Countdown seconds={seconds} total={state.seconds} />
            <AnswerStrip live={state.live} meId={me.playerId} />
            {question.points === 'double' && <Badge tone="amber">Points doubles</Badge>}
            <h1 id="lq-player-prompt" className="lq-player-prompt">{question.prompt}</h1>
            <div className={`lq-buttons lq-buttons-${question.options.length}`}>
              {question.options.map((option, index) => (
                <button key={option.id} type="button" className={tileClass(index)} disabled={sending || seconds === 0 && Date.now() + offset > Date.parse(state.deadline ?? '') + 1500}
                  onClick={() => answer(option.id)} aria-keyshortcuts={String(index + 1)}>
                  <Shape index={index} /><span className="lq-tile-label">{option.label}</span>
                  <span className="lq-key" aria-hidden="true">{index + 1}</span>
                </button>
              ))}
            </div>
          </section>
        )
      ) : state.status === 'reveal' ? (
        <section className={`lq-player-card lq-outcome ${mine?.[3] ? 'is-right' : 'is-wrong'}`} aria-live="assertive">
          {mine?.[3] ? <Check size={40} aria-hidden="true" /> : <X size={40} aria-hidden="true" />}
          <h1>{mine?.[3] ? 'Juste !' : answeredNow ? 'Faux' : 'Pas de réponse'}</h1>
          {mine?.[3] ? <p className="lq-points">+{pointsText(mine[0])}</p> : null}
          {question && state.reveal && (
            <p>Bonne réponse : <strong>{question.options.filter((option) => state.reveal?.correctIds.includes(option.id)).map((option) => option.label).join(' ou ')}</strong></p>
          )}
          {state.reveal?.explanation && <p className="muted">{state.reveal.explanation}</p>}
          <p className="lq-rank">{alone ? `Total : ${pointsText(total)}` : `Vous êtes ${rankText(rank)} sur ${state.players}`}</p>
          <RevealPulse live={state.live} meId={me.playerId} />
        </section>
      ) : state.status === 'leaderboard' ? (
        <section className="lq-player-card" aria-live="polite">
          <h1>{alone ? 'Votre total' : `Vous êtes ${rankText(rank)}`}</h1>
          <p className="lq-points">{pointsText(total)}</p>
          {rows.length > 1 ? <MovingBoard rows={rows} meId={me.playerId} count={state.count} /> : !alone && (
            <ol className="lq-board lq-board-small">
              {state.top.map((row) => (
                <li key={row.playerId} className={row.playerId === me.playerId ? 'is-me' : ''}>
                  <span className="lq-board-rank">{rankText(row.rank)}</span><span className="lq-board-name">{row.name}</span>
                  <span className="lq-board-score">{row.score.toLocaleString('fr-FR')}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      ) : state.status === 'finished' ? (
        <section className="lq-player-card" aria-live="polite">
          <h1>Partie terminée</h1>
          <p className="lq-rank">{alone
            ? `${pointsText(total)} · ${me.correct} bonne${me.correct > 1 ? 's' : ''} réponse${me.correct > 1 ? 's' : ''} sur ${state.count}`
            : `Vous finissez ${rankText(rank)} sur ${state.players} · ${pointsText(total)}`}</p>
          {!alone && <Podium top={state.top} />}
          {rows.length > 1 && <MovingBoard rows={rows} meId={me.playerId} count={state.count} final />}
          {auto && (
            <div className="lq-end-actions">
              {rankingsPath && <Link className="btn btn-primary" to={rankingsPath}><ListOrdered size={16} aria-hidden="true" /> Voir les classements</Link>}
              {view.scope.kind === 'match' && <MatchEndActions token={token} matchId={view.scope.id} />}
            </div>
          )}
          <GameEndPrompt token={token} game="quiz-en-direct" title={auto ? (view.scope.kind === 'match' ? view.scope.name || 'Partie rapide' : 'Quiz LinguaKlar') : 'Quiz en direct'} />
          {results && results.questions.length > 0 && (
            <details className="lq-mine">
              <summary>Revoir mes réponses</summary>
              <ol>
                {results.questions.map((item) => (
                  <li key={item.index} className={item.myCorrect ? 'is-right' : 'is-wrong'}>
                    <strong>{item.prompt}</strong>
                    <span>Bonne réponse : {item.options.filter((option) => item.correctIds.includes(option.id)).map((option) => option.label).join(' ou ')}</span>
                    <span>{item.myOptionId ? `Votre réponse : ${item.options.find((option) => option.id === item.myOptionId)?.label ?? ''}` : 'Pas de réponse'}
                      {item.myCorrect ? ` · +${pointsText(item.myPoints ?? 0)}` : ''}</span>
                  </li>
                ))}
              </ol>
            </details>
          )}
          <Link className="btn btn-outline" to={auto ? '/espace/jeux' : '/espace'}>{auto ? 'Retour aux jeux' : 'Retour à l’accueil'}</Link>
        </section>
      ) : (
        <section className="lq-player-card">
          <h1>Partie annulée</h1>
          <p className="muted">{auto ? 'Cette partie n’a pas eu lieu : un autre quiz LinguaKlar vous attend bientôt.' : 'L’animateur a arrêté la partie.'}</p>
          <Link className="btn btn-outline" to={auto ? '/espace/jeux' : '/espace'}>{auto ? 'Retour aux jeux' : 'Retour à l’accueil'}</Link>
        </section>
      )}
      {auto && (state.status === 'reveal' || state.status === 'leaderboard') && <StepLeft until={state.stepUntil ?? null} offset={offset} />}
    </div>
  );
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

function SentAnswer({ options, optionId }: { options: { id: string; label: string }[]; optionId: string }) {
  const index = options.findIndex((option) => option.id === optionId);
  if (index < 0) return null;
  return <p className={`${tileClass(index)} lq-sent`}><Shape index={index} /><span className="lq-tile-label">{options[index].label}</span></p>;
}
