/**
 * Simulateur · banques de quiz LinguaKlar versionnées par niveau (EVO-156), aux formes de quiz-banks.ts et aux règles du
 * catalogue (QuizBankStore) : un brouillon au plus par niveau, une version publiée figée, l'historique, le retour à une
 * version (copie publiée sous un nouveau numéro), l'import idempotent (empreinte du titre, de la présentation, de la part
 * des cours et des questions), le brouillon de l'éditeur protégé (replaceDraft), la révision du brouillon (409).
 *
 * Banques d'exemple (questions rédigées pour le simulateur) : A1 publiée en version 2 (la 1 retirée), A2 publiée en
 * version 1, B1 en brouillon incomplet (12 questions), B2 sans banque. Les quiz LinguaKlar (aperçu de l'administration)
 * tirent la banque publiée du niveau : 80 % des questions, `sourceRef` « bank:A1/<id> ».
 * Droit « Quiz LinguaKlar » (`quizzes.linguaklar`), comme la programmation des quiz.
 */
import type { Context, Route, UserRec } from './mock-api';
import { conflict, forbidden, HttpError, newId, notFound, UUID } from './mock-api';
import { activeRightsOf } from './mock-admins';
import {
  changesOf, checkBank, cleanQuestion, countQuestions, QUIZ_LIMITS, QUIZ_THEMES, quizThemeLabels, structureErrors, STALE_DRAFT,
  type QuizBankContent, type QuizBankDocument, type QuizBankLevel, type QuizBankQuestion, type QuizBankSource, type QuizBankSummary,
  type QuizBankView, type QuizImportOutcome, type QuizTheme,
} from './quiz-banks';
import type { LiveQuestion } from './live-quiz';

const RIGHT = 'Les banques de quiz LinguaKlar demandent le droit « Quiz LinguaKlar ».';
const NOT_FOUND = 'Cette version de la banque de quiz est introuvable.';
const FROZEN = 'Cette version de la banque de quiz est publiée : créez un nouveau brouillon pour la modifier.';
const EDITOR_DRAFT = 'Un brouillon modifié dans l’éditeur existe pour ce niveau : publiez-le ou abandonnez-le d’abord, ou importez en remplaçant le brouillon (replaceDraft).';
const LEVELS = [
  { levelId: 'a1', levelCode: 'A1', title: 'Allemand A1' }, { levelId: 'a2', levelCode: 'A2', title: 'Allemand A2' },
  { levelId: 'b1', levelCode: 'B1', title: 'Allemand B1' }, { levelId: 'b2', levelCode: 'B2', title: 'Allemand B2' },
];
const DAY = 86_400_000;

const organizer = (actor: UserRec) => actor.role === 'admin' && activeRightsOf(actor.id).includes('quizzes.linguaklar');
function requireOrganizer(actor: UserRec) {
  if (!organizer(actor)) throw forbidden(RIGHT);
}
const invalidList = (errors: string[]) => new HttpError(400, 'INVALID_INPUT',
  errors.length === 1 ? errors[0] : `${errors[0]} (${errors.length} erreurs à corriger)`);

// ——— Questions d'exemple (thème, difficulté, énoncé, réponses dont la première est la bonne, explication) ———

