/**
 * Simulateur · quiz en direct (EVO-122) et quiz partagés de l'école (EVO-126), aux formes de live-quiz.ts et aux règles
 * d'Évaluations (LiveRules) : bibliothèque, éditeur (version, historique, partage), brouillon proposé par LinguaKlar,
 * parties, réponses, points (base décroissante, bonus de série), étapes et résultats.
 *
 * Le simulateur joue **l'autre côté**, dans la page (deux onglets ne partagent rien) :
 * - écran de l'animateur : six élèves fictifs rejoignent la partie puis répondent à chaque question ;
 * - écran du joueur : partie d'essai animée par « Sophie L. » (code 482913, aussi affiché par la page « Rejoindre » du
 *   simulateur), qui avance seule ; trois camarades fictifs jouent aussi.
 * Faux canal « live:<id> » et « live-host:<id> » : événement `linguacap:mock-live` ; signal `live` du compte :
 * `linguacap:mock-signal`. Délais divisés par `localStorage['linguacap-live-speed']` (tests : 10). La partie d'essai
 * figure dans `GET /live/games/current` dès qu'elle a été rejointe, ou si `localStorage['linguacap-mock-live'] = '1'`.
 * Parties sans animateur (EVO-140/141, mock-live-linguaklar.ts) : `linguaklar` (début prévu, étapes de 5 s, classement
 * sauté pour un joueur seul), créées par `newGame` et jouées ici comme les autres.
 *
 * Comptes : Marie Weber (`?as=professeur`) est principale de l'École des Tilleuls et professeure de la classe fictive
 * « B1 · objectif » ; Sophie Lambert, collègue de l'école, a partagé « Au café : commander ».
 */
import type { Context, Route } from './mock-api';
import { conflict, extensionState, fixedId, forbidden, IDS, invalid, newId, notFound, now, UUID, userById } from './mock-api';
import { activeSchoolOf, isTeacherRole, memberName, SCHOOL_PEOPLE, schoolById, TILLEULS_ID } from './mock-school-data';
import { closeMeanings } from '../features/cards/card-games';
import type {
  LiveCurrentGame, LiveGameScope, LiveGameSummary, LiveHostView, LiveOption, LivePlayerRow, LivePlayerView, LiveQuestion,
  LiveQuizDetail, LiveQuizSummary, LiveResults, LiveRevision, LiveState, LiveStatus,
} from './live-quiz';

const MOCK_LIVE_EVENT = 'linguacap:mock-live';
const DEMO_CODE = '482913';
const CLASS_ID = fixedId(0xc1a5);
const CLASS_NAME = 'B1 · objectif';
const GRACE_MS = 1500;
const LOBBY_MS = 30 * 60_000;
const GAME_MS = 2 * 3600_000;
const FORMER_MEMBER = 'Ancien membre de l’école';
const NO_GAME = 'Aucune partie en cours ne porte ce code.';
const HOST_ONLY = 'Seul un professeur de cette classe ou de cette école anime une partie.';
const VERSION_CONFLICT = 'Un autre professeur vient de modifier ce quiz : rechargez-le avant de l’enregistrer.';
const IDS4 = ['a', 'b', 'c', 'd'];

const speed = () => {
  try {
    const value = Number(window.localStorage.getItem('linguacap-live-speed'));
    return Number.isFinite(value) && value >= 1 ? value : 1;
  } catch { return 1; }
};
export const later = (ms: number, run: () => void) => window.setTimeout(run, ms / speed());
export { speed };
/** EVO-140/141 : révélation et classement d'une partie sans animateur (5 s chacun). */
const AUTO_STEP_MS = 5000;
export const shortName = (name: string) => {
  const words = name.trim().split(/\s+/);
  return words.length > 1 ? `${words[0]} ${words[words.length - 1][0]}.` : words[0] || 'Élève';
};

// ——— Quiz enregistrés ———

interface QuizRec {
  id: string; ownerId: string; schoolId: string | null; title: string; levelCode: string; source: 'teacher' | 'generated';
  questionSeconds: number; version: number; questions: LiveQuestion[]; createdAt: string; updatedAt: string;
  updatedBy: string | null; archivedAt: string | null; clientId: string | null; revisions: LiveRevision[];
}

export const choice = (prompt: string, labels: string[], correct = 0, extra: Partial<LiveQuestion> = {}): LiveQuestion => ({
  kind: 'choice', prompt, options: labels.map((label, index) => ({ id: IDS4[index], label })), correctIds: [IDS4[correct]],
  seconds: null, points: 'standard', explanation: '', sourceRef: null, ...extra,
});
export const trueFalse = (prompt: string, truth: boolean, explanation = ''): LiveQuestion => ({
  kind: 'true_false', prompt, options: [{ id: 'a', label: 'Vrai' }, { id: 'b', label: 'Faux' }], correctIds: [truth ? 'a' : 'b'],
  seconds: null, points: 'standard', explanation, sourceRef: null,
});

function seed(): { quizzes: QuizRec[] } {
  const day = 86_400_000;
  const at = (days: number) => new Date(Date.now() - days * day).toISOString();
  const revision = (version: number, editor: string, change: LiveRevision['change'], days: number, fields: string[] = []): LiveRevision =>
    ({ version, editedAt: at(days), editor: { id: editor, name: '' }, change, fields });
  return {
    quizzes: [
      {
        id: fixedId(0x9a01), ownerId: IDS.weber, schoolId: null, title: 'Les nombres de 1 à 20', levelCode: 'A1', source: 'teacher',
        questionSeconds: 20, version: 1, createdAt: at(6), updatedAt: at(6), updatedBy: IDS.weber, archivedAt: null, clientId: null,
        questions: [
          choice('Comment dit-on « douze » en allemand ?', ['zwölf', 'zwanzig', 'zwei', 'elf']),
          choice('« siebzehn » veut dire…', ['dix-sept', 'soixante-dix', 'sept', 'seize']),
          trueFalse('« dreizehn » se dit pour 30.', false, 'dreizehn = 13 ; 30 se dit dreißig.'),
          choice('Combien font zwei plus drei ?', ['fünf', 'vier', 'sechs'], 0, { points: 'double' }),
        ],
        revisions: [revision(1, IDS.weber, 'created', 6)],
      },
      {
        id: fixedId(0x9a02), ownerId: SCHOOL_PEOPLE.sophie, schoolId: TILLEULS_ID, title: 'Au café : commander', levelCode: 'A1',
        source: 'generated', questionSeconds: 20, version: 2, createdAt: at(4), updatedAt: at(1), updatedBy: IDS.weber,
        archivedAt: null, clientId: null,
        questions: [
          choice('Que veut dire « der Kaffee » ?', ['le café', 'le thé', 'le gâteau', 'l’eau'], 0, { sourceRef: 'vocabulary:a1-cafe/kaffee' }),
          choice('Quel est l’article de « Tasse » ?', ['der', 'die', 'das'], 1, { sourceRef: 'gender:a1-cafe/tasse' }),
          choice('Complétez : Ich ___ einen Tee, bitte.', ['möchte', 'möchtest', 'möchten']),
        ],
        revisions: [revision(2, IDS.weber, 'edited', 1, ['questions']), revision(1, SCHOOL_PEOPLE.sophie, 'created', 4)],
      },
    ],
  };
}
const data = () => extensionState('live-quiz', seed);

interface Viewer { id: string; role: string; name: string; schoolId: string | null; schoolRole: string | null }
function viewerOf(actor: Context['actor']): Viewer {
  const school = actor.role === 'teacher' || actor.role === 'learner' ? activeSchoolOf(actor.id) : null;
  return { id: actor.id, role: actor.role, name: actor.displayName, schoolId: school?.school.id ?? null, schoolRole: school?.member.role ?? null };
}
const schoolStaff = (viewer: Viewer) => viewer.role === 'teacher' && viewer.schoolId !== null && viewer.schoolRole !== null
  && isTeacherRole(viewer.schoolRole as 'principal' | 'teacher');
const canRead = (viewer: Viewer, quiz: QuizRec) => viewer.role === 'admin'
  || (quiz.schoolId === null ? viewer.role === 'teacher' && quiz.ownerId === viewer.id : schoolStaff(viewer) && quiz.schoolId === viewer.schoolId);
