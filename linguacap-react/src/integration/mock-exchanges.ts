/*
 * Simulateur · échanges (P2, lot F1) : messagerie dans les deux sens (EVO-012), questions sur un élément du cours (EVO-013)
 * et centre de notifications (EVO-011), aux formes de exchanges.ts. Branché par mock-api.ts (routes d'extension, servies
 * avant celles de base) ; les données vivent dans `extensionState('exchanges')`, recopiées avec l'état (`?reset` les efface).
 *
 * - Messages : les encouragements historiques (`state().messages`, canal `teacher`) restent la source de
 *   `/tracking/messages` ; les nouveaux messages (réponses de l'élève, canaux `reviewer` et `team`, messages du
 *   personnel écrits dans les fils) sont rangés ici. `GET /tracking/messages` et la fiche `/tracking/learners/{id}`
 *   renvoient les messages du personnel du canal `teacher` des deux sources (forme inchangée).
 * - Questions : l'activité est lue par la route de la bibliothèque (`request`), comme Suivi lit le catalogue ; l'extrait
 *   d'un bloc doit figurer dans le texte de la leçon (normalisé : NFC, espaces réduits, minuscules) et son empreinte est
 *   calculée ici (`b:` + 8 hexadécimaux du SHA-256).
 * - Notifications : « À traiter » comptés en direct à chaque lecture (contrats, files de corrections, questions, messages) ;
 *   avis créés à la suite des actions simulées (planning validé, pause, reprise, cours ajouté, contrat décidé, mission
 *   ou répétition corrigée), comme les avis que Suivi tire des tables de sortie.
 * - EVO-144 : conversation « L'équipe LinguaKlar » de tout compte qui n'est pas administrateur (rôle d'auteur `account` pour
 *   son titulaire) ; l'administration y écrit avec le droit `messages.team`, la lit sans lui (0 non-lu, 403 à l'envoi).
 * - Données d'exemple : fil de Léa et de Marie Weber (dernier message de Léa non lu), message de Hugo à l'équipe, messages
 *   de l'équipe à Marie Weber et à Claire Durand (lus), question
 *   ouverte de Yanis (exercice « heißen, kommen, sein »), question de Léa répondue (dialogue A2 « Wie war dein Urlaub? »),
 *   avis de Léa (mission corrigée), de Nora (contrat accepté) et de Marie Weber (planning d'Awa modifié).
 */
import type { Context, Route, UserRec } from './mock-api';
import {
  conflict, extensionState, forbidden, IDS, invalid, newId, notFound, now, readable, state, userById, UUID, VERSIONS,
} from './mock-api';
import type { LibraryActivity, PathView, PendingContract } from './v2';
import { sharedSchoolName } from './mock-school-data';
import { recordJournal } from './mock-journal';
import type { ReviewQueueItem } from './v4';
import type {
  AnchorKind, CourseQuestion, ExchangeRole, MessageAttachment, MessageChannel, NotificationItem, NotificationSummary, QuestionAnchor, QuestionContext,
  QuestionStatus, Thread, ThreadMessage, TodoItem, TodoKind,
} from './exchanges';
import { messageLimits, messagePreview, normalizeExcerpt, questionLimits, threadKey } from './exchanges';
import { pilotToday } from './pilot-day';
import { attachFiles, dropReactions, HIDDEN_NOTICE, onMessageHidden, reactionsOf, registerMessageSource, removeFiles } from './mock-messaging';
import { activeRightsOf, adminRankOf } from './mock-admins';
import { FOLLOWER_IDS } from './mock-followers';

type Json = Record<string, unknown>;

interface MessageRecord {
  id: string; learnerId: string; channel: MessageChannel; authorId: string; authorRole: ExchangeRole; text: string; sentAt: string;
  clientId: string | null; alertId: string | null;
  /** EVO-099 : école du professeur auteur, membre de l'école de l'élève, figée à l'envoi (« Prénom Nom · École »). */
  authorSchoolName?: string | null;
  /** EVO-129 : message cité (même fil) et suppression par son auteur. */
  replyToId?: string | null;
  deletedAt?: string | null;
  attachments?: MessageAttachment[];
  /** Canal follower : suiveur du fil (fils tenus par mock-followers dans la même liste). */
  followerId?: string | null;
}
interface ReadRecord { learnerId: string; channel: MessageChannel; readerId: string; readUntil: string }
interface QuestionMessageRecord { id: string; authorId: string; authorRole: ExchangeRole; text: string; clientId: string | null; createdAt: string }
interface QuestionRecord {
  id: string; learnerId: string; languageId: string; levelCode: string; trackVersionId: string; activityId: string; activityTitle: string;
  anchor: QuestionAnchor; context: QuestionContext; sessionId: string | null; status: QuestionStatus; clientId: string;
  createdAt: string; updatedAt: string; learnerSeenAt: string | null; staffSeenAt: string | null; messages: QuestionMessageRecord[];
}
interface NotificationRecord {
  id: string; recipientId: string; kind: string; title: string; body: string; link: string | null; learnerId: string | null;
  createdAt: string; readAt: string | null;
  /** Donnée à l'origine de l'avis (publication du fil…), pour le retirer avec elle (EVO-146). */
  sourceId?: string;
}
interface ExchangeData {
  messages: MessageRecord[]; reads: ReadRecord[]; questions: QuestionRecord[]; notifications: NotificationRecord[];
  muted: Record<string, string[]>;
}

const TEAM = 'L’équipe LinguaKlar';
const channels: MessageChannel[] = ['teacher', 'reviewer', 'team'];
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-fA-F-]{36}$/.test(value);
const photoOf = (user: UserRec | undefined) => ((user as { photoUrl?: string | null } | undefined)?.photoUrl ?? null);

const data = () => extensionState<ExchangeData>('exchanges', seedExchanges);

// ---------------------------------------------------------------------------------------------------------------------
// Droits
// ---------------------------------------------------------------------------------------------------------------------

const learners = () => state().users.filter((user) => user.role === 'learner');
const isAdmin = (actor: UserRec) => actor.role === 'admin';
/**
 * EVO-144 : conversation « L'équipe LinguaKlar » de tout compte qui n'est pas administrateur (professeur, équipe, suiveur,
 * comme l'élève). Le titulaire écrit sous le rôle `account` ; l'administration y écrit avec le droit « Écrire aux
 * utilisateurs » (`messages.team`, supra et chef par défaut), la lit sans lui.
 */
const ACCOUNT_ROLES = ['teacher', 'staff', 'follower'];
const isAccount = (user: UserRec) => ACCOUNT_ROLES.includes(user.role as string);
const ownerAuthored = (role: ExchangeRole) => role === 'learner' || role === 'account';
const teamWriter = (actor: UserRec) => isAdmin(actor) && activeRightsOf(actor.id).includes('messages.team');
const TEAM_READ_ONLY = 'Vous lisez cette conversation sans y écrire : il faut le droit « Écrire aux utilisateurs ».';
const ACCOUNT_TEAM_ONLY = 'Ce compte n’a qu’une conversation : celle avec l’équipe LinguaKlar.';
const ADMIN_HAS_NO_THREAD = 'Un administrateur fait partie de l’équipe : il n’a pas de conversation avec elle.';
const isReviewerOf = (actor: UserRec, learner: UserRec) => actor.id === learner.reviewerId && !learner.teacherId
  && (actor.role !== 'learner');
