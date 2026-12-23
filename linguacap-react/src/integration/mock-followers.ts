/*
 * Simulateur · suiveurs (EVO-022, vague 4, lot F11), aux formes de followers.ts et du canal `follower` de exchanges.ts.
 * Branché par mock-api.ts (routes d'extension), après mock-reports et avant mock-exchanges : les compléments de
 * `GET /messages/threads`, `GET /notifications/summary` et `PUT /notifications/settings` passent par `next()`, et la
 * modération de mock-reports s'applique aux aperçus des fils suiveur. Données dans `extensionState('followers')`.
 *
 * - Comptes simulés ajoutés au chargement (dans `state().users` et `mockAccounts`) : `?as=suiveur` (Claire Durand, mère de
 *   Léa : un seul élève, synthèse directe) et `?as=suiveur-tutrice` (Anne Rousseau, tutrice de Hugo et de Nora, invitée par
 *   Yanis). Rôle `follower` : jamais du personnel (mock-exchanges et mock-api lui refusent déjà fils et fiches d'élèves).
 * - Liens (Identités) : `GET|POST /me/followers`, `…/{id}/(revoke|accept|decline)` ; `GET /me/followed`,
 *   `…/{id}/(accept|leave)` ; `GET|POST /learners/{id}/followers`, `…/{id}/revoke`, `PUT /learners/{id}/under-15`.
 *   Règles : 3 liens ouverts, 5 invitations par jour, 5 élèves suivis, majorité déclarée à chaque accord, lien imposé
 *   (élève de moins de 15 ans, posé par le professeur ou l'administration) retiré par eux seuls.
 * - Synthèse (Suivi) : `GET /tracking/followed/{learnerId}` (404 sans lien actif), liste blanche de champs.
 * - Fils (canal `follower`) : messages rangés dans le magasin de mock-exchanges (`channel: "follower"`, `followerId`),
 *   accusés « Lu » ici ; `followerId` obligatoire (400), refusé sur les autres canaux (400) ; professeur, équipe et autres
 *   suiveurs : 403 ; administration : lecture seule ; lien fini : lecture seule pour l'élève, 404 pour le suiveur ; suiveur
 *   effacé : « Ancien suiveur ».
 * - Données d'exemple : Léa et Claire (lien actif, dernier message de Claire non lu), proposition de Marie Weber (Marc
 *   Durand, attend l'accord de Léa) ; Hugo et Anne (actif) et un ancien suiveur effacé (fil fermé) ; Nora (moins de 15 ans)
 *   et Anne (lien imposé par Marie Weber) ; invitation de Yanis (moins de 15 ans, sans suiveur accepté : EVO-102) à Anne.
 * - EVO-102 (mock-minors.ts) : badge `identityVerified` des liens et échéance du suiveur (`followerDeadline`,
 *   `followerAccepted`) fournis par mock-minors (`setMinorRules`), qui garde les pièces d'identité et les échéances.
 */
import type { Context, Route, UserRec } from './mock-api';
import { streakSummary } from './mock-streak';
import { followerMeetings } from './mock-meetings';
import { conflict, extensionState, fixedId, forbidden, IDS, invalid, mockAccounts, newId, notFound, now, parentalConsentRequired, state, userById, UUID } from './mock-api';
import type { ExchangeRole, NotificationSummary, Thread, ThreadMessage } from './exchanges';
import { FORMER_FOLLOWER, messageLimits, messagePreview } from './exchanges';
import type {
  FollowedList, FollowerEndReason, FollowerInviterRole, FollowerLink, FollowerLinkStatus, FollowerRelation, FollowerView, FollowStatus,
  LearnerFollowers,
} from './followers';
import { followerLimits, isOpenLink } from './followers';
import { levelLabels, type StartLevel } from './v2';
import { attachFiles, reactionsOf } from './mock-messaging';
import { replyPreview } from './mock-exchanges';

type Json = Record<string, unknown>;

/** Comptes simulés des suiveurs ; `former` : suiveur effacé (aucun compte, messages gardés sans nom). */
export const FOLLOWER_IDS = { claire: fixedId(0xf01), anne: fixedId(0xf02), former: fixedId(0xf09) } as const;

interface LinkRec {
  id: string; learnerId: string; followerId: string | null; email: string | null; displayName: string; relation: FollowerRelation;
  status: FollowerLinkStatus; invitedBy: string; invitedByRole: FollowerInviterRole; imposed: boolean; createdAt: string;
  acceptedAt: string | null; endedAt: string | null; endedReason: FollowerEndReason | null;
}
interface ReadRec { learnerId: string; followerId: string; readerId: string; readUntil: string }
interface FollowData {
  links: LinkRec[]; reads: ReadRec[]; under15: string[]; adult: Record<string, string>; invites: { by: string; at: string }[];
  seededMessages: boolean;
}
/** Messages du canal `follower` dans le magasin de mock-exchanges (mêmes champs que ses enregistrements). */
interface MessageRec {
  id: string; learnerId: string; channel: string; followerId?: string | null; authorId: string; authorRole: ExchangeRole; text: string; sentAt: string;
  clientId: string | null; alertId: string | null;
  /** EVO-129 : message cité et suppression par son auteur. */
  replyToId?: string | null; deletedAt?: string | null; attachments?: import('./exchanges').MessageAttachment[];
}
interface NoticeRec {
  id: string; recipientId: string; kind: string; title: string; body: string; link: string | null; learnerId: string | null; createdAt: string; readAt: string | null;
}
interface ExchangeStore { messages: MessageRec[]; notifications: NoticeRec[]; muted: Record<string, string[]> }

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const daysAgo = (days: number) => hoursAgo(days * 24);
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-fA-F-]{36}$/.test(value);
const role = (user: UserRec | undefined) => (user?.role as string | undefined);
const isFollower = (user: UserRec | undefined) => role(user) === 'follower';
const isAdmin = (user: UserRec) => user.role === 'admin';
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const photoOf = (id: string | null) => {
  const people = (state().extensions?.profile as { people?: Record<string, { photoUrl?: string | null }> } | undefined)?.people;
  return (id && people?.[id]?.photoUrl) || null;
};
const nameOf = (id: string | null, fallback = FORMER_FOLLOWER) => (id && userById(id)?.displayName) || fallback;

// ---------------------------------------------------------------------------------------------------------------------
// Comptes et données d'exemple
// ---------------------------------------------------------------------------------------------------------------------