const canEdit = (viewer: Viewer, quiz: QuizRec) => viewer.role !== 'admin' && canRead(viewer, quiz);
const canArchive = (viewer: Viewer, quiz: QuizRec) => canEdit(viewer, quiz)
  && (quiz.ownerId === viewer.id || (quiz.schoolId !== null && viewer.schoolRole === 'principal'));

function personName(id: string, viewer: Viewer): string {
  if (id === viewer.id) return viewer.name;
  if (viewer.schoolId) {
    const school = schoolById(viewer.schoolId);
    const member = school?.members.find((item) => item.profileId === id && item.status === 'active' && item.role !== 'learner');
    if (member) return memberName(member);
  }
  return FORMER_MEMBER;
}
const person = (id: string, viewer: Viewer) => ({ id, name: personName(id, viewer) });

function summary(quiz: QuizRec, viewer: Viewer): LiveQuizSummary {
  return {
    id: quiz.id, title: quiz.title, levelCode: quiz.levelCode, source: quiz.source, questionCount: quiz.questions.length,
    questionSeconds: quiz.questionSeconds, shared: quiz.schoolId !== null, schoolId: quiz.schoolId, author: person(quiz.ownerId, viewer),
    updatedBy: !quiz.updatedBy || (quiz.updatedBy === quiz.ownerId && quiz.version === 1) ? null : person(quiz.updatedBy, viewer),
    createdAt: quiz.createdAt, updatedAt: quiz.updatedAt, version: quiz.version,
    canEdit: !quiz.archivedAt && canEdit(viewer, quiz), canArchive: !quiz.archivedAt && canArchive(viewer, quiz), archivedAt: quiz.archivedAt,
  };
}
const detail = (quiz: QuizRec, viewer: Viewer, released = false): LiveQuizDetail => {
  const base = summary(quiz, viewer);
  return { ...base, canEdit: base.canEdit && !released, canArchive: base.canArchive && !released, questions: structuredClone(quiz.questions), released };
};

function readable(viewer: Viewer, id: string): QuizRec {
  const quiz = data().quizzes.find((item) => item.id === id);
  if (!quiz || !canRead(viewer, quiz)) throw notFound('Quiz introuvable.');
  return quiz;
}
const requireTeacher = (viewer: Viewer) => {
  if (viewer.role !== 'teacher') throw forbidden('Les quiz en direct sont préparés par les professeurs.');
};

function level(value: unknown): string {
  if (typeof value !== 'string' || !/^[ABC][12]$/.test(value)) throw invalid('Niveau invalide (A1 à C2).');
  return value;
}
function seconds(value: unknown, fallback: number): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || value < 5 || value > 120) throw invalid('La durée d’une question va de 5 à 120 secondes.');
  return value;
}
function title(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < 3 || text.length > 80) throw invalid('Le titre du quiz compte de 3 à 80 caractères.');
  return text;
}

/** Questions reçues, contrôlées et renumérotées comme LiveRules.questions. */
function questionsOf(value: unknown): LiveQuestion[] {
  if (!Array.isArray(value) || value.length === 0) throw invalid('Ajoutez au moins une question.');
  if (value.length > 50) throw invalid('Un quiz compte 50 questions au plus.');
  return value.map((raw, position) => {
    const item = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const kind = item.kind ?? 'choice';
    if (kind !== 'choice' && kind !== 'true_false') throw invalid(`Question ${position + 1} : type inconnu (choix ou vrai-faux).`);
    const prompt = typeof item.prompt === 'string' ? item.prompt.trim() : '';
    if (!prompt || prompt.length > 200) throw invalid(`Question ${position + 1} : l’énoncé compte de 1 à 200 caractères.`);
    const rawOptions = Array.isArray(item.options) ? item.options as Record<string, unknown>[] : [];
    const renamed = new Map<string, string>();
    let options: LiveOption[];
    if (kind === 'true_false') {
      renamed.set(String(rawOptions[0]?.id ?? 'a'), 'a');
      renamed.set(String(rawOptions[1]?.id ?? 'b'), 'b');
      options = [{ id: 'a', label: 'Vrai' }, { id: 'b', label: 'Faux' }];
    } else {
      if (rawOptions.length < 2 || rawOptions.length > 4) throw invalid(`Question ${position + 1} : proposez de 2 à 4 réponses.`);
      const labels = new Set<string>();
      options = rawOptions.map((option, index) => {
        const id = typeof option.id === 'string' ? option.id : '';
        const label = typeof option.label === 'string' ? option.label.trim() : '';
        if (!/^[a-z0-9]{1,8}$/.test(id) || renamed.has(id)) throw invalid(`Question ${position + 1} : identifiants de réponse invalides.`);
        if (!label || label.length > 80) throw invalid(`Question ${position + 1} : chaque réponse compte de 1 à 80 caractères.`);
        if (labels.has(label.toLowerCase())) throw invalid(`Question ${position + 1} : deux réponses sont identiques.`);
        labels.add(label.toLowerCase());
        renamed.set(id, IDS4[index]);
        return { id: IDS4[index], label };
      });
    }
    const correct = new Set<string>();
    for (const id of Array.isArray(item.correctIds) ? item.correctIds : []) {
      const mapped = renamed.get(String(id));
      if (!mapped) throw invalid(`Question ${position + 1} : la bonne réponse n’est pas parmi les réponses.`);
      correct.add(mapped);
    }
    if (!correct.size) throw invalid(`Question ${position + 1} : cochez la bonne réponse.`);
    if (kind === 'true_false' && correct.size !== 1) throw invalid(`Question ${position + 1} : une seule bonne réponse pour un vrai-faux.`);
    if (correct.size === options.length) throw invalid(`Question ${position + 1} : toutes les réponses ne peuvent pas être justes.`);
    const points = item.points ?? 'standard';
    if (points !== 'standard' && points !== 'double') throw invalid(`Question ${position + 1} : points standard ou double.`);
    const explanation = typeof item.explanation === 'string' ? item.explanation.trim() : '';
    if (explanation.length > 300) throw invalid(`Question ${position + 1} : l’explication compte 300 caractères au plus.`);
    return {
      kind, prompt, options, correctIds: options.map((option) => option.id).filter((id) => correct.has(id)),
      seconds: item.seconds === null || item.seconds === undefined ? null : seconds(item.seconds, 20), points, explanation,
      sourceRef: typeof item.sourceRef === 'string' && item.sourceRef.trim() ? item.sourceRef.trim().slice(0, 200) : null,
    } satisfies LiveQuestion;
  });
}

