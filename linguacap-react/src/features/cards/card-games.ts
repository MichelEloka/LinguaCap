/**
 * Jeux de cartes (EVO-068) : règles sans affichage, partagées par les jeux et leurs tests. Chaque jeu présente les cartes
 * du jour (GET /learning/cards?context=deck) et chaque réponse compte comme une révision (POST …/review) : juste → « Bien »,
 * presque (faute de frappe, majuscule, article oublié) → « Difficile », faux → « À revoir ».
 *
 * Lot B (EVO-121) : chaque partie est aussi une manche notée par le serveur (score, record, classement, défi).
 *
 * Un jeu ne révise que les faces qu'il exerce vraiment ; les autres restent pour le jeu « Cartes » :
 * - Associer (clé « pairs », l'ancien « Paires » d'EVO-068) : sens et rappel (associer le mot allemand et sa traduction) ;
 * - Écrire le mot : sens, rappel et genre (écrire le mot allemand, avec son article pour un nom) ;
 * - Écoute : sens et prononciation (entendre le mot, reconnaître sa traduction) ;
 * - Contre-la-montre : sens et rappel (vrai ou faux, en 60 secondes).
 */
import { cardHeadword, isCardReadable, type CardFacet, type CardGrade, type ReviewCard } from '../../integration/cards';

export type CardGame = 'classic' | 'pairs' | 'typing' | 'listening' | 'speed';
export const cardGames: readonly CardGame[] = ['classic', 'pairs', 'typing', 'listening', 'speed'];

export const gameFacets: Record<Exclude<CardGame, 'classic'>, readonly CardFacet[]> = {
  pairs: ['meaning', 'recall'],
  typing: ['meaning', 'recall', 'gender'],
  listening: ['meaning', 'pronunciation'],
  speed: ['meaning', 'recall'],
};

/** Cartes du nombre minimal pour qu'un jeu ait un sens (des paires, des propositions, des intrus). */
export const gameMinimum: Record<CardGame, number> = { classic: 1, pairs: 3, typing: 1, listening: 2, speed: 2 };
export const PAIRS_PER_ROUND = 5;
export const SPEED_SECONDS = 60;
export const LISTENING_CHOICES = 4;

const GAME_KEY = 'linguacap.cards.game';

export function readGame(): CardGame {
  try {
    const saved = window.localStorage.getItem(GAME_KEY);
    return (cardGames as readonly string[]).includes(saved ?? '') ? saved as CardGame : 'classic';
  } catch {
    return 'classic';
  }
}

export function saveGame(game: CardGame) {
  try {
    if (game === 'classic') window.localStorage.removeItem(GAME_KEY);
    else window.localStorage.setItem(GAME_KEY, game);
  } catch { /* navigation privée : le choix vaut pour cette visite */ }
}

/** Traduction ramenée à une forme comparable (deux cartes de même traduction ne peuvent pas se côtoyer dans un jeu). */
export const translationKey = (card: Pick<ReviewCard, 'translation'>) => card.translation.normalize('NFC').trim().toLocaleLowerCase('fr').replace(/\s+/g, ' ');
const wordKey = (card: Pick<ReviewCard, 'word' | 'article'>) => cardHeadword(card).normalize('NFC').trim().toLocaleLowerCase('de');

/**
 * Cartes d'un jeu, dans l'ordre du service (étapes, révisions, nouvelles), sans deux faces du même mot à la suite :
 * les faces d'un mot déjà présent passent après les autres mots.
 */
export function gameCards(cards: readonly ReviewCard[], game: Exclude<CardGame, 'classic'>, canHear: (card: ReviewCard) => boolean = () => true): ReviewCard[] {
  const facets = gameFacets[game];
  const fitting = cards.filter((card) => isCardReadable(card) && facets.includes(card.facet) && (game !== 'listening' || canHear(card)));
  const first: ReviewCard[] = [];
  const later: ReviewCard[] = [];
  const seen = new Set<string>();
  for (const card of fitting) {
    const key = wordKey(card);
    (seen.has(key) ? later : first).push(card);
    seen.add(key);
  }
  return [...first, ...later];
}