type Row = [QuizTheme, 1 | 2 | 3, string, string[] | boolean, string];
const A1: Row[] = [
  ['vocabulaire', 1, 'Que veut dire « der Apfel » ?', ['la pomme', 'la poire', 'l’orange', 'la prune'], 'der Apfel : la pomme ; die Birne : la poire.'],
  ['vocabulaire', 1, 'Comment dit-on « le pain » en allemand ?', ['das Brot', 'die Butter', 'der Käse', 'das Ei'], 'das Brot : le pain.'],
  ['vocabulaire', 1, 'Que veut dire « heute » ?', ['aujourd’hui', 'demain', 'hier', 'ce soir'], 'heute : aujourd’hui ; morgen : demain ; gestern : hier.'],
  ['vocabulaire', 2, 'Quel nombre est « achtzehn » ?', ['18', '80', '8', '28'], 'acht + zehn = 18 ; achtzig = 80.'],
  ['vocabulaire', 1, '« die Woche » veut dire « la semaine ».', true, 'die Woche : la semaine ; der Tag : le jour.'],
  ['vocabulaire', 1, 'Que veut dire « die Straße » ?', ['la rue', 'la place', 'le pont', 'la gare'], 'die Straße : la rue.'],
  ['vocabulaire', 2, 'Comment dit-on « grand » (pour une personne) ?', ['groß', 'klein', 'alt', 'lang'], 'groß : grand ; klein : petit.'],
  ['vocabulaire', 1, 'Que veut dire « der Bruder » ?', ['le frère', 'le père', 'l’oncle', 'le cousin'], 'der Bruder : le frère ; der Vater : le père.'],
  ['genre', 1, 'Quel est l’article de « Buch » ?', ['das', 'der', 'die'], 'das Buch : le livre.'],
  ['genre', 1, 'Quel est l’article de « Lampe » ?', ['die', 'der', 'das'], 'die Lampe : la lampe.'],
  ['genre', 2, 'Quel est le pluriel de « das Kind » ?', ['die Kinder', 'die Kinds', 'die Kinde', 'die Kindern'], 'das Kind, die Kinder.'],
  ['genre', 2, '« der Mädchen » est correct.', false, 'das Mädchen : les noms en -chen sont neutres.'],
  ['genre', 1, 'Quel est l’article de « Stuhl » ?', ['der', 'die', 'das'], 'der Stuhl : la chaise.'],
  ['grammaire', 1, 'Complétez : « … heißt du ? »', ['Wie', 'Wo', 'Wer', 'Was'], 'Wie heißt du ? : comment t’appelles-tu ?'],
  ['grammaire', 2, 'Complétez : « Ich habe … Hund. »', ['einen', 'ein', 'eine', 'einem'], 'Accusatif masculin : einen Hund.'],
  ['grammaire', 2, 'Quelle phrase est correcte ?', ['Heute gehe ich ins Kino.', 'Heute ich gehe ins Kino.', 'Ich heute gehe ins Kino.', 'Gehe heute ich ins Kino.'], 'Le verbe conjugué vient en deuxième position.'],
  ['grammaire', 2, '« nicht » se place avant l’adjectif : « Das ist nicht teuer. »', true, 'Das ist nicht teuer : ce n’est pas cher.'],
  ['grammaire', 1, 'Complétez : « Das ist … Auto. » (mon)', ['mein', 'meine', 'meinen', 'meiner'], 'das Auto est neutre : mein Auto.'],
  ['conjugaison', 1, 'Complétez : « Er … Lehrer. » (sein)', ['ist', 'bist', 'sind', 'seid'], 'er ist : il est.'],
  ['conjugaison', 1, 'Complétez : « Wir … Deutsch. » (lernen)', ['lernen', 'lernt', 'lernst', 'lerne'], 'wir lernen.'],
  ['conjugaison', 2, 'Complétez : « Du … gern Pizza. » (essen)', ['isst', 'esst', 'essen', 'esse'], 'essen change de voyelle : du isst.'],
  ['conjugaison', 1, '« ihr habt » est la bonne forme de « haben ».', true, 'ihr habt : vous avez.'],
  ['conjugaison', 2, 'Complétez : « Sie … aus Berlin. » (kommen, ils)', ['kommen', 'kommt', 'kommst', 'komme'], 'sie kommen : ils viennent.'],
  ['expressions', 1, 'Que répondre à « Danke schön ! » ?', ['Bitte schön !', 'Guten Appetit !', 'Gute Nacht !', 'Entschuldigung !'], 'Bitte schön : je vous en prie.'],
  ['expressions', 2, 'Comment demande-t-on l’heure ?', ['Wie spät ist es ?', 'Wie alt bist du ?', 'Wo ist es ?', 'Wie geht es ?'], 'Wie spät ist es ? : quelle heure est-il ?'],
  ['expressions', 1, '« Gute Nacht » se dit en arrivant le matin.', false, 'Gute Nacht : bonne nuit ; le matin : Guten Morgen.'],
  ['expressions', 1, 'Que veut dire « Entschuldigung » ?', ['Excusez-moi', 'Merci', 'Bienvenue', 'Bon courage'], 'Entschuldigung : excusez-moi, pardon.'],
  ['expressions', 2, 'Au café, comment commander poliment ?', ['Ich hätte gern einen Kaffee.', 'Ich bin ein Kaffee.', 'Kaffee ist da.', 'Ich will Kaffee haben.'], 'Ich hätte gern… : je voudrais…'],
  ['culture', 1, 'Quelle est la capitale de l’Autriche ?', ['Vienne', 'Berne', 'Berlin', 'Munich'], 'Wien (Vienne) est la capitale de l’Autriche.'],
  ['culture', 1, 'En Suisse, l’allemand est l’une des langues officielles.', true, 'La Suisse a quatre langues nationales, dont l’allemand.'],
  ['culture', 2, 'Dans quel pays se trouve Hambourg ?', ['l’Allemagne', 'l’Autriche', 'la Suisse', 'le Luxembourg'], 'Hambourg est une ville-État du nord de l’Allemagne.'],
  ['culture', 1, 'Quelle est la monnaie de l’Allemagne ?', ['l’euro', 'le mark', 'le franc', 'la couronne'], 'L’euro, depuis 2002 pour les pièces et billets.'],
  ['culture', 1, 'La « Brezel » est un pain en forme de nœud.', true, 'die Brezel : le bretzel.'],
  ['vocabulaire', 3, 'Que veut dire « übermorgen » ?', ['après-demain', 'avant-hier', 'demain matin', 'la semaine prochaine'], 'übermorgen : après-demain ; vorgestern : avant-hier.'],
];
const A2: Row[] = [
  ['vocabulaire', 2, 'Que veut dire « die Erfahrung » ?', ['l’expérience', 'l’essai', 'l’erreur', 'l’éducation'], 'die Erfahrung : l’expérience.'],
  ['vocabulaire', 2, 'Que veut dire « sich beeilen » ?', ['se dépêcher', 'se reposer', 's’ennuyer', 'se promener'], 'Beeil dich ! : dépêche-toi !'],
  ['vocabulaire', 1, 'Que veut dire « der Termin » ?', ['le rendez-vous', 'le terminus', 'la fin', 'le tarif'], 'einen Termin haben : avoir un rendez-vous.'],
  ['vocabulaire', 1, 'Comment dit-on « le médecin » ?', ['der Arzt', 'der Apotheker', 'der Kranke', 'der Pfleger'], 'der Arzt : le médecin.'],
  ['vocabulaire', 1, '« die Miete » veut dire « le loyer ».', true, 'die Miete : le loyer ; mieten : louer.'],
  ['vocabulaire', 2, 'Que veut dire « pünktlich » ?', ['à l’heure', 'poli', 'rapide', 'prudent'], 'pünktlich : ponctuel, à l’heure.'],
  ['genre', 1, 'Quel est l’article de « Zeitung » ?', ['die', 'der', 'das'], 'die Zeitung : les noms en -ung sont féminins.'],
  ['genre', 2, 'Quel est le pluriel de « der Stuhl » ?', ['die Stühle', 'die Stuhle', 'die Stühlen', 'die Stuhls'], 'der Stuhl, die Stühle.'],
  ['genre', 1, 'Les noms en « -ung » sont féminins.', true, 'die Wohnung, die Zeitung, die Übung.'],
  ['genre', 2, 'Quel est l’article de « Wetter » ?', ['das', 'der', 'die'], 'das Wetter : le temps qu’il fait.'],
  ['grammaire', 2, 'Complétez : « Ich gebe … Freund ein Buch. » (mon, datif)', ['meinem', 'meinen', 'mein', 'meiner'], 'Datif masculin : meinem Freund.'],
  ['grammaire', 2, 'Complétez : « Ich bleibe zu Hause, … ich krank bin. »', ['weil', 'denn', 'aber', 'oder'], 'weil envoie le verbe à la fin.'],
  ['grammaire', 1, 'Complétez : « Ich fahre … Bus zur Arbeit. »', ['mit dem', 'mit den', 'mit der', 'mit das'], 'mit + datif : mit dem Bus.'],
  ['grammaire', 3, 'Quelle phrase est correcte ?', ['Ich weiß, dass er morgen kommt.', 'Ich weiß, dass er kommt morgen.', 'Ich weiß, dass kommt er morgen.', 'Ich weiß, er dass morgen kommt.'], 'Après dass, le verbe conjugué va à la fin.'],
  ['grammaire', 1, 'Après « mit », on emploie le datif.', true, 'mit dem Auto, mit der Bahn.'],
  ['grammaire', 2, 'Quel est le comparatif de « gut » ?', ['besser', 'guter', 'am besten', 'mehr gut'], 'gut, besser, am besten.'],
  ['grammaire', 2, 'Complétez : « Ich interessiere … für Musik. »', ['mich', 'mir', 'sich', 'mein'], 'sich interessieren für : ich interessiere mich.'],
  ['conjugaison', 2, 'Complétez : « Ich … nach Hause gegangen. »', ['bin', 'habe', 'war', 'wurde'], 'gehen forme son parfait avec sein.'],
  ['conjugaison', 1, 'Quel est le participe passé de « kaufen » ?', ['gekauft', 'gekaufen', 'kaufte', 'gekaufte'], 'kaufen, hat gekauft.'],
  ['conjugaison', 2, 'Complétez : « Gestern … ich keine Zeit. » (haben)', ['hatte', 'habe', 'hat', 'hätte'], 'Prétérit de haben : ich hatte.'],
  ['conjugaison', 1, '« Ich habe geschlafen » est au parfait.', true, 'schlafen, hat geschlafen.'],
  ['conjugaison', 2, 'Complétez : « Er … gestern im Kino. » (sein)', ['war', 'ist', 'wäre', 'waren'], 'Prétérit de sein : er war.'],
  ['expressions', 1, 'Que veut dire « Das ist mir egal » ?', ['Ça m’est égal.', 'Je suis d’accord.', 'C’est trop cher.', 'Je ne comprends pas.'], 'egal : indifférent.'],
  ['expressions', 2, 'Comment proposer une sortie poliment ?', ['Hast du Lust auf Kino ?', 'Du musst ins Kino.', 'Geh ins Kino !', 'Kino ist gut.'], 'Hast du Lust auf… ? : as-tu envie de… ?'],
  ['expressions', 1, '« Gute Besserung ! » se dit à quelqu’un de malade.', true, 'Gute Besserung : bon rétablissement.'],
  ['expressions', 1, 'Au téléphone, que veut dire « Moment, bitte » ?', ['Un instant, s’il vous plaît.', 'Rappelez plus tard.', 'C’est le bon moment.', 'Parlez plus fort.'], 'Moment, bitte : un instant.'],
  ['expressions', 2, 'Comment accepter une invitation ?', ['Gern, ich komme mit.', 'Leider nicht.', 'Keine Ahnung.', 'Das geht nicht.'], 'Gern : volontiers.'],
  ['culture', 2, 'Quel fleuve traverse Vienne et Budapest ?', ['le Danube', 'le Rhin', 'l’Elbe', 'la Moselle'], 'die Donau : le Danube.'],
  ['culture', 2, 'Le « Tag der Deutschen Einheit » est le 3 octobre.', true, 'Fête nationale allemande, depuis 1990.'],
  ['culture', 1, 'Dans quelle ville a lieu l’Oktoberfest ?', ['Munich', 'Berlin', 'Cologne', 'Hambourg'], 'L’Oktoberfest a lieu à Munich (München).'],
  ['culture', 2, 'Quel pays a quatre langues nationales, dont l’allemand ?', ['la Suisse', 'l’Autriche', 'la Belgique', 'le Liechtenstein'], 'Allemand, français, italien et romanche.'],
  ['culture', 1, 'Un « Bundesland » est l’un des seize États fédérés d’Allemagne.', true, 'L’Allemagne compte 16 Länder.'],
];
const B1: Row[] = [
  ['conjugaison', 2, 'Complétez : « Wenn ich Zeit …, würde ich mehr lesen. »', ['hätte', 'habe', 'hatte', 'haben'], 'Subjonctif II de haben : ich hätte.'],
  ['grammaire', 2, 'Complétez : « Das Haus … 1990 gebaut. »', ['wurde', 'wird', 'war', 'ist'], 'Passif au prétérit : wurde gebaut.'],
  ['vocabulaire', 2, 'Que veut dire « sich auf etwas verlassen » ?', ['compter sur quelque chose', 'quitter quelque chose', 'se tromper de chose', 'renoncer à quelque chose'], 'Ich verlasse mich auf dich : je compte sur toi.'],
  ['grammaire', 2, 'Complétez : « … es regnet, gehen wir spazieren. »', ['Obwohl', 'Weil', 'Damit', 'Sodass'], 'obwohl : bien que.'],
  ['grammaire', 1, '« trotzdem » exprime une opposition.', true, 'trotzdem : malgré tout.'],
  ['vocabulaire', 1, 'Que veut dire « die Umwelt » ?', ['l’environnement', 'l’entourage', 'le monde entier', 'la région'], 'die Umwelt : l’environnement.'],
  ['genre', 2, 'Quel est l’article de « Ergebnis » ?', ['das', 'der', 'die'], 'das Ergebnis : le résultat.'],
  ['grammaire', 3, 'Complétez : « Das ist der Mann, … ich geholfen habe. »', ['dem', 'den', 'der', 'dessen'], 'helfen + datif : dem.'],
  ['conjugaison', 2, 'Complétez : « Ich … an dich. » (denken, prétérit)', ['dachte', 'denkte', 'dachtete', 'gedacht'], 'denken, dachte, hat gedacht.'],
  ['expressions', 2, 'Que veut dire « jemandem die Daumen drücken » ?', ['croiser les doigts pour quelqu’un', 'se tourner les pouces', 'donner un coup de main', 'montrer du doigt'], ''],
  ['culture', 2, 'Qui a écrit « Faust » ?', ['Goethe', 'Schiller', 'Kafka', 'Brecht'], 'Johann Wolfgang von Goethe, en deux parties (1808 et 1832).'],
  ['expressions', 2, '« Ich freue mich auf die Ferien » parle de vacances passées.', false, 'sich freuen auf : se réjouir à l’avance.'],
];

