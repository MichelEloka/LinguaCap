/*
 * Simulateur · lexique LinguaKlar des jeux (EVO-160), formes de lexicon.ts, comme LexiconService d'Apprentissage.
 *
 * Lexique d'un niveau : mots des cours (noms de la banque figée de mock-grid-bank.ts et lexiques des modules publiés du
 * simulateur, pluriels compris), mots ajoutés par l'équipe et mots signalés acceptés ; un réglage d'un mot des cours
 * (thèmes de Stadt, Land, Fluss, masqué) est une ligne de source « course ». Les jeux (mock-games.ts) lisent
 * `letterLexicon` et `columnExtras` au tirage (après `loadCourseLibrary`) : les mots acceptés sont figés dans la manche
 * (un mot ajouté compte pour les parties suivantes seulement).
 *
 * Signalements « ce mot existe » : créés par mock-games.ts (manche terminée de l'élève, mot refusé), 10 par jour, relus
 * par l'administration avec le droit « Quiz LinguaKlar » : accepter (niveau, article, traduction, thèmes) ou refuser
 * (motif de la liste courte) ; chaque élève qui l'a signalé reçoit un avis. Décidés : gardés 90 jours.
 * Données d'exemple : trois mots de l'équipe en A1 et deux mots signalés en attente.
 */
import type { Context, Json, Route, UserRec } from './mock-api';
import { conflict, extensionState, forbidden, invalid, levelContent, newId, notFound, now, UUID, VERSIONS } from './mock-api';
import { activeRightsOf } from './mock-admins';
import { notify } from './mock-exchanges';
import { gridCategories } from './mock-grid-bank';
import type {
  LexiconDecided, LexiconPage, LexiconQueue, LexiconReportGroup, LexiconSource, LexiconState, LexiconTheme, LexiconWord,
} from './lexicon';
import type { Lexicon } from './v4';

export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const LEVEL_NAMES = ['A1', 'A2', 'B1', 'B2'];
const PARTS = ['noun', 'verb', 'adjective', 'adverb', 'preposition', 'conjunction', 'pronoun', 'number', 'expression', 'other'];
const REASONS: [string, string, string][] = [
  ['not_a_word', 'Le mot n’existe pas', 'ce mot n’existe pas'],
  ['spelling', 'Mauvaise orthographe', 'l’orthographe n’est pas la bonne'],
  ['level', 'Hors du niveau', 'il dépasse le niveau'],
  ['column', 'Ne correspond pas à la colonne', 'il ne correspond pas à la colonne'],
  ['proper_noun', 'Nom propre', 'c’est un nom propre'],
  ['inappropriate', 'Inapproprié', 'il ne convient pas aux jeux'],
];
const FORBIDDEN = 'Le lexique LinguaKlar demande le droit « Quiz LinguaKlar ».';
export const REPORTS_PER_DAY = 10;
const PAGE = 100;
const DAY = 86_400_000;

interface RowRec {
  id: string; levelCode: string; word: string; article: 'der' | 'die' | 'das' | null; plural: string | null; partOfSpeech: string;
  translation: string | null; translationEn: string | null; themes: string[]; source: LexiconSource; state: LexiconState; updatedAt: string;
}
export interface ReportRec {
  id: string; learnerId: string; levelCode: string; roundId: string; game: string; itemId: string; theme: string | null; letter: string | null;
  word: string; key: string; meaning: string | null; status: 'pending' | 'accepted' | 'refused'; reason: string | null; createdAt: string;
  decidedAt: string | null; wordId: string | null;
}
interface LexiconData { rows: RowRec[]; reports: ReportRec[]; days: Record<string, number> }

const CHLOE = '00000000-0000-4000-8000-00000000ec21';
const SAMUEL = '00000000-0000-4000-8000-00000000ec22';

