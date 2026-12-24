/**
 * Écran d'un jeu de /espace/jeux (lot B, EVO-123) : Paires, Der/die/das chrono, Phrase en désordre (manche ouverte au
 * serveur à « Commencer », réponses envoyées à la fin ou vérifiées phrase par phrase, score recalculé par le serveur) et
 * Mot mystère du jour (MysteryGame). `?defi=<id>` relève un défi. Jouables au clavier (boutons, Tab, Entrée, chiffres)
 * et au toucher. EVO-154 : les jeux de cartes ont aussi leur page ici (CardGamePage) ; les plateaux servent aux parties
 * en direct (LiveRacePage), qui suivent les réponses au fil du jeu (`onAnswers`, `onChecked`). EVO-159 : jeux de grille
 * (GridBoards : Stadt, Land, Fluss, Conjugaison, Déclinaison). EVO-160 : jeux de lettres (LetterBoards : Moisson de mots,
 * Mot-fleuve, Lettres mêlées), un mot refusé pouvant se signaler « ce mot existe » dans la correction. EVO-147 : Phrase en
 * désordre a son plateau et sa liste de fin dans SentenceGame.
 */
import { useCallback, useRef, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { CaseUpper, Copy, LayoutGrid, Play, Puzzle, Rows3, Shuffle, Signpost, Split, Table2, Tags, Timer, Waves, Wheat } from 'lucide-react';
import { Callout, SkeletonCard, useToast } from '../../design/kit';
import { newClientId } from '../exchanges/common';
import { errorText } from '../cards/cards-data';
import {
  abandonRound, cardGameIds, finishRound, gameLabels, gridGameIds, isGridGame, isLetterGame, isSortGame, letterGameIds, notifyGamesChanged,
  slugGame, sortGameIds, startRound, type GameAnswer, type GameId, type GridGameId, type LetterGameId, type MemorySize, type SortGameId,
  type GameResult, type GameRound,
} from '../../integration/games';
import { ArticlesBoard } from './ArticlesGame';
import { CardGamePage, type CardRoundGame } from './CardGamePage';
import { OtherModes } from './GameModes';
import { GameOver } from './GameOver';
import { GameShell, useRoundClock } from './GameShell';
import { CategoriesBoard, TableBoard } from './GridBoards';
import { AnagramsBoard, LettersBoard, LongestBoard } from './LetterBoards';
import { MemoryBoard, MemorySizeChoice } from './MemoryGame';
import { MysteryGame } from './MysteryGame';
import { RoundCorrections } from './RoundCorrections';
import { SentenceBoard } from './SentenceGame';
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

/**
 * Départ de chaque jeu : règle et barème (`text`), aide au clavier physique (`keys`, masquée sur un écran tactile, EVO-147)
 * et conseil valable partout (`note` : toucher, article facultatif, ä et ae…).
 */
const intro: Record<RoundGame, { icon: typeof Timer; text: string; keys?: string; note?: string }> = {
  memory: { icon: LayoutGrid, text: 'Retournez les cartes deux par deux pour retrouver chaque mot allemand et sa traduction. Une paire vaut 100 points ; chaque coup manqué en retire 10, et chaque tranche de deux secondes en retire 1. Après trois coups manqués d’affilée, un coup de pouce peut vous montrer une paire, contre 20 points.', keys: 'Clavier : flèches pour aller de carte en carte, Entrée ou Espace pour la retourner.' },
  articles: { icon: Timer, text: 'Soixante secondes pour donner l’article du plus de noms possible : +10 par bonne réponse, −5 par erreur. Le verdict s’affiche sans arrêter le jeu ; un nom manqué revient un peu plus loin, et le retrouver efface l’erreur. À la fin, chaque nom avec son article, son pluriel et sa prononciation.', keys: 'Clavier : 1, 2, 3 pour der, die, das, ou les flèches gauche, bas, droite.' },
  sentence: { icon: Shuffle, text: 'Remettez les mots dans l’ordre pour retrouver la phrase allemande. Deux essais par phrase : 20 points au premier, 10 au second. Après un essai manqué, les mots bien placés sont cochés ; après le second, la bonne phrase s’affiche avec la règle. Un indice par phrase donne le mot suivant, contre 5 points.', note: 'Touchez un mot pour le placer ou le retirer, ou faites-le glisser.', keys: 'Clavier : Tab pour choisir un mot, Entrée pour le placer ou le retirer, flèches gauche et droite pour le déplacer dans votre phrase.' },
  genders: { icon: Tags, text: 'Les noms de vos cours, un à un : donnez leur article en 12 secondes, d’après leur terminaison, leur dernier mot ou leur sens. +10 par bonne réponse, −5 par erreur. La règle s’affiche après chaque réponse.', keys: 'Clavier : 1 pour der, 2 pour die, 3 pour das ; Entrée pour le nom suivant.' },
  plurals: { icon: Copy, text: 'Les noms de vos cours, un à un : rangez chacun selon la formation de son pluriel, en 15 secondes. +10 par bonne case. La forme juste et la règle s’affichent après chaque réponse.', keys: 'Clavier : 1 à 8 pour choisir la case ; Entrée pour le nom suivant.' },
  cases: { icon: Signpost, text: 'Prépositions, verbes et groupes des phrases de vos cours : rangez chacun selon son cas, en 15 secondes. +10 par bonne case. La règle s’affiche après chaque réponse.', keys: 'Clavier : 1 à 4 pour choisir la case ; Entrée pour l’élément suivant.' },
  verbs: { icon: Split, text: 'Les verbes de vos cours, un à un : séparable ou non, parfait avec haben ou sein, fort, faible ou mixte, en 15 secondes. +10 par bonne case. Les formes et la règle s’affichent après chaque réponse.', keys: 'Clavier : 1 à 3 pour choisir la case ; Entrée pour le verbe suivant.' },
  categories: { icon: CaseUpper, text: 'Une lettre tirée au sort et cinq thèmes de vos cours : écrivez un nom allemand par colonne, commençant par cette lettre, en deux minutes. 10 points par mot trouvé dans les mots de vos cours ; à la fin, toutes les réponses possibles.', keys: 'Clavier : Entrée pour la colonne suivante.', note: 'L’article est facultatif ; ä, ö, ü et ß peuvent s’écrire ae, oe, ue et ss.' },
  conjugation: { icon: Rows3, text: 'Quatre tableaux à compléter avec les verbes de vos cours : présent, parfait, prétérit ou formes principales selon votre niveau. Chaque case est corrigée : 10 points par case juste, la forme juste et la règle pour les autres.', keys: 'Clavier : Entrée pour la case suivante, flèches haut et bas pour changer de ligne ; Entrée sur la dernière case pour vérifier.' },
  declension: { icon: Table2, text: 'Trois tableaux à compléter : articles, kein et possessifs, pronoms personnels ou terminaisons des adjectifs, cas par cas. Chaque case est corrigée : 10 points par case juste, la forme juste et la règle pour les autres.', keys: 'Clavier : Entrée pour la case suivante, flèches haut et bas pour changer de ligne ; Entrée sur la dernière case pour vérifier.' },
  letters: { icon: Wheat, text: 'Neuf lettres tirées d’un mot de vos cours : en deux minutes, écrivez tous les mots allemands que vous y trouvez, trois lettres au moins. Plus le mot est long, plus il rapporte, de 10 à 100 points. À la fin, tous les mots possibles.', note: 'Touchez les lettres ou écrivez au clavier, Entrée pour valider. L’article est facultatif ; ä, ö, ü et ß peuvent s’écrire ae, oe, ue et ss.' },
  longest: { icon: Waves, text: 'Cinq tirages de lettres : à chaque fois, 40 secondes pour écrire le mot le plus long possible. 10 points par lettre, 30 de plus pour le plus long ; le plus long mot du tirage s’affiche ensuite.', note: 'Touchez les lettres ou écrivez au clavier, Entrée pour proposer le mot.' },
  anagrams: { icon: Puzzle, text: 'Les lettres d’un mot de vos cours sont mélangées : retrouvez le mot, sa traduction pour indice. Deux essais par mot : 20 points au premier, 10 au second.', note: 'Touchez les lettres ou écrivez au clavier, Entrée pour vérifier ; « Je passe » pour le mot suivant.' },
};

function RoundRunner({ token, game, challengeId }: { token: string; game: RoundGame; challengeId: string | null }) {
  const toast = useToast();
  const [phase, setPhase] = useState<'ready' | 'loading' | 'playing' | 'finishing' | 'over'>('ready');
  const [round, setRound] = useState<GameRound | null>(null);
  const [result, setResult] = useState<GameResult | null>(null);
  const [failure, setFailure] = useState('');
  const finishing = useRef(false);
  // EVO-147 : taille de Paires cachées (null : serveur sans choix de taille, six paires).
  const [pairs, setPairs] = useState<MemorySize | null>(null);
  const clock = useRoundClock(round);
  // EVO-146 : partie en cours, écran concentré (avant et après la partie, non).
  useFocusMode('partie', phase === 'playing' || phase === 'finishing');
  const Icon = intro[game].icon;

  async function begin() {
    setPhase('loading');
    setFailure('');
    finishing.current = false;
    try {
      const opened = await startRound(token, game, { clientId: newClientId(), challengeId, ...(game === 'memory' && pairs ? { pairs } : {}) });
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
    // EVO-147 : « Rejouer » relance aussitôt une partie avec les mêmes réglages, comme les jeux de cartes et le direct.
    return <GameOver token={token} result={result} onReplay={() => { setResult(null); setRound(null); void begin(); }} details={<RoundCorrections token={token} round={round} result={result} />} />;
  }
  if ((phase === 'playing' || phase === 'finishing') && round) {
    return (
      <GameShell round={round} running={phase === 'playing'} startedAt={clock.startedAt} onQuit={phase === 'playing' ? () => void abandon() : undefined}
        quitText={<p>{challengeId ? 'Cette partie ne comptera ni pour vos records, ni pour les classements, ni pour le défi : vous pourrez le retenter avant l’échéance.' : 'Cette partie ne comptera ni pour vos records ni pour les classements.'}</p>}>
        {phase === 'finishing' ? <SkeletonCard lines={3} label="Calcul de votre score…" />
          : game === 'memory' ? <MemoryBoard round={round} startedAt={clock.startedAt} onDone={finish} />
          : game === 'articles' ? <ArticlesBoard token={token} round={round} startedAt={clock.startedAt} onDone={finish} />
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
        <Link className="btn btn-ghost btn-sm gm-all" to="/espace/jeux">Tous les jeux</Link></div>
      <div className="gm-stage gm-ready">
        <span className="gm-card-icon" aria-hidden="true"><Icon size={22} /></span>
        <p>{intro[game].text}</p>
        {game === 'memory' && <MemorySizeChoice token={token} value={pairs} onChange={setPairs} />}
        {game === 'memory' && <p className="gm-hint">Le score est ramené à six paires : 8 ou 10 paires comptent pour les mêmes records et classements.</p>}
        {intro[game].note && <p className="gm-hint">{intro[game].note}</p>}
        {intro[game].keys && <p className="gm-hint gm-keys">{intro[game].keys}</p>}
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
