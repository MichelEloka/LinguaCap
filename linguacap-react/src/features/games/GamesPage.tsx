/**
 * Accueil des jeux (/espace/jeux, lot B) : Mot mystère du jour, jeux de mémoire (Paires cachées, Der/die/das chrono,
 * Phrase en désordre) et jeux de cartes (Relier les mots, Écrire le mot, Écoute, Contre-la-montre), chacun avec son
 * record et le meilleur score de la semaine ; défis reçus et envoyés ; classements. Relu au signal temps réel `games` et
 * après chaque partie. EVO-140/141 : « Avec les élèves de votre niveau » (quiz LinguaKlar et partie rapide).
 *
 * EVO-154 : chaque jeu, sauf le mot mystère du jour, se joue aussi « En direct » (partie rapide du jeu) ; les jeux de
 * cartes ont leur page dans « Jeux » (seul : les cartes du jour, chaque réponse compte comme une révision).
 * EVO-161 : carte du défi LinguaKlar du jour ; EVO-157 : « Tout le niveau » (chaque jeu sur les cours publiés du niveau).
 * EVO-158 : « Jeux de classement » (Genre avancé, Pluriels, Prépositions et cas, Verbes) ; un jeu que le niveau ne peut pas
 * fournir (trop peu d'éléments dans ses cours publiés) n'est pas affiché. EVO-159 : « Jeux de grille » (Stadt, Land, Fluss,
 * Conjugaison, Déclinaison), même règle d'affichage. EVO-160 : « Jeux de lettres » (Moisson de mots, Mot-fleuve, Lettres
 * mêlées), sur le lexique LinguaKlar du niveau, même règle d'affichage.
 *
 * EVO-147 (harmonisation) : accès rapide aux familles de jeux sous le titre (pastilles qui mènent à chaque section,
 * défilant d'un bloc sur téléphone) ; grilles équilibrées selon le nombre de cartes (trois cartes sur trois colonnes, quatre
 * sur quatre ou deux, jamais une carte seule sur sa ligne) ; cartes plus serrées sur téléphone.
 */
import { useEffect, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  CaseUpper, Copy, Flame, Headphones, Keyboard, Layers, LayoutGrid, Link2, Medal, Puzzle, Radio, Rows3, Shuffle, Signpost, Split, Swords, Table2, Tags,
  Timer, Trophy, UsersRound, Waves, Wheat, WholeWord, Zap, type LucideIcon,
} from 'lucide-react';
import { LogoMark } from '../../components/Logo';
import { levelQuizPath, livePlayPath, quickMatchPath } from '../../integration/live-linguaklar';
import { PageHeading } from '../../components/ui';
import { Callout, SkeletonCard } from '../../design/kit';
import { useLive } from '../../integration/live';
import { errorText } from '../cards/cards-data';
import {
  fetchGames, gameHref, gameLabels, gamesChangedEvent, gridGameIds, letterGameIds, scoreText, sortGameIds, type GameId, type GamesOverview,
  type GameSummary,
} from '../../integration/games';
import { JoinQuizCard } from '../live-quiz/JoinPage';
import { DailyChallengeCard, LevelGames } from './DailyChallengeCard';
import './games.css';

const icons: Record<GameId, LucideIcon> = {
  memory: LayoutGrid, articles: Timer, sentence: Shuffle, mystery: WholeWord, match: Link2, typing: Keyboard, listening: Headphones, speed: Zap,
  genders: Tags, plurals: Copy, cases: Signpost, verbs: Split, categories: CaseUpper, conjugation: Rows3, declension: Table2,
  letters: Wheat, longest: Waves, anagrams: Puzzle,
};
const memoryGames: GameId[] = ['memory', 'articles', 'sentence'];
const cardGames: GameId[] = ['match', 'typing', 'listening', 'speed'];

/** Grille de cartes équilibrée selon leur nombre (games.css : `is-3`, `is-4`). */
const gridClass = (count: number) => `gm-grid is-${Math.min(count, 4)}`;

/** Accès rapide aux familles de jeux : la section s'affiche en haut de l'écran et son titre prend le focus. */
function jump(event: MouseEvent<HTMLAnchorElement>, id: string) {
  const heading = document.getElementById(id);
  if (!heading) return;
  event.preventDefault();
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  (heading.closest('section') ?? heading).scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  heading.setAttribute('tabindex', '-1');
  heading.focus({ preventScroll: true });
}

