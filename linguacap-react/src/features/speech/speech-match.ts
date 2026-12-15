/**
 * Comparaison tolérante d'une phrase dite au micro avec la phrase modèle : mêmes règles que le serveur
 * (`SpeechMatch.java`, appelé par `AnswerRules.speak`), vérifiées sur les mêmes cas (`contracts/speech-scoring.json`).
 *
 * La reconnaissance vocale écrit ce qu'elle croit entendre : un mot à peine mal prononcé devient un mot voisin
 * (« macken » pour « machen »), un homophone (« seit » pour « seid »), un composé coupé (« Kopf schmerzen »). L'élève
 * hésite, se reprend, bégaie. Rien de tout cela ne doit compter comme une faute entière :
 * - même son (graphie phonétique simplifiée de l'allemand) ou même graphie (ae/oe/ue/ss) : juste ;
 * - mot presque juste (une lettre d'écart, deux dès 8 lettres, trois dès 12) : 0,2 ;
 * - mot approché (au plus 40 % des lettres à corriger, une lettre pour un mot de trois lettres au plus) : 0,5 ;
 * - mot faux ou manquant : 1 ; deux nombres différents sont toujours faux ;
 * - mots dits avant ou après la phrase, bégaiement et faux départ (« Kopf… Kopfschmerzen ») : gratuits ;
 * - mot ajouté au milieu : 0,5 ; « äh », « ähm », « hm » sont ignorés.
 * Score = 100 × (1 − coût / mots attendus), le meilleur sur les transcriptions × les réponses acceptées.
 *
 * Module pur, sans dépendance au navigateur. Coûts en dixièmes (entiers) pour que les deux langages calculent pareil.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Nombres (copie de NumberWords.java) : « 21 », « einundzwanzig » → einundzwanzig ; 100 → hundert
// ---------------------------------------------------------------------------------------------------------------------

const UNITS = ['', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun'];
const TEENS = ['zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
const TENS = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig'];
const PREFIXES: Record<string, number> = { ein: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9 };

function belowHundredWords(value: number): string {
  if (value < 10) return UNITS[value];
  if (value < 20) return TEENS[value - 10];
  const unit = value % 10;
  return unit === 0 ? TENS[Math.floor(value / 10)] : `${unit === 1 ? 'ein' : UNITS[unit]}und${TENS[Math.floor(value / 10)]}`;
}

/** Forme canonique en lettres (0 à 9 999). */
export function numberWords(value: number): string {
  if (value === 0) return 'null';
  const thousands = Math.floor(value / 1000);
  const hundreds = Math.floor(value / 100) % 10;
  const rest = value % 100;
  let text = '';
  if (thousands > 0) text += `${thousands === 1 ? '' : UNITS[thousands]}tausend`;
  if (hundreds > 0) text += `${hundreds === 1 ? '' : UNITS[hundreds]}hundert`;
  if (rest > 0) text += belowHundredWords(rest);
  return text;
}

function belowHundred(word: string): number | null {
  for (let unit = 1; unit < UNITS.length; unit++) if (UNITS[unit] === word) return unit;
  for (let teen = 0; teen < TEENS.length; teen++) if (TEENS[teen] === word) return 10 + teen;
  for (let ten = 2; ten < TENS.length; ten++) if (TENS[ten] === word) return ten * 10;
  const and = word.indexOf('und');
  if (and <= 0) return null;
  const unit = PREFIXES[word.slice(0, and)];
  const tens = word.slice(and + 3);
  for (let ten = 2; ten < TENS.length; ten++) if (TENS[ten] === tens && unit !== undefined) return ten * 10 + unit;
  return null;
}
const multiplier = (prefix: string) => (prefix === '' ? 1 : PREFIXES[prefix] ?? null);
const withoutAnd = (tail: string) => (tail.startsWith('und') && tail.length > 3 ? tail.slice(3) : tail);
function belowThousand(word: string): number | null {
  const index = word.indexOf('hundert');
  if (index < 0) return belowHundred(word);
  const factor = multiplier(word.slice(0, index));
  const tail = withoutAnd(word.slice(index + 'hundert'.length));
  const rest = tail === '' ? 0 : belowHundred(tail);
  return factor === null || rest === null ? null : factor * 100 + rest;
}

/** Valeur d'un mot-nombre en minuscules (« einhundertzwei », « null »), ou null. */
export function parseNumber(word: string): number | null {
  if (!word || word.length > 60) return null;
  if (word === 'null') return 0;
  const index = word.indexOf('tausend');
  if (index < 0) return belowThousand(word);
  const factor = multiplier(word.slice(0, index));
  const tail = withoutAnd(word.slice(index + 'tausend'.length));
  const rest = tail === '' ? 0 : belowThousand(tail);
  return factor === null || rest === null ? null : factor * 1000 + rest;
}