/** Canal ouvert à l'écriture de l'élève : professeur s'il est accompagné, correcteur s'il est autonome avec correcteur, équipe toujours. */
function channelOpen(learner: UserRec, channel: MessageChannel) {
  if (channel === 'teacher') return Boolean(learner.teacherId);
  if (channel === 'reviewer') return !learner.teacherId && Boolean(learner.reviewerId);
  return true;
}
/** Rôle sous lequel `actor` lit le fil (null : aucun droit). */
function readerRole(actor: UserRec, learner: UserRec, channel: MessageChannel): ExchangeRole | null {
  if (actor.id === learner.id) return learner.role === 'learner' ? 'learner' : 'account';
  if (isAdmin(actor)) return 'admin';
  if (learner.role !== 'learner') return null;
  if (channel === 'teacher' && actor.role === 'teacher' && learner.teacherId === actor.id) return 'teacher';
  if (channel === 'reviewer' && isReviewerOf(actor, learner)) return 'reviewer';
  return null;
}
function canWrite(actor: UserRec, learner: UserRec, channel: MessageChannel): { ok: boolean; reason: string | null } {
  if (actor.id === learner.id) {
    if (learner.role !== 'learner') return { ok: true, reason: null };
    return channelOpen(learner, channel) ? { ok: true, reason: null }
      : { ok: false, reason: channel === 'teacher' ? 'Vous n’êtes plus accompagné par ce professeur : le fil reste lisible.' : 'Ce correcteur ne vous suit plus : le fil reste lisible.' };
  }
  if (channel === 'team') {
    if (!isAdmin(actor)) return { ok: false, reason: 'Fil réservé à l’équipe LinguaKlar.' };
    return teamWriter(actor) ? { ok: true, reason: null } : { ok: false, reason: TEAM_READ_ONLY };
  }
  if (isAdmin(actor)) return { ok: false, reason: 'L’administration lit ce fil sans y écrire : l’élève échange avec son professeur ou son correcteur.' };
  if (channel === 'teacher') return actor.role === 'teacher' && learner.teacherId === actor.id ? { ok: true, reason: null } : { ok: false, reason: 'Fil réservé au professeur référent.' };
  return isReviewerOf(actor, learner) ? { ok: true, reason: null } : { ok: false, reason: 'Fil réservé au correcteur désigné.' };
}
function threadLearner(actor: UserRec, learnerId: string, channel: string) {
  if (!channels.includes(channel as MessageChannel)) throw invalid('Canal inconnu : teacher, reviewer ou team.');
  const learner = userById(learnerId);
  if (!learner) throw notFound('Élève introuvable.');
  if (learner.role !== 'learner') {
    // Titulaire qui n'est pas élève (EVO-144) : sa seule conversation est celle de l'équipe, lue par lui et l'administration.
    const self = actor.id === learner.id;
    if (self && isAdmin(learner)) throw notFound(ADMIN_HAS_NO_THREAD);
    if (!isAccount(learner) || (!self && !(isAdmin(actor) && channel === 'team'))) throw notFound('Élève introuvable.');
    if (channel !== 'team') throw notFound(ACCOUNT_TEAM_ONLY);
    return { learner, channel: 'team' as MessageChannel };
  }
  if (!readerRole(actor, learner, channel as MessageChannel)) throw forbidden('Ce fil n’est pas accessible à votre compte.');
  return { learner, channel: channel as MessageChannel };
}
const roleOfAuthor = (user: UserRec | undefined): ExchangeRole => (user?.role === 'admin' ? 'admin' : user?.role === 'staff' ? 'reviewer'
  : user?.role === 'learner' ? 'learner' : 'teacher');
/** Titulaire vu par l'équipe : l'élève, ou le compte avec son rôle (EVO-144). */
const ownerRole = (user: UserRec): ExchangeRole => (user.role === 'learner' ? 'learner' : user.role as ExchangeRole);

// ---------------------------------------------------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------------------------------------------------

/** Messages d'un fil, du plus ancien au plus récent : encouragements historiques (canal `teacher`) et messages des fils. */
function threadMessages(learnerId: string, channel: MessageChannel): MessageRecord[] {
  const legacy: MessageRecord[] = channel === 'teacher' ? state().messages.filter((message) => message.learnerId === learnerId).map((message) => ({
    id: message.id, learnerId, channel, authorId: message.authorId, authorRole: roleOfAuthor(userById(message.authorId)), text: message.text,
    sentAt: message.sentAt, clientId: null, alertId: (message as { alertId?: string | null }).alertId ?? null,
    deletedAt: (message as { deletedAt?: string | null }).deletedAt ?? null,
  })) : [];
  const own = data().messages.filter((message) => message.learnerId === learnerId && message.channel === channel);
  return [...legacy, ...own].sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));
}
const readUntil = (learnerId: string, channel: MessageChannel, readerId: string) =>
  data().reads.find((read) => read.learnerId === learnerId && read.channel === channel && read.readerId === readerId)?.readUntil ?? '';
/** Messages de l'autre partie non lus par `actor`. */
function unreadFor(actor: UserRec, learner: UserRec, channel: MessageChannel, messages = threadMessages(learner.id, channel)) {
  const until = readUntil(learner.id, channel, actor.id);
  const learnerSide = actor.id === learner.id;
  // Administration sans le droit d'écrire à l'équipe : lecture seule, rien à traiter (comme le service, hors participants).
  if (!learnerSide && channel === 'team' && isAdmin(actor) && !teamWriter(actor)) return 0;
  return messages.filter((message) => (learnerSide ? !ownerAuthored(message.authorRole) : ownerAuthored(message.authorRole)) && message.sentAt > until
    && !message.deletedAt).length;
}
/** L'autre partie a lu jusqu'à `sentAt` : l'élève pour un message du personnel ; un membre du personnel du canal sinon. */
function readByOther(message: MessageRecord, learner: UserRec) {
  if (!ownerAuthored(message.authorRole)) return readUntil(learner.id, message.channel, learner.id) >= message.sentAt;
  return data().reads.some((read) => read.learnerId === learner.id && read.channel === message.channel && read.readerId !== learner.id
    && read.readUntil >= message.sentAt);
}
function authorName(message: MessageRecord, viewerIsLearner: boolean) {
  if (message.authorRole === 'admin' && viewerIsLearner) return TEAM;
  // Le supra administrateur signe « L'équipe LinguaKlar » partout (EVO-144), comme dans les noms tenus par Suivi.
  if (message.authorRole === 'admin' && adminRankOf(message.authorId) === 'super') return TEAM;
  return userById(message.authorId)?.displayName ?? (message.authorRole === 'admin' ? TEAM : 'Ancien membre');
}
const hiddenIds = () => (state().extensions?.reports as { hidden?: Record<string, unknown> } | undefined)?.hidden ?? {};
/** Citation d'une réponse (EVO-129) : le message cité du même fil, « supprimé » s'il n'existe plus. */
export function replyPreview(replyToId: string | null | undefined, thread: MessageRecord[], name: (message: MessageRecord) => string, actor: UserRec) {
  if (!replyToId) return null;
  const cited = thread.find((message) => message.id === replyToId);
  if (!cited || cited.deletedAt) return { id: replyToId, authorName: null, preview: '', deleted: true };
  const hidden = Boolean(hiddenIds()[cited.id]) && !isAdmin(actor);
  const text = hidden ? 'Message masqué par la modération.' : cited.text.replace(/\s+/g, ' ').trim();
  return { id: replyToId, authorName: name(cited), preview: text.length > 140 ? `${text.slice(0, 139)}…` : text, deleted: false };
}
function messageView(message: MessageRecord, actor: UserRec, learner: UserRec, thread?: MessageRecord[]): ThreadMessage {
  const deleted = Boolean(message.deletedAt);
  const all = thread ?? threadMessages(learner.id, message.channel);
  return {
    id: message.id, authorId: message.authorId, authorRole: message.authorRole, authorName: authorName(message, actor.id === learner.id),
    text: deleted ? '' : message.text, sentAt: message.sentAt, alertId: message.alertId, mine: message.authorId === actor.id, readByOther: readByOther(message, learner),
    authorSchoolName: message.authorSchoolName ?? null,
    replyTo: replyPreview(message.replyToId, all, (cited) => authorName(cited, actor.id === learner.id), actor),
    reactions: deleted ? [] : reactionsOf(message.id, actor), deleted,
    attachments: deleted || (hiddenIds()[message.id] && !isAdmin(actor)) ? [] : message.attachments ?? [],
  };
}
function counterpartOf(actor: UserRec, learner: UserRec, channel: MessageChannel): Thread['counterpart'] {
  if (actor.id !== learner.id) return { id: learner.id, name: learner.displayName, role: ownerRole(learner), photoUrl: photoOf(learner) };
  if (channel === 'team') return null;
  const holder = userById((channel === 'teacher' ? learner.teacherId : learner.reviewerId) ?? '');
  return holder ? { id: holder.id, name: holder.displayName, role: channel === 'teacher' ? 'teacher' : 'reviewer', photoUrl: photoOf(holder) } : null;
}
function threadView(actor: UserRec, learner: UserRec, channel: MessageChannel, messages = threadMessages(learner.id, channel)): Thread {
  const last = messages.at(-1);
  const counterpart = counterpartOf(actor, learner, channel);
  const learnerView = actor.id === learner.id;
  const title = learnerView ? channel === 'team' ? TEAM : counterpart?.name ?? (channel === 'teacher' ? 'Votre ancien professeur' : 'Votre ancien correcteur')
    : learner.displayName;
  const write = canWrite(actor, learner, channel);
  return {
    learnerId: learner.id, learnerName: learner.displayName, learnerPhotoUrl: photoOf(learner), channel, title, counterpart,
    lastMessage: last ? { id: last.id, authorRole: last.authorRole, sentAt: last.sentAt,
      preview: last.deletedAt ? 'Message supprimé' : !last.text && last.attachments?.length ? 'Pièce jointe'
        : messagePreview(last.text) } : null,
    unread: unreadFor(actor, learner, channel, messages), canWrite: write.ok, readOnlyReason: write.reason,
  };
}

