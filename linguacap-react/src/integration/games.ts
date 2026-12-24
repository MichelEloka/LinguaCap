/*
 * Contrat JSON des jeux de LinguaKlar (lot B : EVO-121 scores, classements et défis ; EVO-123 nouveaux jeux), mêmes
 * conventions que cards.ts : records Java sérialisés tels quels, `null` explicite ; erreurs `{ code, message }`.
 *
 * Le serveur recalcule toujours le score : l'interface n'envoie que ses réponses (jamais un score). Routes :
 * - Apprentissage : GET /learning/games, POST /learning/games/{game}/rounds, POST /learning/games/rounds/{id}/answers
 *   (Phrase en désordre, quiz d'un défi, jeux de classement d'EVO-158, tableaux des jeux de grille d'EVO-159), …/finish,
 *   …/abandon, GET /learning/games/history,
 *   GET /learning/games/mystery/today,
 *   POST /learning/games/mystery/guesses, POST /learning/games/mystery/hint (EVO-147), défis /learning/challenges… ;
 * - Suivi : GET /schools/{id}/leaderboards, GET /classes/{id}/leaderboards, GET /games/scopes.
 * Ce module ne contient que des types, des libellés et de petites aides d'appel.
 */
import { requestApi } from './api';
import { activeLocale } from '../i18n/locale';
import type { LexiconAudio } from './v4';

/** EVO-158 : jeux de classement (Genre avancé, Pluriels, Prépositions et cas, Verbes). */
export type SortGameId = 'genders' | 'plurals' | 'cases' | 'verbs';
/** EVO-159 : jeux de grille (Stadt, Land, Fluss, Conjugaison, Déclinaison). */
export type GridGameId = 'categories' | 'conjugation' | 'declension';
/** EVO-160 : jeux de lettres (Moisson de mots, Mot-fleuve, Lettres mêlées), jugés sur le lexique LinguaKlar du niveau. */
export type LetterGameId = 'letters' | 'longest' | 'anagrams';
export type GameId = 'match' | 'typing' | 'listening' | 'speed' | 'memory' | 'articles' | 'sentence' | 'mystery' | SortGameId | GridGameId | LetterGameId;
export type RoundGameId = Exclude<GameId, 'mystery'>;
/** EVO-161 : jeu d'une manche, quiz court d'un défi LinguaKlar compris (jamais une manche seule ni un record). */
export type PlayedGameId = GameId | 'quiz';
export type GamePeriod = 'week' | 'all' | 'day';
export const sortGameIds: readonly SortGameId[] = ['genders', 'plurals', 'cases', 'verbs'];
export const isSortGame = (game: string | null | undefined): game is SortGameId => sortGameIds.includes(game as SortGameId);
export const gridGameIds: readonly GridGameId[] = ['categories', 'conjugation', 'declension'];
export const isGridGame = (game: string | null | undefined): game is GridGameId => gridGameIds.includes(game as GridGameId);
/** Jeux de tableaux (Conjugaison, Déclinaison) : un tableau à la fois, corrigé case par case par le serveur. */
export const isTableGame = (game: string | null | undefined): game is 'conjugation' | 'declension' => game === 'conjugation' || game === 'declension';
export const letterGameIds: readonly LetterGameId[] = ['letters', 'longest', 'anagrams'];
export const isLetterGame = (game: string | null | undefined): game is LetterGameId => letterGameIds.includes(game as LetterGameId);
/** Jeux dont un mot refusé peut se signaler « ce mot existe » (EVO-160) : Stadt, Land, Fluss et jeux de lettres. */
export const reportableGame = (game: string | null | undefined) => game === 'categories' || isLetterGame(game);
export const gameIds: readonly GameId[] = ['memory', 'articles', 'sentence', 'mystery', 'match', 'typing', 'listening', 'speed', ...sortGameIds, ...gridGameIds, ...letterGameIds];
/** Jeux de cartes (EVO-154 : dans « Jeux ») : les cartes du jour en solo, les mots du niveau en direct. */
export const cardGameIds: readonly RoundGameId[] = ['match', 'typing', 'listening', 'speed'];
/** Jeux vérifiés élément par élément au fil de la partie : la fin n'envoie aucune réponse. */
export const checkedGame = (game: PlayedGameId) => game === 'sentence' || game === 'quiz' || isSortGame(game) || isTableGame(game) || isLetterGame(game);