function questionsOf(levelId: string, rows: Row[]): QuizBankQuestion[] {
  const counters: Record<string, number> = {};
  const prefixes: Record<QuizTheme, string> = { vocabulaire: 'voc', genre: 'gen', grammaire: 'gram', conjugaison: 'conj', expressions: 'exp', culture: 'cult' };
  return rows.map(([theme, difficulty, prompt, answers, explanation], index) => {
    counters[theme] = (counters[theme] ?? 0) + 1;
    const id = `${levelId}-${prefixes[theme]}-${String(counters[theme]).padStart(3, '0')}`;
    if (typeof answers === 'boolean') return { id, kind: 'true_false', theme, difficulty, prompt, answer: answers, explanation, points: 'standard' };
    // Bonne réponse à une place qui varie (comme la construction des banques du dépôt).
    const shift = index % answers.length;
    const ordered = answers.map((label, position) => ({ label, correct: position === 0 }));
    const placed = [...ordered.slice(answers.length - shift), ...ordered.slice(0, answers.length - shift)];
    return { id, kind: 'choice', theme, difficulty, prompt, options: placed.map((option, position) => ({ id: 'abcd'[position], ...option })), explanation, points: 'standard' };
  });
}

// ——— Banques ———

let banks: QuizBankDocument[] | null = null;
const hashOf = (content: Pick<QuizBankContent, 'title' | 'description' | 'courseShare' | 'questions'>) =>
  JSON.stringify([content.title.trim(), content.description.trim(), content.courseShare, content.questions.map(cleanQuestion)]);