function listQuizzes({ actor, query }: Context) {
  const viewer = viewerOf(actor);
  if (viewer.role !== 'teacher' && viewer.role !== 'admin') throw forbidden('Les quiz en direct sont préparés par les professeurs.');
  const scope = query.get('scope') ?? 'mine';
  if (scope !== 'mine' && scope !== 'school') throw invalid('Portée inconnue : mine ou school.');
  const quizzes = data().quizzes.filter((quiz) => !quiz.archivedAt && (scope === 'mine'
    ? quiz.ownerId === viewer.id && (quiz.schoolId === null || quiz.schoolId === viewer.schoolId)
    : schoolStaff(viewer) && quiz.schoolId === viewer.schoolId)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const school = schoolStaff(viewer) && viewer.schoolId ? { id: viewer.schoolId, name: schoolById(viewer.schoolId)?.name ?? '' } : null;
  return { scope, school, quizzes: quizzes.map((quiz) => summary(quiz, viewer)) };
}

function createQuiz({ actor, body }: Context, change: LiveRevision['change'] = 'created') {
  const viewer = viewerOf(actor);
  requireTeacher(viewer);
  const clientId = typeof body.clientId === 'string' ? body.clientId : null;
  const replay = clientId ? data().quizzes.find((quiz) => quiz.ownerId === viewer.id && quiz.clientId === clientId) : undefined;
  if (replay) return { status: 200, body: detail(replay, viewer) };
  const share = typeof body.shareWithSchool === 'boolean' ? body.shareWithSchool : schoolStaff(viewer);
  if (share && !schoolStaff(viewer)) throw conflict('Rejoignez une école pour partager vos quiz avec ses professeurs.');
  const at = now();
  const quiz: QuizRec = {
    id: newId(), ownerId: viewer.id, schoolId: share ? viewer.schoolId : null, title: title(body.title), levelCode: level(body.levelCode),
    source: body.source === 'generated' ? 'generated' : 'teacher', questionSeconds: seconds(body.questionSeconds, 20), version: 1,
    questions: questionsOf(body.questions), createdAt: at, updatedAt: at, updatedBy: viewer.id, archivedAt: null, clientId,
    revisions: [{ version: 1, editedAt: at, editor: { id: viewer.id, name: '' }, change, fields: [] }],
  };
  data().quizzes.unshift(quiz);
  return { status: 201, body: detail(quiz, viewer) };
}

function updateQuiz({ actor, body, params }: Context) {
  const viewer = viewerOf(actor);
  const quiz = readable(viewer, params[0]);
  if (!canEdit(viewer, quiz)) throw forbidden('Vous ne pouvez pas modifier ce quiz.');
  if (typeof body.version !== 'number') throw invalid('Indiquez la version du quiz que vous modifiez.');
  if (quiz.archivedAt) throw conflict('Ce quiz est archivé : dupliquez-le pour le modifier.');
  if (body.version !== quiz.version) throw conflict(VERSION_CONFLICT);
  const fields: string[] = [];
  const next = {
    title: 'title' in body ? title(body.title) : quiz.title,
    levelCode: 'levelCode' in body ? level(body.levelCode) : quiz.levelCode,
    questionSeconds: 'questionSeconds' in body ? seconds(body.questionSeconds, quiz.questionSeconds) : quiz.questionSeconds,
    questions: 'questions' in body ? questionsOf(body.questions) : quiz.questions,
  };
  if (next.title !== quiz.title) fields.push('title');
  if (next.levelCode !== quiz.levelCode) fields.push('levelCode');
  if (next.questionSeconds !== quiz.questionSeconds) fields.push('questionSeconds');
  if (JSON.stringify(next.questions) !== JSON.stringify(quiz.questions)) fields.push('questions');
  let schoolId = quiz.schoolId;
  if (typeof body.shareWithSchool === 'boolean') {
    if (body.shareWithSchool && !quiz.schoolId) {
      if (!(quiz.ownerId === viewer.id && schoolStaff(viewer))) throw forbidden('Seul l’auteur, membre d’une école, partage ce quiz avec l’école.');
      schoolId = viewer.schoolId;
    } else if (!body.shareWithSchool && quiz.schoolId) {
      if (!canArchive(viewer, quiz)) throw forbidden('Seuls l’auteur et le principal retirent ce quiz de l’école.');
      schoolId = null;
    }
  }
  const shareChanged = schoolId !== quiz.schoolId;
  if (shareChanged) fields.push('shared');
  if (!fields.length) return detail(quiz, viewer);
  const change: LiveRevision['change'] = !shareChanged || fields.length > 1 ? 'edited' : schoolId ? 'shared' : 'unshared';
  Object.assign(quiz, next, { schoolId, version: quiz.version + 1, updatedAt: now(), updatedBy: viewer.id });
  quiz.revisions.unshift({ version: quiz.version, editedAt: quiz.updatedAt, editor: { id: viewer.id, name: '' }, change, fields });
  return detail(quiz, viewer, !canRead(viewer, quiz));
}

function archiveQuiz({ actor, params }: Context) {
  const viewer = viewerOf(actor);
  const quiz = readable(viewer, params[0]);
  if (!canArchive(viewer, quiz)) throw forbidden('Seuls l’auteur et le principal archivent ce quiz.');
  if (!quiz.archivedAt) {
    Object.assign(quiz, { archivedAt: now(), version: quiz.version + 1, updatedAt: now(), updatedBy: viewer.id });
    quiz.revisions.unshift({ version: quiz.version, editedAt: quiz.updatedAt, editor: { id: viewer.id, name: '' }, change: 'archived', fields: [] });
  }
  return detail(quiz, viewer);
}

function duplicateQuiz(context: Context) {
  const viewer = viewerOf(context.actor);
  requireTeacher(viewer);
  const quiz = readable(viewer, context.params[0]);
  return createQuiz({ ...context, body: { title: `${quiz.title.slice(0, 72)} (copie)`, levelCode: quiz.levelCode, source: quiz.source,
    questionSeconds: quiz.questionSeconds, questions: quiz.questions, shareWithSchool: false, clientId: context.body.clientId } }, 'duplicated');
}

function history({ actor, params }: Context) {
  const viewer = viewerOf(actor);
  const quiz = readable(viewer, params[0]);
  return { quizId: quiz.id, revisions: quiz.revisions.map((revision) => ({ ...revision, editor: person(revision.editor.id, viewer) })) };
}

// ——— Brouillon proposé par LinguaKlar ———

interface Entry { moduleId: string; id: string; word: string; article: 'der' | 'die' | 'das' | null; pos: string; translation: string }
const LEXICON: Record<string, { modules: { id: string; title: string }[]; entries: Entry[]; questions: LiveQuestion[] }> = {
  A1: {
    modules: [{ id: 'a1-hallo', title: 'Hallo !' }, { id: 'a1-zahlen', title: 'Les nombres' }, { id: 'a1-cafe', title: 'Au café' }],
    entries: [
      { moduleId: 'a1-cafe', id: 'kaffee', word: 'Kaffee', article: 'der', pos: 'noun', translation: 'le café' },
      { moduleId: 'a1-cafe', id: 'tasse', word: 'Tasse', article: 'die', pos: 'noun', translation: 'la tasse' },
      { moduleId: 'a1-cafe', id: 'wasser', word: 'Wasser', article: 'das', pos: 'noun', translation: 'l’eau' },
      { moduleId: 'a1-cafe', id: 'kuchen', word: 'Kuchen', article: 'der', pos: 'noun', translation: 'le gâteau' },
      { moduleId: 'a1-zahlen', id: 'zahl', word: 'Zahl', article: 'die', pos: 'noun', translation: 'le nombre' },
      { moduleId: 'a1-zahlen', id: 'jahr', word: 'Jahr', article: 'das', pos: 'noun', translation: 'l’année' },
      { moduleId: 'a1-hallo', id: 'name', word: 'Name', article: 'der', pos: 'noun', translation: 'le nom' },
      { moduleId: 'a1-hallo', id: 'freund', word: 'Freundin', article: 'die', pos: 'noun', translation: 'l’amie' },
      { moduleId: 'a1-hallo', id: 'heissen', word: 'heißen', article: null, pos: 'verb', translation: 's’appeler' },
      { moduleId: 'a1-hallo', id: 'wohnen', word: 'wohnen', article: null, pos: 'verb', translation: 'habiter' },
      { moduleId: 'a1-zahlen', id: 'alt', word: 'alt', article: null, pos: 'adjective', translation: 'âgé' },
      { moduleId: 'a1-cafe', id: 'lecker', word: 'lecker', article: null, pos: 'adjective', translation: 'délicieux' },
    ],
    questions: [
      choice('Complétez : Ich ___ Anna.', ['heiße', 'heißt', 'heißen'], 0, { sourceRef: 'question:a1-hallo-lesen/q1' }),
      choice('Complétez : Woher ___ du ?', ['kommst', 'komme', 'kommt'], 0, { sourceRef: 'question:a1-hallo-lesen/q2' }),
      choice('Complétez : Ich möchte ___ Kaffee.', ['einen', 'eine', 'ein'], 0, { sourceRef: 'question:a1-cafe-lesen/q1' }),
    ],
  },
};

function generate({ actor, body }: Context) {
  requireTeacher(viewerOf(actor));
  const code = level(body.levelCode);
  const count = typeof body.count === 'number' ? body.count : 10;
  if (count < 5 || count > 20) throw invalid('Un quiz proposé compte de 5 à 20 questions.');
  const allKinds = ['vocabulary', 'translation', 'gender', 'grammar'];
  const kinds = Array.isArray(body.kinds) && body.kinds.length ? body.kinds.map(String) : allKinds;
  if (kinds.some((kind) => !allKinds.includes(kind))) throw invalid('Genre de question inconnu : vocabulaire, traduction, genre ou grammaire.');
  const bank = LEXICON[code] ?? (code === 'C1' || code === 'C2' ? undefined : LEXICON.A1);
  if (!bank) throw conflict(`Aucun cours ${code} n’est publié : LinguaKlar ne peut pas encore proposer de quiz à ce niveau.`);
  const modules = Array.isArray(body.moduleIds) ? body.moduleIds.map(String) : [];
  const entries = bank.entries.filter((entry) => !modules.length || modules.includes(entry.moduleId));
  let state = typeof body.seed === 'number' ? body.seed : Math.floor(Math.random() * 1e9);
  const seed = state;
  const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; };
  const shuffle = <T,>(list: T[]) => { const copy = [...list]; for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; } return copy; };
  const german = (entry: Entry) => (entry.article ? `${entry.article} ${entry.word}` : entry.word);
  const options = (answer: string, others: string[], ref: string, prompt: string, explanation: string) => {
    const labels = shuffle([answer, ...shuffle(others.filter((label) => label !== answer)).slice(0, 3)]);
    return choice(prompt, labels, labels.indexOf(answer), { sourceRef: ref, explanation });
  };
  const pools: Record<string, LiveQuestion[]> = {
    // EVO-147 (LiveSafety.closeMeanings) : jamais d'intrus trop proche de la bonne traduction (« Salut ! Bonjour ! »).
    vocabulary: shuffle(entries).map((entry) => options(entry.translation, bank.entries.filter((other) => other.pos === entry.pos
      && !closeMeanings({ translation: entry.translation, translationEn: null }, { translation: other.translation, translationEn: null })).map((other) => other.translation),
      `vocabulary:${entry.moduleId}/${entry.id}`, `Que veut dire « ${german(entry)} » ?`, `${german(entry)} : ${entry.translation}`)),
    translation: shuffle(entries).map((entry) => options(german(entry), bank.entries.filter((other) => other.pos === entry.pos).map(german),
      `translation:${entry.moduleId}/${entry.id}`, `Comment dit-on « ${entry.translation} » en allemand ?`, `${german(entry)} : ${entry.translation}`)),
    gender: shuffle(entries.filter((entry) => entry.article)).map((entry) => choice(`Quel est l’article de « ${entry.word} » ?`,
      ['der', 'die', 'das'], ['der', 'die', 'das'].indexOf(entry.article ?? 'der'), { sourceRef: `gender:${entry.moduleId}/${entry.id}`, explanation: `${german(entry)} : ${entry.translation}` })),
    grammar: shuffle(bank.questions.filter((question) => !modules.length || modules.some((module) => question.sourceRef?.includes(module)))),
  };
  const used = new Set<string>();
  const questions: LiveQuestion[] = [];
  const counts: Record<string, number> = Object.fromEntries(kinds.map((kind) => [kind, 0]));
  let progress = true;
  while (questions.length < count && progress) {
    progress = false;
    for (const kind of kinds) {
      if (questions.length >= count) break;
      const list = pools[kind];
      while (list.length) {
        const question = list.shift()!;
        const ref = question.sourceRef ?? question.prompt;
        const key = ref.startsWith('gender:') ? ref : ref.replace(/^(vocabulary|translation):/, 'word:');
        if (used.has(key)) continue;
        used.add(key);
        questions.push(question);
        counts[kind] += 1;
        progress = true;
        break;
      }
    }
  }
  if (!questions.length) throw conflict('Ce cours n’a pas encore assez de contenu pour proposer un quiz : choisissez d’autres modules.');
  return { questions, sources: { versionId: fixedId(0xa1a1), levelCode: code, modules: bank.modules, counts, seed, requested: count, produced: questions.length } };
}