/** Fils visibles : ceux de l'élève ; ceux des élèves du professeur, du correcteur ; ceux de l'équipe (administration). */
function threadsOf(actor: UserRec, learnerId: string | null): Thread[] {
  if (learnerId) {
    const learner = userById(learnerId);
    // Conversation de l'équipe d'un compte qui n'est pas élève (EVO-144), pour l'administration.
    if (learner && isAccount(learner) && isAdmin(actor)) return [threadView(actor, learner, 'team')];
    if (!learner || learner.role !== 'learner') throw notFound('Élève introuvable.');
    const visible = channels.filter((channel) => readerRole(actor, learner, channel) && (channelOpen(learner, channel) || threadMessages(learner.id, channel).length));
    if (!visible.length) throw forbidden('Cet élève n’est pas suivi par votre compte.');
    return visible.map((channel) => threadView(actor, learner, channel));
  }
  if (actor.role === 'learner') {
    return channels.filter((channel) => channelOpen(actor, channel) || threadMessages(actor.id, channel).length)
      .map((channel) => threadView(actor, actor, channel));
  }
  const list: Thread[] = [];
  // Sa propre conversation avec l'équipe, dès qu'elle a un message (EVO-144).
  if (isAccount(actor) && threadMessages(actor.id, 'team').length) list.push(threadView(actor, actor, 'team'));
  for (const learner of learners()) {
    if (actor.role === 'teacher' && learner.teacherId === actor.id) list.push(threadView(actor, learner, 'teacher'));
    if (isReviewerOf(actor, learner)) list.push(threadView(actor, learner, 'reviewer'));
    if (isAdmin(actor) && threadMessages(learner.id, 'team').length) list.push(threadView(actor, learner, 'team'));
  }
  if (isAdmin(actor)) {
    for (const account of state().users.filter(isAccount)) {
      if (threadMessages(account.id, 'team').length) list.push(threadView(actor, account, 'team'));
    }
  }
  const at = (thread: Thread) => thread.lastMessage?.sentAt ?? '';
  return list.sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0) || at(b).localeCompare(at(a)) || a.learnerName.localeCompare(b.learnerName, 'fr'));
}

function threadPage(actor: UserRec, learnerId: string, channel: string, query: URLSearchParams) {
  const target = threadLearner(actor, learnerId, channel);
  const before = query.get('before');
  const limit = Math.min(messageLimits.maxPage, Math.max(1, Number(query.get('limit') ?? messageLimits.page) || messageLimits.page));
  const all = threadMessages(target.learner.id, target.channel);
  // Comme le service : un fil vide où l'appelant ne peut pas écrire n'existe pas (404).
  if (!all.length && !canWrite(actor, target.learner, target.channel).ok) throw notFound('Ce fil ne contient aucun message.');
  const older = before ? all.filter((message) => message.sentAt < before) : all;
  const page = older.slice(-limit);
  return {
    thread: threadView(actor, target.learner, target.channel, all),
    messages: page.map((message) => messageView(message, actor, target.learner, all)),
    nextBefore: older.length > page.length ? page[0]?.sentAt ?? null : null,
  };
}

/** Texte d'un message, d'une question ou d'une réponse : mêmes bornes et même message que les services (E1). */
function checkText(value: unknown, max: number, what: string) {
  const text = typeof value === 'string' ? value.trim() : '';
  // eslint-disable-next-line no-control-regex
  if (!text || [...text].length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) {
    throw invalid(`${what} doit contenir entre 1 et ${max.toLocaleString('fr-FR')} caractères de texte.`);
  }
  return text;
}
const tooMany = () => conflict('Trop de messages envoyés en peu de temps : réessayez dans quelques minutes.');

function sendMessage(actor: UserRec, learnerId: string, channel: string, body: Json) {
  const target = threadLearner(actor, learnerId, channel);
  const { learner } = target;
  const write = canWrite(actor, learner, target.channel);
  if (!write.ok) throw forbidden(write.reason ?? 'Vous ne pouvez pas écrire dans ce fil.');
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
  const replay = data().messages.find((message) => message.authorId === actor.id && message.clientId === body.clientId);
  if (replay) return { status: 200, body: messageView(replay, actor, learner) };
  const withFiles = Array.isArray(body.attachments) && body.attachments.length > 0;
  const text = withFiles && (typeof body.text !== 'string' || !body.text.trim()) ? '' : checkText(body.text, messageLimits.max, 'Le message');
  // EVO-129 : réponse à un message du même fil, ni supprimé ni masqué.
  let replyToId: string | null = null;
  if (body.replyTo !== undefined && body.replyTo !== null) {
    if (!isUuid(body.replyTo)) throw invalid('Message cité invalide.');
    const cited = threadMessages(learner.id, target.channel).find((message) => message.id === body.replyTo);
    if (!cited || cited.deletedAt || hiddenIds()[cited.id]) throw notFound('Le message auquel vous répondez n’existe plus.');
    replyToId = body.replyTo;
  }
  let alertId: string | null = null;
  if (body.alertId !== undefined && body.alertId !== null) {
    if (target.channel !== 'teacher' || actor.role !== 'teacher') throw invalid('Seul le professeur référent rattache un message à une alerte.');
    if (!isUuid(body.alertId)) throw invalid('Alerte inconnue.');
    alertId = body.alertId;
  }
  const since = hoursAgo(1 / 6);
  if (data().messages.filter((message) => message.authorId === actor.id && message.sentAt > since).length >= 20) throw tooMany();
  const message: MessageRecord = {
    id: newId(), learnerId: learner.id, channel: target.channel, authorId: actor.id,
    authorRole: actor.id === learner.id ? (learner.role === 'learner' ? 'learner' : 'account')
      : target.channel === 'team' ? 'admin' : target.channel === 'reviewer' ? 'reviewer' : 'teacher',
    text, sentAt: now(), clientId: body.clientId, alertId, replyToId, attachments: attachFiles(actor, body.attachments, body.clientId),
    authorSchoolName: actor.id === learner.id || target.channel === 'team' ? null : sharedSchoolName(actor.id, learner.id),
  };
  data().messages.push(message);
  // Conversation d'un compte qui n'est pas élève : le journal le nomme en cible, sans élève (comme le service).
  recordJournal(actor.id, 'tracking.message_sent', 'a envoyé un message',
    learner.role === 'learner' ? { learner: learner.id } : { target: learner.id });
  // Écrire vaut lecture de tout ce qui précède.
  markRead(actor, learner, target.channel, message.sentAt);
  return { status: 201, body: messageView(message, actor, learner) };
}

