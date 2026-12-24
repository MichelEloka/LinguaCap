/**
 * Phrase en désordre (EVO-147), comme SentenceOrder.java au service Apprentissage : une phrase n'entre au tirage que si
 * l'ordre attendu est le seul juste (groupes, places fixes, noms qui pourraient s'échanger ; le doute écarte toujours),
 * règle d'ordre des mots quand elle est sûre, place juste de chaque morceau. Cas partagés : contracts/sentence-order.json.
 */

const words = (text: string) => new Set(text.trim().split(/\s+/));

const SUBJECT = words('ich du er sie es wir ihr man');
const RIGID_PRONOUNS = words('ich du er sie es wir man');
const OBJECT_PRON = words('mich dich ihn uns euch mir dir ihm ihnen sich');
const DETERMINERS = words(`der die das den dem des ein eine einen einem einer eines kein keine keinen keinem keiner keines
 mein meine meinen meinem meiner meines dein deine deinen deinem deiner deines sein seine seinen seinem seiner seines
 ihr ihre ihren ihrem ihrer ihres unser unsere unseren unserem unserer unseres euer eure euren eurem eurer eures
 dieser diese dieses diesen diesem jeder jede jedes jeden jedem welcher welche welches welchen welchem
 alle allen aller alles viele vielen vieler einige einigen mehrere manche manchen beide beiden solche solchen`);
const PREPOSITIONS = words(`an am ans auf aufs aus bei beim bis durch durchs für fürs gegen hinter hinterm im in ins mit nach neben
 ohne seit über überm übers um ums unter unterm vom von vor vorm zu zum zur zwischen wegen trotz während laut gegenüber außer
 innerhalb außerhalb statt dank gemäß entlang ab`);
const NUMBERS = words(`null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn
 siebzehn achtzehn neunzehn zwanzig dreißig vierzig fünfzig sechzig siebzig achtzig neunzig hundert tausend halb einhundert`);
const DEGREE = words('sehr ganz ziemlich so besonders extrem total echt recht etwas');
const SUBORDINATORS = words('weil dass wenn ob obwohl nachdem bevor sobald falls damit als während seit seitdem bis da indem ohne');
const RELATIVES = words('der die das dem den deren dessen denen wo was wer welche welcher welches welchen welchem worauf woran womit wofür');
const COORDINATORS = words('und oder aber denn sondern doch sowie bzw. beziehungsweise');
const WWORDS = words('wer wen wem wessen was wo wohin woher wann warum wieso weshalb wie welche welcher welches welchen welchem womit wofür worauf woran wozu');
const ADVERBS = words(`heute morgen gestern übermorgen vorgestern jetzt nun dann danach davor zuerst zuletzt später bald gleich sofort
 hier da dort drüben draußen drinnen oben unten vorne hinten links rechts geradeaus überall nirgends irgendwo
 immer oft manchmal nie niemals selten meistens häufig ständig wieder noch schon erst nur auch sogar fast kaum etwa ungefähr genau
 leider gern gerne lieber am liebsten bitte vielleicht natürlich sicher bestimmt wirklich eigentlich wahrscheinlich hoffentlich
 nicht zusammen allein früher vorher nachher endlich plötzlich trotzdem deshalb deswegen darum daher also außerdem dafür dabei damals
 inzwischen gerade morgens abends mittags nachts vormittags nachmittags montags dienstags mittwochs donnerstags freitags samstags sonntags
 einmal zweimal mal ja nein doch eben halt wohl lange kurz schnell langsam gut schlecht viel mehr weniger online direkt einfach unbedingt
 jedenfalls ebenfalls zunächst anschließend schließlich übrigens tatsächlich insgesamt hin her weg heim`);
const FINITE = words(`bin bist ist sind seid war warst waren wart sei wäre wären habe hast hat haben habt hatte hattest hatten hattet hätte hätten
 werde wirst wird werden werdet wurde wurdest wurden würde würdest würden würdet kann kannst können könnt konnte konnten könnte könnten
 muss musst müssen müsst musste mussten müsste darf darfst dürfen dürft durfte dürfte soll sollst sollen sollt sollte sollten
 will willst wollen wollt wollte wollten mag magst mögen mögt mochte möchte möchtest möchten möchtet gibt gab geht ging kommt kam
 gehe gehst gehen komme kommst kommen heiße heißt heißen weiß weißt wissen tut tue tun`);
