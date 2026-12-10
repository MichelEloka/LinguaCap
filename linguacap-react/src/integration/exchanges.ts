/*
 * Contrat JSON des échanges (P2, contrat 1.14.0, service Suivi) : messagerie dans les deux sens (EVO-012), questions sur
 * un élément du cours (EVO-013) et centre de notifications (EVO-011). Mêmes conventions que v2.ts, v4.ts et cine.ts :
 * records Java sérialisés tels quels, `null` explicite, aucun champ omis ; dates ISO 8601 ; erreurs `{ code, message }`
 * (INVALID_INPUT 400, FORBIDDEN 403, NOT_FOUND 404, CONFLICT 409).
 *
 * Routes :
 * - GET /messages/threads[?learnerId=] → `ThreadList` ; GET /messages/threads/{learnerId}/{channel}?before=&limit= →
 *   `ThreadPage` ; POST …/{channel} `SendMessageRequest` → 201 `ThreadMessage` (200 si `clientId` déjà vu) ;
 *   POST …/{channel}/read `{ upTo }` → `{ unread }`.
 * - POST /questions `AskQuestionRequest` → 201 `CourseQuestion` ; GET /questions?trackVersionId=&activityId=[&learnerId=]
 *   (questions de l'élève sur l'activité, toutes versions du niveau) et GET /questions?status=&learnerId= (boîte du
 *   personnel, ou toutes les questions de l'élève) → `QuestionList` ; GET /questions/{id} ; POST /questions/{id}/messages
 *   `{ text, clientId }` ; POST /questions/{id}/close `{}` ; POST /questions/{id}/read `{}`.
 * - GET /notifications/summary → `NotificationSummary` ; GET /notifications?before=&limit= → `NotificationPage` ;
 *   POST /notifications/read `{ ids?, all? }` → `{ unreadUpdates }` ; GET|PUT /notifications/settings `{ muted }`.
 *
 * Ce module ne contient que des types et de petites aides (bornes, libellés, extraits des ancres) : aucun appel réseau.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Messagerie (EVO-012)
// ---------------------------------------------------------------------------------------------------------------------

/** Canal d'un fil : élève et professeur référent, élève autonome et correcteur désigné, élève et « L'équipe LinguaCap ». */
export type MessageChannel = 'teacher' | 'reviewer' | 'team';
export const messageChannels: readonly MessageChannel[] = ['teacher', 'reviewer', 'team'];
/** Rôle de l'auteur d'un message ou d'une réponse (l'administration signe « L'équipe LinguaCap » côté élève). */
export type ExchangeRole = 'learner' | 'teacher' | 'reviewer' | 'admin';

/** `id` null : « L'équipe LinguaCap » (aucun membre en particulier). */
export interface ThreadCounterpart { id: string | null; name: string; role: ExchangeRole; photoUrl: string | null }
/** Dernier message d'un fil ; `preview` : 140 caractères au plus. */
export interface ThreadLastMessage { id: string; authorRole: ExchangeRole; preview: string; sentAt: string }

/**
 * Fil d'un élève sur un canal. `counterpart` : interlocuteur vu par le lecteur (l'élève pour le personnel ; le professeur,
 * le correcteur ou l'équipe pour l'élève ; null si le canal n'a plus de titulaire). `canWrite` faux avec `readOnlyReason`
 * pour un canal fermé (élève devenu autonome, correcteur retiré) ou l'administration dans un fil professeur.
 */
export interface Thread {
  learnerId: string;
  learnerName: string;
  learnerPhotoUrl: string | null;
  channel: MessageChannel;
  title: string;
  counterpart: ThreadCounterpart | null;
  lastMessage: ThreadLastMessage | null;
  unread: number;
  canWrite: boolean;
  readOnlyReason: string | null;
}

/** Message d'un fil ; `readByOther` : l'autre partie a lu jusqu'à ce message (affiché « Lu » sous le dernier des miens). */
export interface ThreadMessage {
  id: string;
  authorId: string;
  authorRole: ExchangeRole;
  authorName: string;
  text: string;
  sentAt: string;
  alertId: string | null;
  mine: boolean;
  readByOther: boolean;
}

export interface ThreadList { threads: Thread[] }
/** Page d'un fil, du plus ancien au plus récent ; `nextBefore` : curseur des messages plus anciens (null : début du fil). */
export interface ThreadPage { thread: Thread; messages: ThreadMessage[]; nextBefore: string | null }
/** `alertId` : professeur référent seulement, canal `teacher` (encouragement en réponse à une alerte). */
export interface SendMessageRequest { text: string; clientId: string; alertId?: string }
export interface ReadMessagesRequest { upTo: string }
export interface ReadMessagesResult { unread: number }

export const messageLimits = { min: 1, max: 2000, counterFrom: 1800, preview: 140, page: 30, maxPage: 50 } as const;