function markRead(actor: UserRec, learner: UserRec, channel: MessageChannel, until: string) {
  const reads = data().reads;
  const existing = reads.find((read) => read.learnerId === learner.id && read.channel === channel && read.readerId === actor.id);
  if (existing) { if (until > existing.readUntil) existing.readUntil = until; } else reads.push({ learnerId: learner.id, channel, readerId: actor.id, readUntil: until });
}

function readThread(actor: UserRec, learnerId: string, channel: string, body: Json) {
  const target = threadLearner(actor, learnerId, channel);
  const messages = threadMessages(target.learner.id, target.channel);
  const upTo = messages.find((message) => message.id === body.upTo);
  if (!upTo) throw invalid('Message inconnu dans ce fil.');
  markRead(actor, target.learner, target.channel, upTo.sentAt);
  return { unread: unreadFor(actor, target.learner, target.channel, messages) };
}

/** Compatibilité : messages du personnel du canal `teacher` (forme historique). */
function staffTeacherMessages(learnerId: string) {
  return threadMessages(learnerId, 'teacher').filter((message) => message.authorRole !== 'learner' && !message.deletedAt);
}

// EVO-129 : messages des fils (et des fils suiveur, tenus dans la même liste par mock-followers) pour les réactions et la
// suppression ; encouragements historiques compris.
registerMessageSource((id, actor) => {
  const record = data().messages.find((message) => message.id === id);
  const legacy = record ? undefined : state().messages.find((message) => message.id === id);
  if (!record && !legacy) return null;
  const learner = userById(record?.learnerId ?? legacy?.learnerId ?? '');
  if (!learner) return null;
  const channel = record?.channel ?? 'teacher';
  let writable: boolean;
  if (channel === 'follower') {
    if (actor.id !== learner.id && actor.id !== record?.followerId && !isAdmin(actor)) return null;
    writable = actor.id === learner.id || actor.id === record?.followerId;
  } else {
    if (!readerRole(actor, learner, channel)) return null;
    writable = canWrite(actor, learner, channel).ok;
  }
  const item = (record ?? legacy) as { authorId: string; deletedAt?: string | null; text: string; attachments?: MessageAttachment[] };
  return {
    authorId: item.authorId, deleted: Boolean(item.deletedAt), hidden: Boolean(hiddenIds()[id]), canWrite: writable,
    remove: () => { item.deletedAt = now(); item.text = ''; dropReactions(id); removeFiles(item.attachments); item.attachments = []; },
  };
});

