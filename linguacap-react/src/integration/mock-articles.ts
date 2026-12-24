/*
 * Simulateur · Der, die, das chrono (EVO-147), comme l'Apprentissage : noms admis au tirage (ArticleNouns), règle sûre
 * du genre d'un nom (SortGenders.rule, mêmes textes ; le simulateur n'a ni formes des verbes ni réservoir : les verbes
 * se reconnaissent à leur nature), réponses retenues et bilan (GameRules.articleTurns, articlesOutcome, articleTry).
 */

/** Nom d'un seul mot, traits d'union permis (die B1-Prüfung ; das Make-up exclu : minuscule après le trait). */
const NOUN = /^\p{Lu}[\p{Ll}ß\d]*(?:-\p{Lu}?[\p{Ll}ß\d]+)*$/u;
const MAX_WORD = 40;
const PLURAL_ONLY = ['eltern', 'geschwister', 'leute', 'ferien', 'kosten', 'schmerzen', 'unterlagen', 'beschwerden', 'personalien',
  'flitterwochen', 'spesen', 'masern', 'röteln', 'trümmer', 'zinsen', 'einkünfte', 'finanzen', 'immobilien', 'lebensmittel', 'möbel',
  'daten', 'pommes', 'spaghetti', 'shorts', 'jeans', 'alpen', 'papiere', 'haare', 'gebühren', 'kenntnisse', 'sachen', 'klamotten', 'wirren',
  'machenschaften', 'naturwissenschaften', 'geisteswissenschaften', 'sozialwissenschaften', 'lebensumstände', 'verhältnisse', 'niederlande',
  'usa'];
const FEMININE_SINGULAR = ['ung', 'heit', 'keit', 'schaft', 'ion', 'tät', 'ei', 'ie', 'ik', 'ur', 'in', 'enz', 'anz', 'nis'];
const PLURAL_ENDINGS = ['en', 'ern', 'er', 'n', 's'];
const BY_PERSON = ['angestellte', 'beschäftigte', 'befragte', 'bekannte', 'verwandte', 'erwachsene', 'jugendliche', 'deutsche', 'vorgesetzte',
  'abgeordnete', 'beamte', 'arbeitslose', 'obdachlose', 'freiwillige', 'gläubige', 'geflüchtete', 'verletzte', 'selbstständige', 'selbständige',
  'pflegebedürftige', 'betroffene', 'beteiligte', 'interessierte', 'hinterbliebene', 'behinderte', 'prominente', 'verlobte', 'geliebte',
  'ehrenamtliche', 'zugezogene', 'zugewanderte', 'verstorbene', 'gefangene', 'geschiedene', 'versicherte', 'erkrankte', 'berufstätige',
  'minderjährige', 'volljährige', 'heranwachsende', 'auszubildende', 'studierende', 'reisende', 'vorsitzende', 'alleinerziehende', 'lernende',
  'lehrende', 'teilnehmende', 'mitarbeitende', 'überlebende', 'anwesende', 'suchende', 'werktätige', 'kranke', 'fremde', 'liebste', 'tote',
  'alte', 'kleine', 'azubi', 'promi'];
const TWO_GENDERS = new Set(['teil', 'joghurt', 'jogurt', 'virus', 'bonbon', 'keks', 'laptop', 'blog', 'event', 'poster', 'ketchup', 'curry',
  'gummi', 'radio', 'cola', 'e-mail', 'mail', 'sms', 'spray', 'puzzle', 'filter', 'pyjama', 'gulasch', 'sellerie', 'paprika', 'dotter',
  'single', 'download', 'match', 'taxi', 'tram', 'zubehör', 'barock', 'abscheu', 'dschungel', 'cartoon', 'sakko', 'spargel']);
const TWO_GENDER_ENDINGS = ['meter', 'liter'];

export interface NounSource {
  word: string; article: string | null; translation: string; plural?: string | null; partOfSpeech?: string | null;
}
type Article = 'der' | 'die' | 'das';
const isArticle = (value: unknown): value is Article => value === 'der' || value === 'die' || value === 'das';
const lower = (value: string) => value.normalize('NFC').trim().toLocaleLowerCase('de');
const lastPart = (value: string) => (value.includes('-') ? value.slice(value.lastIndexOf('-') + 1) : value);