const MODALS = words(`kann kannst können könnt konnte konnten könnte könnten muss musst müssen müsst musste mussten müsste darf darfst
 dürfen dürft durfte dürfte soll sollst sollen sollt sollte sollten will willst wollen wollt wollte wollten möchte möchtest möchten möchtet`);
const HABEN = words('habe hast hat haben habt');
const SEIN = words('bin bist ist sind seid war warst waren wart');
const SAFE_SUBORDINATORS = words('weil dass wenn ob obwohl nachdem bevor sobald falls seitdem');
const NOT_OPENERS = words('bitte ja nein doch');
const TIME_HEADS = words('heute morgen gestern');
const TIME_NOUNS = words('früh abend morgen mittag nachmittag vormittag nacht');
const WIE = words('viel viele vielen lange oft spät alt groß weit teuer schnell');
const CONTRACTIONS = words('am im ins ans aufs beim vom zum zur durchs fürs ums hinterm überm unterm vorm');
const TIME_WORDS = words(`Montag Dienstag Mittwoch Donnerstag Freitag Samstag Sonntag Wochenende Morgen Vormittag Mittag Nachmittag
 Abend Nacht Tag Tage Tagen Woche Wochen Monat Monate Monaten Jahr Jahre Jahren Uhr Stunde Stunden Minute Minuten Sekunden Viertel
 Januar Februar März April Mai Juni Juli August September Oktober November Dezember Frühling Sommer Herbst Winter Anfang Ende`);
const CLUSTER_WORDS = new Set(['sein', 'werden', 'haben', 'worden', 'gewesen', 'lassen']);
const SEPARABLE_PREFIXES = ['zurück', 'zusammen', 'weiter', 'vorbei', 'heraus', 'herein', 'hinaus', 'fest', 'fern', 'los', 'statt', 'teil',
  'ab', 'an', 'auf', 'aus', 'bei', 'ein', 'mit', 'nach', 'vor', 'weg', 'zu', 'her', 'hin', 'um', 'durch'];
const OBJECT_WORDS = ['sich', 'etwas', 'jemanden', 'jemandem'];
const FORMAL = /^(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres)$/u;
const PARTICIPLE = /^ge\p{Ll}{2,}(t|en)$/u;
const INFINITIVE = /(en|ern|eln)$/u;

const nfc = (value: string) => value.normalize('NFC');
const bare = (token: string) => nfc(token).replace(/^[„"«(]+/u, '').replace(/[.,!?;:…»"“)]+$/u, '');
const lower = (token: string) => bare(token).toLocaleLowerCase('de');
const upper = (token: string) => /^\p{Lu}/u.test(bare(token));
const ends = (token: string) => /[,.!?]$/u.test(token);
const adjectiveLike = (word: string) => /^\p{Ll}[\p{Ll}ß]*(e|en|er|es|em)$/u.test(word);
const multi = (token: string) => /\s/u.test(token.trim());
const normalize = (value: string) => nfc(value).trim().replace(/\s+/g, ' ');

/** Mot du cours : nom (genre, pluriel) ou verbe. */
export interface CourseWord { word: string | null; article?: string | null; plural?: string | null; partOfSpeech?: string | null }

/** Ce que le cours apprend sur ses mots : formes des verbes, mots vus en minuscules, genre des noms (composés compris). */
export class SentenceContext {
  readonly verbs = new Set<string>();
  readonly seenLower = new Set<string>();
  readonly genders = new Map<string, string>();
  private nouns: string[] = [];

  static of(entries: CourseWord[], sentences: string[]): SentenceContext {
    const context = new SentenceContext();
    for (const entry of entries) {
      if (!entry.word) continue;
      const text = nfc(entry.word).trim();
      if (entry.partOfSpeech === 'noun' && entry.article && text && !/\s/.test(text)) {
        context.genders.set(text, entry.article);
        const plural = entry.plural ? nfc(entry.plural).trim() : '';
        if (plural && !/\s/.test(plural) && /\p{L}/u.test(plural)) context.genders.set(plural, 'pl');
      }
      if (entry.partOfSpeech === 'verb') context.addVerb(text);
    }
    for (const sentence of sentences) {
      for (const raw of nfc(sentence).trim().split(/\s+/)) {
        const clean = raw.replace(/[.,!?;:]+$/u, '');
        if (clean && /^\p{Ll}/u.test(clean)) context.seenLower.add(clean);
      }
    }
    context.nouns = [...context.genders.keys()].filter((noun) => noun.length >= 4)
      .sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
    return context;
  }

