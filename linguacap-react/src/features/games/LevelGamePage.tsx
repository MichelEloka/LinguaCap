/**
 * Jeu sur tout le niveau (EVO-157), `/espace/jeux/niveau/<jeu>` : une manche tirée du réservoir des cours publiés du
 * niveau en cours de l'élève (mots, genres, pluriels et phrases de tous les modules, pas seulement ceux commencés),
 * longueur normale ; score recalculé par le serveur, record et classements comme une partie seule. Les jeux de cartes ne
 * comptent pas ici comme une révision (les mots ne sont pas forcément dans les cartes de l'élève).
 */
import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { BookOpenCheck, Play } from 'lucide-react';
import { Callout, SkeletonCard } from '../../design/kit';
import { useLive } from '../../integration/live';
import {
  fetchGames, gameLabels, gamesHref, slugGame, startRound, type GameResult, type GameRound, type GamesOverview, type MemorySize,
  type RoundGameId,
} from '../../integration/games';
import { errorText, newClientId } from '../exchanges/common';
import { GameOver } from './GameOver';
import { MemorySizePicker } from './MemoryGame';
import { RoundCorrections } from './RoundCorrections';
import { RoundPlay } from './RoundPlay';
import './games.css';
import './daily.css';

/** Contenu d'une manche normale tirée du niveau (LevelDraws, longueur normale). */
const levelContent: Record<RoundGameId, string> = {
  memory: 'Des paires mot allemand et traduction, tirées de tous les cours du niveau : 6, 8 ou 10 paires, au choix.',
  articles: 'Soixante secondes pour donner l’article de quarante noms du niveau, comme en partie seule ; un nom manqué revient un peu plus loin.',
  sentence: 'Cinq phrases des cours et des exercices du niveau à remettre dans l’ordre.',
  match: 'Dix mots du niveau à relier à leur traduction.',
  typing: 'Dix mots du niveau à écrire en allemand.',
  listening: 'Dix mots du niveau à reconnaître à l’oreille.',
  speed: 'Soixante secondes : vrai ou faux sur trente mots du niveau.',
  genders: 'Douze noms du niveau à ranger selon leur article, avec la règle après chaque réponse.',
  plurals: 'Douze noms du niveau à ranger selon la formation de leur pluriel.',
  cases: 'Douze prépositions, verbes ou groupes des phrases du niveau à ranger selon leur cas.',
  verbs: 'Douze verbes du niveau : séparables ou non, parfait avec haben ou sein, forts, faibles ou mixtes.',
  categories: 'Une lettre et cinq thèmes des cours du niveau : un mot par colonne en deux minutes.',
  conjugation: 'Quatre tableaux de conjugaison des verbes du niveau, selon ce que vos cours enseignent.',
  declension: 'Trois tableaux de déclinaison du niveau : articles, possessifs, pronoms ou adjectifs.',
  letters: 'Neuf lettres tirées d’un mot du niveau : deux minutes pour écrire tous les mots allemands que vous y trouvez.',
  longest: 'Cinq tirages de lettres : à chaque fois, le mot le plus long possible en 40 secondes.',
  anagrams: 'Huit mots du niveau aux lettres mélangées, à remettre dans l’ordre avec leur traduction pour indice.',
};

export function LevelGamePage({ token }: { token: string }) {
  const { slug } = useParams();
  const game = slugGame(slug);
  if (!game || game === 'mystery') return <Navigate to={gamesHref} replace />;
  return <div className="gm-page lc-enter"><LevelRunner key={game} token={token} game={game} /></div>;
}

function LevelRunner({ token, game }: { token: string; game: RoundGameId }) {
  const live = useLive<GamesOverview>('games:overview', () => fetchGames(token), { kinds: ['games'] });
  const [phase, setPhase] = useState<'ready' | 'loading' | 'playing' | 'over'>('ready');
  const [round, setRound] = useState<GameRound | null>(null);
  const [result, setResult] = useState<GameResult | null>(null);
  const [failure, setFailure] = useState('');
  // EVO-147 : taille de Paires cachées (null : serveur sans choix de taille, six paires).
  const [pairs, setPairs] = useState<MemorySize | null>(null);
  const label = gameLabels[game].label;
  const level = live.data?.level ?? null;
  const possible = level ? level.games.includes(game) : false;

  async function begin() {
    setPhase('loading');
    setFailure('');
    try {
      setRound(await startRound(token, game, { clientId: newClientId(), source: 'level', ...(game === 'memory' && pairs ? { pairs } : {}) }));
      setPhase('playing');
    } catch (error) {
      setFailure(errorText(error));
      setPhase('ready');
    }
  }

  if (phase === 'over' && result) {
    // EVO-147 : « Rejouer » relance aussitôt une manche du niveau (même taille de Paires cachées), comme partout.
    return <GameOver token={token} result={result} onReplay={() => { setResult(null); setRound(null); void begin(); }}
      details={<RoundCorrections token={token} round={round} result={result} />} />;
  }
  if (phase === 'playing' && round) {
    return (
      <RoundPlay token={token} round={round} title={label} eyebrow={level ? `Jeux · tout le niveau ${level.levelCode}` : 'Jeux · tout le niveau'}
        abandonText={<p>Cette partie ne comptera ni pour vos records ni pour les classements.</p>}
        onFinished={(done) => { setResult(done); setPhase('over'); }}
        onAbandoned={() => { setRound(null); setPhase('ready'); }}
        onFailed={(message) => { setFailure(message); setRound(null); setPhase('ready'); }} />
    );
  }
  return (
    <section className="gm-shell" aria-labelledby="gm-level-title">
      <div className="gm-shell-head">
        <div><p className="eyebrow">{level ? `Jeux · tout le niveau ${level.levelCode}` : 'Jeux · tout le niveau'}</p><h1 id="gm-level-title">{label}</h1></div>
        <Link className="btn btn-ghost btn-sm gm-all" to={gamesHref}>Tous les jeux</Link>
      </div>
      <div className="gm-stage gm-ready">
        <span className="gm-card-icon" aria-hidden="true"><BookOpenCheck size={22} /></span>
        <p>{levelContent[game]}</p>
        <p className="gm-hint">Tous les cours publiés du niveau, même les modules que vous n’avez pas encore commencés : de quoi réviser ou prendre de l’avance.</p>
        {live.loading ? <SkeletonCard lines={1} label="Chargement du niveau…" /> : !level ? (
          <Callout tone="info" title="Pas encore de niveau"><p>Commencez un parcours pour jouer avec les mots de tout votre niveau.</p></Callout>
        ) : !possible ? (
          <Callout tone="info" title="Pas encore assez de contenu">
            <p>{`Les cours du niveau ${level.levelCode} n’ont pas encore assez de mots pour ce jeu : choisissez-en un autre.`}</p>
          </Callout>
        ) : game === 'memory' ? <MemorySizePicker sizes={level.memoryPairs} value={pairs} onChange={setPairs} /> : null}
        {failure && <div role="alert"><Callout tone="warning" title="Partie impossible pour le moment"><p>{failure}</p></Callout></div>}
        <button type="button" className="btn btn-primary btn-lg" onClick={() => void begin()} disabled={phase === 'loading' || live.loading || !possible}>
          <Play size={18} aria-hidden="true" /> {phase === 'loading' ? 'Préparation…' : 'Commencer'}
        </button>
      </div>
    </section>
  );
}
