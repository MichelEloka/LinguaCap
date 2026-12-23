/**
 * Écran d'un jeu de /espace/jeux (lot B, EVO-123) : Paires, Der/die/das chrono, Phrase en désordre (manche ouverte au
 * serveur à « Commencer », réponses envoyées à la fin ou vérifiées phrase par phrase, score recalculé par le serveur) et
 * Mot mystère du jour (MysteryGame). `?defi=<id>` relève un défi. Jouables au clavier (boutons, Tab, Entrée, chiffres)
 * et au toucher. EVO-154 : les jeux de cartes ont aussi leur page ici (CardGamePage) ; les plateaux servent aux parties
 * en direct (LiveRacePage), qui suivent les réponses au fil du jeu (`onAnswers`, `onChecked`). EVO-159 : jeux de grille
 * (GridBoards : Stadt, Land, Fluss, Conjugaison, Déclinaison). EVO-160 : jeux de lettres (LetterBoards : Moisson de mots,
 * Mot-fleuve, Lettres mêlées), un mot refusé pouvant se signaler « ce mot existe » dans la correction.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { CaseUpper, Check, Copy, LayoutGrid, Play, Puzzle, RotateCcw, Rows3, Shuffle, Signpost, Split, Table2, Tags, Timer, Waves, Wheat, X } from 'lucide-react';
import { Callout, SkeletonCard, useToast } from '../../design/kit';
import { newClientId } from '../exchanges/common';
import { errorText } from '../cards/cards-data';
import {
  abandonRound, cardGameIds, checkSentence, finishRound, gameLabels, gridGameIds, isGridGame, isLetterGame, isSortGame, letterGameIds, notifyGamesChanged,
  slugGame, sortGameIds, startRound, type GameAnswer, type GameId, type GridGameId, type LetterGameId, type SortGameId,
  type GameItem, type GameResult, type GameRound,
} from '../../integration/games';
import { CardGamePage, type CardRoundGame } from './CardGamePage';
import { OtherModes } from './GameModes';
import { GameOver } from './GameOver';
import { GameShell, useRoundClock, useTicker } from './GameShell';
import { CategoriesBoard, TableBoard } from './GridBoards';
import { AnagramsBoard, LettersBoard, LongestBoard } from './LetterBoards';
import { MysteryGame } from './MysteryGame';
import { RoundCorrections } from './RoundCorrections';
import { SortBoard } from './SortBoard';
import { useFocusMode } from '../exchanges/focus';
import './games.css';

type RoundGame = 'memory' | 'articles' | 'sentence' | SortGameId | GridGameId | LetterGameId;
const roundGames: readonly GameId[] = ['memory', 'articles', 'sentence', ...sortGameIds, ...gridGameIds, ...letterGameIds];

export function GamePlayPage({ token }: { token: string }) {
  const { slug } = useParams();
  const [search] = useSearchParams();
  const game = slugGame(slug);
  if (!game) return <Navigate to="/espace/jeux" replace />;
  if (game === 'mystery') return <div className="gm-page lc-enter"><MysteryGame token={token} /></div>;
  if (cardGameIds.includes(game as CardRoundGame)) return <CardGamePage key={`${game}:${search.get('defi') ?? ''}`} token={token} game={game as CardRoundGame} />;
  if (!roundGames.includes(game)) return <Navigate to="/espace/jeux" replace />;
  return <div className="gm-page lc-enter"><RoundRunner key={`${game}:${search.get('defi') ?? ''}`} token={token} game={game as RoundGame} challengeId={search.get('defi')} /></div>;
}

const intro: Record<RoundGame, { icon: typeof Timer; text: string; keys: string }> = {
  memory: { icon: LayoutGrid, text: 'Douze cartes retournées : trouvez les six paires mot allemand et traduction. Chaque paire vaut 100 points ; un coup manqué en retire 10, et chaque tranche de deux secondes 1.', keys: 'Clavier : Tab pour aller de carte en carte, Entrée pour la retourner.' },
  articles: { icon: Timer, text: 'Soixante secondes : donnez le bon article à chaque nom. +10 par bonne réponse, −5 par erreur. Les corrections s’affichent à la fin.', keys: 'Clavier : 1 pour der, 2 pour die, 3 pour das.' },
  sentence: { icon: Shuffle, text: 'Remettez les mots dans l’ordre pour retrouver la phrase. Deux essais par phrase : 20 points au premier, 10 au second.', keys: 'Clavier : Tab pour choisir un mot, Entrée pour le placer ou le retirer.' },
  genders: { icon: Tags, text: 'Les noms de vos cours, un à un : donnez leur article en 12 secondes, d’après leur terminaison, leur dernier mot ou leur sens. +10 par bonne réponse, −5 par erreur. La règle s’affiche après chaque réponse.', keys: 'Clavier : 1 pour der, 2 pour die, 3 pour das ; Entrée pour le nom suivant.' },
  plurals: { icon: Copy, text: 'Les noms de vos cours, un à un : rangez chacun selon la formation de son pluriel, en 15 secondes. +10 par bonne case. La forme juste et la règle s’affichent après chaque réponse.', keys: 'Clavier : 1 à 8 pour choisir la case ; Entrée pour le nom suivant.' },
  cases: { icon: Signpost, text: 'Prépositions, verbes et groupes des phrases de vos cours : rangez chacun selon son cas, en 15 secondes. +10 par bonne case. La règle s’affiche après chaque réponse.', keys: 'Clavier : 1 à 4 pour choisir la case ; Entrée pour l’élément suivant.' },
  verbs: { icon: Split, text: 'Les verbes de vos cours, un à un : séparable ou non, parfait avec haben ou sein, fort, faible ou mixte, en 15 secondes. +10 par bonne case. Les formes et la règle s’affichent après chaque réponse.', keys: 'Clavier : 1 à 3 pour choisir la case ; Entrée pour le verbe suivant.' },
  categories: { icon: CaseUpper, text: 'Une lettre tirée au sort et cinq thèmes de vos cours : écrivez un nom allemand par colonne, commençant par cette lettre, en deux minutes. 10 points par mot trouvé dans les mots de vos cours ; à la fin, toutes les réponses possibles.', keys: 'Clavier : Entrée pour la colonne suivante. L’article est facultatif ; ä, ö, ü et ß peuvent s’écrire ae, oe, ue et ss.' },
  conjugation: { icon: Rows3, text: 'Quatre tableaux à compléter avec les verbes de vos cours : présent, parfait, prétérit ou formes principales selon votre niveau. Chaque case est corrigée : 10 points par case juste, la forme juste et la règle pour les autres.', keys: 'Clavier : Entrée pour la case suivante, flèches haut et bas pour changer de ligne ; Entrée sur la dernière case pour vérifier.' },
  declension: { icon: Table2, text: 'Trois tableaux à compléter : articles, kein et possessifs, pronoms personnels ou terminaisons des adjectifs, cas par cas. Chaque case est corrigée : 10 points par case juste, la forme juste et la règle pour les autres.', keys: 'Clavier : Entrée pour la case suivante, flèches haut et bas pour changer de ligne ; Entrée sur la dernière case pour vérifier.' },
  letters: { icon: Wheat, text: 'Neuf lettres tirées d’un mot de vos cours : en deux minutes, écrivez tous les mots allemands que vous y trouvez, trois lettres au moins. Plus le mot est long, plus il rapporte, de 10 à 100 points. À la fin, tous les mots possibles.', keys: 'Touchez les lettres ou écrivez au clavier, Entrée pour valider. L’article est facultatif ; ä, ö, ü et ß peuvent s’écrire ae, oe, ue et ss.' },
  longest: { icon: Waves, text: 'Cinq tirages de lettres : à chaque fois, 40 secondes pour écrire le mot le plus long possible. 10 points par lettre, 30 de plus pour le plus long ; le plus long mot du tirage s’affiche ensuite.', keys: 'Touchez les lettres ou écrivez au clavier, Entrée pour proposer le mot.' },
  anagrams: { icon: Puzzle, text: 'Les lettres d’un mot de vos cours sont mélangées : retrouvez le mot, sa traduction pour indice. Deux essais par mot : 20 points au premier, 10 au second.', keys: 'Touchez les lettres ou écrivez au clavier, Entrée pour vérifier ; « Je passe » pour le mot suivant.' },
};

function RoundRunner({ token, game, challengeId }: { token: string; game: RoundGame; challengeId: string | null }) {
  const toast = useToast();
  const [phase, setPhase] = useState<'ready' | 'loading' | 'playing' | 'finishing' | 'over'>('ready');
  const [round, setRound] = useState<GameRound | null>(null);
  const [result, setResult] = useState<GameResult | null>(null);
  const [failure, setFailure] = useState('');
  const finishing = useRef(false);
  const clock = useRoundClock(round);
  // EVO-146 : partie en cours, écran concentré (avant et après la partie, non).
  useFocusMode('partie', phase === 'playing' || phase === 'finishing');
  const Icon = intro[game].icon;

  async function begin() {
    setPhase('loading');
    setFailure('');
    finishing.current = false;
    try {
      const opened = await startRound(token, game, { clientId: newClientId(), challengeId });
      setRound(opened);
      setPhase('playing');
    } catch (error) {
      setFailure(errorText(error));
      setPhase('ready');
    }
  }

  const finish = useCallback(async (answers: GameAnswer[]) => {
    if (!round || finishing.current) return;
    finishing.current = true;
    setPhase('finishing');
    try {
      const done = await finishRound(token, round.id, { answers, durationMs: Math.round(clock.elapsed()), clientId: newClientId() });
      setResult(done);
      setPhase('over');
      notifyGamesChanged();
    } catch (error) {
      toast(errorText(error), 'warning');
      setFailure(errorText(error));
      setPhase('ready');
    }
  }, [clock, round, toast, token]);

  async function abandon() {
    if (!round) return;
    await abandonRound(token, round.id).catch(() => undefined);
    setRound(null);
    setPhase('ready');
  }

  if (phase === 'over' && result) {
    return <GameOver token={token} result={result} onReplay={() => { setResult(null); setRound(null); setPhase('ready'); }} details={isSortGame(game) || isGridGame(game) || isLetterGame(game) ? <RoundCorrections token={token} round={round} result={result} /> : <Corrections game={game} round={round} result={result} />} />;
  }
  if ((phase === 'playing' || phase === 'finishing') && round) {
    return (
      <GameShell round={round} running={phase === 'playing'} startedAt={clock.startedAt} onAbandon={phase === 'playing' ? () => void abandon() : undefined}>
        {phase === 'finishing' ? <SkeletonCard lines={3} label="Calcul de votre score…" />
          : game === 'memory' ? <MemoryBoard round={round} startedAt={clock.startedAt} onDone={finish} />
          : game === 'articles' ? <ArticlesBoard round={round} startedAt={clock.startedAt} onDone={finish} />
          : isSortGame(game) ? <SortBoard token={token} round={round} onDone={() => void finish([])} />
          : game === 'categories' ? <CategoriesBoard round={round} startedAt={clock.startedAt} onDone={finish} />
          : isGridGame(game) ? <TableBoard token={token} round={round} onDone={() => void finish([])} />
          : game === 'letters' ? <LettersBoard token={token} round={round} startedAt={clock.startedAt} onDone={() => void finish([])} />
          : game === 'longest' ? <LongestBoard token={token} round={round} onDone={() => void finish([])} />
          : game === 'anagrams' ? <AnagramsBoard token={token} round={round} onDone={() => void finish([])} />
          : <SentenceBoard token={token} round={round} onDone={() => void finish([])} />}
      </GameShell>
    );
  }
  return (
    <section className="gm-shell" aria-labelledby="gm-ready-title">
      <div className="gm-shell-head"><div><p className="eyebrow">Jeux</p><h1 id="gm-ready-title">{gameLabels[game].label}</h1></div>
        <Link className="btn btn-ghost btn-sm" to="/espace/jeux">Tous les jeux</Link></div>
      <div className="gm-stage gm-ready">
        <span className="gm-card-icon" aria-hidden="true"><Icon size={22} /></span>
        <p>{intro[game].text}</p>
        <p className="gm-hint">{intro[game].keys}</p>
        {challengeId && <p className="gm-hint">Vous relevez un défi : votre meilleur score compte.</p>}
        {failure && <div role="alert"><Callout tone="warning" title="Partie impossible pour le moment"><p>{failure}</p>
          {failure.startsWith('Terminez') && <Link className="btn btn-soft btn-sm" to="/espace/bibliotheque">Ouvrir la bibliothèque</Link>}</Callout></div>}
        <button type="button" className="btn btn-primary btn-lg" onClick={() => void begin()} disabled={phase === 'loading'}>
          <Play size={18} aria-hidden="true" /> {phase === 'loading' ? 'Préparation…' : 'Commencer'}
        </button>
        {!challengeId && <OtherModes token={token} game={game} />}
      </div>
    </section>
  );
}

/** Corrections de Der/die/das (les fautes, avec la bonne réponse). */
function Corrections({ game, round, result }: { game: RoundGame; round: GameRound | null; result: GameResult }) {
  if (game !== 'articles' || !round) return null;
  const words = new Map(round.items.map((item) => [item.id, item.word]));
  const wrong = result.details.filter((detail) => !detail.correct).slice(0, 12);
  if (!wrong.length) return null;
  return (
    <ul className="gm-details" aria-label="Corrections">
      {wrong.map((detail) => <li key={detail.itemId}><span lang="de">{words.get(detail.itemId)}</span><span lang="de">{detail.expected} {words.get(detail.itemId)}</span></li>)}
    </ul>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Paires
// ---------------------------------------------------------------------------------------------------------------------

export function MemoryBoard({ round, startedAt, onDone, onAnswers }: {
  round: GameRound; startedAt: number; onDone: (answers: GameAnswer[]) => void; onAnswers?: (answers: GameAnswer[]) => void;
}) {
  const tiles = round.items;
  const byId = useMemo(() => new Map(tiles.map((tile) => [tile.id, tile])), [tiles]);
  const pairs = useMemo(() => new Set(tiles.map((tile) => tile.pair)).size, [tiles]);
  const [open, setOpen] = useState<string[]>([]);
  const [found, setFound] = useState<string[]>([]);
  const [wrong, setWrong] = useState(false);
  const [moves, setMoves] = useState(0);
  const [message, setMessage] = useState('');
  const flips = useRef<GameAnswer[]>([]);

  function flip(tile: GameItem) {
    if (wrong || open.includes(tile.id) || (tile.pair && found.includes(tile.pair)) || open.length >= 2) return;
    flips.current.push({ itemId: tile.id, atMs: Math.max(0, Date.now() - startedAt) });
    onAnswers?.(flips.current);
    const next = [...open, tile.id];
    if (next.length < 2) { setOpen(next); setMessage(`Carte retournée : ${tile.word}.`); return; }
    setMoves((value) => value + 1);
    const [first, second] = next.map((id) => byId.get(id) as GameItem);
    if (first.pair && first.pair === second.pair) {
      const list = [...found, first.pair];
      setFound(list);
      setOpen([]);
      setMessage(`Paire trouvée : ${first.lang === 'de' ? first.word : second.word}, ${first.lang === 'fr' ? first.word : second.word}.`);
      if (list.length >= pairs) window.setTimeout(() => onDone(flips.current), 500);
      return;
    }
    setOpen(next);
    setWrong(true);
    setMessage('Ces deux cartes ne vont pas ensemble.');
    window.setTimeout(() => { setOpen([]); setWrong(false); }, 900);
  }

  return (
    <div className="gm-stage">
      <p className="gm-hint" aria-live="polite">Paires : {found.length} sur {pairs} · Coups : {moves}</p>
      <ul className="gm-memory" aria-label="Cartes de Paires cachées" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {tiles.map((tile, index) => {
          const isFound = Boolean(tile.pair && found.includes(tile.pair));
          const isOpen = open.includes(tile.id);
          const shown = isFound || isOpen;
          const state = isFound ? ' is-found' : isOpen ? (wrong ? ' is-open is-wrong' : ' is-open') : ' is-hidden';
          return (
            <li key={tile.id}>
              <button type="button" className={`gm-tile${state}`} onClick={() => flip(tile)} disabled={isFound}
                lang={shown && tile.lang === 'de' ? 'de' : undefined}
                aria-label={shown ? `${tile.lang === 'de' ? `${tile.article ? `${tile.article} ` : ''}${tile.word}` : tile.word}${isFound ? ', trouvée' : ''}` : `Carte ${index + 1}, cachée`}>
                {shown ? <span>{tile.lang === 'de' && tile.article ? <small>{tile.article}</small> : null}{tile.word}</span> : null}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="sr-only" aria-live="polite">{message}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Der, die, das chrono
// ---------------------------------------------------------------------------------------------------------------------

const ARTICLES = ['der', 'die', 'das'] as const;

export function ArticlesBoard({ round, startedAt, onDone, onAnswers }: {
  round: GameRound; startedAt: number; onDone: (answers: GameAnswer[]) => void; onAnswers?: (answers: GameAnswer[]) => void;
}) {
  const [index, setIndex] = useState(0);
  const answers = useRef<GameAnswer[]>([]);
  const done = useRef(false);
  useTicker(true, 250);
  const limit = (round.timeLimitSeconds ?? 60) * 1000;
  const left = startedAt ? limit - (Date.now() - startedAt) : limit;
  const item = round.items[index];

  const end = useCallback(() => {
    if (done.current) return;
    done.current = true;
    onDone(answers.current);
  }, [onDone]);
  useEffect(() => { if (startedAt && left <= 0) end(); }, [end, left, startedAt]);

  const answer = useCallback((article: typeof ARTICLES[number]) => {
    if (done.current || !item) return;
    answers.current.push({ itemId: item.id, answer: article, atMs: Math.max(0, Date.now() - startedAt) });
    onAnswers?.(answers.current);
    if (index + 1 >= round.items.length) { end(); return; }
    setIndex((value) => value + 1);
  }, [end, index, item, onAnswers, round.items.length, startedAt]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const choice = { '1': 'der', '2': 'die', '3': 'das' }[event.key] as typeof ARTICLES[number] | undefined;
      if (choice) { event.preventDefault(); answer(choice); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answer]);

  if (!item) return null;
  return (
    <div className="gm-stage">
      <div className="gm-noun" aria-live="polite">
        <strong lang="de">{item.word}</strong>
        <span>{item.translation}</span>
      </div>
      <div className="gm-articles" role="group" aria-label="Article">
        {ARTICLES.map((article, position) => (
          <button key={article} type="button" className={`gm-article is-${article}`} onClick={() => answer(article)} aria-keyshortcuts={String(position + 1)} lang="de">
            {article}<kbd aria-hidden="true">{position + 1}</kbd>
          </button>
        ))}
      </div>
      <p className="gm-hint">{answers.current.length} réponse{answers.current.length > 1 ? 's' : ''} · les corrections s’affichent à la fin</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Phrase en désordre
// ---------------------------------------------------------------------------------------------------------------------

/** Première phrase encore ouverte d'une manche reprise (EVO-161 : `closed`), sinon la longueur de la manche. */
function firstOpen(round: GameRound, from: number) {
  const closed = new Set(round.closed ?? []);
  let index = from;
  while (index < round.items.length && closed.has(round.items[index].id)) index++;
  return index;
}

export function SentenceBoard({ token, round, onDone, onChecked }: { token: string; round: GameRound; onDone: () => void; onChecked?: () => void }) {
  const toast = useToast();
  const [index, setIndex] = useState(() => firstOpen(round, 0));
  const [placed, setPlaced] = useState<string[]>([]);
  const [state, setState] = useState<'idle' | 'right' | 'wrong' | 'solution'>('idle');
  const [left, setLeft] = useState(2);
  const [solution, setSolution] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const item = round.items[index];
  const tokens = item?.tokens ?? [];
  const bank = tokens.filter((token) => !placed.includes(token.id));
  // Partie reprise dont toutes les phrases sont déjà corrigées : le score se calcule tout de suite.
  const allClosed = !item && round.items.length > 0;
  const ended = useRef(false);
  useEffect(() => {
    if (!allClosed || ended.current) return;
    ended.current = true;
    onDone();
  }, [allClosed, onDone]);

  function next() {
    const following = firstOpen(round, index + 1);
    if (following >= round.items.length) { onDone(); return; }
    setIndex(following);
    setPlaced([]);
    setState('idle');
    setLeft(2);
    setSolution(null);
  }

  async function verify() {
    if (!item || placed.length !== tokens.length || busy) return;
    setBusy(true);
    try {
      const check = await checkSentence(token, round.id, item.id, placed);
      onChecked?.();
      setLeft(check.attemptsLeft);
      if (check.correct) { setState('right'); window.setTimeout(next, 900); }
      else if (check.solution) { setState('solution'); setSolution(check.solution); }
      else setState('wrong');
    } catch (error) {
      toast(errorText(error), 'warning');
    } finally {
      setBusy(false);
    }
  }

  if (!item) return null;
  const text = (id: string) => tokens.find((token) => token.id === id)?.text ?? '';
  const editable = state === 'idle' || state === 'wrong';
  return (
    <div className="gm-stage">
      <p className="gm-hint">Phrase {index + 1} sur {round.items.length}</p>
      {item.word ? <p className="gm-sentence-hint">Avec <strong lang="de">{item.word}</strong>{item.translation ? ` (${item.translation})` : ''}</p>
        : item.translation ? <p className="gm-sentence-hint">{item.translation}</p> : null}
      <ol className={`gm-line${state === 'right' ? ' is-right' : state === 'wrong' || state === 'solution' ? ' is-wrong' : ''}`} aria-label="Votre phrase">
        {placed.map((id) => (
          <li key={id}><button type="button" className="gm-token" lang="de" disabled={!editable} onClick={() => { setPlaced(placed.filter((value) => value !== id)); setState('idle'); }}
            aria-label={`Retirer ${text(id)}`}>{text(id)}</button></li>
        ))}
      </ol>
      <ul className="gm-bank" aria-label="Mots à placer">
        {bank.map((token) => (
          <li key={token.id}><button type="button" className="gm-token" lang="de" disabled={!editable}
            onClick={() => { setPlaced([...placed, token.id]); if (state === 'wrong') setState('idle'); }} aria-label={`Placer ${token.text}`}>{token.text}</button></li>
        ))}
      </ul>
      <p className="sr-only" aria-live="polite">{placed.map(text).join(' ')}</p>
      {state === 'right' && <p className="gm-solution" role="status"><Check size={16} aria-hidden="true" /> Bravo, c’est la bonne phrase.</p>}
      {state === 'wrong' && <p className="gm-solution" role="status"><X size={16} aria-hidden="true" /> Pas encore : il vous reste {left} essai{left > 1 ? 's' : ''}.</p>}
      {state === 'solution' && solution && <p className="gm-solution" role="status">La bonne phrase : <strong lang="de">{solution}</strong></p>}
      <div className="gm-actions">
        {state === 'solution' ? (
          <button type="button" className="btn btn-primary" onClick={next}>{firstOpen(round, index + 1) >= round.items.length ? 'Voir mon score' : 'Phrase suivante'}</button>
        ) : (
          <>
            <button type="button" className="btn btn-ghost" onClick={() => { setPlaced([]); setState('idle'); }} disabled={!placed.length || !editable}>
              <RotateCcw size={16} aria-hidden="true" /> Effacer
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void verify()} disabled={placed.length !== tokens.length || busy || !editable}>
              <Check size={16} aria-hidden="true" /> Vérifier
            </button>
          </>
        )}
      </div>
    </div>
  );
}
