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
 * Vague 4 (EVO-022, contrat 1.16.0) : canal `follower`, un fil par couple élève–suiveur. Aucun chemin nouveau : les trois
 * opérations des fils prennent le paramètre `followerId`, obligatoire pour ce canal (400 s'il manque, 400 s'il est donné
 * pour un autre canal). `GET /messages/threads` liste en plus, pour l'élève, un fil par suiveur (lien actif, ou ancien lien
 * avec messages) ; pour le suiveur, un fil par élève suivi ; pour l'administration avec `?learnerId=`, les fils suiveur en
 * lecture seule. Le professeur ne lit jamais ces fils.
 *
 * EVO-129 (contrat 1.38.0) : réponse à un message précis (`replyTo` à l'envoi, citation `ThreadMessage.replyTo`), réactions
 * par émoji (`PUT /messages/{messageId}/reaction` `{ emoji | null }` → `ReactionList`), suppression par son auteur
 * (`POST /messages/{messageId}/delete` `{}` → `{ id, deleted }`), « en train d'écrire » (`POST /messages/typing`
 * `TypingRequest` → 204, signal temps réel `typing`). Mêmes routes pour les messages des groupes (groups.ts).
 * Pièces jointes (EVO-129) : `POST /messages/attachments` `{ fileName, mimeType, size }` → 201 `AttachmentUpload` (dépôt
 * direct dans l'espace privé), `POST /messages/attachments/{id}/finalize` `{}` → `MessageAttachment` (422 : refusé),
 * puis `attachments: [id]` à l'envoi ; `POST /messages/attachments/links` `{ ids }` → `{ links }` (adresses de 5 minutes).
 *
 * Ce module ne contient que des types et de petites aides (bornes, libellés, extraits des ancres) : aucun appel réseau.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Messagerie (EVO-012)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Canal d'un fil : élève et professeur référent, élève autonome et correcteur désigné, élève et « L'équipe LinguaKlar »,
 * élève et l'un de ses suiveurs (`follower`, EVO-022 : un fil par suiveur, clé `<élève>/follower/<suiveur>`).
 */
export type MessageChannel = 'teacher' | 'reviewer' | 'team' | 'follower';
export const messageChannels: readonly MessageChannel[] = ['teacher', 'reviewer', 'team', 'follower'];
/** Canaux du personnel (fils élève ↔ professeur, correcteur, équipe) : jamais lus par un suiveur. */
export const staffChannels: readonly MessageChannel[] = ['teacher', 'reviewer', 'team'];
/**
 * Rôle de l'auteur d'un message ou d'une réponse (l'administration signe « L'équipe LinguaKlar » côté élève). EVO-144 :
 * `account`, titulaire qui n'est pas élève (professeur, équipe, suiveur) dans sa conversation avec l'équipe ; `staff`,
 * rôle d'un tel titulaire (compte « Équipe ») vu par l'administration (`ThreadCounterpart.role`).
 */
export type ExchangeRole = 'learner' | 'teacher' | 'reviewer' | 'admin' | 'follower' | 'account' | 'staff';
/** Côté du titulaire du fil : l'élève, ou le compte qui n'est pas élève dans sa conversation avec l'équipe (EVO-144). */
export const ownerAuthored = (role: ExchangeRole) => role === 'learner' || role === 'account';

/** `id` null : « L'équipe LinguaKlar » (aucun membre en particulier). */
export interface ThreadCounterpart { id: string | null; name: string; role: ExchangeRole; photoUrl: string | null }
/** Dernier message d'un fil ; `preview` : 140 caractères au plus. */
export interface ThreadLastMessage { id: string; authorRole: ExchangeRole; preview: string; sentAt: string }

/**
 * Fil d'un élève sur un canal. `counterpart` : interlocuteur vu par le lecteur (l'élève pour le personnel ; le professeur,
 * le correcteur ou l'équipe pour l'élève ; null si le canal n'a plus de titulaire). `canWrite` faux avec `readOnlyReason`
 * pour un canal fermé (élève devenu autonome, correcteur retiré) ou l'administration dans un fil professeur.
 * Canal `follower` : `followerId` désigne le suiveur (absent ou null sur les autres canaux) ; pour l'élève, `counterpart`
 * est le suiveur (`role: "follower"`, nom « Ancien suiveur » s'il a été effacé) ; pour le suiveur, c'est l'élève.
 */
export interface Thread {
  learnerId: string;
  learnerName: string;
  learnerPhotoUrl: string | null;
  channel: MessageChannel;
  followerId?: string | null;
  title: string;
  counterpart: ThreadCounterpart | null;
  lastMessage: ThreadLastMessage | null;
  unread: number;
  canWrite: boolean;
  readOnlyReason: string | null;
}

/**
 * Réaction par émoji (EVO-129) : une par personne et par message ; `people` : noms des autres personnes qui ont réagi
 * ainsi (12 au plus), `mine` : l'appelant aussi.
 */
export interface MessageReaction { emoji: string; count: number; mine: boolean; people: string[] }
/** Citation d'une réponse (EVO-129) ; `deleted` : le message cité n'existe plus (« Message supprimé »). */
export interface ReplyPreview { id: string; authorName: string | null; preview: string; deleted: boolean }
export interface ReactionList { messageId: string; reactions: MessageReaction[] }
/**
 * Conversation où l'on écrit (« en train d'écrire ») : un fil (`learnerId`, `channel`, `followerId`), un groupe, ou
 * (EVO-145) la conversation avec un camarade de l'école (`peerId` ; le camarade reçoit `peer:<appelant>`).
 */
export type TypingRequest = { learnerId: string; channel: MessageChannel; followerId?: string } | { groupId: string } | { peerId: string };

/** Pièce jointe d'un message (EVO-129) : fichier privé, lu par une adresse signée de courte durée. */
export type AttachmentKind = 'image' | 'pdf' | 'audio' | 'document';
export interface MessageAttachment { id: string; name: string; mimeType: string; size: number; kind: AttachmentKind }
export interface AttachmentUpload { id: string; uploadUrl: string | null; maxBytes: number; mimeType: string | null; expiresAt: string | null }
export interface AttachmentLink { id: string; url: string; expiresAt: string | null }

/** 10 Mo par fichier, 5 fichiers par message. */
export const attachmentLimits = { maxBytes: 10 * 1024 * 1024, perMessage: 5 } as const;
/** Types proposés par le choix de fichier (le service contrôle le type réel lu dans les octets). */
export const attachmentAccept = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4',
  'audio/x-m4a', 'audio/webm', 'text/plain', '.txt', '.csv', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp',
].join(',');
const mimeByExtension: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', weba: 'audio/webm', txt: 'text/plain', csv: 'text/plain',
  doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
};
/** Type annoncé d'un fichier choisi : celui du navigateur, sinon d'après son extension (documents Office sous Windows). */
export function attachmentMime(file: Pick<File, 'name' | 'type'>): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const known = new Set(Object.values(mimeByExtension));
  if (file.type && known.has(file.type)) return file.type;
  if (file.type === 'audio/x-m4a' || file.type === 'audio/m4a') return 'audio/mp4';
  return mimeByExtension[extension] ?? null;
}
/** Raison du refus d'un fichier avant l'envoi (type, taille), ou null. */
export function attachmentProblem(file: Pick<File, 'name' | 'type' | 'size'>): string | null {
  if (!attachmentMime(file)) return `« ${file.name} » : formats acceptés : images, PDF, sons et documents courants.`;
  if (file.size <= 0) return `« ${file.name} » est vide.`;
  if (file.size > attachmentLimits.maxBytes) return `« ${file.name} » dépasse 10 Mo.`;
  return null;
}
/** Taille lisible : « 850 o », « 12 Ko », « 3,4 Mo ». */
export function fileSizeLabel(size: number): string {
  if (size < 1024) return `${size} o`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} Ko`;
  return `${(size / (1024 * 1024)).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
}