  private addVerb(text: string) {
    const parts = lower(text).split(/\s+/).filter((part) => part && !OBJECT_WORDS.includes(part));
    const infinitive = parts[parts.length - 1];
    if (!infinitive || !INFINITIVE.test(infinitive)) return;
    const bases = [infinitive, ...SEPARABLE_PREFIXES.filter((prefix) => infinitive.startsWith(prefix) && infinitive.length > prefix.length + 3)
      .map((prefix) => infinitive.slice(prefix.length))];
    for (const base of bases) {
      const stem = base.endsWith('en') ? base.slice(0, -2) : base.slice(0, -1);
      const extra = /[td]$/.test(stem) || /[^aeiouhlr][mn]$/.test(stem) ? 'e' : '';
      for (const form of [`${stem}e`, `${stem}${extra}st`, `${stem}${extra}t`, base]) this.verbs.add(form);
    }
  }

  gender(word: string): string | null {
    const known = this.genders.get(word);
    if (known) return known;
    if (word.endsWith('n') && this.genders.get(word.slice(0, -1)) === 'pl') return 'pl';
    for (const cut of ['es', 's']) {
      if (!word.endsWith(cut)) continue;
      const base = this.genders.get(word.slice(0, -cut.length));
      if (base === 'der' || base === 'das') return base;
    }
    const low = word.toLocaleLowerCase('de');
    const hit = this.nouns.find((noun) => noun.length < word.length && low.endsWith(noun.toLocaleLowerCase('de')));
    return hit ? this.genders.get(hit) ?? null : null;
  }
}

const EMPTY = new SentenceContext();

interface Clause { start: number; tokens: string[]; units: string[][]; ambiguous: boolean }

function units(start: number, tokens: string[]): Clause {
  const out: string[][] = [];
  let open: { kind: 'np' | 'time' | 'wie'; tokens: string[]; noun: boolean; adjectives: number } | null = null;
  let ambiguous = false;
  const close = () => {
    if (!open) return;
    const list = open.tokens;
    if (open.kind === 'np' && !open.noun && list.length > 1) {
      let head = [list[0]];
      for (const token of list.slice(1)) {
        if (adjectiveLike(lower(token)) && !NUMBERS.has(lower(token))) { out.push(head); head = [token]; } else head.push(token);
      }
      out.push(head);
    } else out.push(list);
    if (open.adjectives >= 2 && open.noun) ambiguous = true;
    open = null;
  };
  const push = (token: string) => { open?.tokens.push(token); if (ends(token)) close(); };
  tokens.forEach((token, offset) => {
    const index = start + offset;
    if (multi(token)) { close(); out.push([token]); return; }
    const b = lower(token);
    const cap = upper(token) && index > 0;
    const formal = FORMAL.test(bare(token));
    if (open && open.kind === 'wie') {
      if (WIE.has(b)) { push(token); close(); return; }
      close();
    } else if (open && open.kind === 'time') {
      if (TIME_NOUNS.has(b)) { push(token); close(); return; }
      close();
    } else if (open) {
      const first = lower(open.tokens[0]);
      const onlyPrep = open.tokens.length === 1 && PREPOSITIONS.has(first);
      if (cap && !formal && !DETERMINERS.has(b)) { open.noun = true; push(token); close(); return; }
      if (SUBJECT.has(b) || OBJECT_PRON.has(b) || (formal && !DETERMINERS.has(b))) {
        if (onlyPrep) { open.noun = true; push(token); close(); return; }
        close();
      } else if (DETERMINERS.has(b) && onlyPrep) { push(token); return; }
      else if (NUMBERS.has(b)) { push(token); return; }
      else if (TIME_HEADS.has(b) && onlyPrep) { open.kind = 'time'; push(token); return; }
      else if (DEGREE.has(b) && !ends(token)) { push(token); return; }
      else if (adjectiveLike(b) && !ADVERBS.has(b) && !FINITE.has(b) && !COORDINATORS.has(b) && !SUBORDINATORS.has(b) && !PREPOSITIONS.has(b)) {
        open.adjectives++; push(token); return;
      } else close();
    }
    if (ends(token)) { out.push([token]); return; }
    if (PREPOSITIONS.has(b) || DETERMINERS.has(b)) { open = { kind: 'np', tokens: [token], noun: false, adjectives: 0 }; return; }
    if (TIME_HEADS.has(b)) { open = { kind: 'time', tokens: [token], noun: false, adjectives: 0 }; return; }
    if (b === 'wie') { open = { kind: 'wie', tokens: [token], noun: false, adjectives: 0 }; return; }
    out.push([token]);
  });
  close();
  return { start, tokens, units: out, ambiguous };
}

