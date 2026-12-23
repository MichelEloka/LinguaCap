/*
 * Simulateur · signalements (EVO-048, vague 3, lot F7), aux formes de reports.ts et aux règles du service Suivi
 * (`ReportResource`, `ReportRules`, `ReportStore`). Branché par mock-api.ts (routes d'extension) ; données dans
 * `extensionState('reports')`, recopiées avec l'état (`?reset` les efface).
 *
 * - POST /reports : catégorie, texte de 1 à 1 000 caractères, contexte technique filtré (clés connues, bien formées),
 *   écran sans identifiant ; activité lue par la route de la bibliothèque (`request`) et ancre vérifiée comme les
 *   questions, ou, sans version de parcours (Ciné-club, examen), forme contrôlée et extrait coupé à 300 caractères ;
 *   message d'un fil ou réponse à une question lus par leurs routes (403 si l'appelant ne les lit pas ; 404 pour un
 *   message masqué hors administration ; 400 pour son propre message) ; débit : 10 par jour du pilote, 3 en cours sur
 *   un même élément (409) ; `clientId` rejoué → 200. Pendant un examen (`context: "exam"`), le signalement est accepté
 *   et rangé côté administration seulement.
 * - Qui traite (Q7) : l'administration tout ; un compte avec permission Catalogue les erreurs de contenu et les sons ou
 *   images d'une activité, hors examen ; le masquage d'un message à l'administration seule (il résout « moderated » tous
 *   les signalements ouverts sur ce message).
 * - Avis au signaleur (`report_answered`, `report_resolved`, lien `/espace/signalements?report=<id>`) rangés avec ceux
 *   de mock-exchanges ; compte `reports` ajouté au résumé de la cloche ; messages masqués marqués (`hidden`) dans les fils
 *   et les questions (texte servi à l'administration seule, sinon « Message masqué par la modération. »). Ces
 *   compléments passent par `next()` : ce module est chargé avant mock-exchanges.
 * - Données d'exemple : signalement nouveau de Léa (passage du dialogue A2), son coupé signalé par Yanis pris en charge par
 *   Inès Morel avec une réponse, bogue d'écran de Hugo résolu (réponse non vue), erreur de contenu signalée par Marie Weber.
 * - Retours des testeurs (EVO-058) : cible `feature` (`featureId`), réservée aux testeurs (drapeaux de mock-testing) ;
 *   catégorie `idea` seulement avec elle ; hors du plafond de 10 par jour, 100 par jour et 3 ouverts par fonctionnalité
 *   (« ne marche pas » et idées ensemble, 409) ; traités par l'administration seule ; exclus de `mine` et `queue` sans
 *   `target=feature` et de l'élément `reports` de la cloche ; lien `/espace/tests?fonction=<id>`, avis aux titres des
 *   retours de test ; un « corrigé » (`fixed`) d'un « ne marche pas » remet le verdict du testeur à « À retester ».
 *   `createFeatureReport` sert aussi PUT /tests/results et POST /tests/ideas (mock-testing).
 * - Écoles (EVO-100) : cibles `peer_message` et `wall_post`, reçues de mock-schools (`createSchoolReport`, qui vérifie la
 *   cible) ; traitées par l'administration seule ; le masquage depuis le signalement n'est pas simulé (`canHide` faux).
 */
import type { Context, Route, UserRec } from './mock-api';
import { conflict, extensionState, forbidden, IDS, invalid, newId, notFound, now, state, userById, UUID, VERSIONS } from './mock-api';
import type { CourseQuestion, NotificationSummary, QuestionAnchor, Thread, ThreadPage } from './exchanges';
import { normalizeExcerpt } from './exchanges';
import type {
  Report, ReportCategory, ReportContext, ReportEvent, ReportPerson, ReportResolution, ReportRole, ReportStatus, ReportTargetKind,
  ReportTechnical,
} from './reports';
import { chosenResolutions, hiddenMessageText, reportLimits } from './reports';
import type { LibraryActivity } from './v2';
import { pilotToday } from './pilot-day';
import { ensureTesting, isTester, markRetest } from './mock-testing';
import { messageHidden } from './mock-messaging';

type Json = Record<string, unknown>;

interface EventRecord {
  id: string; authorId: string | null; authorRole: ReportRole; kind: 'reply' | 'note' | 'status'; status: ReportStatus | null;
  resolution: ReportResolution | null; text: string | null; visibleToReporter: boolean; clientId: string | null; createdAt: string;
}
interface ReportRecord {
  id: string; number: number; reporterId: string | null; reporterRole: ReportRole; category: ReportCategory; targetKind: ReportTargetKind;
  languageId: string | null; levelCode: string | null; trackVersionId: string | null; activityId: string | null; activityTitle: string | null;
  anchor: QuestionAnchor | null; context: ReportContext | null; sessionId: string | null; messageId: string | null; questionMessageId: string | null;
  screen: string | null; excerpt: string; technical: ReportTechnical; text: string;
  /** Fonctionnalité testée (cible `feature`) ; absent d'un état enregistré avant EVO-058. */
  featureId?: string | null;
  /** Message entre élèves, publication du fil d'une école (EVO-100, cibles vérifiées par mock-schools) et leur texte entier. */
  peerMessageId?: string | null;
  wallPostId?: string | null;
  /** Message d'un groupe de discussion (EVO-129, cible vérifiée par mock-groups). */
  groupMessageId?: string | null;
  messageText?: string | null;
  status: ReportStatus; resolution: ReportResolution | null; duplicateOf: string | null; assigneeId: string | null; clientId: string;
  createdAt: string; updatedAt: string; reporterSeenAt: string | null; events: EventRecord[];
}
interface ReportData { reports: ReportRecord[]; hidden: Record<string, { at: string; by: string }>; next: number }

/**
 * Parties de mock-exchanges lues ici (mêmes formes que ses enregistrements). Canal `follower` (vague 4, mock-followers.ts) :
 * messages rangés dans le même magasin, avec le suiveur du fil (`followerId`).
 */
interface ExchangeMessage {
  id: string; learnerId: string; channel: 'teacher' | 'reviewer' | 'team' | 'follower'; followerId?: string | null; authorId: string; text: string;
}
interface ExchangeQuestion {
  id: string; learnerId: string; languageId: string; levelCode: string; trackVersionId: string; activityId: string; activityTitle: string;
  messages: { id: string; authorId: string; text: string }[];
}
interface ExchangeNotification {
  id: string; recipientId: string; kind: string; title: string; body: string; link: string | null; learnerId: string | null; createdAt: string; readAt: string | null;
}
interface ExchangeData { messages: ExchangeMessage[]; questions: ExchangeQuestion[]; notifications: ExchangeNotification[] }