/** Ajoute les comptes des suiveurs à l'état du simulateur (une fois, l'état recopié les garde). */
function ensureAccounts() {
  const users = state().users;
  const add = (id: string, displayName: string, email: string) => {
    if (users.some((user) => user.id === id)) return;
    users.push({
      id, displayName, email, role: 'follower' as UserRec['role'], permissions: [], teacherId: null, reviewerId: null, languageId: null,
      teacherProfile: null, status: 'active', createdAt: daysAgo(45), lastSeenAt: hoursAgo(3),
    });
  };
  add(FOLLOWER_IDS.claire, 'Claire Durand', 'claire.durand@exemple.fr');
  add(FOLLOWER_IDS.anne, 'Anne Rousseau', 'anne.rousseau@exemple.fr');
  mockAccounts.suiveur = FOLLOWER_IDS.claire;
  mockAccounts['suiveur-tutrice'] = FOLLOWER_IDS.anne;
}
ensureAccounts();

function seed(): FollowData {
  const link = (fields: Partial<LinkRec> & Pick<LinkRec, 'learnerId' | 'displayName' | 'relation' | 'status' | 'invitedBy' | 'invitedByRole' | 'createdAt'>): LinkRec => ({
    id: newId(), followerId: null, email: null, imposed: false, acceptedAt: null, endedAt: null, endedReason: null, ...fields,
  });
  return {
    links: [
      link({ learnerId: IDS.suivi, followerId: FOLLOWER_IDS.claire, displayName: 'Claire Durand', relation: 'parent', status: 'active',
        invitedBy: IDS.suivi, invitedByRole: 'learner', createdAt: daysAgo(41), acceptedAt: daysAgo(40) }),
      link({ learnerId: IDS.suivi, email: 'marc.durand@exemple.fr', displayName: 'Marc Durand', relation: 'parent', status: 'pending_learner',
        invitedBy: IDS.weber, invitedByRole: 'teacher', createdAt: hoursAgo(20) }),
      link({ learnerId: IDS.autonome, followerId: FOLLOWER_IDS.anne, displayName: 'Anne Rousseau', relation: 'tutor', status: 'active',
        invitedBy: IDS.autonome, invitedByRole: 'learner', createdAt: daysAgo(30), acceptedAt: daysAgo(29) }),
      link({ learnerId: IDS.parcours, followerId: FOLLOWER_IDS.anne, displayName: 'Anne Rousseau', relation: 'tutor', status: 'active', imposed: true,
        invitedBy: IDS.weber, invitedByRole: 'teacher', createdAt: daysAgo(2), acceptedAt: daysAgo(2) }),
      link({ learnerId: IDS.yanis, followerId: FOLLOWER_IDS.anne, displayName: 'Anne Rousseau', relation: 'tutor', status: 'invited',
        invitedBy: IDS.yanis, invitedByRole: 'learner', createdAt: hoursAgo(6) }),
    ],
    reads: [],
    under15: [IDS.parcours, IDS.yanis],
    adult: { [FOLLOWER_IDS.claire]: daysAgo(40), [FOLLOWER_IDS.anne]: daysAgo(29) },
    invites: [],
    seededMessages: false,
  };
}
const data = () => extensionState<FollowData>('followers', seed);

/**
 * Magasin de mock-exchanges : créé par sa première lecture (une route des notifications suffit), jamais ici. Les messages
 * d'exemple du canal sont ajoutés une fois.
 */
async function exchanges(request: Context['request']): Promise<ExchangeStore> {
  await request('/notifications/settings');
  const store = extensionState<ExchangeStore>('exchanges', () => { throw new Error('Échanges non initialisés.'); });
  const followers = data();
  if (!followers.seededMessages) {
    followers.seededMessages = true;
    const add = (learnerId: string, followerId: string, authorId: string, text: string, sentAt: string) => {
      const record: MessageRec = { id: newId(), learnerId, channel: 'follower', followerId, authorId,
        authorRole: authorId === learnerId ? 'learner' : 'follower', text, sentAt, clientId: null, alertId: null };
      store.messages.push(record);
      return record;
    };
    const lea = IDS.suivi;
    add(lea, FOLLOWER_IDS.claire, FOLLOWER_IDS.claire, 'Bravo pour ton niveau A1 validé ! On fête ça dimanche ?', hoursAgo(30));
    const reply = add(lea, FOLLOWER_IDS.claire, lea, 'Merci maman ! Oui, et je te lirai mon petit dialogue en allemand.', hoursAgo(29));
    const latest = add(lea, FOLLOWER_IDS.claire, FOLLOWER_IDS.claire, 'Tu as une séance jeudi : veux-tu que je t’aide à réviser le vocabulaire du voyage ?', hoursAgo(3));
    // Léa a tout lu (ses compteurs de messages restent ceux des échanges) ; « Lu » s'affiche chez Claire.
    read(lea, FOLLOWER_IDS.claire, lea, latest.sentAt);
    read(lea, FOLLOWER_IDS.claire, FOLLOWER_IDS.claire, reply.sentAt);
    const hugo = IDS.autonome;
    const asked = add(hugo, FOLLOWER_IDS.anne, FOLLOWER_IDS.anne, 'Bonjour Hugo, je vois deux séances en retard cette semaine. On fait le point mercredi ?', hoursAgo(52));
    add(hugo, FOLLOWER_IDS.anne, hugo, 'Oui, mercredi 18 h me va. La semaine a été chargée au travail, je rattrape ce week-end.', hoursAgo(31));
    read(hugo, FOLLOWER_IDS.anne, hugo, hoursAgo(31));
    read(hugo, FOLLOWER_IDS.anne, FOLLOWER_IDS.anne, asked.sentAt);
    add(hugo, FOLLOWER_IDS.former, FOLLOWER_IDS.former, 'Courage pour ton premier mois d’allemand, Hugo !', daysAgo(70));
    const old = add(hugo, FOLLOWER_IDS.former, hugo, 'Merci, je m’accroche !', daysAgo(69));
    read(hugo, FOLLOWER_IDS.former, hugo, old.sentAt);
    add(IDS.parcours, FOLLOWER_IDS.anne, FOLLOWER_IDS.anne, 'Bienvenue dans ton parcours, Nora ! Écris-moi ici si un exercice te pose problème.', hoursAgo(4));
    read(IDS.parcours, FOLLOWER_IDS.anne, FOLLOWER_IDS.anne, hoursAgo(4));
    const notice = (recipientId: string, kind: string, title: string, body: string, link: string | null, learnerId: string | null, createdAt: string, readAt: string | null = null) =>
      store.notifications.push({ id: newId(), recipientId, kind, title, body, link, learnerId, createdAt, readAt });
    notice(lea, 'follow_linked', 'Claire Durand suit désormais vos progrès', 'Elle lit la synthèse de votre progression et vous écrit dans « Messages ».',
      '/espace/profil?onglet=suiveurs', lea, daysAgo(40), daysAgo(39));
    notice(lea, 'follow_proposed', 'Votre professeur propose Marc Durand comme suiveur', 'Acceptez ou refusez sa proposition dans « Mes suiveurs ».',
      '/espace/profil?onglet=suiveurs', lea, hoursAgo(20));
    notice(FOLLOWER_IDS.claire, 'follow_milestone', 'Léa a validé le niveau A1', 'Une belle étape : elle poursuit avec le niveau A2.', '/espace/suivi', lea, daysAgo(21));
    notice(FOLLOWER_IDS.claire, 'follow_digest', 'La semaine de Léa', '95 minutes de travail et 3 séances sur 4.', '/espace/suivi', lea, daysAgo(2), daysAgo(1));
    notice(FOLLOWER_IDS.anne, 'follow_invited', 'Yanis Benali vous invite à suivre ses progrès', 'Acceptez l’invitation depuis votre espace de suivi.', '/espace/suivi', IDS.yanis, hoursAgo(6));
  }
  return store;
}

