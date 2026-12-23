/*
 * Simulateur · groupes de discussion (EVO-129), aux formes de groups.ts : contacts (à qui l'on peut déjà écrire), création,
 * membres et rôles, départ, messages et événements, accusés de lecture, réactions et suppression (mock-messaging),
 * signalement d'un message de groupe (mock-reports). Données dans `extensionState('groups')`, recopiées avec l'état.
 *
 * Données d'exemple : « Groupe du jeudi » de Marie Weber (`?as=professeur`) avec Léa Durand (`?as=eleve-suivi`) et Nora
 * Lefèvre (`?as=eleve-parcours`) : création, trois messages, tout est lu.
 * Règles comme Suivi : professeur → ses élèves et les membres de son école ; élève → son professeur, son correcteur, les
 * professeurs de son école et ses camarades si l'école ouvre les messages entre élèves ; jamais l'administration ni un
 * suiveur ; les moins de 15 ans comme les autres.
 */
import type { Context, Route, UserRec } from './mock-api';
import { conflict, extensionState, forbidden, IDS, invalid, newId, notFound, now, state, userById, UUID } from './mock-api';
import type { GroupContact, GroupDetail, GroupEvent, GroupKind, GroupMember, GroupMessage, GroupRole, GroupSummary } from './groups';
import { groupLimits } from './groups';
import type { MessageAttachment, NotificationSummary } from './exchanges';
import { messageLimits, messagePreview } from './exchanges';
import { activeMembers, activeSchoolOf, memberName, schoolData } from './mock-school-data';
import { attachFiles, dropReactions, HIDDEN_NOTICE, onMessageHidden, reactionsOf, registerMessageSource, removeFiles } from './mock-messaging';
import { createSchoolReport } from './mock-reports';
import { notify } from './mock-exchanges';
import { mockAvailablePhoto } from './mock-profile';

type Json = Record<string, unknown>;
interface GroupRec {
  id: string; kind: GroupKind; name: string; photoUrl: string | null; refId: string | null; managed: boolean; closedAt: string | null;
  createdBy: string | null; createdAt: string; clientId: string | null;
}
interface MemberRec { groupId: string; memberId: string; role: GroupRole; joinedAt: string; readUntil: string | null }
interface MessageRec {
  id: string; groupId: string; authorId: string | null; kind: 'text' | 'event'; event: GroupEvent | null; subjectId: string | null;
  text: string; replyToId: string | null; clientId: string | null; sentAt: string; deletedAt: string | null;
  attachments?: MessageAttachment[];
}
interface GroupData { groups: GroupRec[]; members: MemberRec[]; messages: MessageRec[] }

const TEAM = 'L’équipe LinguaKlar';
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-fA-F-]{36}$/.test(value);
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const hiddenIds = () => (state().extensions?.reports as { hidden?: Record<string, unknown> } | undefined)?.hidden ?? {};
const roleOf = (user: UserRec | undefined) => (user?.role as string | undefined) ?? null;

const data = () => extensionState<GroupData>('groups', seed);

function seed(): GroupData {
  const store: GroupData = { groups: [], members: [], messages: [] };
  const id = '00000000-0000-4000-8000-0000000a0001';
  const created = minutesAgo(60 * 26);
  store.groups.push({ id, kind: 'group', name: 'Groupe du jeudi', photoUrl: null, refId: null, managed: false, closedAt: null,
    createdBy: IDS.weber, createdAt: created, clientId: null });
  const join = (memberId: string, role: GroupRole, readUntil: string | null) => store.members.push({ groupId: id, memberId, role, joinedAt: created, readUntil });
  const message = (authorId: string, text: string, sentAt: string) => {
    const record: MessageRec = { id: newId(), groupId: id, authorId, kind: 'text', event: null, subjectId: null, text, replyToId: null,
      clientId: null, sentAt, deletedAt: null };
    store.messages.push(record);
    return record;
  };
  store.messages.push({ id: newId(), groupId: id, authorId: IDS.weber, kind: 'event', event: 'created', subjectId: null, text: 'Groupe du jeudi',
    replyToId: null, clientId: null, sentAt: created, deletedAt: null });
  const hello = message(IDS.weber, 'Bonjour à toutes les deux ! Ce groupe sert à préparer notre séance du jeudi : posez vos questions ici.', minutesAgo(60 * 25));
  const answer = message(IDS.parcours, 'Merci ! Est-ce qu’on révise le parfait jeudi ?', minutesAgo(60 * 24));
  const last = message(IDS.weber, 'Oui : le parfait avec haben et sein. Pensez à relire la fiche du module 4.', minutesAgo(90));
  // Tout est lu au départ : les cloches des comptes d'exemple restent celles des autres essais.
  join(IDS.weber, 'owner', last.sentAt);
  join(IDS.suivi, 'member', last.sentAt);
  join(IDS.parcours, 'member', last.sentAt);
  void hello;
  void answer;
  return store;
}