export interface GameBest { score: number; at: string }
export interface GameSummary {
  game: GameId; available: boolean; reason: string | null; best: GameBest | null; weekBest: GameBest | null; todayPlayed: number;
  /** EVO-147, Paires cachées seulement : tailles de plateau possibles avec les mots des cours vus (6, 8, 10 paires). */
  pairs?: MemorySize[];
}
/** EVO-147 : taille d'un plateau de Paires cachées, en paires. */
export type MemorySize = 6 | 8 | 10;
export const memorySizes: MemorySize[] = [6, 8, 10];
export interface GamesOverview {
  games: GameSummary[];
  /**
   * EVO-147 : scope (mot de l'école ou de l'élève), length (lettres du mot du jour, connue dès qu'il est tiré), streak
   * (jours joués d'affilée).
   */
  mystery: { available: boolean; done: boolean; solved: boolean; tries: number; scope?: 'school' | 'learner'; length?: number; streak?: number };
  challenges: { received: number; sent: number };
  /** EVO-157 : niveau en cours et jeux jouables sur tout le niveau (réservoir de son cours publié) ; null sans niveau. */
  level?: { levelCode: string; games: RoundGameId[]; memoryPairs?: MemorySize[] } | null;
}

export interface GameToken { id: string; text: string }
/**
 * Élément vu par le joueur : jamais le corrigé (article d'un nom à deviner, ordre d'une phrase). `pair` (Paires) : les deux
 * tuiles d'un mot portent la même ; le serveur rejoue lui-même les retournements.
 */
export interface GameItem {
  id: string; word: string | null; article: 'der' | 'die' | 'das' | null; translation: string | null; translationEn: string | null;
  lang: 'de' | 'fr' | null; pair: string | null; tokens: GameToken[] | null;
  /** EVO-161 : réponses proposées d'une question du quiz d'un défi (l'énoncé est `word`), sans le corrigé. */
  options?: QuizChoice[] | null;
  /**
   * EVO-158, jeux de classement : cases dans `options` ; `kind`, type de question (Prépositions et cas : preposition,
   * rection, object, place, group ; Verbes : separable, auxiliary, strength) ; `context`, indice (phrase du cours d'un
   * groupe, préposition d'une rection). Absents pour les autres jeux.
   */
  kind?: string | null;
  context?: string | null;
  /**
   * EVO-159, jeux de grille. Stadt, Land, Fluss : une colonne par élément (`word` : thème en allemand, `translation` :
   * en français, `kind` : identifiant du thème, `context` : la lettre), sans grille (les mots acceptés ne sont jamais
   * servis avant la fin). Tableaux : `word` et `translation` donnent le titre (verbe, déterminant, cas…), `kind` le type
   * de tableau, `context` le temps ou le modèle, `grid` les colonnes et les lignes, cases sans leur réponse (sauf les
   * cases données).
   */
  grid?: GameGrid | null;
  /**
   * EVO-160, jeux de lettres : `context` donne les lettres du tirage (minuscules, mélangées ; ä ö ü ß lettres à part
   * entière), `goal` le nombre de mots possibles (Moisson de mots) ou les lettres du plus long mot possible (Mot-fleuve).
   * Lettres mêlées : `translation`, `article` (nom) et `kind` (nature du mot) servent d'indices.
   */
  goal?: number | null;
  /**
   * EVO-147, Paires cachées : pluriel du cours (« die Häuser ») et son du lexique (segment, adresse temporaire) de la carte
   * allemande ; absents sinon. Servent à la liste des paires de la fin et au son joué au retournement.
   */
  plural?: string | null;
  audio?: LexiconAudio | null;
}
export interface GridHeader { label: string; hint?: string | null; hintEn?: string | null }
/** Case d'un tableau : texte avant la saisie (« den neu » + terminaison), réponse seulement pour une case donnée. */
export interface GridCell { id: string; before?: string | null; after?: string | null; answer?: string | null; given?: boolean | null }
export interface GridLine { label: string; hint?: string | null; hintEn?: string | null; cells: GridCell[] }
export interface GameGrid { columns?: GridHeader[] | null; rows?: GridLine[] | null }
/** Correction d'une case : forme juste, réponse donnée et règle courte (case fausse). */
export interface CellCheck { id: string; correct: boolean; expected?: string | null; given?: string | null; note?: string | null }
/**
 * Réponse possible d'une colonne de Stadt, Land, Fluss, montrée à la fin (« die Kartoffel »). EVO-160 : mot possible d'un
 * tirage de lettres, avec `base` (mot du lexique d'une forme : pluriel « Häuser » → « das Haus »), `points` et `found`
 * (trouvé par le joueur).
 */