const TEAM = 'L’équipe LinguaKlar';
const DELETED_ACCOUNT = 'Compte supprimé';
const FORMER_STAFF = 'Ancien membre de l’équipe';
const MODERATED_TEXT = 'Le message signalé a été masqué par la modération.';
const categories: ReportCategory[] = ['bug', 'content', 'media', 'inappropriate', 'other'];
const activityContexts: ReportContext[] = ['session', 'library', 'practice', 'cine', 'exam'];
const ACTIVITY_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const QUESTION_REF = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const ASSET_REF = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const SCREEN = /^\/[A-Za-z0-9/:._-]{0,119}$/;
const FEATURE_ID = /^(learner|teacher|follower|admin|common)(\.[a-z0-9]+(-[a-z0-9]+)*){2}$/;
/** Débits des retours des testeurs (hors des 10 signalements par jour). */
const FEATURE_PER_DAY = 100;
const FEATURE_OPEN = 3;
const isFeature = (report: Pick<ReportRecord, 'targetKind'>) => report.targetKind === 'feature';
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-fA-F-]{36}$/.test(value);
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const clip = (text: string, max: number = reportLimits.excerpt) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return [...flat].length > max ? `${[...flat].slice(0, max - 1).join('')}…` : flat;
};
const preview = (text: string) => clip(text, 140);
const open = (status: ReportStatus) => status === 'new' || status === 'in_progress';

const data = () => extensionState<ReportData>('reports', seedReports);
/**
 * Données de mock-exchanges : créées par sa première lecture (une route des notifications suffit), jamais ici — une
 * création à vide effacerait ses données d'exemple.
 */
async function exchanges(request: Context['request']): Promise<ExchangeData> {
  await request('/notifications/settings');
  return extensionState<ExchangeData>('exchanges', () => { throw new Error('Échanges non initialisés.'); });
}

// ---------------------------------------------------------------------------------------------------------------------
// Droits et vues
// ---------------------------------------------------------------------------------------------------------------------

const isAdmin = (actor: UserRec) => actor.role === 'admin';
/** Traite au moins une partie de la file : administration, ou permission Catalogue (jamais un élève). */
const isHandler = (actor: UserRec) => isAdmin(actor) || (actor.role !== 'learner' && actor.permissions.includes('catalogue'));
/** Q7 : l'administration tout ; la permission Catalogue le contenu et les supports d'une activité, hors examen. */
function canHandle(actor: UserRec, report: ReportRecord) {
  if (isAdmin(actor)) return true;
  return isHandler(actor) && report.targetKind === 'activity' && (report.category === 'content' || report.category === 'media')
    && report.context !== 'exam';
}
const canRead = (actor: UserRec, report: ReportRecord) => report.reporterId === actor.id || canHandle(actor, report);
const hiddenOf = (report: ReportRecord) => Boolean((report.messageId && data().hidden[report.messageId])
  || (report.questionMessageId && data().hidden[report.questionMessageId]) || (report.groupMessageId && data().hidden[report.groupMessageId]));

function person(id: string | null, role: ReportRole | null): ReportPerson {
  if (!id) return { id: null, name: DELETED_ACCOUNT, role };
  const user = userById(id);
  if (!user) return { id, name: role === 'learner' ? DELETED_ACCOUNT : FORMER_STAFF, role };
  return { id, name: user.displayName, role: role ?? user.role };
}

/** Lien utile au lecteur : l'activité pour l'élève qui l'a signalée, sinon les messages ou les questions. */
function link(report: ReportRecord, actor: UserRec, mine: boolean) {
  if (isFeature(report)) return report.featureId ? `/espace/tests?fonction=${report.featureId}` : '/espace/tests';
  if (report.targetKind === 'activity') {
    if (!mine || actor.role !== 'learner' || !report.trackVersionId || (report.context !== 'session' && report.context !== 'library')) return null;
    return report.context === 'session' && report.sessionId ? `/espace/seance/${report.sessionId}`
      : `/espace/bibliotheque/${report.trackVersionId}/${report.activityId}`;
  }
  if (report.targetKind === 'message') return '/espace/messages';
  if (report.targetKind === 'question_message') return '/espace/questions';
  if (report.targetKind === 'peer_message') return mine ? '/espace/messages?onglet=personnes' : null;
  if (report.targetKind === 'wall_post') return mine ? '/espace/messages?onglet=ecole' : null;
  if (report.targetKind === 'group_message') return mine ? '/espace/messages' : null;
  return null;
}

/** Signalement vu par l'appelant (`ReportResource.view`) ; `withEvents` : détail et actions (liste : historique vide). */
function reportView(report: ReportRecord, actor: UserRec, withEvents = true): Report {
  const staff = canHandle(actor, report);
  const mine = report.reporterId === actor.id;
  const hidden = hiddenOf(report);
  const excerpt = hidden && !isAdmin(actor) ? '' : report.excerpt;
  const events: ReportEvent[] = !withEvents ? [] : report.events.filter((event) => staff || event.visibleToReporter).map((event) => {
    const team = !staff && event.authorId !== report.reporterId;
    const author = team ? null : person(event.authorId, event.authorRole);
    return {
      id: event.id, kind: event.kind, status: event.status, resolution: event.resolution, text: event.text,
      authorName: author?.name ?? TEAM, authorRole: team ? 'team' : event.authorRole, mine: event.authorId === actor.id,
      visibleToReporter: event.visibleToReporter, createdAt: event.createdAt,
    };
  });
  const lastVisible = report.events.filter((event) => event.visibleToReporter && event.authorId !== report.reporterId).at(-1);
  const messageExists = Boolean(report.messageId || report.questionMessageId || report.groupMessageId);
  return {
    id: report.id, number: report.number, category: report.category, status: report.status, resolution: report.resolution,
    duplicateOf: report.duplicateOf, duplicateOfNumber: report.duplicateOf ? data().reports.find((item) => item.id === report.duplicateOf)?.number ?? null : null,
    target: {
      kind: report.targetKind, languageId: report.languageId, levelCode: report.levelCode, trackVersionId: report.trackVersionId,
      activityId: report.activityId, activityTitle: report.activityTitle, anchor: report.anchor ? { ...report.anchor, excerpt } : null, excerpt,
      context: report.context, sessionId: report.sessionId, messageId: report.messageId, questionMessageId: report.questionMessageId,
      messageHidden: hidden, link: link(report, actor, mine), featureId: report.featureId ?? null,
      peerMessageId: report.peerMessageId ?? null, wallPostId: report.wallPostId ?? null, groupMessageId: report.groupMessageId ?? null,
      messageText: isAdmin(actor) ? report.messageText ?? null : null,
    },
    screen: report.screen, technical: staff || mine ? { ...report.technical } : null, text: report.text,
    reporter: staff ? person(report.reporterId, report.reporterRole) : null,
    assignee: staff && report.assigneeId ? person(report.assigneeId, null) : null,
    mine, unseen: mine && Boolean(lastVisible && (!report.reporterSeenAt || report.reporterSeenAt < lastVisible.createdAt)),
    canHandle: staff, canHide: isAdmin(actor) && messageExists && !hidden
      && (report.targetKind === 'message' || report.targetKind === 'question_message' || report.targetKind === 'group_message'),
    createdAt: report.createdAt, updatedAt: report.updatedAt, events,
  };
}