// ---------------------------------------------------------------------------------------------------------------------
// Liens
// ---------------------------------------------------------------------------------------------------------------------

/** Lien actif dont l'élève ou le suiveur n'est plus actif (désactivé, en attente, supprimé) : suspendu. */
function statusOf(link: LinkRec): FollowerLinkStatus {
  if (link.status !== 'active') return link.status;
  const learner = userById(link.learnerId);
  const follower = link.followerId ? userById(link.followerId) : undefined;
  return learner?.status === 'active' && follower?.status === 'active' ? 'active' : 'suspended';
}

/**
 * Règles des mineurs et des pièces d'identité (EVO-102), branchées par mock-minors.ts au chargement : identité vérifiée
 * d'un suiveur, échéance d'un élève de moins de 15 ans sans suiveur accepté. Sans elles : rien de vérifié, aucune échéance.
 */
interface MinorRules { identityVerified: (followerId: string) => boolean; deadline: (learnerId: string) => string | null }
let minorRules: MinorRules = { identityVerified: () => false, deadline: () => null };
export function setMinorRules(rules: MinorRules) { minorRules = rules; }

function linkView(link: LinkRec): FollowerLink {
  const follower = link.followerId ? userById(link.followerId) : undefined;
  return {
    id: link.id, learnerId: link.learnerId, followerId: link.followerId, displayName: follower?.displayName ?? link.displayName,
    photoUrl: photoOf(link.followerId), relation: link.relation, status: statusOf(link), invitedByRole: link.invitedByRole,
    invitedByName: link.invitedByRole === 'admin' ? 'L’équipe LinguaKlar' : userById(link.invitedBy)?.displayName ?? null, imposed: link.imposed,
    createdAt: link.createdAt, acceptedAt: link.acceptedAt, endedAt: link.endedAt, endedReason: link.endedReason,
    expiresAt: link.status === 'invited' ? new Date(Date.parse(link.createdAt) + 7 * 86_400_000).toISOString() : null,
    // Badge « Identité vérifiée » : après l'accord du suiveur seulement (EVO-102).
    identityVerified: Boolean(link.followerId && link.status === 'active' && minorRules.identityVerified(link.followerId)),
  };
}
const order: Record<FollowerLinkStatus, number> = { pending_learner: 0, active: 1, suspended: 1, invited: 2, declined: 3, revoked: 3, expired: 3 };
const linksOf = (learnerId: string) => data().links.filter((link) => link.learnerId === learnerId)
  .sort((a, b) => order[a.status] - order[b.status] || b.createdAt.localeCompare(a.createdAt)).map(linkView);
const activeLink = (learnerId: string, followerId: string) =>
  data().links.find((link) => link.learnerId === learnerId && link.followerId === followerId && statusOf(link) === 'active');
const under15 = (learnerId: string) => data().under15.includes(learnerId);
/** Élève marqué « moins de 15 ans » (EVO-022), pour le traitement des enfants des publicités (EVO-085). */
export const learnerUnder15 = under15;

/** Notification ajoutée au magasin des avis (catégorie `follow`). */
async function notify(request: Context['request'], recipientId: string | null, kind: string, title: string, body: string, link: string | null, learnerId: string | null) {
  if (!recipientId) return;
  const store = await exchanges(request);
  store.notifications.push({ id: newId(), recipientId, kind, title: title.slice(0, 120), body: body.slice(0, 300), link, learnerId, createdAt: now(), readAt: null });
}

function inviteBody(body: Json) {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  const relation = body.relation;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > followerLimits.email) throw invalid('Adresse électronique invalide.');
  if (!displayName || displayName.length > followerLimits.displayName) throw invalid(`Indiquez le nom du suiveur (${followerLimits.displayName} caractères au plus).`);
  if (relation !== 'parent' && relation !== 'tutor' && relation !== 'other') throw invalid('Lien inconnu : parent, tutor ou other.');
  return { email, displayName, relation: relation as FollowerRelation };
}
const SAME_ANSWER = 'Si cette adresse peut être utilisée, une invitation lui a été envoyée. Le suivi commencera dès son accord.';

async function invite({ actor, body, request }: Context, learner: UserRec, inviterRole: FollowerInviterRole) {
  const { email, displayName, relation } = inviteBody(body);
  const store = data();
  const open = store.links.filter((link) => link.learnerId === learner.id && isOpenLink(link));
  if (open.length >= followerLimits.openLinks) throw conflict('Trois suiveurs au plus : retirez un suiveur ou une invitation pour en inviter un autre.');
  const today = now().slice(0, 10);
  if (store.invites.filter((item) => item.by === actor.id && item.at.slice(0, 10) === today).length >= followerLimits.invitationsPerDay) {
    throw conflict('Cinq invitations par jour au plus : réessayez demain.');
  }
  const existing = state().users.find((user) => user.email.toLowerCase() === email);
  const followerId = existing && isFollower(existing) ? existing.id : null;
  if (open.some((link) => (followerId && link.followerId === followerId) || link.email === email)) {
    throw conflict('Cette personne est déjà invitée ou suit déjà cet élève.');
  }
  store.invites.push({ by: actor.id, at: now() });
  const imposed = inviterRole !== 'learner' && under15(learner.id);
  const record: LinkRec = {
    id: newId(), learnerId: learner.id, followerId, email: followerId ? null : email, displayName, relation,
    status: inviterRole === 'learner' || imposed ? 'invited' : 'pending_learner', invitedBy: actor.id, invitedByRole: inviterRole, imposed,
    createdAt: now(), acceptedAt: null, endedAt: null, endedReason: null,
  };
  store.links.push(record);
  if (record.status === 'pending_learner') {
    await notify(request, learner.id, 'follow_proposed', `Votre professeur propose ${displayName} comme suiveur`,
      'Acceptez ou refusez sa proposition dans « Mes suiveurs ».', '/espace/profil?onglet=suiveurs', learner.id);
  } else if (followerId) {
    await notify(request, followerId, 'follow_invited', `${learner.displayName} vous invite à suivre ses progrès`,
      'Acceptez l’invitation depuis votre espace de suivi.', '/espace/suivi', learner.id);
  }
  return { status: 202, body: { message: SAME_ANSWER } };
}