// ——— Parties ———

export interface PlayerRec { id: string; name: string; joinedAt: string; score: number; correct: number; streak: number; rank: number | null; removed: boolean; fake: boolean }
interface AnswerRec { optionId: string; answeredAt: number; elapsed: number; correct: boolean; points: number; clientId: string | null }
/** EVO-140/141 : partie sans animateur (quiz LinguaKlar d'un niveau, rejeu, partie rapide). */
export interface AutoRec { kind: 'level' | 'match'; startsAt: number; stepUntil: number | null; replayOf: string | null }
export interface GameRec {
  id: string; hostId: string; hostName: string; quizId: string | null; scope: LiveGameScope; title: string; levelCode: string; code: string;
  status: LiveStatus; index: number; openedAt: number | null; deadline: number | null; questions: (LiveQuestion & { seconds: number })[];
  roster: { id: string; name: string }[]; seq: number; players: PlayerRec[]; answers: Map<number, Map<string, AnswerRec>>;
  createdAt: number; startedAt: number | null; finishedAt: number | null; expiresAt: number; clientId: string | null; auto: boolean;
  state: LiveState; timers: number[]; linguaklar?: AutoRec;
}
export const games = new Map<string, GameRec>();
const FAKES = ['Emma B.', 'Lucas M.', 'Inès K.', 'Hugo P.', 'Zoé R.', 'Nathan D.'];

export const ended = (game: GameRec) => game.status === 'finished' || game.status === 'cancelled';
export const iso = (time: number | null) => (time === null ? null : new Date(time).toISOString());
export const active = (game: GameRec) => game.players.filter((player) => !player.removed);

/** Comme le serveur (EVO-147) : score, puis bonnes réponses ; ex aequo seulement si les deux sont égaux. */
export function ranked(game: GameRec) {
  const order = active(game).sort((a, b) => b.score - a.score || b.correct - a.correct || a.joinedAt.localeCompare(b.joinedAt));
  order.forEach((player, position) => {
    const before = order[position - 1];
    player.rank = position > 0 && before.score === player.score && before.correct === player.correct ? before.rank : position + 1;
  });
  game.players.filter((player) => player.removed).forEach((player) => { player.rank = null; });
}

function buildState(game: GameRec): LiveState {
  const question = game.index >= 0 ? game.questions[game.index] : null;
  const asked = question !== null && (game.status === 'question' || game.status === 'reveal');
  const answers = game.index >= 0 ? game.answers.get(game.index) ?? new Map<string, AnswerRec>() : new Map<string, AnswerRec>();
  const players = active(game);
  const shown = game.status === 'leaderboard' ? 5 : game.status === 'finished' ? 3 : 0;
  const withResults = game.status === 'reveal' || game.status === 'leaderboard' || game.status === 'finished';
  let reveal: LiveState['reveal'] = null;
  if (game.status === 'reveal' && question) {
    const distribution = Object.fromEntries(question.options.map((option) => [option.id, 0]));
    let answered = 0;
    for (const player of players) {
      const answer = answers.get(player.id);
      if (!answer) continue;
      answered += 1;
      distribution[answer.optionId] = (distribution[answer.optionId] ?? 0) + 1;
    }
    reveal = { correctIds: [...question.correctIds], distribution, explanation: question.explanation, answered };
  }
  return {
    seq: game.seq, status: game.status, index: game.index, count: game.questions.length, title: game.title,
    openedAt: asked ? iso(game.openedAt) : null, deadline: asked ? iso(game.deadline) : null, serverTime: now(),
    seconds: question?.seconds ?? null,
    question: asked && question ? { prompt: question.prompt, kind: question.kind, options: structuredClone(question.options), points: question.points } : null,
    players: players.length, reveal,
    top: players.filter((player) => player.rank !== null).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.name.localeCompare(b.name))
      .slice(0, shown).map((player) => ({ playerId: player.id, name: player.name, score: player.score, rank: player.rank ?? 0 })),
    results: withResults ? Object.fromEntries(players.map((player) => {
      const answer = answers.get(player.id);
      return [player.id, [answer?.points ?? 0, player.score, player.rank ?? 0, answer?.correct ? 1 : 0, player.streak] as [number, number, number, number, number]];
    })) : null,
    ...(game.linguaklar ? {
      auto: true, host: 'linguaklar' as const, kind: game.linguaklar.kind, replay: game.linguaklar.replayOf !== null,
      startsAt: iso(game.linguaklar.startsAt),
      stepUntil: game.status === 'reveal' || game.status === 'leaderboard' ? iso(game.linguaklar.stepUntil) : null,
      live: liveBlock(game, players, answers),
    } : {}),
  };
}

/** EVO-154 : partie sans animateur entre élèves (partie rapide, défi, solo) dont chaque réponse est annoncée. */
const LIVELY_PLAYERS = 4;
const lively = (game: GameRec) => Boolean(game.linguaklar) && game.linguaklar?.kind === 'match';

