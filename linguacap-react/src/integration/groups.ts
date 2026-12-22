/*
 * Contrat JSON des groupes de discussion (EVO-129, contrat 1.38.0, service Suivi). Modèle générique, réutilisé par les
 * classes (EVO-120) : un groupe a un type (`group` libre, `school` d'une école, `class` d'une classe), un nom, une image
 * facultative, une référence facultative (école, classe) et des membres avec un rôle (`owner`, `admin`, `member`).
 *
 * Routes :
 * - GET /groups → `GroupList` ; GET /groups/contacts → `GroupContactList` (à qui l'on peut déjà écrire) ;
 *   POST /groups `GroupCreateRequest` → 201 `GroupDetail` ; GET /groups/{id} → `GroupDetail` ;
 *   PUT /groups/{id} `{ name }` ; PUT /groups/{id}/photo `{ photoId | null }` ; POST /groups/{id}/members `{ memberIds }` ;
 *   PUT /groups/{id}/members/{memberId} `{ role }` ; POST /groups/{id}/members/{memberId}/remove `{}` → `GroupDetail` ;
 *   POST /groups/{id}/leave `{}` → `{ left }`.
 * - GET /groups/{id}/messages?before=&limit= → `GroupPage` ; POST /groups/{id}/messages `{ text, clientId, replyTo? }` →
 *   201 `GroupMessage` (200 au rejeu) ; POST /groups/{id}/read `{ upTo }` → `{ unread }`.
 * - Réactions, suppression, « en train d'écrire » : routes communes des messages (exchanges.ts), `{ groupId }` pour le
 *   signal `typing` (conversation `group:<id>`).
 * Temps réel : signal `groups` aux membres. Les non-lus des groupes comptent dans « Messages non lus » de la cloche.
 */
import type { MessageAttachment, MessageReaction, ReplyPreview } from './exchanges';

export type GroupKind = 'group' | 'school' | 'class';
export type GroupRole = 'owner' | 'admin' | 'member';
export type GroupEvent = 'created' | 'added' | 'removed' | 'left' | 'renamed' | 'role' | 'photo' | 'closed';

export interface GroupContact {
  id: string; name: string; photoUrl: string | null; role: 'learner' | 'teacher' | 'staff';
  relation: 'teacher' | 'reviewer' | 'learner' | 'reviewed' | 'school'; schoolId: string | null;
}
export interface GroupLastMessage {
  id: string; kind: 'text' | 'event'; event: GroupEvent | null; authorName: string | null; subjectName: string | null;
  preview: string; sentAt: string; mine: boolean;
}
export interface GroupSummary {
  id: string; kind: GroupKind; name: string; photoUrl: string | null; refId: string | null; managed: boolean; closed: boolean;
  role: GroupRole; memberCount: number; lastMessage: GroupLastMessage | null; unread: number; createdAt: string;
}
export interface GroupMember {
  id: string; name: string; photoUrl: string | null; role: GroupRole; accountRole: string | null; me: boolean; joinedAt: string;
}
export interface GroupDetail {
  group: GroupSummary; members: GroupMember[]; canManage: boolean; canChangeRoles: boolean; canWrite: boolean;
  readOnlyReason: string | null;
}
export interface GroupMessage {
  id: string; kind: 'text' | 'event'; event: GroupEvent | null; authorId: string | null; authorName: string | null;
  authorRole: string | null; subjectId: string | null; subjectName: string | null; text: string; sentAt: string; mine: boolean;
  hidden: boolean; deleted: boolean; replyTo: ReplyPreview | null; reactions: MessageReaction[]; readBy: number; readers: string[];
  /** Pièces jointes (absent d'un service antérieur : aucune). */
  attachments?: MessageAttachment[];
}
export interface GroupPage { group: GroupSummary; messages: GroupMessage[]; nextBefore: string | null }
export interface GroupList { groups: GroupSummary[] }
export interface GroupCreateRequest { kind?: 'group' | 'school'; name: string; refId?: string; memberIds: string[]; clientId: string }

export const groupLimits = { name: 80, members: 60, added: 59 } as const;