function ownLink(actor: UserRec, linkId: string) {
  const link = data().links.find((item) => item.id === linkId && item.learnerId === actor.id);
  if (!link) throw notFound('Suiveur introuvable.');
  return link;
}
function end(link: LinkRec, reason: FollowerEndReason, status: FollowerLinkStatus = 'revoked') {
  link.status = status;
  link.endedAt = now();
  link.endedReason = reason;
}

async function learnerAction({ actor, params, request }: Context) {
  if (actor.role !== 'learner') throw forbidden('Réservé à l’élève.');
  const [linkId, action] = params;
  const link = ownLink(actor, linkId);
  if (action === 'revoke') {
    if (!isOpenLink(link)) throw conflict('Ce suivi est déjà terminé.');
    if (link.imposed) throw forbidden('Ce suivi a été mis en place par votre professeur : lui seul ou l’équipe LinguaKlar peut l’arrêter.');
    const wasActive = link.status === 'active';
    end(link, 'learner');
    if (wasActive) await notify(request, link.followerId, 'follow_unlinked', `${actor.displayName} a mis fin au suivi`,
      'Vous ne voyez plus sa synthèse ; votre fil de messages est fermé.', '/espace/suivi', actor.id);
  } else {
    if (link.status !== 'pending_learner') throw conflict('Cette proposition a déjà reçu une réponse.');
    if (action === 'decline') end(link, 'learner', 'declined');
    else link.status = 'invited';
  }
  return linkView(link);
}

function followedList(actor: UserRec): FollowedList {
  const links = data().links.filter((link) => link.followerId === actor.id);
  return {
    learners: links.filter((link) => statusOf(link) === 'active').map((link) => ({
      linkId: link.id, learnerId: link.learnerId, displayName: nameOf(link.learnerId, 'Élève'), photoUrl: photoOf(link.learnerId),
      relation: link.relation, since: link.acceptedAt ?? link.createdAt, imposed: link.imposed,
    })),
    invitations: links.filter((link) => link.status === 'invited').map((link) => ({
      linkId: link.id, displayName: nameOf(link.learnerId, 'Élève'), photoUrl: photoOf(link.learnerId), relation: link.relation,
      invitedByRole: link.invitedByRole, imposed: link.imposed, createdAt: link.createdAt,
      expiresAt: new Date(Date.parse(link.createdAt) + 7 * 86_400_000).toISOString(),
    })),
  };
}

async function followerAction({ actor, params, body, request }: Context) {
  if (!isFollower(actor)) throw forbidden('Réservé aux suiveurs.');
  const [linkId, action] = params;
  const link = data().links.find((item) => item.id === linkId && item.followerId === actor.id);
  if (!link) throw notFound('Suivi introuvable.');
  if (action === 'accept') {
    if (body.adultDeclared !== true) throw invalid('Déclarez avoir 18 ans ou plus pour suivre un élève.');
    if (link.status !== 'invited') throw conflict('Cette invitation n’est plus en attente.');
    if (followedList(actor).learners.length >= followerLimits.followed) throw conflict('Vous suivez déjà cinq élèves : arrêtez un suivi pour en accepter un autre.');
    link.status = 'active';
    link.acceptedAt = now();
    data().adult[actor.id] ??= now();
    await notify(request, link.learnerId, 'follow_linked', `${actor.displayName} suit désormais vos progrès`,
      'Elle ou il lit la synthèse de votre progression et vous écrit dans « Messages ».', '/espace/profil?onglet=suiveurs', link.learnerId);
  } else {
    if (link.status !== 'active') throw notFound('Suivi introuvable.');
    if (link.imposed) throw forbidden('Ce suivi a été mis en place par le professeur de l’élève : demandez son arrêt à l’équipe LinguaKlar.');
    end(link, 'follower');
    await notify(request, link.learnerId, 'follow_unlinked', `${actor.displayName} ne suit plus vos progrès`,
      'Votre échange reste consultable dans « Messages ».', '/espace/profil?onglet=suiveurs', link.learnerId);
  }
  return followedList(actor);
}

/** Référent ou administration d'un élève. */
function educatorOf(actor: UserRec, learnerId: string) {
  const learner = userById(learnerId);
  if (!learner || learner.role !== 'learner') throw notFound('Élève introuvable.');
  if (!isAdmin(actor) && !(actor.role === 'teacher' && learner.teacherId === actor.id)) throw forbidden('Cet élève n’est pas suivi par votre compte.');
  return learner;
}
const learnerFollowers = (learnerId: string): LearnerFollowers => ({
  learnerId, under15: under15(learnerId), followers: linksOf(learnerId),
  followerDeadline: under15(learnerId) ? minorRules.deadline(learnerId) : null, followerAccepted: hasAcceptedFollower(learnerId),
});

/** Un suiveur a accepté le lien (lien actif), comme Identités (EVO-102). */
export const hasAcceptedFollower = (learnerId: string) => data().links.some((link) => link.learnerId === learnerId && link.status === 'active');
/** Invitations encore ouvertes d'un élève (en attente du suiveur ou de l'élève, 7 jours). */
export const pendingFollowerCount = (learnerId: string) => data().links.filter((link) => link.learnerId === learnerId
  && (link.status === 'invited' || link.status === 'pending_learner') && Date.parse(link.createdAt) + 7 * 86_400_000 > Date.now()).length;
/** Élèves liés à un suiveur (liens ouverts ou actifs), pour la liste des pièces de l'administration (EVO-102). */
export function linkedLearnersOf(followerId: string) {
  return data().links.filter((link) => link.followerId === followerId
    && (link.status === 'invited' || link.status === 'pending_learner' || link.status === 'active'))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((link) => ({ learnerId: link.learnerId, displayName: nameOf(link.learnerId, 'Élève'),
      linkStatus: link.status as 'invited' | 'pending_learner' | 'active', under15: under15(link.learnerId) }));
}