/** Bloc `live` de l'état public, comme LiveRules.live d'Évaluations. */
function liveBlock(game: GameRec, players: PlayerRec[], answers: Map<string, AnswerRec>): NonNullable<LiveState['live']> {
  const small = lively(game) && players.length <= LIVELY_PLAYERS;
  const answered = game.status === 'question' && small
    ? players.map((player) => ({ player, answer: answers.get(player.id) })).filter((entry) => entry.answer)
      .sort((a, b) => (a.answer?.elapsed ?? 0) - (b.answer?.elapsed ?? 0))
      .map(({ player, answer }) => ({ playerId: player.id, name: player.name, ms: answer?.elapsed ?? 0 }))
    : [];
  const waiting = game.status === 'question' && small
    ? players.filter((player) => !answers.has(player.id)).sort((a, b) => a.name.localeCompare(b.name))
      .map((player) => ({ playerId: player.id, name: player.name }))
    : [];
  let fastest: NonNullable<LiveState['live']>['fastest'] = null;
  if (game.status === 'reveal') {
    for (const player of players) {
      const answer = answers.get(player.id);
      if (answer?.correct && (!fastest || answer.elapsed < fastest.ms)) fastest = { playerId: player.id, name: player.name, ms: answer.elapsed };
    }
  }
  const withRows = small && (game.status === 'reveal' || game.status === 'leaderboard' || game.status === 'finished');
  // Rangs d'avant la question : total et bonnes réponses moins ceux de cette question, mêmes égalités que ranked.
  const before = players.map((player) => {
    const answer = answers.get(player.id);
    return { id: player.id, score: player.score - (answer?.points ?? 0), correct: player.correct - (answer?.correct ? 1 : 0) };
  }).sort((a, b) => b.score - a.score || b.correct - a.correct);
  const previous = new Map<string, number>();
  before.forEach((entry, index) => {
    const prior = before[index - 1];
    previous.set(entry.id, index > 0 && prior.score === entry.score && prior.correct === entry.correct ? previous.get(prior.id) ?? index + 1 : index + 1);
  });
  const rows = withRows ? [...players].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.name.localeCompare(b.name)).map((player) => {
    const answer = answers.get(player.id);
    return { playerId: player.id, name: player.name, answered: Boolean(answer), correct: Boolean(answer?.correct), ms: answer ? answer.elapsed : null,
      points: answer?.points ?? 0, score: player.score, rank: player.rank ?? 0, previousRank: previous.get(player.id) ?? 0, streak: player.streak,
      correctTotal: player.correct };
  }) : [];
  return { answered, waiting, fastest, rows };
}

function emit(game: GameRec, signal = false) {
  game.seq += 1;
  game.state = buildState(game);
  window.dispatchEvent(new CustomEvent(MOCK_LIVE_EVENT, { detail: { topic: `live:${game.id}`, event: 'state', payload: structuredClone(game.state) } }));
  if (signal) window.dispatchEvent(new CustomEvent('linguacap:mock-signal', { detail: { kind: 'live' } }));
}
function emitCounts(game: GameRec) {
  const answered = game.index >= 0 ? game.answers.get(game.index)?.size ?? 0 : 0;
  window.dispatchEvent(new CustomEvent(MOCK_LIVE_EVENT, { detail: { topic: `live-host:${game.id}`, event: 'answers',
    payload: { index: game.index, answered, players: active(game).length } } }));
}

function score(correct: boolean, question: GameRec['questions'][number], elapsed: number, streak: number) {
  if (!correct) return 0;
  const base = question.points === 'double' ? 2000 : 1000;
  const raw = Math.round(base * (1 - Math.max(0, elapsed) / (2 * question.seconds * 1000)));
  // Série (EVO-147) : +50 par bonne réponse consécutive dès la deuxième, +250 au plus.
  return Math.max(base / 2, Math.min(base, raw)) + Math.min(250, 50 * streak);
}

function openQuestion(game: GameRec, index: number) {
  game.status = 'question';
  game.index = index;
  game.openedAt = Date.now();
  game.deadline = game.openedAt + game.questions[index].seconds * 1000;
  emit(game);
  // Élèves fictifs : réponse entre 1 et 6 secondes, juste deux fois sur trois.
  for (const player of active(game).filter((item) => item.fake)) {
    const question = game.questions[index];
    later(1000 + Math.random() * Math.min(5000, question.seconds * 400), () => {
      if (game.status !== 'question' || game.index !== index || player.removed) return;
      const right = Math.random() < 0.67;
      const optionId = right ? question.correctIds[0] : question.options.find((option) => !question.correctIds.includes(option.id))?.id ?? 'a';
      record(game, player, index, optionId, null);
    });
  }
  if (game.auto) autoAdvance(game, index);
}

function record(game: GameRec, player: PlayerRec, index: number, optionId: string, clientId: string | null): AnswerRec {
  const question = game.questions[index];
  const time = Date.now();
  const elapsed = Math.max(0, time - (game.openedAt ?? time));
  const correct = question.correctIds.includes(optionId);
  const answer: AnswerRec = { optionId, answeredAt: time, elapsed, correct, points: score(correct, question, elapsed, player.streak), clientId };
  if (!game.answers.has(index)) game.answers.set(index, new Map());
  game.answers.get(index)!.set(player.id, answer);
  emitCounts(game);
  // EVO-154 : petite partie entre élèves, l'état public suit chaque réponse (qui a répondu, en combien de temps).
  if (lively(game) && active(game).length <= LIVELY_PLAYERS) emit(game);
  if (game.auto && active(game).every((item) => game.answers.get(index)?.has(item.id))) later(800, () => step(game, true));
  return answer;
}

/** Révélation : points de la question ajoutés, série remise à zéro sans réponse, rangs recalculés. */
function revealScores(game: GameRec) {
  const answers = game.answers.get(game.index) ?? new Map<string, AnswerRec>();
  for (const player of active(game)) {
    const answer = answers.get(player.id);
    player.score += answer?.points ?? 0;
    player.correct += answer?.correct ? 1 : 0;
    player.streak = answer?.correct ? player.streak + 1 : 0;
  }
  ranked(game);
}

export function finish(game: GameRec, status: 'finished' | 'cancelled') {
  if (ended(game)) return;
  if (game.status === 'question' && status === 'finished') game.answers.delete(game.index);
  game.status = status;
  game.finishedAt = Date.now();
  ranked(game);
  game.timers.forEach((timer) => window.clearTimeout(timer));
  emit(game, true);
}

/** Étape suivante (animateur, ou animateur fictif de la partie d'essai). */
function step(game: GameRec, force: boolean) {
  if (game.status === 'lobby') throw conflict('Lancez d’abord la partie.');
  if (ended(game)) throw conflict('Cette partie est terminée.');
  if (game.status === 'question') {
    const all = active(game).every((player) => game.answers.get(game.index)?.has(player.id));
    if (!force && !all && Date.now() < (game.deadline ?? 0)) throw conflict('Le temps n’est pas écoulé : attendez la fin ou passez la question.');
    game.status = 'reveal';
    revealScores(game);
    if (game.linguaklar) game.linguaklar.stepUntil = Date.now() + AUTO_STEP_MS / speed();
    emit(game);
  } else if (game.status === 'reveal' && game.linguaklar && active(game).length <= 1) {
    // Partie sans animateur, joueur seul : pas de classement entre les questions.
    if (game.index + 1 < game.questions.length) openQuestion(game, game.index + 1);
    else finish(game, 'finished');
    return;
  } else if (game.status === 'reveal') {
    game.status = 'leaderboard';
    if (game.linguaklar) game.linguaklar.stepUntil = Date.now() + AUTO_STEP_MS / speed();
    emit(game);
  } else if (game.status === 'leaderboard') {
    if (game.index + 1 < game.questions.length) openQuestion(game, game.index + 1);
    else finish(game, 'finished');
    return;
  }
  if (game.auto) autoAdvance(game, game.index);
}

/** Animateur fictif de la partie d'essai : révélation à l'échéance, puis classement et question suivante. */
function autoAdvance(game: GameRec, index: number) {
  const status = game.status;
  // Question : échéance (délai accéléré par linguacap-live-speed) ; révélation et classement : 2,5 s, toujours.
  const run = () => {
    if (game.status !== status || game.index !== index || ended(game)) return;
    try { step(game, true); } catch { /* étape déjà passée */ }
  };
  game.timers.push(status === 'question'
    ? later(Math.max(0, (game.deadline ?? Date.now()) - Date.now()) + GRACE_MS, run)
    : game.linguaklar ? later(AUTO_STEP_MS, run) : window.setTimeout(run, 2500));
}