/** Réactions proposées d'un geste sous chaque message (les autres émojis passent par le choix complet). */
export const quickReactions = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;
/** Une frappe n'envoie « en train d'écrire » qu'une fois toutes les 3 s ; la mention s'efface 6 s après le dernier signal. */
export const typingTiming = { sendEveryMs: 3_000, showForMs: 6_000 } as const;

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
  /**
   * EVO-099 : école du professeur auteur quand il est membre de l'école de l'élève, figée à l'envoi ;
   * l'interface affiche « Prénom Nom · École ». Null ou absent sinon.
   */
  authorSchoolName?: string | null;
  /** EVO-129 : citation du message auquel celui-ci répond (null ou absent sinon). */
  replyTo?: ReplyPreview | null;
  /** EVO-129 : réactions par émoji (absent : aucune). */
  reactions?: MessageReaction[];
  /** EVO-129 : supprimé par son auteur (texte vide, « Message supprimé »). */
  deleted?: boolean;
  /** EVO-129 : pièces jointes (absent : aucune). */
  attachments?: MessageAttachment[];
}

export interface ThreadList { threads: Thread[] }
/** Page d'un fil, du plus ancien au plus récent ; `nextBefore` : curseur des messages plus anciens (null : début du fil). */
export interface ThreadPage { thread: Thread; messages: ThreadMessage[]; nextBefore: string | null }
/** `alertId` : professeur référent seulement, canal `teacher` (encouragement en réponse à une alerte). */
export interface SendMessageRequest { text: string; clientId: string; alertId?: string; replyTo?: string; attachments?: string[] }
export interface ReadMessagesRequest { upTo: string }
export interface ReadMessagesResult { unread: number }

