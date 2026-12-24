/**
 * Jeux de cartes (EVO-068) : règles sans affichage, partagées par les jeux et leurs tests. Chaque jeu présente les cartes
 * du jour (GET /learning/cards?context=deck) et chaque réponse compte comme une révision (POST …/review) : juste → « Bien »,
 * presque (faute de frappe, majuscule, article oublié) → « Difficile », faux → « À revoir ».
 *
 * Lot B (EVO-121) : chaque partie est aussi une manche notée par le serveur (score, record, classement, défi).
 *
 * Un jeu ne révise que les faces qu'il exerce vraiment ; les autres restent pour le jeu « Cartes » :
 * - Associer (clé « pairs », l'ancien « Paires » d'EVO-068) : sens et rappel (associer le mot allemand et sa traduction) ;
 * - Écrire le mot : sens, rappel et genre (écrire le mot allemand, avec son article pour un nom ; EVO-147 : indice,
 *   écart expliqué lettre à lettre, mots qui s'écrivent seulement) ;
 * - Écoute : sens et prononciation (entendre le mot, reconnaître sa traduction ; EVO-147 : traductions fausses sûres) ;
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
 * les faces d'un mot déjà présent passent après les autres mots. EVO-147 : Écrire le mot ne garde que les mots qui
 * s'écrivent (`typable`) ; Écoute garde les mots qui peuvent s'entendre, et si aucun ne le peut (ni son du cours, ni voix
 * sur l'appareil), les cartes « sens » (le mot est alors montré écrit ; la face « prononciation » attend un son).
 */
export function gameCards(cards: readonly ReviewCard[], game: Exclude<CardGame, 'classic'>, canHear: (card: ReviewCard) => boolean = () => true): ReviewCard[] {
  const facets = gameFacets[game];
  const readable = cards.filter((card) => isCardReadable(card) && facets.includes(card.facet) && (game !== 'typing' || typable(card.word)));
  const heard = game === 'listening' ? readable.filter(canHear) : readable;
  const fitting = game === 'listening' && !heard.length ? readable.filter((card) => card.facet === 'meaning') : heard;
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
 * Manche de paires : jusqu'à `size` cartes de la file, jamais deux mots ni deux traductions identiques (l'association
 * serait ambiguë) et, autant que possible (EVO-147), sans deux traductions proches (« Salut ! Bonjour ! » et « Salut !
 * (pour partir) » : `closeMeanings`), qui vont alors dans des manches différentes ; une manche incomplète reprend
 * ensuite les cartes proches écartées. Les cartes écartées restent pour la manche suivante.
 */
export function nextPairsRound(queue: readonly ReviewCard[], size = PAIRS_PER_ROUND): { round: ReviewCard[]; rest: ReviewCard[] } {
  const round: ReviewCard[] = [];
  const fits = (card: ReviewCard, apart: boolean) => round.every((other) => wordKey(other) !== wordKey(card)
    && translationKey(other) !== translationKey(card) && !(apart && closeMeanings(card, other)));
  let rest: ReviewCard[] = [];
  for (const card of queue) {
    if (round.length < size && fits(card, true)) round.push(card);
    else rest.push(card);
  }
  if (round.length < size) {
    const left: ReviewCard[] = [];
    for (const card of rest) {
      if (round.length < size && fits(card, false)) round.push(card);
      else left.push(card);
    }
    rest = left;
  }
  return { round, rest };
}

/**
 * Propositions d'écoute (EVO-147) : la bonne traduction et des traductions fausses sûres et vraisemblables, comme
 * Contre-la-montre (`speedDecoys` : jamais une traduction de même sens ou qui partage un mot, ni celle du même mot
 * allemand ; d'abord même nature, même genre, même module ; en anglais, des traductions anglaises seulement), à égalité
 * tirées au hasard, et sans deux fausses proches l'une de l'autre (elles se trahiraient) ; mélangées. Moins de quatre
 * s'il n'y a pas assez de traductions sûres.
 */
export function listeningChoices(card: ReviewCard, pool: readonly ReviewCard[], count = LISTENING_CHOICES, random: () => number = Math.random,
  english = false): string[] {
  const decoys = speedDecoys(card, shuffle(pool, random), english);
  const picked: ReviewCard[] = [];
  for (const item of decoys) {
    if (picked.length >= count - 1) break;
    if (picked.every((other) => !closeMeanings(item, other))) picked.push(item);
  }
  for (const item of decoys) {
    if (picked.length >= count - 1) break;
    if (!picked.includes(item)) picked.push(item);
  }
  return shuffle([card.translation, ...picked.map((item) => item.translation)], random);
}