/** ArticleNouns.drawable : nom admis au tirage (sans regarder les autres contenus). */
export function articleDrawable(source: NounSource): boolean {
  if (!isArticle(source.article) || !source.word || !source.translation?.trim()) return false;
  const noun = source.word.normalize('NFC').trim();
  if (noun.length < 2 || noun.length > MAX_WORD || !NOUN.test(noun)) return false;
  const key = lower(noun);
  if (TWO_GENDERS.has(key) || TWO_GENDER_ENDINGS.some((ending) => key.endsWith(ending))) return false;
  if (BY_PERSON.some((word) => key === word || (word.length >= 6 && key.endsWith(word)))) return false;
  return !pluralOnly(key, source.article, source.plural ?? null, source.translation);
}
function pluralOnly(key: string, article: Article, plural: string | null, translation: string): boolean {
  if (article !== 'die') return false;
  const last = lastPart(key);
  if (PLURAL_ONLY.some((word) => last.endsWith(word))) return true;
  if (plural?.trim() && lower(plural) !== key) return false;
  const meaning = translation.trim().toLowerCase();
  return (meaning.startsWith('les ') || meaning.startsWith('des ')) && PLURAL_ENDINGS.some((ending) => last.endsWith(ending))
    && !FEMININE_SINGULAR.some((ending) => last.endsWith(ending));
}
/** GameContent.articleNouns : noms admis, ni écrits avec deux articles différents (der See, die See). */
export function articleNouns<T extends NounSource>(entries: T[]): T[] {
  const first = new Map<string, string>();
  const conflicts = new Set<string>();
  for (const entry of entries) {
    if (!entry.word || !isArticle(entry.article)) continue;
    const key = lower(entry.word);
    const before = first.get(key);
    if (before === undefined) first.set(key, entry.article);
    else if (before !== entry.article) conflicts.add(key);
  }
  return entries.filter((entry) => articleDrawable(entry) && !conflicts.has(lower(entry.word)));
}

// --- Règle du genre (SortGenders.rule, mêmes textes) ------------------------------------------------------------------