function clauses(tokens: string[]): Clause[] {
  const last = tokens.length - 1;
  const list: Clause[] = [];
  let current: string[] = [];
  let start = 0;
  tokens.forEach((token, index) => {
    current.push(token);
    if (token.endsWith(',') && index < last) { list.push(units(start, current)); current = []; start = index + 1; }
  });
  if (current.length) list.push(units(start, current));
  return list;
}

function shape(list: string[][], context: SentenceContext) {
  const single = (index: number) => index >= 0 && index < list.length && list[index].length === 1 && !multi(list[index][0]);
  return {
    single,
    subject: (index: number) => single(index) && (RIGID_PRONOUNS.has(lower(list[index][0])) || bare(list[index][0]) === 'Sie'),
    verb: (index: number) => single(index) && (FINITE.has(lower(list[index][0])) || context.verbs.has(lower(list[index][0]))),
    text: (index: number) => bare(list[index].join(' ')),
  };
}

const verbLike = (word: string, context: SentenceContext) => FINITE.has(word) || context.verbs.has(word) || PARTICIPLE.test(word)
  || SEPARABLE_PREFIXES.includes(word);
const clusterVerb = (word: string, context: SentenceContext) => !ADVERBS.has(word)
  && (PARTICIPLE.test(word) || (context.verbs.has(word) && INFINITIVE.test(word)) || CLUSTER_WORDS.has(word));

const startOnly = (head: string, context: SentenceContext) => {
  const t0 = lower(head);
  return !FORMAL.test(bare(head)) && (SUBJECT.has(t0) || OBJECT_PRON.has(t0) || DETERMINERS.has(t0) || PREPOSITIONS.has(t0)
    || ADVERBS.has(t0) || WWORDS.has(t0) || SUBORDINATORS.has(t0) || FINITE.has(t0) || context.verbs.has(t0) || context.seenLower.has(t0));
};

