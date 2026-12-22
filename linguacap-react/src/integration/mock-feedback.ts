/*
 * Simulateur · avis et notes (EVO-091), aux formes de feedback.ts et du contrat 1.31.0. Branché par mock-api.ts juste
 * après mock-testing : le complément de la cloche (`GET /notifications/summary`, élément `feedback` de l'administration)
 * passe par `next()`. Données dans `extensionState('feedback')`, recopiées avec l'état (`?reset` les efface).
 *
 * - Utilisateur : `GET /feedback/me`, `POST /feedback` (5 par jour), `PUT /feedback/ratings/{kind}/{ref}`,
 *   `POST /feedback/prompts` (mêmes règles que le service, voir `decide`), `POST /feedback/prompts/dismiss` (EVO-127),
 *   `POST /feedback/nps`, `GET /feedback/{id}`.
 * - Administration : `GET /feedback/inbox`, `POST /feedback/{id}/reply|handle|reopen`, `GET /feedback/ratings`,
 *   `GET /feedback/kpis` ; avis `feedback_answered` et `feedback_handled` à l'auteur (rangés avec ceux de mock-exchanges).
 * - Note de recommandation : proposée seulement avec `?note-recommandation` (gardé pour l'onglet), pour ne pas couvrir les
 *   accueils des autres tests ; les comptes d'exemple n'y ont pas encore répondu.
 * - Exemples : le module « a1-zahlen » mal noté (moyenne 2 sur 5, 5 notes, motifs), « a1-hallo » bien noté, des notes
 *   d'exercices, d'examens, d'un cours et de fonctionnalités, un an de notes de recommandation, des avis à traiter et
 *   traités, ceux d'un compte de test (Tom Mercier, exclus des indicateurs).
 */
import {
  conflict, extensionState, forbidden, IDS, invalid, newId, notFound, now, state, userById, UUID,
  type Context, type Json, type Route, type UserRec,
} from './mock-api';
import { flagsOf, TESTER_IDS } from './mock-testing';
import { FOLLOWER_IDS } from './mock-followers';
import type {
  FeedbackItem, FeedbackKind, FeedbackKpis, FeedbackStatus, MyFeedback, Rating, RatingList, RatingReason, RatingSource, RatingTargetKind,
} from './feedback';
import type { ReportRole } from './reports';

interface RatingRec {
  id: string; userId: string | null; role: ReportRole; testAccount: boolean; targetKind: RatingTargetKind; targetRef: string; targetTitle: string;
  levelCode: string | null; languageId: string | null; trackVersionId: string | null; rating: number; reasons: RatingReason[];
  feedbackId: string | null; source: RatingSource; createdAt: string; updatedAt: string;
}
interface ReplyRec { id: string; kind: 'reply' | 'handled'; text: string | null; authorId: string | null; createdAt: string; clientId: string | null }
interface FeedbackRec {
  id: string; number: number; userId: string | null; role: ReportRole; testAccount: boolean; kind: FeedbackKind; area: string | null;
  screen: string | null; text: string; status: FeedbackStatus; createdAt: string; updatedAt: string; handledAt: string | null;
  ratingId: string | null; npsScore: number | null; clientId: string | null; replies: ReplyRec[];
}
interface PromptRec {
  userId: string; targetKind: RatingTargetKind | 'nps'; targetRef: string | null; shownAt: string; answeredAt: string | null;
  /** EVO-127 : clé (« session:<jour> », « game:<jeu>:<jour> », sinon « <genre>:<contenu> »), « Plus tard », retrait. */
  key?: string; postponedUntil?: string | null; declinedAt?: string | null;
}
interface NpsRec { id: string; userId: string | null; role: ReportRole; testAccount: boolean; score: number; comment: string | null; createdAt: string; clientId: string | null }
interface FeedbackData {
  ratings: RatingRec[]; items: FeedbackRec[]; prompts: PromptRec[]; nps: NpsRec[]; sequence: number;
  /** EVO-127 : sujets retirés par « Ne plus demander pour ceci », par compte. */
  declined?: Record<string, string[]>;
}

const AREA = /^(learner|teacher|follower|admin|common)\.[a-z0-9]+(-[a-z0-9]+)*$/;
/** Contenus (comme le service et la base) : mots reliés par un seul tiret ; examens préfixés ; rubriques `profil.rubrique`. */
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EXAM_REF = /^(passage|blanc|entrainement)-[a-z0-9]+(-[a-z0-9]+)*$/;
const validRef = (kind: string, ref: unknown): ref is string => typeof ref === 'string' && ref.length <= 80
  && (kind === 'feature' ? AREA.test(ref) : kind === 'exam' ? EXAM_REF.test(ref) : SLUG.test(ref));
const SCREEN = /^\/[A-Za-z0-9/:._-]{0,119}$/;
const KINDS: RatingTargetKind[] = ['module', 'course', 'exercise', 'exam', 'feature'];
const REASONS: RatingReason[] = ['too_hard', 'unclear', 'bug', 'audio', 'too_long', 'too_easy'];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const daysAgo = (days: number) => ago(days * DAY);
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-fA-F-]{36}$/.test(value);
const TEAM = 'L’équipe LinguaKarl';
const NPS_FLAG = 'linguacap-mock-note-recommandation';

/** `?note-recommandation` : la note de recommandation est proposée (gardé pour l'onglet). */
function npsDemo(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (new URLSearchParams(window.location.search).has('note-recommandation')) window.sessionStorage.setItem(NPS_FLAG, '1');
    return window.sessionStorage.getItem(NPS_FLAG) === '1';
  } catch { return false; }
}

const roleOf = (user: UserRec | undefined): ReportRole => (user?.role ?? 'learner') as ReportRole;
const testOf = (userId: string | null) => Boolean(userId && flagsOf(userId).testAccount);
const profileOf = (role: string) => (role === 'staff' ? 'admin' : role);

// ---------------------------------------------------------------------------------------------------------------------
// Données d'exemple
// ---------------------------------------------------------------------------------------------------------------------