/** Traductions différentes parmi les cartes (au moins deux pour un vrai ou faux, quatre pour un choix complet). */
export const distinctTranslations = (cards: readonly ReviewCard[]) => new Set(cards.map(translationKey)).size;

/** Raison pour laquelle un jeu n'est pas proposé aujourd'hui, ou null. */
export function gameUnavailable(game: CardGame, cards: readonly ReviewCard[], canHear?: (card: ReviewCard) => boolean): string | null {
  if (game === 'classic') return cards.length ? null : 'Aucune carte à réviser.';
  const fitting = gameCards(cards, game, canHear);
  const distinct = distinctTranslations(fitting);
  if (game === 'listening' && !fitting.length) return 'Aucun mot du jour n’a de son pour ce jeu.';
  if (!fitting.length) return 'Aucune carte du jour ne se prête à ce jeu.';
  if (game === 'pairs' && Math.min(distinct, new Set(fitting.map(wordKey)).size) < gameMinimum.pairs) return 'Il faut au moins trois mots différents.';
  if ((game === 'speed' || game === 'listening') && distinct < gameMinimum[game]) return 'Il faut au moins deux mots de sens différents.';
  return null;
}

/** Mélange de Fisher-Yates (`random` remplaçable pour les tests). */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

/**
 * Manche de paires : jusqu'à `size` cartes de la file, sans deux mots ni deux traductions identiques (sinon l'association
 * serait ambiguë) ; les cartes écartées restent pour la manche suivante.
 */
export function nextPairsRound(queue: readonly ReviewCard[], size = PAIRS_PER_ROUND): { round: ReviewCard[]; rest: ReviewCard[] } {
  const round: ReviewCard[] = [];
  const rest: ReviewCard[] = [];
  const words = new Set<string>();
  const translations = new Set<string>();
  for (const card of queue) {
    if (round.length < size && !words.has(wordKey(card)) && !translations.has(translationKey(card))) {
      round.push(card);
      words.add(wordKey(card));
      translations.add(translationKey(card));
    } else {
      rest.push(card);
    }
  }
  return { round, rest };
}

/**
 * Propositions d'écoute : la bonne traduction et des intrus de sens différent, de préférence de même nature (nom, verbe…),
 * mélangés. Moins de quatre s'il n'y a pas assez de traductions différentes.
 */
export function listeningChoices(card: ReviewCard, pool: readonly ReviewCard[], count = LISTENING_CHOICES, random: () => number = Math.random): string[] {
  const right = translationKey(card);
  const others = new Map<string, ReviewCard>();
  for (const item of shuffle(pool, random)) {
    const key = translationKey(item);
    if (key !== right && !others.has(key)) others.set(key, item);
  }
  const ranked = [...others.values()].sort((a, b) => Number(b.partOfSpeech === card.partOfSpeech) - Number(a.partOfSpeech === card.partOfSpeech));
  return shuffle([card.translation, ...ranked.slice(0, count - 1).map((item) => item.translation)], random);
}

/**
 * Paire du contre-la-montre : la vraie traduction une fois sur deux, sinon celle d'un autre mot de sens différent ;
 * `cardId` : carte dont la traduction est montrée (le serveur recalcule la bonne réponse à partir d'elle).
 */
export function speedPrompt(card: ReviewCard, pool: readonly ReviewCard[], random: () => number = Math.random): { translation: string; truth: boolean; cardId: string } {
  const decoys = pool.filter((item) => translationKey(item) !== translationKey(card));
  if (!decoys.length || random() < .5) return { translation: card.translation, truth: true, cardId: card.id };
  const decoy = decoys[Math.floor(random() * decoys.length)];
  return { translation: decoy.translation, truth: false, cardId: decoy.id };
}