const iso = (time: number) => new Date(time).toISOString();

function make(levelId: string, number: number, status: QuizBankDocument['status'], content: QuizBankContent, source: QuizBankSource,
  days: number, extra: Partial<QuizBankDocument> = {}): QuizBankDocument {
  const level = LEVELS.find((item) => item.levelId === levelId)!;
  const at = iso(Date.now() - days * DAY);
  return {
    id: newId(), levelId, levelCode: level.levelCode, number, status, title: content.title, description: content.description,
    courseShare: content.courseShare, note: content.note, questions: content.questions.map(cleanQuestion), counts: countQuestions(content.questions),
    source, savedVia: source, restoredFrom: null, revision: 1, contentHash: hashOf(content), createdAt: at, updatedAt: at,
    publishedAt: status === 'draft' ? null : at, retiredAt: null, ...extra,
  };
}

function seed(): QuizBankDocument[] {
  const a1 = questionsOf('a1', A1);
  const a1Description = 'Questions du soir pour débuter : mots du quotidien, articles, phrase simple, présent, politesse.';
  const first = make('a1', 1, 'retired', { title: 'Quiz LinguaKlar · A1', description: a1Description, courseShare: 20, note: 'Première banque.',
    questions: a1.slice(0, 31) }, 'import', 40, { retiredAt: iso(Date.now() - 12 * DAY) });
  const second = make('a1', 2, 'published', { title: 'Quiz LinguaKlar · A1', description: a1Description, courseShare: 20,
    note: 'Ajout des questions sur la culture et l’heure.', questions: a1 }, 'editor', 12);
  const a2 = make('a2', 1, 'published', { title: 'Quiz LinguaKlar · A2', description: 'Questions du soir pour l’A2 : passé, datif, subordonnées, situations.',
    courseShare: 25, note: '', questions: questionsOf('a2', A2) }, 'import', 20);
  const b1 = make('b1', 1, 'draft', { title: 'Quiz LinguaKlar · B1', description: 'Banque B1 en préparation.', courseShare: 20, note: '',
    questions: questionsOf('b1', B1) }, 'editor', 2);
  return [first, second, a2, b1];
}
/** Banques gardées le temps de l'onglet (sessionStorage) : un rechargement de page les retrouve. */
const STORE = 'linguacap-mock-quiz-banks';
// Chargé à la première requête du simulateur, comme son état : `?reset=1` repart aussi des banques d'exemple.
try {
  if (new URLSearchParams(window.location.search).has('reset')) window.sessionStorage.removeItem(STORE);
} catch { /* hors navigateur */ }
function all(): QuizBankDocument[] {
  if (banks) return banks;
  try {
    const kept = window.sessionStorage.getItem(STORE);
    if (kept) banks = JSON.parse(kept) as QuizBankDocument[];
  } catch { /* stockage indisponible : banques d'exemple */ }
  return (banks ??= seed());
}
function persist() {
  try { window.sessionStorage.setItem(STORE, JSON.stringify(all())); } catch { /* stockage plein ou indisponible */ }
}
/** Écriture : banques gardées après chaque changement réussi. */
const written = (handler: (context: Context) => unknown) => (context: Context) => {
  const result = handler(context);
  persist();
  return result;
};

