/**
 * Traducteur de la page (EVO-070) : en anglais, chaque texte français affiché est remplacé par sa traduction, au moment
 * où il apparaît (textes, attributs lus par les lecteurs d'écran, bulles, champs vides, titre de l'onglet).
 *
 * Le dictionnaire (`en.json`, relevé par `scripts/i18n-extract.mjs`) associe le texte français exact (espaces fusionnés)
 * à sa traduction ; `{0}`, `{1}`… y marquent les parties variables (« Bonjour {0} »). Un texte sans traduction reste en
 * français. Ne sont jamais traduits : ce que la personne écrit (champs de saisie), ce qui porte `translate="no"`
 * (contenus des leçons, mots allemands, messages, noms) et le code.
 *
 * React écrit dans les nœuds sans relire leur contenu : remplacer un texte qu'il a posé est sans effet sur lui ; quand il
 * le réécrit, l'observateur le retraduit avant l'affichage (les rappels de MutationObserver passent avant le dessin).
 */

type Dictionary = Record<string, string>;
/**
 * `strict` : un seul mot fixe (« Ajouter {0} ») ; ne s'applique pas à une phrase française restée telle quelle, sauf
 * citée (« Retirer « {0} » » : un titre de leçon reste en français). `short` : aucun mot de trois lettres (« Le {0} ») ;
 * seulement pour un nombre ou une date.
 */
interface Pattern { regex: RegExp; target: string; weight: number; strict: boolean; short: boolean; quoted: boolean[] }

const LETTER = /[A-Za-zÀ-ÖØ-öø-ÿŒœ]/;
const WORD = /[A-Za-zÀ-ÖØ-öø-ÿŒœ]{3,}/g;
const ATTRIBUTES = ['aria-label', 'title', 'placeholder', 'alt', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'aria-placeholder', 'label'];
const SKIPPED = 'script, style, textarea, code, pre, kbd, [translate="no"], [contenteditable=""], [contenteditable="true"]';
const CACHE_LIMIT = 20000;
const EDITABLE = 'textarea, [contenteditable=""], [contenteditable="true"]';

let exact = new Map<string, string>();
let patterns = new Map<string, Pattern[]>();
/** Gabarits sans mot de trois lettres (« Le {0} ») : essayés en dernier. */
let shortPatterns: Pattern[] = [];
let cache = new Map<string, string | null>();
/** Ce que le traducteur a lui-même écrit : jamais retraduit (« Pages » → « Pages », « Contact » → « Contact »). */
const written = new WeakMap<Node, string>();
const writtenAttributes = new WeakMap<Element, Map<string, string>>();
let observer: MutationObserver | null = null;
/** Textes gardés en français (catalogue des testeurs…), sauf s'ils sont aussi au dictionnaire. */
const kept = new Set<string>();
/** Signes d'un texte français (une partie sans eux : nom, nombre, allemand, peut rester telle quelle). */
const FRENCH = /(^|[\s’'])(le|la|les|des|du|de|un|une|et|ou|pour|avec|dans|sur|en|au|aux|à|est|sont|vous|votre|vos|ce|cette|ces|pas|plus|se|ne|je|tu|il|elle|nous|qui|que|sa|ses|mon|ma|mes|leur|leurs|d|l|s|qu)([\s’']|$)/i;

/** Textes à ne jamais traduire, même en partie : écrits en français pour tous (catalogue des testeurs). */
export function keepFrench(texts: Iterable<string | undefined>) {
  for (const text of texts) if (text) kept.add(normalizeText(text));
}

