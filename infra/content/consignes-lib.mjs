// Consignes en allemand, traduisibles (EVO-128) : forme unique d'une consigne bilingue, partagée par l'importeur, les
// contrôles et l'outil de couverture (consignes-de.mjs).
//
// Dans le document importé (catalogue, API, interface), le champ X porte le texte français et le champ XDe sa version
// allemande ; XDe est absent quand il n'y en a pas (le texte est montré tel quel, sans bouton « Traduire ») :
//   question : prompt / promptDe ; trou d'un texte à compléter : hint / hintDe ; activité : title / titleDe ;
//   mission : oral.prompt / oral.promptDe et written.prompt / written.promptDe ;
//   textes longs (lesson.description d'un exercice ou d'une mission, instructions d'une partie d'évaluation ou d'examen) :
//   descriptionDe et instructionsDe ne portent que les paragraphes de tête (la consigne) ; en allemand, ils remplacent les
//   paragraphes de même rang du texte, dont la suite (document à lire, rappel) est commune aux deux langues.
//
// D'où vient l'allemand :
//   1. Niveaux B : les sources écrivent « allemand [fr] français » (B1) ou « allemand [fr?] français » (B2, aide qui était
//      repliée). Le marqueur est séparé ici : X = français, XDe = allemand. Le choix de l'élève (consignes en allemand ou
//      en français) remplace l'affichage propre au marqueur ; le marqueur d'origine reste lisible dans les sources et
//      dans le rapport (`consignes-de.mjs --report`). Quand la traduction ne porte que sur la consigne (« Text 1: … Richtig
//      oder falsch? [fr] Vrai ou faux ? »), le français garde la phrase du document : « Text 1: … Vrai ou faux ? ».
//   2. Dictionnaire content/i18n/consignes-de/*.json : texte français exact → allemand, ou null (aucune version
//      allemande : texte déjà en allemand, document ou nom propre). Les textes identiques sont traduits une seule fois.
// Les explications, corrigés et leçons restent en français (ou bilingues dans leur texte, niveaux B) : seule la consigne
// est traduite.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BANKS, availableLevels, contentDir, loadLevel, root } from './content-lib.mjs';

export const dictionaryDir = join(root, 'content', 'i18n', 'consignes-de');

/** Marqueur entouré d'espaces (ou en début de ligne) : [fr] ou [fr?]. */
const MARKER = /(^|\s)\[(fr\??)\](?=\s|$)/;
export const hasMarker = (value) => typeof value === 'string' && /(^|\s)\[fr\??\](?=\s|$)/m.test(value);