// ---------------------------------------------------------------------------------------------------------------------
// Personnes et contacts
// ---------------------------------------------------------------------------------------------------------------------

interface PersonInfo { name: string; photoUrl: string | null; role: string | null }
function personOf(id: string): PersonInfo | null {
  const user = userById(id);
  if (user) return { name: user.displayName, photoUrl: (user as { photoUrl?: string | null }).photoUrl ?? null, role: roleOf(user) };
  for (const school of schoolData().schools) {
    const member = school.members.find((item) => item.profileId === id);
    if (member) return { name: memberName(member), photoUrl: null, role: member.role === 'learner' ? 'learner' : 'teacher' };
  }
  return null;
}
const shortName = (name: string) => {
  const words = name.trim().split(/\s+/);
  return words.length > 1 ? `${words[0]} ${words.at(-1)?.[0]?.toUpperCase()}.` : name;
};
/** Nom pour l'appelant : un élève lit les autres élèves « Prénom N. », l'administration « L'équipe ». */
function nameFor(actor: UserRec, id: string | null) {
  if (!id) return null;
  const person = personOf(id);
  if (!person) return 'Compte supprimé';
  if (actor.role === 'learner' && person.role === 'admin') return TEAM;
  return actor.role === 'learner' && person.role === 'learner' && id !== actor.id ? shortName(person.name) : person.name;
}