export function newGame(fields: { hostId: string; hostName: string; quizId: string | null; scope: LiveGameScope; title: string; levelCode: string;
  questions: LiveQuestion[]; fallback: number; roster: { id: string; name: string }[]; code: string; clientId: string | null; auto: boolean;
  id?: string; linguaklar?: AutoRec }): GameRec {
  const created = Date.now();
  const game: GameRec = {
    id: fields.id ?? newId(), hostId: fields.hostId, hostName: fields.hostName, quizId: fields.quizId, scope: fields.scope, title: fields.title,
    levelCode: fields.levelCode, code: fields.code, status: 'lobby', index: -1, openedAt: null, deadline: null,
    questions: fields.questions.map((question) => ({ ...structuredClone(question), seconds: question.seconds ?? fields.fallback })),
    roster: fields.roster, seq: 0, players: [], answers: new Map(), createdAt: created, startedAt: null, finishedAt: null,
    expiresAt: created + LOBBY_MS, clientId: fields.clientId, auto: fields.auto, state: undefined as unknown as LiveState, timers: [],
    linguaklar: fields.linguaklar,
  };
  if (game.linguaklar) {
    // Sans animateur : la partie commence seule à l'heure prévue et se ferme 15 minutes après sa fin prévue.
    const length = game.questions.reduce((total, question) => total + question.seconds * 1000 + GRACE_MS + 2 * AUTO_STEP_MS, 0);
    game.expiresAt = game.linguaklar.startsAt + length + 15 * 60_000;
    game.timers.push(window.setTimeout(() => {
      if (game.status !== 'lobby') return;
      game.startedAt = Date.now();
      openQuestion(game, 0);
      window.dispatchEvent(new CustomEvent('linguacap:mock-signal', { detail: { kind: 'live' } }));
    }, Math.max(0, game.linguaklar.startsAt - created)));
  }
  games.set(game.id, game);
  emit(game, true);
  return game;
}

export function addPlayer(game: GameRec, id: string, name: string, fake: boolean) {
  if (game.players.some((player) => player.id === id)) return;
  game.players.push({ id, name, joinedAt: new Date().toISOString(), score: 0, correct: 0, streak: 0, rank: null, removed: false, fake });
  emitCounts(game);
}

function startGame(game: GameRec) {
  if (game.status !== 'lobby') throw conflict('La partie a déjà commencé.');
  if (!active(game).length) throw conflict('Attendez qu’au moins un élève ait rejoint la partie.');
  game.startedAt = Date.now();
  game.expiresAt = game.startedAt + GAME_MS;
  openQuestion(game, 0);
  window.dispatchEvent(new CustomEvent('linguacap:mock-signal', { detail: { kind: 'live' } }));
}

/** Échéances : salle d'attente de 30 minutes, partie de 2 heures. */
function settle(game: GameRec) {
  if (!ended(game) && Date.now() > game.expiresAt) finish(game, game.status === 'lobby' ? 'cancelled' : 'finished');
}

function scopesOf(viewer: Viewer): LiveGameScope[] {
  if (viewer.role !== 'teacher') return [];
  const scopes: LiveGameScope[] = [];
  if (viewer.id === IDS.weber) scopes.push({ kind: 'class', id: CLASS_ID, name: CLASS_NAME, levelCode: 'B1' });
  if (schoolStaff(viewer) && viewer.schoolId) scopes.push({ kind: 'school', id: viewer.schoolId, name: schoolById(viewer.schoolId)?.name ?? '', levelCode: null });
  return scopes;
}
function rosterOf(scope: LiveGameScope): { id: string; name: string }[] {
  const real = scope.kind === 'school'
    ? (schoolById(scope.id)?.members ?? []).filter((member) => member.status === 'active' && member.role === 'learner')
      .map((member) => ({ id: member.profileId, name: shortName(memberName(member)) }))
    : [IDS.suivi, IDS.yanis].map((id) => ({ id, name: shortName(userById(id)?.displayName ?? 'Élève') }));
  return [...real, ...FAKES.map((name, index) => ({ id: fixedId(0xfa00 + index), name }))];
}

function createGame({ actor, body }: Context) {
  const viewer = viewerOf(actor);
  if (viewer.role !== 'teacher') throw forbidden(HOST_ONLY);
  const scopeBody = (body.scope ?? {}) as Record<string, unknown>;
  if (scopeBody.kind !== 'class' && scopeBody.kind !== 'school') throw invalid('Choisissez une classe ou l’école.');
  const scope = scopesOf(viewer).find((item) => item.kind === scopeBody.kind && item.id === scopeBody.id);
  if (!scope) throw forbidden(HOST_ONLY);
  const clientId = typeof body.clientId === 'string' ? body.clientId : null;
  const replay = clientId ? [...games.values()].find((game) => game.hostId === viewer.id && game.clientId === clientId) : undefined;
  if (replay) return { status: 200, body: hostView(replay, viewer.id) };
  const open = [...games.values()].find((game) => game.hostId === viewer.id && !ended(game));
  if (open) {
    settle(open);
    if (!ended(open)) throw conflict('Une partie est déjà en cours : terminez-la ou annulez-la avant d’en lancer une autre.');
  }
  let source: { title: string; levelCode: string; questions: LiveQuestion[]; fallback: number; quizId: string | null };
  if (typeof body.quizId === 'string') {
    const quiz = readable(viewer, body.quizId);
    if (quiz.archivedAt) throw conflict('Ce quiz est archivé : dupliquez-le pour l’animer.');
    source = { title: quiz.title, levelCode: quiz.levelCode, questions: quiz.questions, fallback: seconds(body.questionSeconds, quiz.questionSeconds), quizId: quiz.id };
  } else {
    source = { title: title(body.title ?? 'Quiz en direct'), levelCode: level(body.levelCode ?? scope.levelCode ?? 'A1'), questions: questionsOf(body.questions),
      fallback: seconds(body.questionSeconds, 20), quizId: null };
  }
  let code = String(Math.floor(100000 + Math.random() * 899999));
  while (code === DEMO_CODE || [...games.values()].some((game) => !ended(game) && game.code === code)) code = String(Math.floor(100000 + Math.random() * 899999));
  const game = newGame({ hostId: viewer.id, hostName: viewer.name, quizId: source.quizId, scope, title: source.title, levelCode: source.levelCode,
    questions: source.questions, fallback: source.fallback, roster: rosterOf(scope), code, clientId, auto: false });
  // Élèves fictifs : ils rejoignent la salle d'attente un à un.
  FAKES.forEach((name, index) => game.timers.push(later(700 + index * 650, () => {
    if (game.status === 'lobby') addPlayer(game, fixedId(0xfa00 + index), name, true);
  })));
  return { status: 201, body: hostView(game, viewer.id) };
}

/** Partie d'essai de l'élève (code 482913), animée par « Sophie L. », créée à la demande. */
function demoGame(actor: Context['actor']): GameRec {
  const existing = [...games.values()].find((game) => game.code === DEMO_CODE && !ended(game));
  if (existing) return existing;
  const school = activeSchoolOf(actor.id);
  const scope: LiveGameScope = school ? { kind: 'school', id: school.school.id, name: school.school.name } : { kind: 'class', id: CLASS_ID, name: 'Classe de démonstration' };
  const game = newGame({ hostId: SCHOOL_PEOPLE.sophie, hostName: 'Sophie Lambert', quizId: null, scope, title: 'Quiz d’essai : au café',
    levelCode: 'A1', fallback: 12, code: DEMO_CODE, clientId: null, auto: true,
    questions: [
      choice('Que veut dire « der Kaffee » ?', ['le café', 'le thé', 'le gâteau', 'l’eau']),
      choice('Quel est l’article de « Tasse » ?', ['der', 'die', 'das'], 1, { explanation: 'die Tasse : la tasse' }),
      trueFalse('« Ich möchte einen Tee » veut dire « Je voudrais un thé ».', true),
    ],
    roster: [{ id: actor.id, name: shortName(actor.displayName) }, ...FAKES.slice(0, 3).map((name, index) => ({ id: fixedId(0xfb00 + index), name }))] });
  FAKES.slice(0, 3).forEach((name, index) => addPlayer(game, fixedId(0xfb00 + index), name, true));
  return game;
}