/** Jeu de « Mes cartes » → jeu noté du serveur (lot B). */
export const roundGameOf = { pairs: 'match', typing: 'typing', listening: 'listening', speed: 'speed' } as const;

// ---------------------------------------------------------------------------------------------------------------------
// Écrire le mot
// ---------------------------------------------------------------------------------------------------------------------

export type TypedVerdict = 'exact' | 'close' | 'wrong' | 'skipped';
export interface TypedResult { verdict: TypedVerdict; grade: CardGrade; note: string | null }

const ARTICLES = ['der', 'die', 'das'] as const;
const clean = (value: string) => value.normalize('NFC').replace(/[.!?¡¿…]+$/u, '').replace(/\s+/g, ' ').trim();
const fold = (value: string) => value.toLocaleLowerCase('de').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');

/** Distance d'édition (insertion, suppression, substitution, inversion de deux lettres voisines). */
export function editDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

type WordMatch = { kind: 'exact' } | { kind: 'close'; note: string } | { kind: 'wrong' };

function matchWord(typed: string, expected: string, caseMatters: boolean): WordMatch {
  const alternatives = expected.split(/\s*\/\s*/).map(clean).filter(Boolean);
  let best: WordMatch = { kind: 'wrong' };
  for (const target of alternatives) {
    if (typed === target) return { kind: 'exact' };
    if (typed.toLocaleLowerCase('de') === target.toLocaleLowerCase('de')) {
      if (!caseMatters) return { kind: 'exact' };
      best = { kind: 'close', note: 'Attention à la majuscule.' };
      continue;
    }
    if (fold(typed) === fold(target)) {
      if (best.kind !== 'close') best = { kind: 'close', note: 'Attention aux lettres ä, ö, ü et ß.' };
      continue;
    }
    const allowed = target.length >= 9 ? 2 : target.length >= 4 ? 1 : 0;
    if (allowed && editDistance(fold(typed), fold(target)) <= allowed && best.kind !== 'close') best = { kind: 'close', note: 'Presque : une petite faute de frappe.' };
  }
  return best;
}

/**
 * Corrige une réponse écrite. Pour un nom, l'article est attendu : oublié → « Difficile » (« À revoir » sur la face
 * « genre », qui l'exerce), faux → « À revoir » sur la face « genre », « Difficile » sinon. Majuscule d'un nom, ä/ö/ü/ß
 * écrits ae/oe/ue/ss, faute de frappe → « Difficile ».
 */
export function checkTyped(card: Pick<ReviewCard, 'word' | 'article' | 'partOfSpeech' | 'facet'>, input: string): TypedResult {
  const typed = clean(input);
  if (!typed) return { verdict: 'skipped', grade: 'again', note: null };
  const noun = Boolean(card.article) || card.partOfSpeech === 'noun';
  let article: string | null = null;
  let word = typed;
  const first = typed.split(' ')[0].toLocaleLowerCase('de');
  if (card.article && (ARTICLES as readonly string[]).includes(first) && typed.includes(' ')) {
    article = first;
    word = typed.slice(typed.indexOf(' ') + 1).trim();
  }
  const match = matchWord(word, card.word, noun);
  if (match.kind === 'wrong') return { verdict: 'wrong', grade: 'again', note: null };
  const gender = card.facet === 'gender';
  if (card.article && article === null) {
    return { verdict: gender ? 'wrong' : 'close', grade: gender ? 'again' : 'hard', note: `N’oubliez pas l’article : ${card.article}.` };
  }
  if (card.article && article !== card.article) {
    return { verdict: gender ? 'wrong' : 'close', grade: gender ? 'again' : 'hard', note: `L’article est ${card.article}, pas ${article}.` };
  }
  if (match.kind === 'close') return { verdict: 'close', grade: 'hard', note: match.note };
  return { verdict: 'exact', grade: 'good', note: null };
}