// ---------------------------------------------------------------------------------------------------------------------
// Mots (copie de AnswerRules.tokens) : NFC, guillemets retirés, ponctuation coupée, minuscules, nombres en lettres
// ---------------------------------------------------------------------------------------------------------------------

const QUOTES = /["„“”«»‹›‚‘’'`´]/g;
const SEPARATORS = /[\s.,;:!?¿¡()[\]…–—/]+/;

function canonical(lower: string): string {
  if (/^\d{1,4}$/.test(lower)) return numberWords(Number(lower));
  const value = parseNumber(lower);
  return value === null ? lower : numberWords(value);
}

/** Mots normalisés d'un texte, dans l'ordre. */
export function speechTokens(text: string): string[] {
  if (!text) return [];
  const cleaned = text.normalize('NFC').replace(/\s/g, ' ').replace(QUOTES, '')
    .replace(/(^|[^\d.])(\d{1,3})\.(\d{3})(?![\d.])/g, '$1$2$3');
  return cleaned.split(SEPARATORS)
    .map((word) => word.replace(/^-+|-+$/g, ''))
    .filter(Boolean)
    .map((word) => canonical(word.toLocaleLowerCase('de-DE')));
}

// ---------------------------------------------------------------------------------------------------------------------
// Comparaison de deux mots
// ---------------------------------------------------------------------------------------------------------------------

/** Coûts en dixièmes. */
export const SPOKEN_COST = { ok: 0, close: 2, near: 5, wrong: 10, missing: 10, extra: 5 } as const;

/** Hésitations que la reconnaissance écrit parfois : ignorées si la phrase modèle ne les contient pas. */
const FILLERS = new Set(['äh', 'ähm', 'äähm', 'ähh', 'öh', 'öhm', 'ehm', 'hm', 'hmm', 'hmmm', 'mhm', 'mm', 'uhm']);
const ONE_FORMS = new Set(['ein', 'eine', 'einen', 'einem', 'einer', 'eines']);

const translit = (word: string) => word.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
/** Lettres seules, accents étrangers repliés (« Café » → cafe), umlauts gardés. */
const plain = (word: string) => word.replace(/[éèêë]/g, 'e').replace(/[àâá]/g, 'a').replace(/[ôó]/g, 'o').replace(/[îïí]/g, 'i')
  .replace(/[ûú]/g, 'u').replace(/ç/g, 's').replace(/ñ/g, 'n').replace(/[^a-zäöüß]/g, '');

/**
 * Graphie phonétique simplifiée d'un mot allemand en minuscules : deux mots qui se prononcent pareil donnent la même
 * forme (seid/seit, Mann/man, Meer/mehr, Tag/Tak). Majuscules : sons notés d'une lettre (C tch, S ch, X ich/ach, O eu,
 * A ei, U au).
 */
export function soundOf(word: string): string {
  let sound = plain(word)
    .replace(/tsch/g, 'C').replace(/sch/g, 'S').replace(/chs/g, 'ks').replace(/ch/g, 'X')
    .replace(/ck/g, 'k').replace(/qu/g, 'kv').replace(/ph/g, 'f').replace(/th/g, 't').replace(/dt/g, 't')
    .replace(/tz/g, 'ts').replace(/z/g, 'ts').replace(/x/g, 'ks').replace(/ß/g, 's')
    .replace(/äu|eu/g, 'O').replace(/ei|ai|ey|ay/g, 'A').replace(/au/g, 'U').replace(/ie/g, 'i')
    .replace(/ä/g, 'e').replace(/^y(?=[aeiouöü])/, 'j').replace(/y/g, 'ü')
    .replace(/v/g, 'f').replace(/w/g, 'v').replace(/c/g, 'k');
  sound = sound.slice(0, 1) + sound.slice(1).replace(/h/g, '');
  sound = sound.replace(/^s(?=[pt])/, 'S').replace(/(.)\1+/g, '$1');
  if (sound.endsWith('ig')) sound = `${sound.slice(0, -2)}iX`;
  else if (/[bdg]$/.test(sound)) sound = sound.slice(0, -1) + ({ b: 'p', d: 't', g: 'k' } as Record<string, string>)[sound.slice(-1)];
  if (sound.length >= 4 && sound.endsWith('er')) sound = `${sound.slice(0, -2)}a`;
  return sound;
}

function distance(first: string, second: string): number {
  let previous = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let row = 1; row <= first.length; row++) {
    const current = [row];
    for (let column = 1; column <= second.length; column++) {
      current[column] = Math.min(previous[column - 1] + (first[row - 1] === second[column - 1] ? 0 : 1), previous[column] + 1, current[column - 1] + 1);
    }
    previous = current;
  }
  return previous[second.length];
}