function contactsOf(actor: UserRec): GroupContact[] {
  const found = new Map<string, GroupContact>();
  const add = (id: string, relation: GroupContact['relation'], schoolId: string | null = null) => {
    if (id === actor.id || found.has(id)) return;
    const person = personOf(id);
    if (!person) return;
    const role = person.role === 'learner' ? 'learner' : person.role === 'staff' ? 'staff' : 'teacher';
    found.set(id, { id, name: actor.role === 'learner' && role === 'learner' ? shortName(person.name) : person.name, photoUrl: person.photoUrl,
      role, relation, schoolId });
  };
  if (actor.role === 'admin' || roleOf(actor) === 'follower') return [];
  if (actor.role === 'learner') {
    if (actor.teacherId) add(actor.teacherId, 'teacher');
    else if (actor.reviewerId) add(actor.reviewerId, 'reviewer');
  } else {
    for (const user of state().users) {
      if (user.role !== 'learner') continue;
      if (actor.role === 'teacher' && user.teacherId === actor.id) add(user.id, 'learner');
      else if (user.reviewerId === actor.id && !user.teacherId) add(user.id, 'reviewed');
    }
  }
  const mine = activeSchoolOf(actor.id);
  if (mine && mine.school.status === 'active') {
    for (const member of activeMembers(mine.school)) {
      if (mine.member.role === 'learner' && member.role === 'learner' && !mine.school.settings.peerMessages) continue;
      add(member.profileId, 'school', mine.school.id);
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

// ---------------------------------------------------------------------------------------------------------------------
// Groupes
// ---------------------------------------------------------------------------------------------------------------------

const membersOf = (groupId: string) => data().members.filter((member) => member.groupId === groupId)
  .sort((a, b) => ({ owner: 0, admin: 1, member: 2 }[a.role] - { owner: 0, admin: 1, member: 2 }[b.role]) || a.joinedAt.localeCompare(b.joinedAt));
const messagesOf = (groupId: string) => data().messages.filter((message) => message.groupId === groupId)
  .sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));

function context(actor: UserRec, groupId: string) {
  const group = data().groups.find((item) => item.id === groupId);
  const me = group ? data().members.find((member) => member.groupId === groupId && member.memberId === actor.id) : undefined;
  if (!group || !me) throw notFound('Groupe introuvable.');
  return { group, me };
}
function managed(actor: UserRec, groupId: string) {
  const target = context(actor, groupId);
  if (target.group.managed) throw conflict('Ce groupe suit sa classe ou son école : ses membres et son nom se règlent avec elle.');
  if (target.group.closedAt) throw conflict('Ce groupe est fermé : ses messages restent consultables.');
  if (target.me.role === 'member') throw forbidden('Seuls le propriétaire et les administrateurs du groupe peuvent faire cela.');
  return target;
}
function unreadOf(group: GroupRec, me: MemberRec) {
  const from = me.readUntil && me.readUntil > me.joinedAt ? me.readUntil : me.joinedAt;
  return messagesOf(group.id).filter((message) => message.kind === 'text' && message.authorId !== me.memberId && !message.deletedAt
    && !hiddenIds()[message.id] && message.sentAt > from).length;
}
function writeRefusal(actor: UserRec, group: GroupRec): string | null {
  if (group.closedAt) return 'Ce groupe est fermé : ses messages restent consultables.';
  if (group.managed) return null;
  const owner = membersOf(group.id).find((member) => member.role === 'owner');
  if (!owner || owner.memberId === actor.id) return null;
  return contactsOf(actor).some((contact) => contact.id === owner.memberId) ? null
    : 'Vous ne pouvez plus écrire dans ce groupe : vous n’êtes plus en lien avec son propriétaire.';
}
function event(groupId: string, authorId: string | null, kind: GroupEvent, subjectId: string | null, text = '') {
  data().messages.push({ id: newId(), groupId, authorId, kind: 'event', event: kind, subjectId, text, replyToId: null, clientId: null,
    sentAt: now(), deletedAt: null });
}

function summary(actor: UserRec, group: GroupRec): GroupSummary {
  const me = data().members.find((member) => member.groupId === group.id && member.memberId === actor.id) as MemberRec;
  const last = messagesOf(group.id).at(-1);
  const hidden = last ? Boolean(hiddenIds()[last.id]) : false;
  return {
    id: group.id, kind: group.kind, name: group.name, photoUrl: group.photoUrl, refId: group.refId, managed: group.managed,
    closed: Boolean(group.closedAt), role: me.role, memberCount: membersOf(group.id).length, unread: unreadOf(group, me), createdAt: group.createdAt,
    lastMessage: last ? {
      id: last.id, kind: last.kind, event: last.event, authorName: nameFor(actor, last.authorId), subjectName: nameFor(actor, last.subjectId),
      preview: last.kind === 'event' ? last.text : last.deletedAt ? 'Message supprimé' : hidden ? 'Message masqué par la modération.'
        : !last.text && last.attachments?.length ? 'Pièce jointe' : messagePreview(last.text),
      sentAt: last.sentAt, mine: last.authorId === actor.id,
    } : null,
  };
}
function detail(actor: UserRec, groupId: string): GroupDetail {
  const { group, me } = context(actor, groupId);
  const refusal = writeRefusal(actor, group);
  const members: GroupMember[] = membersOf(groupId).map((member) => {
    const person = personOf(member.memberId);
    return { id: member.memberId, name: nameFor(actor, member.memberId) ?? 'Compte supprimé', photoUrl: person?.photoUrl ?? null, role: member.role,
      accountRole: person?.role ?? null, me: member.memberId === actor.id, joinedAt: member.joinedAt };
  });
  const manage = me.role !== 'member' && !group.managed && !group.closedAt;
  return { group: summary(actor, group), members, canManage: manage, canChangeRoles: manage && me.role === 'owner', canWrite: !refusal,
    readOnlyReason: refusal };
}
function messageView(actor: UserRec, message: MessageRec, all: MessageRec[]): GroupMessage {
  const hidden = Boolean(hiddenIds()[message.id]);
  const cited = message.replyToId ? all.find((item) => item.id === message.replyToId) : undefined;
  const mine = message.authorId === actor.id;
  const readers = mine && message.kind === 'text'
    ? membersOf(message.groupId).filter((member) => member.memberId !== actor.id && member.readUntil && member.readUntil >= message.sentAt) : [];
  return {
    id: message.id, kind: message.kind, event: message.event, authorId: message.authorId, authorName: nameFor(actor, message.authorId),
    authorRole: message.authorId ? personOf(message.authorId)?.role ?? null : null, subjectId: message.subjectId,
    subjectName: nameFor(actor, message.subjectId), text: message.deletedAt ? '' : hidden && actor.role !== 'admin' ? 'Message masqué par la modération.' : message.text,
    sentAt: message.sentAt, mine, hidden, deleted: Boolean(message.deletedAt),
    replyTo: message.replyToId ? (!cited || cited.deletedAt ? { id: message.replyToId, authorName: null, preview: '', deleted: true }
      : { id: cited.id, authorName: nameFor(actor, cited.authorId), deleted: false,
        preview: (hiddenIds()[cited.id] ? 'Message masqué par la modération.' : cited.text).replace(/\s+/g, ' ').slice(0, 140) }) : null,
    reactions: message.kind === 'text' && !message.deletedAt ? reactionsOf(message.id, actor) : [],
    readBy: readers.length, readers: readers.slice(0, 12).map((member) => nameFor(actor, member.memberId) ?? 'Compte supprimé'),
    attachments: message.deletedAt || hidden ? [] : message.attachments ?? [],
  };
}

function ids(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length) throw invalid('Choisissez au moins une personne.');
  if (!value.every(isUuid)) throw invalid('Membre invalide.');
  return [...new Set(value as string[])];
}
function nameOf(value: unknown) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!name || [...name].length > groupLimits.name) throw invalid('Le nom du groupe doit contenir entre 1 et 80 caractères.');
  return name;
}