interface Ending { ending: string; article: Article; min: number; text: string; exceptions?: Record<string, Article>; exceptionLine?: string }
const SURE: Ending[] = [
  { ending: 'ung', article: 'die', min: 5, text: 'Les noms en -ung sont toujours féminins.' },
  { ending: 'heit', article: 'die', min: 5, text: 'Les noms en -heit et -keit sont toujours féminins.' },
  { ending: 'keit', article: 'die', min: 5, text: 'Les noms en -heit et -keit sont toujours féminins.' },
  { ending: 'schaft', article: 'die', min: 7, text: 'Les noms en -schaft sont toujours féminins.' },
  { ending: 'tion', article: 'die', min: 5, text: 'Les noms en -tion et -sion sont toujours féminins.' },
  { ending: 'sion', article: 'die', min: 5, text: 'Les noms en -tion et -sion sont toujours féminins.' },
  { ending: 'tät', article: 'die', min: 5, text: 'Les noms en -tät sont toujours féminins.' },
  { ending: 'ismus', article: 'der', min: 6, text: 'Les noms en -ismus sont toujours masculins.' },
  { ending: 'chen', article: 'das', min: 5, text: 'Les diminutifs en -chen et -lein sont toujours neutres, même pour une personne (das Mädchen).' },
  { ending: 'lein', article: 'das', min: 5, text: 'Les diminutifs en -chen et -lein sont toujours neutres, même pour une personne (das Mädchen).' },
  { ending: 'ment', article: 'das', min: 6, text: 'Les noms en -ment venus du latin sont presque tous neutres.', exceptions: { moment: 'der', zement: 'der' },
    exceptionLine: 'Exception : la plupart des noms en -ment sont neutres, mais der Moment et der Zement sont masculins.' },
];
const OTHER: Ending[] = [
  { ending: 'ling', article: 'der', min: 5, text: 'Les noms en -ling sont toujours masculins.' },
  { ending: 'ei', article: 'die', min: 5, text: 'Les noms en -ei sont féminins, souvent des lieux de métier (die Bäckerei).' },
  { ending: 'ie', article: 'die', min: 4, text: 'Les noms en -ie sont presque tous féminins.', exceptions: { knie: 'das' },
    exceptionLine: 'Exception : les noms en -ie sont presque tous féminins, mais das Knie est neutre.' },
  { ending: 'enz', article: 'die', min: 5, text: 'Les noms en -enz et -anz sont féminins.' },
  { ending: 'anz', article: 'die', min: 6, text: 'Les noms en -enz et -anz sont féminins.' },
  { ending: 'ik', article: 'die', min: 5, text: 'Les noms en -ik sont presque tous féminins.' },
  { ending: 'ur', article: 'die', min: 5, text: 'Les noms en -ur sont presque tous féminins.', exceptions: { abitur: 'das' },
    exceptionLine: 'Exception : les noms en -ur sont presque tous féminins, mais das Abitur est neutre.' },
  { ending: 'tum', article: 'das', min: 6, text: 'Les noms en -tum sont neutres, sauf der Irrtum et der Reichtum.', exceptions: { irrtum: 'der', reichtum: 'der' },
    exceptionLine: 'Exception : les noms en -tum sont neutres, sauf der Irrtum et der Reichtum.' },
  { ending: 'um', article: 'das', min: 5, text: 'Les noms en -um venus du latin sont neutres.' },
  { ending: 'or', article: 'der', min: 5, text: 'Les noms en -or venus du latin sont masculins.', exceptions: { labor: 'das' },
    exceptionLine: 'Exception : les noms en -or sont masculins, mais das Labor est neutre.' },
  { ending: 'ist', article: 'der', min: 6, text: 'Les noms de personnes en -ist sont masculins (au féminin : -istin).' },
  { ending: 'eur', article: 'der', min: 5, text: 'Les noms en -eur venus du français sont masculins.' },
  { ending: 'ig', article: 'der', min: 5, text: 'Les noms en -ig sont masculins.' },
];
const E_PERSONS = new Set(['junge', 'kollege', 'kunde', 'neffe', 'experte', 'franzose', 'löwe', 'affe', 'hase', 'bote', 'zeuge', 'riese', 'laie', 'pate', 'rabe']);
const E_MASCULINE = new Set(['name', 'buchstabe', 'gedanke', 'glaube', 'käse', 'friede', 'wille', 'same', 'funke']);
const E_NEUTER = new Set(['auge', 'ende', 'interesse', 'gebäude', 'gemüse', 'gebirge', 'getreide', 'finale']);
const DAYS = new Set(['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonnabend', 'sonntag']);
const MONTHS = new Set(['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']);
const SEASONS = new Set(['frühling', 'sommer', 'herbst', 'winter']);
const DAY_PARTS = new Set(['morgen', 'vormittag', 'mittag', 'nachmittag', 'abend']);
const POINTS = new Set(['norden', 'süden', 'osten', 'westen']);
const WEATHER = new Set(['regen', 'schnee', 'wind', 'nebel', 'sturm', 'hagel', 'frost']);
const NOT_AGENTS = new Set(['fehler', 'schauer', 'messer', 'kater', 'zimmer', 'teller']);
/** Rien à dire : le mot relève d'une règle que son article contredit. */
const NONE = Symbol('none');
type Found = string | typeof NONE | null;

/** Mots des contenus (SortGames.Lexicon) : genres et formes des noms, pluriels, infinitifs et radicaux, autres mots. */
export interface GenderLexicon { articles: Map<string, Article>; forms: Map<string, string>; known: Set<string>; infinitives: Set<string> }
export function genderLexicon(entries: NounSource[]): GenderLexicon {
  const lexicon: GenderLexicon = { articles: new Map(), forms: new Map(), known: new Set(), infinitives: new Set() };
  for (const entry of entries) {
    if (!entry.word) continue;
    const text = entry.word.normalize('NFC').trim();
    const key = lower(text);
    if (isArticle(entry.article) && !text.includes(' ')) {
      if (!lexicon.articles.has(key)) { lexicon.articles.set(key, entry.article); lexicon.forms.set(key, text); }
      lexicon.known.add(key);
      if (entry.plural && !entry.plural.includes(' ')) lexicon.known.add(lower(entry.plural));
      continue;
    }
    if (entry.partOfSpeech === 'verb' && /^(sich )?[a-zäöüß]+n$/u.test(key)) {
      const verb = key.replace('sich ', '');
      lexicon.infinitives.add(verb);
      const stem = verb.endsWith('en') && verb.length > 3 ? verb.slice(0, -2) : verb.endsWith('n') && verb.length > 2 ? verb.slice(0, -1) : null;
      if (stem && stem.length >= 3) lexicon.known.add(stem);
      continue;
    }
    if (!text.includes(' ') && text.length >= 2) lexicon.known.add(key);
  }
  return lexicon;
}
const capitalized = (value: string) => (value ? value.charAt(0).toLocaleUpperCase('de') + value.slice(1) : '');
const formOf = (lexicon: GenderLexicon, noun: string) => lexicon.forms.get(lower(noun)) ?? capitalized(noun);
const plain = (value: string) => value.replace(/äu/g, 'au').replace(/Äu/g, 'Au').replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u')
  .replace(/Ä/g, 'A').replace(/Ö/g, 'O').replace(/Ü/g, 'U');