function seed(): LexiconData {
  const at = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const team = (word: string, article: 'der' | 'die' | 'das', plural: string | null, translation: string, translationEn: string, themes: string[]): RowRec => ({
    id: newId(), levelCode: 'A1', word, article, plural, partOfSpeech: 'noun', translation, translationEn, themes, source: 'team', state: 'active',
    updatedAt: at(30),
  });
  const report = (learnerId: string, game: string, word: string, theme: string | null, letter: string | null, meaning: string | null, hours: number): ReportRec => ({
    id: newId(), learnerId, levelCode: 'A1', roundId: newId(), game, itemId: 'k1', theme, letter, word, key: keyOf(word), meaning, status: 'pending',
    reason: null, createdAt: at(hours), decidedAt: null, wordId: null,
  });
  return {
    rows: [
      team('Wolke', 'die', 'Wolken', 'le nuage', 'the cloud', ['nature']),
      team('Mond', 'der', 'Monde', 'la lune', 'the moon', ['nature']),
      team('Kerze', 'die', 'Kerzen', 'la bougie', 'the candle', ['home']),
    ],
    reports: [
      report(CHLOE, 'categories', 'Igel', 'nature', 'I', 'le hérisson, un petit animal avec des piquants', 5),
      report(SAMUEL, 'letters', 'Ofen', null, null, null, 2),
    ],
    days: {},
  };
}
const data = () => extensionState<LexiconData>('lexicon', seed);

// ---------------------------------------------------------------------------------------------------------------------
// Aides
// ---------------------------------------------------------------------------------------------------------------------