function create(actor: UserRec, body: Json) {
  if (actor.role === 'admin') throw forbidden('L’administration ne crée pas de groupe : elle lit les messages qui lui sont signalés.');
  if (roleOf(actor) === 'follower') throw forbidden('Un suiveur ne crée pas de groupe.');
  const kind = (body.kind ?? 'group') as string;
  if (kind === 'class') throw invalid('Les groupes de classe se créent avec la classe.');
  if (kind !== 'group' && kind !== 'school') throw invalid('Type de groupe inconnu : group, school ou class.');
  const name = nameOf(body.name);
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) manquant ou invalide.');
  const replay = data().groups.find((group) => group.createdBy === actor.id && group.clientId === body.clientId);
  if (replay) return { status: 201, body: detail(actor, replay.id) };
  const wanted = ids(body.memberIds).filter((id) => id !== actor.id);
  if (!wanted.length) throw invalid('Choisissez au moins une personne.');
  if (wanted.length > groupLimits.added) throw conflict('Un groupe compte au plus 60 membres.');
  let refId: string | null = null;
  if (kind === 'school') {
    const mine = activeSchoolOf(actor.id);
    if (!mine || mine.member.role === 'learner') throw forbidden('Seuls le principal et les professeurs de l’école créent un groupe de l’école.');
    refId = mine.school.id;
    const members = new Set(activeMembers(mine.school).map((member) => member.profileId));
    if (!wanted.every((id) => members.has(id))) throw forbidden('Seuls les membres de l’école peuvent rejoindre ce groupe.');
  } else {
    const allowed = new Set(contactsOf(actor).map((contact) => contact.id));
    if (!wanted.every((id) => allowed.has(id))) throw forbidden('Vous ne pouvez ajouter que des personnes à qui vous pouvez déjà écrire.');
  }
  const at = now();
  const group: GroupRec = { id: newId(), kind: kind as GroupKind, name, photoUrl: null, refId, managed: false, closedAt: null, createdBy: actor.id,
    createdAt: at, clientId: body.clientId };
  data().groups.push(group);
  data().members.push({ groupId: group.id, memberId: actor.id, role: 'owner', joinedAt: at, readUntil: null });
  for (const id of wanted) data().members.push({ groupId: group.id, memberId: id, role: 'member', joinedAt: at, readUntil: null });
  event(group.id, actor.id, 'created', null, name);
  tellAdded(group, actor, wanted);
  return { status: 201, body: detail(actor, group.id) };
}