const summaryOf = (bank: QuizBankDocument): QuizBankSummary => {
  const { description: _description, questions, contentHash: _hash, ...rest } = bank;
  return { ...rest, questionCount: questions.length };
};
const publishedOf = (levelId: string) => all().find((bank) => bank.levelId === levelId && bank.status === 'published') ?? null;
const draftOf = (levelId: string) => all().find((bank) => bank.levelId === levelId && bank.status === 'draft') ?? null;
const nextNumber = (levelId: string) => 1 + Math.max(0, ...all().filter((bank) => bank.levelId === levelId).map((bank) => bank.number));
function byId(id: string) {
  const bank = all().find((item) => item.id === id);
  if (!bank) throw notFound(NOT_FOUND);
  return bank;
}
function levelOf(value: unknown) {
  const level = LEVELS.find((item) => item.levelId === String(value ?? '').toLowerCase());
  if (!level) throw notFound('Niveau inconnu du catalogue.');
  return level;
}
function view(bank: QuizBankDocument): QuizBankView {
  return { bank: structuredClone(bank), checks: checkBank(bank), changes: bank.status === 'draft' ? changesOf(bank.questions, publishedOf(bank.levelId)) : null };
}
function requirePublishable(content: Pick<QuizBankContent, 'title' | 'questions'>) {
  const checks = checkBank(content);
  if (!checks.publishable) {
    throw conflict(`La banque n’est pas prête : ${checks.issues[0].message}${checks.issues.length > 1 ? ` (${checks.issues.length} points à compléter)` : ''}`);
  }
  return checks;
}
function publishRow(bank: QuizBankDocument, by: UserRec | null) {
  const current = publishedOf(bank.levelId);
  if (current) { current.status = 'retired'; current.retiredAt = iso(Date.now()); }
  bank.status = 'published';
  bank.publishedAt = iso(Date.now());
  if (by) bank.updatedAt = bank.publishedAt;
}

