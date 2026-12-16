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
 *   Lina Garcia (A2, moins de 15 ans : pas de messages privés). Classement A2 « Cette semaine » : Samuel et Lina ex æquo.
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
 * Écarts assumés : les membres fictifs n'existent que dans les écoles (ni comptes, ni `/learners`) ; Nora a moins de
 * 15 ans pour mock-followers mais pas ici (les messages entre élèves se montrent avec elle) ; le référent choisi dans
 * l'école et le départ d'un élève ne changent pas le professeur du compte (`teacherId`) ; une invitation avec `schoolId`
 * est gardée sans activation simulée.
 */
import type { Context, Json, Route, UserRec } from './mock-api';
import { conflict, extensionState, fixedId, forbidden, HttpError, IDS, invalid, newId, notFound, now, userById, UUID } from './mock-api';
import { mockAvailablePhoto, mockPhotoOf } from './mock-profile';
import { createSchoolReport } from './mock-reports';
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
interface SchoolData {
  schools: SchoolRec[]; people: Record<string, PersonRec>; rankingHidden: string[]; wall: WallRec[]; peers: PeerRec[];
  invitations: Record<string, string>;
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
  return { status: 201, body: detail(school, actor.id) };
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
    }
    return detail(school, actor.id);
  };
}

function requirePrincipal(school: SchoolRec, actor: UserRec) {
  if (school.principalId !== actor.id || !activeMember(school, actor.id)) throw forbidden(PRINCIPAL_ONLY);
}

/** Élèves d'un professeur qui part : repris par le principal. */
function handOver(school: SchoolRec, teacherId: string) {
  for (const member of school.members) if (member.referentId === teacherId) member.referentId = school.principalId;
}

function removeMember({ actor, params }: Context) {
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  const target = activeMember(school, params[1]);
  if (!target) throw notFound('Membre introuvable.');
  if (target.id === actor.id) throw conflict('Vous ne pouvez pas vous retirer vous-même : quittez l’école.');
  school.members = school.members.filter((member) => member !== target);
  if (target.role === 'teacher') handOver(school, target.id);
  return detail(school, actor.id);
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
    return { left: true, schoolDeleted: true };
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
  return detail(school, actor.id);
}

function regenerateCode({ actor, params }: Context) {
  const school = schoolById(params[0]);
  requirePrincipal(school, actor);
  if (!school.settings.codeEnabled) throw conflict('Activez d’abord le code d’invitation dans les réglages de l’école.');
  school.inviteCode = newCode();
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
    return detail(school, actor.id);
  }
  if (typeof body.photoId !== 'string' || !/^[0-9a-fA-F-]{36}$/.test(body.photoId)) throw invalid('Indiquez la photo du logo (photoId) ou null.');
  const url = mockAvailablePhoto(body.photoId, actor.id);
  if (!url) throw conflict('Cette photo n’est plus disponible : recommencez l’envoi.');
  school.logoUrl = url;
  return detail(school, actor.id);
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
  if (under15(actor.id)) return new HttpError(409, 'CONFLICT', 'Les messages privés entre élèves ne sont pas ouverts aux élèves de moins de 15 ans.');
  if (actor.id === otherId) return new HttpError(400, 'INVALID_INPUT', 'Vous ne pouvez pas vous écrire à vous-même.');
  const mineNow = membershipOf(actor.id);
  if (!mineNow || mineNow.member.status !== 'active') return new HttpError(403, 'FORBIDDEN', 'Rejoignez une école pour écrire à vos camarades.');
  const other = activeMember(mineNow.school, otherId);
  if (!other || other.role !== 'learner') return new HttpError(403, 'FORBIDDEN', 'Vous ne pouvez écrire qu’aux élèves de votre école.');
  if (!mineNow.school.settings.peerMessages) return new HttpError(409, 'CONFLICT', 'Les messages entre élèves sont désactivés dans cette école.');
  if (under15(otherId)) return new HttpError(409, 'CONFLICT', 'Cet élève a moins de 15 ans : les messages privés ne lui sont pas ouverts.');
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
    canPost: role !== 'admin', canModerate: moderator,
  };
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
  return { status: 201, body: postView(actor, school, post, role === 'teacher') };
}

function hidePost({ actor, params }: Context) {
  const { school, role } = view(actor, params[0]);
  if (role !== 'admin' && role !== 'teacher') throw forbidden('Seuls les professeurs de l’école et l’administration masquent une publication.');
  const post = data().wall.find((item) => item.id === params[1] && item.schoolId === school.id);
  if (!post) throw notFound('Publication introuvable.');
  post.hidden = true;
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
  if (under15(actor.id)) throw conflict('Les messages privés entre élèves ne sont pas ouverts aux élèves de moins de 15 ans.');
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
  if (context.actor.role !== 'learner' || under15(context.actor.id)) return;
  const count = data().peers.filter((item) => item.toId === context.actor.id && !item.readAt).length;
  if (!count) return;
  const todo = Array.isArray(summary.todo) ? summary.todo : [];
  return { ...summary, total: Number(summary.total ?? 0) + count, todo: [...todo, { kind: 'peers', count, link: '/espace/ecole?onglet=messages', detail: null }] };
});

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
  // Suivi
  ['GET', new RegExp(`${SCHOOL}/classmates$`), classmates],
  ['GET', new RegExp(`${SCHOOL}/ranking$`), ranking],
  ['GET', new RegExp(`${SCHOOL}/wall$`), wall],
  ['POST', new RegExp(`${SCHOOL}/wall$`), publish],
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
  ['POST', /^\/reports$/, reportSchoolContent],
];