export const messageLimits = { min: 1, max: 2000, counterFrom: 1800, preview: 140, page: 30, maxPage: 50 } as const;

/** `staffTitle` : nature du fil vue par le personnel ; `short` : libellé d'un choix de fil (administration). */
export const channelLabels: Record<MessageChannel, { title: string; staffTitle: string; short: string; empty: string }> = {
  follower: { title: 'Mon suiveur', staffTitle: 'Échange avec un suiveur', short: 'Suiveur',
    empty: 'Partagez une réussite, une question ou une nouvelle : ce fil ne réunit que vous deux.' },
  teacher: { title: 'Mon professeur', staffTitle: 'Échange avec son professeur référent', short: 'Professeur',
    empty: 'Écrivez à votre professeur : une question, une difficulté, une bonne nouvelle.' },
  reviewer: { title: 'Mon correcteur', staffTitle: 'Échange avec son correcteur', short: 'Correcteur',
    empty: 'Votre correcteur vous répond ici sur vos productions écrites et orales.' },
  team: { title: 'L’équipe LinguaKlar', staffTitle: 'Échange avec l’équipe LinguaKlar', short: 'Équipe',
    empty: 'Une question sur votre compte, votre parcours ou l’application ? L’équipe vous répond ici.' },
};

export const roleNamesOf: Record<ExchangeRole, string> = {
  learner: 'Élève', teacher: 'Professeur', reviewer: 'Correcteur', admin: 'Équipe LinguaKlar', follower: 'Suiveur', account: 'Titulaire',
  staff: 'Équipe',
};
/** Nom affiché d'un suiveur dont le compte a été effacé (messages gardés sans nom, comme « Ancien membre de l'équipe »). */
export const FORMER_FOLLOWER = 'Ancien suiveur';

/** Texte d'un message ou d'une question : 1 à `max` caractères, sans caractère de contrôle (hors saut de ligne et tabulation). */
export function messageProblem(text: string, max: number = messageLimits.max): string | null {
  const trimmed = text.trim();
  if (!trimmed) return 'Écrivez un message avant de l’envoyer.';
  if (trimmed.length > max) return `Le message ne doit pas dépasser ${max.toLocaleString('fr-FR')} caractères.`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(trimmed)) return 'Le message contient un caractère non autorisé.';
  return null;
}