export interface GridWord {
  text: string; translation?: string | null; translationEn?: string | null; base?: string | null; points?: number | null;
  found?: boolean | null;
}
/** Statut d'un mot écrit dans un jeu de lettres (EVO-160). */
export type LetterProposalStatus = 'accepted' | 'found' | 'empty' | 'short' | 'letters' | 'unknown' | 'pass';
/**
 * Mot écrit dans un jeu de lettres, corrigé par le serveur : texte écrit, statut, mot reconnu (avec son article), points,
 * remarque ; `reportable` : refusé parce qu'il n'est pas (encore) dans le lexique LinguaKlar (« ce mot existe »).
 */
export interface LetterProposal {
  text?: string | null; status: LetterProposalStatus; word?: string | null; points?: number | null; note?: string | null;
  reportable?: boolean | null;
}
export interface QuizChoice { id: string; label: string }
export interface GameRules {
  maxScore: number; perCorrect: number; perWrong: number; attempts: number | null; timeLimitSeconds: number | null;
  /** EVO-161 : temps par question du quiz d'un défi (20 s). */
  questionSeconds?: number | null;
}
export interface GameRound {
  id: string; game: PlayedGameId; status: 'open' | 'finished' | 'abandoned' | 'void'; startedAt: string; expiresAt: string;
  timeLimitSeconds: number | null; serverTime: string; items: GameItem[]; rules: GameRules;
  challenge: { challengeId: string; targetScore: number | null } | null;
  /** Éléments déjà corrigés (phrase close, question répondue) : une partie reprise repart du premier élément ouvert. */
  closed?: string[];
}
/** Réponse : `atMs` depuis le début de la manche ; Contre-la-montre : `shownCardId` (traduction montrée), `answer` vrai ou faux. */
export interface GameAnswer {
  itemId: string; answer?: string | boolean | null; shownCardId?: string | null; atMs: number;
  /** EVO-147, Écrire le mot : indice pris (première lettre et nombre de lettres), 5 points de moins sur le mot. */
  hint?: boolean;
}
/**
 * Correction d'un élément. EVO-159, jeux de grille (champs présents seulement quand ils servent) : `given` (mot écrit dans
 * une colonne), `note` (remarque : article, « presque »), `points`, `answers` (réponses possibles de la colonne), `cells`
 * (correction de chaque case d'un tableau).
 */