// EVO-145 : ajout et retrait par un autre membre (avis, vignette, appareil), comme `MessageNotices` de Suivi ; jamais à
// l'auteur ni à qui part de lui-même, jamais pour un groupe tenu par une classe ou une école.
const groupTitle = (name: string) => {
  const letters = [...name.trim()];
  if (!letters.length) return '« Groupe »';
  return `« ${letters.length > 60 ? `${letters.slice(0, 59).join('')}…` : letters.join('')} »`;
};
const actorName = (id: string) => userById(id)?.displayName.trim() || 'Un membre du groupe';
function tellAdded(group: GroupRec, actor: UserRec, memberIds: string[]) {
  if (group.managed) return;
  for (const id of memberIds) {
    if (id === actor.id) continue;
    notify(id, 'group_added', `Ajout au groupe ${groupTitle(group.name)}`,
      `${actorName(actor.id)} a ajouté votre compte au groupe : ouvrez-le pour lire et écrire.`,
      `/espace/messages?onglet=groupes&groupe=${group.id}`, null);
  }
}
function tellRemoved(groupId: string, actorId: string, memberId: string) {
  const group = data().groups.find((item) => item.id === groupId);
  if (!group || group.managed || actorId === memberId) return;
  notify(memberId, 'group_removed', `Retrait du groupe ${groupTitle(group.name)}`,
    `${actorName(actorId)} a retiré votre compte du groupe : ses messages ne vous sont plus visibles.`, '/espace/messages?onglet=groupes', null);
}

function leaveOrRemove(groupId: string, actorId: string, memberId: string) {
  const store = data();
  const member = store.members.find((item) => item.groupId === groupId && item.memberId === memberId);
  if (!member) return;
  store.members = store.members.filter((item) => item !== member);
  event(groupId, actorId, actorId === memberId ? 'left' : 'removed', memberId);
  tellRemoved(groupId, actorId, memberId);
  if (member.role !== 'owner') return;
  const rest = membersOf(groupId);
  const heir = rest.find((item) => item.role === 'admin') ?? rest[0];
  if (heir) { heir.role = 'owner'; event(groupId, null, 'role', heir.memberId, 'owner'); } else {
    const group = store.groups.find((item) => item.id === groupId);
    if (group) group.closedAt = now();
  }
}

function send(actor: UserRec, groupId: string, body: Json) {
  const { group } = context(actor, groupId);
  const refusal = writeRefusal(actor, group);
  if (refusal) throw forbidden(refusal);
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) manquant ou invalide.');
  const replay = data().messages.find((message) => message.authorId === actor.id && message.clientId === body.clientId);
  if (replay) return { status: 200, body: messageView(actor, replay, messagesOf(groupId)) };
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const withFiles = Array.isArray(body.attachments) && body.attachments.length > 0;
  if ((!text && !withFiles) || [...text].length > messageLimits.max) throw invalid('Le message doit contenir entre 1 et 2 000 caractères de texte.');
  let replyToId: string | null = null;
  if (body.replyTo !== undefined && body.replyTo !== null) {
    const cited = messagesOf(groupId).find((message) => message.id === body.replyTo && message.kind === 'text');
    if (!cited || cited.deletedAt || hiddenIds()[cited.id]) throw notFound('Le message auquel vous répondez n’existe plus.');
    replyToId = cited.id;
  }
  const message: MessageRec = { id: newId(), groupId, authorId: actor.id, kind: 'text', event: null, subjectId: null, text, replyToId,
    clientId: body.clientId, sentAt: now(), deletedAt: null, attachments: attachFiles(actor, body.attachments, body.clientId) };
  data().messages.push(message);
  const me = data().members.find((member) => member.groupId === groupId && member.memberId === actor.id);
  if (me) me.readUntil = message.sentAt;
  return { status: 201, body: messageView(actor, message, messagesOf(groupId)) };
}

function page(actor: UserRec, groupId: string, query: URLSearchParams) {
  const { group } = context(actor, groupId);
  const before = query.get('before');
  const limit = Math.min(50, Math.max(1, Number(query.get('limit') ?? 30) || 30));
  const all = messagesOf(groupId);
  const older = before ? all.filter((message) => message.sentAt < before) : all;
  const slice = older.slice(-limit);
  return { group: summary(actor, group), messages: slice.map((message) => messageView(actor, message, all)),
    nextBefore: older.length > slice.length ? slice[0]?.sentAt ?? null : null };
}

function read(actor: UserRec, groupId: string, body: Json) {
  const { group, me } = context(actor, groupId);
  const upTo = messagesOf(groupId).find((message) => message.id === body.upTo);
  if (!upTo) throw notFound('Ce message ne fait pas partie de ce groupe.');
  if (!me.readUntil || upTo.sentAt > me.readUntil) me.readUntil = upTo.sentAt;
  return { unread: unreadOf(group, me) };
}