/** Règle sûre du genre d'un nom, ou null (aucune, ou l'article la contredit) : SortGenders.rule. */
export function genderRule(noun: string, article: Article, lexicon: GenderLexicon): string | null {
  const key = lower(noun);
  const last = lastPart(key);
  const steps: (() => Found)[] = [
    () => meaning(last, article),
    () => ending(SURE, last, article),
    () => compound(noun, article, lexicon),
  ];
  for (const step of steps) {
    const found = step();
    if (found !== null) return found === NONE ? null : found;
  }
  if (article === 'das' && lexicon.infinitives.has(last) && !key.includes('-')) {
    return `Un verbe à l’infinitif employé comme nom est toujours neutre : ${last} → das ${noun}.`;
  }
  const agent = agentRule(noun, last, article, lexicon);
  if (agent) return agent;
  const person = feminine(noun, last, article, lexicon);
  if (person !== null) return person === NONE ? null : person;
  if (last.endsWith('nis') && last.length >= 6) {
    return article === 'der' ? null : 'Les noms en -nis sont neutres ou féminins : ils s’apprennent avec leur article.\nLe plus souvent neutres (das Ergebnis), parfois féminins (die Erlaubnis).';
  }
  const other = ending(OTHER, last, article);
  if (other !== null) return other === NONE ? null : other;
  return finalE(last, article);
}
function meaning(last: string, article: Article): Found {
  let line: string;
  if (DAYS.has(last)) line = 'Les jours de la semaine sont tous masculins (der Montag, der Mittwoch), comme der Tag.';
  else if (MONTHS.has(last)) line = 'Les mois sont tous masculins : der Januar, der Mai, der Dezember.';
  else if (SEASONS.has(last)) line = 'Les saisons sont toutes masculines : der Frühling, der Sommer, der Herbst, der Winter.';
  else if (DAY_PARTS.has(last)) line = 'Les moments de la journée sont masculins (der Morgen, der Mittag, der Abend), sauf die Nacht.';
  else if (POINTS.has(last)) line = 'Les points cardinaux sont masculins : der Norden, der Süden, der Osten, der Westen.';
  else if (WEATHER.has(last)) line = 'Beaucoup de mots de la météo sont masculins : der Regen, der Schnee, der Wind (mais das Gewitter).';
  else if (last === 'nacht') return article === 'die' ? 'Exception : les moments de la journée sont masculins (der Morgen, der Abend), mais die Nacht est féminin.' : NONE;
  else return null;
  return article === 'der' ? line : NONE;
}
function ending(endings: Ending[], last: string, article: Article): Found {
  for (const rule of endings) {
    if (!last.endsWith(rule.ending) || last.length < rule.min) continue;
    if (rule.ending === 'um' && (last.endsWith('aum') || last.endsWith('tum'))) continue;
    if (rule.ending === 'ig' && last.endsWith('eig')) continue;
    if (rule.article === article) return rule.text;
    if (rule.exceptions?.[last] === article) return rule.exceptionLine ?? NONE;
    return NONE;
  }
  return null;
}
function headArticle(head: string, lexicon: GenderLexicon): Article | null {
  if (head.length < 3) return null;
  const known = lexicon.articles.get(head);
  if (known) return known;
  if (E_PERSONS.has(head) || E_MASCULINE.has(head)) return 'der';
  if (E_NEUTER.has(head)) return 'das';
  return null;
}
function compoundStart(start: string, lexicon: GenderLexicon): boolean {
  if (start.length < 3) return false;
  if (lexicon.known.has(start)) return true;
  return ['s', 'es', 'n', 'en', 'e', 'er', 'ens'].some((link) => start.endsWith(link) && start.length - link.length >= 3
    && lexicon.known.has(start.slice(0, start.length - link.length)));
}
function compound(noun: string, article: Article, lexicon: GenderLexicon): Found {
  const key = lower(noun);
  const rule = (head: string, headGender: Article) => (headGender === article
    ? `${noun} est un nom composé : il prend le genre de son dernier mot, ${headGender} ${formOf(lexicon, head)}.` : NONE);
  const dash = key.lastIndexOf('-');
  if (dash > 0 && dash < key.length - 3) {
    const head = key.slice(dash + 1);
    const gender = headArticle(head, lexicon);
    if (gender) return rule(noun.normalize('NFC').trim().slice(dash + 1), gender);
  }
  const flat = key.replace(/-/g, '');
  for (let split = 3; split <= flat.length - 3; split++) {
    const head = flat.slice(split);
    const gender = headArticle(head, lexicon);
    if (!gender || !compoundStart(flat.slice(0, split), lexicon)) continue;
    return rule(head, gender);
  }
  return null;
}
function agentRule(noun: string, last: string, article: Article, lexicon: GenderLexicon): string | null {
  if (article !== 'der' || !last.endsWith('er') || last.length < 5 || NOT_AGENTS.has(last) || noun.includes('-')) return null;
  const stem = last.slice(0, -2);
  for (const candidate of [stem, plain(stem)]) {
    for (const verb of [`${candidate}en`, `${candidate}n`]) {
      if (lexicon.infinitives.has(verb)) return `${noun} vient du verbe ${verb} : un nom en -er tiré d’un verbe, qui désigne une personne ou un appareil, est masculin.`;
    }
  }
  return null;
}
function feminine(noun: string, last: string, article: Article, lexicon: GenderLexicon): Found {
  if (!last.endsWith('in') || last.length < 6 || noun.includes('-')) return null;
  const base = noun.slice(0, -2);
  for (const candidate of [base, `${base}e`, plain(base), `${plain(base)}e`]) {
    if (lexicon.articles.get(lower(candidate)) === 'der') {
      if (article !== 'die') return NONE;
      return `Le suffixe -in forme le nom d’une femme (der ${formOf(lexicon, candidate)} → die ${noun}) : il est toujours féminin.`;
    }
  }
  if (/(erin|istin|orin|eurin|antin|entin)$/u.test(last) && article === 'die') return 'Le suffixe -in forme le nom d’une femme (die Lehrerin) : il est toujours féminin.';
  return null;
}
function finalE(last: string, article: Article): string | null {
  if (!last.endsWith('e') || last.endsWith('ee') || last.length < 4) return null;
  if (article === 'die') return 'La grande majorité des noms en -e sont féminins.\nExceptions courantes : des masculins (der Name, der Junge, der Kollege) et quelques neutres (das Auge, das Ende).';
  if (article === 'der' && E_PERSONS.has(last)) {
    return 'Exception : la plupart des noms en -e sont féminins, mais celui-ci est masculin.\nC’est le cas de beaucoup de noms masculins de personnes ou d’animaux (der Junge, der Kollege, der Löwe).';
  }
  if (article === 'der' && E_MASCULINE.has(last)) return 'Exception : la plupart des noms en -e sont féminins, mais celui-ci est masculin.\nComme der Name, der Buchstabe et der Gedanke.';
  if (article === 'das' && E_NEUTER.has(last)) {
    return `Exception : la plupart des noms en -e sont féminins, mais celui-ci est neutre.\n${last.startsWith('ge')
      ? 'C’est souvent le cas des noms en Ge-…-e (das Gebäude, das Gemüse).' : 'Comme das Auge, das Ende et das Interesse.'}`;
  }
  return null;
}