export interface GameDetail {
  itemId: string; correct: boolean; expected: string | null; given?: string | null; note?: string | null; points?: number | null;
  answers?: GridWord[] | null; cells?: CellCheck[] | null;
  /** EVO-160 : mots écrits d'un tirage de lettres, dans l'ordre ; `reportable` : un mot refusé peut se signaler. */
  words?: LetterProposal[] | null; reportable?: boolean | null;
  /**
   * EVO-147, Der, die, das chrono : pluriel du cours (« Lampen », sans article), nom manqué revenu plus loin (vrai :
   * retrouvé, +5 ; faux : manqué de nouveau ; absent : pas revenu) et son du cours (partie seule sur les cours vus).
   * `expected` donne l'article, `given` l'article d'une erreur et `note` la règle du genre quand elle est sûre.
   */
  plural?: string | null; recovered?: boolean | null; audio?: LexiconAudio | null;
  /**
   * EVO-147, Écrire le mot et Écoute : `expected` la bonne réponse (mot avec son article, traduction), `given` la réponse
   * donnée quand elle n'était pas exacte (juste avec `given` : presque), `points` ceux de la carte (retour compris ;
   * absents : carte pas jouée, la partie s'est arrêtée avant),
   * `recovered` le retour d'une carte manquée, `hint` vrai si l'indice a été pris.
   */
  hint?: boolean | null;
}
export type ChallengeEntryStatus = 'pending' | 'played' | 'won' | 'declined' | 'expired';
export interface GameResult {
  roundId: string; game: PlayedGameId; score: number; maxScore: number; correct: number; total: number; durationMs: number;
  flags: ('too_fast' | 'late' | 'clock')[]; personalBest: boolean; previousBest: number | null; weekBest: number | null;
  details: GameDetail[]; challenge: { challengeId: string; status: ChallengeEntryStatus; targetScore: number | null; beaten: boolean } | null;
  /** EVO-147, Paires cachées seulement : coups joués et coups de pouce pris. */
  moves?: number; hints?: number;
  /**
   * EVO-147 (Der, die, das chrono, Relier les mots, Contre-la-montre, Écrire le mot, Écoute) : plus longue série de bonnes
   * réponses (retours compris), sans effet sur les points.
   */
  bestStreak?: number;
}
export interface SentenceCheck {
  correct: boolean; attemptsLeft: number; solution: string | null;
  /**
   * EVO-161 : bonne réponse et explication d'une question du quiz d'un défi. EVO-158 : bonne case, forme juste
   * (`solution` : « die Häuser », « mit + Dat. »), règle en lignes séparées par « \n », phrase du cours (`example`).
   */
  correctIds?: string[] | null; explanation?: string | null; example?: string | null;
  /** EVO-159 : correction de chaque case d'un tableau (la règle du tableau dans `explanation`). */
  cells?: CellCheck[] | null;
  /** EVO-160 : mot écrit dans un jeu de lettres, corrigé (`solution` : le plus long possible, le mot attendu). */
  word?: LetterProposal | null;
  /**
   * EVO-147, Phrase en désordre : place juste ou non de chaque mot d'un essai manqué (`explanation` : la règle d'ordre
   * des mots quand la phrase se ferme, si elle est sûre) ; `hint` : l'indice « mot suivant » demandé (`position` : mots
   * justes du début ; `tokenId` : le morceau qui va juste après, null si la phrase est déjà juste) ; `points` : points de
   * la phrase quand elle se ferme (20, 15, 10, 5 ou 0, ceux du score de la fin).
   */
  placed?: boolean[] | null; hint?: SentenceHint | null; points?: number | null;
}
/** EVO-147 : indice de Phrase en désordre, un par phrase, 5 points de moins sur la phrase réussie. */
export interface SentenceHint { position: number; tokenId: string | null }
/** EVO-147 : coût de l'indice « mot suivant » (points retirés à la phrase réussie). */
export const SENTENCE_HINT_COST = 5;
/** Mot signalé « ce mot existe » d'une partie (EVO-160), en attente de l'équipe. */
export interface WordReport { id: string; itemId: string; word: string; status: 'pending' | 'accepted' | 'refused'; createdAt: string | null }
/** Mots signalés d'une partie et signalements encore possibles aujourd'hui (10 par jour). */
export interface RoundWordReports { reports: WordReport[]; left: number }
export interface PlayedRound {
  id: string; game: GameId; score: number | null; maxScore: number | null; correct: number | null; total: number | null;
  durationMs: number | null; finishedAt: string | null; flags: string[]; challengeId: string | null;
}