function playerRow(player: PlayerRec): LivePlayerRow {
  return { playerId: player.id, name: player.name, score: player.score, correct: player.correct, rank: player.rank, removed: player.removed, joinedAt: player.joinedAt };
}
function freshState(game: GameRec): LiveState {
  return { ...structuredClone(game.state), serverTime: now() };
}
function hostView(game: GameRec, viewerId: string, control = true): LiveHostView {
  const live = !ended(game);
  return {
    id: game.id, role: control ? 'host' : 'observer', code: live ? game.code : null, joinPath: live ? `/espace/quiz/rejoindre?code=${game.code}` : null,
    title: game.title, levelCode: game.levelCode, status: game.status, scope: game.scope, questionCount: game.questions.length,
    state: freshState(game), players: game.players.map(playerRow),
    answered: game.status === 'question' || game.status === 'reveal' ? game.answers.get(game.index)?.size ?? 0 : 0,
    activePlayers: active(game).length, maxPlayers: 60, canControl: control && live && game.hostId === viewerId,
    createdAt: iso(game.createdAt)!, startedAt: iso(game.startedAt), finishedAt: iso(game.finishedAt), expiresAt: iso(game.expiresAt)!,
  };
}
export function playerView(game: GameRec, player: PlayerRec): LivePlayerView {
  const answer = game.index >= 0 && (game.status === 'question' || game.status === 'reveal') ? game.answers.get(game.index)?.get(player.id) : undefined;
  return {
    id: game.id, role: 'player', title: game.title, levelCode: game.levelCode, status: game.status, scope: game.scope,
    questionCount: game.questions.length, state: freshState(game),
    me: { playerId: player.id, name: player.name, score: player.score, correct: player.correct, rank: player.rank, removed: player.removed,
      answered: answer ? { questionIndex: game.index, optionId: answer.optionId, answeredAt: iso(answer.answeredAt)! } : null },
  };
}

function gameOf(id: string): GameRec {
  const game = games.get(id);
  if (!game) throw notFound('Partie introuvable.');
  settle(game);
  return game;
}
const isObserver = (viewer: Viewer, game: GameRec) => viewer.role === 'admin'
  || scopesOf(viewer).some((scope) => scope.kind === game.scope.kind && scope.id === game.scope.id);

function readGame({ actor, params }: Context) {
  const game = gameOf(params[0]);
  if (game.hostId === actor.id) return hostView(game, actor.id);
  const player = game.players.find((item) => item.id === actor.id);
  if (player) return playerView(game, player);
  if (isObserver(viewerOf(actor), game)) return hostView(game, actor.id, false);
  throw notFound('Partie introuvable.');
}

function join({ actor, body }: Context) {
  const code = typeof body.code === 'string' ? body.code.replace(/\s/g, '') : '';
  if (!/^[0-9]{6}$/.test(code)) throw invalid('Le code d’une partie compte 6 chiffres.');
  const game = code === DEMO_CODE && actor.role === 'learner' ? demoGame(actor) : [...games.values()].find((item) => item.code === code && !ended(item));
  if (!game) throw notFound(NO_GAME);
  settle(game);
  const existing = game.players.find((player) => player.id === actor.id);
  const member = game.roster.find((item) => item.id === actor.id);
  if (ended(game) || (!member && !existing)) throw notFound(NO_GAME);
  if (existing) {
    if (existing.removed) throw forbidden('Vous avez été retiré de cette partie par l’animateur.');
    return playerView(game, existing);
  }
  if (game.status !== 'lobby' && game.index >= game.questions.length - 1) throw conflict('La dernière question a commencé : il est trop tard pour rejoindre cette partie.');
  if (active(game).length >= 60) throw conflict('La partie est complète (60 joueurs).');
  addPlayer(game, actor.id, member!.name, false);
  // Animateur fictif : la partie commence 2,5 s après l'arrivée de l'élève (salle d'attente visible).
  if (game.auto && game.status === 'lobby') game.timers.push(window.setTimeout(() => { if (game.status === 'lobby') startGame(game); }, 2500));
  return playerView(game, game.players.find((player) => player.id === actor.id)!);
}

function hostGame(actor: Context['actor'], id: string): GameRec {
  const game = gameOf(id);
  if (game.hostId !== actor.id) throw forbidden('Seul l’animateur de la partie la conduit.');
  return game;
}

function answerGame({ actor, body, params }: Context) {
  const game = gameOf(params[0]);
  const player = game.players.find((item) => item.id === actor.id);
  if (typeof body.questionIndex !== 'number' || typeof body.optionId !== 'string') throw invalid('Indiquez la question et la réponse choisie.');
  const index = body.questionIndex;
  const clientId = typeof body.clientId === 'string' ? body.clientId : null;
  if (!player) throw notFound('Vous ne participez pas à cette partie.');
  if (player.removed) throw forbidden('Vous avez été retiré de cette partie par l’animateur.');
  const previous = game.answers.get(index)?.get(player.id);
  if (previous) {
    if (clientId && previous.clientId === clientId) return { accepted: true, questionIndex: index, optionId: previous.optionId, answeredAt: iso(previous.answeredAt) };
    throw conflict('Vous avez déjà répondu à cette question.');
  }
  if (game.status !== 'question' || index !== game.index) throw conflict('Cette question n’est plus ouverte.');
  if (Date.now() > (game.deadline ?? 0) + GRACE_MS) throw conflict('Trop tard : le temps de cette question est écoulé.');
  if (!game.questions[index].options.some((option) => option.id === body.optionId)) throw invalid('Réponse inconnue pour cette question.');
  const answer = record(game, player, index, body.optionId, clientId);
  return { accepted: true, questionIndex: index, optionId: answer.optionId, answeredAt: iso(answer.answeredAt) };
}

function results({ actor, params }: Context) {
  const game = gameOf(params[0]);
  const viewer = viewerOf(actor);
  const me = game.players.find((player) => player.id === actor.id);
  const staff = game.hostId === actor.id || (!me && isObserver(viewer, game));
  if (!staff && !me) throw notFound('Partie introuvable.');
  if (!staff && !ended(game)) throw conflict('Les résultats seront prêts à la fin de la partie.');
  ranked(game);
  const order = [...game.players].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
  const revealed = ended(game) ? game.questions.length : Math.max(0, game.index + (game.status === 'question' ? 0 : 1));
  const questions = game.questions.slice(0, revealed).map((question, index) => {
    const given = game.answers.get(index) ?? new Map<string, AnswerRec>();
    const base = { index, prompt: question.prompt, kind: question.kind, points: question.points, explanation: question.explanation,
      options: structuredClone(question.options), correctIds: [...question.correctIds] };
    if (staff) {
      const distribution = Object.fromEntries(question.options.map((option) => [option.id, 0]));
      given.forEach((answer) => { distribution[answer.optionId] = (distribution[answer.optionId] ?? 0) + 1; });
      const each = [...given.entries()].sort((a, b) => a[1].elapsed - b[1].elapsed)
        .map(([playerId, answer]) => ({ playerId, optionId: answer.optionId, correct: answer.correct, points: answer.points, ms: answer.elapsed }));
      return { ...base, distribution, answered: given.size, correct: [...given.values()].filter((answer) => answer.correct).length, answers: each };
    }
    const mine = given.get(actor.id);
    return { ...base, myOptionId: mine?.optionId ?? null, myPoints: mine?.points ?? 0, myCorrect: Boolean(mine?.correct) };
  });
  return {
    id: game.id, title: game.title, levelCode: game.levelCode, status: game.status, scope: game.scope, questionCount: game.questions.length,
    createdAt: iso(game.createdAt)!, finishedAt: iso(game.finishedAt), viewer: staff ? (game.hostId === actor.id ? 'host' : 'observer') : 'player',
    podium: order.filter((player) => !player.removed && player.rank !== null && player.rank <= 3).map(playerRow),
    players: staff ? order.map(playerRow) : [], questions,
    me: me ? { score: me.score, correct: me.correct, rank: me.rank, players: active(game).length, removed: me.removed,
      bestStreak: bestStreak(game, me.id, revealed) } : null,
  } satisfies LiveResults;
}

/** Plus longue série de bonnes réponses d'un joueur sur les questions révélées (EVO-147). */
function bestStreak(game: GameRec, playerId: string, revealed: number) {
  let best = 0;
  let streak = 0;
  for (let index = 0; index < revealed; index++) {
    streak = game.answers.get(index)?.get(playerId)?.correct ? streak + 1 : 0;
    best = Math.max(best, streak);
  }
  return best;
}

