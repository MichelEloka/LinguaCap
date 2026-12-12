/**
 * Vérification de la parole de l'élève dans l'écoute suivie : une lettre de l'alphabet prononcée, une réplique répétée.
 * Les textes comparés sont les alternatives renvoyées par la reconnaissance vocale du navigateur (de-DE, jusqu'à cinq,
 * casse et ponctuation variables). Simple repère pour l'élève : rien n'est envoyé au serveur ni noté.
 *
 * Module pur, sans dépendance au navigateur.
 */

/**
 * Noms allemands des lettres, tels que la reconnaissance les écrit (minuscules, mots séparés par une espace).
 * Retenus : la lettre seule, son nom et ses graphies courantes (« zett », « jott »), et les mots qui se prononcent
 * exactement comme le nom : Zeh (C), Geh (G), Jod (J), Kuh (Q), er (R), es (S), Tee (T), weh (W). « äh », « öh », « üh »
 * sont la graphie qu'utilise la reconnaissance pour un Ä, Ö, Ü isolé. Écartés : « See » pour C ou Z (c'est le « cé »
 * français, la prononciation à corriger) et « Ehe » pour E (deux syllabes).
 */
const LETTER_NAMES: Record<string, string[]> = {
  A: ['a', 'ah'],
  B: ['b', 'be', 'beh'],
  C: ['c', 'ce', 'ze', 'zeh', 'tse'],
  D: ['d', 'de', 'deh'],
  E: ['e', 'eh'],
  F: ['f', 'ef', 'eff'],
  G: ['g', 'ge', 'geh'],
  H: ['h', 'ha', 'hah'],
  I: ['i', 'ih'],
  J: ['j', 'jot', 'jott', 'yot', 'jod'],
  K: ['k', 'ka', 'kah'],
  L: ['l', 'el', 'ell'],
  M: ['m', 'em', 'emm'],
  N: ['n', 'en', 'enn'],
  O: ['o', 'oh'],
  P: ['p', 'pe', 'peh'],
  Q: ['q', 'qu', 'ku', 'kuh'],
  R: ['r', 'er', 'err'],
  S: ['s', 'es', 'ess'],
  T: ['t', 'te', 'teh', 'tee'],
  U: ['u', 'uh'],
  V: ['v', 'vau', 'fau', 'fao'],
  W: ['w', 'we', 'weh', 'wee'],
  X: ['x', 'ix', 'iks'],
  Y: ['y', 'ypsilon', 'üpsilon'],
  Z: ['z', 'zet', 'zett', 'tset'],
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

const UNITS = ['null', 'eins', 'zwei', 'drei', 'vier', 'fuenf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwoelf',
  'dreizehn', 'vierzehn', 'fuenfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
const TENS = ['', '', 'zwanzig', 'dreissig', 'vierzig', 'fuenfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig'];
/** Nombres en lettres (graphie repliée) → chiffres : 0 à 99, hundert, tausend, « zwo ». */
const NUMBERS = new Map<string, string>([['zwo', '2'], ['hundert', '100'], ['einhundert', '100'], ['tausend', '1000'], ['eintausend', '1000']]);
UNITS.forEach((word, value) => NUMBERS.set(word, String(value)));
for (let ten = 2; ten < TENS.length; ten++) {
  NUMBERS.set(TENS[ten], String(ten * 10));
  for (let unit = 1; unit < 10; unit++) NUMBERS.set(`${unit === 1 ? 'ein' : UNITS[unit]}und${TENS[ten]}`, String(ten * 10 + unit));
}
/** « 1 » se dit aussi « ein », « eine »… (« 1 Uhr », « eine Stunde ») : ces mots valent le chiffre. */
const ONE = new Set(['ein', 'eine', 'einen', 'einem', 'einer', 'eines']);

/**
 * Forme repliée d'un mot : minuscules, sans ponctuation ni apostrophe ni trait d'union, ä/ö/ü/ß écrits ae/oe/ue/ss,
 * nombre en chiffres (« 14 » et « vierzehn » donnent « 14 »). Vide pour un morceau sans lettre ni chiffre (« – »).
 */
function wordKey(word: string): string {
  const key = word.normalize('NFC').toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  if (/^\d+$/.test(key)) return String(Number(key));
  return NUMBERS.get(key) ?? key;
}

const same = (expected: string, heard: string) =>
  expected === heard || (expected === '1' && ONE.has(heard)) || (heard === '1' && ONE.has(expected));

/**
 * Une lettre d'écart (remplacée, ajoutée ou retirée) entre deux mots d'au moins 7 lettres : variantes d'orthographe que
 * la reconnaissance choisit à sa façon (« Tschüs » et « tschüss »). Jamais pour les nombres ni les mots courts.
 */
function close(expected: string, heard: string): boolean {
  if (expected.length < 7 || Math.abs(expected.length - heard.length) > 1 || !/^\p{L}+$/u.test(expected + heard)) return false;
  let index = 0;
  while (index < expected.length && expected[index] === heard[index]) index++;
  return expected.slice(index + (expected.length >= heard.length ? 1 : 0)) === heard.slice(index + (heard.length >= expected.length ? 1 : 0));
}

/** Mots attendus retrouvés parmi les mots entendus, chacun au plus une fois (égalité d'abord, puis variantes proches). */
function matchWords(expected: string[], heard: string[], tolerant: boolean): (boolean | null)[] {
  const left: (string | null)[] = [...heard];
  const found: (boolean | null)[] = expected.map((key) => (key ? false : null));
  const pass = (test: (expected: string, heard: string) => boolean) => expected.forEach((key, index) => {
    if (found[index] !== false) return;
    const at = left.findIndex((word) => word !== null && test(key, word));
    if (at >= 0) { left[at] = null; found[index] = true; }
  });
  pass(same);
  if (tolerant) pass(close);
  return found;
}

export interface LineCheck {
  /** Part des mots (ou des lettres épelées) de la phrase modèle retrouvés, de 0 à 1. */
  score: number;
  passed: boolean;
  /** Phrase modèle découpée (espaces conservées) : `heard` null pour un morceau sans lettre ni chiffre. */
  words: { part: string; heard: boolean | null }[];
}

/**
 * Répétition d'une réplique : part des mots de la phrase modèle retrouvés dans la meilleure alternative reconnue (à
 * égalité, la première : la plus probable). Les mots en trop et l'ordre ne comptent pas. Une réplique qui épelle
 * (« L – I – N – A ») se compare lettre à lettre, noms de lettres compris (« el i en a »).
 */
export function checkLine(target: string, transcripts: string[], threshold = 0.66): LineCheck {
  const tokens = spellingTokens(target);
  const spelled = tokens.length > 0 && tokens.every((token) => LETTER.test(token));
  const parts = (spelled ? target.split(/(\p{L})/u) : target.split(/(\s+)/)).filter(Boolean);
  const keys = parts.map((part) => (spelled ? (LETTER.test(part) ? upper(part) : '') : wordKey(part)));
  const counted = keys.filter(Boolean).length;
  let best: { score: number; found: (boolean | null)[] } | null = null;
  for (const transcript of transcripts.length ? transcripts : ['']) {
    const heard = spelled ? spokenLetters(transcript) : transcript.split(/\s+/).map(wordKey).filter(Boolean);
    const found = matchWords(keys, heard, !spelled);
    const score = counted ? found.filter((value) => value === true).length / counted : 0;
    if (!best || score > best.score) best = { score, found };
  }
  const { score, found } = best!;
  return { score, passed: counted > 0 && score >= threshold, words: parts.map((part, index) => ({ part, heard: found[index] })) };
}