// EVO-145 : message d'un groupe masqué par la modération : son auteur l'apprend, sans le texte, lien vers le groupe.
onMessageHidden((id, actorId) => {
  const message = data().messages.find((item) => item.id === id && item.kind === 'text');
  if (!message?.authorId || message.authorId === actorId) return;
  notify(message.authorId, HIDDEN_NOTICE.kind, HIDDEN_NOTICE.title,
    'La modération l’a retiré du groupe à la suite d’un signalement : il n’est plus visible.',
    `/espace/messages?onglet=groupes&groupe=${message.groupId}`, null);
});

registerMessageSource((id, actor) => {
  const message = data().messages.find((item) => item.id === id && item.kind === 'text');
  if (!message) return null;
  const member = data().members.find((item) => item.groupId === message.groupId && item.memberId === actor.id);
  if (!member) return null;
  const group = data().groups.find((item) => item.id === message.groupId) as GroupRec;
  return {
    authorId: message.authorId ?? '', deleted: Boolean(message.deletedAt), hidden: Boolean(hiddenIds()[id]), canWrite: !writeRefusal(actor, group),
    remove: () => { message.deletedAt = now(); message.text = ''; dropReactions(id); removeFiles(message.attachments); message.attachments = []; },
  };
});

/** Non-lus des groupes ajoutés à « Messages non lus » de la cloche. */
async function bell({ actor, next }: Context) {
  const result = await next() as NotificationSummary;
  const unread = data().members.filter((member) => member.memberId === actor.id)
    .reduce((sum, member) => {
      const group = data().groups.find((item) => item.id === member.groupId);
      return group ? sum + unreadOf(group, member) : sum;
    }, 0);
  if (!unread) return result;
  const todo = [...result.todo];
  const existing = todo.find((item) => item.kind === 'messages');
  if (existing) existing.count += unread; else todo.push({ kind: 'messages', count: unread, link: '/espace/messages' });
  return { ...result, todo, total: result.total + unread };
}

/** POST /reports : message d'un groupe dont l'appelant est membre (pas le sien). */
function report(context: Context) {
  const { actor, body } = context;
  const target = (typeof body.target === 'object' && body.target !== null ? body.target : null) as Json | null;
  if (target?.kind !== 'group_message') return context.next();
  const message = data().messages.find((item) => item.id === target.groupMessageId && item.kind === 'text');
  const member = message && data().members.some((item) => item.groupId === message.groupId && item.memberId === actor.id);
  if (!message || !member || message.deletedAt || hiddenIds()[message.id]) throw notFound('Ce message est introuvable.');
  if (message.authorId === actor.id) throw invalid('Vous ne pouvez pas signaler votre propre message.');
  return createSchoolReport(actor, body, { kind: 'group_message', id: message.id, text: message.text });
}