function seed(): FeedbackData {
  const data: FeedbackData = { ratings: [], items: [], prompts: [], nps: [], sequence: 0 };
  const rate = (userId: string | null, kind: RatingTargetKind, ref: string, title: string, rating: number, reasons: RatingReason[], days: number,
    extra: Partial<RatingRec> = {}) => {
    const user = userId ? userById(userId) : undefined;
    const record: RatingRec = {
      id: newId(), userId, role: extra.role ?? roleOf(user), testAccount: testOf(userId), targetKind: kind, targetRef: ref, targetTitle: title,
      levelCode: extra.levelCode ?? (kind === 'feature' ? null : 'A1'), languageId: kind === 'feature' ? null : 'de', trackVersionId: null,
      rating, reasons, feedbackId: null, source: extra.source ?? 'prompt', createdAt: daysAgo(days), updatedAt: daysAgo(days),
    };
    data.ratings.push(record);
    return record;
  };
  const item = (userId: string | null, kind: FeedbackKind, text: string, days: number, extra: Partial<FeedbackRec> = {}) => {
    const user = userId ? userById(userId) : undefined;
    data.sequence += 1;
    const record: FeedbackRec = {
      id: newId(), number: data.sequence, userId, role: extra.role ?? roleOf(user), testAccount: testOf(userId), kind, area: null, screen: null,
      text, status: 'new', createdAt: daysAgo(days), updatedAt: daysAgo(days), handledAt: null, ratingId: null, npsScore: null, clientId: null,
      replies: [], ...extra,
    };
    data.items.push(record);
    return record;
  };
  const zahlen = 'Nombres, couleurs et coordonnées';
  const hallo = 'Hallo ! Se saluer et se présenter';

  // Module en alerte : 5 notes (dont celle d'un compte effacé), moyenne 2 ; Tom (compte de test) n'y compte pas.
  const hugoZahlen = rate(IDS.autonome, 'module', 'a1-zahlen', zahlen, 2, ['too_long', 'audio'], 9);
  rate(IDS.suivi, 'module', 'a1-zahlen', zahlen, 2, ['too_hard'], 7);
  rate(IDS.yanis, 'module', 'a1-zahlen', zahlen, 3, ['too_long'], 6);
  rate(IDS.awa, 'module', 'a1-zahlen', zahlen, 2, ['audio', 'too_long'], 4);
  rate(null, 'module', 'a1-zahlen', zahlen, 1, ['too_hard', 'unclear'], 20);
  rate(TESTER_IDS.tom, 'module', 'a1-zahlen', zahlen, 5, [], 2, { source: 'manual' });
  // Bien notés.
  rate(IDS.autonome, 'module', 'a1-hallo', hallo, 5, [], 30);
  rate(IDS.suivi, 'module', 'a1-hallo', hallo, 4, [], 25);
  rate(IDS.yanis, 'module', 'a1-hallo', hallo, 4, [], 18, { source: 'manual' });
  rate(IDS.awa, 'module', 'a1-hallo', hallo, 5, [], 12);
  rate(IDS.suivi, 'exercise', 'a1-hallo-ueben', 'Üben : saluer et se présenter', 4, [], 22);
  rate(IDS.yanis, 'exercise', 'a1-zahlen-ueben', 'Üben : les nombres', 3, ['too_hard'], 11);
  rate(IDS.awa, 'exam', 'blanc-a1-a', 'Examen blanc A1 · Sujet A', 4, [], 15);
  rate(IDS.autonome, 'exam', 'entrainement-a1', 'Entraînement à l’examen A1', 3, ['too_long'], 3);
  rate(IDS.weber, 'course', 'de-a1', 'Allemand A1', 4, [], 40, { source: 'manual' });
  rate(IDS.suivi, 'feature', 'learner.cartes', 'Cartes de révision', 5, [], 10);
  rate(IDS.yanis, 'feature', 'learner.cartes', 'Cartes de révision', 4, [], 16);
  rate(IDS.weber, 'feature', 'teacher.corrections', 'Corrections', 3, ['unclear'], 8);

  // Avis : à traiter et traités.
  const hugoComment = item(IDS.autonome, 'rating', 'La dictée des prix va trop vite et le son grésille un peu au début.', 9, { ratingId: hugoZahlen.id });
  hugoZahlen.feedbackId = hugoComment.id;
  item(IDS.suivi, 'app', 'J’aime beaucoup les séances courtes ; j’aimerais pouvoir réécouter les dialogues plus lentement.', 2,
    { screen: '/espace/seances/:id' });
  const marie = item(IDS.weber, 'feature', 'La grille de correction est pratique ; pouvoir reprendre un commentaire d’une copie à l’autre ferait gagner du temps.', 12,
    { area: 'teacher.corrections', status: 'handled', handledAt: daysAgo(3), updatedAt: daysAgo(3), screen: '/espace/corrections' });
  marie.replies.push(
    { id: newId(), kind: 'reply', text: 'Merci Marie, l’idée est notée : nous regardons comment la proposer simplement.', authorId: IDS.morel, createdAt: daysAgo(11), clientId: null },
    { id: newId(), kind: 'handled', text: 'Les commentaires déjà écrits se retrouvent maintenant dans une liste à reprendre en un clic.', authorId: IDS.morel, createdAt: daysAgo(3), clientId: null },
  );
  const nora = item(IDS.parcours, 'app', 'Le thème sombre est agréable le soir, mais certains boutons secondaires se voient mal.', 20,
    { status: 'handled', handledAt: daysAgo(14), updatedAt: daysAgo(14), screen: '/espace' });
  nora.replies.push({ id: newId(), kind: 'handled', text: 'Les boutons secondaires sont plus contrastés en thème sombre.', authorId: IDS.morel, createdAt: daysAgo(14), clientId: null });
  item(FOLLOWER_IDS.anne, 'nps', 'Pratique pour suivre ma nièce, mais j’aimerais une synthèse plus courte.', 5, { npsScore: 6 });
  item(TESTER_IDS.tom, 'app', 'Essai du formulaire d’avis depuis un compte de test.', 1);
  item(IDS.yanis, 'feature', 'Les cartes de révision me motivent, surtout le jeu de mémoire.', 16, { area: 'learner.cartes' });

  // Notes de recommandation sur un an (comptes effacés ou anciens), et les invitations montrées des 90 derniers jours.
  const scores = [10, 9, 8, 6, 9, 10, 7, 9, 5, 10, 8, 9, 3, 9, 10, 7, 8, 9, 10, 6, 9, 8, 10, 9, 4, 9, 10, 8, 9, 7];
  const roles: ReportRole[] = ['learner', 'learner', 'teacher', 'learner', 'follower'];
  scores.forEach((score, index) => {
    data.nps.push({ id: newId(), userId: null, role: roles[index % roles.length], testAccount: false, score, comment: null,
      createdAt: daysAgo(4 + index * 12), clientId: null });
  });
  data.nps.push({ id: newId(), userId: FOLLOWER_IDS.anne, role: 'follower', testAccount: false, score: 6, comment: null, createdAt: daysAgo(5), clientId: null });
  const others = [IDS.autonome, IDS.suivi, IDS.yanis, IDS.awa];
  for (let index = 0; index < 36; index += 1) {
    const userId = others[index % others.length];
    const shownAt = daysAgo(3 + index * 2);
    data.prompts.push({ userId, targetKind: index % 3 ? 'module' : 'exercise', targetRef: `exemple-${index}`, shownAt, answeredAt: index % 5 < 3 ? shownAt : null });
  }
  return data;
}