function GameCard({ summary, live = true }: { summary: GameSummary; live?: boolean }) {
  const Icon = icons[summary.game];
  const info = gameLabels[summary.game];
  return (
    <article className={`gm-card${summary.available ? '' : ' is-off'}`} aria-labelledby={`gm-card-${summary.game}`}>
      <div className="gm-card-head">
        <span className="gm-card-icon" aria-hidden="true"><Icon size={20} /></span>
        <h3 id={`gm-card-${summary.game}`}>{info.label}</h3>
      </div>
      <div className="gm-section">
        <p>{info.description}</p>
        <ul className="gm-card-stats" aria-label={`Scores : ${info.label}`}>
          <li><Trophy size={13} aria-hidden="true" /> Record : {summary.best ? scoreText(summary.best.score) : '—'}</li>
          <li>Semaine : {summary.weekBest ? scoreText(summary.weekBest.score) : '—'}</li>
          {summary.todayPlayed > 0 && <li>{summary.todayPlayed} partie{summary.todayPlayed > 1 ? 's' : ''} aujourd’hui</li>}
        </ul>
      </div>
      <div className="gm-card-actions">
        {summary.available
          ? <Link className="btn btn-primary btn-sm" to={gameHref(summary.game)} aria-label={`Jouer : ${info.label}`}>Jouer</Link>
          : <p className="gm-card-reason">{summary.reason}</p>}
        {/* En direct : les mots du niveau, pas ceux de l'élève ; possible même sans assez de cartes à soi. */}
        {summary.game !== 'mystery' && live && (
          <Link className="btn btn-ghost btn-sm" to={livePlayPath({ game: summary.game })} aria-label={`En direct : ${info.label}`}>
            <Radio size={15} aria-hidden="true" /> En direct
          </Link>
        )}
      </div>
    </article>
  );
}

/**
 * Mot mystère du jour en tête de l'accueil (EVO-147) : carte du cahier (filet et trait d'accent), état de la partie du jour,
 * cases du mot (marquées « trouvé » une fois le mot trouvé, sans aucune lettre) et série de jours joués.
 */
function MysteryHero({ mystery }: { mystery: GamesOverview['mystery'] | undefined }) {
  const school = mystery?.scope !== 'learner';
  const tries = mystery?.tries ?? 0;
  const streak = mystery?.streak ?? 0;
  const text = mystery?.done
    ? (mystery.solved ? (tries > 1 ? `Trouvé en ${tries} essais : revenez demain pour un nouveau mot.` : 'Trouvé du premier coup : revenez demain pour un nouveau mot.')
      : 'Pas trouvé aujourd’hui : un nouveau mot vous attend demain.')
    : tries ? (tries > 1 ? `Partie en cours : ${tries} essais sur 6.` : 'Partie en cours : 1 essai sur 6.')
      : mystery?.length ? `Un mot allemand de ${mystery.length} lettres : six essais pour le trouver, lettre par lettre.`
        : 'Un mot allemand à trouver en six essais, lettre par lettre.';
  return (
    <section className={`gm-hero${mystery?.done ? ' is-done' : ''}`} aria-labelledby="gm-mystery-hero">
      <span className="gm-hero-icon" aria-hidden="true"><WholeWord size={24} strokeWidth={1.75} /></span>
      <div className="gm-hero-main">
        <p className="eyebrow">{school ? 'Chaque jour · le même mot pour toute l’école' : 'Chaque jour · un mot tiré de vos cours'}</p>
        <h2 id="gm-mystery-hero">{gameLabels.mystery.label}</h2>
        <p>{text}</p>
        {mystery?.length ? (
          <span className={`gm-hero-slots${mystery.done && mystery.solved ? ' is-solved' : ''}`} aria-hidden="true">
            {Array.from({ length: mystery.length }, (_, index) => <span key={index} />)}
          </span>
        ) : null}
      </div>
      <div className="gm-hero-side">
        {streak > 0 && <span className="gm-hero-streak"><Flame size={15} strokeWidth={1.75} aria-hidden="true" /> {streak > 1 ? `Série : ${streak} jours` : 'Série : 1 jour'}</span>}
        <Link className="btn btn-primary" to={gameHref('mystery')}>{mystery?.done ? 'Voir le mot du jour' : tries ? 'Reprendre la partie' : 'Jouer au mot mystère'}</Link>
      </div>
    </section>
  );
}