/** `staffTitle` : nature du fil vue par le personnel ; `short` : libellé d'un choix de fil (administration). */
export const channelLabels: Record<MessageChannel, { title: string; staffTitle: string; short: string; empty: string }> = {
  teacher: { title: 'Mon professeur', staffTitle: 'Échange avec son professeur référent', short: 'Professeur',
    empty: 'Écrivez à votre professeur : une question, une difficulté, une bonne nouvelle.' },
  reviewer: { title: 'Mon correcteur', staffTitle: 'Échange avec son correcteur', short: 'Correcteur',
    empty: 'Votre correcteur vous répond ici sur vos productions écrites et orales.' },
  team: { title: 'L’équipe LinguaCap', staffTitle: 'Échange avec l’équipe LinguaCap', short: 'Équipe',
    empty: 'Une question sur votre compte, votre parcours ou l’application ? L’équipe vous répond ici.' },
};

export const roleNamesOf: Record<ExchangeRole, string> = {
  learner: 'Élève', teacher: 'Professeur', reviewer: 'Correcteur', admin: 'Équipe LinguaCap',
};

/** Texte d'un message ou d'une question : 1 à `max` caractères, sans caractère de contrôle (hors saut de ligne et tabulation). */
export function messageProblem(text: string, max: number = messageLimits.max): string | null {
  const trimmed = text.trim();
  if (!trimmed) return 'Écrivez un message avant de l’envoyer.';
  if (trimmed.length > max) return `Le message ne doit pas dépasser ${max.toLocaleString('fr-FR')} caractères.`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(trimmed)) return 'Le message contient un caractère non autorisé.';
  return null;
}

export const threadKey = (learnerId: string, channel: MessageChannel) => `${learnerId}/${channel}`;
export const threadPath = (learnerId: string, channel: MessageChannel) =>
  `/messages/threads/${encodeURIComponent(learnerId)}/${channel}`;
