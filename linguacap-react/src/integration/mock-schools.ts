/*
 * Simulateur · écoles (EVO-098 à EVO-101, contrat 1.34.0), aux formes de schools.ts et aux règles d'Identités
 * (`SchoolResource`, `SchoolRules`) et de Suivi (`SchoolResource`, `PeerResource`, `RankingResource`, `SchoolRules`).
 * Branché par mock-api.ts (avant mock-reports et mock-profile) ; données dans `extensionState('schools')`, recopiées avec
 * l'état (`?reset=1` les efface).
 *
 * Données d'exemple :
 * - « École des Tilleuls » (00000000-0000-4000-8000-00000000ec01), couleur marine, listée, tous les réglages ouverts.
 *   CODE D'INVITATION FIXE : DEUTSCH2 (affiché « DEUT-SCH2 »), jusqu'à ce que le principal en demande un nouveau.
 * - Principal : Marie Weber (`?as=professeur`) ; professeure : Sophie Klein (fictive).
 * - Élèves : Nora Lefèvre (`?as=eleve-parcours`, A2, référente Marie Weber), Chloé Martin (B1), Samuel Ngoma (A2) et
 *   Lina Garcia (A2, moins de 15 ans : mêmes droits que les autres depuis le 22/12/2026, messages privés compris). Classement A2 « Cette semaine » : Samuel et Lina ex æquo.
 * - Demandes en attente : Mehdi Haddad (élève, avec un message) et Thomas Roux (professeur, au principal seul).
 * - Fil : quatre publications, dont une masquée par la modération ; conversation Nora ↔ Chloé avec un message non lu
 *   (élément `peers` de la cloche de Nora).
 * - Sans école : Lukas Braun (`?as=professeur-nouveau`, création ou demande) et Hugo Petit (`?as=eleve-autonome`, code ou
 *   demande). Léa, Yanis et Awa (élèves de Marie Weber) peuvent aussi rejoindre l'école.
 *
 * Routes : celles des membres (Identités et Suivi, voir schools.ts), plus `GET|PUT /me/ranking` et
 * `PUT /schools/{id}/logo` `{ photoId | null }` (photo déposée par le principal comme une photo de profil, mock-profile).
 * Compléments par `next()` : `GET /me` (champ `school`), `GET /learners` (`schoolId`), `POST|GET /invitations`
 * (`schoolId`), `GET /notifications/summary` (élément `peers`), `POST /reports` (cibles `peer_message`, `wall_post`).
 *
 * Vague 2 (EVO-103 à EVO-106, plan .travail/plan-ecoles-vague2.md) :
 * - Rattachement : un professeur qui entre dans une école (création, demande acceptée, invitation acceptée) y amène ses
 *   élèves sans école active (leurs demandes en attente ailleurs sont retirées) ; un élève dont le professeur devient
 *   celui d'une école (demande de l'annuaire acceptée, attribution par l'administration) la rejoint. Aperçu :
 *   `GET /schools/join-impact` → `{ learners, pendingRequests }`. Ainsi Marie Weber amène Léa, Yanis et Awa dans une
 *   école qu'elle crée après avoir quitté les Tilleuls.
 * - Départ : un élève dont le professeur enseigne dans l'école ne la quitte pas (409, « Mon contrat ») ; la fin de
 *   l'accompagnement (`POST /me/teacher/leave`, `POST /learners/{id}/release`) l'en fait sortir. Un professeur qui part ou
 *   est retiré laisse ses élèves au principal (avis `school_referent_changed`).
 * - Invitations de professeurs par le principal : `GET|POST /schools/{id}/teacher-invitations`, `POST …/{invitationId}/
 *   cancel|resend`, `GET /me/school-invitations`, `POST /me/school-invitations/{id}/accept|decline` ; 14 jours ; 20 par
 *   jour et par école. Adresse d'un professeur sans école (lukas.braun@exemple.fr) → `existing_teacher` ; adresse
 *   inconnue → `new_account` (avis `school_teacher_invited` à l'administration, activation non simulée).
 * - Cloche : « À traiter » `school_invitations` (professeur sans école) ; avis de la catégorie `school` (mock-exchanges).
 * - Recopie dans les écoles de l'inscription et de l'administration (mock-school-data) : présentation, réglages (dont
 *   `listed`), code, et écoles créées ici. Retrait d'un membre par l'administration : `removeMemberByAdmin`.
 *
 * Écarts assumés : les membres fictifs n'existent que dans les écoles (ni comptes, ni `/learners`) ; Nora a moins de
 * 15 ans pour mock-followers mais pas ici (les messages entre élèves se montrent avec elle) ; le référent choisi dans
 * l'école et le départ d'un professeur ne changent pas le professeur du compte (`teacherId`) ; une invitation avec
 * `schoolId` est gardée sans activation simulée ; les rappels d'invitation (J+3, J+7) et des demandes en attente ne sont
 * pas simulés ; les élèves de Marie Weber hors des Tilleuls (Léa, Yanis, Awa) n'y sont pas rattachés d'office.
 */
import type { Context, Json, Route, UserRec } from './mock-api';
import { conflict, extensionState, fixedId, forbidden, HttpError, IDS, invalid, newId, notFound, now, state, userById, UUID } from './mock-api';
import { activeRightsOf } from './mock-admins';
import { notify, retractNotices } from './mock-exchanges';
import { mockAvailablePhoto, mockPhotoOf } from './mock-profile';
import { createSchoolReport } from './mock-reports';
import { schoolById as adminSchoolById, schoolData as adminSchoolData } from './mock-school-data';
import { isSchoolColor, type SchoolColor } from '../design/palette';
import { levelCodes, type LevelCode } from './v2';

export const SCHOOL_ID = '00000000-0000-4000-8000-00000000ec01';
/** Code d'invitation fixe de l'École des Tilleuls (alphabet sans I, O, 0 ni 1). */
export const SCHOOL_CODE = 'DEUTSCH2';
export const SCHOOL_PEOPLE = {
  klein: fixedId(0xec11), roux: fixedId(0xec12), chloe: fixedId(0xec21), samuel: fixedId(0xec22), lina: fixedId(0xec23), mehdi: fixedId(0xec24),
} as const;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const HIDDEN_TEXT = 'Message masqué par la modération.';
const WALL_PAGE = 30;
const PEER_PAGE = 30;
const BURST = 20;
const BURST_MS = 10 * 60_000;

const MEMBERS_ONLY = 'Cette page est réservée aux membres de l’école.';
const ONLY_MEMBERS = 'Les écoles sont réservées aux élèves et aux professeurs.';
const ALREADY_MEMBER = 'Vous faites déjà partie d’une école.';
const ALREADY_PENDING = 'Vous avez déjà une demande en attente auprès d’une école : retirez-la d’abord.';
const PRINCIPAL_ONLY = 'Seul le principal de l’école peut faire cela.';
const REFERENT_OUTSIDE = 'Mettez d’abord fin à l’accompagnement de votre professeur (Mon contrat) pour rejoindre une école.';
const PEERS_LEARNERS = 'Les messages entre élèves sont réservés aux élèves.';

type MemberRole = 'teacher' | 'learner';
interface MemberRec {
  id: string; role: MemberRole; status: 'pending' | 'active'; requestedAt: string | null; joinedAt: string | null; message: string | null;
  referentId: string | null;
}
interface Settings { learnerApproval: 'any_teacher' | 'principal'; codeEnabled: boolean; wallEnabled: boolean; peerMessages: boolean; rankingEnabled: boolean; listed: boolean }
interface SchoolRec {
  id: string; name: string; description: string; color: SchoolColor; logoUrl: string | null; createdAt: string; principalId: string;
  settings: Settings; inviteCode: string | null; members: MemberRec[];
}
/** Personne fictive (nom) ou chiffres d'un élève pour les camarades et le classement. */
interface PersonRec { name?: string; targetLevel: LevelCode | null; progress: number | null; week: number; under15?: boolean }
interface WallRec { id: string; schoolId: string; authorId: string; text: string; createdAt: string; hidden: boolean; clientId: string | null }
interface PeerRec { id: string; schoolId: string; fromId: string; toId: string; text: string; sentAt: string; readAt: string | null; clientId: string | null; hidden: boolean }
/** Invitation d'un professeur par le principal (EVO-104). */
interface TeacherInvitationRec {
  id: string; schoolId: string; email: string; displayName: string; kind: 'new_account' | 'existing_teacher';
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'; invitedAt: string; expiresAt: string; decidedAt: string | null;
  teacherId: string | null; invitedBy: string;
}
interface SchoolData {
  schools: SchoolRec[]; people: Record<string, PersonRec>; rankingHidden: string[]; wall: WallRec[]; peers: PeerRec[];
  invitations: Record<string, string>;
  /** Absent d'un état enregistré avant la vague 2 : créé à la première lecture. */
  teacherInvitations?: TeacherInvitationRec[];
  /** EVO-145 : fil de l'école lu jusqu'à (`<école>:<lecteur>` → date de la publication), comme tracking.school_wall_reads. */
  wallReads?: Record<string, string>;
}

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const defaultSettings = (): Settings => ({ learnerApproval: 'any_teacher', codeEnabled: true, wallEnabled: true, peerMessages: true, rankingEnabled: true, listed: true });