// ---------------------------------------------------------------------------------------------------------------------
// Contre-la-montre (EVO-147) : traductions fausses sûres et vraisemblables
// ---------------------------------------------------------------------------------------------------------------------

/** Petits mots qui ne portent pas le sens d'une traduction (articles, pronoms, prépositions courantes). */
const LIGHT_WORDS = new Set(['le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'au', 'aux', 'en', 'et', 'ou', 'se', 'pour', 'par', 'sur',
  'the', 'a', 'an', 'to', 'of', 'and', 'or', 'for', 'on', 'in']);

/** Mots porteurs de sens d'une traduction : minuscules, sans ponctuation ni élision (« l'école » → « école »). */
export function meaningWords(text: string | null | undefined): string[] {
  return (text ?? '').normalize('NFC').toLocaleLowerCase('fr')
    .replace(/(^|[^\p{L}])(?:l|d|s|j|m|t|n|qu)['’]/gu, '$1 ')
    .split(/[^\p{L}\p{N}-]+/u)
    .map((word) => word.replace(/^-+|-+$/g, ''))
    .filter((word) => word.length >= 2 && !LIGHT_WORDS.has(word));
}

/** Deux mots de même racine apparente : égaux, ou l'un commence l'autre dès quatre lettres (« soir », « soirée »). */
const sameRoot = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

/**
 * Deux traductions trop proches pour qu'une serve de traduction fausse à l'autre : même traduction, ou un mot porteur de
 * sens en commun (« Salut ! Bonjour ! » et « Salut ! (pour partir) »), en français comme en anglais.
 */
export function closeMeanings(card: Pick<ReviewCard, 'translation' | 'translationEn'>, other: Pick<ReviewCard, 'translation' | 'translationEn'>): boolean {
  const pairs: [string | null | undefined, string | null | undefined][] = [[card.translation, other.translation], [card.translationEn, other.translationEn]];
  return pairs.some(([a, b]) => {
    if (!a?.trim() || !b?.trim()) return false;
    if (translationKey({ translation: a }) === translationKey({ translation: b })) return true;
    const words = meaningWords(b);
    return meaningWords(a).some((word) => words.some((other) => sameRoot(word, other)));
  });
}

const bareWord = (card: Pick<ReviewCard, 'word'>) => card.word.normalize('NFC').trim().toLocaleLowerCase('de');
const kindOf = (card: Pick<ReviewCard, 'partOfSpeech' | 'article'>) => card.partOfSpeech ?? (card.article ? 'noun' : null);

/**
 * Traductions fausses possibles d'une carte, de la plus vraisemblable à la moins : jamais une traduction proche (même sens,
 * mot en commun), ni celle du même mot allemand (homographe : « die Bank ») ; d'abord les mots de même nature (nom, verbe…),
 * puis, à nature égale, de même genre et du même module. En anglais, seulement des traductions dans la même langue que la
 * vraie (sinon la langue trahirait la réponse).
 */
export function speedDecoys(card: ReviewCard, pool: readonly ReviewCard[], english = false): ReviewCard[] {
  const word = bareWord(card);
  const kind = kindOf(card);
  const seen = new Set<string>();
  const safe = pool.filter((item) => {
    const key = translationKey(item);
    if (item.id === card.id || seen.has(key) || bareWord(item) === word || closeMeanings(card, item)) return false;
    if (english && Boolean(item.translationEn?.trim()) !== Boolean(card.translationEn?.trim())) return false;
    seen.add(key);
    return true;
  });
  const score = (item: ReviewCard) => {
    const sameKind = Boolean(kind) && kindOf(item) === kind;
    return (sameKind ? 4 : 0) + (sameKind && card.article && item.article === card.article ? 2 : 0)
      + (card.source?.moduleId && item.source?.moduleId === card.source.moduleId ? 1 : 0);
  };
  return [...safe].sort((a, b) => score(b) - score(a));
}

/** Contre-la-montre : part des paires justes (la moitié). */
export const SPEED_TRUTH = .5;

/**
 * Paire du contre-la-montre : la vraie traduction une fois sur deux, sinon une traduction fausse sûre et vraisemblable
 * (speedDecoys : tirée parmi les trois plus vraisemblables, sans reprendre la carte montrée juste avant) ; `cardId` :
 * carte dont la traduction est montrée (le serveur recalcule la bonne réponse à partir d'elle : une carte de la manche).
 */
export function speedPrompt(card: ReviewCard, pool: readonly ReviewCard[], random: () => number = Math.random,
  options: { previous?: string | null; english?: boolean } = {}): { translation: string; truth: boolean; cardId: string } {
  const decoys = speedDecoys(card, pool, options.english);
  if (!decoys.length || random() < SPEED_TRUTH) return { translation: card.translation, truth: true, cardId: card.id };
  const fresh = decoys.filter((item) => item.id !== options.previous);
  const top = (fresh.length ? fresh : decoys).slice(0, 3);
  const decoy = top[Math.min(top.length - 1, Math.floor(random() * top.length))];
  return { translation: decoy.translation, truth: false, cardId: decoy.id };
}

/** Jeu de « Mes cartes » → jeu noté du serveur (lot B). */
export const roundGameOf = { pairs: 'match', typing: 'typing', listening: 'listening', speed: 'speed' } as const;

// ---------------------------------------------------------------------------------------------------------------------
// Écrire le mot (EVO-068, refait à EVO-147)
// ---------------------------------------------------------------------------------------------------------------------

export type TypedVerdict = 'exact' | 'close' | 'wrong' | 'skipped';
/**
 * Écart d'une réponse presque juste (EVO-147), pour l'expliquer sans couleur : article oublié ou faux, majuscule d'un nom,
 * tréma oublié (a pour ä), ä ö ü ß écrits ae oe ue ss, faute de frappe, « sich » oublié d'un verbe réfléchi.
 */
export type TypedIssue = 'article-missing' | 'article-wrong' | 'case' | 'umlaut' | 'spelling' | 'typo' | 'reflexive';
export interface TypedResult {
  verdict: TypedVerdict; grade: CardGrade; note: string | null;
  /** EVO-147 : écart d'un presque juste (ou d'un article faux sur la face « genre »), null sinon. */
  issue: TypedIssue | null;
  /** Article écrit (der, die, das) et mot écrit sans lui, nettoyés. */
  article: string | null; written: string;
  /** Forme attendue visée, sans article (« Tschüss / Tschüs » : la plus proche de la réponse). */
  target: string;
}

/** Indice d'Écrire le mot (EVO-147, comme GameRules.TYPING_HINT_COST) : 5 points de moins sur le mot, 0 au moins. */
export const TYPING_HINT_COST = 5;
/** Points d'une carte manquée retrouvée à son retour (partie seule, comme GameRules.CARD_RECOVERED). */
export const CARD_RECOVERED = 5;
/** Mots qui se prêtent à Écrire le mot (comme GameContent.typable) : 32 caractères, quatre mots au plus par forme. */
export const TYPING_LENGTH = 32;
export const TYPING_WORDS = 4;

const ARTICLES = ['der', 'die', 'das'] as const;
const APOSTROPHES = /[’‘ʼ`´]/g;
/** Réponse comparable (comme GameRules.clean) : NFC, apostrophes droites, ponctuation finale retirée, espaces réduits. */
export const cleanTyped = (value: string) => value.normalize('NFC').replace(APOSTROPHES, '\'').trim().replace(/[.!?¡¿…]+$/u, '')
  .replace(/\s+/g, ' ').trim();
const fold = (value: string) => value.toLocaleLowerCase('de').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const bare = (value: string) => value.toLocaleLowerCase('de').replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss');
const REFLEXIVE = /^sich\s+/i;

/**
 * Mot qui se prête à Écrire le mot (EVO-147, comme GameContent.typable) : 32 caractères au plus, sans « … », chaque forme
 * (« Tschüss / Tschüs ») de quatre mots au plus et toutes du même nombre de mots (« gut / schlecht abschneiden » se lirait
 * mal). Une phrase à compléter ou une phrase entière se traduit de plusieurs façons : elle n'est pas proposée.
 */
export function typable(word: string | null | undefined): boolean {
  const text = (word ?? '').trim();
  if (!text || text.length > TYPING_LENGTH || text.includes('…') || text.includes('...')) return false;
  const counts = new Set<number>();
  for (const form of text.split(/\s*\/\s*/)) {
    const clean = form.trim();
    if (!clean) return false;
    counts.add(clean.split(/\s+/).length);
  }
  return counts.size === 1 && [...counts][0] <= TYPING_WORDS;
}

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

type WordMatch = { kind: 'exact' } | { kind: 'close'; issue: Extract<TypedIssue, 'case' | 'umlaut' | 'spelling' | 'typo' | 'reflexive'> } | { kind: 'wrong' };

/** Une forme attendue (comme GameRules.matchOne) : exacte ; presque pour la majuscule, le tréma, ae/oe/ue/ss, une faute de frappe. */
function matchOne(typed: string, target: string, caseMatters: boolean): WordMatch {
  if (typed === target) return { kind: 'exact' };
  if (typed.toLocaleLowerCase('de') === target.toLocaleLowerCase('de')) return caseMatters ? { kind: 'close', issue: 'case' } : { kind: 'exact' };
  if (fold(typed) === fold(target)) return { kind: 'close', issue: 'spelling' };
  if (bare(typed) === bare(target)) return { kind: 'close', issue: 'umlaut' };
  const allowed = target.length >= 9 ? 2 : target.length >= 4 ? 1 : 0;
  return allowed && editDistance(fold(typed), fold(target)) <= allowed ? { kind: 'close', issue: 'typo' } : { kind: 'wrong' };
}

/**
 * Mot écrit comparé à chaque forme attendue (comme GameRules.matchWord) ; un verbe réfléchi écrit sans « sich » est
 * presque juste. Renvoie aussi la forme visée : l'exacte, sinon la plus proche de la réponse.
 */
function matchWord(typed: string, expected: string, caseMatters: boolean): { match: WordMatch; target: string } {
  const forms = expected.split(/\s*\/\s*/).map(cleanTyped).filter(Boolean);
  let best: { match: WordMatch; target: string; distance: number } | null = null;
  for (const target of forms) {
    let match = matchOne(typed, target, caseMatters);
    if (match.kind === 'exact') return { match, target };
    const verb = target.replace(REFLEXIVE, '');
    if (match.kind === 'wrong' && verb !== target && verb && !REFLEXIVE.test(typed) && matchOne(typed, verb, caseMatters).kind !== 'wrong') {
      match = { kind: 'close', issue: 'reflexive' };
    }
    if (match.kind !== 'close') continue;
    const distance = editDistance(fold(typed), fold(target));
    if (!best || distance < best.distance) best = { match, target, distance };
  }
  return best ?? { match: { kind: 'wrong' }, target: forms[0] ?? cleanTyped(expected) };
}

/** Lettres allemandes et leur écriture sans clavier allemand (en minuscules : `digraphOf` lit aussi les majuscules). */
const UMLAUTS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
const digraphOf = (letter: string) => UMLAUTS[letter.toLocaleLowerCase('de')];
/** Lettres en liste, sans mot de liaison (« ä, ü ») : la note se traduit telle quelle. */
const listText = (items: readonly string[]) => items.join(', ');

/** Lettres allemandes du mot attendu qui manquent dans la réponse (ä écrit a ou ae, ß écrit ss), dans l'ordre du mot. */
function missingLetters(typed: string, target: string): string[] {
  const letters: string[] = [];
  for (const letter of target) if (digraphOf(letter) && !typed.includes(letter) && !letters.includes(letter.toLocaleLowerCase('de'))) letters.push(letter.toLocaleLowerCase('de'));
  return letters;
}

/** Ce qui a changé d'une faute de frappe : une lettre oubliée, en trop, à corriger, deux inversées, ou deux fautes. */
function typoNote(typed: string, target: string): string {
  const { expected, given } = typedMarks(target, typed);
  const missing = expected.filter((mark) => mark.wrong).reduce((sum, mark) => sum + mark.text.length, 0);
  const extra = given.filter((mark) => mark.wrong).reduce((sum, mark) => sum + mark.text.length, 0);
  if (editDistance(fold(typed), fold(target)) > 1) return 'Presque : deux petites fautes de frappe.';
  if (typed.length < target.length) return 'Presque : il manque une lettre.';
  if (typed.length > target.length) return 'Presque : une lettre en trop.';
  if (missing === 2 && extra === 2) return 'Presque : deux lettres inversées.';
  return 'Presque : une lettre à corriger.';
}

function issueNote(issue: WordMatch & { kind: 'close' }, typed: string, target: string): string {
  switch (issue.issue) {
    case 'case': return 'Un nom prend toujours une majuscule en allemand.';
    case 'umlaut': {
      const letters = missingLetters(typed, target);
      const dots = letters.filter((letter) => letter !== 'ß');
      if (!dots.length) return 'Attention aux lettres ä, ö, ü et ß.';
      return letters.includes('ß') ? `Il manque le tréma : ${listText(dots)}. Écrivez aussi ß plutôt que ss.` : `Il manque le tréma : ${listText(dots)}.`;
    }
    case 'spelling': {
      const letters = missingLetters(typed, target);
      if (!letters.length) return 'Attention aux lettres ä, ö, ü et ß.';
      return `Écrivez ${listText(letters)} plutôt que ${listText(letters.map((letter) => UMLAUTS[letter]))}.`;
    }
    case 'reflexive': return 'N’oubliez pas « sich » : c’est un verbe réfléchi.';
    default: return typoNote(typed, target);
  }
}

/**
 * Corrige une réponse écrite (même verdict que GameRules.typed, contracts/typing-tolerance.json). Pour un nom, l'article est
 * attendu : oublié ou faux → presque (« Difficile »), sauf sur la face « genre », qui l'exerce (faux, « À revoir »).
 * Majuscule d'un nom, tréma oublié, ä/ö/ü/ß écrits ae/oe/ue/ss, faute de frappe, « sich » oublié → presque (« Difficile »).
 * La note explique l'écart en une phrase (lisible sans couleur).
 */
export function checkTyped(card: Pick<ReviewCard, 'word' | 'article' | 'partOfSpeech' | 'facet'>, input: string): TypedResult {
  const typed = cleanTyped(input);
  const expected = cleanTyped(card.word.split(/\s*\/\s*/)[0] ?? card.word);
  if (!typed) return { verdict: 'skipped', grade: 'again', note: null, issue: null, article: null, written: '', target: expected };
  const noun = Boolean(card.article) || card.partOfSpeech === 'noun';
  let article: string | null = null;
  let written = typed;
  const first = typed.split(' ')[0].toLocaleLowerCase('de');
  if (card.article && (ARTICLES as readonly string[]).includes(first) && typed.includes(' ')) {
    article = first;
    written = typed.slice(typed.indexOf(' ') + 1).trim();
  }
  const { match, target } = matchWord(written, card.word, noun);
  const base = { article, written, target };
  if (match.kind === 'wrong') return { verdict: 'wrong', grade: 'again', note: null, issue: null, ...base };
  const gender = card.facet === 'gender';
  if (card.article && article === null) {
    return { verdict: gender ? 'wrong' : 'close', grade: gender ? 'again' : 'hard', note: `N’oubliez pas l’article : ${card.article}.`, issue: 'article-missing', ...base };
  }
  if (card.article && article !== card.article) {
    return { verdict: gender ? 'wrong' : 'close', grade: gender ? 'again' : 'hard', note: `L’article est ${card.article}, pas ${article}.`, issue: 'article-wrong', ...base };
  }
  if (match.kind === 'close') return { verdict: 'close', grade: 'hard', note: issueNote(match, written, target), issue: match.issue, ...base };
  return { verdict: 'exact', grade: 'good', note: null, issue: null, ...base };
}

/** Points d'une réponse (comme GameRules.cardTurns) : 10 exact, 5 presque, 0 faux ; indice −5 ; retour retrouvé 5 ; 0 au moins. */
export function typingPoints(verdict: TypedVerdict, hint: boolean, back: boolean): number {
  const right = verdict === 'exact' || verdict === 'close';
  const base = back ? (right ? CARD_RECOVERED : 0) : verdict === 'exact' ? 10 : verdict === 'close' ? 5 : 0;
  return Math.max(0, base - (hint && base > 0 ? TYPING_HINT_COST : 0));
}

// Écart lettre à lettre (EVO-147) : lettres à corriger de la bonne réponse et de la réponse écrite, comme au stylo.

/** Morceau d'un mot : lettres justes, ou à corriger (oubliées, en trop, changées). */
export interface TypedMark { text: string; wrong: boolean }

const plainLetter = (letter: string) => ({ ä: 'a', ö: 'o', ü: 'u', ß: 's' } as Record<string, string>)[letter.toLocaleLowerCase('de')] ?? letter.toLocaleLowerCase('de');

function marksOf(text: string, wrong: boolean[]): TypedMark[] {
  const marks: TypedMark[] = [];
  [...text].forEach((letter, index) => {
    const last = marks[marks.length - 1];
    if (last && last.wrong === wrong[index]) last.text += letter;
    else marks.push({ text: letter, wrong: wrong[index] });
  });
  return marks;
}

/**
 * Alignement de la bonne réponse et de la réponse écrite (distance pondérée : majuscule et tréma comptent peu, ae pour ä
 * se lit comme une seule lettre) : `expected` marque les lettres de la bonne réponse à corriger (oubliées ou changées),
 * `given` celles de la réponse écrite (en trop ou changées).
 */
export function typedMarks(expectedText: string, typedText: string): { expected: TypedMark[]; given: TypedMark[] } {
  const e = [...expectedText];
  const t = [...typedText];
  const n = e.length;
  const m = t.length;
  const cost = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(Infinity));
  const move = Array.from({ length: n + 1 }, () => new Array<string>(m + 1).fill(''));
  cost[0][0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const here = cost[i][j];
      if (here === Infinity) continue;
      const relax = (a: number, b: number, value: number, kind: string) => {
        if (a <= n && b <= m && here + value < cost[a][b]) { cost[a][b] = here + value; move[a][b] = kind; }
      };
      if (i < n && j < m) {
        const same = e[i] === t[j] ? 0 : e[i].toLocaleLowerCase('de') === t[j].toLocaleLowerCase('de') ? .3 : plainLetter(e[i]) === plainLetter(t[j]) ? .5 : 1;
        relax(i + 1, j + 1, same, same === 0 ? 'same' : 'swap');
      }
      if (i < n) relax(i + 1, j, 1, 'missing');
      if (j < m) relax(i, j + 1, 1, 'extra');
      const digraph = digraphOf(e[i] ?? '');
      if (i < n && j + 1 < m && digraph && (t[j] + t[j + 1]).toLocaleLowerCase('de') === digraph.toLocaleLowerCase('de')) relax(i + 1, j + 2, .5, 'digraph');
      if (i + 1 < n && j + 1 < m && e[i] === t[j + 1] && e[i + 1] === t[j] && e[i] !== e[i + 1]) relax(i + 2, j + 2, 1, 'turn');
    }
  }
  const wrongE = new Array<boolean>(n).fill(false);
  const wrongT = new Array<boolean>(m).fill(false);
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const kind = move[i][j];
    if (kind === 'same') { i--; j--; } else if (kind === 'swap') { i--; j--; wrongE[i] = true; wrongT[j] = true; } else if (kind === 'missing') { i--; wrongE[i] = true; } else if (kind === 'extra') { j--; wrongT[j] = true; } else if (kind === 'digraph') { i--; j -= 2; wrongE[i] = true; wrongT[j] = true; wrongT[j + 1] = true; } else if (kind === 'turn') { i -= 2; j -= 2; wrongE[i] = wrongE[i + 1] = true; wrongT[j] = wrongT[j + 1] = true; } else break;
  }
  return { expected: marksOf(expectedText, wrongE), given: marksOf(typedText, wrongT) };
}

// Indice (EVO-147) : première lettre et nombre de lettres de chaque mot, l'article jamais.

/** Case de l'indice : lettre montrée (la première), lettre cachée, espace entre deux mots ou signe (’ - ?) laissé visible. */
export type HintSlot = { kind: 'shown'; text: string } | { kind: 'hidden' } | { kind: 'space' } | { kind: 'sign'; text: string };

export function typingHint(card: Pick<ReviewCard, 'word'>): { slots: HintSlot[]; first: string; letters: number[] } {
  const target = cleanTyped(card.word.split(/\s*\/\s*/)[0] ?? card.word);
  const slots: HintSlot[] = [];
  const letters: number[] = [];
  let count = 0;
  let first = '';
  for (const letter of target) {
    if (/\s/.test(letter)) {
      if (count) letters.push(count);
      count = 0;
      slots.push({ kind: 'space' });
    } else if (/\p{L}/u.test(letter)) {
      if (!first) { first = letter; slots.push({ kind: 'shown', text: letter }); } else slots.push({ kind: 'hidden' });
      count += 1;
    } else slots.push({ kind: 'sign', text: letter });
  }
  if (count) letters.push(count);
  return { slots, first, letters };
}

/** Indice en toutes lettres (lecteur d'écran, et sous les cases) : « Commence par M · 7 lettres », « Commence par G · 2 mots : 5 + 6 lettres ». */
export function typingHintText(hint: ReturnType<typeof typingHint>): string {
  const total = hint.letters.reduce((sum, value) => sum + value, 0);
  if (hint.letters.length > 1) return `Commence par ${hint.first} · ${hint.letters.length} mots : ${hint.letters.join(' + ')} lettres`;
  return `Commence par ${hint.first} · ${total} lettre${total > 1 ? 's' : ''}`;
}