/** Fil désigné : élève, canal et, pour le canal `follower`, le suiveur. */
export interface ThreadRef { learnerId: string; channel: MessageChannel; followerId?: string | null }

/** Clé d'un fil : `<élève>/<canal>`, ou `<élève>/follower/<suiveur>` pour un fil élève–suiveur. */
export const threadKey = (learnerId: string, channel: MessageChannel, followerId?: string | null) =>
  channel === 'follower' && followerId ? `${learnerId}/follower/${followerId}` : `${learnerId}/${channel}`;
/** Clé d'un fil d'après sa vue (`Thread`) ou sa référence : à préférer, elle n'oublie jamais le suiveur. */
export const threadKeyOf = (thread: ThreadRef) => threadKey(thread.learnerId, thread.channel, thread.followerId);
/** Même fil : même élève, même canal et, pour le canal `follower`, même suiveur. */
export const sameThread = (a: ThreadRef, b: ThreadRef) => a.learnerId === b.learnerId && a.channel === b.channel
  && (a.channel !== 'follower' || (a.followerId ?? null) === (b.followerId ?? null));
/** Chemin d'un fil chez Suivi (sans la chaîne de recherche) ; voir `threadQuery` pour `followerId`. */
export const threadPath = (learnerId: string, channel: MessageChannel) =>
  `/messages/threads/${encodeURIComponent(learnerId)}/${channel}`;
/**
 * Paramètres d'un appel de fil : `followerId` pour le canal `follower` (obligatoire), puis les autres (`limit`, `before`).
 * Renvoie « ?… » ou une chaîne vide.
 */
export function threadQuery(ref: ThreadRef, extra: Record<string, string | number | null | undefined> = {}) {
  const params = new URLSearchParams();
  if (ref.channel === 'follower' && ref.followerId) params.set('followerId', ref.followerId);
  for (const [key, value] of Object.entries(extra)) if (value !== null && value !== undefined) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : '';
}
/** Adresse d'un fil dans l'espace (`/espace/messages?fil=<élève>/<canal>[/<suiveur>]`). */
export const threadHref = (learnerId: string, channel: MessageChannel, followerId?: string | null) =>
  `/espace/messages?fil=${encodeURIComponent(threadKey(learnerId, channel, followerId))}`;
/** EVO-144 : conversation « L'équipe LinguaKlar » d'un compte, ouverte par l'administration (`?fil=<compte>/team`). */
export const teamThreadLink = (accountId: string) => `/espace/messages?onglet=personnes&fil=${encodeURIComponent(`${accountId}/team`)}`;
/** EVO-145 : conversation avec un camarade de l'école (`?onglet=personnes&eleve=<id>`). */
export const peerThreadLink = (learnerId: string) => `/espace/messages?onglet=personnes&eleve=${encodeURIComponent(learnerId)}`;
/** EVO-145 : fil de l'école, dans les messages. */
export const SCHOOL_WALL_LINK = '/espace/messages?onglet=ecole';

/**
 * EVO-144 : le titulaire lit sa propre conversation avec l'équipe (interlocuteur absent ou « L'équipe LinguaKlar ») ; vu
 * de son côté, comme un élève, même s'il est professeur, équipe ou suiveur.
 */
export const ownTeamThread = (thread: Pick<Thread, 'channel' | 'counterpart'>) =>
  thread.channel === 'team' && (!thread.counterpart || (thread.counterpart.id === null && thread.counterpart.role === 'admin'));