const feedback = () => extensionState<FeedbackData>('feedback', seed);

// ---------------------------------------------------------------------------------------------------------------------
// Vues
// ---------------------------------------------------------------------------------------------------------------------

function person(userId: string | null, fallback = 'Compte supprimé') {
  const user = userId ? userById(userId) : undefined;
  return { id: user ? user.id : null, name: user?.displayName ?? fallback, role: user ? roleOf(user) : null };
}

function itemView(record: FeedbackRec, staff: boolean): FeedbackItem {
  const rating = record.ratingId ? feedback().ratings.find((item) => item.id === record.ratingId) : undefined;
  return {
    id: record.id, number: record.number, kind: record.kind, area: record.area, screen: record.screen, text: record.text, status: record.status,
    createdAt: record.createdAt, updatedAt: record.updatedAt, handledAt: record.handledAt,
    author: staff ? person(record.userId) : null,
    testAccount: staff ? record.testAccount : false,
    rating: rating ? { targetKind: rating.targetKind, targetRef: rating.targetRef, targetTitle: rating.targetTitle, rating: rating.rating, reasons: rating.reasons } : null,
    npsScore: record.npsScore,
    replies: record.replies.map((reply) => ({
      id: reply.id, kind: reply.kind, text: reply.text, createdAt: reply.createdAt,
      author: staff ? person(reply.authorId, 'Ancien membre de l’équipe').name : TEAM,
    })),
  };
}

function ratingView(record: RatingRec): Rating {
  const comment = record.feedbackId ? feedback().items.find((item) => item.id === record.feedbackId)?.text ?? null : null;
  return {
    targetKind: record.targetKind, targetRef: record.targetRef, targetTitle: record.targetTitle, levelCode: record.levelCode, languageId: record.languageId,
    trackVersionId: record.trackVersionId, rating: record.rating, reasons: record.reasons, comment, feedbackId: record.feedbackId, source: record.source,
    createdAt: record.createdAt, updatedAt: record.updatedAt,
  };
}

const npsRoles = new Set(['learner', 'teacher', 'follower']);
function canRate(role: string, kind: RatingTargetKind) {
  if (kind === 'feature') return true;
  if (role === 'learner') return true;
  return role === 'teacher' && kind === 'course';
}
function requireOpen(actor: UserRec) {
  if (actor.status === 'disabled') throw forbidden('Ce compte est désactivé.');
}
function requireAdmin(actor: UserRec) {
  if (actor.role !== 'admin') throw forbidden('Réservé à l’administration.');
}
function onlyKeys(body: Json, keys: string[]) {
  const extra = Object.keys(body).filter((key) => !keys.includes(key));
  if (extra.length) throw invalid(`Champ inconnu : ${extra.join(', ')}.`);
}
function textOf(value: unknown, max: number, { required = false, what = 'Le texte' } = {}): string | null {
  if (value === undefined || value === null) { if (required) throw invalid(`${what} est obligatoire.`); return null; }
  if (typeof value !== 'string') throw invalid(`${what} doit être un texte.`);
  const trimmed = value.trim();
  if (!trimmed) { if (required) throw invalid(`${what} est obligatoire.`); return null; }
  if ([...trimmed].length > max) throw invalid(`${what} : ${max.toLocaleString('fr-FR')} caractères au plus.`);
  return trimmed;
}
const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();

// ---------------------------------------------------------------------------------------------------------------------
// Utilisateur
// ---------------------------------------------------------------------------------------------------------------------