// --- Langue d'un texte -------------------------------------------------------------------------------------------------
// Mêmes indices que check-content.mjs : mots-outils français absents de l'allemand et lettres accentuées du français,
// passages cités exclus (une consigne allemande peut citer un mot français).
const FRENCH_WORDS = /(?<!\p{L})(?:le|la|les|une|est|sont|pas|vous|nous|que|qui|quel|quelle|quels|quelles|dans|avec|pour|sur|aux|cette|elle|ne|et|un|ce|il|ou|au|se|en|puis|des|du|à|où|l|d|qu|c|n|j|s)(?=[\s’'.,;:!?)]|$)/giu;
const FRENCH_LETTERS = /[éèêàçùœâîôû]/giu;
const QUOTED = /„[^“”"]*[“”"]|»[^«]*«|«[^»]*»|"[^"]*"|‹[^›]*›/g;
/** Autres mots-outils français, absents de l'allemand (possessifs, prépositions, articles contractés). */
const MORE_FRENCH = /(?<!\p{L})(?:de|ses|son|sa|mes|mon|ma|tes|ton|ta|nos|notre|vos|votre|leur|leurs|chez|ces|par|sans|très|plus|entre|vers|ou|et|quand|comment|pourquoi|quoi|dire|demander|relier|deux|trois|quatre|cinq|poliment|aussi|comme|mais|donc|\p{L}+ez)(?!\p{L})/giu;
/** Typographie française : espace avant « : », « ? », « ! » ou « ; ». */
const FRENCH_SPACING = /\s[:?!;](?:\s|$)/u;
export function frenchClues(value) {
  const plain = String(value ?? '').replace(QUOTED, ' ');
  return (plain.match(FRENCH_WORDS)?.length ?? 0) + Math.min(1, plain.match(FRENCH_LETTERS)?.length ?? 0);
}
/**
 * Un texte qui porte du français à traduire : deux indices au moins ; pour un texte court (six mots au plus), un mot-outil
 * français ou la typographie française suffit.
 */
export function needsGerman(value) {
  const plain = String(value ?? '').replace(QUOTED, ' ').trim();
  if (!plain) return false;
  const clues = frenchClues(plain);
  if (clues >= 2) return true;
  const words = plain.split(/\s+/).length;
  const extra = (plain.match(MORE_FRENCH)?.length ?? 0) + (FRENCH_SPACING.test(plain) ? 1 : 0);
  if (clues + extra >= 2) return true;
  return words <= 6 && (clues + extra >= 1) && (extra > 0 || /[éèêàçùœ]/iu.test(plain) || /(?<!\p{L})(?:le|la|les|une|un|des|du|en|au|aux)(?!\p{L})/iu.test(plain));
}

// --- Marqueurs des niveaux B -------------------------------------------------------------------------------------------

/** Ligne « allemand [fr] français » → { de, fr, fold } ; null sans marqueur. */
export function splitLine(line) {
  const match = MARKER.exec(line);
  if (!match) return null;
  const at = match.index + match[1].length;
  return { de: line.slice(0, at).trim(), fr: line.slice(at + match[2].length + 2).trim(), fold: match[2] === 'fr?' };
}

/**
 * Unités d'un texte (mêmes règles que l'interface, bilingual.tsx) : lignes allemandes et leur traduction. Une ligne seule
 * « [fr] … » traduit les lignes qui la précèdent depuis la dernière ligne vide ou la dernière traduction.
 */
export function glossUnits(text) {
  const units = [];
  let pending = [];
  const flush = () => {
    if (pending.length) units.push({ de: pending, fr: null, fold: false });
    pending = [];
  };
  for (const raw of String(text ?? '').replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const gloss = splitLine(line);
    if (!gloss) { pending.push(line); continue; }
    if (gloss.de) {
      flush();
      units.push({ de: [gloss.de], fr: gloss.fr || null, fold: gloss.fold });
    } else if (pending.length) {
      units.push({ de: pending, fr: gloss.fr || null, fold: gloss.fold });
      pending = [];
    } else {
      const previous = units.at(-1);
      if (previous && previous.fr === null) Object.assign(previous, { fr: gloss.fr || null, fold: gloss.fold });
      else if (gloss.fr) units.push({ de: [], fr: gloss.fr, fold: gloss.fold });
    }
  }
  flush();
  return units;
}

/** Phrases d'un texte court : une citation („…“, « … ») reste dans sa phrase. */
export function sentences(text) {
  const value = String(text ?? '').trim();
  const out = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if ('„«‹'.includes(char)) depth++;
    else if ('“»›'.includes(char)) depth = Math.max(0, depth - 1);
    else if (char === '"') depth = depth ? depth - 1 : depth + 1;
    if (depth || value[index + 1] !== ' ') continue;
    // « … Rolle. » : la ponctuation qui précède le guillemet fermant peut être suivie d'une espace (typographie française).
    const end = /[.?!…]/.test(char) || ('“»"›'.includes(char) && /[.?!…]/.test(value.slice(0, index).trimEnd().at(-1) ?? ''));
    if (!end) continue;
    out.push(value.slice(start, index + 1).trim());
    start = index + 1;
  }
  if (value.slice(start).trim()) out.push(value.slice(start).trim());
  return out;
}

const quotes = (text) => String(text ?? '').match(QUOTED) ?? [];

/**
 * Consignes partagées des marqueurs : pour chaque traduction française, les suites de phrases allemandes de tête ou de
 * fin communes à plusieurs énoncés (« Richtig oder falsch? » pour « Vrai ou faux ? ») ; elles distinguent la consigne
 * traduite du document qu'elle accompagne.
 */
export function glossStats(texts) {
  const byFrench = new Map();
  for (const value of texts) {
    if (!hasMarker(value) || value.includes('\n')) continue;
    const line = splitLine(value);
    if (!line?.de || !line.fr) continue;
    const list = byFrench.get(line.fr) ?? [];
    list.push(sentences(line.de));
    byFrench.set(line.fr, list);
  }
  return byFrench;
}