/** Contrôle d'une phrase donnée par ses morceaux dans l'ordre juste : ordre unique ou non, et pourquoi. */
export function analyseSentence(tokens: string[], context: SentenceContext = EMPTY): { unique: boolean; reason: string | null } {
  const no = (reason: string) => ({ unique: false, reason });
  if (tokens.length < 3) return no('short');
  const last = tokens.length - 1;
  const pinned = /[.!?]$/u.test(tokens[last]);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!/[\p{L}\d]/u.test(token) || /[;:()„“"«»–—]/u.test(token)) return no('punct');
    if (/[.!?…]\s/u.test(token)) return no('sentences');
    if (i < last && /[.!?…]$/u.test(token)) return no('sentences');
  }
  const commas = tokens.filter((token, index) => index < last && token.endsWith(',')).length + tokens.filter((token) => /,\s/u.test(token)).length;
  if (commas > 1) return no('commas');
  if (!upper(tokens[0])) return no('start');
  for (let i = 0; i < tokens.length; i++) {
    const parts = tokens[i].trim().split(/\s+/);
    if (parts.some((part) => COORDINATORS.has(lower(part))) && !(i === last - 1 && pinned && parts.length === 1)) return no('coordination');
  }
  const parts = clauses(tokens);
  if (parts.some((part) => part.ambiguous)) return no('adjectives');
  let starters = 0;
  for (const part of parts) {
    let index = part.start;
    for (const unit of part.units) {
      if (!(index + unit.length - 1 === last && pinned) && upper(unit[0])) starters++;
      index += unit.length;
    }
  }
  const head = tokens[0].trim().split(/\s+/)[0];
  const opening = startOnly(head, context);
  if (starters > 1 && !opening) return no('starter');
  const heads: { unit: number; word: string; kind: string; time: boolean }[] = [];
  for (const part of parts) {
    let index = part.start;
    for (const unit of part.units) {
      const unitWords = unit.flatMap((token) => token.trim().split(/\s+/));
      const lead = lower(unitWords[0]);
      const kind = PREPOSITIONS.has(lead) ? (CONTRACTIONS.has(lead) || (unitWords.length > 1 && DETERMINERS.has(lower(unitWords[1]))) ? 'pp' : 'bare') : 'np';
      unitWords.forEach((word, w) => {
        if ((index === 0 && w === 0 && opening) || !upper(word) || FORMAL.test(bare(word)) || /[,.!?]$/u.test(word)) return;
        heads.push({ unit: index, word: bare(word), kind, time: TIME_WORDS.has(bare(word)) });
      });
      index += unit.length;
    }
  }
  for (let i = 0; i < heads.length; i++) {
    for (let j = i + 1; j < heads.length; j++) {
      if (heads[i].unit === heads[j].unit || heads[i].time !== heads[j].time) continue;
      const a = context.gender(heads[i].word);
      const b = context.gender(heads[j].word);
      const loose = heads[i].kind !== 'pp' && heads[j].kind !== 'pp';
      if (loose ? (!a || !b || a === b) : (a !== null && a === b)) return no('nouns');
    }
  }
  let total = 0;
  let slots = 0;
  let subordinateFirst = false;
  const interjection = parts.length === 2 && parts[0].tokens.length === 1;
  for (let k = 0; k < parts.length; k++) {
    const list = parts[k].units;
    const { single, subject, verb } = shape(list, context);
    const first = lower(list[0][0].trim().split(/\s+/)[0]);
    let rigid: number;
    if (list.length === 1) rigid = 1;
    else if (k === 0 || (k === 1 && interjection)) {
      if (k === 0 && SUBORDINATORS.has(first) && parts.length > 1) { subordinateFirst = true; rigid = 1 + (subject(1) ? 1 : 0); }
      else if (!FORMAL.test(bare(list[0][0])) && (SUBJECT.has(first) || OBJECT_PRON.has(first) || DETERMINERS.has(first) || PREPOSITIONS.has(first)
        || ADVERBS.has(first) || WWORDS.has(first) || TIME_HEADS.has(first))) {
        rigid = verb(1) ? 2 + (subject(2) ? 1 : 0) : 1;
      } else if (FINITE.has(first) || context.verbs.has(first) || tokens[last].endsWith('?') || (single(1) && bare(list[1][0]) === 'Sie')) {
        rigid = 1 + (subject(1) ? 1 : 0);
      } else {
        rigid = 1 + (verb(1) ? 1 + (subject(2) ? 1 : 0) : subject(1) ? 1 : 0);
      }
    } else if (SUBORDINATORS.has(first) || RELATIVES.has(first)) rigid = 1 + (subject(1) ? 1 : 0);
    else if (k === 1 && subordinateFirst && single(0) && !upper(list[0][0]) && (verb(0) || !(ADVERBS.has(first) || DETERMINERS.has(first)
      || PREPOSITIONS.has(first) || SUBJECT.has(first) || OBJECT_PRON.has(first)))) rigid = 1 + (subject(1) ? 1 : 0);
    else return no('clause');
    const pinnedHere = k === parts.length - 1 ? pinned : true;
    let end = list.length - (pinnedHere ? 1 : 0);
    if (pinnedHere && single(list.length - 1) && verbLike(lower(list[list.length - 1][0]), context)) {
      while (end - 1 >= rigid && single(end - 1) && clusterVerb(lower(list[end - 1][0]), context)) end--;
    }
    total += Math.max(0, end - rigid);
    if (list.length >= 2) slots++;
  }
  if (slots > 1 && total > 0) return no('free-clauses');
  if (total > 1) return no('free');
  return { unique: true, reason: null };
}

