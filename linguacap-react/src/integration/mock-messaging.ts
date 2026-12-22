/*
 * Simulateur · messagerie complétée (EVO-129), commune aux fils à deux et aux groupes : réactions par émoji (une par
 * personne et par message), suppression d'un message par son auteur et « en train d'écrire » (sans effet : le simulateur
 * n'a qu'un compte à l'écran ; un essai émet le signal par `window.linguacapRealtime.emit({ kind: 'typing', … })`).
 *
 * Chaque module qui tient des messages (mock-exchanges pour les fils, mock-groups pour les groupes) déclare sa source :
 * retrouver un message par son identifiant, dire si le compte peut y écrire, le supprimer.
 *
 * Pièces jointes : réservation sans adresse de stockage (`uploadUrl` null), dépôt par `mockUploadMessageFile` (le
 * fichier est gardé en adresse `data:` dans l'état de l'onglet s'il pèse 1,5 Mo au plus), contrôle du type réel lu dans
 * les premiers octets comme Médias, rattachement à l'envoi (`attachFiles`), adresses de lecture.
 */
import type { Route, UserRec } from './mock-api';
import { conflict, extensionState, forbidden, HttpError, invalid, notFound, now, userById, UUID } from './mock-api';
import type { AttachmentKind, MessageAttachment, MessageReaction } from './exchanges';
import { attachmentLimits } from './exchanges';

/** Message retrouvé pour un compte : `null` si la conversation lui est fermée (404). */
export interface MessageHandle {
  authorId: string;
  deleted: boolean;
  hidden: boolean;
  /** Le compte peut écrire dans la conversation (réagir, répondre). */
  canWrite: boolean;
  /** Supprime le message (texte vidé, pièces jointes retirées). */
  remove: () => void;
}
type Source = (id: string, actor: UserRec) => MessageHandle | null;
const sources: Source[] = [];
export function registerMessageSource(source: Source) { sources.push(source); }

/**
 * EVO-145 : message masqué par la modération (mock-reports) ; la source qui le tient prévient son auteur, comme
 * `MessageNotices.hidden` de Suivi (avis sans le texte du message, jamais à qui masque).
 */
type HiddenListener = (id: string, actorId: string) => void;
const hiddenListeners: HiddenListener[] = [];
export function onMessageHidden(listener: HiddenListener) { hiddenListeners.push(listener); }
export function messageHidden(id: string, actorId: string) { for (const listener of hiddenListeners) listener(id, actorId); }
/** Genre et titre de l'avis à l'auteur (catégorie « Compte », non masquable). */
export const HIDDEN_NOTICE = { kind: 'account_message_hidden', title: 'Votre message a été masqué' } as const;

interface ReactionRecord { messageId: string; userId: string; emoji: string; at: string }
interface FileRecord {
  id: string; ownerId: string; name: string; mimeType: string; size: number; kind: AttachmentKind;
  status: 'pending' | 'available' | 'rejected' | 'removed'; ref: string | null; dataUrl: string | null; head: number[] | null;
}
interface MessagingData { reactions: ReactionRecord[]; files?: FileRecord[] }
const data = () => extensionState<MessagingData>('messaging', () => ({ reactions: [], files: [] }));
const files = () => { const store = data(); store.files ??= []; return store.files; };

const KINDS: Record<string, AttachmentKind> = {
  'image/jpeg': 'image', 'image/png': 'image', 'image/webp': 'image', 'image/gif': 'image', 'application/pdf': 'pdf',
  'audio/mpeg': 'audio', 'audio/wav': 'audio', 'audio/ogg': 'audio', 'audio/mp4': 'audio', 'audio/webm': 'audio', 'text/plain': 'document',
  'application/msword': 'document', 'application/vnd.ms-excel': 'document', 'application/vnd.ms-powerpoint': 'document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'document',
  'application/vnd.oasis.opendocument.text': 'document', 'application/vnd.oasis.opendocument.spreadsheet': 'document',
  'application/vnd.oasis.opendocument.presentation': 'document',
};
const TYPES_TEXT = 'Formats acceptés : images (JPEG, PNG, WebP, GIF), PDF, sons (MP3, WAV, OGG, M4A), documents Word, Excel, PowerPoint, OpenDocument et texte.';

/** Dépôt simulé d'une pièce jointe réservée (lit le fichier : premiers octets, et son contenu s'il est petit). */
export async function mockUploadMessageFile(id: string, file: Blob): Promise<void> {
  const record = files().find((item) => item.id === id);
  if (!record) return;
  const head = [...new Uint8Array(await file.slice(0, 64).arrayBuffer())];
  const dataUrl = file.size <= 1_500_000 ? await new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  }) : null;
  record.head = head;
  record.dataUrl = dataUrl ? dataUrl.replace(/^data:[^;,]*/, `data:${record.mimeType}`) : null;
}