async function staffRevoke({ actor, params, request }: Context) {
  const learner = educatorOf(actor, params[0]);
  const link = data().links.find((item) => item.id === params[1] && item.learnerId === learner.id);
  if (!link) throw notFound('Suiveur introuvable.');
  if (!isOpenLink(link)) throw conflict('Ce suivi est déjà terminé.');
  if (!isAdmin(actor) && !link.imposed) throw forbidden('Seule l’administration retire un suivi accepté par l’élève ; l’élève peut aussi le retirer lui-même.');
  const wasActive = link.status === 'active';
  end(link, 'staff');
  if (wasActive) {
    await notify(request, link.followerId, 'follow_unlinked', `Le suivi de ${learner.displayName} a pris fin`,
      'Vous ne voyez plus sa synthèse ; votre fil de messages est fermé.', '/espace/suivi', learner.id);
    await notify(request, learner.id, 'follow_unlinked', `${linkView(link).displayName} ne suit plus vos progrès`,
      'Votre échange reste consultable dans « Messages ».', '/espace/profil?onglet=suiveurs', learner.id);
  }
  return linkView(link);
}

function setUnder15({ actor, params, body }: Context) {
  const learner = educatorOf(actor, params[0]);
  if (typeof body.under15 !== 'boolean') throw invalid('Valeur attendue : under15 (vrai ou faux).');
  // Passer à moins de 15 ans exige l'accord confirmé d'un parent (EVO-089), comme Identités.
  if (body.under15 && !under15(learner.id) && body.parentalConsent !== true) throw invalid(parentalConsentRequired);
  const list = data().under15.filter((id) => id !== learner.id);
  if (body.under15) list.push(learner.id);
  data().under15 = list;
  return learnerFollowers(learner.id);
}

// ---------------------------------------------------------------------------------------------------------------------
// Synthèse lue par le suiveur
// ---------------------------------------------------------------------------------------------------------------------

interface Profile {
  start: StartLevel; target: StartLevel; level: StartLevel; progress: number; status: FollowStatus;
  days: number[]; weeks: number[]; done: number; planned: number; late: number; next: number | null;
  competences: [string, number][]; mock: FollowerView['mockExams']; milestones: [string, number, string][];
  certificate?: { name: string; issuer: string; format: string; levelCode: string }; examInDays?: number; targetInDays: number;
}
const profiles: Record<string, Profile> = {
  [IDS.suivi]: {
    start: 'A0', target: 'A2', level: 'A2', progress: 46, status: 'on_track', days: [15, 0, 25, 10, 0, 30, 15], weeks: [120, 140, 85, 95],
    done: 3, planned: 4, late: 0, next: 2, targetInDays: 150,
    certificate: { name: 'Goethe-Zertifikat A2', issuer: 'Goethe-Institut', format: 'goethe', levelCode: 'A2' },
    competences: [['lecture', 82], ['ecoute', 74], ['vocabulaire', 79], ['grammaire', 70], ['expression-ecrite', 68], ['expression-orale', 61]],
    mock: { count: 1, last: { family: 'linguacap', levelCode: 'A1', sections: [{ section: 'lesen', percent: 80 }, { section: 'hoeren', percent: 73 },
      { section: 'schreiben', percent: 65 }, { section: 'sprechen', percent: 70 }] } },
    milestones: [['path_started', 62, 'Parcours A1 → A2 commencé'], ['level_validated', 21, 'Niveau A1 validé'], ['mock_submitted', 9, 'Examen blanc A1 terminé : 72 %']],
  },
  [IDS.autonome]: {
    start: 'A0', target: 'A1', level: 'A1', progress: 18, status: 'late', days: [0, 10, 0, 0, 0, 0, 10], weeks: [70, 45, 30, 20],
    done: 1, planned: 3, late: 2, next: 0, targetInDays: 120,
    competences: [['lecture', 64], ['ecoute', 58], ['vocabulaire', 61], ['grammaire', 55]],
    mock: { count: 0, last: null }, milestones: [['path_started', 34, 'Parcours A1 commencé']],
  },
  [IDS.parcours]: {
    start: 'A0', target: 'A2', level: 'A1', progress: 4, status: 'on_track', days: [0, 0, 0, 0, 0, 0, 20], weeks: [0, 0, 0, 20],
    done: 1, planned: 3, late: 0, next: 1, targetInDays: 180,
    competences: [], mock: { count: 0, last: null }, milestones: [['path_started', 0, 'Parcours A1 → A2 commencé']],
  },
};
const fallbackProfile: Profile = {
  start: 'A0', target: 'A1', level: 'A1', progress: 0, status: 'not_started', days: [0, 0, 0, 0, 0, 0, 0], weeks: [0, 0, 0, 0],
  done: 0, planned: 0, late: 0, next: null, targetInDays: 120, competences: [], mock: { count: 0, last: null }, milestones: [],
};
const isoDay = (offset: number) => {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
};
const monday = (weeksBack: number) => {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7) - weeksBack * 7);
  return date.toISOString().slice(0, 10);
};