export function parseThreadKey(value: string | null): ThreadRef | null {
  // Identifiants tels que le service les donne (UUID) ; seul le format « <élève>/<canal>[/<suiveur>] » est vérifié ici.
  const follower = value?.match(/^([^/\s]{1,64})\/follower\/([^/\s]{1,64})$/);
  if (follower) return { learnerId: follower[1], channel: 'follower', followerId: follower[2] };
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
/** Aperçu d'un message dans une liste (comme le serveur) : espaces réduits, 140 caractères au plus, « … » quand il est coupé. */
export function messagePreview(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const chars = [...flat];
  return chars.length <= messageLimits.preview ? flat : `${chars.slice(0, messageLimits.preview - 1).join('').trimEnd()}…`;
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
/** `tests` (EVO-058, administration) : retours des testeurs nouveaux et avis sur les modules à lire (`detail` : feedback, reviews). */
/** `feedback` (EVO-091, administration) : avis des utilisateurs à traiter et contenus mal notés (`detail` : new, lowRated). */
/** `peers` (EVO-100, élève) : messages non lus de ses camarades d'école (lien vers l'onglet « Messages » de l'école). */
/** `school_invitations` (EVO-106, professeur) : invitations d'école en attente de sa réponse (lien vers « Mon école »). */
export type TodoKind = 'contracts' | 'corrections' | 'questions' | 'answers' | 'messages' | 'reports' | 'teacher_requests' | 'tests' | 'feedback'
  | 'peers' | 'school_invitations' | 'school_requests';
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
  teacher_requests: { one: 'demande de suivi', many: 'demandes de suivi' },
  tests: { one: 'retour de testeur', many: 'retours de testeurs' },
  feedback: { one: 'avis à traiter', many: 'avis à traiter' },
  peers: { one: 'message d’un camarade', many: 'messages de camarades' },
  school_invitations: { one: 'invitation d’école', many: 'invitations d’école' },
  // EVO-146 : demandes d'adhésion en attente dans l'école dont l'appelant est le principal.
  school_requests: { one: 'demande d’adhésion', many: 'demandes d’adhésion' },
};
export const unavailableLabels: Record<TodoKind, string> = {
  contracts: 'Contrats', corrections: 'Corrections', questions: 'Questions', answers: 'Réponses', messages: 'Messages', reports: 'Signalements',
  teacher_requests: 'Demandes de suivi', tests: 'Retours des testeurs', feedback: 'Avis des utilisateurs', peers: 'Messages entre élèves',
  school_invitations: 'Invitations d’école', school_requests: 'Demandes d’adhésion',
};

/** Catégories d'avis que l'élève ou le personnel peut masquer (les « À traiter » ne se masquent pas). */
export const notificationCategories: { kind: string; label: string; hint: string }[] = [
  { kind: 'planning', label: 'Planning et pauses', hint: 'Planning mis à jour, pause, reprise, séance rétablie' },
  { kind: 'path', label: 'Parcours', hint: 'Cours ou ressource ajoutés ou retirés ; cours, exercices ou séquence du Ciné-club proposés' },
  { kind: 'contract', label: 'Contrats', hint: 'Proposition acceptée, refusée ou retirée' },
  { kind: 'grading', label: 'Corrections', hint: 'Mission, copie ou répétition orale corrigée, épreuve rouverte' },
  { kind: 'assignment', label: 'Accompagnement', hint: 'Nouveau professeur ou correcteur' },
  { kind: 'report', label: 'Signalements', hint: 'Réponse de l’équipe à un de vos signalements' },
  // Vague 4 (contrat 1.16.0) : suiveurs (EVO-022) et annuaire des professeurs (EVO-023).
  { kind: 'follow', label: 'Suiveurs', hint: 'Nouveau suiveur, suivi arrêté, jalons et synthèse du lundi' },
  { kind: 'directory', label: 'Annuaire des professeurs', hint: 'Demande de suivi acceptée, refusée ou expirée, avis sur un professeur masqué' },
  // Rappels automatiques (EVO-062 et EVO-064, contrat 1.18.0) : créés par le traitement de Suivi, aux heures de Paris.
  { kind: 'reminder', label: 'Rappels', hint: 'Séance du jour, série en jeu, relances, bilans, cartes, élèves en alerte, point du jour' },
  // Avis et notes (EVO-091, contrat 1.31.0) : réponse de l'équipe à un avis, avis traité.
  { kind: 'feedback', label: 'Réponses à vos avis', hint: 'Réponse de l’équipe LinguaKlar, avis traité' },
  // Écoles, vague 2 (EVO-106, contrat 1.36.0) : rattachement des élèves, professeur changé, invitations de professeurs.
  { kind: 'school', label: 'École', hint: 'Publications du fil, demandes d’adhésion, arrivées et départs, nouveau principal, invitations de professeurs' },
  // Classes (EVO-120, lot A) : ajout à une classe, niveau de la classe changé, classe archivée.
  { kind: 'class', label: 'Classes', hint: 'Ajout à une classe ou retrait, niveau de la classe changé, classe archivée' },
  // Lot B (EVO-121) : défis reçus, battus, rappelés et terminés ; EVO-140/141 : quiz LinguaKlar et parties rapides ;
  // EVO-151/154 : défis en direct d'un camarade (reçu, refusé, sans réponse).
  { kind: 'game', label: 'Jeux et défis', hint: 'Défi reçu, défi battu, plus que 24 heures, défi terminé, quiz LinguaKlar du niveau, invitations aux parties rapides, défis en direct d’un camarade' },
  // EVO-137 : rencontres en visio avec le professeur.
  { kind: 'meeting', label: 'Rencontres en visio', hint: 'Proposition, rencontre déplacée ou annulée, compte rendu, rappels la veille et 15 minutes avant ; professeurs : le point du lundi sur les élèves sans rencontre prévue' },
];

/**
 * Avis de l'école (EVO-106, catégorie `school`) : genre → libellé court, affiché au-dessus du titre dans la cloche (omis
 * s'il le répète). Le titre et le texte de l'avis viennent de Suivi ; un genre inconnu de cette version n'a pas de
 * libellé, seulement l'icône de sa catégorie.
 */
export const schoolNoticeLabels: Record<string, string> = {
  school_joined_with_teacher: 'Arrivée dans l’école',
  school_learners_attached: 'Élèves arrivés dans l’école',
  school_referent_changed: 'Changement de professeur dans l’école',
  school_learner_left: 'Élève sorti de l’école',
  school_teacher_invitation: 'Invitation à rejoindre une école',
  school_teacher_invitation_reminder: 'Rappel d’invitation',
  school_teacher_invitation_expired: 'Invitation expirée',
  school_teacher_invitation_accepted: 'Invitation acceptée',
  school_teacher_invitation_declined: 'Invitation refusée',
  school_teacher_invited: 'Professeur invité par un principal',
  school_requests_reminder: 'Demandes d’adhésion en attente',
  // EVO-146 : fil de l'école, adhésions, départs, école suspendue ou fermée, nouveau principal.
  school_post: 'Fil de l’école',
  school_post_hidden: 'Fil de l’école',
  school_request_accepted: 'Demande d’adhésion',
  school_request_refused: 'Demande d’adhésion',
  school_member_joined: 'Arrivée dans l’école',
  school_member_left: 'Départ de l’école',
  school_removed: 'Départ de l’école',
  school_closed: 'École fermée',
  school_suspended: 'École suspendue',
  school_reactivated: 'École rouverte',
  school_principal_changed: 'Nouveau principal',
  school_teacher_invitation_cancelled: 'Invitation retirée',
};
/** Catégorie d'un avis d'après son genre (`planning_updated` → `planning`). */
export const notificationCategory = (kind: string) => kind.split('_')[0];

/** Événement émis par les écrans après une action qui change un compte (cloche relue tout de suite). */
export const attentionChangedEvent = 'linguacap:attention-changed';

export function countLabel(count: number, kind: TodoKind) {
  const label = todoLabels[kind];
  return `${count} ${count > 1 ? label.many : label.one}`;
}