const GROUP = `^/groups/${UUID}`;
export const routes: Route[] = [
  ['GET', /^\/groups$/, ({ actor }) => ({ groups: actor.role === 'admin' ? [] : data().members.filter((member) => member.memberId === actor.id)
    .map((member) => data().groups.find((group) => group.id === member.groupId)).filter((group): group is GroupRec => Boolean(group))
    .map((group) => summary(actor, group))
    .sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0) || (b.lastMessage?.sentAt ?? b.createdAt).localeCompare(a.lastMessage?.sentAt ?? a.createdAt)) })],
  ['GET', /^\/groups\/contacts$/, ({ actor }) => {
    if (actor.role === 'admin') throw forbidden('L’administration ne crée pas de groupe : elle lit les messages qui lui sont signalés.');
    return { contacts: contactsOf(actor) };
  }],
  ['POST', /^\/groups$/, ({ actor, body }) => create(actor, body)],
  ['GET', new RegExp(`${GROUP}$`), ({ actor, params }) => detail(actor, params[0])],
  ['PUT', new RegExp(`${GROUP}$`), ({ actor, params, body }) => {
    const { group } = managed(actor, params[0]);
    const name = nameOf(body.name);
    if (name !== group.name) { group.name = name; event(group.id, actor.id, 'renamed', null, name); }
    return detail(actor, group.id);
  }],
  ['PUT', new RegExp(`${GROUP}/photo$`), ({ actor, params, body }) => {
    const { group } = managed(actor, params[0]);
    if (body.photoId !== null && !isUuid(body.photoId)) throw invalid('Image invalide.');
    const url = body.photoId ? mockAvailablePhoto(body.photoId as string, actor.id) : null;
    if (body.photoId && !url) throw conflict('Cette photo n’est plus disponible : recommencez l’envoi.');
    group.photoUrl = url;
    event(group.id, actor.id, 'photo', null, url ? 'changed' : 'removed');
    return detail(actor, group.id);
  }],
  ['POST', new RegExp(`${GROUP}/members$`), ({ actor, params, body }) => {
    const { group } = managed(actor, params[0]);
    const current = new Set(membersOf(group.id).map((member) => member.memberId));
    const wanted = ids(body.memberIds).filter((id) => !current.has(id));
    if (!wanted.length) throw invalid('Choisissez au moins une personne.');
    if (current.size + wanted.length > groupLimits.members) throw conflict('Un groupe compte au plus 60 membres.');
    const allowed = group.kind === 'school' ? new Set(schoolData().schools.find((school) => school.id === group.refId)?.members
      .filter((member) => member.status === 'active').map((member) => member.profileId)) : new Set(contactsOf(actor).map((contact) => contact.id));
    if (!wanted.every((id) => allowed.has(id))) {
      throw forbidden(group.kind === 'school' ? 'Seuls les membres de l’école peuvent rejoindre ce groupe.' : 'Vous ne pouvez ajouter que des personnes à qui vous pouvez déjà écrire.');
    }
    for (const id of wanted) {
      data().members.push({ groupId: group.id, memberId: id, role: 'member', joinedAt: now(), readUntil: null });
      event(group.id, actor.id, 'added', id);
    }
    tellAdded(group, actor, wanted);
    return detail(actor, group.id);
  }],
  ['PUT', new RegExp(`${GROUP}/members/${UUID}$`), ({ actor, params, body }) => {
    const { group, me } = managed(actor, params[0]);
    if (me.role !== 'owner') throw forbidden('Seul le propriétaire du groupe change les rôles.');
    const role = body.role as GroupRole;
    if (!['owner', 'admin', 'member'].includes(role)) throw invalid('Rôle inconnu : owner, admin ou member.');
    if (params[1] === actor.id) throw invalid('Transmettez votre rôle à un autre membre.');
    const target = data().members.find((member) => member.groupId === group.id && member.memberId === params[1]);
    if (!target) throw notFound('Ce membre ne fait pas partie du groupe.');
    if (role === 'owner') me.role = 'admin';
    if (target.role !== role) { target.role = role; event(group.id, actor.id, 'role', target.memberId, role); }
    return detail(actor, group.id);
  }],
  ['POST', new RegExp(`${GROUP}/members/${UUID}/remove$`), ({ actor, params }) => {
    const { group, me } = managed(actor, params[0]);
    if (params[1] === actor.id) throw invalid('Pour partir, quittez le groupe.');
    const target = data().members.find((member) => member.groupId === group.id && member.memberId === params[1]);
    if (!target) throw notFound('Ce membre ne fait pas partie du groupe.');
    if (target.role === 'owner') throw conflict('Le propriétaire ne peut pas être retiré : il quitte le groupe ou transmet son rôle.');
    if (me.role === 'admin' && target.role !== 'member') throw forbidden('Un administrateur du groupe ne retire que des membres.');
    leaveOrRemove(group.id, actor.id, target.memberId);
    return detail(actor, group.id);
  }],
  ['POST', new RegExp(`${GROUP}/leave$`), ({ actor, params }) => {
    const { group } = context(actor, params[0]);
    if (group.managed) throw conflict('Ce groupe suit sa classe ou son école : vous le quittez en la quittant.');
    leaveOrRemove(group.id, actor.id, actor.id);
    return { left: true };
  }],
  ['GET', new RegExp(`${GROUP}/messages$`), ({ actor, params, query }) => page(actor, params[0], query)],
  ['POST', new RegExp(`${GROUP}/messages$`), ({ actor, params, body }) => send(actor, params[0], body)],
  ['POST', new RegExp(`${GROUP}/read$`), ({ actor, params, body }) => read(actor, params[0], body)],
  ['GET', /^\/notifications\/summary$/, (context) => bell(context)],
  ['POST', /^\/reports$/, (context) => report(context)],
];
