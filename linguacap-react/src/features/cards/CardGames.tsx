/**
 * Jeux de cartes (EVO-068) : séance seule avec les cartes du jour des quatre jeux (Relier les mots, Écrire le mot, Écoute,
 * Contre-la-montre). Chaque réponse est enregistrée comme une révision (POST …/review, idempotent par `clientId`, un
 * nouvel essai si l'envoi échoue) ; une carte manquée revient une fois (en fin de jeu ; trois cartes plus loin à
 * Contre-la-montre). Règles (faces exercées, corrections, traductions fausses) : card-games.ts.
 *
 * EVO-154 : les jeux se jouent depuis « Jeux » (page de chaque jeu : solo, défi, partie rapide) ; leurs plateaux
 * (`cardGameBoards`) servent aussi aux parties en direct, à tout le niveau et au défi du jour (`live` : mots du niveau,
 * pas de carte qui revient, chrono commun). EVO-147 : un fichier par plateau (MatchGame, TypingGame, ListeningGame,
 * SpeedGame ; parties communes dans card-game-kit) ; les quatre jeux finissent sur la fin commune des jeux (score,
 * record, rang, série, « Rejouer », « Défier un camarade ») avec les cartes révisées et la liste des mots (Écrire le mot
 * et Écoute refaits ensuite : mot écrit ou traduction choisie dans la liste).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Headphones, Keyboard, Layers, Link2, RotateCw, Timer, Trophy } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { SkeletonCard, useToast } from '../../design/kit';
import { useFocusMode } from '../exchanges/focus';
import { requestApi } from '../../integration/api';
import { isOfflineQueued } from '../../integration/offline';
import {
  cardHeadword, cardLimits, isCardReadable, notifyCardsChanged,
  type CardReviewResult, type CardsDeck, type CardsSummary, type ReviewCard,
} from '../../integration/cards';
import { finishRound, notifyGamesChanged, startRound, type GameAnswer, type GameResult } from '../../integration/games';
import { GameOver } from '../games/GameOver';
import { RoundScore } from '../games/RoundScore';
import { gameCards, gameUnavailable, roundGameOf, SPEED_SECONDS, type CardGame } from './card-games';
import { canHear, type GameProps, type RecordAnswer, type SpeedScore } from './card-game-kit';
import { cardWordRowsFromCards, CardWords } from './CardWords';
import { errorText, plural } from './cards-data';
import { newClientId, SessionRecap, totalsOf, type Answer, type SessionTotals } from './CardSession';
import { ListeningGame } from './ListeningGame';
import { MatchGame } from './MatchGame';
import { SpeedGame } from './SpeedGame';
import { TypingGame } from './TypingGame';
import './cards.css';

export { canHear, canSpeak } from './card-game-kit';

type PlayableGame = Exclude<CardGame, 'classic'>;

export const gameInfo: Record<CardGame, { label: string; description: string; start: string; icon: LucideIcon }> = {
  classic: { label: 'Cartes', description: 'Retournez chaque carte, puis notez-vous franchement.', start: 'Commencer la révision', icon: Layers },
  pairs: { label: 'Relier les mots', description: 'Toutes les cartes sont visibles : reliez chaque mot allemand à sa traduction, cinq par manche.', start: 'Relier les mots', icon: Link2 },
  typing: { label: 'Écrire le mot', description: 'Lisez la traduction et écrivez le mot allemand, avec son article pour un nom.', start: 'Écrire les mots', icon: Keyboard },
  listening: { label: 'Écoute', description: 'Écoutez le mot allemand et choisissez sa traduction parmi quatre.', start: 'Écouter les mots', icon: Headphones },
  speed: { label: 'Contre-la-montre', description: `Vrai ou faux : le mot et la traduction vont-ils ensemble ? Le plus de bonnes réponses en ${SPEED_SECONDS} secondes.`, start: 'Lancer le chrono', icon: Timer },
};

// ---------------------------------------------------------------------------------------------------------------------
// Choix du jeu (bandeau « Cartes du jour »)
// ---------------------------------------------------------------------------------------------------------------------

export function GamePicker({ value, onChange, cards }: { value: CardGame; onChange: (game: CardGame) => void; cards: readonly ReviewCard[] }) {
  const reasons = useMemo(() => Object.fromEntries((Object.keys(gameInfo) as CardGame[]).map((game) => [game, gameUnavailable(game, cards, canHear)])) as Record<CardGame, string | null>, [cards]);
  const fitting = value === 'classic' ? cards.length : gameCards(cards, value, canHear).length;
  return (
    <div className="rc-games">
      <div className="rc-game-list" role="radiogroup" aria-label="Jeu">
        {(Object.keys(gameInfo) as CardGame[]).map((game) => {
          const { label, icon: Icon } = gameInfo[game];
          const reason = reasons[game];
          return (
            <button key={game} type="button" role="radio" aria-checked={value === game} className={`rc-game${reason ? ' is-off' : ''}`}
              onClick={() => onChange(game)} title={reason ?? gameInfo[game].description}>
              <Icon size={16} aria-hidden="true" /> {label}
            </button>
          );
        })}
      </div>
      <p className="rc-game-note" aria-live="polite">
        {reasons[value] ?? gameInfo[value].description}
        {!reasons[value] && value !== 'classic' && fitting < cards.length
          ? ` ${plural(fitting, 'carte')} sur ${cards.length} pour ce jeu ; les autres faces se révisent avec « Cartes ».` : ''}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Enregistrement des réponses
// ---------------------------------------------------------------------------------------------------------------------

function useReviewLog(token: string, initial: CardsSummary) {
  const toast = useToast();
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [pending, setPending] = useState(0);
  const [summary, setSummary] = useState(initial);
  const record = useCallback<RecordAnswer>((card, grade, ms) => {
    const clientId = newClientId();
    const durationMs = Math.min(cardLimits.maxDurationMs, Math.max(0, Math.round(ms)));
    setAnswers((list) => [...list, { clientId, cardId: card.id, grade, ms: durationMs, wasNew: card.state === 'new' }]);
    setPending((value) => value + 1);
    const attempt = async (retry: number): Promise<void> => {
      try {
        const result = await requestApi<CardReviewResult>(`/learning/cards/${encodeURIComponent(card.id)}/review`, token, {
          method: 'POST', body: { grade, durationMs, context: 'deck', sessionId: null, clientId }, offline: { label: 'Révision de carte' },
        });
        setSummary(result.summary);
        notifyCardsChanged();
      } catch (error) {
        // Hors ligne (EVO-067) : gardée sur l'appareil, envoyée au retour d'Internet.
        if (isOfflineQueued(error)) return;
        if (retry === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          return attempt(1);
        }
        toast(`La réponse sur « ${cardHeadword(card)} » n’a pas été enregistrée (${errorText(error)}).`, 'warning');
        setAnswers((list) => list.filter((answer) => answer.clientId !== clientId));
      }
    };
    void attempt(0).finally(() => setPending((value) => value - 1));
  }, [toast, token]);
  return { answers, pending, summary, setSummary, record };
}

// ---------------------------------------------------------------------------------------------------------------------
// Séance d'un jeu
// ---------------------------------------------------------------------------------------------------------------------

const games: Record<PlayableGame, (props: GameProps) => ReactNode> = {
  pairs: MatchGame, typing: TypingGame, listening: ListeningGame, speed: SpeedGame,
};
/** Plateaux des jeux de cartes par jeu noté du serveur (parties en direct, EVO-154). */
export const cardGameBoards: Record<'match' | 'typing' | 'listening' | 'speed', (props: GameProps) => ReactNode> = {
  match: MatchGame, typing: TypingGame, listening: ListeningGame, speed: SpeedGame,
};
/** EVO-147 : les quatre jeux refaits finissent sur la fin commune des jeux (sans manche notée : le bilan des révisions). */
const commonEnd = (game: PlayableGame) => game === 'pairs' || game === 'speed' || game === 'typing' || game === 'listening';