function myFeedback(actor: UserRec): MyFeedback {
  requireOpen(actor);
  const data = feedback();
  const last = data.nps.filter((item) => item.userId === actor.id).map((item) => item.createdAt).sort().at(-1) ?? null;
  return {
    ratings: data.ratings.filter((item) => item.userId === actor.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(ratingView),
    items: data.items.filter((item) => item.userId === actor.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200)
      .map((item) => itemView(item, false)),
    nps: { eligible: npsRoles.has(actor.role), lastAnsweredAt: last },
  };
}

function createFeedback({ actor, body }: Context) {
  requireOpen(actor);
  onlyKeys(body, ['kind', 'area', 'screen', 'text', 'clientId']);
  if (body.kind !== 'app' && body.kind !== 'feature') throw invalid('Genre d’avis inconnu : app ou feature.');
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
  const data = feedback();
  const replay = data.items.find((item) => item.userId === actor.id && item.clientId === body.clientId);
  if (replay) return { status: 200, body: itemView(replay, false) };
  let area: string | null = null;
  if (body.kind === 'feature') {
    if (typeof body.area !== 'string' || !AREA.test(body.area)) throw invalid('Choisissez la fonctionnalité concernée.');
    const prefix = body.area.split('.')[0];
    if (prefix !== 'common' && prefix !== profileOf(actor.role)) throw invalid('Cette fonctionnalité ne fait pas partie de votre espace.');
    area = body.area;
  } else if (body.area !== undefined && body.area !== null) {
    throw invalid('Un avis général ne cite pas de fonctionnalité.');
  }
  const screen = body.screen === undefined || body.screen === null ? null : String(body.screen);
  if (screen !== null && !SCREEN.test(screen)) throw invalid('Écran invalide.');
  const text = textOf(body.text, 1000, { required: true, what: 'L’avis' }) as string;
  const today = data.items.filter((item) => item.userId === actor.id && item.kind !== 'rating' && item.kind !== 'nps' && sameDay(item.createdAt, now()));
  if (today.length >= 5) throw conflict('Vous avez déjà envoyé 5 avis aujourd’hui. Vous pourrez en envoyer d’autres demain.');
  data.sequence += 1;
  const at = now();
  const record: FeedbackRec = {
    id: newId(), number: data.sequence, userId: actor.id, role: roleOf(actor), testAccount: testOf(actor.id), kind: body.kind, area, screen, text,
    status: 'new', createdAt: at, updatedAt: at, handledAt: null, ratingId: null, npsScore: null, clientId: body.clientId, replies: [],
  };
  data.items.push(record);
  return { status: 201, body: itemView(record, false) };
}

function saveRating({ actor, body, params }: Context) {
  requireOpen(actor);
  const kind = params[0] as RatingTargetKind;
  const ref = decodeURIComponent(params[1]);
  if (!KINDS.includes(kind)) throw notFound('Route inconnue.');
  if (!validRef(kind, ref)) throw invalid('Identifiant du contenu invalide.');
  if (!canRate(actor.role, kind)) throw forbidden('Votre profil ne peut pas noter ce contenu.');
  if (kind === 'feature' && !['common', profileOf(actor.role)].includes(ref.split('.')[0])) throw forbidden('Cette fonctionnalité ne fait pas partie de votre espace.');
  onlyKeys(body, ['title', 'levelCode', 'languageId', 'trackVersionId', 'rating', 'reasons', 'comment']);
  const title = textOf(body.title, 160, { required: true, what: 'Le titre' }) as string;
  if (typeof body.rating !== 'number' || !Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) throw invalid('Note attendue : un entier de 1 à 5.');
  const reasons = body.reasons === undefined || body.reasons === null ? [] : body.reasons;
  if (!Array.isArray(reasons) || reasons.some((reason) => !REASONS.includes(reason as RatingReason)) || new Set(reasons).size !== reasons.length) {
    throw invalid('Motifs inconnus.');
  }
  if (reasons.length && body.rating > 3) throw invalid('Les motifs accompagnent une note de 3 ou moins.');
  const comment = textOf(body.comment, 1000, { what: 'Le commentaire' });
  const levelCode = typeof body.levelCode === 'string' && /^(A0|[ABC][12])$/.test(body.levelCode) ? body.levelCode : null;
  const languageId = typeof body.languageId === 'string' && /^[a-z]{2}$/.test(body.languageId) ? body.languageId : null;
  const trackVersionId = isUuid(body.trackVersionId) ? body.trackVersionId : null;
  const data = feedback();
  const at = now();
  const answers = (item: PromptRec) => (item.targetKind === kind && item.targetRef === ref)
    || (kind === 'feature' && ref === 'learner.seance' && keyOf(item).startsWith('session:'))
    || (kind === 'feature' && ref === 'learner.jeux' && keyOf(item).startsWith('game:'));
  const prompt = data.prompts.find((item) => item.userId === actor.id && answers(item) && !item.answeredAt
    && Date.now() - Date.parse(item.shownAt) < DAY);
  if (prompt) { prompt.answeredAt = at; prompt.postponedUntil = null; }
  let record = data.ratings.find((item) => item.userId === actor.id && item.targetKind === kind && item.targetRef === ref);
  const fields = { targetTitle: title, levelCode, languageId, trackVersionId, rating: body.rating, reasons: reasons as RatingReason[], updatedAt: at };
  if (record) Object.assign(record, fields);
  else {
    record = { id: newId(), userId: actor.id, role: roleOf(actor), testAccount: testOf(actor.id), targetKind: kind, targetRef: ref, feedbackId: null,
      source: prompt ? 'prompt' : 'manual', createdAt: at, ...fields };
    data.ratings.push(record);
  }
  if (comment) {
    const linked = record.feedbackId ? data.items.find((item) => item.id === record.feedbackId) : undefined;
    if (linked) {
      if (linked.text !== comment) Object.assign(linked, { text: comment, status: 'new', handledAt: null, updatedAt: at });
    } else {
      data.sequence += 1;
      const created: FeedbackRec = {
        id: newId(), number: data.sequence, userId: actor.id, role: roleOf(actor), testAccount: testOf(actor.id), kind: 'rating', area: kind === 'feature' ? ref : null,
        screen: null, text: comment, status: 'new', createdAt: at, updatedAt: at, handledAt: null, ratingId: record.id, npsScore: null, clientId: null, replies: [],
      };
      data.items.push(created);
      record.feedbackId = created.id;
    }
  }
  return ratingView(record);
}

const keyOf = (item: PromptRec) => item.key ?? (item.targetKind === 'nps' ? 'nps' : `${item.targetKind}:${item.targetRef}`);
const parisDay = (date = new Date()) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(date);
const OCCASIONS = ['module_end', 'session_end', 'game_end', 'first_use'];
const GAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Ce que retire « Ne plus demander pour ceci » : les fins de séance, un jeu, sinon ce contenu. */
const subjectOf = (key: string) => (key.startsWith('session:') ? 'session' : key.startsWith('nps') ? 'nps'
  : key.startsWith('game:') ? key.slice(0, key.lastIndexOf(':')) : key);
const dueAgain = (item: PromptRec) => !item.answeredAt && !item.declinedAt && Boolean(item.postponedUntil)
  && Date.parse(item.postponedUntil!) <= Date.now();
const tomorrow = () => {
  const next = new Date();
  next.setHours(24, 0, 0, 0);
  return next.toISOString();
};

/**
 * Invitation à noter (comme le service). Sans moment (EVO-091) : une fois par contenu, jamais un contenu déjà noté ni un
 * cours ; au plus 1 par 20 h et 3 par 7 jours (examens : 1 par 20 h seulement) ; pause de 30 jours après 3 invitations
 * sans réponse ; un exercice au plus par 7 jours. Note de recommandation : élève, professeur, suiveur, 14 jours après
 * l'arrivée puis tous les 90 jours, jamais le jour d'une autre invitation (et, dans le simulateur, seulement avec
 * `?note-recommandation`). Avec un moment (EVO-127) : fin de module toujours (un autre jour si une demande a déjà eu
 * lieu), fin de séance ou de jeu une fois par jour, première utilisation une fois ; jamais deux demandes le même jour.
 * Dans tous les cas, « Ne plus demander pour ceci » retire le sujet et « Plus tard » fait revenir la demande à sa date.
 */
function decide({ actor, body }: Context) {
  onlyKeys(body, ['targetKind', 'targetRef', 'occasion', 'game']);
  const kind = body.targetKind;
  const no = { ask: false, promptKey: null, retryAfter: null };
  const later = (at: string) => ({ ask: false, promptKey: null, retryAfter: at });
  const data = feedback();
  const mine = data.prompts.filter((item) => item.userId === actor.id);
  const declined = data.declined?.[actor.id] ?? [];
  const since = (ms: number) => (item: PromptRec) => Date.now() - Date.parse(item.shownAt) < ms;
  if (kind === 'nps') {
    if (body.targetRef !== undefined || body.occasion !== undefined) throw invalid('La note de recommandation ne cite pas de contenu.');
    if (!npsDemo() || !npsRoles.has(actor.role) || actor.status === 'disabled' || declined.includes('nps')) return no;
    if (Date.now() - Date.parse(actor.createdAt) < 14 * DAY) return no;
    if (data.nps.some((item) => item.userId === actor.id && Date.now() - Date.parse(item.createdAt) < 90 * DAY)) return no;
    if (mine.some((item) => item.targetKind === 'nps' && since(90 * DAY)(item))) return no;
    if (mine.some((item) => item.targetKind !== 'nps' && sameDay(item.shownAt, now()))) return no;
    const key = `nps:${parisDay()}`;
    data.prompts.push({ userId: actor.id, targetKind: 'nps', targetRef: null, shownAt: now(), answeredAt: null, key });
    return { ask: true, promptKey: key, retryAfter: null };
  }
  if (!KINDS.includes(kind as RatingTargetKind)) throw invalid('Genre de contenu inconnu.');
  const ref = body.targetRef;
  if (!validRef(kind as string, ref)) throw invalid('Identifiant du contenu invalide.');
  const target = kind as RatingTargetKind;
  const occasion = body.occasion === undefined || body.occasion === null ? null : String(body.occasion);
  if (occasion !== null && !OCCASIONS.includes(occasion)) throw invalid('Moment inconnu : module_end, session_end, game_end ou first_use.');
  const expected = occasion === 'module_end' ? target === 'module' : occasion === 'session_end' ? target === 'feature' && ref === 'learner.seance'
    : occasion === 'game_end' ? target === 'feature' && ref === 'learner.jeux' : occasion === 'first_use' ? target === 'feature' : true;
  if (!expected) throw invalid('Ce contenu ne correspond pas au moment de la demande.');
  const game = occasion === 'game_end' ? body.game : undefined;
  if (occasion === 'game_end' ? typeof game !== 'string' || !GAME.test(game) : body.game !== undefined) {
    throw invalid('Indiquez le jeu terminé (identifiant en minuscules et tirets).');
  }
  if (target === 'course' && !occasion) return no;
  if (!canRate(actor.role, target) || actor.status === 'disabled') return no;
  const key = occasion === 'session_end' ? `session:${parisDay()}` : occasion === 'game_end' ? `game:${game}:${parisDay()}` : `${target}:${ref}`;
  if (declined.includes(subjectOf(key))) return no;
  const same = mine.find((item) => keyOf(item) === key);
  if (same && !dueAgain(same)) return same.postponedUntil && !same.answeredAt && !same.declinedAt ? later(same.postponedUntil) : no;
  const others = mine.filter((item) => item !== same && item.targetKind !== 'nps');
  const rated = data.ratings.some((item) => item.userId === actor.id && item.targetKind === target && item.targetRef === ref);
  const askedToday = mine.some((item) => item !== same && sameDay(item.shownAt, now()));
  const lastThree = [...others].sort((a, b) => b.shownAt.localeCompare(a.shownAt)).slice(0, 3);
  const paused = lastThree.length === 3 && lastThree.every((item) => !item.answeredAt) && since(30 * DAY)(lastThree[0]);
  if (occasion === 'module_end' || occasion === 'first_use') {
    if (rated) return no;
    if (askedToday) return later(tomorrow());
    if (occasion === 'first_use' && paused) return later(new Date(Date.parse(lastThree[0].shownAt) + 30 * DAY).toISOString());
  } else if (occasion) {
    if (askedToday || paused) return no;
  } else {
    if (rated) return no;
    if (others.some(since(20 * HOUR))) return no;
    if (target !== 'exam' && others.filter(since(7 * DAY)).length >= 3) return no;
    if (paused) return no;
    if (target === 'exercise' && others.some((item) => item.targetKind === 'exercise' && since(7 * DAY)(item))) return no;
  }
  if (same) Object.assign(same, { shownAt: now(), postponedUntil: null });
  else data.prompts.push({ userId: actor.id, targetKind: target, targetRef: ref, shownAt: now(), answeredAt: null, key });
  return { ask: true, promptKey: key, retryAfter: null };
}

/** « Plus tard » (retour dans trois jours ; une demande du jour n'en a pas) ou « Ne plus demander pour ceci » (EVO-127). */
function dismiss({ actor, body }: Context) {
  onlyKeys(body, ['promptKey', 'choice']);
  const key = body.promptKey;
  if (typeof key !== 'string' || key.length > 100) throw invalid('Invitation inconnue.');
  if (body.choice !== 'later' && body.choice !== 'never') throw invalid('Choix inconnu : later (plus tard) ou never (ne plus demander pour ceci).');
  const data = feedback();
  const prompt = data.prompts.find((item) => item.userId === actor.id && keyOf(item) === key);
  if (!prompt) throw notFound('Invitation introuvable.');
  if (body.choice === 'later') {
    const daily = /^(session|game:[a-z0-9-]+):\d{4}-\d{2}-\d{2}$/.test(key);
    const until = daily ? null : new Date(Date.now() + 3 * DAY).toISOString();
    if (!prompt.answeredAt && !prompt.declinedAt) prompt.postponedUntil = until;
    return { promptKey: key, choice: 'later', retryAfter: until };
  }
  prompt.declinedAt ??= now();
  prompt.postponedUntil = null;
  data.declined ??= {};
  const list = data.declined[actor.id] ?? [];
  if (!list.includes(subjectOf(key))) data.declined[actor.id] = [...list, subjectOf(key)];
  return { promptKey: key, choice: 'never', retryAfter: null };
}

function answerNps({ actor, body }: Context) {
  requireOpen(actor);
  if (!npsRoles.has(actor.role)) throw forbidden('La note de recommandation est réservée aux élèves, professeurs et suiveurs.');
  onlyKeys(body, ['score', 'comment', 'clientId']);
  if (typeof body.score !== 'number' || !Number.isInteger(body.score) || body.score < 0 || body.score > 10) throw invalid('Note attendue : un entier de 0 à 10.');
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
  const data = feedback();
  const replay = data.nps.find((item) => item.userId === actor.id && item.clientId === body.clientId);
  if (replay) return { status: 200, body: { id: replay.id, score: replay.score, comment: replay.comment, createdAt: replay.createdAt } };
  if (data.nps.some((item) => item.userId === actor.id && Date.now() - Date.parse(item.createdAt) < 80 * DAY)) {
    throw conflict('Vous avez déjà répondu récemment : merci !');
  }
  const comment = textOf(body.comment, 1000, { what: 'Le commentaire' });
  const at = now();
  const record: NpsRec = { id: newId(), userId: actor.id, role: roleOf(actor), testAccount: testOf(actor.id), score: body.score, comment, createdAt: at, clientId: body.clientId };
  data.nps.push(record);
  const prompt = data.prompts.find((item) => item.userId === actor.id && item.targetKind === 'nps' && !item.answeredAt);
  if (prompt) prompt.answeredAt = at;
  if (comment) {
    data.sequence += 1;
    data.items.push({ id: newId(), number: data.sequence, userId: actor.id, role: roleOf(actor), testAccount: testOf(actor.id), kind: 'nps', area: null,
      screen: null, text: comment, status: 'new', createdAt: at, updatedAt: at, handledAt: null, ratingId: null, npsScore: body.score, clientId: null, replies: [] });
  }
  return { status: 201, body: { id: record.id, score: record.score, comment: record.comment, createdAt: record.createdAt } };
}

function readItem({ actor, params }: Context) {
  const record = feedback().items.find((item) => item.id === params[0]);
  if (!record || (record.userId !== actor.id && actor.role !== 'admin')) throw notFound('Avis introuvable.');
  return itemView(record, actor.role === 'admin' && record.userId !== actor.id);
}

// ---------------------------------------------------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------------------------------------------------

function inbox({ actor, query }: Context) {
  requireAdmin(actor);
  const data = feedback();
  const status = query.get('status');
  const kind = query.get('kind');
  const role = query.get('role');
  const area = query.get('area');
  const targetKind = query.get('targetKind');
  const ratingOf = (record: FeedbackRec) => (record.ratingId ? data.ratings.find((item) => item.id === record.ratingId) : undefined);
  const items = data.items.filter((record) => (!status || record.status === status) && (!kind || record.kind === kind)
    && (!role || record.role === role) && (!area || record.area === area) && (!targetKind || ratingOf(record)?.targetKind === targetKind))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200);
  return {
    items: items.map((record) => itemView(record, true)),
    counts: { new: data.items.filter((item) => item.status === 'new').length, handled: data.items.filter((item) => item.status === 'handled').length },
  };
}