/**
 * Énoncé « allemand [fr] français » d'une ligne → { fr, de, how } : full (traduction complète), suffix ou prefix
 * (consigne reconnue en fin ou en tête, le document reste dans le français), shape (même chose, d'après la forme : une
 * question suivie d'une citation, ou une phrase suivie d'une question), colon (« Verbinden Sie: „…“ » : la consigne
 * française précède la citation), quote (« Was bedeutet „…“? » : la citation suit la consigne française), keep (consigne
 * non reconnue : le français garde l'allemand en entier, suivi de la traduction ; rien du document n'est perdu).
 */
export function splitPrompt(value, stats = new Map()) {
  const line = splitLine(value);
  const de = line.de;
  const fr = line.fr;
  const german = sentences(de);
  const french = sentences(fr);
  const germanQuotes = quotes(de);
  // Une citation est « traduite » si le français la reprend, ou s'il porte autant de citations que l'allemand.
  const translatedQuotes = quotes(fr).length >= germanQuotes.length;
  const missingQuotes = translatedQuotes ? [] : germanQuotes.filter((quoted) => !fr.includes(quoted.slice(1, -1).trim()));
  const ratio = fr.length / Math.max(1, de.length);
  if (!missingQuotes.length && ((french.length >= german.length && ratio >= 0.55) || ratio >= 0.8)) return { fr, de, how: 'full' };
  const others = (stats.get(fr) ?? []).filter((list) => list.join(' ') !== german.join(' '));
  const n = german.length;
  for (let k = n - 1; k >= 1; k--) {
    const tail = german.slice(n - k).join(' ');
    if (others.some((list) => list.length > k && list.slice(list.length - k).join(' ') === tail)) {
      return { fr: `${german.slice(0, n - k).join(' ')} ${fr}`, de, how: 'suffix' };
    }
    const head = german.slice(0, k).join(' ');
    if (others.some((list) => list.length > k && list.slice(0, k).join(' ') === head)) {
      return { fr: `${fr} ${german.slice(k).join(' ')}`, de, how: 'prefix' };
    }
  }
  if (n === 2 && french.length === 1) {
    const [first, second] = german;
    if (/\?$/.test(first) && /^[„«»"‹]/.test(second)) return { fr: `${fr} ${second}`, de, how: 'shape' };
    if (/[?]$/.test(second) || /^(?:Richtig|Welche|Welcher|Welches|Was|Wie|Wo|Wer|Wann|Warum|Ist|Sind|Stimmt)/.test(second)) {
      return { fr: `${first} ${fr}`, de, how: 'shape' };
    }
  }
  // Situation décrite en plusieurs phrases, puis une question (« … Welche Anzeige passt? ») traduite seule.
  if (n > 2 && french.length === 1 && /\?$/.test(german[n - 1]) && !german.slice(0, -1).some((sentence) => /\?$/.test(sentence))) {
    return { fr: `${german.slice(0, -1).join(' ')} ${fr}`, de, how: 'shape' };
  }
  const colon = /^((?:[^„«"]|„[^“]*“)+?):\s*([„«"].*)$/u.exec(de);
  if (colon && quotes(fr).length === 0) return { fr: `${fr.replace(/\s*[.:]$/u, '')} : ${colon[2]}`, de, how: 'colon' };
  if (n === 1 && germanQuotes.length === 1 && quotes(fr).length === 0) return { fr: `${fr} ${germanQuotes[0]}`, de, how: 'quote' };
  if (!missingQuotes.length && (ratio >= 0.55 || french.length >= n)) return { fr, de, how: 'full' };
  return { fr: `${de} ${fr}`, de, how: 'keep' };
}

/**
 * Texte court bilingue d'une ou plusieurs lignes → { fr, de } : chaque ligne marquée est séparée, une ligne sans marqueur
 * est commune aux deux langues.
 */
export function splitShort(value, stats) {
  if (!String(value).includes('\n')) return splitPrompt(value, stats);
  const units = glossUnits(value);
  return {
    fr: units.map((unit) => unit.fr ?? unit.de.join('\n')).join('\n'),
    de: units.map((unit) => unit.de.join('\n')).filter(Boolean).join('\n'),
    how: 'lines',
  };
}

// --- Dictionnaire ------------------------------------------------------------------------------------------------------

/** Fichiers du dictionnaire, dans l'ordre de couverture (cours A1, A2, B1, B2, puis banques et examens). */
export const DICTIONARY_FILES = ['a1', 'a2', 'b1', 'b2', 'entrainement', 'certification', 'examens', 'blancs'];

/**
 * Dictionnaire français → allemand (ou null) de tous les fichiers content/i18n/consignes-de/*.json, avec les conflits
 * (même texte français, deux versions allemandes) et l'origine de chaque entrée.
 */
export function loadDictionary(directory = dictionaryDir) {
  const entries = new Map();
  const origin = new Map();
  const conflicts = [];
  if (!existsSync(directory)) return { entries, origin, conflicts, files: [] };
  const files = readdirSync(directory).filter((name) => name.endsWith('.json')).sort();
  for (const name of files) {
    const data = JSON.parse(readFileSync(join(directory, name), 'utf8'));
    for (const [french, german] of Object.entries(data)) {
      if (entries.has(french) && entries.get(french) !== german) conflicts.push({ french, files: [origin.get(french), name] });
      if (!entries.has(french)) {
        entries.set(french, german);
        origin.set(french, name);
      }
    }
  }
  return { entries, origin, conflicts, files };
}

let shared;
/** Dictionnaire de content/i18n/consignes-de, lu une fois. */
export function dictionary() {
  shared ??= loadDictionary();
  return shared;
}

// --- Consignes d'un document -------------------------------------------------------------------------------------------

/** Paragraphes d'un texte long (séparés par une ligne vide). */
export const paragraphs = (text) => String(text ?? '').replace(/\r/g, '').split(/\n[ \t]*\n/);

/**
 * Consigne courte → { fr, de } ; de vaut null sans version allemande. how : inline (marqueur séparé), dictionary,
 * german (texte déjà allemand, sans entrée), missing (français sans version allemande), empty.
 */
export function shortConsigne(value, { entries = dictionary().entries, stats } = {}) {
  if (typeof value !== 'string' || !value.trim()) return { fr: value ?? null, de: null, how: 'empty' };
  if (hasMarker(value)) {
    const split = splitShort(value.trim(), stats);
    return { fr: split.fr, de: split.de || null, how: 'inline', split: split.how };
  }
  if (entries.has(value)) {
    const german = entries.get(value);
    return { fr: value, de: german ?? null, how: german ? 'dictionary' : 'german' };
  }
  return { fr: value, de: null, how: needsGerman(value) ? 'missing' : 'german' };
}

/**
 * Texte long → { fr, de } : de porte les paragraphes de tête traduits (ceux qui portent un marqueur, ou ceux du
 * dictionnaire, à la suite depuis le premier), fr le texte entier, ses paragraphes de tête en français.
 * lead : nombre de paragraphes de tête à traduire au plus (1 pour un exercice ou une mission, 4 pour une consigne de
 * partie). missing liste les paragraphes français de tête qui n'ont pas encore de version allemande.
 */
export function longConsigne(value, { entries = dictionary().entries, lead = 1 } = {}) {
  if (typeof value !== 'string' || !value.trim()) return { fr: value ?? null, de: null, missing: [] };
  const list = paragraphs(value);
  const frenchOut = [];
  const germanOut = [];
  const missing = [];
  let index = 0;
  for (; index < list.length && index < lead; index++) {
    const paragraph = list[index].trim();
    if (hasMarker(paragraph)) {
      const units = glossUnits(paragraph);
      frenchOut.push(units.map((unit) => unit.fr ?? unit.de.join('\n')).join('\n'));
      germanOut.push(units.map((unit) => unit.de.join('\n')).filter(Boolean).join('\n'));
      continue;
    }
    if (entries.has(paragraph)) {
      const german = entries.get(paragraph);
      if (!german) break;
      frenchOut.push(paragraph);
      germanOut.push(german);
      continue;
    }
    // Paragraphes français à traduire : celui-ci et les suivants de la tête, jusqu'au premier qui n'en est pas un.
    for (let next = index; next < list.length && next < lead; next++) {
      const candidate = list[next].trim();
      if (!needsGerman(candidate) || hasMarker(candidate)) break;
      if (!entries.has(candidate)) missing.push(candidate);
    }
    break;
  }
  if (!germanOut.length) return { fr: value, de: null, missing };
  return { fr: [...frenchOut, ...list.slice(index)].join('\n\n'), de: germanOut.join('\n\n'), missing };
}

/**
 * Lieux des consignes d'un niveau chargé (loadLevel) : { where, kind, value, apply(fr, de) }. kind : prompt, hint, title,
 * mission, description, instructions. apply écrit la forme du document importé dans l'objet fourni (copie de travail).
 */
export function* consigneSites(level) {
  const levelId = level.levelId;
  const questions = function* (where, list) {
    for (const question of list ?? []) {
      yield { where: `${where} › ${question.id}`, kind: 'prompt', holder: question, field: 'prompt' };
      for (const blank of question.blanks ?? []) {
        if (blank.hint) yield { where: `${where} › ${question.id} › trou ${blank.id}`, kind: 'hint', holder: blank, field: 'hint' };
      }
    }
  };
  if (level.diagnostic) yield* questions(`${levelId} › diagnostic`, level.diagnostic.questions);
  for (const assessment of level.assessments ?? []) {
    for (const part of assessment.parts ?? []) {
      const where = `${levelId} › ${assessment.kind} › ${part.id}`;
      yield { where, kind: 'instructions', holder: part, field: 'instructions', lead: 4 };
      yield* questions(where, part.questions);
    }
  }
  for (const module of level.modules ?? []) {
    for (const activity of module.activities ?? []) {
      const where = `${module.id} › ${activity.id}`;
      yield { where, kind: 'title', holder: activity, field: 'title' };
      if (activity.kind === 'exercise' || activity.kind === 'mission') {
        yield { where, kind: 'description', holder: activity.lesson, field: 'description', lead: 1 };
      }
      if (activity.kind === 'exercise') yield* questions(where, activity.questions);
      for (const part of ['oral', 'written']) {
        const mission = activity.mission?.[part];
        if (activity.kind === 'mission' && mission?.prompt) yield { where: `${where} › ${part}`, kind: 'mission', holder: mission, field: 'prompt' };
      }
    }
  }
  for (const variant of level.variants ?? []) {
    for (const part of variant.parts ?? []) {
      const where = `${levelId} › sujet ${variant.number} › ${part.id}`;
      yield { where, kind: 'instructions', holder: part, field: 'instructions', lead: 4 };
      yield* questions(where, part.questions);
    }
  }
}

/** Consigne d'un lieu : courte ou longue selon son genre. */
export function consigneOf(site, options = {}) {
  const value = site.holder?.[site.field];
  return site.lead ? longConsigne(value, { ...options, lead: site.lead }) : shortConsigne(value, options);
}

/** Textes courts marqués d'un ensemble de niveaux, pour reconnaître les consignes partagées (glossStats). */
export function statsOf(levels) {
  const texts = [];
  for (const level of levels) {
    for (const site of consigneSites(level)) if (!site.lead && hasMarker(site.holder?.[site.field])) texts.push(site.holder[site.field]);
  }
  return glossStats(texts);
}

/** Racines des contenus construits : cours (content/de) et banques (entraînement, certification, examens, blancs). */
export const CONTENT_ROOTS = () => [contentDir, ...Object.values(BANKS).map((bank) => bank.directory)];

let sharedStats;
/**
 * Consignes partagées de tous les niveaux construits (cours et banques), calculées une fois : la séparation d'un
 * énoncé ne dépend pas du niveau importé.
 */
export function contentStats() {
  sharedStats ??= statsOf(CONTENT_ROOTS().flatMap((base) => availableLevels(base).map((levelId) => loadLevel(levelId, base))));
  return sharedStats;
}

/**
 * Champs d'une consigne pour le document importé : { [field]: français, [field + 'De']: allemand } (le second absent
 * sans version allemande). lead : texte long (paragraphes de tête).
 */
export function consigneFields(field, value, { lead = 0, stats = contentStats(), entries } = {}) {
  if (typeof value !== 'string') return { [field]: value };
  const options = entries ? { entries, stats } : { stats };
  const result = lead ? longConsigne(value, { ...options, lead }) : shortConsigne(value, options);
  return { [field]: result.fr, ...(result.de ? { [`${field}De`]: result.de } : {}) };
}