/**
 * Manche notée d'un jeu de cartes (lot B) : ouverte au début du jeu avec les cartes du jeu (2 à 50), réponses envoyées à
 * la fin, score recalculé par le serveur. Si elle ne s'ouvre pas (hors ligne, service indisponible), le jeu continue sans
 * score : les révisions restent enregistrées.
 */
function useCardRound(token: string, game: PlayableGame, challengeId: string | null) {
  const [result, setResult] = useState<GameResult | null>(null);
  /** Réponses de la manche finie (liste des mots de la fin) ; finishing : score en cours de calcul. */
  const [played, setPlayed] = useState<GameAnswer[]>([]);
  const [finishing, setFinishing] = useState(false);
  const round = useRef<{ id: string | null; startedAt: number; answers: GameAnswer[]; opening: Promise<void> | null }>({ id: null, startedAt: 0, answers: [], opening: null });
  const begin = useCallback((cards: readonly ReviewCard[]) => {
    const ids = [...new Set(cards.map((card) => card.id))].slice(0, 50);
    if (ids.length < (game === 'pairs' ? 3 : 2) || round.current.opening) return;
    round.current = { id: null, startedAt: Date.now(), answers: [], opening: null };
    const current = round.current;
    current.opening = startRound(token, roundGameOf[game], { clientId: newClientId(), challengeId, cardIds: ids })
      .then((opened) => { current.id = opened.id; }, () => { current.id = null; });
  }, [challengeId, game, token]);
  const answer = useCallback((value: Omit<GameAnswer, 'atMs'>) => {
    if (!round.current.opening) return;
    round.current.answers.push({ ...value, atMs: Math.max(0, Date.now() - round.current.startedAt) });
  }, []);
  const finish = useCallback(async () => {
    const current = round.current;
    if (!current.opening) return;
    setFinishing(true);
    try {
      await current.opening;
      round.current = { id: null, startedAt: 0, answers: [], opening: null };
      if (!current.id) return;
      const done = await finishRound(token, current.id, { answers: current.answers, durationMs: Date.now() - current.startedAt, clientId: newClientId() });
      setPlayed(current.answers);
      setResult(done);
      notifyGamesChanged();
    } catch { /* score indisponible : les révisions sont enregistrées */ } finally {
      setFinishing(false);
    }
  }, [token]);
  return { result, setResult, played, finishing, begin, answer, finish };
}