/** Règle courte et sûre de l'ordre des mots d'une phrase admise (lignes séparées par « \n »), sinon null. */
export function sentenceRule(tokens: string[], context: SentenceContext = EMPTY): string | null {
  if (!analyseSentence(tokens, context).unique) return null;
  const closing = tokens[tokens.length - 1];
  const parts = clauses(tokens);
  for (let k = 0; k < parts.length; k++) {
    const list = parts[k].units;
    const first = lower(list[0][0].trim().split(/\s+/)[0]);
    if (!SAFE_SUBORDINATORS.has(first) || list.length < 3) continue;
    const view = shape(list, context);
    if (!view.verb(list.length - 1)) continue;
    const lines = [`Après « ${first} », le verbe conjugué (« ${view.text(list.length - 1)} ») va à la fin de la proposition.`];
    if (k === 0 && parts.length === 2) {
      const main = parts[1].units;
      const after = shape(main, context);
      if (main.length >= 2 && after.verb(0)) lines.push(`La proposition principale qui suit commence par son verbe conjugué (« ${after.text(0)} »).`);
    }
    return lines.join('\n');
  }
  if (parts.length !== 1) return null;
  const list = parts[0].units;
  if (list.length < 3) return null;
  const view = shape(list, context);
  const first = lower(list[0][0].trim().split(/\s+/)[0]);
  if (closing.endsWith('?')) {
    if (WWORDS.has(first) && view.verb(1)) return `Question avec « ${view.text(0)} » : le verbe conjugué (« ${view.text(1)} ») vient juste après.`;
    if (view.verb(0) && !WWORDS.has(first)) return `Question sans mot interrogatif : le verbe conjugué (« ${view.text(0)} ») ouvre la phrase.`;
    return null;
  }
  if (!closing.endsWith('.') || !view.verb(1)) return null;
  const verb = view.text(1);
  const lastWord = view.single(list.length - 1) && !upper(list[list.length - 1][0]) ? lower(list[list.length - 1][0]) : null;
  let end: string | null = null;
  let shortEnd: string | null = null;
  if (lastWord) {
    if (SEPARABLE_PREFIXES.includes(lastWord) && lastWord !== 'zusammen' && !SEIN.has(lower(verb)) && !MODALS.has(lower(verb))) {
      end = `Verbe à particule : le verbe conjugué (« ${verb} ») est en 2e position, la particule (« ${lastWord} ») va à la fin.`;
      shortEnd = `Verbe à particule : la particule (« ${lastWord} ») va à la fin.`;
    } else if (MODALS.has(lower(verb)) && (context.verbs.has(lastWord) || FINITE.has(lastWord)) && INFINITIVE.test(lastWord) && !ADVERBS.has(lastWord)) {
      end = `Verbe de modalité : « ${verb} » est en 2e position, l’infinitif (« ${lastWord} ») va à la fin.`;
      shortEnd = `Verbe de modalité : l’infinitif (« ${lastWord} ») va à la fin.`;
    } else if (HABEN.has(lower(verb)) && PARTICIPLE.test(lastWord)) {
      end = `Passé composé : l’auxiliaire (« ${verb} ») est en 2e position, le participe (« ${lastWord} ») va à la fin.`;
      shortEnd = `Passé composé : le participe (« ${lastWord} ») va à la fin.`;
    }
  }
  const opener = (ADVERBS.has(first) || TIME_HEADS.has(first) || PREPOSITIONS.has(first)) && !NOT_OPENERS.has(first);
  if (opener && !SUBJECT.has(first) && view.subject(2)) {
    const inversion = `La phrase commence par « ${view.text(0)} » : le verbe conjugué (« ${verb} ») reste en 2e position, le sujet (« ${view.text(2)} ») passe après lui.`;
    return shortEnd ? `${inversion}\n${shortEnd}` : inversion;
  }
  if (end) return end;
  if (view.subject(0)) return `Le verbe conjugué (« ${verb} ») est en 2e position, juste après le sujet (« ${view.text(0)} »).`;
  return null;
}

/** Indices des morceaux servis qui redonnent la phrase bout à bout (deux morceaux identiques gardent l'ordre servi), ou null. */
export function sentenceOrder(tokens: string[], sentence: string): number[] | null {
  const target = normalize(sentence);
  const texts = tokens.map(normalize);
  const used = texts.map(() => false);
  const found: number[] = [];
  const place = (at: number): boolean => {
    if (found.length === texts.length) return at === target.length;
    const tried = new Set<string>();
    for (let index = 0; index < texts.length; index++) {
      const text = texts[index];
      if (used[index] || tried.has(text) || !text) continue;
      tried.add(text);
      const next = at + text.length;
      if (!target.startsWith(text, at) || (next < target.length && target[next] !== ' ')) continue;
      used[index] = true;
      found.push(index);
      if (place(next < target.length ? next + 1 : next)) return true;
      used[index] = false;
      found.pop();
    }
    return false;
  };
  return place(0) ? found : null;
}