/** Contenu reçu (PUT ou import) : structure contrôlée (400 avec la liste), valeurs par défaut du catalogue. */
function contentOf(body: unknown, requireLevel: boolean, extra: string[] = []): QuizBankContent & { levelId?: string } {
  const document = (typeof body === 'object' && body !== null && !Array.isArray(body) ? { ...body as Record<string, unknown> } : body) as Record<string, unknown>;
  for (const field of extra) if (document && typeof document === 'object') delete document[field];
  const errors = structureErrors(document, requireLevel);
  if (errors.length) throw invalidList(errors);
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  return {
    levelId: typeof document.levelId === 'string' ? document.levelId : undefined,
    title: text(document.title), description: text(document.description),
    courseShare: typeof document.courseShare === 'number' ? document.courseShare : QUIZ_LIMITS.defaultShare, note: text(document.note),
    questions: (document.questions as QuizBankQuestion[]).map((question) => cleanQuestion({ ...question, difficulty: question.difficulty ?? 2 })),
  };
}

// ——— Routes ———

function overview({ actor }: Context) {
  requireOrganizer(actor);
  const levels: QuizBankLevel[] = LEVELS.map((level) => {
    const versions = all().filter((bank) => bank.levelId === level.levelId).sort((a, b) => b.number - a.number);
    const published = versions.find((bank) => bank.status === 'published');
    const draft = versions.find((bank) => bank.status === 'draft');
    return { ...level, published: published ? summaryOf(published) : null, draft: draft ? summaryOf(draft) : null, versions: versions.map(summaryOf) };
  });
  return { levels, themes: QUIZ_THEMES.map((id) => ({ id, label: quizThemeLabels[id] })), minQuestions: QUIZ_LIMITS.minQuestions,
    maxQuestions: QUIZ_LIMITS.questions, maxCourseShare: QUIZ_LIMITS.maxShare };
}
function create({ actor, body }: Context) {
  requireOrganizer(actor);
  if (typeof body.levelId !== 'string' || !body.levelId.trim()) throw new HttpError(400, 'INVALID_INPUT', 'Indiquez le niveau de la banque de quiz.');
  const level = levelOf(body.levelId);
  if (draftOf(level.levelId)) throw conflict('Un brouillon existe déjà pour ce niveau : reprenez-le.');
  const source = typeof body.fromBankId === 'string' ? byId(body.fromBankId) : publishedOf(level.levelId);
  if (source && source.levelId !== level.levelId) throw new HttpError(400, 'INVALID_INPUT', 'La version copiée appartient à un autre niveau.');
  const content: QuizBankContent = source
    ? { title: source.title, description: source.description, courseShare: source.courseShare, note: '', questions: source.questions }
    : { title: `Quiz LinguaKlar · ${level.levelCode}`, description: '', courseShare: QUIZ_LIMITS.defaultShare, note: '', questions: [] };
  const draft = make(level.levelId, nextNumber(level.levelId), 'draft', content, 'editor', 0);
  all().push(draft);
  return { status: 201, body: view(draft) };
}
function read({ actor, params }: Context) {
  requireOrganizer(actor);
  return view(byId(params[0]));
}
function save({ actor, body, params }: Context) {
  requireOrganizer(actor);
  const bank = byId(params[0]);
  const content = contentOf(body, false, ['revision']);
  if (bank.status !== 'draft') throw conflict(FROZEN);
  if (typeof body.revision === 'number' && body.revision !== bank.revision) throw conflict(STALE_DRAFT);
  Object.assign(bank, {
    title: content.title, description: content.description, courseShare: content.courseShare, note: content.note, questions: content.questions,
    counts: countQuestions(content.questions), contentHash: hashOf(content), savedVia: 'editor', revision: bank.revision + 1, updatedAt: iso(Date.now()),
  } satisfies Partial<QuizBankDocument>);
  return view(bank);
}
function discard({ actor, params }: Context) {
  requireOrganizer(actor);
  const bank = byId(params[0]);
  if (bank.status !== 'draft') throw conflict('Une version publiée ou retirée reste dans l’historique : seul un brouillon s’abandonne.');
  banks = all().filter((item) => item.id !== bank.id);
  return { status: 204, body: null };
}
function publish({ actor, params }: Context) {
  requireOrganizer(actor);
  const bank = byId(params[0]);
  if (bank.status !== 'draft') throw conflict('Seul un brouillon se publie.');
  requirePublishable(bank);
  publishRow(bank, actor);
  return view(bank);
}
function restore({ actor, params }: Context) {
  requireOrganizer(actor);
  const source = byId(params[0]);
  if (source.status === 'published') throw conflict('Cette version est déjà celle que jouent les quiz.');
  if (source.status === 'draft') throw conflict('Un brouillon se publie : il n’y a pas de retour à faire.');
  if (draftOf(source.levelId)) throw conflict('Un brouillon attend pour ce niveau : publiez-le ou abandonnez-le avant de revenir à une version.');
  requirePublishable(source);
  const copy = make(source.levelId, nextNumber(source.levelId), 'draft', { title: source.title, description: source.description,
    courseShare: source.courseShare, note: `Retour à la version ${source.number}.`, questions: source.questions }, 'restore', 0,
  { restoredFrom: source.number });
  all().push(copy);
  publishRow(copy, actor);
  return view(copy);
}
function importBank({ actor, body }: Context) {
  requireOrganizer(actor);
  for (const field of Object.keys(body)) {
    if (!['bank', 'dryRun', 'publish', 'replaceDraft'].includes(field)) throw new HttpError(400, 'INVALID_INPUT', `Champ inconnu « ${field} ».`);
  }
  const flag = (field: string) => {
    const value = body[field];
    if (value === undefined || value === null) return false;
    if (typeof value !== 'boolean') throw new HttpError(400, 'INVALID_INPUT', `${field} : true ou false attendu.`);
    return value;
  };
  const dryRun = flag('dryRun');
  const wanted = flag('publish');
  const replaceDraft = flag('replaceDraft');
  const content = contentOf(body.bank, true);
  const level = levelOf(content.levelId);
  const code = level.levelCode;
  const checks = checkBank(content);
  const hash = hashOf(content);
  const published = publishedOf(level.levelId);
  const draft = draftOf(level.levelId);
  const changes = changesOf(content.questions, published);
  const result = (outcome: QuizImportOutcome, message: string, bank: QuizBankDocument | null, publishedNumber = published?.number ?? null) => ({
    levelId: level.levelId, levelCode: code, dryRun, outcome, message, bank: bank ? summaryOf(bank) : null, publishedNumber, checks, changes,
  });
  if (published && published.contentHash === hash) {
    return result('unchanged', `Banque ${code} identique à la version publiée ${published.number} : rien à faire.`, published);
  }
  if (wanted) requirePublishable(content);
  if (draft && draft.contentHash === hash) {
    if (!wanted) return result('draft_unchanged', `Banque ${code} identique au brouillon ${draft.number} : rien à enregistrer.`, draft);
    if (dryRun) return result('would_publish', `Le brouillon ${draft.number} de la banque ${code} serait publié.`, draft);
    publishRow(draft, actor);
    return result('published', `Banque ${code} : version ${draft.number} publiée.`, draft, draft.number);
  }
  if (draft && draft.savedVia === 'editor' && !replaceDraft) throw conflict(EDITOR_DRAFT);
  if (dryRun) {
    return result(wanted ? 'would_publish' : 'would_save', wanted
      ? `La banque ${code} serait enregistrée et publiée (${content.questions.length} questions).`
      : `La banque ${code} serait enregistrée en brouillon (${content.questions.length} questions).`, draft);
  }
  let target = draft;
  if (target) {
    Object.assign(target, {
      title: content.title, description: content.description, courseShare: content.courseShare, note: content.note, questions: content.questions,
      counts: countQuestions(content.questions), contentHash: hash, savedVia: 'import', revision: target.revision + 1, updatedAt: iso(Date.now()),
      source: target.source === 'editor' ? 'import' : target.source,
    } satisfies Partial<QuizBankDocument>);
  } else {
    target = make(level.levelId, nextNumber(level.levelId), 'draft', content, 'import', 0);
    all().push(target);
  }
  if (!wanted) {
    return result('draft_saved', `Banque ${code} enregistrée en brouillon (version ${target.number}, ${target.questions.length} questions).`, target);
  }
  publishRow(target, actor);
  return result('published', `Banque ${code} : version ${target.number} publiée (${target.questions.length} questions).`, target, target.number);
}