export const normalizeText = (text: string) => text.replace(/\s+/g, ' ').trim();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Prépare le dictionnaire : correspondances exactes, puis gabarits rangés par leur mot le plus long. */
export function loadDictionary(dictionary: Dictionary) {
  exact = new Map();
  patterns = new Map();
  shortPatterns = [];
  cache = new Map();
  for (const [key, value] of Object.entries(dictionary)) {
    if (!value) continue;
    // Une traduction identique (« point », « Description ») est gardée telle quelle : sans elle, « point » passerait
    // par « Point » → « Item » (règle de la minuscule) et « 1 point » deviendrait « 1 item ».
    if (!/\{\d+\}/.test(key)) { exact.set(key, value); continue; }
    if (value === key) continue;
    const pieces = key.split(/\{(\d+)\}/);
    let source = '^';
    let literal = '';
    const quoted: boolean[] = [];
    pieces.forEach((piece, index) => {
      if (index % 2 === 0) { source += escape(piece); literal += piece; return; }
      // Collée à un mot (« activité{1} », « suiveurs{0} »), la partie variable est une terminaison, parfois vide.
      source += /\p{L}$/u.test(pieces[index - 1]) ? '(.*?)' : '(.+?)';
      quoted.push(/[«“"]\s?$/.test(pieces[index - 1]) && /^\s?[»”"]/.test(pieces[index + 1] ?? ''));
    });
    const words = literal.match(WORD) ?? [];
    // Mot repère : un mot entier du texte, pas « activité » de « activité{1} » (« activités » au pluriel).
    const whole = pieces.flatMap((piece, index) => {
      if (index % 2 === 1) return [];
      const found = [...piece.matchAll(new RegExp(WORD.source, 'g'))];
      return found.filter((match) => !(match.index === 0 && index > 0)
        && !(match.index + match[0].length === piece.length && index < pieces.length - 1)).map((match) => match[0]);
    });
    const pattern = {
      regex: new RegExp(`${source}$`, 'u'), target: value, weight: literal.replace(/\s/g, '').length,
      strict: (literal.match(/\p{L}+/gu) ?? []).length <= 1, short: !words.length, quoted,
    };
    if (!words.length) {
      if (LETTER.test(literal)) shortPatterns.push(pattern);
      continue;
    }
    const anchor = (whole.length ? whole : words).reduce((longest, word) => (word.length > longest.length ? word : longest)).toLowerCase();
    const bucket = patterns.get(anchor);
    if (bucket) bucket.push(pattern); else patterns.set(anchor, [pattern]);
  }
  for (const bucket of patterns.values()) bucket.sort((a, b) => b.weight - a.weight);
  shortPatterns.sort((a, b) => b.weight - a.weight);
}

const MONTHS: Record<string, string> = {
  janvier: 'January', février: 'February', mars: 'March', avril: 'April', mai: 'May', juin: 'June', juillet: 'July',
  août: 'August', septembre: 'September', octobre: 'October', novembre: 'November', décembre: 'December',
};
const DAYS: Record<string, string> = {
  lundi: 'Monday', mardi: 'Tuesday', mercredi: 'Wednesday', jeudi: 'Thursday', vendredi: 'Friday', samedi: 'Saturday', dimanche: 'Sunday',
};
const FRENCH_DATE = new RegExp(`(?<!\\p{L})(${[...Object.keys(MONTHS), ...Object.keys(DAYS)].join('|')})(?!\\p{L})`, 'giu');

/**
 * Dates écrites en français par le serveur, insérées dans un message (« le 15 décembre 2026 à 14h30 ») : mois, jours,
 * « 1er » et heures à l'anglaise (« 15 December 2026 at 14:30 »).
 */
export function englishDates(text: string) {
  if (!FRENCH_DATE.test(text) && !/ à \d{1,2}\s?h/.test(text)) return text;
  FRENCH_DATE.lastIndex = 0;
  // Seule une heure qui suit une date (« 12 mars 2026 à 14h30 », « 12/03 à 9h ») devient « at 14:30 » : une durée
  // (« 1 h 19 ») reste telle quelle.
  return text
    .replace(FRENCH_DATE, (word: string) => MONTHS[word.toLowerCase()] ?? DAYS[word.toLowerCase()] ?? word)
    .replace(/(?<!\d)1er(?!\p{L})/gu, '1')
    .replace(/(\d{4}|\d{1,2}\/\d{2}|\p{Lu}\p{Ll}+) à (\d{1,2})\s?h(?:\s?(\d{2}))?(?![\p{L}\d])/gu,
      (_, before: string, hours: string, minutes?: string) => `${before} at ${hours.padStart(2, '0')}:${minutes ?? '00'}`);
}