export const groupRoleLabels: Record<GroupRole, string> = {
  owner: 'Propriétaire', admin: 'Administrateur du groupe', member: 'Membre',
};
export const groupKindLabels: Record<GroupKind, string> = {
  group: 'Groupe', school: 'Groupe de l’école', class: 'Groupe de la classe',
};
export const contactRelationLabels: Record<GroupContact['relation'], string> = {
  teacher: 'Votre professeur', reviewer: 'Votre correcteur', learner: 'Votre élève', reviewed: 'Élève que vous corrigez',
  school: 'Votre école',
};

/** Adresse d'un groupe dans l'espace. */
export const groupHref = (id: string) => `/espace/messages?groupe=${encodeURIComponent(id)}`;
/** Conversation d'un groupe dans les signaux « en train d'écrire ». */
export const groupConversation = (id: string) => `group:${id}`;

/** Nom d'un groupe : 1 à 80 caractères. */
export function groupNameProblem(value: string): string | null {
  const name = value.trim();
  if (!name) return 'Donnez un nom au groupe.';
  if ([...name].length > groupLimits.name) return 'Le nom du groupe ne doit pas dépasser 80 caractères.';
  return null;
}

/**
 * Texte d'un événement du groupe (« Nora a quitté le groupe ») : `actor` est l'auteur (null : changement venu de la
 * classe ou de l'école), `subject` le membre concerné ; « Vous » quand c'est l'appelant.
 */
export function groupEventText(message: Pick<GroupMessage, 'event' | 'authorName' | 'subjectName' | 'text' | 'mine' | 'subjectId'>,
  selfId: string | null): string {
  const actor = message.authorName;
  const me = message.mine;
  const subjectIsMe = Boolean(selfId && message.subjectId === selfId);
  const subject = subjectIsMe ? 'vous' : message.subjectName ?? 'Compte supprimé';
  const Subject = subjectIsMe ? 'Vous' : subject;
  switch (message.event) {
    case 'created':
      return me ? `Vous avez créé le groupe « ${message.text} »` : actor ? `${actor} a créé le groupe « ${message.text} »`
        : `Groupe « ${message.text} » créé`;
    case 'added':
      if (me) return `Vous avez ajouté ${subject}`;
      if (!actor) return subjectIsMe ? 'Vous avez rejoint le groupe' : `${subject} a rejoint le groupe`;
      return subjectIsMe ? `${actor} vous a ajouté au groupe` : `${actor} a ajouté ${subject}`;
    case 'removed':
      if (me) return `Vous avez retiré ${subject}`;
      if (!actor) return subjectIsMe ? 'Vous ne faites plus partie du groupe' : `${subject} ne fait plus partie du groupe`;
      return subjectIsMe ? `${actor} vous a retiré du groupe` : `${actor} a retiré ${subject}`;
    case 'left':
      return subjectIsMe ? 'Vous avez quitté le groupe' : `${subject} a quitté le groupe`;
    case 'renamed':
      return me ? `Vous avez renommé le groupe « ${message.text} »` : actor ? `${actor} a renommé le groupe « ${message.text} »`
        : `Le groupe s’appelle désormais « ${message.text} »`;
    case 'role':
      if (message.text === 'owner') return subjectIsMe ? 'Vous êtes désormais propriétaire du groupe' : `${Subject} est désormais propriétaire du groupe`;
      if (message.text === 'admin') return subjectIsMe ? 'Vous êtes désormais administrateur du groupe' : `${Subject} est désormais administrateur du groupe`;
      return subjectIsMe ? 'Vous n’êtes plus administrateur du groupe' : `${Subject} n’est plus administrateur du groupe`;
    case 'photo':
      if (message.text === 'removed') return me ? 'Vous avez retiré l’image du groupe' : `${actor ?? 'Quelqu’un'} a retiré l’image du groupe`;
      return me ? 'Vous avez changé l’image du groupe' : `${actor ?? 'Quelqu’un'} a changé l’image du groupe`;
    case 'closed':
      return 'Ce groupe est fermé';
    default:
      return '';
  }
}

/** Aperçu du dernier message d'un groupe dans la liste. */
export function groupPreview(last: GroupLastMessage | null, selfId: string | null): string {
  if (!last) return 'Aucun message pour le moment';
  if (last.kind === 'event') {
    return groupEventText({ event: last.event, authorName: last.authorName, subjectName: last.subjectName, text: last.preview,
      mine: last.mine, subjectId: null }, selfId);
  }
  return `${last.mine ? 'Vous' : last.authorName ?? 'Compte supprimé'} : ${last.preview}`;
}