/** Coût (dixièmes) d'un mot entendu à la place d'un mot attendu, tous deux normalisés. */
export function spokenCost(expected: string, heard: string): number {
  if (expected === heard || translit(expected) === translit(heard)) return SPOKEN_COST.ok;
  if ((expected === 'eins' && ONE_FORMS.has(heard)) || (heard === 'eins' && ONE_FORMS.has(expected))) return SPOKEN_COST.ok;
  if (parseNumber(expected) !== null && parseNumber(heard) !== null) return SPOKEN_COST.wrong;
  const writtenExpected = plain(translit(expected));
  const writtenHeard = plain(translit(heard));
  if (writtenExpected === writtenHeard) return SPOKEN_COST.ok;
  const soundExpected = soundOf(expected);
  const soundHeard = soundOf(heard);
  if (soundExpected === soundHeard) return SPOKEN_COST.ok;
  const writtenGap = distance(writtenExpected, writtenHeard);
  const writtenSize = Math.max(writtenExpected.length, writtenHeard.length);
  const soundGap = distance(soundExpected, soundHeard);
  const soundSize = Math.max(soundExpected.length, soundHeard.length);
  // Écart relatif le plus petit des deux (à égalité, l'écrit).
  const bySound = soundGap * writtenSize < writtenGap * soundSize;
  const gap = bySound ? soundGap : writtenGap;
  const size = bySound ? soundSize : writtenSize;
  if (size <= 3) return gap <= 1 ? SPOKEN_COST.near : SPOKEN_COST.wrong;
  if (gap <= (size >= 12 ? 3 : size >= 8 ? 2 : 1)) return SPOKEN_COST.close;
  if (gap * 10 <= size * 4) return SPOKEN_COST.near;
  return SPOKEN_COST.wrong;
}

// ---------------------------------------------------------------------------------------------------------------------
// Alignement d'une phrase
// ---------------------------------------------------------------------------------------------------------------------

/** État d'un mot attendu : juste, presque juste, approché, manqué (faux ou absent). */
export type SpokenStatus = 'ok' | 'close' | 'near' | 'missed';

const statusOf = (cost: number): SpokenStatus =>
  cost === SPOKEN_COST.ok ? 'ok' : cost <= SPOKEN_COST.close ? 'close' : cost <= SPOKEN_COST.near ? 'near' : 'missed';

/** Mots entendus sans les hésitations (gardées si la phrase modèle les contient). */
function heardTokens(expected: string[], heard: string[]) {
  return heard.filter((word) => !FILLERS.has(word) || expected.includes(word));
}

/**
 * Mot ajouté entre deux mots de la phrase : gratuit s'il répète le mot entendu juste avant ou juste après, ou si le
 * mot suivant le prolonge (faux départ « Kopf… Kopfschmerzen ») ; 0,5 sinon.
 */
function extraCost(heard: string[], index: number): number {
  const word = heard[index];
  const before = index > 0 ? heard[index - 1] : null;
  const after = index + 1 < heard.length ? heard[index + 1] : null;
  if (before !== null && (before === word || soundOf(before) === soundOf(word))) return SPOKEN_COST.ok;
  if (after !== null && (after === word || soundOf(after) === soundOf(word) || (word.length >= 2 && after.startsWith(word)))) return SPOKEN_COST.ok;
  return SPOKEN_COST.extra;
}

export interface SpokenAlignment {
  /** Coût total en dixièmes. */
  cost: number;
  /** Score de 0 à 100. */
  score: number;
  /** État de chaque mot attendu. */
  statuses: SpokenStatus[];
}

/** Score d'un coût (dixièmes) pour `count` mots attendus. */
export function spokenScore(cost: number, count: number): number {
  return count === 0 ? 100 : Math.max(0, Math.round(100 - (10 * cost) / count));
}

/**
 * Alignement des mots attendus et entendus (normalisés) : les mots dits avant ou après la phrase sont gratuits ; un mot
 * entendu peut couvrir deux mots attendus (« zuhause » pour « zu Hause ») et deux mots entendus un mot attendu
 * (« Kopf schmerzen »), si l'assemblage est juste ou presque juste.
 */
