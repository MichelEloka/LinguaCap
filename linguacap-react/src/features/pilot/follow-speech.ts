/**
 * Vérification de la parole de l'élève dans l'écoute suivie : une lettre de l'alphabet prononcée, une réplique répétée.
 * Les textes comparés sont les alternatives renvoyées par la reconnaissance vocale du navigateur (de-DE, jusqu'à cinq,
 * casse et ponctuation variables). Simple repère pour l'élève : rien n'est envoyé au serveur ni noté. Une réplique se
 * compare avec la tolérance de la parole des répétitions notées (`speech-match.ts` : sons, composés, hésitations).
 *
 * Module pur, sans dépendance au navigateur.
 */
import { spokenParts, type SpokenStatus } from '../speech/speech-match';

/**
 * Noms allemands des lettres, tels que la reconnaissance les écrit (minuscules, mots séparés par une espace).
 * Retenus : la lettre seule, son nom et ses graphies courantes (« zett », « jott », voyelle doublée « ee » que la
 * reconnaissance écrit pour une voyelle longue), et les mots qui se prononcent
 * exactement comme le nom : Zeh (C), Geh (G), Jod (J), Kuh (Q), er (R), es (S), Tee (T), weh (W). « äh », « öh », « üh »
 * sont la graphie qu'utilise la reconnaissance pour un Ä, Ö, Ü isolé. Écartés : « See » pour C ou Z (c'est le « cé »
 * français, la prononciation à corriger) et « Ehe » pour E (deux syllabes).
 */
const LETTER_NAMES: Record<string, string[]> = {
  A: ['a', 'ah', 'aa'],
  B: ['b', 'be', 'beh', 'bee'],
  C: ['c', 'ce', 'ze', 'zeh', 'tse'],
  D: ['d', 'de', 'deh', 'dee'],
  E: ['e', 'eh', 'ee'],
  F: ['f', 'ef', 'eff'],
  G: ['g', 'ge', 'geh', 'gee'],
  H: ['h', 'ha', 'hah', 'haa'],
  I: ['i', 'ih', 'ie'],
  J: ['j', 'jot', 'jott', 'yot', 'jod'],
  K: ['k', 'ka', 'kah', 'kaa'],
  L: ['l', 'el', 'ell'],
  M: ['m', 'em', 'emm'],
  N: ['n', 'en', 'enn'],
  O: ['o', 'oh', 'oo'],
  P: ['p', 'pe', 'peh', 'pee'],
  Q: ['q', 'qu', 'ku', 'kuh'],
  R: ['r', 'er', 'err', 'ehr'],
  S: ['s', 'es', 'ess'],
  T: ['t', 'te', 'teh', 'tee'],
  U: ['u', 'uh', 'uu'],
  V: ['v', 'vau', 'fau', 'fao'],
  W: ['w', 'we', 'weh', 'wee'],
  X: ['x', 'ix', 'iks', 'icks'],
  Y: ['y', 'ypsilon', 'üpsilon'],
  Z: ['z', 'zet', 'zett', 'tset', 'tsett'],
  Ä: ['ä', 'äh', 'ae', 'a umlaut'],
  Ö: ['ö', 'öh', 'oe', 'o umlaut'],
  Ü: ['ü', 'üh', 'ue', 'u umlaut'],
  ß: ['ß', 'eszett', 'esszett', 'es zett', 'scharfes s', 'scharfes es'],
};

const NAMES = new Map(Object.entries(LETTER_NAMES).flatMap(([letter, names]) => names.map((name) => [name, letter] as const)));
const LONGEST_NAME = Math.max(...[...NAMES.keys()].map((name) => name.split(' ').length));

/** Une lettre seule, quelle que soit sa casse. */
const LETTER = /^[a-zäöüßẞ]$/iu;
/** Mot tout en capitales : sigle ou nom épelé (« ABC », « LINA »). */
const CAPITALS = /^[A-ZÄÖÜẞ][A-ZÄÖÜẞß]+$/u;

const upper = (letter: string) => (letter === 'ß' || letter === 'ẞ' ? 'ß' : letter.toLocaleUpperCase('de'));
/** Mots d'un texte reconnu, sans ponctuation ni trait d'union (« A-Umlaut » donne « A Umlaut »). */
const wordsOf = (text: string) => text.normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Lettres épelées dans une transcription, dans l'ordre : noms de lettres (le plus long d'abord, « es zett » est ß et non
 * S puis Z) et sigles en capitales (« ABC »). Les autres mots (« äh », « Buchstabe », « wie Berta ») sont ignorés.
 */