function fill(pattern: Pattern, captures: string[], depth: number) {
  return pattern.target.replace(/\{(\d+)\}/g, (_, index: string) => {
    const value = captures[Number(index)] ?? '';
    return depth < 3 ? translateText(value, depth + 1) ?? englishDates(value) : value;
  });
}

function fits(pattern: Pattern, captures: string[], depth: number) {
  // « Le {0} » → « On {0} » : une date (« le 5 déc. »), jamais un mot (« le frère »).
  if (pattern.short) return captures.every((capture) => /^\d/.test(capture) || !LETTER.test(capture));
  return !pattern.strict || captures.every((capture, index) => pattern.quoted[index] || !FRENCH.test(capture)
    || translateText(capture, depth + 1) !== null);
}

function byPattern(text: string, depth: number): string | null {
  const words = new Set<string>();
  for (const word of text.match(WORD) ?? []) {
    const lower = word.toLowerCase();
    words.add(lower);
    // « 17 jeux possibles » : le mot repère d'un gabarit accordé (« {0} jeu{1} possible{2} ») est au singulier.
    const singular = lower.replace(/[sx]$/u, '');
    if (singular.length >= 3) words.add(singular);
  }
  let best: { pattern: Pattern; captures: string[] } | null = null;
  for (const word of words) {
    for (const pattern of patterns.get(word) ?? []) {
      if (best && pattern.weight <= best.pattern.weight) break;
      const match = pattern.regex.exec(text);
      if (match && fits(pattern, match.slice(1), depth)) { best = { pattern, captures: match.slice(1) }; break; }
    }
  }
  if (!best) {
    for (const pattern of shortPatterns) {
      const match = pattern.regex.exec(text);
      if (match && fits(pattern, match.slice(1), depth)) { best = { pattern, captures: match.slice(1) }; break; }
    }
  }
  return best ? fill(best.pattern, best.captures, depth) : null;
}