/** Type réel lu dans les premiers octets, comme Médias (familles : images, PDF, sons, archives Office, OLE, texte). */
function detect(head: number[]): string | null {
  const starts = (...bytes: number[]) => bytes.every((value, index) => head[index] === value);
  const ascii = String.fromCharCode(...head);
  if (starts(0xFF, 0xD8, 0xFF)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4E, 0x47)) return 'image/png';
  if (ascii.startsWith('GIF8')) return 'image/gif';
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return 'image/webp';
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WAVE') return 'audio/wav';
  if (ascii.startsWith('%PDF-')) return 'application/pdf';
  if (ascii.startsWith('ID3') || head[0] === 0xFF && (head[1] & 0xE0) === 0xE0) return 'audio/mpeg';
  if (ascii.startsWith('OggS')) return 'audio/ogg';
  if (ascii.slice(4, 8) === 'ftyp') return 'audio/mp4';
  if (starts(0x50, 0x4B, 0x03, 0x04)) return 'zip';
  if (starts(0xD0, 0xCF, 0x11, 0xE0)) return 'ole';
  return head.length && head.every((value) => value === 9 || value === 10 || value === 13 || value >= 32) ? 'text/plain' : null;
}
function matches(mimeType: string, detected: string | null) {
  if (mimeType === detected) return true;
  if (detected === 'zip') return mimeType.includes('openxmlformats') || mimeType.includes('opendocument');
  if (detected === 'ole') return ['application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint'].includes(mimeType);
  return false;
}
const attachmentOf = (record: FileRecord): MessageAttachment => ({ id: record.id, name: record.name, mimeType: record.mimeType,
  size: record.size, kind: record.kind });

/** Rattache les fichiers prêts de l'auteur à un message (ref : son identifiant d'envoi), comme Médias. */
export function attachFiles(actor: UserRec, ids: unknown, ref: string): MessageAttachment[] {
  if (ids === undefined || ids === null) return [];
  if (!Array.isArray(ids) || ids.length > attachmentLimits.perMessage || !ids.every((id) => typeof id === 'string' && uuid.test(id))) {
    throw invalid('Un message porte 5 pièces jointes au plus.');
  }
  return [...new Set(ids as string[])].map((id) => {
    const record = files().find((item) => item.id === id && item.ownerId === actor.id);
    if (!record) throw notFound('Fichier introuvable.');
    if (record.status !== 'available') throw conflict('Un fichier joint n’est plus disponible : retirez-le puis recommencez.');
    if (record.ref && record.ref !== ref) throw conflict('Ce fichier est déjà joint à un autre message.');
    record.ref = ref;
    return attachmentOf(record);
  });
}
/** Fichiers retirés avec leur message. */
export function removeFiles(attachments: readonly MessageAttachment[] | undefined) {
  for (const attachment of attachments ?? []) {
    const record = files().find((item) => item.id === attachment.id);
    if (record) { record.status = 'removed'; record.dataUrl = null; }
  }
}
/** Une image grise d'un pixel, quand le fichier simulé n'a pas été gardé (trop lourd, onglet rouvert). */
const PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAIAAAMzMzAAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';

const TEAM = 'L’équipe LinguaKlar';
const short = (name: string) => {
  const words = name.trim().split(/\s+/);
  return words.length > 1 ? `${words[0]} ${words.at(-1)?.[0]?.toUpperCase()}.` : name;
};

/** Réactions d'un message vues par `actor` (comme Suivi : un élève lit les autres élèves « Prénom N. », l'administration « L'équipe »). */
export function reactionsOf(messageId: string, actor: UserRec): MessageReaction[] {
  const learnerViewer = actor.role === 'learner' || (actor.role as string) === 'follower';
  const groups = new Map<string, ReactionRecord[]>();
  for (const reaction of data().reactions.filter((item) => item.messageId === messageId).sort((a, b) => a.at.localeCompare(b.at))) {
    groups.set(reaction.emoji, [...(groups.get(reaction.emoji) ?? []), reaction]);
  }
  return [...groups].map(([emoji, list]) => ({
    emoji, count: list.length, mine: list.some((item) => item.userId === actor.id),
    people: list.filter((item) => item.userId !== actor.id).slice(0, 12).map((item) => {
      const user = userById(item.userId);
      if (!user) return 'Compte supprimé';
      if (learnerViewer && user.role === 'admin') return TEAM;
      return learnerViewer && user.role === 'learner' ? short(user.displayName) : user.displayName;
    }),
  }));
}
export function dropReactions(messageId: string) {
  const store = data();
  store.reactions = store.reactions.filter((item) => item.messageId !== messageId);
}

function find(id: string, actor: UserRec): MessageHandle {
  for (const source of sources) {
    const found = source(id, actor);
    if (found) return found;
  }
  throw notFound('Ce message est introuvable.');
}