function seed(): SchoolData {
  const { klein, roux, chloe, samuel, lina, mehdi } = SCHOOL_PEOPLE;
  const active = (id: string, role: MemberRole, days: number, referentId: string | null = null): MemberRec => ({
    id, role, status: 'active', requestedAt: null, joinedAt: ago(days * 1440), message: null, referentId,
  });
  return {
    schools: [{
      id: SCHOOL_ID, name: 'École des Tilleuls', color: 'marine', logoUrl: null, createdAt: ago(60 * 1440), principalId: IDS.weber,
      description: 'Une petite école d’allemand en ligne : cours avec un professeur référent, entraide entre élèves et objectifs de certificat.',
      settings: defaultSettings(), inviteCode: SCHOOL_CODE,
      members: [
        active(IDS.weber, 'teacher', 60), active(klein, 'teacher', 40),
        active(IDS.parcours, 'learner', 20, IDS.weber), active(chloe, 'learner', 30, IDS.weber), active(samuel, 'learner', 25, klein),
        active(lina, 'learner', 12, IDS.weber),
        { id: mehdi, role: 'learner', status: 'pending', requestedAt: ago(180), joinedAt: null, referentId: null,
          message: 'Bonjour, je prépare le Goethe A2 et une amie m’a parlé de votre école.' },
        { id: roux, role: 'teacher', status: 'pending', requestedAt: ago(26 * 60), joinedAt: null, referentId: null, message: null },
      ],
    }],
    people: {
      [klein]: { name: 'Sophie Klein', targetLevel: null, progress: null, week: 0 },
      [roux]: { name: 'Thomas Roux', targetLevel: null, progress: null, week: 0 },
      [chloe]: { name: 'Chloé Martin', targetLevel: 'B1', progress: 62, week: 40 },
      [samuel]: { name: 'Samuel Ngoma', targetLevel: 'A2', progress: 30, week: 24 },
      [lina]: { name: 'Lina Garcia', targetLevel: 'A2', progress: 45, week: 24, under15: true },
      [mehdi]: { name: 'Mehdi Haddad', targetLevel: 'A2', progress: null, week: 0 },
      [IDS.parcours]: { targetLevel: 'A2', progress: 4, week: 12 },
    },
    rankingHidden: [],
    wall: [
      { id: fixedId(0xec31), schoolId: SCHOOL_ID, authorId: IDS.weber, createdAt: ago(3 * 1440), hidden: false, clientId: null,
        text: 'Bienvenue sur le fil de l’École des Tilleuls ! Partagez ici vos réussites, vos questions et vos bons plans pour progresser.' },
      { id: fixedId(0xec32), schoolId: SCHOOL_ID, authorId: chloe, createdAt: ago(2 * 1440), hidden: false, clientId: null,
        text: 'J’ai réussi mon examen blanc B1 ce matin ! Merci à toutes et à tous pour les conseils sur la partie orale.' },
      { id: fixedId(0xec33), schoolId: SCHOOL_ID, authorId: samuel, createdAt: ago(1440), hidden: true, clientId: null,
        text: 'Publication hors sujet, masquée par la modération.' },
      { id: fixedId(0xec34), schoolId: SCHOOL_ID, authorId: samuel, createdAt: ago(240), hidden: false, clientId: null,
        text: 'Quelqu’un veut réviser les verbes à particule séparable cette semaine ?' },
    ],
    peers: [
      { id: fixedId(0xec41), schoolId: SCHOOL_ID, fromId: IDS.parcours, toId: chloe, text: 'Salut Chloé, tu as des conseils pour l’oral ?',
        sentAt: ago(1500), readAt: ago(1490), clientId: null, hidden: false },
      { id: fixedId(0xec42), schoolId: SCHOOL_ID, fromId: chloe, toId: IDS.parcours, text: 'Oui ! Enregistre-toi chaque jour, même deux minutes : ça change tout.',
        sentAt: ago(90), readAt: null, clientId: null, hidden: false },
    ],
    invitations: {},
  };
}

const data = () => extensionState<SchoolData>('schools', seed);

// ---------------------------------------------------------------------------------------------------------------------
// Personnes et adhésions
// ---------------------------------------------------------------------------------------------------------------------