function findReport(actor: UserRec, id: string) {
  ensureTesting();
  const report = data().reports.find((item) => item.id === id);
  if (!report || !canRead(actor, report)) throw notFound('Signalement introuvable.');
  return report;
}
function requireHandler(actor: UserRec, report: ReportRecord) {
  if (!canHandle(actor, report)) throw forbidden('Ce signalement est traité par l’équipe LinguaKlar.');
}

// ---------------------------------------------------------------------------------------------------------------------
// Création
// ---------------------------------------------------------------------------------------------------------------------

function checkText(value: unknown, max: number, what: string, optional = false): string | null {
  if (optional && (value === undefined || value === null || (typeof value === 'string' && !value.trim()))) return null;
  const text = typeof value === 'string' ? value.trim() : '';
  // eslint-disable-next-line no-control-regex
  if (!text || [...text].length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) {
    throw invalid(`${what} doit contenir entre 1 et ${max.toLocaleString('fr-FR')} caractères de texte.`);
  }
  return text;
}

/** Contexte technique : seules les clés connues et bien formées sont gardées (`ReportRules.technical`). */
function technicalOf(value: unknown): ReportTechnical {
  const kept: ReportTechnical = {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return kept;
  const raw = value as Json;
  const keep = (key: 'app' | 'viewport' | 'browser' | 'os', pattern: RegExp) => {
    const text = typeof raw[key] === 'string' ? (raw[key] as string).trim() : '';
    if (pattern.test(text)) kept[key] = text;
  };
  keep('app', /^[0-9A-Za-z][0-9A-Za-z.+_ -]{0,39}$/);
  keep('viewport', /^[1-9][0-9]{1,4}x[1-9][0-9]{1,4}$/);
  keep('browser', /^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,39}$/u);
  keep('os', /^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,39}$/u);
  if (typeof raw.online === 'boolean') kept.online = raw.online;
  if (typeof raw.lastError === 'string' && raw.lastError.trim()) kept.lastError = clip(raw.lastError, 300);
  return kept;
}

/** Écran : modèle de route sans identifiant, requête ni fragment (`ReportRules.screen`). */
function screenOf(value: unknown, required: boolean): string | null {
  if (typeof value !== 'string' || !value.trim()) {
    if (required) throw invalid('Indiquez l’écran concerné.');
    return null;
  }
  if (!SCREEN.test(value) || /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}/.test(value) || /[0-9]{6,}/.test(value)) {
    throw invalid('Écran invalide : indiquez le modèle de la route, sans identifiant (ex. /espace/seance/:id).');
  }
  return value;
}