export function alignSpoken(expected: string[], heardWords: string[]): SpokenAlignment {
  const heard = heardTokens(expected, heardWords);
  const rows = expected.length;
  const columns = heard.length;
  const cost: number[][] = Array.from({ length: rows + 1 }, () => Array.from({ length: columns + 1 }, () => 0));
  // move : 1 mot apparié, 2 manquant, 3 ajouté, 4 deux entendus pour un attendu, 5 un entendu pour deux attendus.
  const move: number[][] = Array.from({ length: rows + 1 }, () => Array.from({ length: columns + 1 }, () => 0));
  const step: number[][] = Array.from({ length: rows + 1 }, () => Array.from({ length: columns + 1 }, () => 0));
  for (let row = 1; row <= rows; row++) { cost[row][0] = cost[row - 1][0] + SPOKEN_COST.missing; move[row][0] = 2; step[row][0] = SPOKEN_COST.missing; }
  for (let row = 1; row <= rows; row++) {
    for (let column = 1; column <= columns; column++) {
      let best = cost[row - 1][column] + SPOKEN_COST.missing;
      let how = 2;
      let paid: number = SPOKEN_COST.missing;
      const pair = spokenCost(expected[row - 1], heard[column - 1]);
      if (cost[row - 1][column - 1] + pair < best) { best = cost[row - 1][column - 1] + pair; how = 1; paid = pair; }
      const added = extraCost(heard, column - 1);
      if (cost[row][column - 1] + added < best) { best = cost[row][column - 1] + added; how = 3; paid = added; }
      if (column >= 2) {
        const split = spokenCost(expected[row - 1], heard[column - 2] + heard[column - 1]);
        if (split <= SPOKEN_COST.close && cost[row - 1][column - 2] + split < best) { best = cost[row - 1][column - 2] + split; how = 4; paid = split; }
      }
      if (row >= 2) {
        const joined = spokenCost(expected[row - 2] + expected[row - 1], heard[column - 1]);
        if (joined <= SPOKEN_COST.close && cost[row - 2][column - 1] + joined < best) { best = cost[row - 2][column - 1] + joined; how = 5; paid = joined; }
      }
      cost[row][column] = best;
      move[row][column] = how;
      step[row][column] = paid;
    }
  }
  // Fin : les mots entendus après la phrase sont gratuits.
  let end = 0;
  for (let column = 1; column <= columns; column++) if (cost[rows][column] < cost[rows][end]) end = column;
  const statuses: SpokenStatus[] = expected.map(() => 'missed');
  let row = rows;
  let column = end;
  while (row > 0) {
    const how = move[row][column];
    const paid = step[row][column];
    if (how === 1) { statuses[row - 1] = statusOf(paid); row--; column--; }
    else if (how === 2) { statuses[row - 1] = 'missed'; row--; }
    else if (how === 3) column--;
    else if (how === 4) { statuses[row - 1] = statusOf(paid); row--; column -= 2; }
    else { statuses[row - 1] = statusOf(paid); statuses[row - 2] = statusOf(paid); row -= 2; column--; }
  }
  const total = cost[rows][end];
  return { cost: total, score: spokenScore(total, rows), statuses };
}

/** Meilleur score sur les transcriptions × les réponses acceptées (à égalité, la première transcription : la plus probable). */
export function speechScore(accepts: string[], transcripts: string[]): { score: number; transcript: string } {
  let best = -1;
  let transcript = transcripts[0] ?? '';
  for (const candidate of transcripts) {
    const heard = speechTokens(candidate);
    for (const accept of accepts) {
      const { score } = alignSpoken(speechTokens(accept), heard);
      if (score > best) { best = score; transcript = candidate; }
    }
  }
  return { score: Math.max(best, 0), transcript };
}

/** Classe d'un mot de la phrase modèle : juste ou presque juste en vert, approché en orange, manqué en rouge. */
export const spokenClass = (status: SpokenStatus | null) =>
  (status === null ? undefined : status === 'near' ? 'is-near' : status === 'missed' ? 'is-missed' : 'is-heard');

/** Morceau de la phrase modèle pour l'affichage : `status` null pour une espace ou un signe sans mot. */
export interface SpokenPart { part: string; status: SpokenStatus | null }

/**
 * Phrase modèle découpée (espaces gardées) avec l'état de chaque mot dans la meilleure des transcriptions : repère
 * visuel aligné sur la notation du serveur.
 */
export function spokenParts(target: string, transcripts: string[]): { parts: SpokenPart[]; score: number; transcript: string } {
  const pieces = target.split(/(\s+)/).filter((piece) => piece !== '');
  const owners: number[] = [];
  const expected: string[] = [];
  pieces.forEach((piece, index) => { for (const word of speechTokens(piece)) { expected.push(word); owners.push(index); } });
  let best: { alignment: SpokenAlignment; transcript: string } | null = null;
  for (const transcript of transcripts.length ? transcripts : ['']) {
    const alignment = alignSpoken(expected, speechTokens(transcript));
    if (!best || alignment.score > best.alignment.score) best = { alignment, transcript };
  }
  const rank: Record<SpokenStatus, number> = { ok: 0, close: 1, near: 2, missed: 3 };
  const statuses: (SpokenStatus | null)[] = pieces.map(() => null);
  best!.alignment.statuses.forEach((status, index) => {
    const owner = owners[index];
    const current = statuses[owner];
    if (current === null || rank[status] > rank[current]) statuses[owner] = status;
  });
  return { parts: pieces.map((part, index) => ({ part, status: statuses[index] })), score: best!.alignment.score, transcript: best!.transcript };
}