async function followerView({ actor, params, request }: Context): Promise<FollowerView> {
  if (!isFollower(actor)) throw notFound('Aucun suivi actif pour cet élève.');
  const learner = userById(params[0]);
  if (!learner || learner.status !== 'active' || !activeLink(learner.id, actor.id)) throw notFound('Aucun suivi actif pour cet élève.');
  const profile = profiles[learner.id] ?? fallbackProfile;
  const path = state().paths.find((item) => item.learnerId === learner.id && !item.endedAt);
  const store = await exchanges(request);
  const messages = followerMessages(store, learner.id, actor.id);
  const teacher = learner.teacherId ? userById(learner.teacherId) : undefined;
  return {
    learner: { id: learner.id, displayName: learner.displayName, photoUrl: photoOf(learner.id), languageId: learner.languageId ?? 'de' },
    objective: {
      startLevel: path?.startLevel ?? profile.start, targetLevel: path?.targetLevel ?? profile.target,
      targetDate: path?.targetDate ?? isoDay(profile.targetInDays), targetCertificate: profile.certificate ?? null,
      examDate: profile.examInDays ? isoDay(profile.examInDays) : null,
    },
    level: { code: profile.level, title: levelLabels[profile.level].replace(/^[A-C][12] · /, ''), progressPercent: profile.progress, status: profile.status },
    week: { minutes: profile.days.reduce((sum, value) => sum + value, 0), sessionsDone: profile.done, sessionsPlanned: profile.planned,
      days: profile.days.map((minutes, index) => ({ date: isoDay(index - 6), minutes })) },
    weeks: profile.weeks.map((minutes, index) => ({ weekStart: monday(3 - index), minutes })),
    lateSessions: profile.late,
    nextDueDate: profile.next === null ? null : isoDay(profile.next),
    competences: profile.competences.map(([competence, percent]) => ({ competence, percent })),
    mockExams: profile.mock,
    milestones: profile.milestones.map(([kind, days, label]) => ({ kind, date: isoDay(-days), label })).reverse(),
    teacher: teacher ? { displayName: teacher.displayName } : null,
    thread: { unread: unreadFor(actor.id, learner.id, actor.id, messages), lastMessageAt: messages.at(-1)?.sentAt ?? null },
    freshness: { syncedAt: hoursAgo(1) },
    streak: streakSummary(learner.id),
    // EVO-137 : rencontres en ligne, pour le suiveur d'un élève de moins de 15 ans seulement.
    meetings: under15(learner.id) ? followerMeetings(learner.id) : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Fils du canal `follower`
// ---------------------------------------------------------------------------------------------------------------------

const followerMessages = (store: ExchangeStore, learnerId: string, followerId: string) => store.messages
  .filter((message) => message.channel === 'follower' && message.learnerId === learnerId && message.followerId === followerId)
  .sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));
const readUntil = (learnerId: string, followerId: string, readerId: string) =>
  data().reads.find((item) => item.learnerId === learnerId && item.followerId === followerId && item.readerId === readerId)?.readUntil ?? '';
function read(learnerId: string, followerId: string, readerId: string, until: string) {
  const existing = data().reads.find((item) => item.learnerId === learnerId && item.followerId === followerId && item.readerId === readerId);
  if (existing) { if (until > existing.readUntil) existing.readUntil = until; } else data().reads.push({ learnerId, followerId, readerId, readUntil: until });
}
/** Messages de l'autre partie non lus par `readerId` (l'administration ne participe pas : 0). */
function unreadFor(readerId: string, learnerId: string, followerId: string, messages: MessageRec[]) {
  if (readerId !== learnerId && readerId !== followerId) return 0;
  const until = readUntil(learnerId, followerId, readerId);
  return messages.filter((message) => message.authorId !== readerId && message.sentAt > until && !message.deletedAt).length;
}

type Viewer = 'learner' | 'follower' | 'admin';
/** Droit de lecture d'un fil : 400 sans suiveur, 403 hors des participants et de l'administration, 404 sans lien actif pour le suiveur. */
function access(actor: UserRec, learnerId: string, followerId: string | null, store: ExchangeStore): { learner: UserRec; followerId: string; viewer: Viewer; link: LinkRec | undefined } {
  if (!followerId) throw invalid('Précisez le suiveur du fil (followerId).');
  if (!isUuid(followerId)) throw invalid('Suiveur inconnu.');
  const learner = userById(learnerId);
  if (!learner || learner.role !== 'learner') throw notFound('Élève introuvable.');
  const links = data().links.filter((link) => link.learnerId === learnerId && link.followerId === followerId);
  const link = links.find((item) => item.status === 'active') ?? links.find((item) => item.acceptedAt);
  const exists = Boolean(link) || followerMessages(store, learnerId, followerId).length > 0;
  if (actor.id === learnerId) {
    if (!exists) throw notFound('Ce fil n’existe pas.');
    return { learner, followerId, viewer: 'learner', link };
  }
  if (actor.id === followerId) {
    if (!link || link.status !== 'active' || learner.status !== 'active') throw notFound('Ce fil n’existe pas.');
    return { learner, followerId, viewer: 'follower', link };
  }
  if (isAdmin(actor)) {
    if (!followerMessages(store, learnerId, followerId).length) throw notFound('Ce fil n’existe pas.');
    return { learner, followerId, viewer: 'admin', link };
  }
  throw forbidden('Ce fil n’est pas accessible à votre compte.');
}

function threadView(actor: UserRec, learner: UserRec, followerId: string, viewer: Viewer, messages: MessageRec[]): Thread {
  const followerName = nameOf(followerId);
  const active = Boolean(activeLink(learner.id, followerId));
  const last = messages.at(-1);
  const writable = active && viewer !== 'admin';
  // Comme Suivi : lien fini ou suspendu, même raison au prénom du suiveur.
  const reason = writable ? null : viewer === 'admin' ? 'L’administration lit ce fil sans y écrire : il réunit l’élève et son suiveur.'
    : userById(followerId) ? `${firstName(followerName)} ne suit plus vos progrès : cet échange reste consultable.`
    : 'Ce suiveur a supprimé son compte : cet échange reste consultable.';
  const learnerCounterpart = { id: learner.id, name: learner.displayName, role: 'learner' as ExchangeRole, photoUrl: photoOf(learner.id) };
  const followerCounterpart = { id: userById(followerId) ? followerId : null, name: followerName, role: 'follower' as ExchangeRole, photoUrl: photoOf(followerId) };
  return {
    learnerId: learner.id, learnerName: learner.displayName, learnerPhotoUrl: photoOf(learner.id), channel: 'follower', followerId,
    // L'élève voit le nom du suiveur ; l'administration « Suiveur · Nom » (comme Suivi) ; le suiveur, le nom de l'élève.
    title: viewer === 'learner' ? followerName : viewer === 'admin' ? `Suiveur · ${followerName}` : learner.displayName,
    counterpart: viewer === 'follower' ? learnerCounterpart : followerCounterpart,
    lastMessage: last ? { id: last.id, authorRole: last.authorRole, sentAt: last.sentAt,
      preview: last.deletedAt ? 'Message supprimé' : messagePreview(last.text) } : null,
    unread: unreadFor(actor.id, learner.id, followerId, messages), canWrite: writable, readOnlyReason: reason,
  };
}
function messageView(message: MessageRec, actor: UserRec, learnerId: string, followerId: string, thread: MessageRec[] = []): ThreadMessage & { hidden: boolean } {
  const other = message.authorId === learnerId ? followerId : learnerId;
  const hidden = Boolean((state().extensions?.reports as { hidden?: Record<string, unknown> } | undefined)?.hidden?.[message.id]);
  const name = (item: MessageRec) => item.authorRole === 'follower' ? nameOf(item.authorId) : nameOf(item.authorId, 'Élève');
  const deleted = Boolean(message.deletedAt);
  return {
    id: message.id, authorId: message.authorId, authorRole: message.authorRole, authorName: name(message),
    text: deleted ? '' : hidden && !isAdmin(actor) ? 'Message masqué par la modération.' : message.text, sentAt: message.sentAt, alertId: null,
    mine: message.authorId === actor.id, readByOther: readUntil(learnerId, followerId, other) >= message.sentAt, hidden,
    replyTo: replyPreview(message.replyToId, thread as never, name as never, actor), reactions: deleted ? [] : reactionsOf(message.id, actor), deleted,
    attachments: deleted || (hidden && !isAdmin(actor)) ? [] : message.attachments ?? [],
  };
}