const nameOf = (id: string) => userById(id)?.displayName ?? data().people[id]?.name ?? 'Compte supprimé';
const photoOf = (id: string) => (userById(id) ? mockPhotoOf(id) : null);
/** « Prénom I. » (élèves entre eux, fil). */
function shortName(full: string) {
  const parts = full.trim().split(/\s+/);
  return parts.length < 2 ? parts[0] ?? '' : `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}
const statsOf = (id: string): PersonRec => data().people[id] ?? { targetLevel: null, progress: null, week: 0 };
const under15 = (id: string) => statsOf(id).under15 === true;

function membershipOf(id: string): { school: SchoolRec; member: MemberRec } | null {
  for (const school of data().schools) {
    const member = school.members.find((item) => item.id === id);
    if (member) return { school, member };
  }
  return null;
}
const activeMember = (school: SchoolRec, id: string) => school.members.find((item) => item.id === id && item.status === 'active') ?? null;
const teaches = (school: SchoolRec, id: string | null) => Boolean(id && school.members.some((item) => item.id === id && item.status === 'active' && item.role === 'teacher'));
const roleIn = (school: SchoolRec, member: MemberRec) => (member.role === 'teacher' && school.principalId === member.id ? 'principal' : member.role);

function schoolById(id: string) {
  const school = data().schools.find((item) => item.id === id);
  if (!school) throw notFound('École introuvable.');
  return school;
}

function requireSchoolRole(actor: UserRec) {
  if (actor.role !== 'teacher' && actor.role !== 'learner') throw forbidden(ONLY_MEMBERS);
}
function requireNoMembership(actor: UserRec) {
  const current = membershipOf(actor.id);
  if (current) throw conflict(current.member.status === 'active' ? ALREADY_MEMBER : ALREADY_PENDING);
}

// ---------------------------------------------------------------------------------------------------------------------
// Rattachement des élèves au professeur (EVO-103) et avis de la catégorie `school` (EVO-106)
// ---------------------------------------------------------------------------------------------------------------------

/** École où un professeur enseigne (membre actif), ou null. */
function schoolOfTeacher(teacherId: string | null) {
  if (!teacherId) return null;
  const current = membershipOf(teacherId);
  return current && current.member.status === 'active' && current.member.role === 'teacher' ? current.school : null;
}
const quoted = (school: SchoolRec) => `« ${school.name} »`;
const plural = (count: number, one: string, many: string) => (count > 1 ? many : one);

/** Avis à un compte du simulateur (les membres fictifs n'en reçoivent pas). */
function tell(recipientId: string, kind: string, title: string, body: string, link: string | null = '/espace/ecole') {
  if (userById(recipientId)) notify(recipientId, kind, title, body, link, null);
}

/** Avis groupé au professeur et au principal : élèves arrivés avec le professeur (`school_learners_attached`). */
function tellAttached(school: SchoolRec, teacherId: string, learnerIds: string[]) {
  if (!learnerIds.length) return;
  const teacher = nameOf(teacherId);
  const text = learnerIds.length === 1 ? `${nameOf(learnerIds[0])}, élève de ${teacher}, a rejoint ${quoted(school)}.`
    : `${learnerIds.length} élèves de ${teacher} ont rejoint ${quoted(school)}.`;
  for (const id of new Set([teacherId, school.principalId])) {
    tell(id, 'school_learners_attached', plural(learnerIds.length, 'Élève arrivé dans l’école', 'Élèves arrivés dans l’école'), text,
      '/espace/ecole?onglet=membres');
  }
}

/** Entrée d'un élève avec son professeur : retire son adhésion précédente (active ou en attente), avis à l'élève. */
function enterWithTeacher(school: SchoolRec, learnerId: string, teacherId: string) {
  const current = membershipOf(learnerId);
  if (current) current.school.members = current.school.members.filter((member) => member !== current.member);
  school.members.push({ id: learnerId, role: 'learner', status: 'active', requestedAt: null, joinedAt: now(), message: null, referentId: teacherId });
  tell(learnerId, 'school_joined_with_teacher', 'Arrivée dans l’école',
    `Vous faites partie de ${quoted(school)} avec votre professeur ${nameOf(teacherId)}.`);
}

/** Élèves d'un compte professeur (référent), actifs. */
const learnersOfTeacher = (teacherId: string) => state().users
  .filter((user) => user.role === 'learner' && user.status === 'active' && user.teacherId === teacherId);

/** Arrivée d'un professeur dans une école : ses élèves sans école active y entrent (un seul point d'entrée). */
function attachLearners(school: SchoolRec, teacherId: string) {
  const attached: string[] = [];
  for (const learner of learnersOfTeacher(teacherId)) {
    if (membershipOf(learner.id)?.member.status === 'active') continue;
    enterWithTeacher(school, learner.id, teacherId);
    attached.push(learner.id);
  }
  tellAttached(school, teacherId, attached);
}

/** Sortie d'un élève à la fin de l'accompagnement de son professeur d'école ; avis au principal et au professeur. */
function leaveWithTeacher(school: SchoolRec, learnerId: string, teacherId: string) {
  school.members = school.members.filter((member) => member.id !== learnerId);
  for (const id of new Set([school.principalId, teacherId])) {
    tell(id, 'school_learner_left', 'Élève sorti de l’école',
      `${nameOf(learnerId)} a quitté ${quoted(school)} à la fin de l’accompagnement de ${nameOf(teacherId)}.`, '/espace/ecole?onglet=membres');
  }
}

/**
 * Professeur d'un élève changé (demande de l'annuaire acceptée, attribution par l'administration, fin d'accompagnement) :
 * l'élève rejoint l'école de son nouveau professeur, ou sort de celle de l'ancien. Renvoie ce qui s'est passé.
 */
function afterTeacherChange(learnerId: string, previousTeacherId: string | null): 'joined' | 'left' | null {
  const learner = userById(learnerId);
  if (!learner || learner.role !== 'learner' || learner.teacherId === previousTeacherId) return null;
  const current = membershipOf(learnerId);
  const home = schoolOfTeacher(learner.teacherId);
  if (home && learner.teacherId) {
    if (current?.school === home && current.member.status === 'active') {
      current.member.referentId = learner.teacherId;
      return null;
    }
    enterWithTeacher(home, learnerId, learner.teacherId);
    tellAttached(home, learner.teacherId, [learnerId]);
    return 'joined';
  }
  if (previousTeacherId && current?.member.status === 'active' && current.member.role === 'learner' && teaches(current.school, previousTeacherId)) {
    leaveWithTeacher(current.school, learnerId, previousTeacherId);
    return 'left';
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Vues (Identités)
// ---------------------------------------------------------------------------------------------------------------------

const memberView = (school: SchoolRec, member: MemberRec) => ({
  id: member.id, displayName: nameOf(member.id), photoUrl: photoOf(member.id), role: roleIn(school, member), joinedAt: member.joinedAt,
  referentId: member.role === 'learner' ? member.referentId : null,
});

function card(school: SchoolRec) {
  const active = school.members.filter((member) => member.status === 'active');
  return {
    id: school.id, name: school.name, description: school.description, color: school.color, logoUrl: school.logoUrl,
    teacherCount: active.filter((member) => member.role === 'teacher').length, learnerCount: active.filter((member) => member.role === 'learner').length,
  };
}

function detail(school: SchoolRec, actorId: string) {
  const me = school.members.find((member) => member.id === actorId) ?? null;
  const view: Json = {
    ...card(school), status: 'active', createdAt: school.createdAt,
    principal: { id: school.principalId, displayName: nameOf(school.principalId), photoUrl: photoOf(school.principalId) },
    me: me ? { role: roleIn(school, me), status: me.status, requestedAt: me.requestedAt, joinedAt: me.joinedAt, message: me.message } : null,
    settings: null, inviteCode: null, teachers: null, learners: null, requests: null,
  };
  if (!me || me.status !== 'active') return view;
  const active = school.members.filter((member) => member.status === 'active');
  view.settings = { ...school.settings };
  view.teachers = active.filter((member) => member.role === 'teacher').map((member) => memberView(school, member));
  if (me.role === 'teacher') {
    const principal = school.principalId === me.id;
    view.learners = active.filter((member) => member.role === 'learner').map((member) => memberView(school, member))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'fr'));
    view.inviteCode = school.settings.codeEnabled ? school.inviteCode : null;
    view.requests = school.members
      .filter((member) => member.status === 'pending' && (principal || (member.role === 'learner' && school.settings.learnerApproval === 'any_teacher')))
      .map((member) => ({ memberId: member.id, displayName: nameOf(member.id), photoUrl: photoOf(member.id), role: member.role, message: member.message,
        requestedAt: member.requestedAt }));
  }
  return view;
}

// ---------------------------------------------------------------------------------------------------------------------
// Contrôles des champs
// ---------------------------------------------------------------------------------------------------------------------

function fields(body: Json, allowed: string[]) {
  const unknown = Object.keys(body).find((key) => !allowed.includes(key));
  if (unknown) throw invalid(`Champ inconnu : ${unknown}.`);
}
function schoolName(value: unknown) {
  const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if ([...name].length < 3 || [...name].length > 80) throw invalid('Le nom de l’école doit contenir entre 3 et 80 caractères.');
  if (!/\p{L}/u.test(name)) throw invalid('Le nom de l’école doit contenir au moins une lettre.');
  return name;
}
function schoolDescription(value: unknown) {
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : '';
  if ([...text].length > 1000) throw invalid('La description doit tenir en 1000 caractères.');
  return text;
}
function shortMessage(value: unknown) {
  if (value === undefined || value === null) return null;
  const text = typeof value === 'string' ? value.trim() : '';
  if ([...text].length > 300) throw invalid('Le message doit tenir en 300 caractères.');
  return text || null;
}
function nameTaken(name: string, except: string | null) {
  const key = name.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '');
  return data().schools.some((school) => school.id !== except
    && school.name.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '') === key);
}
function newCode() {
  let code = '';
  for (let index = 0; index < 8; index += 1) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return code;
}
/** Texte d'une publication ou d'un message (`ExchangeRules.text`) : 1 à 2 000 caractères. */
function postText(value: unknown, what: string) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || [...text].length > 2000) throw invalid(`${what} doit contenir entre 1 et 2 000 caractères de texte.`);
  return text;
}
function clientIdOf(value: unknown) {
  if (typeof value !== 'string' || !/^[0-9a-fA-F-]{36}$/.test(value)) throw invalid('Identifiant d’envoi (clientId) manquant ou invalide.');
  return value;
}

/** Référent d'un élève qui entre : celui qui le fait entrer s'il n'en a pas, le sien s'il enseigne dans l'école ; 409 sinon. */
function referentOnEntry(actor: UserRec, school: SchoolRec, enteringBy: string | null) {
  if (actor.role !== 'learner') return null;
  if (!actor.teacherId) return enteringBy;
  if (teaches(school, actor.teacherId)) return actor.teacherId;
  throw conflict(REFERENT_OUTSIDE);
}

/**
 * Recopie dans les écoles de l'inscription et de l'administration (mock-school-data) : présentation, réglages (dont
 * `listed`, appliqué par `GET /public/schools`), code ; une école créée ici y est ajoutée avec son principal.
 */
function mirror(school: SchoolRec) {
  const copy = adminSchoolById(school.id);
  const fieldsOf = { name: school.name, description: school.description, color: school.color, logoUrl: school.logoUrl,
    settings: { ...school.settings }, inviteCode: school.inviteCode, updatedAt: now() };
  if (copy) {
    Object.assign(copy, fieldsOf);
    return;
  }
  adminSchoolData().schools.push({
    id: school.id, ...fieldsOf, status: 'active', createdBy: school.principalId, createdAt: school.createdAt, suspendedAt: null,
    suspensionReason: '', deletedAt: null, deletionReason: '',
    members: [{ profileId: school.principalId, name: nameOf(school.principalId), role: 'principal', status: 'active', requestedAt: school.createdAt,
      joinedAt: school.createdAt, message: '', referentId: null }],
  });
}

/** École supprimée au départ de son dernier professeur : recopiée comme supprimée. */
function mirrorDeleted(school: SchoolRec) {
  const copy = adminSchoolById(school.id);
  if (copy) {
    Object.assign(copy, { status: 'deleted', deletedAt: now(), deletionReason: 'Le principal, dernier professeur de l’école, l’a quittée.', members: [],
      updatedAt: now() });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Routes d'Identités
// ---------------------------------------------------------------------------------------------------------------------

function mine({ actor }: Context) {
  const current = membershipOf(actor.id);
  if (!current) throw notFound('Vous ne faites partie d’aucune école.');
  return detail(current.school, actor.id);
}

function search({ actor, query }: Context) {
  requireSchoolRole(actor);
  const text = (query.get('q') ?? '').replace(/\s+/g, ' ').trim();
  if ([...text].length < 2) throw invalid('Saisissez au moins 2 caractères.');
  if ([...text].length > 80) throw invalid('La recherche doit tenir en 80 caractères.');
  const plain = (value: string) => value.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '');
  return data().schools.filter((school) => school.settings.listed && plain(school.name).includes(plain(text))).slice(0, 20).map(card);
}

function create({ actor, body }: Context) {
  if (actor.role !== 'teacher') throw forbidden('Seul un professeur crée une école.');
  fields(body, ['name', 'description']);
  requireNoMembership(actor);
  const name = schoolName(body.name);
  const description = schoolDescription(body.description);
  if (nameTaken(name, null)) throw conflict('Ce nom d’école est déjà pris.');
  const school: SchoolRec = {
    id: newId(), name, description, color: 'sapin', logoUrl: null, createdAt: now(), principalId: actor.id, settings: defaultSettings(),
    inviteCode: newCode(), members: [{ id: actor.id, role: 'teacher', status: 'active', requestedAt: null, joinedAt: now(), message: null, referentId: null }],
  };
  data().schools.push(school);
  mirror(school);
  attachLearners(school, actor.id);
  return { status: 201, body: detail(school, actor.id) };
}

/** GET /schools/join-impact : élèves qui suivront le professeur dans une école, demandes de l'annuaire en attente. */
function joinImpact({ actor }: Context) {
  if (actor.role !== 'teacher') throw forbidden('Réservé aux professeurs.');
  const learners = learnersOfTeacher(actor.id).filter((learner) => membershipOf(learner.id)?.member.status !== 'active').length;
  const directory = (state().extensions?.directory as { requests?: { teacherId: string; status: string; expiresAt: string }[] } | undefined)?.requests ?? [];
  const pendingRequests = directory.filter((request) => request.teacherId === actor.id && request.status === 'pending'
    && Date.parse(request.expiresAt) > Date.now()).length;
  return { learners, pendingRequests };
}

function requestJoin({ actor, body, params }: Context) {
  requireSchoolRole(actor);
  fields(body, ['message']);
  const school = schoolById(params[0]);
  requireNoMembership(actor);
  const message = shortMessage(body.message);
  if (actor.role === 'learner' && actor.teacherId && !teaches(school, actor.teacherId)) throw conflict(REFERENT_OUTSIDE);
  school.members.push({ id: actor.id, role: actor.role as MemberRole, status: 'pending', requestedAt: now(), joinedAt: null, message, referentId: null });
  return { status: 201, body: detail(school, actor.id) };
}

function joinByCode({ actor, body }: Context) {
  if (actor.role !== 'learner') throw forbidden('Le code d’invitation d’une école est réservé aux élèves.');
  fields(body, ['code']);
  const code = typeof body.code === 'string' ? body.code.replace(/[\s-]/g, '').toUpperCase() : '';
  const school = /^[A-HJ-NP-Z2-9]{8}$/.test(code) ? data().schools.find((item) => item.settings.codeEnabled && item.inviteCode === code) : undefined;
  if (!school) throw notFound('Code inconnu.');
  requireNoMembership(actor);
  const referentId = referentOnEntry(actor, school, school.principalId);
  school.members.push({ id: actor.id, role: 'learner', status: 'active', requestedAt: null, joinedAt: now(), message: null, referentId });
  return detail(school, actor.id);
}

function cancelRequest({ actor }: Context) {
  const current = membershipOf(actor.id);
  if (!current || current.member.status !== 'pending') throw notFound('Vous n’avez aucune demande en attente.');
  current.school.members = current.school.members.filter((member) => member !== current.member);
  return { cancelled: true };
}

function decide(decision: 'accept' | 'refuse') {
  return ({ actor, body, params }: Context) => {
    fields(body, ['message']);
    const school = schoolById(params[0]);
    const me = activeMember(school, actor.id);
    if (!me || me.role !== 'teacher') throw forbidden('Seuls les professeurs de l’école répondent aux demandes.');
    const request = school.members.find((member) => member.id === params[1] && member.status === 'pending');
    if (!request) throw notFound('Demande introuvable.');
    const principal = school.principalId === actor.id;
    if (!principal && (request.role === 'teacher' || school.settings.learnerApproval !== 'any_teacher')) {
      throw forbidden(request.role === 'teacher' ? 'Seul le principal répond aux demandes des professeurs.'
        : 'Dans cette école, seul le principal répond aux demandes des élèves.');
    }
    shortMessage(body.message);
    if (decision === 'refuse') {
      school.members = school.members.filter((member) => member !== request);
    } else {
      const account = userById(request.id);
      if (request.role === 'learner') {
        request.referentId = account ? referentOnEntry(account, school, actor.id) : actor.id;
      }
      request.status = 'active';
      request.joinedAt = now();
      // Professeur accepté : ses élèves le suivent dans l'école (EVO-103).
      if (request.role === 'teacher') attachLearners(school, request.id);
    }
    return detail(school, actor.id);
  };
}

function requirePrincipal(school: SchoolRec, actor: UserRec) {
  if (school.principalId !== actor.id || !activeMember(school, actor.id)) throw forbidden(PRINCIPAL_ONLY);
}

/** Élèves d'un professeur qui part : repris par le principal, prévenus, ainsi que le principal (EVO-103, EVO-106). */
function handOver(school: SchoolRec, teacherId: string) {
  const moved = school.members.filter((member) => member.referentId === teacherId);
  for (const member of moved) {
    member.referentId = school.principalId;
    tell(member.id, 'school_referent_changed', 'Nouveau professeur dans l’école',
      `${nameOf(school.principalId)} est maintenant votre professeur dans ${quoted(school)}.`);
  }
  if (moved.length) {
    tell(school.principalId, 'school_referent_changed', plural(moved.length, 'Un élève vous est confié', 'Des élèves vous sont confiés'),
      `${plural(moved.length, 'L’élève', `Les ${moved.length} élèves`)} de ${nameOf(teacherId)} ${plural(moved.length, 'reste', 'restent')} dans ${quoted(school)} : `
      + `vous ${plural(moved.length, 'devenez son', 'devenez leur')} professeur.`, '/espace/ecole?onglet=membres');
  }
}

/** Retrait d'un membre (principal ou administration) : jamais le principal ; les élèves d'un professeur restent. */
function dropMember(school: SchoolRec, target: MemberRec) {
  school.members = school.members.filter((member) => member !== target);
  if (target.role === 'teacher') handOver(school, target.id);
}

function removeMember({ actor, params }: Context) {
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  const target = activeMember(school, params[1]);
  if (!target) throw notFound('Membre introuvable.');
  if (target.id === actor.id) throw conflict('Vous ne pouvez pas vous retirer vous-même : quittez l’école.');
  dropMember(school, target);
  return detail(school, actor.id);
}

/**
 * Retrait par l'administration (`POST /admin/schools/{id}/members/{memberId}/remove`, mock-school-admin) : même règle
 * que le principal, ici dans les écoles des membres. Renvoie faux si le compte n'y est pas membre actif.
 */
export function removeMemberByAdmin(schoolId: string, memberId: string) {
  const school = data().schools.find((item) => item.id === schoolId);
  const target = school ? activeMember(school, memberId) : null;
  if (!school || !target || target.id === school.principalId) return false;
  dropMember(school, target);
  return true;
}

function leave({ actor, params }: Context) {
  const school = schoolById(params[0]);
  const me = activeMember(school, actor.id);
  if (!me) throw notFound('Vous ne faites pas partie de cette école.');
  if (school.principalId === actor.id) {
    if (school.members.some((member) => member.status === 'active' && member.role === 'teacher' && member.id !== actor.id)) {
      throw conflict('Transmettez d’abord votre rôle de principal à un professeur de l’école.');
    }
    data().schools = data().schools.filter((item) => item !== school);
    data().wall = data().wall.filter((post) => post.schoolId !== school.id);
    mirrorDeleted(school);
    return { left: true, schoolDeleted: true };
  }
  // Élève dont le professeur enseigne dans l'école : il en sort par la fin de l'accompagnement (EVO-103).
  if (me.role === 'learner' && teaches(school, actor.teacherId)) {
    throw conflict('Pour quitter l’école, mettez d’abord fin à l’accompagnement de votre professeur (Mon contrat).');
  }
  school.members = school.members.filter((member) => member !== me);
  if (me.role === 'teacher') handOver(school, me.id);
  return { left: true, schoolDeleted: false };
}

function update({ actor, body, params }: Context) {
  fields(body, ['name', 'description', 'color']);
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  if (body.name === undefined && body.description === undefined && body.color === undefined) throw invalid('Indiquez le nom, la description ou la couleur.');
  const name = body.name === undefined ? school.name : schoolName(body.name);
  const description = body.description === undefined ? school.description : schoolDescription(body.description);
  if (body.color !== undefined && !isSchoolColor(body.color)) throw invalid('Couleur inconnue.');
  if (name !== school.name && nameTaken(name, school.id)) throw conflict('Ce nom d’école est déjà pris.');
  school.name = name;
  school.description = description;
  if (isSchoolColor(body.color)) school.color = body.color;
  mirror(school);
  return detail(school, actor.id);
}

function changeSettings({ actor, body, params }: Context) {
  const keys = ['learnerApproval', 'codeEnabled', 'wallEnabled', 'peerMessages', 'rankingEnabled', 'listed'] as const;
  fields(body, [...keys]);
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  if (!keys.some((key) => body[key] !== undefined)) {
    throw invalid('Indiquez au moins un réglage : learnerApproval, codeEnabled, wallEnabled, peerMessages, rankingEnabled ou listed.');
  }
  if (body.learnerApproval !== undefined && body.learnerApproval !== 'any_teacher' && body.learnerApproval !== 'principal') {
    throw invalid('learnerApproval vaut any_teacher ou principal.');
  }
  for (const key of keys.slice(1)) {
    if (body[key] !== undefined && typeof body[key] !== 'boolean') throw invalid(`Champ invalide : ${key} (vrai ou faux).`);
  }
  const settings = school.settings;
  if (body.learnerApproval !== undefined) settings.learnerApproval = body.learnerApproval as Settings['learnerApproval'];
  if (typeof body.codeEnabled === 'boolean' && body.codeEnabled !== settings.codeEnabled) {
    // Désactiver le code l'efface ; le réactiver en crée un nouveau.
    settings.codeEnabled = body.codeEnabled;
    school.inviteCode = body.codeEnabled ? newCode() : null;
  }
  for (const key of ['wallEnabled', 'peerMessages', 'rankingEnabled', 'listed'] as const) {
    if (typeof body[key] === 'boolean') settings[key] = body[key] as boolean;
  }
  mirror(school);
  return detail(school, actor.id);
}

function regenerateCode({ actor, params }: Context) {
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  if (!school.settings.codeEnabled) throw conflict('Activez d’abord le code d’invitation dans les réglages de l’école.');
  school.inviteCode = newCode();
  mirror(school);
  return detail(school, actor.id);
}

function changePrincipal({ actor, body, params }: Context) {
  fields(body, ['memberId']);
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  const target = typeof body.memberId === 'string' ? activeMember(school, body.memberId) : null;
  if (target && target.id === school.principalId) throw conflict('Ce professeur est déjà le principal de l’école.');
  if (!target || target.role !== 'teacher') throw conflict('Le nouveau principal doit être un professeur actif de l’école.');
  school.principalId = target.id;
  return detail(school, actor.id);
}

function changeReferent({ actor, body, params }: Context) {
  fields(body, ['teacherId']);
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  const learner = activeMember(school, params[1]);
  if (!learner || learner.role !== 'learner') throw notFound('Élève introuvable dans cette école.');
  if (typeof body.teacherId !== 'string' || !teaches(school, body.teacherId)) throw conflict('Le référent doit être un professeur actif de l’école.');
  learner.referentId = body.teacherId;
  return detail(school, actor.id);
}

/** PUT /schools/{id}/logo `{ photoId | null }` : photo déposée et finalisée par le principal, ou retrait du logo. */
function setLogo({ actor, body, params }: Context) {
  fields(body, ['photoId']);
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  if (body.photoId === null) {
    school.logoUrl = null;
    mirror(school);
    return detail(school, actor.id);
  }
  if (typeof body.photoId !== 'string' || !/^[0-9a-fA-F-]{36}$/.test(body.photoId)) throw invalid('Indiquez la photo du logo (photoId) ou null.');
  const url = mockAvailablePhoto(body.photoId, actor.id);
  if (!url) throw conflict('Cette photo n’est plus disponible : recommencez l’envoi.');
  school.logoUrl = url;
  mirror(school);
  return detail(school, actor.id);
}

// ---------------------------------------------------------------------------------------------------------------------
// Invitations de professeurs par le principal (EVO-104)
// ---------------------------------------------------------------------------------------------------------------------

const INVITATION_DAYS = 14;
const INVITATIONS_PER_DAY = 20;
const DAY_MS = 86_400_000;
const NO_LONGER_PENDING = 'Cette invitation n’attend plus de réponse.';
const dueDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

/** Invitations lues : celles dont l'échéance est passée expirent (traitement quotidien d'Identités), avis au principal. */
function teacherInvitations(): TeacherInvitationRec[] {
  const list = (data().teacherInvitations ??= []);
  for (const invitation of list) {
    if (invitation.status !== 'pending' || Date.parse(invitation.expiresAt) > Date.now()) continue;
    Object.assign(invitation, { status: 'expired', decidedAt: invitation.expiresAt });
    const school = data().schools.find((item) => item.id === invitation.schoolId);
    if (school) {
      tell(school.principalId, 'school_teacher_invitation_expired', 'Invitation expirée',
        `${invitation.displayName} n’a pas répondu à votre invitation à rejoindre ${quoted(school)} : vous pouvez la renvoyer.`, '/espace/ecole?onglet=membres');
    }
  }
  return list;
}

function invitationView(invitation: TeacherInvitationRec) {
  const teacherId = invitation.teacherId;
  return {
    id: invitation.id, email: invitation.email, displayName: invitation.displayName, kind: invitation.kind, status: invitation.status,
    invitedAt: invitation.invitedAt, expiresAt: invitation.expiresAt, decidedAt: invitation.decidedAt,
    teacher: teacherId && userById(teacherId) ? { id: teacherId, displayName: nameOf(teacherId), photoUrl: photoOf(teacherId) } : null,
  };
}

/** Invitations de professeurs d'une école, les plus récentes d'abord (fiche de l'administration : les 50 dernières). */
export function teacherInvitationsOf(schoolId: string, limit = 50) {
  return teacherInvitations().filter((invitation) => invitation.schoolId === schoolId)
    .sort((a, b) => b.invitedAt.localeCompare(a.invitedAt)).slice(0, limit).map(invitationView);
}

function invitationOf(school: SchoolRec, id: string) {
  const invitation = teacherInvitations().find((item) => item.id === id && item.schoolId === school.id);
  if (!invitation) throw notFound('Invitation introuvable.');
  return invitation;
}

/** Avis et « courriel » au professeur déjà inscrit (le simulateur n'envoie pas de courriel). */
function tellInvited(school: SchoolRec, invitation: TeacherInvitationRec) {
  if (!invitation.teacherId) return;
  tell(invitation.teacherId, 'school_teacher_invitation', 'Invitation à rejoindre une école',
    `${nameOf(school.principalId)} vous invite à rejoindre ${quoted(school)}. Répondez avant le ${dueDate(invitation.expiresAt)}.`);
}

/** Administration avec le droit « Gérer les écoles » : nouveau professeur au compte ouvert par un principal. */
function tellAdministration(school: SchoolRec, invitation: TeacherInvitationRec) {
  for (const admin of state().users) {
    if (admin.role !== 'admin' || admin.status !== 'active' || !activeRightsOf(admin.id).includes('schools.manage')) continue;
    tell(admin.id, 'school_teacher_invited', 'Professeur invité par un principal',
      `${nameOf(school.principalId)} a invité ${invitation.displayName} (${invitation.email}) à ouvrir un compte de professeur dans ${quoted(school)}.`,
      `/espace/ecoles?ecole=${school.id}`);
  }
}

/** Professeur déjà inscrit : il ne doit faire partie d'aucune école (une demande en attente ailleurs est permise). */
function checkInvitedTeacher(account: UserRec) {
  if (account.role !== 'teacher') throw conflict('Cette adresse n’est pas celle d’un professeur.');
  if (membershipOf(account.id)?.member.status === 'active') throw conflict('Ce professeur fait déjà partie d’une école.');
}

function listTeacherInvitations({ actor, params }: Context) {
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  return { invitations: teacherInvitationsOf(school.id, 200) };
}

function inviteTeacher({ actor, body, params }: Context) {
  fields(body, ['email', 'displayName']);
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) throw invalid('Indiquez une adresse e-mail valide.');
  const displayName = typeof body.displayName === 'string' ? body.displayName.replace(/\s+/g, ' ').trim() : '';
  if ([...displayName].length < 2 || [...displayName].length > 80) throw invalid('Le nom affiché doit contenir entre 2 et 80 caractères.');
  const list = teacherInvitations();
  if (list.some((item) => item.schoolId === school.id && item.email === email && item.status === 'pending')) {
    throw conflict('Une invitation attend déjà la réponse de cette adresse.');
  }
  if (list.filter((item) => item.schoolId === school.id && Date.now() - Date.parse(item.invitedAt) < DAY_MS).length >= INVITATIONS_PER_DAY) {
    throw conflict(`Vous avez envoyé ${INVITATIONS_PER_DAY} invitations aujourd’hui : réessayez demain.`);
  }
  const account = state().users.find((user) => user.email.toLowerCase() === email);
  if (account) checkInvitedTeacher(account);
  const at = now();
  const invitation: TeacherInvitationRec = {
    id: newId(), schoolId: school.id, email, displayName: account?.displayName ?? displayName, kind: account ? 'existing_teacher' : 'new_account',
    status: 'pending', invitedAt: at, expiresAt: new Date(Date.now() + INVITATION_DAYS * DAY_MS).toISOString(), decidedAt: null,
    teacherId: account?.id ?? null, invitedBy: actor.id,
  };
  list.push(invitation);
  if (account) tellInvited(school, invitation); else tellAdministration(school, invitation);
  return { status: 201, body: invitationView(invitation) };
}

function cancelTeacherInvitation({ actor, params }: Context) {
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  const invitation = invitationOf(school, params[1]);
  if (invitation.status !== 'pending') throw conflict(NO_LONGER_PENDING);
  Object.assign(invitation, { status: 'cancelled', decidedAt: now() });
  return invitationView(invitation);
}

function resendTeacherInvitation({ actor, params }: Context) {
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  const invitation = invitationOf(school, params[1]);
  if (invitation.status !== 'pending' && invitation.status !== 'expired') throw conflict('Cette invitation ne peut plus être renvoyée.');
  const account = invitation.teacherId ? userById(invitation.teacherId) : undefined;
  if (account) checkInvitedTeacher(account);
  Object.assign(invitation, { status: 'pending', decidedAt: null, expiresAt: new Date(Date.now() + INVITATION_DAYS * DAY_MS).toISOString() });
  tellInvited(school, invitation);
  return invitationView(invitation);
}

/** Invitations en attente adressées au professeur connecté (par son compte ou son adresse). */
function receivedInvitations(actor: UserRec) {
  const email = actor.email.toLowerCase();
  return teacherInvitations().filter((item) => item.status === 'pending' && (item.teacherId === actor.id || item.email === email)
    && data().schools.some((school) => school.id === item.schoolId));
}

function myInvitations({ actor }: Context) {
  if (actor.role !== 'teacher') throw forbidden('Les invitations d’école sont réservées aux professeurs.');
  const invitations = receivedInvitations(actor).sort((a, b) => b.invitedAt.localeCompare(a.invitedAt)).map((invitation) => {
    const school = schoolById(invitation.schoolId);
    return {
      id: invitation.id,
      school: { id: school.id, name: school.name, color: school.color, logoUrl: school.logoUrl,
        principal: { id: school.principalId, displayName: nameOf(school.principalId) } },
      invitedBy: { id: invitation.invitedBy, displayName: nameOf(invitation.invitedBy) }, invitedAt: invitation.invitedAt, expiresAt: invitation.expiresAt,
    };
  });
  return { invitations };
}

function receivedInvitation(actor: UserRec, id: string) {
  if (actor.role !== 'teacher') throw forbidden('Les invitations d’école sont réservées aux professeurs.');
  const invitation = receivedInvitations(actor).find((item) => item.id === id);
  if (!invitation) throw notFound('Invitation introuvable, ou elle n’attend plus de réponse.');
  return { invitation, school: schoolById(invitation.schoolId) };
}

function acceptInvitation({ actor, params }: Context) {
  const { invitation, school } = receivedInvitation(actor, params[0]);
  const current = membershipOf(actor.id);
  if (current?.member.status === 'active') throw conflict(ALREADY_MEMBER);
  // Sa demande en attente auprès d'une autre école est retirée.
  if (current) current.school.members = current.school.members.filter((member) => member !== current.member);
  school.members.push({ id: actor.id, role: 'teacher', status: 'active', requestedAt: null, joinedAt: now(), message: null, referentId: null });
  Object.assign(invitation, { status: 'accepted', decidedAt: now(), teacherId: actor.id });
  tell(school.principalId, 'school_teacher_invitation_accepted', 'Invitation acceptée',
    `${actor.displayName} a accepté votre invitation et rejoint ${quoted(school)}.`, '/espace/ecole?onglet=membres');
  attachLearners(school, actor.id);
  return detail(school, actor.id);
}

function declineInvitation({ actor, params }: Context) {
  const { invitation, school } = receivedInvitation(actor, params[0]);
  Object.assign(invitation, { status: 'declined', decidedAt: now(), teacherId: actor.id });
  tell(school.principalId, 'school_teacher_invitation_declined', 'Invitation refusée',
    `${actor.displayName} a refusé votre invitation à rejoindre ${quoted(school)}.`, '/espace/ecole?onglet=membres');
  return { declined: true };
}

// ---------------------------------------------------------------------------------------------------------------------
// Suivi : accès, camarades, classement
// ---------------------------------------------------------------------------------------------------------------------

/** Accès aux pages d'une école : administration toujours, membre actif sinon 403. */
function view(actor: UserRec, schoolId: string) {
  const school = data().schools.find((item) => item.id === schoolId);
  if (!school) throw notFound('École introuvable.');
  if (actor.role === 'admin') return { school, role: 'admin' as const };
  const member = activeMember(school, actor.id);
  if (!member) throw forbidden(MEMBERS_ONLY);
  return { school, role: member.role };
}

interface Candidate { id: string; name: string; photoUrl: string | null; level: LevelCode | null; progress: number | null; week: number; hidden: boolean }
function candidates(school: SchoolRec): Candidate[] {
  return school.members.filter((member) => member.status === 'active' && member.role === 'learner').map((member) => {
    const stats = statsOf(member.id);
    return { id: member.id, name: shortName(nameOf(member.id)), photoUrl: photoOf(member.id), level: stats.targetLevel, progress: stats.progress,
      week: stats.week, hidden: data().rankingHidden.includes(member.id) };
  });
}

function weekStart() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date.toISOString();
}

/** Refus d'une conversation entre élèves (`SchoolRules.checkPeer`), ou null si l'appelant peut écrire. */
function peerRefusal(actor: UserRec, otherId: string): HttpError | null {
  if (actor.role !== 'learner') return new HttpError(403, 'FORBIDDEN', PEERS_LEARNERS);
  if (actor.id === otherId) return new HttpError(400, 'INVALID_INPUT', 'Vous ne pouvez pas vous écrire à vous-même.');
  const mineNow = membershipOf(actor.id);
  if (!mineNow || mineNow.member.status !== 'active') return new HttpError(403, 'FORBIDDEN', 'Rejoignez une école pour écrire à vos camarades.');
  const other = activeMember(mineNow.school, otherId);
  if (!other || other.role !== 'learner') return new HttpError(403, 'FORBIDDEN', 'Vous ne pouvez écrire qu’aux élèves de votre école.');
  if (!mineNow.school.settings.peerMessages) return new HttpError(409, 'CONFLICT', 'Les messages entre élèves sont désactivés dans cette école.');
  return null;
}

function classmates({ actor, params }: Context) {
  const { school } = view(actor, params[0]);
  const list = candidates(school).filter((item) => !item.hidden || item.id === actor.id)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    .map((item) => ({
      learnerId: item.id, name: item.name, photoUrl: item.photoUrl, targetLevel: item.level, progressPercent: item.progress, weekPoints: item.week,
      me: item.id === actor.id, canMessage: item.id !== actor.id && peerRefusal(actor, item.id) === null,
    }));
  return { schoolId: school.id, weekStart: weekStart(), classmates: list };
}

function ranking({ actor, params, query }: Context) {
  const { school } = view(actor, params[0]);
  if (!school.settings.rankingEnabled) throw conflict('Le classement est désactivé dans cette école.');
  const period = query.get('period') || 'progress';
  if (period !== 'progress' && period !== 'week') throw invalid('Période inconnue : progress (progression) ou week (cette semaine).');
  const asked = query.get('level');
  if (asked && !/^[ABC][12]$/.test(asked)) throw invalid('Niveau visé invalide : A1 à C2.');
  const all = candidates(school);
  const levels = levelCodes.filter((code) => all.some((item) => item.level === code));
  const own = all.find((item) => item.id === actor.id)?.level ?? null;
  const level = (asked as LevelCode | null) ?? (own && levels.includes(own) ? own : levels[0] ?? null);
  const valueOf = (item: Candidate) => (period === 'week' ? item.week : item.progress ?? 0);
  const shown = all.filter((item) => item.level === level && (!item.hidden || item.id === actor.id)
    && (period === 'week' || item.progress !== null))
    .sort((a, b) => valueOf(b) - valueOf(a) || a.name.localeCompare(b.name, 'fr'));
  let rank = 0;
  const rows = shown.map((item, index) => {
    if (index === 0 || valueOf(shown[index - 1]) !== valueOf(item)) rank = index + 1;
    return { rank, learnerId: item.id, name: item.name, photoUrl: item.photoUrl, value: valueOf(item), me: item.id === actor.id };
  });
  return { schoolId: school.id, level, period, levels, weekStart: weekStart(), hidden: data().rankingHidden.includes(actor.id), rows };
}

function rankingSetting({ actor }: Context) {
  if (actor.role !== 'learner') throw forbidden('Seuls les élèves figurent au classement.');
  return { hidden: data().rankingHidden.includes(actor.id) };
}

function saveRankingSetting({ actor, body }: Context) {
  if (typeof body.hidden !== 'boolean') throw invalid('Indiquez hidden (vrai ou faux).');
  if (actor.role !== 'learner') throw forbidden('Seuls les élèves figurent au classement.');
  const others = data().rankingHidden.filter((id) => id !== actor.id);
  data().rankingHidden = body.hidden ? [...others, actor.id] : others;
  return { hidden: body.hidden };
}

// ---------------------------------------------------------------------------------------------------------------------
// Suivi : fil de l'école
// ---------------------------------------------------------------------------------------------------------------------

function postView(actor: UserRec, school: SchoolRec, post: WallRec, moderator: boolean) {
  const member = school.members.find((item) => item.id === post.authorId);
  const authorRole = school.principalId === post.authorId ? 'principal' : member?.role === 'learner' ? 'learner' : 'teacher';
  const full = nameOf(post.authorId);
  return {
    id: post.id, schoolId: school.id, authorId: post.authorId, authorName: authorRole === 'learner' ? shortName(full) : full, authorRole,
    authorPhotoUrl: photoOf(post.authorId), text: post.hidden && !moderator ? HIDDEN_TEXT : post.text, createdAt: post.createdAt, hidden: post.hidden,
    mine: post.authorId === actor.id, canHide: moderator && !post.hidden,
  };
}
const cursorOf = (post: WallRec) => `${new Date(post.createdAt).getTime() * 1000}_${post.id}`;

function wall({ actor, params, query }: Context) {
  const { school, role } = view(actor, params[0]);
  if (!school.settings.wallEnabled) throw conflict('Le fil de l’école est désactivé.');
  const moderator = role === 'admin' || role === 'teacher';
  const posts = data().wall.filter((post) => post.schoolId === school.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const cursor = query.get('cursor');
  if (cursor && !/^\d{1,19}_[0-9a-f-]{36}$/.test(cursor)) throw invalid('Curseur invalide.');
  const start = cursor ? posts.findIndex((post) => cursorOf(post) === cursor) + 1 : 0;
  const page = posts.slice(start, start + WALL_PAGE);
  const more = start + WALL_PAGE < posts.length;
  return {
    posts: page.map((post) => postView(actor, school, post, moderator)), nextCursor: more && page.length ? cursorOf(page[page.length - 1]) : null,
    canPost: role !== 'admin', canModerate: moderator, unread: role === 'admin' ? 0 : wallUnread(school, actor.id),
  };
}

/**
 * Publications des autres membres, visibles, non lues (EVO-145, comme SchoolStore.wallUnread) : après la dernière lue, sinon
 * l'arrivée dans l'école, et sur 14 jours au plus.
 */
const WALL_UNREAD_DAYS = 14;
function wallUnread(school: SchoolRec, readerId: string) {
  const member = school.members.find((item) => item.id === readerId);
  const floor = new Date(Date.now() - WALL_UNREAD_DAYS * 86_400_000).toISOString();
  const since = [data().wallReads?.[`${school.id}:${readerId}`] ?? member?.joinedAt ?? '', floor].sort().at(-1) ?? floor;
  return data().wall.filter((post) => post.schoolId === school.id && post.authorId !== readerId && !post.hidden && post.createdAt > since).length;
}
function readWall({ actor, body, params }: Context) {
  const { school, role } = view(actor, params[0]);
  if (!school.settings.wallEnabled) throw conflict('Le fil de l’école est désactivé.');
  if (typeof body.upTo !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.upTo)) throw invalid('Indiquez la publication lue (upTo).');
  const post = data().wall.find((item) => item.id === body.upTo && item.schoolId === school.id);
  if (!post) throw notFound('Publication introuvable.');
  if (role === 'admin') return { unread: 0 };
  const reads = (data().wallReads ??= {});
  const key = `${school.id}:${actor.id}`;
  if (!reads[key] || reads[key] < post.createdAt) reads[key] = post.createdAt;
  return { unread: wallUnread(school, actor.id) };
}

function publish({ actor, body, params }: Context) {
  const { school, role } = view(actor, params[0]);
  if (!school.settings.wallEnabled) throw conflict('Le fil de l’école est désactivé.');
  if (role === 'admin') throw forbidden('L’administration lit et modère le fil sans y publier.');
  const text = postText(body.text, 'La publication');
  const clientId = clientIdOf(body.clientId);
  const replay = data().wall.find((post) => post.authorId === actor.id && post.clientId === clientId);
  if (replay) return { status: 200, body: postView(actor, school, replay, role === 'teacher') };
  if (data().wall.filter((post) => post.authorId === actor.id && Date.now() - Date.parse(post.createdAt) < BURST_MS).length >= BURST) {
    throw conflict('Trop de publications en peu de temps : réessayez dans quelques minutes.');
  }
  const post: WallRec = { id: newId(), schoolId: school.id, authorId: actor.id, text, createdAt: now(), hidden: false, clientId };
  data().wall.push(post);
  // EVO-146 (WallNotices) : chaque membre actif sauf l'auteur, sans le texte de la publication.
  for (const member of new Set([school.principalId, ...school.members.filter((item) => item.status === 'active').map((item) => item.id)])) {
    if (member === actor.id) continue;
    const learner = school.members.find((item) => item.id === member)?.role === 'learner' ? member : null;
    notify(member, 'school_post', `Nouvelle publication dans « ${school.name} »`, `${nameOf(actor.id)} a publié dans le fil de l’école.`,
      '/espace/messages?onglet=ecole', learner, post.id);
  }
  return { status: 201, body: postView(actor, school, post, role === 'teacher') };
}

function hidePost({ actor, params }: Context) {
  const { school, role } = view(actor, params[0]);
  if (role !== 'admin' && role !== 'teacher') throw forbidden('Seuls les professeurs de l’école et l’administration masquent une publication.');
  const post = data().wall.find((item) => item.id === params[1] && item.schoolId === school.id);
  if (!post) throw notFound('Publication introuvable.');
  post.hidden = true;
  // EVO-146 : ses avis non lus disparaissent ; l'auteur est prévenu si un autre l'a masquée.
  retractNotices('school_post', post.id);
  if (post.authorId !== actor.id) {
    notify(post.authorId, 'school_post_hidden', 'Votre publication a été masquée',
      'La modération de l’école l’a retirée du fil : elle n’est plus visible des élèves.', '/espace/messages?onglet=ecole', null);
  }
  return postView(actor, school, post, true);
}

// ---------------------------------------------------------------------------------------------------------------------
// Suivi : messages entre élèves
// ---------------------------------------------------------------------------------------------------------------------

const between = (a: string, b: string) => data().peers.filter((item) => (item.fromId === a && item.toId === b) || (item.fromId === b && item.toId === a))
  .sort((x, y) => x.sentAt.localeCompare(y.sentAt));
const unreadFrom = (me: string, other: string) => data().peers.filter((item) => item.fromId === other && item.toId === me && !item.readAt).length;
const preview = (text: string) => ([...text].length > 140 ? `${[...text].slice(0, 139).join('')}…` : text);

function requirePeerCaller(actor: UserRec) {
  if (actor.role !== 'learner') throw forbidden(PEERS_LEARNERS);
}

/** Accès à une conversation : écriture, sinon lecture seule (raison) si elle garde des messages, sinon le refus. */
function peerAccess(actor: UserRec, otherId: string, hasMessages: boolean) {
  requirePeerCaller(actor);
  const refusal = peerRefusal(actor, otherId);
  if (!refusal) return { canWrite: true, readOnlyReason: null as string | null };
  if (!hasMessages || actor.id === otherId) throw refusal;
  return { canWrite: false, readOnlyReason: refusal.message };
}

function threadView(actor: UserRec, otherId: string) {
  const messages = between(actor.id, otherId);
  const last = messages[messages.length - 1];
  const access = peerAccess(actor, otherId, messages.length > 0);
  return {
    learnerId: otherId, name: shortName(nameOf(otherId)), photoUrl: photoOf(otherId),
    lastMessage: last ? { id: last.id, mine: last.fromId === actor.id, preview: last.hidden ? HIDDEN_TEXT : preview(last.text), sentAt: last.sentAt } : null,
    unread: unreadFrom(actor.id, otherId), ...access,
  };
}

function peerView(actor: UserRec, message: PeerRec) {
  return {
    id: message.id, authorId: message.fromId, authorName: shortName(nameOf(message.fromId)), text: message.hidden ? HIDDEN_TEXT : message.text,
    sentAt: message.sentAt, mine: message.fromId === actor.id, readByOther: message.fromId === actor.id && Boolean(message.readAt), hidden: message.hidden,
  };
}

function peerThreads({ actor }: Context) {
  requirePeerCaller(actor);
  const others = new Map<string, string>();
  for (const message of data().peers) {
    const other = message.fromId === actor.id ? message.toId : message.toId === actor.id ? message.fromId : null;
    if (other && (others.get(other) ?? '') < message.sentAt) others.set(other, message.sentAt);
  }
  const threads = [...others.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([other]) => threadView(actor, other));
  return { threads };
}

function knownLearner(id: string) {
  if (!userById(id) && !data().people[id]) throw notFound('Élève introuvable.');
}

function peerPage({ actor, params, query }: Context) {
  knownLearner(params[0]);
  const all = between(actor.id, params[0]);
  const thread = threadView(actor, params[0]);
  const before = query.get('before');
  const older = before ? all.filter((item) => item.sentAt < before) : all;
  const limit = Math.min(50, Math.max(1, Number(query.get('limit')) || PEER_PAGE));
  const page = older.slice(Math.max(0, older.length - limit));
  return { thread, messages: page.map((item) => peerView(actor, item)), nextBefore: older.length > page.length && page.length ? page[0].sentAt : null };
}

function sendPeer({ actor, body, params }: Context) {
  knownLearner(params[0]);
  const hasMessages = between(actor.id, params[0]).length > 0;
  const access = peerAccess(actor, params[0], hasMessages);
  if (!access.canWrite) throw conflict(access.readOnlyReason ?? 'Vous ne pouvez pas écrire à cet élève.');
  const text = postText(body.text, 'Le message');
  const clientId = clientIdOf(body.clientId);
  const replay = data().peers.find((item) => item.fromId === actor.id && item.clientId === clientId);
  if (replay) return { status: 200, body: peerView(actor, replay) };
  if (data().peers.filter((item) => item.fromId === actor.id && Date.now() - Date.parse(item.sentAt) < BURST_MS).length >= BURST) {
    throw conflict('Trop de messages envoyés en peu de temps : réessayez dans quelques minutes.');
  }
  const school = membershipOf(actor.id)?.school;
  const message: PeerRec = { id: newId(), schoolId: school?.id ?? '', fromId: actor.id, toId: params[0], text, sentAt: now(), readAt: null, clientId, hidden: false };
  data().peers.push(message);
  return { status: 201, body: peerView(actor, message) };
}

function readPeer({ actor, body, params }: Context) {
  knownLearner(params[0]);
  const messages = between(actor.id, params[0]);
  peerAccess(actor, params[0], messages.length > 0);
  const upTo = messages.find((item) => item.id === body.upTo);
  if (typeof body.upTo !== 'string' || !/^[0-9a-fA-F-]{36}$/.test(body.upTo)) throw invalid('Indiquez le dernier message lu (upTo).');
  if (!upTo) throw notFound('Message introuvable.');
  for (const item of messages) if (item.toId === actor.id && !item.readAt && item.sentAt <= upTo.sentAt) item.readAt = now();
  return { unread: unreadFrom(actor.id, params[0]) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Compléments par next()
// ---------------------------------------------------------------------------------------------------------------------

async function mapNext<T>(context: Context, change: (payload: T) => T | void) {
  const result = await context.next();
  const wrapped = typeof result === 'object' && result !== null && 'status' in result && 'body' in result && Object.keys(result).length === 2;
  const payload = (wrapped ? (result as { body: unknown }).body : result) as T;
  if (!payload) return result;
  const changed = change(payload) ?? payload;
  return wrapped ? { ...(result as { status: number }), body: changed } : changed;
}

/** `school` du profil : école active ou demande en attente, avec son rôle, sa couleur et son logo. */
const withSchool = (context: Context) => mapNext<Json>(context, (profile) => {
  if (profile.id !== context.actor.id) return;
  const current = membershipOf(context.actor.id);
  const school = current ? {
    id: current.school.id, name: current.school.name, role: roleIn(current.school, current.member), status: current.member.status,
    color: current.school.color, logoUrl: current.school.logoUrl,
  } : null;
  return { ...profile, school };
});

const schoolIdOf = (id: unknown) => {
  if (typeof id !== 'string') return null;
  const current = membershipOf(id);
  return current?.member.status === 'active' ? current.school.id : null;
};
const withLearnerSchools = (context: Context) => mapNext<Json[]>(context, (rows) => (Array.isArray(rows)
  ? rows.map((row) => (row && typeof row === 'object' ? { ...row, schoolId: schoolIdOf(row.id) } : row)) : rows));

/** POST /invitations `schoolId` : professeur actif de cette école, invitation d'élève ; gardée avec l'invitation. */
async function inviteToSchool(context: Context) {
  const { actor, body } = context;
  const schoolId = body.schoolId;
  if (schoolId === undefined || schoolId === null) return context.next();
  if (body.role !== 'learner' || actor.role !== 'teacher') throw invalid('Seul un professeur d’une école invite un élève dans son école.');
  const school = typeof schoolId === 'string' ? data().schools.find((item) => item.id === schoolId) : undefined;
  if (!school || !teaches(school, actor.id)) throw forbidden('Vous n’enseignez pas dans cette école, ou elle n’est pas active.');
  delete body.schoolId;
  return mapNext<Json>(context, (invitation) => {
    if (typeof invitation.id === 'string') data().invitations[invitation.id] = school.id;
    return { ...invitation, schoolId: school.id };
  });
}
const withInvitationSchools = (context: Context) => mapNext<Json[]>(context, (rows) => (Array.isArray(rows)
  ? rows.map((row) => (row && typeof row === 'object' ? { ...row, schoolId: data().invitations[String(row.id)] ?? null } : row)) : rows));

/** Cloche de l'élève : messages non lus de ses camarades (`peers`, lien vers l'onglet « Messages » de l'école). */
const withPeers = (context: Context) => mapNext<Json>(context, (summary) => {
  if (context.actor.role !== 'learner') return;
  const count = data().peers.filter((item) => item.toId === context.actor.id && !item.readAt).length;
  if (!count) return;
  const todo = Array.isArray(summary.todo) ? summary.todo : [];
  return { ...summary, total: Number(summary.total ?? 0) + count, todo: [...todo, { kind: 'peers', count, link: '/espace/messages?onglet=personnes', detail: null }] };
});

/** EVO-146 : cloche du principal, demandes d'adhésion en attente dans son école (`school_requests`). */
const withSchoolRequests = (context: Context) => mapNext<Json>(context, (summary) => {
  if (context.actor.role !== 'teacher') return;
  const count = data().schools.filter((school) => school.principalId === context.actor.id)
    .reduce((sum, school) => sum + school.members.filter((member) => member.status === 'pending').length, 0);
  if (!count) return;
  const todo = Array.isArray(summary.todo) ? summary.todo : [];
  return { ...summary, total: Number(summary.total ?? 0) + count, todo: [...todo, { kind: 'school_requests', count, link: '/espace/ecole?onglet=demandes', detail: null }] };
});

/** Cloche du professeur sans école : invitations d'école en attente (`school_invitations`, lien vers « Mon école »). */
const withSchoolInvitations = (context: Context) => mapNext<Json>(context, (summary) => {
  if (context.actor.role !== 'teacher' || membershipOf(context.actor.id)?.member.status === 'active') return;
  const count = receivedInvitations(context.actor).length;
  if (!count) return;
  const todo = Array.isArray(summary.todo) ? summary.todo : [];
  return { ...summary, total: Number(summary.total ?? 0) + count, todo: [...todo, { kind: 'school_invitations', count, link: '/espace/ecole', detail: null }] };
});

/** POST /me/teacher/leave (mock-directory) : l'élève sort de l'école de son professeur ; le profil renvoyé n'a plus d'école. */
async function learnerLeavesTeacher(context: Context) {
  const { actor } = context;
  const previous = actor.teacherId;
  const result = await context.next();
  const left = afterTeacherChange(actor.id, previous) === 'left';
  return left && result && typeof result === 'object' && 'school' in result ? { ...(result as Json), school: null } : result;
}

/** POST /learners/{id}/release et PUT /admin/users/{id}/teacher : l'élève suit le changement de professeur. */
async function teacherChanged(context: Context) {
  const learnerId = context.params[0];
  const previous = userById(learnerId)?.teacherId ?? null;
  const result = await context.next();
  afterTeacherChange(learnerId, previous);
  return result;
}

/** POST /teacher-requests/{id}/accept (mock-directory) : l'élève rejoint l'école de son nouveau professeur. */
async function directoryRequestAccepted(context: Context) {
  const result = await context.next();
  const learner = result && typeof result === 'object' ? (result as Json).learner : null;
  const learnerId = learner && typeof learner === 'object' ? (learner as Json).id : null;
  if (typeof learnerId === 'string') afterTeacherChange(learnerId, null);
  return result;
}

/** Ressources d'école (EVO-126, mock-sessions) : école où le professeur enseigne (adhésion active) et s'il en est le principal. */
export function teachingPlaceOf(teacherId: string) {
  const school = schoolOfTeacher(teacherId);
  return school ? { schoolId: school.id, principal: school.principalId === teacherId } : null;
}

/**
 * Carte d'annuaire (mock-directory) : école du professeur, avec son nom, son logo et sa couleur (EVO-105), ou null.
 */
export function directorySchoolOf(teacherId: string) {
  const school = schoolOfTeacher(teacherId);
  return school ? { id: school.id, name: school.name, logoUrl: school.logoUrl, color: school.color } : null;
}

/**
 * Lot B (EVO-121) : école active d'un compte pour le simulateur des jeux (mot du jour, défis, classements), avec son rôle
 * (principal pour le principal), ses élèves actifs (noms complets) et les élèves retirés du classement ; null sans école.
 */
export function gameSchoolOf(profileId: string) {
  const found = membershipOf(profileId);
  if (!found || found.member.status !== 'active') return null;
  const { school, member } = found;
  return {
    id: school.id, name: school.name, rankingEnabled: school.settings.rankingEnabled,
    role: school.principalId === profileId ? 'principal' as const : member.role,
    learners: school.members.filter((item) => item.status === 'active' && item.role === 'learner')
      .map((item) => ({ id: item.id, name: nameOf(item.id) })),
    hidden: [...data().rankingHidden],
  };
}

/**
 * EVO-151 : ce que le profil d'un camarade lit de l'école (comme Suivi) : nom complet, niveau visé, part du parcours faite,
 * points de la semaine, retrait du classement, et si l'appelant peut lui écrire (règles des messages entre élèves).
 */
export function schoolMateOf(actor: UserRec, learnerId: string) {
  const stats = statsOf(learnerId);
  return {
    name: nameOf(learnerId), photoUrl: photoOf(learnerId), targetLevel: stats.targetLevel, progress: stats.progress, week: stats.week,
    hidden: data().rankingHidden.includes(learnerId), canMessage: actor.id !== learnerId && peerRefusal(actor, learnerId) === null,
  };
}

/** POST /reports : message entre élèves ou publication du fil, lus avec les droits de l'appelant (pas les siens). */
function reportSchoolContent(context: Context) {
  const { actor, body } = context;
  const target = (typeof body.target === 'object' && body.target !== null ? body.target : null) as Json | null;
  if (target?.kind === 'peer_message') {
    const message = data().peers.find((item) => item.id === target.peerMessageId && (item.fromId === actor.id || item.toId === actor.id));
    if (!message) throw notFound('Ce message est introuvable.');
    if (message.fromId === actor.id) throw invalid('Vous ne pouvez pas signaler votre propre message.');
    if (message.hidden) throw notFound('Ce message est introuvable.');
    return createSchoolReport(actor, body, { kind: 'peer_message', id: message.id, text: message.text });
  }
  if (target?.kind === 'wall_post') {
    const post = data().wall.find((item) => item.id === target.wallPostId);
    if (!post) throw notFound('Publication introuvable.');
    view(actor, post.schoolId);
    if (post.authorId === actor.id) throw invalid('Vous ne pouvez pas signaler votre propre message.');
    if (post.hidden) throw notFound('Publication introuvable.');
    return createSchoolReport(actor, body, { kind: 'wall_post', id: post.id, text: post.text });
  }
  return context.next();
}

const SCHOOL = `^/schools/${UUID}`;
export const routes: Route[] = [
  // Identités
  ['GET', /^\/schools\/mine$/, mine],
  ['GET', /^\/schools\/search$/, search],
  ['POST', /^\/schools$/, create],
  ['POST', /^\/schools\/join$/, joinByCode],
  ['POST', /^\/schools\/requests\/cancel$/, cancelRequest],
  ['PUT', new RegExp(`${SCHOOL}$`), update],
  ['POST', new RegExp(`${SCHOOL}/requests$`), requestJoin],
  ['POST', new RegExp(`${SCHOOL}/requests/${UUID}/accept$`), decide('accept')],
  ['POST', new RegExp(`${SCHOOL}/requests/${UUID}/refuse$`), decide('refuse')],
  ['POST', new RegExp(`${SCHOOL}/members/${UUID}/remove$`), removeMember],
  ['POST', new RegExp(`${SCHOOL}/leave$`), leave],
  ['PUT', new RegExp(`${SCHOOL}/settings$`), changeSettings],
  ['POST', new RegExp(`${SCHOOL}/code$`), regenerateCode],
  ['POST', new RegExp(`${SCHOOL}/principal$`), changePrincipal],
  ['PUT', new RegExp(`${SCHOOL}/learners/${UUID}/referent$`), changeReferent],
  ['PUT', new RegExp(`${SCHOOL}/logo$`), setLogo],
  // Vague 2 : rattachement des élèves, invitations de professeurs (EVO-103, EVO-104)
  ['GET', /^\/schools\/join-impact$/, joinImpact],
  ['GET', new RegExp(`${SCHOOL}/teacher-invitations$`), listTeacherInvitations],
  ['POST', new RegExp(`${SCHOOL}/teacher-invitations$`), inviteTeacher],
  ['POST', new RegExp(`${SCHOOL}/teacher-invitations/${UUID}/cancel$`), cancelTeacherInvitation],
  ['POST', new RegExp(`${SCHOOL}/teacher-invitations/${UUID}/resend$`), resendTeacherInvitation],
  ['GET', /^\/me\/school-invitations$/, myInvitations],
  ['POST', new RegExp(`^/me/school-invitations/${UUID}/accept$`), acceptInvitation],
  ['POST', new RegExp(`^/me/school-invitations/${UUID}/decline$`), declineInvitation],
  // Suivi
  ['GET', new RegExp(`${SCHOOL}/classmates$`), classmates],
  ['GET', new RegExp(`${SCHOOL}/ranking$`), ranking],
  ['GET', new RegExp(`${SCHOOL}/wall$`), wall],
  ['POST', new RegExp(`${SCHOOL}/wall$`), publish],
  ['POST', new RegExp(`${SCHOOL}/wall/read$`), readWall],
  ['POST', new RegExp(`${SCHOOL}/wall/${UUID}/hide$`), hidePost],
  ['GET', /^\/me\/ranking$/, rankingSetting],
  ['PUT', /^\/me\/ranking$/, saveRankingSetting],
  ['GET', /^\/peers\/threads$/, peerThreads],
  ['GET', new RegExp(`^/peers/${UUID}/messages$`), peerPage],
  ['POST', new RegExp(`^/peers/${UUID}/messages$`), sendPeer],
  ['POST', new RegExp(`^/peers/${UUID}/read$`), readPeer],
  // Compléments
  ['GET', /^\/me$/, withSchool],
  ['PUT', /^\/me\/(profile|teacher-profile|language|native-language)$/, withSchool],
  ['GET', /^\/learners$/, withLearnerSchools],
  ['POST', /^\/invitations$/, inviteToSchool],
  ['GET', /^\/invitations$/, withInvitationSchools],
  ['GET', /^\/notifications\/summary$/, withPeers],
  ['GET', /^\/notifications\/summary$/, withSchoolInvitations],
  ['GET', /^\/notifications\/summary$/, withSchoolRequests],
  ['POST', /^\/reports$/, reportSchoolContent],
  ['POST', /^\/me\/teacher\/leave$/, learnerLeavesTeacher],
  ['POST', new RegExp(`^/learners/${UUID}/release$`), teacherChanged],
  ['PUT', new RegExp(`^/admin/users/${UUID}/teacher$`), teacherChanged],
  ['POST', new RegExp(`^/teacher-requests/${UUID}/accept$`), directoryRequestAccepted],
];