function findItem(id: string) {
  const record = feedback().items.find((item) => item.id === id);
  if (!record) throw notFound('Avis introuvable.');
  return record;
}

/** Avis à l'auteur, rangé avec ceux de mock-exchanges (créés par sa première lecture). */
async function notify(record: FeedbackRec, kind: 'feedback_answered' | 'feedback_handled', title: string, body: string, request: Context['request']) {
  if (!record.userId) return;
  try {
    await request('/notifications/settings');
    const store = extensionState<{ notifications: Json[] }>('exchanges', () => { throw new Error('Échanges non initialisés.'); });
    store.notifications.push({
      id: newId(), recipientId: record.userId, kind, title, body, link: `/espace/mes-retours?retour=${record.id}`, learnerId: null, createdAt: now(), readAt: null,
    });
  } catch (error) {
    console.info('[simulateur] avis à l’auteur non créé', error);
  }
}
const excerpt = (text: string) => (text.length > 140 ? `${text.slice(0, 139)}…` : text);

async function reply({ actor, body, params, request }: Context) {
  requireAdmin(actor);
  onlyKeys(body, ['text', 'clientId']);
  const record = findItem(params[0]);
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
  const text = textOf(body.text, 2000, { required: true, what: 'La réponse' }) as string;
  if (record.replies.some((item) => item.clientId === body.clientId)) return itemView(record, true);
  const at = now();
  record.replies.push({ id: newId(), kind: 'reply', text, authorId: actor.id, createdAt: at, clientId: body.clientId });
  record.updatedAt = at;
  await notify(record, 'feedback_answered', 'L’équipe LinguaKarl a répondu à votre avis', excerpt(text), request);
  return itemView(record, true);
}