/** Mot comparable (Lexicon.key) : NFC, espaces réduits, minuscules. */
export const keyOf = (value: string) => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de');
const identity = (word: string, article: string | null) => `${keyOf(word)}|${article ?? ''}`;
const rank = (levelCode: string) => LEVELS.indexOf(levelCode);
const editor = (actor: UserRec) => actor.role === 'admin' && activeRightsOf(actor.id).includes('quizzes.linguaklar');
function requireEditor(actor: UserRec) {
  if (!editor(actor)) throw forbidden(FORBIDDEN);
}
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ').slice(0, max) : '');
const WORD = /^\p{L}([\p{L}'’ -]{0,58}\p{L})?$/u;

export const themeList = (): LexiconTheme[] => gridCategories(0).map((category) => ({
  id: category.id, label: category.label, labelFr: category.translation, labelEn: category.translationEn,
}));
const reasonList = () => REASONS.map(([id, label]) => ({ id, label }));

/** Mot des cours : premier niveau où il entre, nature, thèmes de ses colonnes (noms de la banque figée seulement). */
interface CourseWord {
  word: string; article: 'der' | 'die' | 'das' | null; plural: string | null; partOfSpeech: string; translation: string; translationEn: string | null;
  levelCode: string; themes: string[];
}
let courseCache: CourseWord[] | null = null;
/** Mots des lexiques des modules publiés du simulateur (lus une fois par `loadCourseLibrary`). */
let library: CourseWord[] | null = null;
let loading: Promise<void> | null = null;

/** Lit une fois les lexiques des modules publiés (comme les réservoirs des jeux) : à appeler avant un tirage ou une page. */
export async function loadCourseLibrary(request: Context['request']) {
  if (library) return;
  loading ??= (async () => {
    const words: CourseWord[] = [];
    let read = 0;
    for (const levelCode of LEVELS) {
      const level = levelContent(levelCode);
      const version = VERSIONS[levelCode];
      if (!level || !version) continue;
      for (const module of level.modules) {
        const lexicon = await request<Lexicon>(`/learning/library/${version.id}/modules/${module.id}/lexicon`).catch(() => null);
        if (lexicon) read++;
        for (const entry of lexicon?.entries ?? []) {
          if (!entry.word?.trim() || !entry.translation) continue;
          words.push({ word: entry.word.normalize('NFC').trim(), article: entry.article ?? null, plural: entry.plural, partOfSpeech: entry.partOfSpeech,
            translation: entry.translation, translationEn: entry.translationEn ?? null, levelCode, themes: [] });
        }
      }
    }
    if (read) { library = words; courseCache = null; }
  })().finally(() => { loading = null; });
  await loading;
}

function courseWords(): CourseWord[] {
  if (courseCache) return courseCache;
  const byIdentity = new Map<string, CourseWord>();
  for (const category of gridCategories(3)) {
    for (const word of category.words) {
      const key = identity(word.word, word.article);
      const levelCode = LEVEL_NAMES[Math.min(3, word.level)];
      const known = byIdentity.get(key);
      if (known) {
        if (!known.themes.includes(category.id)) known.themes.push(category.id);
        if (rank(levelCode) < rank(known.levelCode)) known.levelCode = levelCode;
        continue;
      }
      byIdentity.set(key, { word: word.word, article: word.article as CourseWord['article'], plural: word.plural, partOfSpeech: 'noun',
        translation: word.translation, translationEn: word.translationEn, levelCode, themes: [category.id] });
    }
  }
  // Lexiques des modules : un mot vu à deux niveaux entre au premier ; un nom de la banque garde ses thèmes.
  for (const word of library ?? []) {
    const key = identity(word.word, word.article);
    const known = byIdentity.get(key);
    if (known) {
      if (rank(word.levelCode) < rank(known.levelCode)) known.levelCode = word.levelCode;
      continue;
    }
    byIdentity.set(key, { ...word, themes: [] });
  }
  const words = [...byIdentity.values()];
  if (library) courseCache = words;
  return words;
}

/** Mots d'un niveau vus par l'administration : mots des cours (réglages appliqués), puis lignes de l'équipe et des signalements. */
function lexiconEntries(withHidden: boolean): LexiconWord[] {
  const rows = data().rows;
  const settings = new Map(rows.filter((row) => row.source === 'course').map((row) => [identity(row.word, row.article), row]));
  const entries: LexiconWord[] = courseWords().map((word) => {
    const row = settings.get(identity(word.word, word.article));
    return {
      id: row?.id ?? null, key: identity(word.word, word.article), word: word.word, article: word.article, plural: word.plural, partOfSpeech: word.partOfSpeech,
      translation: word.translation, translationEn: word.translationEn, levelCode: word.levelCode, source: 'course', state: row?.state ?? 'active',
      themes: [...new Set([...word.themes, ...(row?.themes ?? [])])], forms: word.plural ? [word.word, word.plural] : [word.word], updatedAt: row?.updatedAt ?? null,
    };
  });
  for (const row of rows) {
    if (row.source === 'course') continue;
    entries.push(entryOf(row));
  }
  return withHidden ? entries : entries.filter((entry) => entry.state === 'active');
}
const entryOf = (row: RowRec): LexiconWord => ({
  id: row.id, key: identity(row.word, row.article), word: row.word, article: row.article, plural: row.plural, partOfSpeech: row.partOfSpeech,
  translation: row.translation, translationEn: row.translationEn, levelCode: row.levelCode, source: row.source, state: row.state, themes: [...row.themes],
  forms: row.plural ? [row.word, row.plural] : [row.word], updatedAt: row.updatedAt,
});

// ---------------------------------------------------------------------------------------------------------------------
// Pour les jeux (mock-games.ts)
// ---------------------------------------------------------------------------------------------------------------------

/** Forme d'un jeu de lettres : texte montré (« die Häuser »), lettres (minuscules), mot de base d'une forme fléchie. */
export interface LetterForm {
  text: string; letters: string; translation: string | null; translationEn: string | null; base: string | null; article: string | null;
  partOfSpeech: string; lemma: boolean;
  /** Mot des cours : il peut servir de base à un tirage (un mot de l'équipe seulement sur tout le niveau). */
  course: boolean;
}
const LETTERS_ONLY = /^[a-zäöüß]+$/;

/** Lexique actif jusqu'au niveau (mots des cours, de l'équipe, signalements acceptés) en formes des jeux de lettres. */
export function letterLexicon(levelCode: string | null): LetterForm[] {
  if (!levelCode || rank(levelCode) < 0) return [];
  const forms = new Map<string, LetterForm>();
  for (const entry of lexiconEntries(false)) {
    if (rank(entry.levelCode) > rank(levelCode)) continue;
    const lemma = entry.article ? `${entry.article} ${entry.word}` : entry.word;
    const add = (form: string, text: string, base: string | null) => {
      const letters = keyOf(form);
      if (!LETTERS_ONLY.test(letters) || forms.has(letters)) return;
      forms.set(letters, { text, letters, translation: entry.translation, translationEn: entry.translationEn, base, article: entry.article,
        partOfSpeech: entry.partOfSpeech, lemma: base === null, course: entry.source === 'course' });
    };
    add(entry.word, lemma, null);
    if (entry.plural && entry.plural !== entry.word) add(entry.plural, entry.article ? `die ${entry.plural}` : entry.plural, lemma);
  }
  return [...forms.values()];
}

const MYSTERY_FORM = /^[a-zäöüß]{4,8}$/;
/**
 * EVO-147, mot mystère (comme MysteryRules.dictionary) : formes actives de tout le lexique (minuscules, 4 à 8 lettres) et
 * minuscules écartées du tirage (deux écritures, comme « Morgen » et « morgen », un nom à deux genres, un mot masqué) ;
 * null tant qu'aucun cours publié n'est lu (tout mot de la bonne longueur compte alors).
 */
export function mysteryLexicon(): { forms: Set<string>; unsafe: Set<string> } | null {
  if (!library) return null;
  const forms = new Set<string>();
  const spellings = new Map<string, Set<string>>();
  const unsafe = new Set<string>();
  for (const entry of lexiconEntries(true)) {
    for (const form of entry.forms) {
      const clean = form.normalize('NFC').trim();
      const lower = clean.toLocaleLowerCase('de');
      if (!MYSTERY_FORM.test(lower)) continue;
      const lemma = clean === entry.word;
      const set = spellings.get(lower) ?? new Set<string>();
      set.add(`${clean}|${lemma && entry.article ? entry.article : ''}`);
      spellings.set(lower, set);
      if (entry.state === 'active') forms.add(lower);
      else if (lemma) unsafe.add(lower);
    }
  }
  for (const [lower, set] of spellings) if (set.size > 1) unsafe.add(lower);
  return { forms, unsafe };
}

/** EVO-147 : mot actif du lexique pour la fiche du mot du jour (minuscules et article), mots des cours d'abord. */
export function mysteryEntry(lower: string, article: string | null) {
  const entries = lexiconEntries(false).filter((entry) => entry.word.normalize('NFC').trim().toLocaleLowerCase('de') === lower
    && (entry.article ?? null) === (article ?? null));
  return entries.find((entry) => entry.source === 'course') ?? entries[0] ?? null;
}

/** Mots hors cours d'une colonne de Stadt, Land, Fluss (thème donné par l'équipe), et mots des cours masqués. */
export function columnExtras(levelCode: string | null, theme: string) {
  const hidden = new Set(lexiconEntries(true).filter((entry) => entry.state === 'hidden').map((entry) => entry.key));
  const extra = lexiconEntries(false).filter((entry) => entry.article && (!levelCode || rank(entry.levelCode) <= rank(levelCode))
    && entry.themes.includes(theme));
  return { hidden, extra };
}

/** Mot actif de l'équipe ou d'un signalement accepté (Stadt, Land, Fluss : avec le thème de la colonne). */
export function knownExtra(word: string, theme: string | null) {
  const key = keyOf(word);
  return data().rows.some((row) => row.state === 'active' && row.source !== 'course' && keyOf(row.word) === key && (!theme || row.themes.includes(theme)));
}

const dayOf = (at = Date.now()) => new Date(at).toISOString().slice(0, 10);
export const reportsToday = (learnerId: string) => data().days[`${learnerId}|${dayOf()}`] ?? 0;
export const pendingOf = (learnerId: string, word: string) => data().reports.find((report) => report.learnerId === learnerId && report.status === 'pending'
  && report.key === keyOf(word)) ?? null;
export const roundReports = (learnerId: string, roundId: string) => data().reports.filter((report) => report.learnerId === learnerId && report.roundId === roundId
  && report.status === 'pending');

/** Nouveau signalement (déjà vérifié par mock-games.ts) ; purge des décidés de plus de 90 jours. */
export function addReport(report: Omit<ReportRec, 'id' | 'key' | 'status' | 'reason' | 'createdAt' | 'decidedAt' | 'wordId'>): ReportRec {
  const store = data();
  purge();
  const row: ReportRec = { ...report, id: newId(), key: keyOf(report.word), status: 'pending', reason: null, createdAt: now(), decidedAt: null, wordId: null };
  store.reports.push(row);
  const day = `${report.learnerId}|${dayOf()}`;
  store.days[day] = (store.days[day] ?? 0) + 1;
  return row;
}
function purge() {
  const store = data();
  const limit = Date.now() - 90 * DAY;
  store.reports = store.reports.filter((report) => report.status === 'pending' ? Date.parse(report.createdAt) > Date.now() - 365 * DAY
    : Date.parse(report.decidedAt ?? report.createdAt) > limit);
  const yesterday = dayOf(Date.now() - 2 * DAY);
  for (const key of Object.keys(store.days)) if (key.split('|')[1] < yesterday) delete store.days[key];
}
/** Effacement du compte : ses signalements et ses compteurs disparaissent. */
export function eraseLexiconReports(learnerId: string) {
  const store = data();
  store.reports = store.reports.filter((report) => report.learnerId !== learnerId);
  for (const key of Object.keys(store.days)) if (key.startsWith(`${learnerId}|`)) delete store.days[key];
}

// ---------------------------------------------------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------------------------------------------------

async function page({ actor, query, request }: Context): Promise<LexiconPage> {
  requireEditor(actor);
  await loadCourseLibrary(request);
  const level = query.get('level') || 'A1';
  if (!LEVELS.includes(level)) throw invalid('Niveau inconnu.');
  const source = query.get('source') ?? '';
  const state = query.get('state') ?? '';
  const theme = query.get('theme') ?? '';
  if (source && !['course', 'team', 'report'].includes(source)) throw invalid('Source inconnue.');
  if (state && !['active', 'hidden'].includes(state)) throw invalid('État inconnu.');
  if (theme && theme !== 'none' && !themeList().some((item) => item.id === theme)) throw invalid('Thème inconnu.');
  const offsetText = query.get('offset') ?? '';
  if (offsetText && !/^\d{1,5}$/.test(offsetText)) throw invalid('offset : un nombre de 0 à 99 999.');
  const offset = Number(offsetText || 0);
  const needle = (query.get('q') ?? '').trim().toLocaleLowerCase('de');
  const all = lexiconEntries(true);
  const filtered = all.filter((entry) => entry.levelCode === level && (!source || entry.source === source) && (!state || entry.state === state)
    && (!theme || (theme === 'none' ? entry.themes.length === 0 : entry.themes.includes(theme)))
    && (!needle || [entry.word, entry.plural, entry.translation, entry.translationEn].some((value) => (value ?? '').toLocaleLowerCase('de').includes(needle))))
    .sort((a, b) => a.word.localeCompare(b.word, 'de') || a.key.localeCompare(b.key));
  const pending = data().reports.filter((report) => report.status === 'pending');
  const words = new Map<string, string>();
  for (const report of pending) if (!words.has(report.key)) words.set(report.key, report.levelCode);
  const levels = LEVEL_NAMES.map((code) => ({
    levelCode: code, published: true,
    added: data().rows.filter((row) => row.source !== 'course' && row.levelCode === code && row.state === 'active').length,
    hidden: all.filter((entry) => entry.levelCode === code && entry.state === 'hidden').length,
    reports: [...words.values()].filter((value) => value === code).length,
  }));
  return { levels, levelCode: level, total: filtered.length, offset, limit: PAGE, words: filtered.slice(offset, offset + PAGE), themes: themeList(),
    reasons: reasonList(), pendingReports: words.size };
}

/** Champs d'un mot écrit par l'équipe (LexiconService.checked). */
function checked(body: Json): Omit<RowRec, 'id' | 'source' | 'state' | 'updatedAt'> {
  const levelCode = text(body.levelCode, 2);
  if (!LEVELS.includes(levelCode)) throw invalid('Niveau inconnu.');
  const word = text(body.word, 60);
  if (!word || !WORD.test(word)) throw invalid('Le mot : des lettres seulement (60 au plus), sans article.');
  const article = text(body.article, 3) || null;
  if (article && !['der', 'die', 'das'].includes(article)) throw invalid('Article : der, die ou das.');
  if (['der', 'die', 'das'].includes(keyOf(word).split(' ')[0])) throw invalid('Écrivez le mot sans son article (choisissez-le à part).');
  const plural = text(body.plural, 60) || null;
  if (plural && !WORD.test(plural)) throw invalid('Le pluriel : des lettres seulement (60 au plus), sans article.');
  const partOfSpeech = text(body.partOfSpeech, 20) || (article ? 'noun' : 'other');
  if (!PARTS.includes(partOfSpeech)) throw invalid('Nature du mot inconnue.');
  if (article && partOfSpeech !== 'noun') throw invalid('Seul un nom a un article.');
  const translation = text(body.translation, 200);
  if (!translation || translation.length > 120) throw invalid('La traduction française : 1 à 120 caractères.');
  const translationEn = text(body.translationEn, 200) || null;
  if (translationEn && translationEn.length > 120) throw invalid('La traduction anglaise : 120 caractères au plus.');
  const themes = themesOf(body.themes, article);
  return { levelCode, word, article: article as RowRec['article'], plural, partOfSpeech, translation, translationEn, themes };
}
function themesOf(value: unknown, article: string | null): string[] {
  const list = Array.isArray(value) ? [...new Set(value.map(String))] : [];
  if (list.length > 6) throw invalid('6 thèmes au plus.');
  const known = new Set(themeList().map((item) => item.id));
  if (list.some((id) => !known.has(id))) throw invalid('Thème inconnu.');
  if (list.length && !article) throw invalid('Les thèmes de Stadt, Land, Fluss ne vont qu’aux noms, avec leur article.');
  return list;
}
const courseOf = (word: string, article: string | null) => courseWords().find((item) => identity(item.word, item.article) === identity(word, article)) ?? null;

async function add({ actor, body, request }: Context) {
  requireEditor(actor);
  await loadCourseLibrary(request);
  const word = checked(body);
  const course = courseOf(word.word, word.article);
  if (course) throw conflict(`Ce mot est déjà dans les cours (niveau ${course.levelCode}) : réglez-le dans la liste.`);
  if (data().rows.some((row) => identity(row.word, row.article) === identity(word.word, word.article))) throw conflict('Ce mot est déjà dans le lexique LinguaKlar.');
  const row: RowRec = { ...word, id: newId(), source: 'team', state: 'active', updatedAt: now() };
  data().rows.push(row);
  return { status: 201, body: entryOf(row) };
}
function rowOf(id: string) {
  const row = data().rows.find((item) => item.id === id.toLowerCase());
  if (!row) throw notFound('Mot introuvable dans le lexique LinguaKlar.');
  return row;
}
async function update({ actor, params, body, request }: Context) {
  requireEditor(actor);
  await loadCourseLibrary(request);
  const row = rowOf(params[0]);
  if (row.source === 'course') throw conflict('Un mot des cours se règle depuis la liste (thèmes, masquer).');
  const word = checked(body);
  const course = courseOf(word.word, word.article);
  if (course) throw conflict(`Ce mot est déjà dans les cours (niveau ${course.levelCode}).`);
  if (data().rows.some((item) => item.id !== row.id && identity(item.word, item.article) === identity(word.word, word.article))) {
    throw conflict('Ce mot est déjà dans le lexique LinguaKlar.');
  }
  Object.assign(row, word, { updatedAt: now() });
  return entryOf(row);
}
const setState = (state: LexiconState) => async ({ actor, params, request }: Context) => {
  requireEditor(actor);
  await loadCourseLibrary(request);
  const row = rowOf(params[0]);
  Object.assign(row, { state, updatedAt: now() });
  if (row.source === 'course') {
    const course = courseOf(row.word, row.article);
    return lexiconEntries(true).find((entry) => course && entry.key === identity(course.word, course.article)) ?? entryOf(row);
  }
  return entryOf(row);
};
async function course({ actor, body, request }: Context) {
  requireEditor(actor);
  await loadCourseLibrary(request);
  const levelCode = text(body.levelCode, 2);
  const word = text(body.word, 60);
  if (!LEVELS.includes(levelCode) || !word) throw invalid('Indiquez le mot des cours et son niveau.');
  const state = (text(body.state, 10) || 'active') as LexiconState;
  if (!['active', 'hidden'].includes(state)) throw invalid('État inconnu.');
  const article = text(body.article, 3) || null;
  const known = courseOf(word, article);
  if (!known) throw notFound('Ce mot n’est pas dans les cours publiés jusqu’à ce niveau.');
  const themes = body.themes === undefined || body.themes === null ? null : themesOf(body.themes, known.article);
  const store = data();
  let row = store.rows.find((item) => item.source === 'course' && identity(item.word, item.article) === identity(known.word, known.article));
  if (!row) {
    row = { id: newId(), levelCode: known.levelCode, word: known.word, article: known.article, plural: known.plural, partOfSpeech: known.partOfSpeech,
      translation: known.translation, translationEn: known.translationEn, themes: themes ?? [], source: 'course', state, updatedAt: now() };
    store.rows.push(row);
  } else {
    Object.assign(row, { state, updatedAt: now(), ...(themes ? { themes } : {}) });
  }
  return lexiconEntries(true).find((entry) => entry.key === identity(known.word, known.article)) as LexiconWord;
}

async function queue({ actor, request }: Context): Promise<LexiconQueue> {
  requireEditor(actor);
  await loadCourseLibrary(request);
  purge();
  const store = data();
  const groups = new Map<string, ReportRec[]>();
  for (const report of store.reports.filter((item) => item.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    groups.set(report.key, [...(groups.get(report.key) ?? []), report]);
  }
  const entries = lexiconEntries(true);
  const pending: LexiconReportGroup[] = [...groups.values()].map((group) => {
    const first = group[0];
    const level = group.reduce((best, report) => (rank(report.levelCode) < rank(best) ? report.levelCode : best), first.levelCode);
    return {
      id: first.id, word: first.word, levelCode: level, learners: new Set(group.map((report) => report.learnerId)).size,
      games: [...new Set(group.map((report) => report.game))], themes: [...new Set(group.flatMap((report) => (report.theme ? [report.theme] : [])))],
      letters: [...new Set(group.flatMap((report) => (report.letter && report.game === 'categories' ? [report.letter] : [])))],
      meanings: group.flatMap((report) => (report.meaning ? [report.meaning] : [])).slice(0, 5), firstAt: first.createdAt,
      lastAt: group[group.length - 1].createdAt, known: entries.find((entry) => keyOf(entry.word) === first.key) ?? null,
    };
  });
  const since = Date.now() - 30 * DAY;
  const decided: LexiconDecided[] = store.reports.filter((report) => report.status !== 'pending' && Date.parse(report.decidedAt ?? '') > since)
    .sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''))
    .map((report) => ({ id: report.id, word: report.word, status: report.status as 'accepted' | 'refused', reason: report.reason, levelCode: report.levelCode,
      game: report.game, decidedAt: report.decidedAt }));
  return { pending, decided, reasons: reasonList(), themes: themeList() };
}

function pendingGroup(id: string) {
  const report = data().reports.find((item) => item.id === id.toLowerCase());
  if (!report) throw notFound('Signalement introuvable.');
  if (report.status !== 'pending') throw conflict('Ce signalement est déjà décidé.');
  return data().reports.filter((item) => item.status === 'pending' && item.key === report.key);
}
function decide(group: ReportRec[], status: 'accepted' | 'refused', reason: string | null, wordId: string | null) {
  const at = now();
  for (const report of group) Object.assign(report, { status, reason, decidedAt: at, wordId });
}

async function accept({ actor, params, body, request }: Context) {
  requireEditor(actor);
  await loadCourseLibrary(request);
  const word = checked(body);
  const group = pendingGroup(params[0]);
  const store = data();
  const known = courseOf(word.word, word.article);
  let entry: LexiconWord;
  let wordId: string;
  if (known) {
    // Mot des cours : il reçoit les thèmes donnés (ligne de réglage), et il redevient actif.
    let row = store.rows.find((item) => item.source === 'course' && identity(item.word, item.article) === identity(known.word, known.article));
    if (!row) {
      row = { id: newId(), levelCode: known.levelCode, word: known.word, article: known.article, plural: known.plural, partOfSpeech: known.partOfSpeech,
        translation: known.translation, translationEn: known.translationEn, themes: [], source: 'course', state: 'active', updatedAt: now() };
      store.rows.push(row);
    }
    Object.assign(row, { themes: [...new Set([...row.themes, ...word.themes])], state: 'active', updatedAt: now() });
    wordId = row.id;
    entry = lexiconEntries(true).find((item) => item.key === identity(known.word, known.article)) as LexiconWord;
  } else {
    let row = store.rows.find((item) => identity(item.word, item.article) === identity(word.word, word.article));
    if (row) Object.assign(row, word, { themes: [...new Set([...row.themes, ...word.themes])], state: 'active', updatedAt: now() });
    else { row = { ...word, id: newId(), source: 'report', state: 'active', updatedAt: now() }; store.rows.push(row); }
    wordId = row.id;
    entry = entryOf(row);
  }
  decide(group, 'accepted', null, wordId);
  const shown = entry.article ? `${entry.article} ${entry.word}` : entry.word;
  for (const learnerId of new Set(group.map((report) => report.learnerId))) {
    if (learnerId === actor.id) continue;
    notify(learnerId, 'game_word_accepted', `Mot accepté : « ${shown} »`,
      `« ${shown} » compte désormais dans les jeux du niveau ${entry.levelCode}, dès votre prochaine partie. Les scores déjà enregistrés ne changent pas.`,
      '/espace/jeux', null);
  }
  return { status: 'accepted', reports: group.length, word: entry };
}

function refuse({ actor, params, body }: Context) {
  requireEditor(actor);
  const reason = typeof body.reason === 'string' ? body.reason : '';
  const known = REASONS.find(([id]) => id === reason);
  if (!known) throw invalid('Choisissez le motif du refus.');
  const group = pendingGroup(params[0]);
  decide(group, 'refused', reason, null);
  for (const learnerId of new Set(group.map((report) => report.learnerId))) {
    if (learnerId === actor.id) continue;
    notify(learnerId, 'game_word_refused', 'Mot signalé non retenu', `« ${group[0].word} » n’entre pas dans le lexique LinguaKlar : ${known[2]}.`, '/espace/jeux', null);
  }
  return { status: 'refused', reports: group.length, word: null };
}

/** Cloche de l'administration : mots signalés en attente (mots différents), avec le droit « Quiz LinguaKlar ». */
async function withTodo(context: Context) {
  const summary = await context.next() as { total: number; todo: { kind: string; count: number; link: string; detail?: unknown }[] } | null;
  if (!summary || !Array.isArray(summary.todo) || !editor(context.actor)) return summary;
  const words = new Set(data().reports.filter((report) => report.status === 'pending').map((report) => report.key)).size;
  if (!words) return summary;
  return { ...summary, todo: [...summary.todo, { kind: 'word_reports', count: words, link: '/espace/quiz-linguaklar/lexique?onglet=signalements', detail: null }],
    total: summary.total + words };
}

export const routes: Route[] = [
  ['GET', /^\/learning\/lexicon$/, page],
  ['POST', /^\/learning\/lexicon\/words$/, add],
  ['POST', new RegExp(`^/learning/lexicon/words/${UUID}$`), update],
  ['POST', new RegExp(`^/learning/lexicon/words/${UUID}/hide$`), setState('hidden')],
  ['POST', new RegExp(`^/learning/lexicon/words/${UUID}/restore$`), setState('active')],
  ['POST', /^\/learning\/lexicon\/course-words$/, course],
  ['GET', /^\/learning\/lexicon\/reports$/, queue],
  ['POST', new RegExp(`^/learning/lexicon/reports/${UUID}/accept$`), accept],
  ['POST', new RegExp(`^/learning/lexicon/reports/${UUID}/refuse$`), refuse],
  ['GET', /^\/notifications\/summary$/, withTodo],
];