// EVO-145 : message d'un fil ou réponse à une question masqués par la modération : leur auteur l'apprend, sans le texte,
// avec le lien de la conversation (comme `MessageNotices.hidden` de Suivi).
onMessageHidden((id, actorId) => {
  const record = data().messages.find((message) => message.id === id);
  if (record) {
    if (record.authorId !== actorId) {
      notify(record.authorId, HIDDEN_NOTICE.kind, HIDDEN_NOTICE.title,
        'La modération l’a retiré de la conversation à la suite d’un signalement : il n’est plus visible.',
        `/espace/messages?fil=${threadKey(record.learnerId, record.channel, record.followerId)}`, null);
    }
    return;
  }
  const answer = data().questions.flatMap((question) => question.messages).find((message) => message.id === id);
  if (answer && answer.authorId !== actorId) {
    notify(answer.authorId, HIDDEN_NOTICE.kind, HIDDEN_NOTICE.title,
      'La modération a retiré votre réponse à une question sur le cours : elle n’est plus visible.', '/espace/questions', null);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------------------------------------------------

const levelOfVersion = (versionId: string) => Object.entries(VERSIONS).find(([, version]) => version.id === versionId)?.[0] ?? null;
const anchorKinds: AnchorKind[] = ['activity', 'block', 'question', 'media'];
const contexts: QuestionContext[] = ['session', 'library', 'practice'];

/** Responsable des réponses : professeur référent, sinon correcteur désigné, sinon l'administration. */
function canAnswer(actor: UserRec, learner: UserRec) {
  if (learner.teacherId) return actor.role === 'teacher' && actor.id === learner.teacherId;
  if (learner.reviewerId) return actor.id === learner.reviewerId;
  return isAdmin(actor);
}
const canReadQuestion = (actor: UserRec, learner: UserRec) => actor.id === learner.id || isAdmin(actor) || canAnswer(actor, learner);

function questionLink(question: QuestionRecord) {
  if (question.context === 'session' && question.sessionId) return `/espace/seance/${question.sessionId}`;
  return `/espace/bibliotheque/${question.trackVersionId}/${question.activityId}`;
}
function questionView(question: QuestionRecord, actor: UserRec): CourseQuestion {
  const learner = userById(question.learnerId);
  const learnerView = actor.id === question.learnerId;
  const lastStaff = [...question.messages].reverse().find((message) => message.authorRole !== 'learner');
  const lastLearner = [...question.messages].reverse().find((message) => message.authorRole === 'learner');
  const canReply = learnerView || Boolean(learner && canAnswer(actor, learner));
  // Le personnel qui ne répond pas (administration en lecture) n'a rien de « nouveau » à traiter.
  const unseen = learnerView
    ? Boolean(lastStaff && (!question.learnerSeenAt || question.learnerSeenAt < lastStaff.createdAt))
    : canReply && Boolean(lastLearner && (!question.staffSeenAt || question.staffSeenAt < lastLearner.createdAt));
  return {
    id: question.id, learnerId: question.learnerId, learnerName: learner?.displayName ?? 'Élève', levelCode: question.levelCode,
    trackVersionId: question.trackVersionId, activityId: question.activityId, activityTitle: question.activityTitle, anchor: { ...question.anchor },
    context: question.context, sessionId: question.sessionId, status: question.status,
    messages: question.messages.map((message) => ({
      id: message.id, authorId: message.authorId, authorRole: message.authorRole,
      authorName: message.authorRole === 'admin' && learnerView ? TEAM : userById(message.authorId)?.displayName ?? 'Ancien membre',
      text: message.text, sentAt: message.createdAt, mine: message.authorId === actor.id,
    })),
    createdAt: question.createdAt, updatedAt: question.updatedAt, unseen, link: questionLink(question), canReply,
  };
}
function findQuestion(actor: UserRec, id: string) {
  const question = data().questions.find((item) => item.id === id);
  const learner = question ? userById(question.learnerId) : undefined;
  if (!question || !learner) throw notFound('Question introuvable.');
  if (!canReadQuestion(actor, learner)) throw forbidden('Cette question n’est pas accessible à votre compte.');
  return { question, learner };
}

async function fingerprint(excerpt: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizeExcerpt(excerpt)));
  return `b:${[...new Uint8Array(digest)].slice(0, 4).map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

async function askQuestion({ actor, body, request }: Context) {
  if (actor.role !== 'learner') throw forbidden('Seuls les élèves posent des questions sur le cours.');
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
  const replay = data().questions.find((question) => question.learnerId === actor.id && question.clientId === body.clientId);
  if (replay) return { status: 200, body: questionView(replay, actor) };
  if (!isUuid(body.trackVersionId) || typeof body.activityId !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(body.activityId) || body.activityId.length > 80) {
    throw invalid('Activité inconnue.');
  }
  const context = body.context as QuestionContext;
  if (!contexts.includes(context)) throw invalid('Contexte inconnu : session, library ou practice.');
  if (context === 'session' && !isUuid(body.sessionId)) throw invalid('Séance attendue.');
  const raw = (body.anchor ?? {}) as Json;
  const kind = raw.kind as AnchorKind;
  if (!anchorKinds.includes(kind)) throw invalid('Ancre inconnue : activity, block, question ou media.');
  const text = checkText(body.text, questionLimits.question, 'La question');
  let activity: LibraryActivity;
  try {
    activity = await request<LibraryActivity>(`/learning/library/${body.trackVersionId}/activities/${body.activityId}`);
  } catch {
    throw notFound('Activité introuvable dans les niveaux publiés de votre langue.');
  }
  const index = typeof raw.index === 'number' && Number.isInteger(raw.index) && raw.index >= 0 && raw.index <= 500 ? raw.index : null;
  let anchor: QuestionAnchor;
  if (kind === 'activity') anchor = { kind, ref: null, index: null, excerpt: '' };
  else if (kind === 'question') {
    const question = activity.questions.find((item) => item.id === raw.ref);
    if (!question) throw invalid('Cette question ne figure pas dans l’activité.');
    anchor = { kind, ref: question.id, index, excerpt: question.prompt.slice(0, questionLimits.excerpt) };
  } else if (kind === 'media') {
    const placement = activity.placements.find((item) => item.assetId === raw.ref && (index === null || item.position === index))
      ?? activity.placements.find((item) => item.assetId === raw.ref);
    if (!placement) throw invalid('Ce support ne figure pas dans l’activité.');
    anchor = { kind, ref: placement.assetId, index: placement.position,
      excerpt: (placement.alt || placement.caption || (placement.usage === 'audio' ? 'Enregistrement audio' : 'Illustration')).slice(0, questionLimits.excerpt) };
  } else {
    const excerpt = typeof raw.excerpt === 'string' ? raw.excerpt.trim().slice(0, questionLimits.excerpt) : '';
    const description = normalizeExcerpt(activity.lesson?.description ?? '');
    if (!excerpt || !description.includes(normalizeExcerpt(excerpt))) throw invalid('L’extrait cité ne figure pas dans le texte de cette activité.');
    anchor = { kind, ref: await fingerprint(excerpt), index, excerpt };
  }
  const mine = data().questions.filter((question) => question.learnerId === actor.id);
  const today = pilotToday();
  if (mine.filter((question) => pilotToday(0, new Date(question.createdAt)) === today).length >= 30) {
    throw conflict('Vous avez déjà posé 30 questions aujourd’hui : vous pourrez en poser d’autres demain.');
  }
  const sameElement = mine.filter((question) => question.status === 'open' && question.levelCode === activity.levelCode
    && question.activityId === activity.id && question.anchor.kind === anchor.kind && question.anchor.ref === anchor.ref);
  if (sameElement.length >= 5) throw conflict('Vous avez déjà 5 questions en attente sur cet élément : attendez une réponse avant d’en poser une autre.');
  const at = now();
  const question: QuestionRecord = {
    id: newId(), learnerId: actor.id, languageId: actor.languageId ?? 'de', levelCode: activity.levelCode, trackVersionId: activity.trackVersionId,
    activityId: activity.id, activityTitle: activity.title.slice(0, 160), anchor, context, sessionId: context === 'session' ? String(body.sessionId) : null,
    status: 'open', clientId: body.clientId, createdAt: at, updatedAt: at, learnerSeenAt: at, staffSeenAt: null,
    messages: [{ id: newId(), authorId: actor.id, authorRole: 'learner', text, clientId: body.clientId, createdAt: at }],
  };
  data().questions.push(question);
  return { status: 201, body: questionView(question, actor) };
}

function listQuestions(actor: UserRec, query: URLSearchParams) {
  const learnerId = query.get('learnerId');
  const status = query.get('status');
  if (status && !['open', 'answered', 'closed'].includes(status)) throw invalid('État inconnu : open, answered ou closed.');
  const versionId = query.get('trackVersionId');
  const activityId = query.get('activityId');
  let list = data().questions;
  if (learnerId) {
    const learner = userById(learnerId);
    if (!learner || learner.role !== 'learner') throw notFound('Élève introuvable.');
    if (!canReadQuestion(actor, learner)) throw forbidden('Cet élève n’est pas suivi par votre compte.');
    list = list.filter((question) => question.learnerId === learner.id);
  } else if (actor.role === 'learner') {
    list = list.filter((question) => question.learnerId === actor.id);
  } else {
    list = list.filter((question) => {
      const learner = userById(question.learnerId);
      return learner && (isAdmin(actor) || canAnswer(actor, learner));
    });
  }
  if (versionId || activityId) {
    // Toutes les versions du niveau : l'activité garde son identifiant d'une version à l'autre.
    const level = versionId ? levelOfVersion(versionId) : null;
    list = list.filter((question) => (!activityId || question.activityId === activityId) && (!level || question.levelCode === level));
  }
  if (status) list = list.filter((question) => question.status === status);
  return { questions: [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((question) => questionView(question, actor)) };
}

function replyQuestion(actor: UserRec, id: string, body: Json) {
  const { question, learner } = findQuestion(actor, id);
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
  const replay = question.messages.find((message) => message.authorId === actor.id && message.clientId === body.clientId);
  if (replay) return { status: 200, body: questionView(question, actor) };
  const learnerSide = actor.id === learner.id;
  if (!learnerSide && !canAnswer(actor, learner)) throw forbidden('Seul le professeur référent, le correcteur désigné ou l’équipe répond à cette question.');
  const text = checkText(body.text, learnerSide ? questionLimits.question : questionLimits.answer, learnerSide ? 'La relance' : 'La réponse');
  const since = hoursAgo(1 / 6);
  if (data().questions.flatMap((item) => item.messages).filter((message) => message.authorId === actor.id && message.createdAt > since).length >= 20) throw tooMany();
  const at = now();
  question.messages.push({ id: newId(), authorId: actor.id, authorRole: learnerSide ? 'learner' : roleOfAuthor(actor), text, clientId: body.clientId, createdAt: at });
  question.status = learnerSide ? 'open' : 'answered';
  question.updatedAt = at;
  if (learnerSide) question.learnerSeenAt = at; else question.staffSeenAt = at;
  return { status: 201, body: questionView(question, actor) };
}

function closeQuestion(actor: UserRec, id: string) {
  const { question, learner } = findQuestion(actor, id);
  if (actor.id !== learner.id && !canAnswer(actor, learner)) throw forbidden('Seul l’élève ou la personne qui lui répond peut clore la question.');
  question.status = 'closed';
  question.updatedAt = now();
  if (actor.id === learner.id) question.learnerSeenAt = question.updatedAt;
  return questionView(question, actor);
}

function readQuestion(actor: UserRec, id: string) {
  const { question, learner } = findQuestion(actor, id);
  if (actor.id === learner.id) question.learnerSeenAt = now(); else question.staffSeenAt = now();
  return questionView(question, actor);
}

// ---------------------------------------------------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------------------------------------------------

export function notify(recipientId: string | null | undefined, kind: string, title: string, body: string, link: string | null, learnerId: string | null,
  sourceId?: string) {
  if (!recipientId) return;
  data().notifications.push({ id: newId(), recipientId, kind, title: title.slice(0, 120), body: body.slice(0, 300), link, learnerId, createdAt: now(), readAt: null,
    ...(sourceId ? { sourceId } : {}) });
}
/** Retire les avis encore non lus d'un genre nés d'une donnée retirée (publication masquée du fil, EVO-146). */
export function retractNotices(kind: string, sourceId: string) {
  const store = data();
  store.notifications = store.notifications.filter((item) => !(item.kind === kind && item.sourceId === sourceId && !item.readAt));
}
const mutedOf = (userId: string) => data().muted[userId] ?? [];
const visibleNotifications = (actor: UserRec) => {
  const muted = mutedOf(actor.id);
  return data().notifications.filter((item) => item.recipientId === actor.id && !muted.includes(item.kind.split('_')[0]))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};
const notificationView = (item: NotificationRecord): NotificationItem => ({
  id: item.id, kind: item.kind, title: item.title, body: item.body, link: item.link, learnerId: item.learnerId, createdAt: item.createdAt, readAt: item.readAt,
});

async function summary({ actor, request }: Context): Promise<NotificationSummary> {
  const todo: TodoItem[] = [];
  const unavailable: TodoKind[] = [];
  const add = (kind: TodoKind, count: number, link: string, detail?: Record<string, number>) => {
    if (count > 0) todo.push({ kind, count, link, ...(detail ? { detail } : {}) });
  };
  const staff = actor.role !== 'learner';
  const educator = actor.role === 'teacher' || isAdmin(actor);
  const corrector = educator || actor.permissions.includes('correction');
  if (actor.role === 'learner') {
    try {
      const path = await request<PathView | null>('/learning/path');
      add('contracts', path?.contract.pending?.status === 'pending_learner' ? 1 : 0, '/espace/contrat');
    } catch { unavailable.push('contracts'); }
  } else if (actor.role === 'teacher') {
    try {
      const pending = await request<PendingContract[]>('/learning/contracts/pending');
      add('contracts', pending.filter((item) => item.contract.status === 'pending_teacher').length, '/espace/contrats');
    } catch { unavailable.push('contracts'); }
  }
  if (corrector) {
    try {
      const [copies, reviews] = await Promise.all([
        request<{ learnerId: string }[]>('/assessments/grading'), request<ReviewQueueItem[]>('/assessments/reviews'),
      ]);
      // Administration : les remises des élèves sans professeur référent seulement (Q3).
      const mineOnly = <T extends { learnerId: string }>(items: T[]) => isAdmin(actor) ? items.filter((item) => !userById(item.learnerId)?.teacherId) : items;
      // Examens blancs à noter (EVO-018) : comptés dans les copies, comme AttentionResource côté Évaluations.
      const detail = {
        copies: mineOnly(copies).length + mineOnly(reviews).filter((item) => item.kind === 'mock').length,
        missions: mineOnly(reviews).filter((item) => item.kind === 'mission').length,
        oral: mineOnly(reviews).filter((item) => item.kind === 'speech').length,
      };
      add('corrections', detail.copies + detail.missions + detail.oral, '/espace/corrections', detail);
    } catch { unavailable.push('corrections'); }
  }
  if (staff && corrector) {
    const open = data().questions.filter((question) => {
      const learner = userById(question.learnerId);
      return question.status === 'open' && learner && canAnswer(actor, learner);
    }).length;
    add('questions', open, '/espace/questions');
  }
  if (actor.role === 'learner') {
    const answers = data().questions.filter((question) => question.learnerId === actor.id && questionView(question, actor).unseen).length;
    add('answers', answers, '/espace/questions');
  }
  const unread = threadsOf(actor, null).reduce((sum, thread) => sum + thread.unread, 0);
  add('messages', unread, '/espace/messages');
  const unreadUpdates = visibleNotifications(actor).filter((item) => !item.readAt).length;
  return {
    total: todo.reduce((sum, item) => sum + item.count, 0) + unreadUpdates, todo, unreadUpdates, unavailable, checkedAt: now(),
  };
}

function notificationPage(actor: UserRec, query: URLSearchParams) {
  const before = query.get('before');
  const limit = Math.min(50, Math.max(1, Number(query.get('limit') ?? 20) || 20));
  const all = visibleNotifications(actor).filter((item) => !before || item.createdAt < before);
  const items = all.slice(0, limit);
  return { items: items.map(notificationView), nextBefore: all.length > items.length ? items.at(-1)?.createdAt ?? null : null };
}

function readNotifications(actor: UserRec, body: Json) {
  const at = now();
  if (body.all === true) {
    for (const item of data().notifications) if (item.recipientId === actor.id && !item.readAt) item.readAt = at;
  } else {
    const ids = Array.isArray(body.ids) ? body.ids : null;
    if (!ids || ids.length > 100 || !ids.every(isUuid)) throw invalid('Liste d’avis attendue (100 au plus) ou « all ».');
    // Un identifiant d'un autre destinataire est ignoré.
    for (const item of data().notifications) if (item.recipientId === actor.id && ids.includes(item.id) && !item.readAt) item.readAt = at;
  }
  return { unreadUpdates: visibleNotifications(actor).filter((item) => !item.readAt).length };
}

const mutableKinds = ['planning', 'path', 'contract', 'grading', 'assignment', 'report', 'reminder', 'feedback', 'school', 'class',
  'game'];
function saveSettings(actor: UserRec, body: Json) {
  const muted = Array.isArray(body.muted) ? body.muted : null;
  if (!muted || muted.some((kind) => typeof kind !== 'string' || !mutableKinds.includes(kind))) throw invalid('Catégories inconnues.');
  data().muted[actor.id] = [...new Set(muted as string[])];
  return { muted: data().muted[actor.id] };
}

// Notifications push (EVO-063) : clé publique de démonstration (exemple de la RFC 8291) et appareils simulés par compte
// (adresse d'un service push connu, comme le Suivi l'exige). Rien n'est envoyé en démonstration.
const mockPushKey = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
const pushDevices = new Map<string, string>();
function savePushDevice(actor: UserRec, body: Json) {
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
  const keys = (body.keys ?? {}) as Json;
  if (!/^https:\/\/fcm\.googleapis\.com\//.test(endpoint) || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') {
    throw invalid('Adresse d’envoi refusée : utilisez le navigateur de l’appareil.');
  }
  pushDevices.set(endpoint, actor.id);
  return undefined;
}
function removePushDevice(actor: UserRec, body: Json) {
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
  if (!endpoint) throw invalid('Indiquez l’adresse d’envoi de l’appareil (endpoint).');
  if (pushDevices.get(endpoint) === actor.id) pushDevices.delete(endpoint);
  return undefined;
}

// Avis produits à la suite des actions simulées (comme NotificationFeed lit les tables de sortie).
const pathOf = (pathId: string) => state().paths.find((path) => path.id === pathId);
function planningNotice(actor: UserRec, pathId: string, verb: string, kind: string) {
  const path = pathOf(pathId);
  const learner = path ? userById(path.learnerId) : undefined;
  if (!path || !learner) return;
  if (actor.id !== learner.id) {
    notify(learner.id, kind, `Votre planning a été ${verb} par votre professeur`, `${actor.displayName} a ${verb === 'mis à jour' ? 'mis à jour vos séances' : verb === 'mis en pause' ? 'mis votre parcours en pause' : 'repris votre parcours'}.`, '/espace/planning', learner.id);
  } else if (learner.teacherId) {
    notify(learner.teacherId, kind, `${learner.displayName} a ${verb === 'mis à jour' ? 'modifié son planning' : verb === 'mis en pause' ? 'mis son parcours en pause' : 'repris son parcours'}`,
      'Ses séances suivent désormais ce changement.', `/espace/eleves/${learner.id}?onglet=parcours`, learner.id);
  }
}
async function after(context: Context, effect: () => void) {
  const result = await context.next();
  try { effect(); } catch (error) { console.info('[simulateur] avis non créé', error); }
  return result;
}

// ---------------------------------------------------------------------------------------------------------------------
// Données d'exemple
// ---------------------------------------------------------------------------------------------------------------------

function seedExchanges(): ExchangeData {
  const seed: ExchangeData = { messages: [], reads: [], questions: [], notifications: [], muted: {} };
  const message = (learnerId: string, channel: MessageChannel, authorId: string, authorRole: ExchangeRole, text: string, sentAt: string): MessageRecord => {
    const record = { id: newId(), learnerId, channel, authorId, authorRole, text, sentAt, clientId: null, alertId: null };
    seed.messages.push(record);
    return record;
  };
  const lea = IDS.suivi;
  const first = message(lea, 'teacher', IDS.weber, 'teacher', 'Bonjour Léa, bravo pour ta régularité cette semaine ! Pense à refaire l’exercice « Répéter à voix haute » : une phrase est notée à revoir.', hoursAgo(74));
  const asked = message(lea, 'teacher', lea, 'learner', 'Merci ! J’ai du mal avec le « ch » de « ich ». Vous avez une astuce ?', hoursAgo(50));
  const tip = message(lea, 'teacher', IDS.weber, 'teacher', 'Oui : souris légèrement et souffle comme un chat qui feule, sans toucher le palais. Écoute la voix du lexique, puis répète trois fois : ich, mich, dich.', hoursAgo(49));
  message(lea, 'teacher', lea, 'learner', 'J’ai réessayé ce matin, c’est beaucoup mieux. Est-ce que je peux commencer le module suivant avant notre séance de jeudi ?', hoursAgo(2));
  seed.reads.push({ learnerId: lea, channel: 'teacher', readerId: lea, readUntil: tip.sentAt });
  seed.reads.push({ learnerId: lea, channel: 'teacher', readerId: IDS.weber, readUntil: asked.sentAt });
  void first;
  // Marie Weber et Nora sont toutes deux de l'École des Tilleuls : le message porte l'école de son auteur (EVO-099).
  message(IDS.parcours, 'teacher', IDS.weber, 'teacher', 'Bienvenue Nora ! Ton parcours A1 → A2 commence aujourd’hui. Écris-moi ici si une consigne te semble floue : je réponds en général dans la journée.', hoursAgo(5))
    .authorSchoolName = 'École des Tilleuls';
  message(IDS.autonome, 'team', IDS.autonome, 'learner', 'Bonjour, je voudrais viser le niveau A2 plutôt que A1 : est-ce possible sans repasser le test de niveau ?', hoursAgo(20));
  // EVO-144 : l'équipe écrit aussi aux comptes qui ne sont pas élèves (professeur, suiveur) ; messages déjà lus (les
  // compteurs de leurs cloches restent ceux des tests).
  const toWeber = message(IDS.weber, 'team', IDS.morel, 'admin', 'Bonjour Marie, merci pour vos corrections rapides cette semaine. Les examens blancs B1 sont en ligne : vos élèves peuvent s’y essayer dès maintenant.', hoursAgo(30));
  seed.reads.push({ learnerId: IDS.weber, channel: 'team', readerId: IDS.weber, readUntil: toWeber.sentAt });
  const toClaire = message(FOLLOWER_IDS.claire, 'team', IDS.morel, 'admin', 'Bonjour Claire, la synthèse de la semaine de Léa arrive désormais le lundi matin. Répondez ici si vous avez la moindre question.', hoursAgo(52));
  seed.reads.push({ learnerId: FOLLOWER_IDS.claire, channel: 'team', readerId: FOLLOWER_IDS.claire, readUntil: toClaire.sentAt });

  const A1 = VERSIONS.A1.id;
  const A2 = VERSIONS.A2.id;
  const yanisAt = hoursAgo(5);
  seed.questions.push({
    id: newId(), learnerId: IDS.yanis, languageId: 'de', levelCode: 'A1', trackVersionId: A1, activityId: 'a1-hallo-grammatik',
    activityTitle: 'Grammaire : heißen, kommen, sein', anchor: { kind: 'question', ref: 'q4', index: 3, excerpt: 'Das … Frau Weber, unsere Lehrerin.' },
    context: 'library', sessionId: null, status: 'open', clientId: newId(), createdAt: yanisAt, updatedAt: yanisAt, learnerSeenAt: yanisAt, staffSeenAt: null,
    messages: [{ id: newId(), authorId: IDS.yanis, authorRole: 'learner', clientId: null, createdAt: yanisAt,
      text: 'Pourquoi « ist » et pas « sind » ? Je croyais que « sind » allait avec la forme de politesse.' }],
  });
  const leaAt = hoursAgo(30);
  const answeredAt = hoursAgo(26);
  seed.questions.push({
    id: newId(), learnerId: lea, languageId: 'de', levelCode: 'A2', trackVersionId: A2, activityId: 'a2-reisen-dialog',
    activityTitle: 'Dialogue : « Wie war dein Urlaub ? »',
    anchor: { kind: 'block', ref: 'b:00000000', index: 11,
      excerpt: 'La plupart des verbes se conjuguent avec haben : Ich habe ein Hotel gebucht. Sie hat eine Sachertorte gegessen.' },
    context: 'library', sessionId: null, status: 'answered', clientId: newId(), createdAt: leaAt, updatedAt: answeredAt, learnerSeenAt: leaAt, staffSeenAt: answeredAt,
    messages: [
      { id: newId(), authorId: lea, authorRole: 'learner', clientId: null, createdAt: leaAt,
        text: 'Pourquoi dit-on « Ich bin geschwommen » mais « Ich habe ein Hotel gebucht » ? Je ne vois pas la règle.' },
      { id: newId(), authorId: IDS.weber, authorRole: 'teacher', clientId: null, createdAt: answeredAt,
        text: 'Bonne question ! « schwimmen » exprime un déplacement : on emploie « sein ». « buchen » est une action sans déplacement : « haben ». Dans le doute, demande-toi si la personne change de place.' },
    ],
  });
  // Empreinte réelle du passage, calculée dès que possible (comme le serveur à la création).
  void fingerprint(seed.questions[1].anchor.excerpt).then((ref) => { seed.questions[1].anchor.ref = ref; });

  const reviewed = state().missions.find((mission) => mission.learnerId === lea && mission.status === 'reviewed');
  seed.notifications.push({
    id: newId(), recipientId: lea, kind: 'grading_mission', title: `Votre mission « ${reviewed?.title ?? 'Se présenter'} » a été corrigée`,
    body: 'Marie Weber vous a laissé un retour sur la grille.', link: '/espace/resultats', learnerId: lea, createdAt: hoursAgo(28), readAt: null,
  });
  seed.notifications.push({
    id: newId(), recipientId: IDS.parcours, kind: 'contract_accepted', title: 'Marie Weber a accepté votre contrat',
    body: 'Votre parcours A1 → A2 est validé : bonne route !', link: '/espace/contrat', learnerId: IDS.parcours, createdAt: hoursAgo(6), readAt: null,
  });
  seed.notifications.push({
    id: newId(), recipientId: IDS.weber, kind: 'planning_updated', title: 'Awa Diallo a modifié son planning',
    body: 'Ses séances suivent désormais ce changement.', link: `/espace/eleves/${IDS.awa}?onglet=parcours`, learnerId: IDS.awa, createdAt: hoursAgo(23), readAt: null,
  });
  seed.notifications.push({
    id: newId(), recipientId: IDS.weber, kind: 'contract_proposed', title: 'Yanis Benali vous propose un contrat',
    body: 'Objectif A2 : la proposition attend votre décision.', link: '/espace/contrats', learnerId: IDS.yanis, createdAt: hoursAgo(240), readAt: hoursAgo(200),
  });
  // Rappels automatiques (EVO-062, EVO-064) : textes du traitement de Suivi (ReminderRules), pour Nora dont le parcours
  // est en cours (le bilan du lundi est déjà lu). Le point du jour du professeur est déjà lu (les comptes de la cloche du
  // professeur restent ceux des tests).
  seed.notifications.push({
    id: newId(), recipientId: IDS.parcours, kind: 'reminder_session', title: 'Votre séance du jour vous attend',
    body: 'À faire avant 20 h : quelques minutes suffisent pour avancer.', link: '/espace/planning', learnerId: IDS.parcours,
    createdAt: hoursAgo(3), readAt: null,
  });
  seed.notifications.push({
    id: newId(), recipientId: IDS.parcours, kind: 'reminder_cards', title: '8 cartes à revoir aujourd’hui',
    body: 'Révisez avant minuit pour prolonger votre série de 3 jours.', link: '/espace/cartes', learnerId: IDS.parcours,
    createdAt: hoursAgo(1), readAt: null,
  });
  seed.notifications.push({
    id: newId(), recipientId: IDS.parcours, kind: 'reminder_weekly', title: 'Votre semaine : 85 min, 3 séances',
    body: 'La semaine dernière : 85 min de pratique et 3 séances faites. Cette semaine : 3 séances prévues.',
    link: '/espace/planning', learnerId: IDS.parcours, createdAt: hoursAgo(50), readAt: hoursAgo(48),
  });
  seed.notifications.push({
    id: newId(), recipientId: IDS.weber, kind: 'reminder_daily', title: 'Votre point du jour : 4 éléments à traiter',
    body: 'Aujourd’hui : 1 correction à faire, 1 contrat à décider, 1 question sur le cours et 1 message non lu.',
    link: '/espace/corrections', learnerId: null, createdAt: hoursAgo(30), readAt: hoursAgo(29),
  });
  return seed;
}

// ---------------------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------------------

const THREAD = `${UUID}/(teacher|reviewer|team)`;

export const routes: Route[] = [
  // Messagerie
  ['GET', /^\/messages\/threads$/, ({ actor, query }) => ({ threads: threadsOf(actor, query.get('learnerId')) })],
  ['GET', new RegExp(`^/messages/threads/${THREAD}$`), ({ actor, params, query }) => threadPage(actor, params[0], params[1], query)],
  ['POST', new RegExp(`^/messages/threads/${THREAD}$`), ({ actor, params, body }) => sendMessage(actor, params[0], params[1], body)],
  ['POST', new RegExp(`^/messages/threads/${THREAD}/read$`), ({ actor, params, body }) => readThread(actor, params[0], params[1], body)],
  // Compatibilité : encouragements historiques et messages du personnel écrits dans le fil du professeur.
  ['GET', /^\/tracking\/messages$/, async ({ actor, query, next }) => {
    await next();
    const learnerId = query.get('learnerId') ?? actor.id;
    if (query.get('learnerId')) readable(actor, learnerId);
    return staffTeacherMessages(learnerId).map((message) => ({ id: message.id, text: message.text, sentAt: message.sentAt }));
  }],
  ['GET', new RegExp(`^/tracking/learners/${UUID}$`), async ({ params, next }) => {
    const sheet = await next() as Json;
    return { ...sheet, messages: staffTeacherMessages(params[0]).map((message) => ({
      id: message.id, text: message.text, sentAt: message.sentAt, resumedAt: null, alertId: message.alertId })) };
  }],

  // Questions
  ['POST', /^\/questions$/, (context) => askQuestion(context)],
  ['GET', /^\/questions$/, ({ actor, query }) => listQuestions(actor, query)],
  ['GET', new RegExp(`^/questions/${UUID}$`), ({ actor, params }) => questionView(findQuestion(actor, params[0]).question, actor)],
  ['POST', new RegExp(`^/questions/${UUID}/messages$`), ({ actor, params, body }) => replyQuestion(actor, params[0], body)],
  ['POST', new RegExp(`^/questions/${UUID}/close$`), ({ actor, params }) => closeQuestion(actor, params[0])],
  ['POST', new RegExp(`^/questions/${UUID}/read$`), ({ actor, params }) => readQuestion(actor, params[0])],

  // Notifications
  ['GET', /^\/notifications\/summary$/, (context) => summary(context)],
  ['GET', /^\/notifications$/, ({ actor, query }) => notificationPage(actor, query)],
  ['POST', /^\/notifications\/read$/, ({ actor, body }) => readNotifications(actor, body)],
  ['GET', /^\/notifications\/settings$/, ({ actor }) => ({ muted: mutedOf(actor.id) })],
  ['PUT', /^\/notifications\/settings$/, ({ actor, body }) => saveSettings(actor, body)],
  ['GET', /^\/notifications\/push$/, () => ({ publicKey: mockPushKey })],
  ['PUT', /^\/notifications\/push\/subscription$/, ({ actor, body }) => savePushDevice(actor, body)],
  ['POST', /^\/notifications\/push\/subscription\/remove$/, ({ actor, body }) => removePushDevice(actor, body)],
  // EVO-078 : envoi immédiat demandé après une action (sans effet dans le simulateur).
  ['POST', /^\/notifications\/push\/dispatch$/, () => undefined],

  // Avis tirés des actions (routes de base complétées par next()).
  ['POST', new RegExp(`^/learning/paths/${UUID}/proposal/validate$`), (context) => after(context, () => {
    if ((pathOf(context.params[0])?.validatedRevision ?? 0) > 1) planningNotice(context.actor, context.params[0], 'mis à jour', 'planning_updated');
  })],
  ['POST', new RegExp(`^/learning/paths/${UUID}/pause$`), (context) => after(context, () => planningNotice(context.actor, context.params[0], 'mis en pause', 'planning_paused'))],
  ['POST', new RegExp(`^/learning/paths/${UUID}/resume$`), (context) => after(context, () => planningNotice(context.actor, context.params[0], 'repris', 'planning_resumed'))],
  ['POST', new RegExp(`^/learning/paths/${UUID}/additions$`), (context) => after(context, () => {
    const path = pathOf(context.params[0]);
    const title = path?.additions.at(-1)?.title;
    if (path && title && context.actor.id !== path.learnerId) {
      notify(path.learnerId, 'path_course_added', `Votre professeur a ajouté « ${title} » à votre parcours`, 'Le cours prend place dans vos prochaines séances.', '/espace/planning', path.learnerId);
    }
  })],
  ['POST', new RegExp(`^/learning/paths/${UUID}/contracts/([1-9][0-9]{0,3})/(accept|reject)$`), (context) => after(context, () => {
    const path = pathOf(context.params[0]);
    const contract = path?.contracts.find((item) => item.number === Number(context.params[1]));
    const learner = path ? userById(path.learnerId) : undefined;
    if (!path || !contract || !learner) return;
    const accepted = context.params[2] === 'accept';
    const recipient = contract.proposedBy === 'learner' ? learner.teacherId : learner.id;
    const who = context.actor.id === learner.id ? learner.displayName : context.actor.displayName;
    notify(recipient, accepted ? 'contract_accepted' : 'contract_rejected', `${who} a ${accepted ? 'accepté' : 'refusé'} ${contract.proposedBy === 'learner' ? 'sa' : 'votre'} proposition de contrat`,
      accepted ? 'Le contrat s’applique dès maintenant.' : 'Une nouvelle proposition peut être envoyée.', contract.proposedBy === 'learner' ? '/espace/contrats' : '/espace/contrat', learner.id);
  })],
  ['POST', new RegExp(`^/assessments/missions/${UUID}/review$`), (context) => after(context, () => {
    const mission = state().missions.find((item) => item.id === context.params[0]);
    if (mission?.status === 'reviewed') {
      notify(mission.learnerId, 'grading_mission', `Votre mission « ${mission.title} » a été corrigée`,
        `${context.actor.displayName} vous a laissé un retour${mission.decision === 'to_redo' ? ' : elle est à reprendre' : ''}.`, '/espace/resultats', mission.learnerId);
    }
  })],
  ['POST', new RegExp(`^/assessments/speech/${UUID}/review$`), (context) => after(context, () => {
    const attempt = state().speech.find((item) => item.id === context.params[0]);
    if (attempt) notify(attempt.learnerId, 'grading_speech', 'Votre enregistrement a été écouté', `${context.actor.displayName} a validé votre répétition orale.`, '/espace/resultats', attempt.learnerId);
  })],
];