// --- Réponses et bilan (GameRules, EVO-147) ---------------------------------------------------------------------------

/** Points du retour d'un nom manqué retrouvé ; autres réponses au moins entre un nom manqué et son retour. */
export const ARTICLES_RECOVERED = 5;
export const ARTICLES_RETURN_GAP = 2;
const CUTOFF_MS = 60_500;
export interface ArticleAttempt { choice?: string | null; correct: boolean; atMs: number }
export interface ArticleTurn { itemId: string; atMs: number; choice: string | null; correct: boolean; back: boolean }
interface SentAnswer { itemId: string; answer?: unknown; atMs?: number | null }

/**
 * Réponses retenues dans l'ordre du temps : vérifiées au fil du jeu, puis celles envoyées à la fin pour un nom sans
 * réponse vérifiée (ou un retour non vérifié) ; un nom compte une fois, manqué il peut revenir une fois après au moins
 * deux autres réponses ; après 60,5 s : drapeau late.
 */
export function articleTurns(items: { id: string; answer?: string }[], stored: Record<string, ArticleAttempt[]>, sent: SentAnswer[], flags: Set<string>): ArticleTurn[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  interface Raw { itemId: string; atMs: number; choice: string | null; correct: boolean | null; order: number }
  const checked = new Map<string, Raw[]>();
  let order = 0;
  for (const item of items) {
    const list = (stored[item.id] ?? []).slice(0, 2).map((attempt): Raw => ({ itemId: item.id, atMs: Math.max(0, attempt.atMs || 0),
      choice: typeof attempt.choice === 'string' ? attempt.choice : null, correct: Boolean(attempt.correct), order: order++ }));
    if (list.length) checked.set(item.id, list);
  }
  const raws: Raw[] = [...checked.values()].flat();
  const seen = new Map<string, number>();
  for (const answer of sent) {
    if (!answer || !byId.has(answer.itemId)) continue;
    const at = Math.max(0, Number(answer.atMs) || 0);
    if (at > CUTOFF_MS) { flags.add('late'); continue; }
    const index = seen.get(answer.itemId) ?? 0;
    seen.set(answer.itemId, index + 1);
    if (index < (checked.get(answer.itemId)?.length ?? 0)) continue;
    const text = typeof answer.answer === 'string' ? answer.answer.trim().toLowerCase() : null;
    raws.push({ itemId: answer.itemId, atMs: at, choice: text, correct: null, order: order++ });
  }
  raws.sort((a, b) => a.atMs - b.atMs || a.order - b.order);
  const answered = new Map<string, number>();
  const firstAt = new Map<string, number>();
  const firstRight = new Map<string, boolean>();
  const turns: ArticleTurn[] = [];
  for (const raw of raws) {
    const item = byId.get(raw.itemId);
    const right = raw.correct ?? (Boolean(item?.answer) && item?.answer === raw.choice);
    const count = answered.get(raw.itemId) ?? 0;
    if (count === 0) {
      answered.set(raw.itemId, 1);
      firstAt.set(raw.itemId, turns.length);
      firstRight.set(raw.itemId, right);
      turns.push({ itemId: raw.itemId, atMs: raw.atMs, choice: raw.choice, correct: right, back: false });
      continue;
    }
    const back = count === 1 && !firstRight.get(raw.itemId) && turns.length - (firstAt.get(raw.itemId) ?? 0) - 1 >= ARTICLES_RETURN_GAP;
    if (!back) continue;
    answered.set(raw.itemId, 2);
    turns.push({ itemId: raw.itemId, atMs: raw.atMs, choice: raw.choice, correct: right, back: true });
  }
  return turns;
}
export const articlePoints = (turn: ArticleTurn) => (turn.back ? (turn.correct ? ARTICLES_RECOVERED : 0) : turn.correct ? 10 : -5);
/** Réponses retenues, gardées sous la forme des réponses vérifiées. */
export function articleAttempts(turns: ArticleTurn[]): Record<string, ArticleAttempt[]> {
  const attempts: Record<string, ArticleAttempt[]> = {};
  for (const turn of turns) (attempts[turn.itemId] ??= []).push({ choice: turn.choice, correct: turn.correct, atMs: turn.atMs });
  return attempts;
}
/** Réponse vérifiée possible : 0 pour la première, 1 pour le retour d'un nom manqué, -1 sinon (GameRules.articleTry). */
export function articleTry(itemId: string, attempts: Record<string, ArticleAttempt[]>): number {
  const list = attempts[itemId] ?? [];
  if (!list.length) return 0;
  if (list.length > 1 || list[0].correct) return -1;
  const missedAt = list[0].atMs;
  const since = Object.entries(attempts).filter(([id]) => id !== itemId).flatMap(([, tries]) => tries).filter((attempt) => attempt.atMs > missedAt).length;
  return since >= ARTICLES_RETURN_GAP ? 1 : -1;
}
/** Progression en direct (LiveRaceRules.articles) : noms répondus, justes du premier coup, points, série, dernier coup. */
export function articleProgress(turns: ArticleTurn[]) {
  let answered = 0;
  let correct = 0;
  let score = 0;
  let streak = 0;
  let last: boolean | null = null;
  for (const turn of turns) {
    if (!turn.back) { answered++; if (turn.correct) correct++; }
    score += articlePoints(turn);
    streak = turn.correct ? streak + 1 : 0;
    last = turn.correct;
  }
  return { answered, correct, score: Math.max(0, score), streak, last };
}
