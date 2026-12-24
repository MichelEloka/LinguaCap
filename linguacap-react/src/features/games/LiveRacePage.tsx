/**
 * Course d'une partie en direct d'un jeu d'Apprentissage (EVO-154), `/espace/jeux/direct/:matchId` : partie rapide de 2 à
 * 4 élèves du même niveau, défi en direct d'un camarade ou partie contre le parcours enregistré d'un vrai joueur.
 *
 * - Compte à rebours de 5 s, puis chacun joue sa manche : les mêmes éléments pour tous (tirage commun du niveau, même
 *   graine), le même départ ; le plateau est celui du jeu seul (Paires cachées, Der/die/das, Phrase en désordre, Relier les
 *   mots, Écrire le mot, Écoute, Contre-la-montre, jeux de classement EVO-158) ;
 * - mes réponses partent toutes les 2 s et à chaque réponse (POST …/progress) ; la course se relit chaque seconde : qui
 *   en est où, la justesse de sa dernière réponse, sa série, qui a fini et en combien de temps, le plus rapide ; le
 *   classement bouge (immobile si le système demande moins d'animations) ;
 * - la fin passe par la fin de manche habituelle (score recalculé par le serveur, records, avis de fin de jeu) ; un
 *   joueur qui part (ou qui ne donne plus de nouvelles pendant 20 s) est marqué « a quitté la partie » : les autres
 *   continuent ; à la fin, podium, classement final, « Rejouer » ou « Revanche ».
 * Aucun message entre joueurs : seuls les noms courts (« Prénom I. ») et les résultats s'affichent. Écran concentré
 * (EVO-146) pendant le compte à rebours et la partie.
 *
 * EVO-159, jeux de grille : Stadt, Land, Fluss se joue en 2 minutes, la même lettre et les mêmes colonnes pour tous ;
 * personne ne voit les points des autres pendant la partie (colonnes remplies seulement), puis la grille de fin montre les
 * mots de chacun et le barème classique. Conjugaison et Déclinaison : les mêmes tableaux pour tous, cases corrigées.
 *
 * EVO-160, jeux de lettres : les mêmes lettres pour tous ; Moisson de mots se joue en 2 minutes (mots trouvés et points en
 * direct), Mot-fleuve et Lettres mêlées tirage après tirage ; à la fin, les mots possibles et « Ce mot existe ? ».
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, Flame, Hourglass, Medal, RotateCcw, Swords, Timer, Trophy, UserRound, UsersRound, X, Zap } from 'lucide-react';
import { Callout, SkeletonCard, useToast } from '../../design/kit';
import { localizedCard, type ReviewCard } from '../../integration/cards';
import {
  checkedGame, finishRound, gameHref, gameLabels, isGridGame, isLetterGame, isSortGame, isTableGame, notifyGamesChanged, type GameAnswer, type GameResult,
  type GameRound, type RoundGameId,
} from '../../integration/games';
import { livePlayPath, remainingText } from '../../integration/live-linguaklar';
import { clockOffset } from '../../integration/live-quiz-channel';
import {
  durationText, leaveLiveRace, liveContentText, RACE_PROGRESS_MS, readLiveRace, sendRaceProgress, type LiveRace, type LiveRaceRunner,
} from '../../integration/live-race';
import { cardGameBoards } from '../cards/CardGames';
import { cardWordRows, CardWords } from '../cards/CardWords';
import { errorText, newClientId } from '../exchanges/common';
import { useFocusMode } from '../exchanges/focus';
import { Podium, rankText } from '../live-quiz/live-ui';
import { ArticlesBoard, ArticleWords } from './ArticlesGame';
import { SentenceBoard, SentenceList } from './SentenceGame';
import { MemoryBoard, MemoryPairs } from './MemoryGame';
import { QuitGame, useTicker } from './GameShell';
import { CategoriesBoard, GridCorrections, LiveGridBoard, TableBoard } from './GridBoards';
import { AnagramsBoard, LetterCorrections, LettersBoard, LongestBoard } from './LetterBoards';
import { SortBoard } from './SortBoard';
import { RoundScore } from './RoundScore';
import '../live-quiz/live-quiz.css';
import './games.css';

const CARD_GAMES = ['match', 'typing', 'listening', 'speed'] as const;
type CardRaceGame = typeof CARD_GAMES[number];
const isCardGame = (game: RoundGameId): game is CardRaceGame => (CARD_GAMES as readonly string[]).includes(game);
const timedGame = (game: RoundGameId) => game === 'speed' || game === 'articles' || game === 'categories' || game === 'letters';
/** Stadt, Land, Fluss : points cachés jusqu'à la fin de la course. */
const hiddenScores = (race: LiveRace) => race.game === 'categories' && !race.over;