/** Aperçu d'un quiz LinguaKlar : la banque publiée du niveau fournit 80 % des questions (le reste vient des cours). */
async function preview(context: Context) {
  const result = await context.next() as { questions: LiveQuestion[] } | { status: number; body: { questions: LiveQuestion[] } };
  const payload = 'questions' in result ? result : result.body;
  const level = String(context.body.levelCode ?? '').toLowerCase();
  const bank = publishedOf(level);
  if (!bank || !payload?.questions) return result;
  const count = payload.questions.length;
  const wanted = count - Math.round(count * bank.courseShare / 100);
  const drawn = [...bank.questions].sort(() => Math.random() - .5).slice(0, wanted).map((question): LiveQuestion => {
    const options = question.kind === 'true_false' ? [{ id: 'a', label: 'Vrai' }, { id: 'b', label: 'Faux' }]
      : (question.options ?? []).map(({ id, label }) => ({ id, label }));
    const correctIds = question.kind === 'true_false' ? [question.answer ? 'a' : 'b'] : (question.options ?? []).filter((option) => option.correct).map((option) => option.id);
    return { kind: question.kind, prompt: question.prompt, options, correctIds, seconds: payload.questions[0]?.seconds ?? null,
      points: question.points ?? 'standard', explanation: question.explanation ?? '', sourceRef: `bank:${bank.levelCode}/${question.id}` };
  });
  payload.questions = [...drawn, ...payload.questions.slice(0, count - drawn.length)];
  return result;
}

export const routes: Route[] = [
  ['GET', /^\/catalogue\/quiz-banks$/, overview],
  ['POST', /^\/catalogue\/quiz-banks$/, written(create)],
  ['POST', /^\/catalogue\/quiz-banks\/import$/, written(importBank)],
  ['GET', new RegExp(`^/catalogue/quiz-banks/${UUID}$`), read],
  ['PUT', new RegExp(`^/catalogue/quiz-banks/${UUID}$`), written(save)],
  ['DELETE', new RegExp(`^/catalogue/quiz-banks/${UUID}$`), written(discard)],
  ['POST', new RegExp(`^/catalogue/quiz-banks/${UUID}/publish$`), written(publish)],
  ['POST', new RegExp(`^/catalogue/quiz-banks/${UUID}/restore$`), written(restore)],
  ['POST', /^\/live\/linguaklar\/admin\/preview$/, preview],
];