function listGames({ actor, query }: Context) {
  const viewer = viewerOf(actor);
  if (viewer.role !== 'teacher' && viewer.role !== 'admin') throw forbidden('Les parties passées se consultent par les professeurs.');
  const status = query.get('status');
  if (status && !['active', 'finished', 'cancelled'].includes(status)) throw invalid('État inconnu : active, finished ou cancelled.');
  const scopes = scopesOf(viewer);
  const list = [...games.values()].filter((game) => viewer.role === 'admin' || game.hostId === viewer.id
    || scopes.some((scope) => scope.kind === game.scope.kind && scope.id === game.scope.id))
    .filter((game) => !query.get('scopeKind') || game.scope.kind === query.get('scopeKind'))
    .filter((game) => !query.get('scopeId') || game.scope.id === query.get('scopeId'));
  list.forEach(settle);
  const filtered = list.filter((game) => !status || (status === 'active' ? !ended(game) : game.status === status))
    .sort((a, b) => b.createdAt - a.createdAt);
  return { games: filtered.map((game): LiveGameSummary => ({
    id: game.id, title: game.title, levelCode: game.levelCode, status: game.status, scope: game.scope,
    code: !ended(game) && game.hostId === viewer.id ? game.code : null, mine: game.hostId === viewer.id, players: game.players.length,
    questionCount: game.questions.length, createdAt: iso(game.createdAt)!, startedAt: iso(game.startedAt), finishedAt: iso(game.finishedAt),
  })) };
}

function current({ actor }: Context) {
  if (actor.role !== 'learner') return { games: [] };
  let demoWanted = false;
  try { demoWanted = window.localStorage.getItem('linguacap-mock-live') === '1'; } catch { /* stockage fermé */ }
  if (demoWanted) demoGame(actor);
  const list: LiveCurrentGame[] = [];
  for (const game of games.values()) {
    settle(game);
    if (ended(game) || !game.roster.some((member) => member.id === actor.id)) continue;
    const joined = game.players.some((player) => player.id === actor.id && !player.removed);
    if (game.status !== 'lobby' && game.index >= game.questions.length - 1 && !joined) continue;
    list.push({ id: game.id, title: game.title, levelCode: game.levelCode, scopeKind: game.scope.kind, scopeName: game.scope.name,
      status: game.status, code: game.linguaklar ? null : game.code, joined, createdAt: iso(game.createdAt)!,
      host: game.linguaklar ? 'linguaklar' : null, startsAt: game.linguaklar ? iso(game.linguaklar.startsAt) : null });
  }
  return { games: list };
}

/** Partie passée d'exemple : quiz « Les nombres de 1 à 20 » joué hier par la classe. */
function seedPastGame() {
  if ([...games.values()].some((game) => game.code === '000000')) return;
  const quiz = seed().quizzes[0];
  const scope: LiveGameScope = { kind: 'class', id: CLASS_ID, name: CLASS_NAME, levelCode: 'B1' };
  const yesterday = Date.now() - 86_400_000;
  const game: GameRec = {
    id: fixedId(0x9b01), hostId: IDS.weber, hostName: 'Marie Weber', quizId: quiz.id, scope, title: quiz.title, levelCode: 'A1', code: '000000',
    status: 'finished', index: quiz.questions.length - 1, openedAt: yesterday, deadline: yesterday + 20_000,
    questions: quiz.questions.map((question) => ({ ...question, seconds: question.seconds ?? 20 })), roster: [], seq: 30,
    players: [
      { id: IDS.suivi, name: 'Léa D.', joinedAt: new Date(yesterday).toISOString(), score: 4310, correct: 4, streak: 4, rank: 1, removed: false, fake: false },
      { id: IDS.yanis, name: 'Yanis B.', joinedAt: new Date(yesterday).toISOString(), score: 2870, correct: 3, streak: 1, rank: 2, removed: false, fake: false },
      { id: fixedId(0xfa00), name: 'Emma B.', joinedAt: new Date(yesterday).toISOString(), score: 1460, correct: 2, streak: 0, rank: 3, removed: false, fake: true },
    ],
    answers: new Map(), createdAt: yesterday - 120_000, startedAt: yesterday, finishedAt: yesterday + 300_000, expiresAt: yesterday + GAME_MS,
    clientId: null, auto: false, state: undefined as unknown as LiveState, timers: [],
  };
  // Réponses de chacun (EVO-147 : tableau élève par question des résultats), cohérentes avec les totaux ci-dessus.
  const plan: [string, number[]][] = [[IDS.suivi, [950, 1050, 1150, 1160]], [IDS.yanis, [900, 0, 880, 1090]], [fixedId(0xfa00), [0, 700, 760, 0]]];
  game.questions.forEach((question, index) => {
    const given = new Map<string, AnswerRec>();
    for (const [playerId, points] of plan) {
      const correct = points[index] > 0;
      const optionId = correct ? question.correctIds[0] : question.options.find((option) => !question.correctIds.includes(option.id))?.id ?? 'b';
      given.set(playerId, { optionId, answeredAt: yesterday + index * 30_000 + 3000, elapsed: 2100 + index * 700 + (points[index] % 7) * 400,
        correct, points: points[index], clientId: null });
    }
    game.answers.set(index, given);
  });
  game.state = buildState(game);
  games.set(game.id, game);
}
if (typeof window !== 'undefined') seedPastGame();

const scopesRoute = ({ actor }: Context) => ({ scopes: scopesOf(viewerOf(actor)).map((scope) => ({ ...scope, levelCode: scope.levelCode ?? null })) });

export const routes: Route[] = [
  ['GET', /^\/live\/quizzes$/, listQuizzes],
  ['POST', /^\/live\/quizzes$/, (context) => createQuiz(context)],
  ['POST', /^\/live\/quizzes\/generate$/, generate],
  ['GET', new RegExp(`^/live/quizzes/${UUID}$`), ({ actor, params }) => detail(readable(viewerOf(actor), params[0]), viewerOf(actor))],
  ['PUT', new RegExp(`^/live/quizzes/${UUID}$`), updateQuiz],
  ['POST', new RegExp(`^/live/quizzes/${UUID}/archive$`), archiveQuiz],
  ['POST', new RegExp(`^/live/quizzes/${UUID}/duplicate$`), duplicateQuiz],
  ['GET', new RegExp(`^/live/quizzes/${UUID}/history$`), history],
  ['GET', /^\/live\/games\/scopes$/, scopesRoute],
  ['GET', /^\/live\/games\/current$/, current],
  ['GET', /^\/live\/games$/, listGames],
  ['POST', /^\/live\/games$/, createGame],
  ['POST', /^\/live\/games\/join$/, join],
  ['GET', new RegExp(`^/live/games/${UUID}$`), readGame],
  ['GET', new RegExp(`^/live/games/${UUID}/results$`), results],
  ['POST', new RegExp(`^/live/games/${UUID}/start$`), ({ actor, params }) => { const game = hostGame(actor, params[0]); startGame(game); return hostView(game, actor.id); }],
  ['POST', new RegExp(`^/live/games/${UUID}/next$`), ({ actor, params, body }) => { const game = hostGame(actor, params[0]); step(game, body.force === true); return hostView(game, actor.id); }],
  ['POST', new RegExp(`^/live/games/${UUID}/cancel$`), ({ actor, params }) => { const game = hostGame(actor, params[0]); finish(game, 'cancelled'); return hostView(game, actor.id); }],
  ['POST', new RegExp(`^/live/games/${UUID}/answers$`), answerGame],
  ['POST', new RegExp(`^/live/games/${UUID}/players/${UUID}/remove$`), ({ actor, params }) => {
    const game = hostGame(actor, params[0]);
    if (ended(game)) throw conflict('Cette partie est terminée.');
    const player = game.players.find((item) => item.id === params[1]);
    if (!player) throw notFound('Ce joueur ne participe pas à la partie.');
    player.removed = true;
    player.rank = null;
    emitCounts(game);
    return hostView(game, actor.id);
  }],
];

/** Pour les tests : état des parties simulées. */
if (typeof window !== 'undefined') {
  (window as Window & { linguacapLiveQuiz?: unknown }).linguacapLiveQuiz = { games: () => [...games.values()].map((game) => ({ id: game.id, code: game.code, status: game.status })) };
}