export function LiveRacePage({ token }: { token: string }) {
  const { matchId = '' } = useParams();
  return <div className="gm-page lr-page lc-enter"><Race key={matchId} token={token} matchId={matchId} /></div>;
}

function Race({ token, matchId }: { token: string; matchId: string }) {
  const toast = useToast();
  const [race, setRace] = useState<LiveRace | null>(null);
  const [moves, setMoves] = useState<Map<string, number>>(new Map());
  const [failure, setFailure] = useState('');
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<GameResult | null>(null);
  const [phase, setPhase] = useState<'race' | 'finishing' | 'left'>('race');
  const [board, setBoard] = useState<GameRound | null>(null);
  const latest = useRef<{ race: LiveRace | null; result: GameResult | null; phase: string }>({ race: null, result: null, phase: 'race' });
  const answers = useRef<GameAnswer[]>([]);
  const dirty = useRef(false);
  const lastSent = useRef(0);
  const finishing = useRef(false);
  const order = useRef(new Map<string, number>());
  latest.current = { race, result, phase };

  const apply = useCallback((next: LiveRace) => {
    setOffset(clockOffset(next.serverTime));
    // Classement qui bouge : chaque ligne part de sa place à la lecture précédente.
    const before = order.current;
    setMoves(new Map(next.runners.map((runner, index) => [runner.id, before.has(runner.id) ? (before.get(runner.id) as number) - index : 0])));
    order.current = new Map(next.runners.map((runner, index) => [runner.id, index]));
    setRace(next);
    if (next.round) setBoard((current) => (current?.id === next.round?.id ? current : next.round));
    if (next.result) setResult((current) => current ?? next.result);
  }, []);

  // Course relue chaque seconde ; mes réponses envoyées toutes les 2 s et à chaque réponse tant que ma manche est ouverte.
  useEffect(() => {
    let stopped = false;
    let busy = false;
    const tick = async () => {
      const { race: current, result: done, phase: now } = latest.current;
      if (busy || stopped || (current?.over && (done || current.round?.status !== 'open'))) return;
      busy = true;
      try {
        const open = Boolean(current?.round && current.round.status === 'open' && !done && now === 'race');
        const send = open && (dirty.current || Date.now() - lastSent.current >= RACE_PROGRESS_MS);
        const next = send && current ? await sendRaceProgress(token, matchId, checkedGame(current.game) ? [] : answers.current)
          : await readLiveRace(token, matchId);
        if (send) { dirty.current = false; lastSent.current = Date.now(); }
        if (!stopped) apply(next);
      } catch (error) {
        if (!stopped && !latest.current.race) setFailure(errorText(error));
      } finally {
        busy = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => { void tick(); }, 1000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [apply, matchId, token]);

  // Départ et échéance figés par manche (l'écart d'horloge relu chaque seconde varie un peu) : les plateaux gardent leurs
  // minuteries.
  const boardId = board?.id ?? null;
  const startedAt = useMemo(() => (board ? Date.parse(board.startedAt) - offset : 0), [boardId]); // eslint-disable-line react-hooks/exhaustive-deps
  const serverNow = Date.now() + offset;
  const begun = Boolean(race?.startsAt && serverNow >= Date.parse(race.startsAt));
  const myOpen = Boolean(board && race?.round?.status !== 'finished' && race?.round?.status !== 'void' && race?.round?.status !== 'abandoned' && !result);
  const countdown = Boolean(race && race.startsAt && !begun && myOpen && phase === 'race');
  const playing = Boolean(race && begun && myOpen && phase === 'race');
  useFocusMode('partie', countdown || playing || phase === 'finishing');
  useTicker(countdown || playing, countdown ? 200 : 500);

  const finish = useCallback(async (list?: GameAnswer[]) => {
    const current = latest.current.race;
    if (!board || !current || finishing.current) return;
    finishing.current = true;
    setPhase('finishing');
    const final = checkedGame(current.game) ? [] : list ?? answers.current;
    try {
      const done = await finishRound(token, board.id, { answers: final, durationMs: Math.round(Math.max(0, Date.now() - startedAt)), clientId: newClientId() });
      setResult(done);
      notifyGamesChanged();
      apply(await readLiveRace(token, matchId));
    } catch (error) {
      toast(errorText(error), 'warning');
      // Échec de l'envoi : nouvel essai à l'échéance (une manche échue ne compte plus, le serveur le dit).
      finishing.current = (error as { status?: number }).status === 409;
    }
    setPhase('race');
  }, [apply, board, matchId, startedAt, toast, token]);

  // Course de 5 minutes d'un jeu sans chrono : à l'échéance, ma manche se termine avec mes réponses.
  const endsAt = race?.endsAt ? Date.parse(race.endsAt) : null;
  const deadline = useMemo(() => (endsAt ? endsAt - offset : undefined), [endsAt, boardId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Rappels stables pour les plateaux (la page se redessine deux fois par seconde : leurs minuteries ne repartent pas).
  const finishLatest = useRef(finish);
  finishLatest.current = finish;
  const boardDone = useCallback((list?: GameAnswer[]) => { void finishLatest.current(list); }, []);
  const boardChecked = useCallback(() => { dirty.current = true; }, []);
  useEffect(() => {
    if (!playing || !endsAt) return undefined;
    const wait = endsAt - (Date.now() + offset);
    const timer = window.setTimeout(() => { void finish(); }, Math.max(0, wait));
    return () => window.clearTimeout(timer);
  }, [endsAt, finish, offset, playing]);

  const track = useCallback((list: GameAnswer[]) => { answers.current = [...list]; dirty.current = true; }, []);
  const trackOne = useCallback((answer: Omit<GameAnswer, 'atMs'>) => {
    answers.current = [...answers.current, { ...answer, atMs: Math.max(0, Date.now() - startedAt) }];
    dirty.current = true;
  }, [startedAt]);

  async function quit() {
    setPhase('left');
    await leaveLiveRace(token, matchId).catch(() => undefined);
  }

  if (failure && !race) {
    return (
      <div role="alert"><Callout tone="warning" title="Partie introuvable">
        <p>{failure}</p>
        <Link className="btn btn-primary btn-sm" to="/espace/jeux">Tous les jeux</Link>
      </Callout></div>
    );
  }
  if (!race) return <SkeletonCard lines={4} label="Préparation de la partie…" />;

  const game = race.game;
  const label = gameLabels[game].label;
  const me = race.runners.find((runner) => runner.me) ?? null;
  const notStarted = !race.startsAt && race.status !== 'countdown' && race.status !== 'playing' && race.status !== 'over';
  if (notStarted) {
    return (
      <Callout tone="info" title="Cette partie n’a pas commencé">
        <p>La salle s’est fermée avant le départ : relancez une partie quand vous voulez.</p>
        <Link className="btn btn-primary btn-sm" to={livePlayPath({ game })}>Autre partie</Link>
      </Callout>
    );
  }
  const left = Math.max(0, (endsAt ?? 0) - serverNow);
  const elapsed = Math.max(0, serverNow - (race.startsAt ? Date.parse(race.startsAt) : serverNow));
  const clock = timedGame(game) ? `${Math.ceil(left / 1000)} s` : remainingText(elapsed);

  return (
    <section className="gm-shell lr-race" aria-labelledby="lr-title">
      <header className="gm-shell-head">
        <div>
          <p className="eyebrow">{kindText(race)}</p>
          <h1 id="lr-title">{label}</h1>
        </div>
        {(playing || countdown) && (
          <div className="gm-meters">
            <span className={`gm-meter${timedGame(game) && playing && left <= 10_000 ? ' is-low' : ''}`} role="timer"
              aria-label={timedGame(game) ? `${Math.ceil(left / 1000)} secondes restantes` : `Temps écoulé : ${clock}`}>
              <Timer size={16} aria-hidden="true" /> {playing ? clock : timedGame(game) ? `${race.raceSeconds} s` : '0 s'}
            </span>
            {me && !hiddenScores(race) && <span className="gm-meter" aria-live="polite"><Trophy size={16} aria-hidden="true" /> {me.score.toLocaleString('fr-FR')}</span>}
            <QuitGame onQuit={() => void quit()}><p>Les autres joueurs continuent sans vous : votre manche ne comptera pas.</p></QuitGame>
          </div>
        )}
      </header>
      {playing && timedGame(game) && (
        <div className={`gm-track${left <= 10_000 ? ' is-low' : ''}`} aria-hidden="true"><span style={{ width: `${(left / (race.raceSeconds * 1000)) * 100}%` }} /></div>
      )}
      <div className={`lr-layout${playing || countdown ? ' is-playing' : ''}`} style={{ '--lr-runners': String(race.runners.length) } as CSSProperties}>
        <div className="lr-main">
          {countdown && race.startsAt && <Countdown race={race} at={Date.parse(race.startsAt) - serverNow} />}
          {playing && board && phase === 'race' && (
            <RaceBoardFor token={token} game={game} round={board} startedAt={startedAt} deadline={deadline} live
              onAnswers={track} onAnswer={trackOne} onChecked={boardChecked} onDone={boardDone} />
          )}
          {phase === 'finishing' && <SkeletonCard lines={3} label="Calcul de votre score…" />}
          {phase === 'left' && (
            <Callout tone="info" title="Vous avez quitté la partie">
              <p>Les autres joueurs continuent : votre manche ne compte pas.</p>
              <div className="gm-actions"><RaceEndActions race={race} /></div>
            </Callout>
          )}
          {!playing && !countdown && phase === 'race' && (
            <RaceEnd token={token} race={race} result={result} round={board} />
          )}
        </div>
        <aside className="lr-side" aria-label="Course en direct">
          <h2 className="lr-side-title">{race.over ? 'Classement final' : 'En direct'}</h2>
          <RunnerBoard race={race} moves={moves} />
        </aside>
      </div>
    </section>
  );
}

/** « Partie rapide · niveau A2 », « Défi en direct contre Hugo P. », « Contre un joueur enregistré · niveau A2 ». */
function kindText(race: LiveRace): string {
  if (race.kind === 'duel') return `Défi en direct contre ${race.opponent?.name ?? 'votre camarade'}`;
  if (race.againstRecordedRun) return `Contre un joueur enregistré · niveau ${race.levelCode}`;
  return `Partie rapide · niveau ${race.levelCode}`;
}

function Countdown({ race, at }: { race: LiveRace; at: number }) {
  const seconds = Math.max(1, Math.ceil(at / 1000));
  const count = race.round ? race.round.items.length : race.total ?? 0;
  return (
    <div className="gm-stage lr-countdown" role="status" aria-live="polite">
      <p className="lr-countdown-label">La partie commence dans</p>
      <p className="lr-countdown-number" key={seconds} aria-label={`${seconds} seconde${seconds > 1 ? 's' : ''}`}>{seconds}</p>
      <p className="gm-hint">{`Le même tirage pour tous : ${liveContentText(race.game, count)}.`}</p>
      <ul className="lr-players" aria-label="Joueurs">
        {race.runners.map((runner) => (
          <li key={runner.id} className={runner.me ? 'is-me' : ''}><UserRound size={15} aria-hidden="true" /> {runner.me ? `${runner.name} (vous)` : runner.name}</li>
        ))}
      </ul>
    </div>
  );
}

/** Plateau du jeu de la course, celui du jeu seul (EVO-157/161 : aussi les manches « tout le niveau » et les défis). */
export function RaceBoardFor({ token, game, round, startedAt, deadline, live = false, onAnswers, onAnswer, onChecked, onDone }: {
  token: string; game: RoundGameId; round: GameRound; startedAt: number; deadline?: number; onAnswers: (answers: GameAnswer[]) => void;
  /** Partie en direct (Stadt, Land, Fluss : barème classique annoncé). */
  live?: boolean;
  onAnswer: (answer: Omit<GameAnswer, 'atMs'>) => void; onChecked: () => void; onDone: (answers?: GameAnswer[]) => void;
}) {
  const doneWithout = useCallback(() => onDone([]), [onDone]);
  const doneWithAnswers = useCallback(() => onDone(), [onDone]);
  if (game === 'memory') return <MemoryBoard round={round} startedAt={startedAt} onDone={onDone} onAnswers={onAnswers} />;
  if (game === 'articles') return <ArticlesBoard token={token} round={round} startedAt={startedAt} onDone={onDone} onAnswers={onAnswers} />;
  if (game === 'sentence') return <SentenceBoard token={token} round={round} onDone={doneWithout} onChecked={onChecked} />;
  if (isSortGame(game)) return <SortBoard token={token} round={round} onDone={doneWithout} onChecked={onChecked} />;
  if (game === 'categories') return <CategoriesBoard round={round} startedAt={startedAt} onDone={onDone} onAnswers={onAnswers} classic={live} />;
  if (isTableGame(game)) return <TableBoard token={token} round={round} onDone={doneWithout} onChecked={onChecked} />;
  // EVO-160 : jeux de lettres, chaque mot corrigé au serveur (la fin n'envoie aucune réponse).
  if (game === 'letters') return <LettersBoard token={token} round={round} startedAt={startedAt} onDone={doneWithout} onChecked={onChecked} />;
  if (game === 'longest') return <LongestBoard token={token} round={round} onDone={doneWithout} onChecked={onChecked} />;
  if (game === 'anagrams') return <AnagramsBoard token={token} round={round} onDone={doneWithout} onChecked={onChecked} />;
  if (isCardGame(game)) return <CardRace game={game} round={round} deadline={deadline} onAnswer={onAnswer} onDone={doneWithAnswers} />;
  return null;
}

/**
 * Élément d'une course vu comme une carte, pour les plateaux des jeux de cartes (mots du niveau, sans révision ici).
 * EVO-147 : la traduction est dans la langue de l'interface (comme seuls) ; Contre-la-montre et Écoute reçoivent la
 * nature du mot (kind) pour tirer des traductions fausses vraisemblables, Écrire le mot pour la majuscule d'un nom ;
 * Écoute et Écrire le mot reçoivent le son du cours quand la manche le sert (tout le niveau, défi du jour ; pas le direct).
 */
function itemCard(game: CardRaceGame) {
  return (item: GameRound['items'][number]): ReviewCard => {
    const kind = game !== 'match' && item.kind ? item.kind as ReviewCard['partOfSpeech'] : null;
    const card: ReviewCard = {
      id: item.id, facet: game === 'typing' ? 'recall' : 'meaning', state: 'review', dueAt: null, intervalDays: 0,
      source: { kind: 'lexicon', levelCode: null, moduleId: null, moduleTitle: null, entryId: null, wordId: null },
      word: item.word ?? '', article: item.article, plural: item.plural ?? null,
      partOfSpeech: kind ?? (item.article ? 'noun' : null), translation: item.translation ?? '',
      translationEn: item.translationEn, example: null,
      audio: (game === 'listening' || game === 'typing') && item.audio?.url ? { url: item.audio.url, start: item.audio.start, end: item.audio.end } : null, next: null,
    };
    return localizedCard(card);
  };
}

function CardRace({ game, round, deadline, onAnswer, onDone }: {
  game: CardRaceGame; round: GameRound; deadline?: number; onAnswer: (answer: Omit<GameAnswer, 'atMs'>) => void; onDone: () => void;
}) {
  // Tirage figé pour la manche : le plateau garde sa file même si la course est relue.
  const cards = useMemo(() => round.items.map(itemCard(game)), [round.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const quiet = useCallback(() => undefined, []);
  const Board = cardGameBoards[game];
  return (
    <div className={`rc-game-session is-${game === 'match' ? 'pairs' : game} lr-cards`}>
      <Board cards={cards} pool={cards} record={quiet} onDone={onDone} onProgress={quiet} onAnswer={onAnswer} live
        deadline={game === 'speed' ? deadline : undefined} />
    </div>
  );
}

/** Où en est un coureur : réponses, paires, phrases, fin et temps, départ. */
function runnerText(runner: LiveRaceRunner, game: RoundGameId): string {
  if (runner.state === 'left') return 'a quitté la partie';
  if (runner.state === 'timeout') return 'temps écoulé';
  if (runner.state === 'finished') {
    // Le temps fait partie du texte (« terminé en 13 s ») pour que la traduction le garde à sa place.
    if (runner.durationMs === null) return runner.me ? 'terminé' : 'a terminé';
    const time = durationText(runner.durationMs);
    return runner.me ? `terminé en ${time}` : `a terminé en ${time}`;
  }
  const done = runner.answered;
  if (runner.total === null) return `${done} réponse${done > 1 ? 's' : ''}`;
  if (game === 'memory') return `${done} paire${done > 1 ? 's' : ''} sur ${runner.total}`;
  if (game === 'sentence') return `${done} phrase${done > 1 ? 's' : ''} sur ${runner.total}`;
  if (game === 'categories') return done > 1 ? `${done} colonnes remplies sur ${runner.total}` : `${done} colonne remplie sur ${runner.total}`;
  if (isTableGame(game)) return done > 1 ? `${done} cases corrigées sur ${runner.total}` : `${done} case corrigée sur ${runner.total}`;
  if (game === 'letters') return done > 1 ? `${done} mots trouvés sur ${runner.total}` : `${done} mot trouvé sur ${runner.total}`;
  if (game === 'longest') return `${done} tirage${done > 1 ? 's' : ''} sur ${runner.total}`;
  if (game === 'anagrams') return `${done} mot${done > 1 ? 's' : ''} sur ${runner.total}`;
  return `${done} sur ${runner.total}`;
}

/** Classement en direct : place, nom, avancement, dernière réponse, série, score ; le plus rapide à finir (jeu sans chrono). */
function RunnerBoard({ race, moves }: { race: LiveRace; moves: Map<string, number> }) {
  const finishers = race.runners.filter((runner) => runner.state === 'finished' && runner.durationMs !== null);
  const fastest = !timedGame(race.game) && finishers.length > 1
    ? finishers.reduce((best, runner) => ((runner.durationMs as number) < (best.durationMs as number) ? runner : best)).id : null;
  return (
    <ol className="lq-board lq-board-small lq-moving lr-board" aria-label={race.over ? 'Classement final' : 'Classement en direct'}>
      {race.runners.map((runner) => {
        const shift = moves.get(runner.id) ?? 0;
        const share = runner.total ? Math.min(1, runner.answered / runner.total) : null;
        return (
          <li key={runner.id} className={`is-${runner.state}${runner.me ? ' is-me' : ''}${shift ? ' is-moving' : ''}`} style={{ '--lq-from': String(shift) } as CSSProperties}>
            <span className="lq-board-rank">{rankText(runner.rank)}</span>
            <span className="lq-board-name">
              <span className="lr-name">{runner.me ? `${runner.name} (vous)` : runner.name}</span>
              <small>{runnerText(runner, race.game)}</small>
              {runner.state === 'playing' && share !== null && (
                <span className="lr-progress" aria-hidden="true"><span style={{ transform: `scaleX(${share})` }} /></span>
              )}
              {runner.id === fastest && <span className="lr-fastest"><Zap size={13} aria-hidden="true" /> le plus rapide</span>}
            </span>
            <span className="lq-board-score">
              {runner.state === 'playing' && runner.last !== null && (
                <span key={runner.answered} className={`lr-last ${runner.last ? 'is-right' : 'is-wrong'}`}>
                  {runner.last ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
                  <span className="sr-only">{runner.last ? 'dernière réponse juste' : 'dernière réponse fausse'}</span>
                </span>
              )}
              {runner.streak >= 2 && <span className="lq-streak" title={`Série de ${runner.streak} bonnes réponses`}><Flame size={14} aria-hidden="true" />{runner.streak}</span>}
              {hiddenScores(race) ? <span className="muted" title="Points montrés à la fin">—<span className="sr-only"> points montrés à la fin</span></span>
                : runner.score.toLocaleString('fr-FR')}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Fin de ma manche : mon score (record, défi en différé), puis, la course finie, le podium et la suite. */
function RaceEnd({ token, race, result, round }: { token: string; race: LiveRace; result: GameResult | null; round: GameRound | null }) {
  const playing = race.runners.filter((runner) => runner.state === 'playing' && !runner.me).length;
  const me = race.runners.find((runner) => runner.me);
  return (
    <div className="lr-end">
      {race.over ? (
        <section className="gm-stage lr-final" aria-labelledby="lr-final-title">
          <h2 id="lr-final-title">{me ? (me.rank === 1 ? 'Vous gagnez la partie !' : `Vous terminez ${rankText(me.rank)}`) : 'Partie terminée'}</h2>
          <Podium top={race.runners.slice(0, 3).map((runner) => ({ playerId: runner.id, name: runner.name, score: runner.score, rank: runner.rank }))}
            meId={me?.id} />
          <div className="gm-actions"><RaceEndActions race={race} /></div>
        </section>
      ) : (
        <p className="lr-wait" role="status"><Hourglass size={16} aria-hidden="true" />
          {playing ? ` ${playing === 1 ? 'Un joueur joue' : `${playing} joueurs jouent`} encore : le classement final arrive dès qu’ils ont fini.` : ' Dernières réponses…'}
        </p>
      )}
      {race.over && race.grid && <LiveGridBoard grid={race.grid} />}
      {result ? (
        <>
          {/* EVO-147 : les mots ou corrections de la partie avant l'avis de fin de jeu, comme seul. */}
          <RoundScore token={token} result={result} ranking={!race.over} details={(
            <>
              {isCardGame(race.game) && <p className="gm-hint">Les mots de la partie qui étaient dans vos cartes à revoir aujourd’hui ont compté comme une révision.</p>}
              {isGridGame(race.game) && <GridCorrections token={token} round={round} result={result} />}
              {isLetterGame(race.game) && <LetterCorrections token={token} round={round} result={result} />}
              {race.game === 'memory' && <MemoryPairs round={round} result={result} />}
              {race.game === 'articles' && <ArticleWords round={round} result={result} />}
              {race.game === 'sentence' && <SentenceList round={round} result={result} />}
              {isCardGame(race.game) && <CardWords rows={cardWordRows(race.game, round, result)} />}
            </>
          )} />
        </>
      ) : me?.state === 'timeout' ? (
        <Callout tone="info" title="Temps écoulé"><p>Votre manche s’est terminée sans être envoyée à temps : elle ne compte pas.</p></Callout>
      ) : null}
    </div>
  );
}

/** Suite d'une partie : « Revanche » (défi en direct au même camarade), « Rejouer » (partie rapide du même jeu), seul. */
function RaceEndActions({ race }: { race: LiveRace }) {
  const game = race.game;
  if (race.kind === 'duel' && race.opponent) {
    return (
      <>
        <Link className="btn btn-primary" to={livePlayPath({ game, opponentId: race.opponent.id })}>
          <Swords size={16} aria-hidden="true" /> {`Revanche contre ${race.opponent.name}`}</Link>
        <Link className="btn btn-soft" to={livePlayPath({ game, launch: true })}><UsersRound size={16} aria-hidden="true" /> Partie rapide</Link>
        <Link className="btn btn-ghost" to={`/espace/jeux/classements?jeu=${game}`}><Medal size={16} aria-hidden="true" /> Classements</Link>
      </>
    );
  }
  return (
    <>
      <Link className="btn btn-primary" to={livePlayPath({ game, launch: true })}><RotateCcw size={16} aria-hidden="true" /> Rejouer</Link>
      <Link className="btn btn-soft" to={gameHref(game)}><UserRound size={16} aria-hidden="true" /> Jouer seul</Link>
      <Link className="btn btn-ghost" to={`/espace/jeux/classements?jeu=${game}`}><Medal size={16} aria-hidden="true" /> Classements</Link>
    </>
  );
}