async function fingerprint(excerpt: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizeExcerpt(excerpt)));
  return `b:${[...new Uint8Array(digest)].slice(0, 4).map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}
const indexOf = (raw: Json) => {
  if (raw.index === undefined || raw.index === null) return null;
  if (typeof raw.index !== 'number' || !Number.isInteger(raw.index) || raw.index < 0 || raw.index > 500) throw invalid('Position de l’élément invalide.');
  return raw.index;
};

/** Ancre vérifiée contre l'activité (mêmes règles que les questions sur le cours). */
async function checkAnchor(raw: Json, activity: LibraryActivity): Promise<QuestionAnchor> {
  const kind = raw.kind;
  const index = indexOf(raw);
  if (kind === 'activity' || kind === undefined || kind === null) return { kind: 'activity', ref: null, index: null, excerpt: clip(activity.title) };
  if (kind === 'question') {
    const question = activity.questions.find((item) => item.id === raw.ref);
    if (!question) throw invalid('Cette question ne figure pas dans l’activité.');
    return { kind, ref: question.id, index, excerpt: clip(question.prompt) };
  }
  if (kind === 'media') {
    const placement = activity.placements.find((item) => item.assetId === raw.ref && (index === null || item.position === index))
      ?? activity.placements.find((item) => item.assetId === raw.ref);
    if (!placement) throw invalid('Ce support ne figure pas dans l’activité.');
    return { kind, ref: placement.assetId, index: placement.position,
      excerpt: clip(placement.alt || placement.caption || (placement.usage === 'audio' ? 'Enregistrement audio' : 'Illustration')) };
  }
  if (kind === 'block') {
    const excerpt = typeof raw.excerpt === 'string' ? clip(raw.excerpt) : '';
    if (!excerpt || !normalizeExcerpt(activity.lesson?.description ?? '').includes(normalizeExcerpt(excerpt))) {
      throw invalid('L’extrait cité ne figure pas dans le texte de cette activité.');
    }
    return { kind, ref: await fingerprint(excerpt), index, excerpt };
  }
  throw invalid('Élément cité inconnu : activité, bloc, question ou support.');
}

/** Élément cité sans contenu de parcours à vérifier (Ciné-club, partie d'un examen) : forme contrôlée (`unverifiedAnchor`). */
async function unverifiedAnchor(raw: Json): Promise<QuestionAnchor> {
  const kind = raw.kind === undefined || raw.kind === null || raw.kind === '' ? 'activity' : raw.kind;
  const index = indexOf(raw);
  const quoted = typeof raw.excerpt === 'string' ? clip(raw.excerpt) : '';
  const ref = typeof raw.ref === 'string' && raw.ref.trim() ? raw.ref : null;
  if (kind === 'question') {
    if (!ref || !QUESTION_REF.test(ref)) throw invalid('Question citée invalide.');
    return { kind, ref, index, excerpt: quoted };
  }
  if (kind === 'media') {
    if (!ref || !ASSET_REF.test(ref)) throw invalid('Support cité invalide.');
    return { kind, ref, index, excerpt: quoted };
  }
  if (kind === 'block') {
    if (!quoted) throw invalid('Citez le passage concerné.');
    if (index === null) throw invalid('Indiquez la position du bloc cité.');
    return { kind, ref: await fingerprint(quoted), index, excerpt: quoted };
  }
  if (kind !== 'activity') throw invalid('Élément cité inconnu : activité, bloc, question ou support.');
  return { kind: 'activity', ref: null, index: null, excerpt: quoted };
}

/** Message d'un fil : l'appelant doit lire le fil (sa route répond 403 sinon). */
async function messageTarget(actor: UserRec, messageId: unknown, request: Context['request']) {
  if (!isUuid(messageId)) throw invalid('Message signalé invalide.');
  const store = await exchanges(request);
  const own = store.messages.find((message) => message.id === messageId);
  const legacy = own ? null : state().messages.find((message) => message.id === messageId);
  const found = own ?? (legacy ? { ...legacy, channel: 'teacher' as const } : null);
  if (!found) throw notFound('Ce message est introuvable.');
  try {
    // Fil élève–suiveur : `followerId` obligatoire (comme le service), sans quoi la lecture répond 400.
    const followerId = (found as { followerId?: string | null }).followerId;
    await request(`/messages/threads/${found.learnerId}/${found.channel}?${followerId ? `followerId=${followerId}&` : ''}limit=1`);
  } catch {
    throw forbidden('Ce message appartient à un fil que vous ne lisez pas.');
  }
  if (data().hidden[found.id] && !isAdmin(actor)) throw notFound('Ce message est introuvable.');
  if (found.authorId === actor.id) throw invalid('Vous ne pouvez pas signaler votre propre message.');
  return { messageId: found.id, excerpt: clip(found.text) };
}

/** Réponse (ou relance) d'une question sur le cours : l'appelant doit lire la question. */
async function questionMessageTarget(actor: UserRec, messageId: unknown, request: Context['request']) {
  if (!isUuid(messageId)) throw invalid('Réponse signalée invalide.');
  const store = await exchanges(request);
  const question = store.questions.find((item) => item.messages.some((message) => message.id === messageId));
  const message = question?.messages.find((item) => item.id === messageId);
  if (!question || !message) throw notFound('Cette réponse est introuvable.');
  try {
    await request(`/questions/${question.id}`);
  } catch {
    throw forbidden('Cette question n’est pas accessible à votre compte.');
  }
  if (data().hidden[message.id] && !isAdmin(actor)) throw notFound('Cette réponse est introuvable.');
  if (message.authorId === actor.id) throw invalid('Vous ne pouvez pas signaler votre propre message.');
  return {
    questionMessageId: message.id, excerpt: clip(message.text), languageId: question.languageId, levelCode: question.levelCode,
    trackVersionId: question.trackVersionId, activityId: question.activityId, activityTitle: question.activityTitle,
  };
}

/** Même élément (débit de 3 en cours) : comme la requête de `ReportStore.create`. */
const sameElement = (a: ReportRecord, b: ReportRecord) => a.targetKind === b.targetKind && (a.featureId ?? null) === (b.featureId ?? null) && a.levelCode === b.levelCode
  && a.activityId === b.activityId && (a.anchor?.kind ?? null) === (b.anchor?.kind ?? null) && (a.anchor?.ref ?? null) === (b.anchor?.ref ?? null)
  && a.messageId === b.messageId && a.questionMessageId === b.questionMessageId && (a.targetKind !== 'screen' || a.screen === b.screen)
  && (a.peerMessageId ?? null) === (b.peerMessageId ?? null) && (a.wallPostId ?? null) === (b.wallPostId ?? null);

/**
 * Retour d'un testeur (cible `feature`) : « ne marche pas » (`bug`, ou autre catégorie de signalement) ou idée (`idea`).
 * Testeurs seulement (403) ; identifiant au motif du contrat (400) ; `clientId` rejoué → 200 ; 100 par jour et 3 ouverts
 * par fonctionnalité (409). Sert POST /reports, PUT /tests/results (`ko`) et POST /tests/ideas.
 */
export function createFeatureReport(actor: UserRec, fields: { category: unknown; featureId: unknown; text: unknown; clientId: unknown; technical?: unknown; screen?: unknown }) {
  ensureTesting();
  if (!isTester(actor.id)) throw forbidden('Les retours de test sont réservés aux testeurs.');
  const category = fields.category as ReportCategory;
  if (category !== 'idea' && !categories.includes(category)) throw invalid('Catégorie inconnue pour un retour de test.');
  if (typeof fields.featureId !== 'string' || fields.featureId.length > 120 || !FEATURE_ID.test(fields.featureId)) {
    throw invalid('Fonctionnalité invalide : identifiant du catalogue des testeurs attendu.');
  }
  const text = checkText(fields.text, reportLimits.text, category === 'idea' ? 'L’idée' : 'Le retour') as string;
  if (!isUuid(fields.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
  const replay = data().reports.find((report) => report.reporterId === actor.id && report.clientId === fields.clientId);
  if (replay) return { status: 200, body: reportView(replay, actor) };
  const mine = data().reports.filter((report) => report.reporterId === actor.id && isFeature(report));
  const today = pilotToday();
  if (mine.filter((report) => pilotToday(0, new Date(report.createdAt)) === today).length >= FEATURE_PER_DAY) {
    throw conflict(`Vous avez déjà envoyé ${FEATURE_PER_DAY} retours aujourd’hui : vous pourrez en envoyer d’autres demain.`);
  }
  if (mine.filter((report) => open(report.status) && report.featureId === fields.featureId).length >= FEATURE_OPEN) {
    throw conflict('Vous avez déjà 3 retours ouverts sur cette fonctionnalité : l’équipe les examine avant d’en recevoir d’autres.');
  }
  const at = now();
  const record: ReportRecord = {
    id: newId(), number: data().next, reporterId: actor.id, reporterRole: actor.role, category, targetKind: 'feature', featureId: fields.featureId,
    languageId: null, levelCode: null, trackVersionId: null, activityId: null, activityTitle: null, anchor: null, context: null, sessionId: null,
    messageId: null, questionMessageId: null, screen: typeof fields.screen === 'string' && SCREEN.test(fields.screen) ? fields.screen : null,
    excerpt: '', technical: technicalOf(fields.technical), text, status: 'new', resolution: null, duplicateOf: null, assigneeId: null,
    clientId: fields.clientId, createdAt: at, updatedAt: at, reporterSeenAt: at, events: [],
  };
  data().next += 1;
  data().reports.push(record);
  return { status: 201, body: reportView(record, actor) };
}

/**
 * Message entre élèves ou publication du fil d'une école (EVO-100) : cible lue et vérifiée par mock-schools (membre,
 * pas son propre message), puis mêmes règles que POST /reports (catégorie, texte, `clientId` rejoué → 200, débits).
 * Traités par l'administration seule ; lien vers l'école pour le signaleur.
 */
export function createSchoolReport(actor: UserRec, body: Json, target: { kind: 'peer_message' | 'wall_post' | 'group_message'; id: string; text: string }) {
  const category = body.category as ReportCategory;
  if (category === 'idea') throw invalid('Une idée d’amélioration se propose sur une fonctionnalité, depuis l’espace « Tests ».');
  if (!categories.includes(category)) {
    throw invalid('Catégorie inconnue : bogue, erreur dans le contenu, son ou image défectueux, contenu inapproprié ou autre.');
  }
  const text = checkText(body.text, reportLimits.text, 'Le signalement') as string;
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
  const replay = data().reports.find((report) => report.reporterId === actor.id && report.clientId === body.clientId);
  if (replay) return { status: 200, body: reportView(replay, actor) };
  const at = now();
  const record: ReportRecord = {
    id: newId(), number: 0, reporterId: actor.id, reporterRole: actor.role, category, targetKind: target.kind, languageId: actor.languageId,
    levelCode: null, trackVersionId: null, activityId: null, activityTitle: null, anchor: null, context: null, sessionId: null,
    messageId: null, questionMessageId: null, peerMessageId: target.kind === 'peer_message' ? target.id : null,
    wallPostId: target.kind === 'wall_post' ? target.id : null, groupMessageId: target.kind === 'group_message' ? target.id : null,
    messageText: target.text, screen: null, excerpt: clip(target.text),
    technical: technicalOf(body.technical), text, status: 'new', resolution: null, duplicateOf: null, assigneeId: null,
    clientId: body.clientId, createdAt: at, updatedAt: at, reporterSeenAt: at, events: [],
  };
  return storeReport(actor, record);
}

/** Retour d'exemple (données de mock-testing) : rangé tel quel, avec son historique. */
export function seedFeatureReport(fields: {
  reporterId: string; reporterRole: ReportRole; category: 'bug' | 'idea'; featureId: string; text: string; createdAt: string;
  status?: ReportStatus; resolution?: ReportResolution | null; assigneeId?: string | null; reporterSeenAt?: string | null;
  events?: (Partial<EventRecord> & Pick<EventRecord, 'kind' | 'createdAt'>)[];
}) {
  const events = (fields.events ?? []).map((item): EventRecord => ({
    id: newId(), authorId: IDS.morel, authorRole: 'admin', status: null, resolution: null, text: null, visibleToReporter: true, clientId: null, ...item,
  }));
  const record: ReportRecord = {
    id: newId(), number: data().next, reporterId: fields.reporterId, reporterRole: fields.reporterRole, category: fields.category, targetKind: 'feature',
    featureId: fields.featureId, languageId: null, levelCode: null, trackVersionId: null, activityId: null, activityTitle: null, anchor: null,
    context: null, sessionId: null, messageId: null, questionMessageId: null, screen: null, excerpt: '', technical: {}, text: fields.text,
    status: fields.status ?? 'new', resolution: fields.resolution ?? null, duplicateOf: null, assigneeId: fields.assigneeId ?? null, clientId: newId(),
    createdAt: fields.createdAt, updatedAt: events.at(-1)?.createdAt ?? fields.createdAt, reporterSeenAt: fields.reporterSeenAt === undefined ? fields.createdAt : fields.reporterSeenAt,
    events,
  };
  data().next += 1;
  data().reports.push(record);
  return record.id;
}

/** Retours des testeurs (synthèse de mock-testing) : fonctionnalité, genre, état, auteur. */
export function featureReports() {
  return data().reports.filter(isFeature).map((report) => ({
    id: report.id, featureId: report.featureId ?? '', category: report.category, status: report.status, reporterId: report.reporterId,
    createdAt: report.createdAt, updatedAt: report.updatedAt,
  }));
}

async function createReport({ actor, body, request }: Context) {
  const target = (typeof body.target === 'object' && body.target !== null ? body.target : null) as Json | null;
  if (!target) throw invalid('Indiquez l’élément signalé.');
  if (target.kind === 'feature') {
    return createFeatureReport(actor, { category: body.category, featureId: target.featureId, text: body.text, clientId: body.clientId,
      technical: body.technical, screen: body.screen });
  }
  const category = body.category as ReportCategory;
  if (category === 'idea') throw invalid('Une idée d’amélioration se propose sur une fonctionnalité, depuis l’espace « Tests ».');
  if (!categories.includes(category)) {
    throw invalid('Catégorie inconnue : bogue, erreur dans le contenu, son ou image défectueux, contenu inapproprié ou autre.');
  }
  const kind = target.kind as ReportTargetKind;
  if (!['activity', 'message', 'question_message', 'screen'].includes(kind)) {
    throw invalid('Élément signalé inconnu : activité, message, réponse à une question ou écran.');
  }
  const text = checkText(body.text, reportLimits.text, 'Le signalement') as string;
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
  const replay = data().reports.find((report) => report.reporterId === actor.id && report.clientId === body.clientId);
  if (replay) return { status: 200, body: reportView(replay, actor) };
  const screen = screenOf(body.screen ?? target.screen, kind === 'screen');
  const at = now();
  const record: ReportRecord = {
    id: newId(), number: 0, reporterId: actor.id, reporterRole: actor.role, category, targetKind: kind, languageId: null, levelCode: null,
    trackVersionId: null, activityId: null, activityTitle: null, anchor: null, context: null, sessionId: null, messageId: null,
    questionMessageId: null, screen, excerpt: '', technical: technicalOf(body.technical), text, status: 'new', resolution: null,
    duplicateOf: null, assigneeId: null, clientId: body.clientId, createdAt: at, updatedAt: at, reporterSeenAt: at, events: [],
  };
  const raw = (typeof target.anchor === 'object' && target.anchor !== null ? target.anchor : { kind: 'activity' }) as Json;
  if (kind === 'activity') {
    const context = target.context as ReportContext;
    if (!activityContexts.includes(context)) throw invalid('Contexte inconnu : séance, bibliothèque, exercices, Ciné-club ou examen.');
    if (context === 'session' && !isUuid(target.sessionId)) throw invalid('Indiquez la séance concernée.');
    record.context = context;
    record.sessionId = context === 'session' ? String(target.sessionId) : null;
    record.languageId = actor.languageId;
    if (typeof target.trackVersionId !== 'string' || !target.trackVersionId.trim()) {
      // Séquence du Ciné-club ou partie d'un examen : pas de contenu de parcours à vérifier, extrait du signaleur.
      if (context !== 'cine' && context !== 'exam') throw invalid('Indiquez la version du parcours de l’activité.');
      if (typeof target.activityId !== 'string' || target.activityId.length > 120 || !ACTIVITY_ID.test(target.activityId)) {
        throw invalid(target.activityId ? 'Identifiant d’activité invalide.' : 'Indiquez l’activité concernée.');
      }
      record.activityId = target.activityId;
      record.anchor = await unverifiedAnchor(raw);
    } else {
      if (!isUuid(target.trackVersionId)) throw invalid('Version de parcours invalide.');
      if (typeof target.activityId !== 'string' || !ACTIVITY_ID.test(target.activityId)) throw invalid('Identifiant d’activité invalide.');
      let activity: LibraryActivity | null = null;
      try {
        activity = await request<LibraryActivity>(`/learning/library/${target.trackVersionId}/activities/${target.activityId}`);
      } catch {
        // Partie d'un examen (version de la variante, hors bibliothèque) : le simulateur l'accepte sans la vérifier ; le
        // service la vérifie au catalogue. Hors examen et Ciné-club, activité introuvable.
        if (context !== 'exam' && context !== 'cine') throw notFound('Cette activité est introuvable.');
      }
      record.trackVersionId = target.trackVersionId;
      record.activityId = target.activityId;
      if (activity) {
        record.anchor = await checkAnchor(raw, activity);
        record.activityTitle = activity.title.slice(0, 160);
        record.levelCode = /^[ABC][12]$/.test(activity.levelCode) ? activity.levelCode : null;
      } else {
        record.anchor = await unverifiedAnchor(raw);
      }
    }
    record.excerpt = record.anchor.excerpt;
  } else if (kind === 'message') {
    Object.assign(record, await messageTarget(actor, target.messageId, request));
  } else if (kind === 'question_message') {
    Object.assign(record, await questionMessageTarget(actor, target.questionMessageId, request));
  } else {
    const context = target.context === undefined || target.context === null || target.context === '' ? 'screen' : target.context;
    if (context !== 'screen' && context !== 'exam') throw invalid('Contexte d’écran inconnu : écran ou examen.');
    record.context = context;
    record.languageId = actor.languageId;
    record.excerpt = typeof raw.excerpt === 'string' ? clip(raw.excerpt) : '';
    if (typeof target.activityId === 'string' && target.activityId) {
      if (target.activityId.length > 120 || !ACTIVITY_ID.test(target.activityId)) throw invalid('Identifiant d’activité invalide.');
      record.activityId = target.activityId;
    }
  }
  return storeReport(actor, record);
}

/** Débits (10 par jour du pilote, 3 en cours sur un même élément), numéro, puis 201 et le signalement. */
function storeReport(actor: UserRec, record: ReportRecord) {
  // Les retours des testeurs (`feature`) ne comptent pas dans les 10 signalements par jour.
  const mine = data().reports.filter((report) => report.reporterId === actor.id && !isFeature(report));
  const today = pilotToday();
  if (mine.filter((report) => pilotToday(0, new Date(report.createdAt)) === today).length >= reportLimits.perDay) {
    throw conflict('Vous avez déjà envoyé 10 signalements aujourd’hui : vous pourrez en envoyer d’autres demain.');
  }
  if (mine.filter((report) => open(report.status) && sameElement(report, record)).length >= reportLimits.openPerElement) {
    throw conflict('Vous avez déjà 3 signalements en cours sur cet élément : l’équipe les examine.');
  }
  record.number = data().next;
  data().next += 1;
  data().reports.push(record);
  return { status: 201, body: reportView(record, actor) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Lecture et traitement
// ---------------------------------------------------------------------------------------------------------------------

const statusOrder = (status: ReportStatus) => status === 'new' ? 0 : status === 'in_progress' ? 1 : 2;

function listReports(actor: UserRec, query: URLSearchParams) {
  ensureTesting();
  const scope = query.get('scope') || 'mine';
  const status = query.get('status') || null;
  const category = query.get('category') || null;
  const target = query.get('target') || null;
  if (scope !== 'mine' && scope !== 'queue') throw invalid('Portée inconnue : mine (mes signalements) ou queue (file de l’équipe).');
  if (target !== null && target !== 'feature') throw invalid('Filtre inconnu : target=feature (retours des testeurs).');
  // Retours des testeurs : les siens pour un testeur, la file pour l'administration seule.
  if (target === 'feature' && scope === 'mine' && !isTester(actor.id)) throw forbidden('Les retours de test sont réservés aux testeurs.');
  if (target === 'feature' && scope === 'queue' && !isAdmin(actor)) throw forbidden('Les retours des testeurs sont traités par l’administration.');
  if (scope === 'queue' && !isHandler(actor)) throw forbidden('La file des signalements est réservée à l’équipe qui les traite.');
  if (status && !['new', 'in_progress', 'resolved', 'rejected'].includes(status)) throw invalid('État inconnu : new, in_progress, resolved ou rejected.');
  if (category && category !== 'idea' && !categories.includes(category as ReportCategory)) {
    throw invalid('Catégorie inconnue : bogue, erreur dans le contenu, son ou image défectueux, contenu inapproprié ou autre.');
  }
  const scoped = data().reports.filter((report) => (target === 'feature') === isFeature(report)
    && (scope === 'mine' ? report.reporterId === actor.id : canHandle(actor, report)));
  const counts = {
    new: scoped.filter((report) => report.status === 'new').length,
    inProgress: scoped.filter((report) => report.status === 'in_progress').length,
  };
  const reports = scoped.filter((report) => (!status || report.status === status) && (!category || report.category === category))
    .sort((a, b) => statusOrder(a.status) - statusOrder(b.status) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, 200)
    .map((report) => reportView(report, actor, false));
  return { reports, counts };
}

function event(report: ReportRecord, actor: UserRec, kind: EventRecord['kind'], fields: Partial<EventRecord>) {
  const at = now();
  report.events.push({
    id: newId(), authorId: actor.id, authorRole: actor.role, kind, status: null, resolution: null, text: null, visibleToReporter: false,
    clientId: null, createdAt: at, ...fields,
  });
  report.updatedAt = at;
}

/** Avis au signaleur (catégorie `report`), jamais à l'auteur de l'action ; rangé avec ceux de mock-exchanges. */
async function notifyReporter(report: ReportRecord, actor: UserRec, kind: 'report_answered' | 'report_resolved', title: string, body: string,
  request: Context['request']) {
  if (!report.reporterId || report.reporterId === actor.id) return;
  try {
    const store = await exchanges(request);
    store.notifications.push({
      id: newId(), recipientId: report.reporterId, kind, title, body,
      link: isFeature(report) ? link(report, actor, true) : `/espace/signalements?report=${report.id}`,
      learnerId: null, createdAt: now(), readAt: null,
    });
  } catch (error) {
    console.info('[simulateur] avis de signalement non créé', error);
  }
}

/** Corps d'un avis de clôture (`ReportRules.closedBody`). */
function closedBody(resolution: ReportResolution | null, duplicateNumber: number | null, text: string | null) {
  if (text) return preview(text);
  if (!resolution) return 'L’équipe l’a examiné sans y donner suite. Merci de votre aide.';
  switch (resolution) {
    case 'fixed': return 'Le problème est corrigé. Merci de nous l’avoir signalé.';
    case 'duplicate': return duplicateNumber === null ? 'Il rejoint un signalement déjà suivi par l’équipe.'
      : `Il rejoint le signalement n° ${duplicateNumber}, déjà suivi par l’équipe.`;
    case 'not_reproducible': return 'L’équipe n’a pas pu reproduire le problème. Signalez-le de nouveau s’il se présente encore.';
    case 'not_an_issue': return 'Après vérification, l’équipe n’a pas relevé de problème. Merci de votre vigilance.';
    case 'moderated': return 'Le message signalé a été masqué par la modération. Merci de nous l’avoir signalé.';
    default: return 'L’équipe a traité votre signalement. Merci de votre aide.';
  }
}

/** Clôture : état, résolution, étape visible du signaleur, avis report_resolved. */
async function close(report: ReportRecord, actor: UserRec, status: 'resolved' | 'rejected', resolution: ReportResolution | null,
  duplicateOf: string | null, text: string | null, request: Context['request']) {
  report.status = status;
  report.resolution = resolution;
  report.duplicateOf = duplicateOf;
  report.assigneeId ??= actor.id;
  event(report, actor, 'status', { status, resolution, text, visibleToReporter: true });
  const duplicateNumber = duplicateOf ? data().reports.find((item) => item.id === duplicateOf)?.number ?? null : null;
  // Retour de test : « Corrigé : à retester » remet le verdict du testeur à `retest` ; sinon « Retour de test clos ».
  if (isFeature(report) && status === 'resolved' && resolution === 'fixed' && report.category !== 'idea' && report.reporterId && report.featureId) {
    markRetest(report.reporterId, report.featureId, actor.id);
  }
  const title = isFeature(report) ? status === 'resolved' && resolution === 'fixed' ? 'Corrigé : à retester' : 'Retour de test clos'
    : status === 'rejected' ? `Votre signalement n° ${report.number} a été clos` : `Votre signalement n° ${report.number} est traité`;
  await notifyReporter(report, actor, 'report_resolved', title, closedBody(resolution, duplicateNumber, resolution === 'moderated' ? null : text), request);
}

async function act(context: Context, action: string) {
  const { actor, body, params, request } = context;
  const report = findReport(actor, params[0]);
  if (action !== 'read') requireHandler(actor, report);
  switch (action) {
    case 'read': {
      if (report.reporterId !== actor.id) throw forbidden('Seul l’auteur du signalement le marque comme lu.');
      report.reporterSeenAt = now();
      break;
    }
    case 'take': {
      if (!open(report.status)) throw conflict('Ce signalement est clos : rouvrez-le d’abord.');
      if (report.status === 'in_progress' && report.assigneeId === actor.id) break;
      const fresh = report.status === 'new';
      report.status = 'in_progress';
      report.assigneeId = actor.id;
      if (fresh) event(report, actor, 'status', { status: 'in_progress', visibleToReporter: true });
      else report.updatedAt = now();
      break;
    }
    case 'reply': {
      if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
      const text = checkText(body.text, reportLimits.reply, 'La réponse') as string;
      if (report.events.some((item) => item.clientId === body.clientId)) break;
      if (report.status === 'new') { report.status = 'in_progress'; report.assigneeId = actor.id; }
      event(report, actor, 'reply', { text, visibleToReporter: true, clientId: body.clientId });
      await notifyReporter(report, actor, 'report_answered', isFeature(report) ? 'Réponse de l’équipe à votre retour de test'
        : `L’équipe LinguaKlar a répondu à votre signalement n° ${report.number}`, preview(text), request);
      break;
    }
    case 'note': {
      event(report, actor, 'note', { text: checkText(body.text, reportLimits.reply, 'La note') });
      break;
    }
    case 'resolve': {
      const resolution = body.resolution as ReportResolution;
      if (!chosenResolutions.includes(resolution)) throw invalid('Résolution inconnue : corrigé, doublon, non reproductible, pas un problème ou autre.');
      const duplicateOf = typeof body.duplicateOf === 'string' && body.duplicateOf.trim() ? body.duplicateOf : null;
      if (duplicateOf !== null && !isUuid(duplicateOf)) throw invalid('Signalement d’origine invalide.');
      const text = checkText(body.text, reportLimits.reply, 'Le message', true);
      if (!open(report.status)) throw conflict('Ce signalement est clos : rouvrez-le d’abord.');
      if (resolution === 'duplicate' && !duplicateOf) throw invalid('Indiquez le signalement d’origine du doublon.');
      if (resolution !== 'duplicate' && duplicateOf) throw invalid('Le signalement d’origine ne vaut que pour un doublon.');
      if (duplicateOf === report.id) throw invalid('Un signalement ne peut pas être son propre doublon.');
      if (duplicateOf && !data().reports.some((item) => item.id === duplicateOf)) throw invalid('Le signalement d’origine est introuvable.');
      await close(report, actor, 'resolved', resolution, duplicateOf, text, request);
      break;
    }
    case 'reject': {
      const text = checkText(body.text, reportLimits.reply, 'Le message', true);
      if (!open(report.status)) throw conflict('Ce signalement est clos : rouvrez-le d’abord.');
      await close(report, actor, 'rejected', null, null, text, request);
      break;
    }
    case 'reopen': {
      if (open(report.status)) throw conflict('Ce signalement est encore ouvert.');
      report.status = 'in_progress';
      report.resolution = null;
      report.duplicateOf = null;
      report.assigneeId = actor.id;
      event(report, actor, 'status', { status: 'in_progress', visibleToReporter: true });
      break;
    }
    case 'hide-message': {
      if (!isAdmin(actor)) throw forbidden('Seule l’administration modère les messages.');
      const messageId = report.messageId ?? report.questionMessageId ?? report.groupMessageId;
      if (!messageId) throw conflict('Ce signalement ne porte pas sur un message.');
      if (!data().hidden[messageId]) {
        data().hidden[messageId] = { at: now(), by: actor.id };
        // EVO-145 : son auteur l'apprend (une fois).
        messageHidden(messageId, actor.id);
      }
      // Chaque signalement encore ouvert sur ce message est résolu « masqué par la modération », avec un avis.
      const others = data().reports.filter((item) => open(item.status) && (item.messageId ?? item.questionMessageId ?? item.groupMessageId) === messageId);
      for (const item of others) await close(item, actor, 'resolved', 'moderated', null, MODERATED_TEXT, request);
      break;
    }
    default: throw notFound();
  }
  return reportView(report, actor);
}

// ---------------------------------------------------------------------------------------------------------------------
// Compléments des routes d'échanges (servis avant mock-exchanges)
// ---------------------------------------------------------------------------------------------------------------------

/** Réponse d'une route suivante (corps simple ou `{ status, body }`), transformée. */
async function mapNext<T>(context: Context, change: (payload: T) => void) {
  const result = await context.next();
  const wrapped = typeof result === 'object' && result !== null && 'status' in result && 'body' in result;
  const payload = (wrapped ? (result as { body: unknown }).body : result) as T;
  if (payload) change(payload);
  return result;
}
/** Message masqué : `hidden`, et hors administration le texte de remplacement (`ExchangeRules.HIDDEN_TEXT`). */
function moderate(message: { id: string; text: string }, actor: UserRec) {
  const hidden = Boolean(data().hidden[message.id]);
  Object.assign(message, { hidden, text: hidden && !isAdmin(actor) ? hiddenMessageText : message.text });
}
function moderatePreview(thread: Thread, actor: UserRec) {
  if (!isAdmin(actor) && thread.lastMessage && data().hidden[thread.lastMessage.id]) thread.lastMessage.preview = hiddenMessageText;
}
const moderateQuestion = (question: CourseQuestion, actor: UserRec) => question.messages.forEach((message) => moderate(message, actor));

/** « À traiter » de la cloche : nouveaux, et en cours pris en charge par l'appelant, dans sa portée. */
async function summaryWithReports(context: Context) {
  return mapNext<NotificationSummary>(context, (summary) => {
    const { actor } = context;
    if (!isHandler(actor)) return;
    // Les retours des testeurs ont leur propre élément (`tests`, mock-testing).
    const count = data().reports.filter((report) => !isFeature(report) && canHandle(actor, report)
      && (report.status === 'new' || (report.status === 'in_progress' && report.assigneeId === actor.id))).length;
    summary.todo = summary.todo.filter((item) => item.kind !== 'reports');
    if (count > 0) {
      summary.todo.push({ kind: 'reports', count, link: '/espace/signalements' });
      summary.total += count;
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Données d'exemple
// ---------------------------------------------------------------------------------------------------------------------

function seedReports(): ReportData {
  const technical = (viewport: string, browser: string, os: string): ReportTechnical => ({ app: 'web 1.15.0', viewport, browser, os, online: true });
  let number = 0;
  const base = (fields: Partial<ReportRecord> & Pick<ReportRecord, 'reporterId' | 'reporterRole' | 'category' | 'targetKind' | 'text' | 'createdAt'>): ReportRecord => ({
    id: newId(), number: (number += 1), languageId: 'de', levelCode: null, trackVersionId: null, activityId: null, activityTitle: null, anchor: null,
    context: null, sessionId: null, messageId: null, questionMessageId: null, screen: null, excerpt: '', technical: technical('390x844', 'Chrome 131', 'Android'),
    status: 'new', resolution: null, duplicateOf: null, assigneeId: null, clientId: newId(), updatedAt: fields.createdAt, reporterSeenAt: fields.createdAt,
    events: [], ...fields,
  });
  const step = (fields: Partial<EventRecord> & Pick<EventRecord, 'kind' | 'createdAt'>): EventRecord => ({
    id: newId(), authorId: IDS.morel, authorRole: 'admin', status: null, resolution: null, text: null, visibleToReporter: true, clientId: null, ...fields,
  });
  const hugoAt = hoursAgo(52);
  const hugo = base({
    reporterId: IDS.autonome, reporterRole: 'learner', category: 'bug', targetKind: 'screen', screen: '/espace/planning', context: 'screen',
    createdAt: hugoAt, status: 'resolved', resolution: 'fixed', assigneeId: IDS.morel, updatedAt: hoursAgo(6), reporterSeenAt: hugoAt,
    technical: { ...technical('390x844', 'Safari 18', 'iOS'), lastError: 'ResizeObserver loop completed with undelivered notifications.' },
    text: 'Sur mon téléphone, le bouton « Valider le planning » est caché derrière la barre du bas.',
    events: [
      step({ kind: 'status', status: 'in_progress', createdAt: hoursAgo(30) }),
      step({ kind: 'status', status: 'resolved', resolution: 'fixed', createdAt: hoursAgo(6),
        text: 'Merci Hugo ! Le bouton reste désormais visible au-dessus de la barre du bas. Rechargez la page pour en profiter.' }),
    ],
  });
  const yanis = base({
    reporterId: IDS.yanis, reporterRole: 'learner', category: 'media', targetKind: 'activity', levelCode: 'A1', trackVersionId: VERSIONS.A1.id,
    activityId: 'a1-hallo-nachsprechen', activityTitle: 'Répéter à voix haute', context: 'library',
    anchor: { kind: 'media', ref: 'a1-hallo-nachsprechen-q1', index: 1, excerpt: 'Enregistrement audio' }, excerpt: 'Enregistrement audio',
    createdAt: hoursAgo(28), status: 'in_progress', assigneeId: IDS.morel,
    technical: technical('1440x900', 'Firefox 133', 'Windows'), updatedAt: hoursAgo(20), reporterSeenAt: hoursAgo(19),
    text: 'Le premier son s’arrête au milieu de la phrase : on n’entend que « Guten Mor… ».',
    events: [
      step({ kind: 'status', status: 'in_progress', createdAt: hoursAgo(22) }),
      step({ kind: 'note', text: 'Fichier source tronqué à 1,2 s : à régénérer avec Kerstin.', visibleToReporter: false, createdAt: hoursAgo(21) }),
      step({ kind: 'reply', text: 'Merci Yanis, le son est bien coupé. Nous le régénérons et vous prévenons dès qu’il est en ligne.', createdAt: hoursAgo(20) }),
    ],
  });
  const weber = base({
    reporterId: IDS.weber, reporterRole: 'teacher', category: 'content', targetKind: 'activity', levelCode: 'A1', trackVersionId: VERSIONS.A1.id,
    activityId: 'a1-hallo-grammatik', activityTitle: 'Grammaire : heißen, kommen, sein', context: 'library',
    anchor: { kind: 'question', ref: 'q4', index: 3, excerpt: 'Das … Frau Weber, unsere Lehrerin.' }, excerpt: 'Das … Frau Weber, unsere Lehrerin.',
    createdAt: hoursAgo(9), technical: technical('1280x800', 'Edge 131', 'Windows'),
    text: 'Deux élèves ont hésité entre « ist » et « sind » : l’explication de la correction pourrait rappeler que « Das ist… » présente une personne, même avec la forme de politesse.',
  });
  const lea = base({
    reporterId: IDS.suivi, reporterRole: 'learner', category: 'content', targetKind: 'activity', levelCode: 'A2', trackVersionId: VERSIONS.A2.id,
    activityId: 'a2-reisen-dialog', activityTitle: 'Dialogue : « Wie war dein Urlaub ? »', context: 'library',
    anchor: { kind: 'block', ref: 'b:00000000', index: 11,
      excerpt: 'La plupart des verbes se conjuguent avec haben : Ich habe ein Hotel gebucht. Sie hat eine Sachertorte gegessen.' },
    excerpt: 'La plupart des verbes se conjuguent avec haben : Ich habe ein Hotel gebucht. Sie hat eine Sachertorte gegessen.',
    createdAt: hoursAgo(3),
    text: 'La règle donne « haben » pour la plupart des verbes, mais l’exemple juste après emploie « sein » (« Ich bin geschwommen ») sans l’expliquer. Il manque une phrase sur les verbes de déplacement.',
  });
  return { reports: [hugo, yanis, weber, lea], hidden: {}, next: number + 1 };
}

// ---------------------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------------------

const THREAD = `${UUID}/(teacher|reviewer|team)`;

export const routes: Route[] = [
  ['POST', /^\/reports$/, (context) => createReport(context)],
  ['GET', /^\/reports$/, ({ actor, query }) => listReports(actor, query)],
  ['GET', new RegExp(`^/reports/${UUID}$`), ({ actor, params }) => reportView(findReport(actor, params[0]), actor)],
  ['POST', new RegExp(`^/reports/${UUID}/(take|reply|note|resolve|reject|reopen|hide-message|read)$`), (context) => act(context, context.params[1])],

  // Compléments (avant mock-exchanges) : cloche, messages masqués.
  ['GET', /^\/notifications\/summary$/, (context) => summaryWithReports(context)],
  ['GET', /^\/messages\/threads$/, (context) => mapNext<{ threads: Thread[] }>(context, (list) => list.threads.forEach((thread) => moderatePreview(thread, context.actor)))],
  ['GET', new RegExp(`^/messages/threads/${THREAD}$`), (context) => mapNext<ThreadPage>(context, (page) => {
    moderatePreview(page.thread, context.actor);
    page.messages.forEach((message) => moderate(message, context.actor));
  })],
  ['GET', /^\/questions$/, (context) => mapNext<{ questions: CourseQuestion[] }>(context, (list) => list.questions.forEach((question) => moderateQuestion(question, context.actor)))],
  ['GET', new RegExp(`^/questions/${UUID}$`), (context) => mapNext<CourseQuestion>(context, (question) => moderateQuestion(question, context.actor))],
  ['POST', new RegExp(`^/questions/${UUID}/(messages|close|read)$`), (context) => mapNext<CourseQuestion>(context, (question) => moderateQuestion(question, context.actor))],
];