export type LetterStatus = 'correct' | 'present' | 'absent';
export interface MysteryGuess { word: string; letters: { letter: string; status: LetterStatus }[] }
/** EVO-147 : essai refusé sans coûter d'essai : mot absent du lexique LinguaKlar (`unknown`) ou déjà proposé (`repeated`). */
export interface MysteryRejected { word: string; reason: 'unknown' | 'repeated' }
/** EVO-147 : fiche du mot du jour à la fin (le nom avec sa majuscule, son article, son pluriel, l'exemple et le son du cours). */
export interface MysteryEntry {
  word: string; article: 'der' | 'die' | 'das' | null; plural: string | null; partOfSpeech: string | null; translation: string | null;
  translationEn: string | null; example: string | null; audio: LexiconAudio | null;
}
/** EVO-147 : parties terminées, mots trouvés, série de jours joués, meilleure série, mots trouvés en 1 … 6 essais. */
export interface MysteryStats { played: number; solved: number; streak: number; best: number; distribution: number[] }
export interface MysteryState {
  day: string; scope: 'school' | 'learner'; length: number; maxTries: number; guesses: MysteryGuess[]; solved: boolean; finished: boolean;
  solution: string | null; article: 'der' | 'die' | 'das' | null; translation: string | null; score: number | null; roundId: string;
  /** EVO-147 : fiche du mot (fin de partie seulement). */
  entry?: MysteryEntry;
  /** EVO-147 : indice pris (la traduction du mot, possible après `hintAfter` essais, −`hintCost` points si le mot est trouvé). */
  hintUsed?: boolean; hint?: { translation: string; translationEn?: string }; hintAfter?: number; hintCost?: number;
  /** EVO-147 : mots refusés de la partie (absents du lexique), signalables « ce mot existe » à la fin. */
  refused?: string[];
  /** EVO-147 : essai que la réponse vient de refuser (aucun essai coûté). */
  rejected?: MysteryRejected;
  stats?: MysteryStats;
  /** EVO-147 : arrivée du mot suivant (minuit à Paris). */
  nextAt?: string;
}

export type ChallengeScopeKind = 'learner' | 'class' | 'school';
export interface Challenge {
  id: string; game: RoundGameId; author: { id: string; name: string }; authorRole: 'learner' | 'teacher'; targetScore: number | null;
  scope: { kind: ChallengeScopeKind; id: string; name: string }; createdAt: string; dueAt: string; status: 'open' | 'closed' | 'cancelled';
  closedAt: string | null;
  me: { role: 'author' | 'participant' | 'viewer'; status: ChallengeEntryStatus | null; bestScore: number | null; canPlay: boolean; canDecline: boolean; canCancel: boolean };
  counts: { participants: number; played: number; won: number };
  participants: { learnerId: string; name: string; status: ChallengeEntryStatus; bestScore: number | null; me: boolean }[] | null;
}
export interface ChallengeRecipients {
  role: 'learner' | 'teacher';
  classmates: { id: string; shortName: string; photoUrl: string | null; via: 'school' | 'class' }[];
  classes: { id: string; name: string; levelCode: string | null }[];
  school: { id: string; name: string } | null;
}
export interface ChallengeCreateRequest {
  game: RoundGameId; roundId?: string | null; targetScore?: number | null; to: { kind: ChallengeScopeKind; id: string }; dueInDays: number; clientId: string;
}

export interface GameBoardRow { rank: number; learnerId: string; name: string; photoUrl: string | null; score: number; me: boolean }
export interface GameBoard {
  scope: { kind: 'school' | 'class'; id: string; name: string }; game: GameId; period: GamePeriod; periodStart: string; hidden: boolean;
  rows: GameBoardRow[]; me: GameBoardRow | null;
}
export interface GameScope { kind: 'school' | 'class'; id: string; name: string }

// ---------------------------------------------------------------------------------------------------------------------
// Libellés
// ---------------------------------------------------------------------------------------------------------------------