/** Fils suiveur visibles : élève (lien accepté ou messages), suiveur (liens actifs), administration avec `learnerId`. */
async function followerThreads(actor: UserRec, learnerId: string | null, request: Context['request']): Promise<Thread[]> {
  const store = await exchanges(request);
  const threadsOfLearner = (learner: UserRec, viewer: Viewer) => {
    const ids = new Set<string>();
    for (const link of data().links) if (link.learnerId === learner.id && link.followerId && (link.status === 'active' || link.acceptedAt)) ids.add(link.followerId);
    for (const message of store.messages) if (message.channel === 'follower' && message.learnerId === learner.id && message.followerId) ids.add(message.followerId);
    // L'administration ne voit que les fils qui ont des messages ; l'élève, aussi celui d'un lien actif encore vide.
    return [...ids].filter((id) => (viewer === 'learner' && activeLink(learner.id, id)) || followerMessages(store, learner.id, id).length)
      .map((id) => threadView(actor, learner, id, viewer, followerMessages(store, learner.id, id)));
  };
  if (learnerId) {
    const learner = userById(learnerId);
    if (!learner || !isAdmin(actor)) return [];
    return threadsOfLearner(learner, 'admin');
  }
  if (actor.role === 'learner') return threadsOfLearner(actor, 'learner');
  if (isFollower(actor)) {
    return followedList(actor).learners.flatMap((item) => {
      const learner = userById(item.learnerId);
      return learner ? [threadView(actor, learner, actor.id, 'follower', followerMessages(store, learner.id, actor.id))] : [];
    });
  }
  return [];
}

async function listThreads({ actor, query, next, request }: Context) {
  const learnerId = query.get('learnerId');
  if (isFollower(actor)) {
    if (learnerId) throw forbidden('Cet élève n’est pas suivi par votre compte.');
    // EVO-144 : sa conversation avec l'équipe LinguaKlar (servie par mock-exchanges dès qu'elle a un message).
    const own = (await next() as { threads: Thread[] }).threads.filter((thread) => thread.channel === 'team')
      .map((thread) => ({ ...thread, followerId: null }));
    const threads = [...own, ...await followerThreads(actor, null, request)];
    const at = (thread: Thread) => thread.lastMessage?.sentAt ?? '';
    return { threads: threads.sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0) || at(b).localeCompare(at(a))) };
  }
  const result = await next() as { threads: Thread[] };
  const learnerThreads = !learnerId || userById(learnerId)?.role === 'learner';
  const extra = actor.role === 'learner' || (learnerId && isAdmin(actor) && learnerThreads) ? await followerThreads(actor, learnerId, request) : [];
  return { threads: [...result.threads.map((thread) => ({ ...thread, followerId: null })), ...extra] };
}

async function threadPage({ actor, params, query, request }: Context) {
  const store = await exchanges(request);
  const target = access(actor, params[0], query.get('followerId'), store);
  const all = followerMessages(store, target.learner.id, target.followerId);
  const before = query.get('before');
  const limit = Math.min(messageLimits.maxPage, Math.max(1, Number(query.get('limit') ?? messageLimits.page) || messageLimits.page));
  const older = before ? all.filter((message) => message.sentAt < before) : all;
  const page = older.slice(-limit);
  return {
    thread: threadView(actor, target.learner, target.followerId, target.viewer, all),
    messages: page.map((message) => messageView(message, actor, target.learner.id, target.followerId, all)),
    nextBefore: older.length > page.length ? page[0]?.sentAt ?? null : null,
  };
}

async function sendMessage({ actor, params, query, body, request }: Context) {
  const store = await exchanges(request);
  const target = access(actor, params[0], query.get('followerId'), store);
  const all = followerMessages(store, target.learner.id, target.followerId);
  const thread = threadView(actor, target.learner, target.followerId, target.viewer, all);
  if (!thread.canWrite) throw forbidden(thread.readOnlyReason ?? 'Vous ne pouvez pas écrire dans ce fil.');
  if (!isUuid(body.clientId)) throw invalid('Identifiant d’envoi (clientId) attendu.');
  const replay = store.messages.find((message) => message.authorId === actor.id && message.clientId === body.clientId);
  if (replay) return { status: 200, body: messageView(replay, actor, target.learner.id, target.followerId) };
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const withFiles = Array.isArray(body.attachments) && body.attachments.length > 0;
  // eslint-disable-next-line no-control-regex
  if ((!text && !withFiles) || [...text].length > messageLimits.max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) {
    throw invalid(`Le message doit contenir entre 1 et ${messageLimits.max.toLocaleString('fr-FR')} caractères de texte.`);
  }
  const since = hoursAgo(1 / 6);
  if (store.messages.filter((message) => message.authorId === actor.id && message.sentAt > since).length >= 20) {
    throw conflict('Trop de messages envoyés en peu de temps : réessayez dans quelques minutes.');
  }
  // EVO-129 : réponse à un message du même fil, encore présent.
  let replyToId: string | null = null;
  if (body.replyTo !== undefined && body.replyTo !== null) {
    if (!isUuid(body.replyTo)) throw invalid('Message cité invalide.');
    const cited = all.find((item) => item.id === body.replyTo);
    if (!cited || cited.deletedAt) throw notFound('Le message auquel vous répondez n’existe plus.');
    replyToId = body.replyTo;
  }
  const message: MessageRec = {
    id: newId(), learnerId: target.learner.id, channel: 'follower', followerId: target.followerId, authorId: actor.id,
    authorRole: target.viewer === 'learner' ? 'learner' : 'follower', text, sentAt: now(), clientId: body.clientId, alertId: null, replyToId,
    attachments: attachFiles(actor, body.attachments, body.clientId),
  };
  store.messages.push(message);
  read(target.learner.id, target.followerId, actor.id, message.sentAt);
  return { status: 201, body: messageView(message, actor, target.learner.id, target.followerId, [...all, message]) };
}