function spokenLetters(transcript: string): string[] {
  const words = wordsOf(transcript);
  const letters: string[] = [];
  for (let index = 0; index < words.length;) {
    let size = Math.min(LONGEST_NAME, words.length - index);
    while (size > 0 && !NAMES.has(words.slice(index, index + size).join(' ').toLocaleLowerCase('de'))) size--;
    if (size > 0) {
      letters.push(NAMES.get(words.slice(index, index + size).join(' ').toLocaleLowerCase('de'))!);
      index += size;
      continue;
    }
    if (CAPITALS.test(words[index]) && words[index].length <= 6) letters.push(...[...words[index]].map(upper));
    index++;
  }
  return letters;
}

/** Vrai si l'une des alternatives reconnues contient la lettre attendue (A à Z, Ä, Ö, Ü, ß), seule ou parmi d'autres mots. */
export function letterHeard(letter: string, transcripts: string[]): boolean {
  const wanted = upper(letter.trim());
  return transcripts.some((transcript) => spokenLetters(transcript).includes(wanted));
}

/** Morceaux d'une épellation : séparés par des espaces, virgules, points ou tirets. */
const spellingTokens = (text: string) => text.normalize('NFC').split(/[\s,;.·/–—-]+/u).filter(Boolean);

/**
 * Lettres d'un texte d'épellation (« L – I – N – A », « A, B, C », « LINA ») en capitales, sinon [] : chaque morceau
 * doit être une lettre seule ou un mot tout en capitales (lu comme épelé). « A – Doppel-N – A » n'est pas reconnu.
 */
export function lettersOf(text: string): string[] {
  const tokens = spellingTokens(text);
  if (!tokens.length || !tokens.every((token) => LETTER.test(token) || CAPITALS.test(token))) return [];
  return tokens.flatMap((token) => [...token].map(upper));
}

// ---------------------------------------------------------------------------------------------------------------------
// Répétition d'une réplique
// ---------------------------------------------------------------------------------------------------------------------

export interface LineCheck {
  /** Part de la phrase modèle bien dite (score de la parole, ou lettres épelées retrouvées), de 0 à 1. */
  score: number;
  passed: boolean;
  /** Phrase modèle découpée (espaces conservées) : `status` null pour un morceau sans lettre ni chiffre. */
  words: { part: string; status: SpokenStatus | null }[];
}

/** Lettres épelées retrouvées, chacune au plus une fois. */
function matchLetters(expected: string[], heard: string[]): (SpokenStatus | null)[] {
  const left: (string | null)[] = [...heard];
  return expected.map((letter) => {
    if (!letter) return null;
    const at = left.indexOf(letter);
    if (at < 0) return 'missed';
    left[at] = null;
    return 'ok';
  });
}

/**
 * Répétition d'une réplique, avec la tolérance de la parole des répétitions notées (meilleure alternative reconnue ; à
 * égalité, la première). Une réplique qui épelle (« L – I – N – A ») se compare lettre à lettre, noms de lettres
 * compris (« el i en a »).
 */
export function checkLine(target: string, transcripts: string[], threshold = 0.66): LineCheck {
  const tokens = spellingTokens(target);
  const spelled = tokens.length > 0 && tokens.every((token) => LETTER.test(token));
  if (!spelled) {
    const { parts, score } = spokenParts(target, transcripts);
    const counted = parts.some((part) => part.status !== null);
    return { score: score / 100, passed: counted && score / 100 >= threshold, words: parts };
  }
  const parts = target.split(/(\p{L})/u).filter(Boolean);
  const keys = parts.map((part) => (LETTER.test(part) ? upper(part) : ''));
  const counted = keys.filter(Boolean).length;
  let best: { score: number; found: (SpokenStatus | null)[] } | null = null;
  for (const transcript of transcripts.length ? transcripts : ['']) {
    const found = matchLetters(keys, spokenLetters(transcript));
    const score = counted ? found.filter((value) => value === 'ok').length / counted : 0;
    if (!best || score > best.score) best = { score, found };
  }
  const { score, found } = best!;
  return { score, passed: counted > 0 && score >= threshold, words: parts.map((part, index) => ({ part, status: found[index] })) };
}