export const gameLabels: Record<PlayedGameId, { label: string; description: string }> = {
  quiz: { label: 'Quiz', description: 'Des questions à choix tirées des cours et des exercices du niveau : 20 secondes par question.' },
  memory: { label: 'Paires cachées', description: 'Retournez les cartes deux par deux et retrouvez chaque mot avec sa traduction, en un minimum de coups.' },
  articles: { label: 'Der, die, das chrono', description: 'Soixante secondes pour donner le bon article au plus de noms possible.' },
  sentence: { label: 'Phrase en désordre', description: 'Remettez les mots dans l’ordre pour retrouver la phrase allemande. Deux essais par phrase.' },
  mystery: { label: 'Mot mystère du jour', description: 'Le même mot pour toute l’école : six essais pour le trouver, lettre par lettre.' },
  match: { label: 'Relier les mots', description: 'Toutes les cartes sont visibles : reliez chaque mot allemand à sa traduction, cinq par cinq.' },
  typing: { label: 'Écrire le mot', description: 'Lisez la traduction et écrivez le mot allemand, avec son article pour un nom.' },
  listening: { label: 'Écoute', description: 'Écoutez le mot allemand et choisissez sa traduction parmi quatre.' },
  speed: { label: 'Contre-la-montre', description: 'Vrai ou faux : le mot et la traduction vont-ils ensemble ? Soixante secondes.' },
  genders: { label: 'Genre avancé', description: 'Der, die ou das d’après la terminaison, le dernier mot d’un nom composé ou le sens.' },
  plurals: { label: 'Pluriels', description: 'Rangez chaque nom d’après son pluriel : ‑e, ‑er, ‑n ou ‑en, ‑s, avec ou sans inflexion, ou sans terminaison.' },
  cases: { label: 'Prépositions et cas', description: 'Accusatif, datif ou génitif : rangez les prépositions et les groupes des phrases du cours selon leur cas.' },
  verbs: { label: 'Verbes', description: 'Séparable ou non, parfait avec haben ou sein, fort, faible ou mixte : rangez chaque verbe du cours.' },
  categories: { label: 'Stadt, Land, Fluss', description: 'Une lettre, des thèmes de vos cours : trouvez un mot allemand par colonne en deux minutes.' },
  conjugation: { label: 'Conjugaison', description: 'Complétez les tableaux des verbes de vos cours : présent, parfait, prétérit selon votre niveau.' },
  declension: { label: 'Déclinaison', description: 'Articles, kein, possessifs, pronoms et adjectifs : complétez les tableaux, cas par cas.' },
  letters: { label: 'Moisson de mots', description: 'Neuf lettres, deux minutes : écrivez tous les mots allemands que vous y trouvez. Plus le mot est long, plus il rapporte.' },
  longest: { label: 'Mot-fleuve', description: 'Avec les lettres tirées, écrivez le mot le plus long possible : 10 points par lettre, 30 de plus pour le plus long.' },
  anagrams: { label: 'Lettres mêlées', description: 'Les lettres d’un mot de vos cours sont mélangées : remettez-les dans l’ordre, la traduction pour indice.' },
};

export const periodLabels: Record<GamePeriod, string> = { week: 'Cette semaine', all: 'Depuis toujours', day: 'Aujourd’hui' };

export const entryStatusLabels: Record<ChallengeEntryStatus, string> = {
  pending: 'À relever', played: 'Joué', won: 'Battu', declined: 'Refusé', expired: 'Pas joué à temps',
};

/**
 * Page des jeux et adresse de chaque jeu, sous /espace/jeux. EVO-154 : les jeux de cartes y sont aussi (`relier`, `ecrire`,
 * `ecoute`, `contre-la-montre`) ; les anciennes adresses `/espace/cartes?jeu=…` y renvoient.
 */
export const gamesHref = '/espace/jeux';
export const gameSlugs: Record<GameId, string> = {
  memory: 'paires', articles: 'der-die-das', sentence: 'phrase', mystery: 'mot-mystere',
  match: 'relier', typing: 'ecrire', listening: 'ecoute', speed: 'contre-la-montre',
  genders: 'genre-avance', plurals: 'pluriels', cases: 'prepositions-et-cas', verbs: 'verbes',
  categories: 'stadt-land-fluss', conjugation: 'conjugaison', declension: 'declinaison',
  letters: 'moisson-de-mots', longest: 'mot-fleuve', anagrams: 'lettres-melees',
};
/** Clé d'un jeu de cartes dans « Mes cartes » et ses séances (la clé « pairs » désigne Relier les mots). */
export const cardGameKeys: Record<'match' | 'typing' | 'listening' | 'speed', 'pairs' | 'typing' | 'listening' | 'speed'> = {
  match: 'pairs', typing: 'typing', listening: 'listening', speed: 'speed',
};
export function gameHref(game: GameId, challengeId?: string | null): string {
  return `${gamesHref}/${gameSlugs[game]}${challengeId ? `?defi=${encodeURIComponent(challengeId)}` : ''}`;
}
/** Jeu de cartes d'une ancienne clé de « Mes cartes » (`?jeu=pairs`…), ou null. */
export const cardKeyGame = (key: string | null): RoundGameId | null =>
  (Object.entries(cardGameKeys).find(([, value]) => value === key)?.[0] as RoundGameId | undefined) ?? null;