/** Un seul émoji (composé admis), comme Suivi. */
function emojiOf(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !value || value.length > 16 || !/\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(value)
    || /[\p{L}\p{N}\s]/u.test(value.replace(/[#*0-9]️?⃣/gu, ''))) {
    throw invalid('Choisissez un émoji pour réagir.');
  }
  return value;
}

const uuid = /^[0-9a-fA-F-]{36}$/;

export const routes: Route[] = [
  // Pièces jointes (EVO-129)
  ['POST', /^\/messages\/attachments$/, ({ actor, body }) => {
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType : '';
    const size = typeof body.size === 'number' ? body.size : 0;
    if (!KINDS[mimeType]) throw invalid(TYPES_TEXT);
    if (size <= 0) throw invalid('Le fichier annoncé est vide.');
    if (size > attachmentLimits.maxBytes) throw invalid('Un fichier joint pèse 10 Mo au plus.');
    const name = (typeof body.fileName === 'string' ? body.fileName : '').split(/[\\/]/).pop()?.trim().slice(0, 120) || 'Fichier joint';
    const record: FileRecord = { id: crypto.randomUUID(), ownerId: actor.id, name, mimeType, size, kind: KINDS[mimeType], status: 'pending',
      ref: null, dataUrl: null, head: null };
    files().push(record);
    return { status: 201, body: { id: record.id, uploadUrl: null, maxBytes: attachmentLimits.maxBytes, mimeType, expiresAt: null } };
  }],
  ['POST', new RegExp(`^/messages/attachments/${UUID}/finalize$`), ({ actor, params }) => {
    const record = files().find((item) => item.id === params[0] && item.ownerId === actor.id);
    if (!record) throw notFound('Fichier introuvable.');
    if (record.status === 'available') return attachmentOf(record);
    if (record.status !== 'pending' || !record.head) throw conflict('Le fichier n’a pas été reçu en entier : relancez l’envoi.');
    if (!matches(record.mimeType, detect(record.head))) {
      record.status = 'rejected';
      throw new HttpError(422, 'UNPROCESSABLE', 'Le contenu du fichier ne correspond pas à son type : choisissez un autre fichier.');
    }
    record.status = 'available';
    return attachmentOf(record);
  }],
  ['POST', /^\/messages\/attachments\/links$/, ({ body }) => {
    const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string') : [];
    // Le simulateur ne vérifie pas la conversation : il ne sert que des fichiers rattachés à un message.
    return { links: files().filter((item) => ids.includes(item.id) && item.status === 'available' && item.ref)
      .map((item) => ({ id: item.id, url: item.dataUrl ?? PLACEHOLDER, expiresAt: new Date(Date.now() + 300_000).toISOString() })) };
  }],
  ['POST', /^\/messages\/typing$/, ({ body }) => {
    const groupId = body.groupId;
    if (typeof groupId === 'string') {
      if (!uuid.test(groupId)) throw invalid('Groupe invalide.');
      return undefined;
    }
    // EVO-145 : conversation entre élèves de l'école (signal `peer:<appelant>` chez le camarade).
    if (body.peerId !== undefined) {
      if (typeof body.peerId !== 'string' || !uuid.test(body.peerId)) throw invalid('Camarade invalide.');
      return undefined;
    }
    if (typeof body.learnerId !== 'string' || !uuid.test(body.learnerId)) throw invalid('Sélectionnez un élève avec un identifiant valide.');
    if (!['teacher', 'reviewer', 'team', 'follower'].includes(String(body.channel))) {
      throw invalid('Canal inconnu : choisissez teacher, reviewer, team ou follower.');
    }
    return undefined;
  }],
  ['PUT', new RegExp(`^/messages/${UUID}/reaction$`), ({ actor, params, body }) => {
    const emoji = emojiOf(body.emoji ?? null);
    const message = find(params[0], actor);
    if (message.deleted || message.hidden) throw notFound('Ce message est introuvable.');
    if (!message.canWrite) throw forbidden('Vous ne pouvez pas écrire dans cette conversation.');
    const store = data();
    store.reactions = store.reactions.filter((item) => !(item.messageId === params[0] && item.userId === actor.id));
    if (emoji) store.reactions.push({ messageId: params[0], userId: actor.id, emoji, at: now() });
    return { messageId: params[0], reactions: reactionsOf(params[0], actor) };
  }],
  ['POST', new RegExp(`^/messages/${UUID}/delete$`), ({ actor, params }) => {
    const message = find(params[0], actor);
    if (message.authorId !== actor.id) throw notFound('Ce message est introuvable.');
    if (!message.deleted) {
      message.remove();
      dropReactions(params[0]);
    }
    return { id: params[0], deleted: true };
  }],
];