/** Adresse d'un fil dans l'espace (`/espace/messages?fil=<élève>/<canal>`). */
export const threadHref = (learnerId: string, channel: MessageChannel) => `/espace/messages?fil=${encodeURIComponent(threadKey(learnerId, channel))}`;
export function parseThreadKey(value: string | null): { learnerId: string; channel: MessageChannel } | null {
  // Identifiant tel que le service le donne (UUID) ; seul le format « <élève>/<canal> » est vérifié ici.
  const match = value?.match(/^([^/\s]{1,64})\/(teacher|reviewer|team)$/);
  return match ? { learnerId: match[1], channel: match[2] as MessageChannel } : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Questions sur un élément du cours (EVO-013)
// ---------------------------------------------------------------------------------------------------------------------

/** `activity` : l'activité entière ; `block` : un bloc du texte de la leçon ; `question` : une question ; `media` : un support. */
export type AnchorKind = 'activity' | 'block' | 'question' | 'media';
/**
 * Ancre rattachée à (niveau, activité), non à la version. `ref` : identifiant de la question (`q3`), `assetId` du support,
 * ou empreinte du bloc calculée par le serveur (`b:` + 8 hexadécimaux du SHA-256 de l'extrait normalisé) ; `index` :
 * position du bloc ou du support ; `excerpt` : extrait figé (300 caractères), toujours lisible si l'élément disparaît.
 */
export interface QuestionAnchor { kind: AnchorKind; ref: string | null; index: number | null; excerpt: string }
export type QuestionContext = 'session' | 'library' | 'practice';
export type QuestionStatus = 'open' | 'answered' | 'closed';

export interface QuestionMessage {
  id: string;
  authorId: string;
  authorRole: ExchangeRole;
  authorName: string;
  text: string;
  sentAt: string;
  mine: boolean;
}

/**
 * Question d'un élève. `unseen` : réponse pas encore lue par l'élève (vue élève) ou question pas encore lue par le
 * personnel (vue du personnel) ; `link` : chemin de l'activité dans l'espace (bibliothèque, séance ou exercices).
 */
export interface CourseQuestion {
  id: string;
  learnerId: string;
  learnerName: string;
  levelCode: string;
  trackVersionId: string;
  activityId: string;
  activityTitle: string;
  anchor: QuestionAnchor;
  context: QuestionContext;
  sessionId: string | null;
  status: QuestionStatus;
  messages: QuestionMessage[];
  createdAt: string;
  updatedAt: string;
  unseen: boolean;
  link: string | null;
  /** L'appelant peut répondre, relancer ou clore (faux pour l'administration en lecture seule). */
  canReply: boolean;
}
export interface QuestionList { questions: CourseQuestion[] }

export interface AskQuestionRequest {
  trackVersionId: string;
  activityId: string;
  anchor: QuestionAnchor;
  context: QuestionContext;
  sessionId: string | null;
  text: string;
  clientId: string;
}
export interface QuestionReplyRequest { text: string; clientId: string }

export const questionLimits = { question: 1000, answer: 2000, excerpt: 300 } as const;

export const questionStatusLabels: Record<QuestionStatus, { learner: string; staff: string; tone: 'amber' | 'green' | 'neutral' }> = {
  open: { learner: 'En attente de réponse', staff: 'À répondre', tone: 'amber' },
  answered: { learner: 'Réponse reçue', staff: 'Répondue', tone: 'green' },
  closed: { learner: 'Résolue', staff: 'Close', tone: 'neutral' },
};
export const anchorKindLabels: Record<AnchorKind, string> = {
  activity: 'Toute l’activité', block: 'Passage de la leçon', question: 'Question', media: 'Support',
};
export const contextLabels: Record<QuestionContext, string> = { session: 'Séance', library: 'Bibliothèque', practice: 'Exercices' };

/** Normalisation des extraits (comme le serveur) : NFC, espaces réduits, minuscules. Deux extraits égaux ont la même empreinte. */
export function normalizeExcerpt(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}
/** Extrait envoyé avec une ancre : texte tel qu'il figure dans le contenu, coupé à 300 caractères. */
export function clipExcerpt(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= questionLimits.excerpt ? clean : clean.slice(0, questionLimits.excerpt);
}
/** Même élément : identifiant (question, support), sinon extrait du bloc (empreinte), sinon même position. */
export function sameAnchor(stored: QuestionAnchor, element: QuestionAnchor): 'exact' | 'position' | null {
  if (stored.kind !== element.kind) return null;
  if (stored.kind === 'activity') return 'exact';
  if (stored.kind === 'question' || stored.kind === 'media') {
    if (stored.ref && stored.ref === element.ref) return 'exact';
    return stored.kind === 'media' && !stored.ref && stored.index === element.index ? 'position' : null;
  }
  const a = normalizeExcerpt(stored.excerpt);
  const b = normalizeExcerpt(element.excerpt);
  if (a && b && (a === b || a.startsWith(b) || b.startsWith(a))) return 'exact';
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Notifications (EVO-011)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * « À traiter » comptés en direct : contrats à décider, remises à corriger (`detail` : copies, missions, oral), questions
 * d'élèves sans réponse, réponses non vues (élève), messages non lus, signalements (plus tard).
 */
export type TodoKind = 'contracts' | 'corrections' | 'questions' | 'answers' | 'messages' | 'reports';
export interface TodoItem { kind: TodoKind; count: number; link: string; detail?: Record<string, number> | null }
/** `unavailable` : sources injoignables (jamais comptées 0) ; `unreadUpdates` : avis non lus. */
export interface NotificationSummary {
  total: number;
  todo: TodoItem[];
  unreadUpdates: number;
  unavailable: TodoKind[];
  checkedAt: string;
}
/** Avis (fait passé) : planning modifié, mission corrigée, contrat décidé, nouveau professeur… */
export interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  learnerId: string | null;
  createdAt: string;
  readAt: string | null;
}
export interface NotificationPage { items: NotificationItem[]; nextBefore: string | null }
export interface NotificationReadRequest { ids?: string[]; all?: true }
export interface NotificationReadResult { unreadUpdates: number }
export interface NotificationSettings { muted: string[] }

export const todoLabels: Record<TodoKind, { one: string; many: string; staff?: string }> = {
  contracts: { one: 'contrat à décider', many: 'contrats à décider' },
  corrections: { one: 'remise à corriger', many: 'remises à corriger' },
  questions: { one: 'question d’élève', many: 'questions d’élèves' },
  answers: { one: 'réponse à votre question', many: 'réponses à vos questions' },
  messages: { one: 'message non lu', many: 'messages non lus' },
  reports: { one: 'signalement', many: 'signalements' },
};
export const unavailableLabels: Record<TodoKind, string> = {
  contracts: 'Contrats', corrections: 'Corrections', questions: 'Questions', answers: 'Réponses', messages: 'Messages', reports: 'Signalements',
};

/** Catégories d'avis que l'élève ou le personnel peut masquer (les « À traiter » ne se masquent pas). */
export const notificationCategories: { kind: string; label: string; hint: string }[] = [
  { kind: 'planning', label: 'Planning et pauses', hint: 'Planning mis à jour, pause, reprise' },
  { kind: 'path', label: 'Parcours', hint: 'Cours ou ressource ajoutés, cours proposé par le professeur' },
  { kind: 'contract', label: 'Contrats', hint: 'Proposition acceptée, refusée ou retirée' },
  { kind: 'grading', label: 'Corrections', hint: 'Mission ou copie corrigée' },
  { kind: 'assignment', label: 'Accompagnement', hint: 'Nouveau professeur ou correcteur' },
  { kind: 'report', label: 'Signalements', hint: 'Réponse de l’équipe à un de vos signalements' },
];
/** Catégorie d'un avis d'après son genre (`planning_updated` → `planning`). */
export const notificationCategory = (kind: string) => kind.split('_')[0];

/** Événement émis par les écrans après une action qui change un compte (cloche relue tout de suite). */
export const attentionChangedEvent = 'linguacap:attention-changed';

export function countLabel(count: number, kind: TodoKind) {
  const label = todoLabels[kind];
  return `${count} ${count > 1 ? label.many : label.one}`;
}