export const slugGame = (slug: string | undefined): GameId | null =>
  (Object.entries(gameSlugs).find(([, value]) => value === slug)?.[0] as GameId | undefined) ?? null;

/** « point » ou « points » : singulier jusqu'à 1 en français, pour 1 seulement en anglais (« 0 points »). */
export const pointWord = (score: number) => ((activeLocale() === 'en' ? score === 1 : score <= 1) ? 'point' : 'points');
export const scoreText = (score: number) => `${score} ${pointWord(score)}`;

// ---------------------------------------------------------------------------------------------------------------------
// Appels
// ---------------------------------------------------------------------------------------------------------------------

export const fetchGames = (token: string) => requestApi<GamesOverview>('/learning/games', token);
/** `source: 'level'` (EVO-157) : manche tirée du réservoir du cours publié de tout le niveau (pas des cartes du jour). */
export const startRound = (token: string, game: RoundGameId, body: { clientId: string; challengeId?: string | null; cardIds?: string[]; source?: 'level'; pairs?: MemorySize }) =>
  requestApi<GameRound>(`/learning/games/${game}/rounds`, token, { method: 'POST', body });
export const finishRound = (token: string, roundId: string, body: { answers: GameAnswer[]; durationMs: number; clientId: string }) =>
  requestApi<GameResult>(`/learning/games/rounds/${encodeURIComponent(roundId)}/finish`, token, { method: 'POST', body });
export const abandonRound = (token: string, roundId: string) =>
  requestApi<void>(`/learning/games/rounds/${encodeURIComponent(roundId)}/abandon`, token, { method: 'POST', body: {} });
export const checkSentence = (token: string, roundId: string, itemId: string, order: string[]) =>
  requestApi<SentenceCheck>(`/learning/games/rounds/${encodeURIComponent(roundId)}/answers`, token, { method: 'POST', body: { itemId, order } });
/** EVO-147 : indice « mot suivant » d'une phrase, d'après les mots déjà placés (`order`) ; un par phrase (409 ensuite). */
export const sentenceHint = (token: string, roundId: string, itemId: string, order: string[]) =>
  requestApi<SentenceCheck>(`/learning/games/rounds/${encodeURIComponent(roundId)}/answers`, token, { method: 'POST', body: { itemId, order, hint: true } });
/**
 * Réponse à une question du quiz d'un défi (EVO-161) ou case choisie d'un jeu de classement (EVO-158) ; `choice` null :
 * temps écoulé. Une seule réponse par élément.
 */
export const answerQuiz = (token: string, roundId: string, itemId: string, choice: string | null) =>
  requestApi<SentenceCheck>(`/learning/games/rounds/${encodeURIComponent(roundId)}/answers`, token, { method: 'POST', body: { itemId, choice } });
/**
 * EVO-147, Der, die, das chrono : article donné pour un nom, vérifié tout de suite (`solution` : « die Lampe »,
 * `attemptsLeft` 1 quand le nom manqué pourra revenir) ; `atMs` : instant de la réponse depuis le début de la manche.
 */
export const answerArticle = (token: string, roundId: string, itemId: string, choice: 'der' | 'die' | 'das', atMs: number) =>
  requestApi<SentenceCheck>(`/learning/games/rounds/${encodeURIComponent(roundId)}/answers`, token, { method: 'POST', body: { itemId, choice, atMs } });
/** Tableau d'un jeu de grille (EVO-159) : cases écrites (identifiant → texte), corrigées une fois pour toutes. */
export const answerTable = (token: string, roundId: string, itemId: string, cells: Record<string, string>) =>
  requestApi<SentenceCheck>(`/learning/games/rounds/${encodeURIComponent(roundId)}/answers`, token, { method: 'POST', body: { itemId, cells } });