export function GamesPage({ token }: { token: string }) {
  const live = useLive<GamesOverview>('games:overview', () => fetchGames(token), { kinds: ['games'] });
  useEffect(() => {
    const reload = () => { void live.reload(); };
    window.addEventListener(gamesChangedEvent, reload);
    return () => window.removeEventListener(gamesChangedEvent, reload);
  }, [live]);
  const overview = live.data;
  const byGame = new Map(overview?.games.map((summary) => [summary.game, summary]) ?? []);
  const mystery = overview?.mystery;
  // EVO-158 : un jeu de classement que les cours publiés du niveau ne peuvent pas fournir n'est pas affiché ; jouable seul
  // (assez d'éléments dans les cours vus), il reste affiché sans « En direct » si le niveau seul n'en a pas assez.
  const levelGames: readonly GameId[] = overview?.level?.games ?? [];
  const sortGames = sortGameIds.filter((game) => byGame.get(game)?.available || levelGames.includes(game));
  const gridGames = gridGameIds.filter((game) => byGame.get(game)?.available || levelGames.includes(game));
  // EVO-160 : un jeu de lettres qui n'a pas assez de mots dans le lexique LinguaKlar du niveau n'est pas affiché.
  const letterGames = letterGameIds.filter((game) => byGame.get(game)?.available || levelGames.includes(game));

  return (
    <div className="gm-page lc-enter">
      <PageHeading eyebrow="Jouer pour retenir" title="Jeux"
        description="Des parties courtes avec les mots de vos cours : battez votre record, grimpez au classement de votre école et lancez des défis à vos camarades." />
      {live.loading ? <SkeletonCard lines={5} label="Chargement des jeux…" /> : !overview ? (
        <div role="alert"><Callout tone="warning" title="Jeux indisponibles"><p>{live.error ? errorText(live.error) : 'Réessayez dans un instant.'}</p></Callout></div>
      ) : (
        <>
          <nav className="gm-jump" aria-label="Familles de jeux">
            {[
              ['gm-level-games', 'Avec votre niveau'], ['gm-memory-games', 'Jeux de mémoire'],
              ...(sortGames.length ? [['gm-sort-games', 'Jeux de classement']] : []), ...(gridGames.length ? [['gm-grid-games', 'Jeux de grille']] : []),
              ...(letterGames.length ? [['gm-letter-games', 'Jeux de lettres']] : []), ['gm-card-games', 'Avec vos cartes du jour'],
              ...(overview.level?.games.length ? [['gm-level-pool', `Tout le niveau ${overview.level.levelCode}`]] : []),
            ].map(([id, label]) => <a key={id} href={`#${id}`} onClick={(event) => jump(event, id)}>{label}</a>)}
          </nav>

          <MysteryHero mystery={mystery} />

          <div className="gm-strip">
            <Link className="btn btn-outline" to="/espace/jeux/defis"><Swords size={17} aria-hidden="true" /> Défis
              {overview.challenges.received ? ` · ${overview.challenges.received} à relever` : ''}</Link>
            <Link className="btn btn-outline" to="/espace/jeux/classements"><Medal size={17} aria-hidden="true" /> Classements</Link>
          </div>

          {/* Quiz en direct (EVO-122) : rejoindre la partie lancée par le professeur, par son code. */}
          <JoinQuizCard token={token} />

          {/* EVO-140/141 : jouer avec les élèves du même niveau, sans professeur. */}
          <section className="gm-section gm-family" aria-labelledby="gm-level-games">
            <h2 id="gm-level-games">Avec les élèves de votre niveau</h2>
            <div className={gridClass(3)}>
              {/* EVO-161 : défi LinguaKlar du jour. */}
              <DailyChallengeCard token={token} />
              <article className="gm-card" aria-labelledby="gm-card-linguaklar">
                <div className="gm-card-head">
                  <span className="gm-card-icon" aria-hidden="true"><LogoMark size={20} /></span>
                  <h3 id="gm-card-linguaklar">Quiz LinguaKlar</h3>
                </div>
                <div className="gm-section"><p>Lundi, mercredi et vendredi à 19 h, un quiz en direct pour tout votre niveau. Manqué ? Rejouez-le seul pendant 7 jours.</p></div>
                <div className="gm-card-actions"><Link className="btn btn-primary btn-sm" to={levelQuizPath()}>Voir les quiz</Link></div>
              </article>
              <article className="gm-card" aria-labelledby="gm-card-quick-match">
                <div className="gm-card-head">
                  <span className="gm-card-icon" aria-hidden="true"><UsersRound size={20} /></span>
                  <h3 id="gm-card-quick-match">Partie rapide</h3>
                </div>
                <div className="gm-section"><p>Le quiz ou un autre jeu contre un à trois élèves de votre niveau, dès qu’un autre joueur vous rejoint ; ou défiez un camarade en direct.</p></div>
                <div className="gm-card-actions"><Link className="btn btn-primary btn-sm" to={quickMatchPath()}>Lancer une partie rapide</Link></div>
              </article>
            </div>
          </section>

          <section className="gm-section gm-family" aria-labelledby="gm-memory-games">
            <h2 id="gm-memory-games">Jeux de mémoire</h2>
            <div className={gridClass(memoryGames.filter((game) => byGame.has(game)).length)}>{memoryGames.map((game) => byGame.get(game) && <GameCard key={game} summary={byGame.get(game) as GameSummary} />)}</div>
          </section>
          {sortGames.length > 0 && (
            <section className="gm-section gm-family" aria-labelledby="gm-sort-games">
              <h2 id="gm-sort-games">Jeux de classement</h2>
              <p className="gm-muted">Rangez chaque mot de vos cours dans la bonne case : genre, pluriel, cas ou type de verbe. La règle s’affiche après chaque réponse.</p>
              <div className={gridClass(sortGames.filter((game) => byGame.has(game)).length)}>
                {sortGames.map((game) => byGame.get(game) && (
                  <GameCard key={game} summary={byGame.get(game) as GameSummary} live={levelGames.includes(game)} />
                ))}
              </div>
            </section>
          )}
          {gridGames.length > 0 && (
            <section className="gm-section gm-family" aria-labelledby="gm-grid-games">
              <h2 id="gm-grid-games">Jeux de grille</h2>
              <p className="gm-muted">Écrivez vous-même les mots et les formes : un mot par thème de vos cours, ou les cases d’un tableau, corrigées une à une.</p>
              <div className={gridClass(gridGames.filter((game) => byGame.has(game)).length)}>
                {gridGames.map((game) => byGame.get(game) && (
                  <GameCard key={game} summary={byGame.get(game) as GameSummary} live={levelGames.includes(game)} />
                ))}
              </div>
            </section>
          )}
          {letterGames.length > 0 && (
            <section className="gm-section gm-family" aria-labelledby="gm-letter-games">
              <h2 id="gm-letter-games">Jeux de lettres</h2>
              <p className="gm-muted">Des lettres tirées des mots de vos cours : trouvez le plus de mots, le plus long ou le mot caché. Un mot refusé qui existe vraiment ? Signalez-le à la fin de la partie.</p>
              <div className={gridClass(letterGames.filter((game) => byGame.has(game)).length)}>
                {letterGames.map((game) => byGame.get(game) && (
                  <GameCard key={game} summary={byGame.get(game) as GameSummary} live={levelGames.includes(game)} />
                ))}
              </div>
            </section>
          )}
          <section className="gm-section gm-family" aria-labelledby="gm-card-games">
            <h2 id="gm-card-games"><Layers size={18} aria-hidden="true" /> Avec vos cartes du jour</h2>
            <p className="gm-muted">Seul, vous jouez avec vos cartes du jour : chaque réponse compte comme une révision. En direct, tout le monde joue avec les mêmes mots du niveau.</p>
            <div className={gridClass(cardGames.filter((game) => byGame.has(game)).length)}>{cardGames.map((game) => byGame.get(game) && <GameCard key={game} summary={byGame.get(game) as GameSummary} />)}</div>
          </section>
          {/* EVO-157 : chaque jeu sur tous les cours publiés du niveau. */}
          <LevelGames level={overview.level} />
        </>
      )}
    </div>
  );
}