async function readThread({ actor, params, query, body, request }: Context) {
  const store = await exchanges(request);
  const target = access(actor, params[0], query.get('followerId'), store);
  const all = followerMessages(store, target.learner.id, target.followerId);
  const upTo = all.find((message) => message.id === body.upTo);
  if (!upTo) throw invalid('Message inconnu dans ce fil.');
  if (target.viewer !== 'admin') read(target.learner.id, target.followerId, actor.id, upTo.sentAt);
  return { unread: unreadFor(actor.id, target.learner.id, target.followerId, all) };
}

/** « Messages non lus » de la cloche : fils suiveur de l'élève et du suiveur ajoutés au compte de mock-exchanges. */
async function summary({ actor, next, request }: Context) {
  const result = await next() as NotificationSummary;
  if (actor.role !== 'learner' && !isFollower(actor)) return result;
  const unread = (await followerThreads(actor, null, request)).reduce((sum, thread) => sum + thread.unread, 0);
  // Cloche du suiveur (comme Suivi) : « messages » seulement dans « À traiter », plus ses avis non lus.
  if (isFollower(actor)) {
    // Plus les non-lus de sa conversation avec l'équipe (EVO-144), comptés par mock-exchanges.
    const messages = unread + (result.todo.find((item) => item.kind === 'messages')?.count ?? 0);
    const todo = messages ? [{ kind: 'messages' as const, count: messages, link: '/espace/messages' }] : [];
    return { ...result, todo, unavailable: [], total: messages + result.unreadUpdates };
  }
  if (!unread) return result;
  const todo = result.todo.find((item) => item.kind === 'messages');
  if (todo) todo.count += unread; else result.todo.push({ kind: 'messages', count: unread, link: '/espace/messages' });
  result.total += unread;
  return result;
}

/**
 * Catégories de la vague 4 masquables (`follow`, et `directory` de l'annuaire) : mock-exchanges ne connaît que celles d'avant ;
 * elles sont retirées avant son traitement, puis remises.
 */
const WAVE4_KINDS = ['follow', 'directory'];
async function saveSettings({ actor, body, next, request }: Context) {
  const muted = Array.isArray(body.muted) ? body.muted : null;
  const extra = WAVE4_KINDS.filter((kind) => muted?.includes(kind));
  if (muted) body.muted = muted.filter((kind) => typeof kind !== 'string' || !WAVE4_KINDS.includes(kind));
  const result = await next() as { muted: string[] };
  const store = await exchanges(request);
  const saved = (store.muted[actor.id] ?? []).filter((kind) => !WAVE4_KINDS.includes(kind));
  store.muted[actor.id] = [...saved, ...extra];
  return { ...result, muted: store.muted[actor.id] };
}

// ---------------------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------------------

const STAFF_THREAD = `${UUID}/(teacher|reviewer|team)`;
const refuseFollowerId = ({ query, next }: Context) => {
  if (query.has('followerId')) throw invalid('Le paramètre followerId ne vaut que pour le canal follower.');
  return next();
};

export const routes: Route[] = [
  // Élève
  ['GET', /^\/me\/followers$/, ({ actor }) => {
    if (actor.role !== 'learner') throw forbidden('Réservé à l’élève.');
    return { followers: linksOf(actor.id) };
  }],
  ['POST', /^\/me\/followers$/, (context) => {
    if (context.actor.role !== 'learner') throw forbidden('Réservé à l’élève.');
    return invite(context, context.actor, 'learner');
  }],
  ['POST', new RegExp(`^/me/followers/${UUID}/(revoke|accept|decline)$`), (context) => learnerAction(context)],
  // Suiveur
  ['GET', /^\/me\/followed$/, ({ actor }) => {
    if (!isFollower(actor)) throw forbidden('Réservé aux suiveurs.');
    return followedList(actor);
  }],
  ['POST', new RegExp(`^/me/followed/${UUID}/(accept|leave)$`), (context) => followerAction(context)],
  // Référent et administration
  ['GET', new RegExp(`^/learners/${UUID}/followers$`), ({ actor, params }) => learnerFollowers(educatorOf(actor, params[0]).id)],
  ['POST', new RegExp(`^/learners/${UUID}/followers$`), (context) => {
    const learner = educatorOf(context.actor, context.params[0]);
    return invite(context, learner, isAdmin(context.actor) ? 'admin' : 'teacher');
  }],
  ['POST', new RegExp(`^/learners/${UUID}/followers/${UUID}/revoke$`), (context) => staffRevoke(context)],
  ['PUT', new RegExp(`^/learners/${UUID}/under-15$`), (context) => setUnder15(context)],
  // Synthèse
  ['GET', new RegExp(`^/tracking/followed/${UUID}$`), (context) => followerView(context)],
  // Fils
  ['GET', /^\/messages\/threads$/, (context) => listThreads(context)],
  ['GET', new RegExp(`^/messages/threads/${UUID}/follower$`), (context) => threadPage(context)],
  ['POST', new RegExp(`^/messages/threads/${UUID}/follower$`), (context) => sendMessage(context)],
  ['POST', new RegExp(`^/messages/threads/${UUID}/follower/read$`), (context) => readThread(context)],
  ['GET', new RegExp(`^/messages/threads/${STAFF_THREAD}$`), refuseFollowerId],
  ['POST', new RegExp(`^/messages/threads/${STAFF_THREAD}(/read)?$`), refuseFollowerId],
  // Cloche et réglages
  ['GET', /^\/notifications\/summary$/, (context) => summary(context)],
  ['PUT', /^\/notifications\/settings$/, (context) => saveSettings(context)],
  // Fiche d'un élève ou d'un suiveur dans l'administration : ses liens de suivi, de tous états (`followLinks`, 1.16.0).
  ['GET', /^\/admin\/users\/([^/]+)$/, async ({ actor, params, next }) => {
    const detail = await next() as Json;
    const user = userById(params[0]);
    if (!isAdmin(actor) || !user || (user.role !== 'learner' && !isFollower(user))) return detail;
    const links = data().links.filter((link) => (isFollower(user) ? link.followerId === user.id : link.learnerId === user.id))
      .sort((a, b) => order[statusOf(a)] - order[statusOf(b)] || b.createdAt.localeCompare(a.createdAt));
    return { ...detail, followLinks: links.map(linkView) };
  }],
];

/** Liens actifs (élève, suiveur), pour la présence « En ligne » du simulateur (EVO-081). */
export function activeFollowerPairs(): { learnerId: string; followerId: string }[] {
  return data().links.flatMap((item) => (item.status === 'active' && item.followerId
    ? [{ learnerId: item.learnerId, followerId: item.followerId }] : []));
}