/**
 * Mot écrit dans un jeu de lettres (EVO-160) ; `word` null : temps écoulé (Mot-fleuve) ou « je passe » (Lettres mêlées).
 * Corrigé tout de suite ; une faute de frappe (lettres absentes du tirage, moins de 3 lettres) ne coûte pas d'essai.
 */
export const answerWord = (token: string, roundId: string, itemId: string, word: string | null) =>
  requestApi<SentenceCheck>(`/learning/games/rounds/${encodeURIComponent(roundId)}/answers`, token, { method: 'POST', body: { itemId, word } });
/** Mots signalés d'une partie terminée (EVO-160) et signalements encore possibles aujourd'hui. */
export const fetchRoundWordReports = (token: string, roundId: string) =>
  requestApi<RoundWordReports>(`/learning/games/rounds/${encodeURIComponent(roundId)}/word-reports`, token);
/**
 * Signale « ce mot existe » un mot refusé d'une partie terminée (EVO-160), avec un sens facultatif (140 caractères) :
 * l'équipe LinguaKlar le relit ; 409 s'il n'a pas été refusé, s'il est déjà signalé ou après 10 signalements du jour.
 */
export const reportWord = (token: string, roundId: string, body: { itemId: string; word: string; meaning?: string | null }) =>
  requestApi<WordReport>(`/learning/games/rounds/${encodeURIComponent(roundId)}/word-reports`, token, { method: 'POST', body });
/** Page d'un jeu sur tout le niveau (EVO-157) : `/espace/jeux/niveau/<jeu>`. */
export const levelGameHref = (game: RoundGameId) => `${gamesHref}/niveau/${gameSlugs[game]}`;
export const fetchMystery = (token: string) => requestApi<MysteryState>('/learning/games/mystery/today', token);
export const guessMystery = (token: string, guess: string) =>
  requestApi<MysteryState>('/learning/games/mystery/guesses', token, { method: 'POST', body: { guess } });
/** EVO-147 : indice du mot du jour (sa traduction) après trois essais ; −50 points si le mot est trouvé. 409 avant, ou jour joué. */
export const hintMystery = (token: string) =>
  requestApi<MysteryState>('/learning/games/mystery/hint', token, { method: 'POST', body: {} });
export const fetchHistory = (token: string, game?: GameId) =>
  requestApi<{ rounds: PlayedRound[] }>(`/learning/games/history${game ? `?game=${game}&limit=10` : ''}`, token);
export const fetchChallenges = (token: string, box: 'received' | 'sent', status: 'open' | 'closed') =>
  requestApi<{ challenges: Challenge[] }>(`/learning/challenges?box=${box}&status=${status}`, token);
export const fetchChallenge = (token: string, id: string) => requestApi<Challenge>(`/learning/challenges/${encodeURIComponent(id)}`, token);
export const fetchRecipients = (token: string) => requestApi<ChallengeRecipients>('/learning/challenges/recipients', token);
export const createChallenge = (token: string, body: ChallengeCreateRequest) =>
  requestApi<Challenge>('/learning/challenges', token, { method: 'POST', body });
export const declineChallenge = (token: string, id: string) =>
  requestApi<Challenge>(`/learning/challenges/${encodeURIComponent(id)}/decline`, token, { method: 'POST', body: {} });
export const cancelChallenge = (token: string, id: string) =>
  requestApi<Challenge>(`/learning/challenges/${encodeURIComponent(id)}/cancel`, token, { method: 'POST', body: {} });
export const fetchScopes = (token: string) => requestApi<{ scopes: GameScope[] }>('/games/scopes', token);
export const fetchBoard = (token: string, scope: GameScope, game: GameId, period: GamePeriod) => (scope.kind === 'school'
  ? requestApi<GameBoard>(`/schools/${encodeURIComponent(scope.id)}/leaderboards?game=${game}&period=${period}`, token)
  : requestApi<GameBoard>(`/classes/${encodeURIComponent(scope.id)}/leaderboards?game=${game}&period=${period}`, token));

/** Émis après une manche ou un défi : l'accueil des jeux et la pastille se relisent. */
export const gamesChangedEvent = 'linguacap:games-changed';
export function notifyGamesChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(gamesChangedEvent));
}