async function handle({ actor, body, params, request }: Context) {
  requireAdmin(actor);
  onlyKeys(body, ['text']);
  const record = findItem(params[0]);
  if (record.status === 'handled') throw conflict('Cet avis est déjà traité.');
  const text = textOf(body.text, 2000, { what: 'La note' });
  const at = now();
  record.replies.push({ id: newId(), kind: 'handled', text, authorId: actor.id, createdAt: at, clientId: null });
  Object.assign(record, { status: 'handled', handledAt: at, updatedAt: at });
  await notify(record, 'feedback_handled', 'Vous avez dit, nous avons fait', text ? excerpt(text) : 'Votre avis a été pris en compte. Merci de nous aider à améliorer LinguaKarl.', request);
  return itemView(record, true);
}

function reopen({ actor, params }: Context) {
  requireAdmin(actor);
  const record = findItem(params[0]);
  if (record.status === 'new') throw conflict('Cet avis est déjà à traiter.');
  Object.assign(record, { status: 'new', handledAt: null, updatedAt: now() });
  return itemView(record, true);
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const averageOf = (list: { rating: number }[]) => (list.length ? round1(list.reduce((sum, item) => sum + item.rating, 0) / list.length) : null);
const distributionOf = (list: { rating: number }[]) => [1, 2, 3, 4, 5].map((value) => list.filter((item) => item.rating === value).length);
function reasonCounts(list: RatingRec[]) {
  return REASONS.map((reason) => ({ reason, count: list.filter((item) => item.reasons.includes(reason)).length })).filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
}

function contentRatings({ actor, query }: Context): RatingList {
  requireAdmin(actor);
  const kind = query.get('targetKind');
  const ref = query.get('targetRef');
  if (!kind || !KINDS.includes(kind as RatingTargetKind) || !ref || !validRef(kind, ref)) throw invalid('Indiquez targetKind et targetRef.');
  const list = feedback().ratings.filter((item) => item.targetKind === kind && item.targetRef === ref).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const counted = list.filter((item) => !item.testAccount);
  return {
    summary: { count: counted.length, average: averageOf(counted), distribution: distributionOf(counted), reasons: reasonCounts(counted) },
    items: list.slice(0, 200).map((item) => {
      const comment = item.feedbackId ? feedback().items.find((record) => record.id === item.feedbackId)?.text ?? null : null;
      return { id: item.id, rater: person(item.userId), rating: item.rating, reasons: item.reasons, comment, source: item.source,
        testAccount: item.testAccount, createdAt: item.createdAt, updatedAt: item.updatedAt };
    }),
  };
}

const ALERT = { below: 3, minCount: 5 };
function lowRated(ratings: RatingRec[]) {
  const groups = new Map<string, RatingRec[]>();
  for (const item of ratings.filter((rating) => !rating.testAccount)) {
    const key = `${item.targetKind}/${item.targetRef}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()].map((list) => ({ list, average: averageOf(list) as number }))
    .filter(({ list, average }) => list.length >= ALERT.minCount && average < ALERT.below)
    .sort((a, b) => a.average - b.average)
    .map(({ list, average }) => {
      const latest = [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      return { targetKind: latest.targetKind, targetRef: latest.targetRef, targetTitle: latest.targetTitle, levelCode: latest.levelCode, average,
        count: list.length, topReasons: reasonCounts(list).slice(0, 3).map((item) => item.reason) };
    });
}

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
function mondayOf(iso: string) {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return isoDate(date);
}
function npsScore(list: { score: number }[]) {
  if (!list.length) return null;
  const promoters = list.filter((item) => item.score >= 9).length;
  const detractors = list.filter((item) => item.score <= 6).length;
  return Math.round(((promoters - detractors) / list.length) * 100);
}

function kpis({ actor, query }: Context): FeedbackKpis {
  requireAdmin(actor);
  const data = feedback();
  const to = query.get('to') ?? isoDate(new Date());
  const from = query.get('from') ?? isoDate(new Date(Date.parse(`${to}T00:00:00Z`) - 89 * DAY));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw invalid('Période invalide.');
  if (Date.parse(to) - Date.parse(from) > 731 * DAY) throw invalid('Deux ans au plus.');
  const role = query.get('role');
  const level = query.get('level');
  const targetKind = query.get('targetKind');
  const inPeriod = (at: string) => at.slice(0, 10) >= from && at.slice(0, 10) <= to;
  const tests = state().users.filter((user) => flagsOf(user.id).testAccount).length;
  const ratings = data.ratings.filter((item) => !item.testAccount && (!role || item.role === role) && (!level || item.levelCode === level)
    && (!targetKind || item.targetKind === targetKind));
  const period = ratings.filter((item) => inPeriod(item.updatedAt));
  const items = data.items.filter((item) => !item.testAccount && (!role || item.role === role) && inPeriod(item.createdAt));
  const nps = data.nps.filter((item) => !item.testAccount && (!role || item.role === role));
  const npsPeriod = nps.filter((item) => inPeriod(item.createdAt));
  const prompts = data.prompts.filter((item) => item.targetKind !== 'nps' && inPeriod(item.shownAt) && !testOf(item.userId)
    && (!role || roleOf(userById(item.userId)) === role) && (!targetKind || item.targetKind === targetKind));
  const answered = prompts.filter((item) => item.answeredAt).length;

  const weeks = new Map<string, RatingRec[]>();
  for (const item of period) weeks.set(mondayOf(item.updatedAt), [...(weeks.get(mondayOf(item.updatedAt)) ?? []), item]);
  const ratingTrend: FeedbackKpis['ratingTrend'] = [];
  for (let week = mondayOf(from); week <= to; week = isoDate(new Date(Date.parse(`${week}T00:00:00Z`) + 7 * DAY))) {
    const list = weeks.get(week) ?? [];
    ratingTrend.push({ weekStart: week, count: list.length, average: averageOf(list) });
  }
  const low = period.filter((item) => item.rating <= 3);
  const months: FeedbackKpis['nps']['trend'] = [];
  const end = new Date(`${to}T00:00:00Z`);
  for (let offset = 11; offset >= 0; offset -= 1) {
    const month = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - offset, 1)).toISOString().slice(0, 7);
    const list = nps.filter((item) => item.createdAt.slice(0, 7) === month);
    months.push({ month, score: npsScore(list), responses: list.length });
  }
  const areas = new Set([...items.map((item) => item.area), ...period.filter((item) => item.targetKind === 'feature').map((item) => item.targetRef)]
    .filter((area): area is string => Boolean(area)));
  const roles: ReportRole[] = ['learner', 'teacher', 'follower', 'staff', 'admin'];
  const firstReplies = data.items.filter((item) => !item.testAccount && inPeriod(item.createdAt)).flatMap((item) => {
    const first = item.replies.map((entry) => entry.createdAt).sort()[0];
    return first ? [(Date.parse(first) - Date.parse(item.createdAt)) / HOUR] : [];
  }).sort((a, b) => a - b);
  const median = firstReplies.length
    ? Math.round(firstReplies.length % 2 ? firstReplies[(firstReplies.length - 1) / 2] : (firstReplies[firstReplies.length / 2 - 1] + firstReplies[firstReplies.length / 2]) / 2)
    : null;
  return {
    from, to, testAccountsExcluded: tests,
    ratingsByKind: KINDS.map((kind) => {
      const list = period.filter((item) => item.targetKind === kind);
      return { targetKind: kind, count: list.length, average: averageOf(list), distribution: distributionOf(list) };
    }),
    ratingTrend,
    promptFunnel: { shown: prompts.length, answered, rate: prompts.length ? Math.round((answered / prompts.length) * 100) / 100 : null },
    reasons: reasonCounts(low).map((item) => ({ ...item, share: Math.round((item.count / low.length) * 100) / 100 })),
    lowRated: lowRated(ratings),
    alertRule: ALERT,
    nps: {
      score: npsScore(npsPeriod), responses: npsPeriod.length, promoters: npsPeriod.filter((item) => item.score >= 9).length,
      passives: npsPeriod.filter((item) => item.score === 7 || item.score === 8).length, detractors: npsPeriod.filter((item) => item.score <= 6).length,
      trend: months,
    },
    byArea: [...areas].sort().map((area) => {
      const list = period.filter((item) => item.targetKind === 'feature' && item.targetRef === area);
      return { area, feedback: items.filter((item) => item.area === area).length, ratings: list.length, average: averageOf(list) };
    }),
    byRole: roles.map((value) => {
      const list = period.filter((item) => item.role === value);
      return { role: value, feedback: items.filter((item) => item.role === value).length, ratings: list.length, average: averageOf(list) };
    }).filter((item) => item.feedback || item.ratings),
    inbox: { new: items.filter((item) => item.status === 'new').length, handled: items.filter((item) => item.status === 'handled').length, medianHoursToFirstReply: median },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cloche de l'administration
// ---------------------------------------------------------------------------------------------------------------------

async function withFeedbackTodo(context: Context) {
  const result = await context.next();
  if (context.actor.role !== 'admin') return result;
  const wrapped = typeof result === 'object' && result !== null && 'status' in result && 'body' in result && Object.keys(result).length === 2;
  const summary = (wrapped ? (result as { body: unknown }).body : result) as { todo?: Json[]; total?: number } | null;
  if (!summary || !Array.isArray(summary.todo)) return result;
  const data = feedback();
  const fresh = data.items.filter((item) => item.status === 'new').length;
  const alerts = lowRated(data.ratings).length;
  summary.todo = summary.todo.filter((item) => item.kind !== 'feedback');
  // Comme le service : le compte est celui des avis à traiter (comptes de test compris) ; les contenus en alerte sont
  // seulement cités en détail, et sans avis à traiter la ligne disparaît.
  if (fresh > 0) {
    summary.todo.push({ kind: 'feedback', count: fresh, link: '/espace/avis?onglet=boite', detail: { new: fresh, lowRated: alerts } });
    summary.total = (summary.total ?? 0) + fresh;
  }
  return result;
}

export const routes: Route[] = [
  ['GET', /^\/feedback\/me$/, ({ actor }) => myFeedback(actor)],
  ['POST', /^\/feedback$/, createFeedback],
  ['POST', /^\/feedback\/prompts$/, decide],
  ['POST', /^\/feedback\/prompts\/dismiss$/, dismiss],
  ['POST', /^\/feedback\/nps$/, answerNps],
  ['PUT', /^\/feedback\/ratings\/([a-z]+)\/([^/]+)$/, saveRating],
  ['GET', /^\/feedback\/inbox$/, inbox],
  ['GET', /^\/feedback\/ratings$/, contentRatings],
  ['GET', /^\/feedback\/kpis$/, kpis],
  ['GET', new RegExp(`^/feedback/${UUID}$`), readItem],
  ['POST', new RegExp(`^/feedback/${UUID}/reply$`), reply],
  ['POST', new RegExp(`^/feedback/${UUID}/handle$`), handle],
  ['POST', new RegExp(`^/feedback/${UUID}/reopen$`), reopen],
  ['GET', /^\/notifications\/summary$/, withFeedbackTodo],
];