/** Traduction d'un texte (déjà normalisé) ou null s'il n'en a pas. */
export function translateText(text: string, depth = 0): string | null {
  if (!text || !LETTER.test(text)) return null;
  const known = exact.get(text);
  if (known !== undefined) return known;
  if (kept.has(text)) return text;
  if (depth === 0 && cache.has(text)) return cache.get(text) ?? null;
  let result = byPattern(text, depth);
  if (result === null) {
    // « 3 cartes », « 12 élèves » : le nombre reste, le mot se traduit.
    const counted = /^([+−-]?\d[\d\s.,]*%?)\s(.+)$/.exec(text);
    // « Professeur : », « Envoi… », « (conseillé) » : ponctuation de bord gardée (sans l'espace française avant « : »).
    const punctuated = /^(.+?)\s?([:;!?·]|…|\.\.\.)$/.exec(text);
    const wrapped = /^([(«“"]\s?)(.+?)(\s?[)»”"])$/.exec(text);
    if (counted) {
      const rest = translateText(counted[2], depth + 1);
      if (rest !== null) result = `${counted[1]} ${rest}`;
    } else if (punctuated && exact.has(punctuated[1])) {
      result = `${exact.get(punctuated[1])}${punctuated[2] === '·' ? ' ·' : punctuated[2]}`;
    } else if (wrapped) {
      const inner = translateText(wrapped[2], depth + 1);
      if (inner !== null) result = `${wrapped[1].trim()}${inner}${wrapped[3].trim()}`;
    }
    if (result === null && text.includes(' · ')) {
      const parts = text.split(' · ');
      const translated = parts.map((part) => translateText(part, depth + 1));
      if (translated.some((part) => part !== null)) result = translated.map((part, index) => part ?? parts[index]).join(' · ');
    }
    // « , le 4 déc. », « · 2 cartes » : le lien reste, la suite se traduit.
    const linked = result === null ? /^([,·]\s?)(.+)$/.exec(text) : null;
    if (linked) {
      const rest = translateText(linked[2], depth + 1);
      if (rest !== null) result = `${linked[1]}${rest}`;
    }
    // « le 5 déc. » : même texte qu'en début de phrase (« Le {0} »), première lettre en minuscule.
    if (result === null && /^\p{Ll}/u.test(text)) {
      const upper = translateText(text[0].toUpperCase() + text.slice(1), depth + 1);
      if (upper !== null) result = /^\p{Lu}\p{Ll}/u.test(upper) ? upper[0].toLowerCase() + upper.slice(1) : upper;
    }
    // « Lecture : aucune série notée », « Lecture, Écoute » : chaque partie se traduit, et rien de français ne reste.
    for (const separator of [' : ', ', ']) {
      if (result !== null || !text.includes(separator)) continue;
      const parts = text.split(separator);
      const translated = parts.map((part) => translateText(part, depth + 1));
      if (translated.some((part) => part !== null) && parts.every((part, index) => translated[index] !== null || !FRENCH.test(part))) {
        result = translated.map((part, index) => part ?? parts[index]).join(separator === ' : ' ? ': ' : ', ');
      }
    }
  }
  if (depth === 0) {
    if (cache.size > CACHE_LIMIT) cache.clear();
    cache.set(text, result);
  }
  return result;
}

/** Ni ce qui ne se traduit pas, ni ce qui est écrit en allemand (`lang="de"` : mots, phrases et titres des leçons). */
function skipped(element: Element | null) {
  if (!element || element.closest(SKIPPED) !== null) return true;
  const language = element.closest('[lang]');
  return language !== null && language !== document.documentElement && /^de\b/i.test(language.getAttribute('lang') ?? '');
}

/*
 * Accords écrits à part : `bonne{n > 1 ? 's' : ''} réponse{n > 1 ? 's' : ''}` donne des nœuds « bonne », « s »,
 * « réponse », « s ». En anglais la terminaison seule (« s », « e », « es ») s'efface et le mot qui la précède prend
 * lui-même le pluriel s'il en a un : « correct answers », pas « corrects answers ».
 */
const AGREEMENT = /^(s|e|es)$/;
/** Derniers mots anglais sans pluriel : adjectifs et participes. */
const INVARIABLE = /^(\p{L}+ed|correct|right|wrong|done|new|ready|late|left|open|good|valid|full|due|free|active|available|possible|visible|hidden|unread|seen|shown|known|written|sent|taken|given|chosen|ongoing|pending|overdue|outstanding|remaining|upcoming|missing|current|last|next|other|past|total|own|same|whole|alone|old|first|kept|met|won|lost|held|set|read|put|cut|built|begun|done|gone|out|in|off|on|up|down|away|back|over|ahead)$/iu;
const IRREGULAR: Record<string, string> = { child: 'children', person: 'people', man: 'men', woman: 'women' };
/** Terminaisons d'accord effacées : pluriel (« s », « es ») ou non, gardé pour les réécritures de React. */
const slots = new WeakMap<Text, boolean>();
/** Texte français d'un nœud traduit : relu quand l'accord qui le suit change. */
const sources = new WeakMap<Text, string>();

function pluralOf(english: string) {
  const match = /(\p{L}+)([^\p{L}]*)$/u.exec(english);
  if (!match || INVARIABLE.test(match[1])) return english;
  const word = match[1];
  const irregular = IRREGULAR[word.toLowerCase()];
  const plural = irregular ?? (/[^aeiou]y$/i.test(word) ? `${word.slice(0, -1)}ies` : /(s|x|z|ch|sh)$/i.test(word) ? `${word}es` : `${word}s`);
  return english.slice(0, match.index) + plural + match[2];
}

/** La terminaison qui suit ce nœud : plurielle, au singulier, ou aucune. */
function agreementAfter(node: Text): boolean | null {
  const next = node.nextSibling;
  if (!(next instanceof Text)) return null;
  if (slots.has(next)) return slots.get(next) ?? false;
  const value = next.nodeValue ?? '';
  return AGREEMENT.test(value) ? value !== 'e' : null;
}

function write(node: Text, value: string, translated: string) {
  const next = `${/^\s*/.exec(value)?.[0] ?? ''}${translated}${/\s*$/.exec(value)?.[0] ?? ''}`;
  written.set(node, next);
  sources.set(node, value);
  if (next !== node.nodeValue) node.nodeValue = next;
}

function translateWord(node: Text, value: string) {
  let translated = translateText(normalizeText(value));
  if (translated === null) return false;
  if (agreementAfter(node)) translated = pluralOf(translated);
  write(node, value, translated);
  return true;
}

/** Terminaison d'accord après un mot traduit : effacée, et le mot réécrit au singulier ou au pluriel. */
function translateAgreement(node: Text, value: string) {
  const previous = node.previousSibling;
  if (!(previous instanceof Text) || skipped(node.parentElement)) return false;
  const french = written.get(previous) === previous.nodeValue ? sources.get(previous) : previous.nodeValue;
  if (!french || translateText(normalizeText(french)) === null) return false;
  slots.set(node, value === 's' || value === 'es');
  written.set(node, '');
  if (node.nodeValue !== '') node.nodeValue = '';
  translateWord(previous, french);
  return true;
}

/** `changed` : React vient de réécrire ce nœud (et non de l'insérer) ; une terminaison effacée se relit alors. */
function translateNode(node: Text, changed = false) {
  const value = node.nodeValue ?? '';
  if (slots.has(node)) {
    if (!changed) return;
    if ((value === '' || AGREEMENT.test(value)) && translateAgreement(node, value)) return;
    slots.delete(node);
  } else if (written.get(node) === value) {
    return;
  } else if (AGREEMENT.test(value) && translateAgreement(node, value)) {
    return;
  }
  if (!value || !LETTER.test(value) || skipped(node.parentElement)) return;
  translateWord(node, value);
}

function translateAttribute(element: Element, name: string) {
  const value = element.getAttribute(name);
  if (!value || writtenAttributes.get(element)?.get(name) === value || !LETTER.test(value)) return;
  if (name === 'label' && !(element instanceof HTMLOptionElement || element instanceof HTMLOptGroupElement || element.tagName === 'TRACK')) return;
  // Une zone de saisie garde ce qu'on y écrit, mais son indication (placeholder) et son nom se traduisent.
  // Un nom posé sur de l'allemand (« Réécouter : Guten Morgen! », « Insérer ä ») est un libellé français : il se traduit.
  const field = element.matches(EDITABLE);
  if (field ? element.getAttribute('translate') === 'no' || element.parentElement?.closest(SKIPPED) : element.closest(SKIPPED)) return;
  const translated = translateText(normalizeText(value));
  if (translated === null) return;
  let marks = writtenAttributes.get(element);
  if (!marks) { marks = new Map(); writtenAttributes.set(element, marks); }
  marks.set(name, translated);
  if (translated !== value) element.setAttribute(name, translated);
}

function translateTree(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) { translateNode(root as Text); return; }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) {
    const element = root as Element;
    if (element.matches(SKIPPED)) {
      if (element.matches(EDITABLE)) translateAttributes(element);
      return;
    }
    translateAttributes(element);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (node.nodeType !== Node.ELEMENT_NODE || !(node as Element).matches(SKIPPED)) return NodeFilter.FILTER_ACCEPT;
      if ((node as Element).matches(EDITABLE)) translateAttributes(node as Element);
      return NodeFilter.FILTER_REJECT;
    },
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) translateNode(node as Text);
    else translateAttributes(node as Element);
  }
}

function translateAttributes(element: Element) {
  for (const name of ATTRIBUTES) if (element.hasAttribute(name)) translateAttribute(element, name);
}

/** Traduit la page puis tout ce qui s'y ajoute ou change. */
export function startTranslator() {
  if (observer || typeof MutationObserver === 'undefined') return;
  translateTree(document.documentElement);
  observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData') translateNode(record.target as Text, true);
      else if (record.type === 'attributes' && record.attributeName) translateAttribute(record.target as Element, record.attributeName);
      else record.addedNodes.forEach(translateTree);
    }
    // Ce que le traducteur vient d'écrire : rien à relire (seul ce code a pu modifier la page pendant ce rappel).
    observer?.takeRecords();
  });
  observer.observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES,
  });
}

export function stopTranslator() {
  observer?.disconnect();
  observer = null;
}

/** Traduit un texte à envoyer hors de la page (notification du navigateur, presse-papiers…), sinon le rend tel quel. */
export function translated(text: string) {
  return observer ? translateText(normalizeText(text)) ?? text : text;
}