export function CardGameSession({ game, token, deck, loadMore, onClose, challengeId = null }: {
  game: PlayableGame; token: string; deck: CardsDeck;
  onClose: (summary: CardsSummary, totals: SessionTotals) => void;
  loadMore?: () => Promise<CardsDeck>;
  /** Défi relevé (lot B, `?defi=` de « Mes cartes ») : la manche compte pour lui. */
  challengeId?: string | null;
}) {
  const toast = useToast();
  const log = useReviewLog(token, deck.summary);
  const scored = useCardRound(token, game, challengeId);
  const [round, setRound] = useState(() => ({ key: 0, pool: deck.cards.filter(isCardReadable), cards: gameCards(deck.cards, game, canHear) }));
  const [ended, setEnded] = useState(false);
  const [speed, setSpeed] = useState<SpeedScore | null>(null);
  const [progress, setProgress] = useState({ done: 0, left: round.cards.length });
  const [loadingMore, setLoadingMore] = useState(false);
  const onProgress = useCallback((done: number, left: number) => setProgress((value) => (value.done === done && value.left === left ? value : { done, left })), []);
  const onDone = useCallback((score?: SpeedScore) => { if (score) setSpeed(score); setEnded(true); }, []);
  const { begin, finish } = scored;
  // EVO-146 : partie en cours, notifications retenues jusqu'au bilan.
  useFocusMode('partie', !ended);
  // La manche s'ouvre avec la séance (EVO-147 : Contre-la-montre démarre aussi tout de suite, la page du jeu sert de départ).
  useEffect(() => { begin(round.cards); }, [begin, round]);
  useEffect(() => { if (ended) void finish(); }, [ended, finish]);
  const totals = useMemo(() => totalsOf(log.answers), [log.answers]);
  const Game = games[game];

  async function more() {
    if (!loadMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await loadMore();
      log.setSummary(next.summary);
      const cards = gameCards(next.cards, game, canHear);
      if (gameUnavailable(game, next.cards, canHear)) {
        toast(`Plus de carte pour « ${gameInfo[game].label} » aujourd’hui : les autres se révisent dans « Mes cartes ».`);
        onClose(next.summary, totals);
        return;
      }
      setRound((value) => ({ key: value.key + 1, pool: next.cards.filter(isCardReadable), cards }));
      setProgress({ done: 0, left: cards.length });
      scored.setResult(null);
      setSpeed(null);
      setEnded(false);
    } catch (error) {
      toast(errorText(error), 'warning');
    } finally {
      setLoadingMore(false);
    }
  }

  if (ended) {
    if (log.pending > 0) {
      return (
        <section className="rc-session" aria-busy="true">
          <p className="rc-saving" role="status"><RotateCw size={16} aria-hidden="true" className="rc-spin" /> Enregistrement de vos réponses…</p>
        </section>
      );
    }
    const leftToday = log.summary.due + log.summary.newAvailable;
    if (commonEnd(game) && (scored.finishing || scored.result)) {
      if (!scored.result) return <section className="rc-session" aria-busy="true"><SkeletonCard lines={3} label="Calcul de votre score…" /></section>;
      const again = Boolean(loadMore && leftToday > 0);
      return (
        <div className="rc-game-end is-common">
          <GameOver token={token} result={scored.result} onReplay={again ? () => void more() : () => onClose(log.summary, totals)}
            replayLabel={again ? (loadingMore ? 'Chargement…' : 'Rejouer') : 'Revenir au jeu'}
            details={(
              <>
                {totals.reviewed > 0 && <SessionRecap compact totals={totals} summary={log.summary} />}
                <CardWords rows={cardWordRowsFromCards(game === 'pairs' ? 'match' : game, round.cards, scored.result, scored.played)} />
              </>
            )} />
        </div>
      );
    }
    return (
      <div className="rc-game-end">
        {scored.result && <RoundScore token={token} result={scored.result} />}
        {speed && (
          <p className="rc-speed-final" role="status">
            <Trophy size={20} aria-hidden="true" /> {plural(speed.right, 'bonne réponse', 'bonnes réponses')} sur {speed.answered} en {SPEED_SECONDS} secondes
          </p>
        )}
        <SessionRecap totals={totals} summary={log.summary} actions={(
          <>
            {loadMore && leftToday > 0 && (
              <button type="button" className="btn btn-primary btn-lg" onClick={() => void more()} disabled={loadingMore}>
                {(() => { const Icon = gameInfo[game].icon; return <Icon size={18} aria-hidden="true" />; })()} {loadingMore ? 'Chargement…' : 'Rejouer avec d’autres cartes'}
              </button>
            )}
            <button type="button" className={`btn ${loadMore && leftToday > 0 ? 'btn-ghost' : 'btn-primary'} btn-lg`} onClick={() => onClose(log.summary, totals)}>
              Revenir au jeu
            </button>
          </>
        )} />
      </div>
    );
  }

  const percent = progress.done + progress.left ? (progress.done / (progress.done + progress.left)) * 100 : 0;
  return (
    <section className={`rc-session rc-game-session is-${game}`} aria-label={`Jeu : ${gameInfo[game].label}`}>
      <header className="rc-session-head">
        {game !== 'speed' && (
          <div className="rc-meter" role="progressbar" aria-label="Avancement du jeu" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
            <span style={{ width: `${percent}%` }} />
          </div>
        )}
        <div className="rc-session-meta">
          <span className="rc-counts"><span>{progress.left} <small>{progress.left > 1 ? 'restantes' : 'restante'}</small></span></span>
          <button type="button" className="btn btn-ghost btn-sm rc-end" onClick={() => setEnded(true)}>Terminer</button>
        </div>
      </header>
      <Game key={round.key} cards={round.cards} pool={round.pool} record={log.record} onDone={onDone} onProgress={onProgress}
        onAnswer={scored.answer} />
    </section>
  );
}
