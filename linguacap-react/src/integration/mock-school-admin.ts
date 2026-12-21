/*
 * Simulateur · écoles à l'inscription et dans l'administration (EVO-098), aux formes de public-schools.ts et
 * admin-schools.ts, avec les messages d'Identités (SchoolRules, AdminSchoolResource, SchoolStore). Données partagées :
 * mock-school-data.ts.
 *
 * - Sans session : `GET /public/schools?q=` (2 caractères au moins, écoles actives et visibles, 20 au plus) et
 *   `GET /public/schools/code/{code}` (code actif d'une école active, sinon 404 « Code inconnu. »).
 * - Inscription : `POST /public/signup` et `POST /signup/completion` acceptent `school` (intention : create, join, code)
 *   et `analyticsConsent` (vrai ou faux), contrôlés ici avant mock-account.ts (400 et 409 explicites). Une demande par
 *   e-mail garde son intention (le simulateur n'envoie aucun e-mail : le compte ne s'ouvre pas) ; une inscription
 *   terminée avec Google ouvre le compte : l'intention est appliquée aussitôt (école créée avec son principal, demande en
 *   attente, ou entrée par le code avec le principal pour référent) et l'accord d'analyse est enregistré.
 * - Administration (toute l'administration lit ; « schools.manage » agit) : `GET /admin/schools?q=&status=`,
 *   `GET /admin/schools/{id}`, `PUT /admin/schools/{id}` `{ name?, description?, color? }`, `POST …/suspend` `{ reason }`,
 *   `POST …/reactivate` `{ reason? }`, `POST …/deletion` `{ reason }`, `POST …/principal` `{ memberId }`,
 *   `POST …/members/{memberId}/remove` `{ reason }` (EVO-104 : jamais le principal ; recopié dans mock-schools). La fiche
 *   porte `teacherInvitations` (invitations de professeurs du principal, tenues par mock-schools). Chaque action est
 *   écrite au journal (mock-journal.ts), sauf celles du supra administrateur.
 */
import {
  conflict, forbidden, invalid, mockAccounts, newId, notFound, now, UUID, userById, type Context, type Json, type Route, type UserRec,
} from './mock-api';
import { activeRightsOf } from './mock-admins';
import { recordJournal } from './mock-journal';
import { recordAnalyticsConsent } from './mock-consent';
import { removeMemberByAdmin, teacherInvitationsOf } from './mock-schools';
import { schoolColors, type SchoolColor } from '../design/palette';
import {
  activeMembers, defaultSettings, folded, memberName, membershipOf, personView, principalOf, schoolById, schoolData, type MemberRec,
  type SchoolRec,
} from './mock-school-data';

const NOT_FOUND = 'École introuvable.';
const SUSPENDED = 'Cette école est suspendue.';
const DELETED = 'Cette école a été supprimée.';
const NAME_TAKEN = 'Ce nom d’école est déjà pris.';
const UNKNOWN_CODE_SIGNUP = 'Ce code d’école est inconnu : vérifiez-le ou inscrivez-vous sans école.';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const forbiddenCharacter = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/;

// ---------------------------------------------------------------------------------------------------------------------
// Contrôles (SchoolRules)
// ---------------------------------------------------------------------------------------------------------------------

function checkName(value: unknown): string {
  if (value !== undefined && value !== null && typeof value !== 'string') throw invalid('Champ invalide : name.');
  const name = (typeof value === 'string' ? value : '').replace(/[\s  -   　]+/g, ' ').trim();
  if (forbiddenCharacter.test(name)) throw invalid('Le nom de l’école contient des caractères non autorisés.');
  const length = [...name].length;
  if (length < 3 || length > 80) throw invalid('Le nom de l’école doit contenir entre 3 et 80 caractères.');
  if (!/\p{L}/u.test(name)) throw invalid('Le nom de l’école doit contenir au moins une lettre.');
  return name;
}

function checkDescription(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw invalid('Champ invalide : description.');
  const text = value.replace(/\r\n?/g, '\n').replace(/[ \t ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if ([...text].some((char) => char !== '\n' && char !== '\t' && forbiddenCharacter.test(char))) {
    throw invalid('La description contient des caractères non autorisés.');
  }
  if ([...text].length > 1000) throw invalid('La description doit tenir en 1000 caractères.');
  return text;
}

function checkQuery(value: string | null): string {
  const query = (value ?? '').replace(/\s+/g, ' ').trim();
  if (forbiddenCharacter.test(query)) throw invalid('La recherche contient des caractères non autorisés.');
  if ([...query].length < 2) throw invalid('Saisissez au moins 2 caractères.');
  if ([...query].length > 80) throw invalid('La recherche doit tenir en 80 caractères.');
  return query;
}

function fields(body: Json, allowed: string[]) {
  const unknown = Object.keys(body).find((key) => !allowed.includes(key));
  if (unknown) throw invalid(`Champ inconnu : ${unknown}.`);
}

function textField(body: Json, field: string): string | null {
  const value = body[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw invalid(`Champ invalide : ${field}.`);
  return value;
}

/** Code saisi : espaces et tirets retirés, majuscules ; null s'il n'a pas la forme d'un code. */
function normalizeCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.replace(/[\s-]/g, '').toUpperCase();
  return code.length === 8 && [...code].every((char) => CODE_ALPHABET.includes(char)) ? code : null;
}

const nameTaken = (name: string, except: string | null) => schoolData().schools
  .some((school) => school.status !== 'deleted' && school.id !== except && folded(school.name) === folded(name));

/** École active dont le code est actif. */
const schoolOfCode = (code: string) => schoolData().schools
  .find((school) => school.status !== 'deleted' && school.inviteCode === code && school.settings.codeEnabled);

// ---------------------------------------------------------------------------------------------------------------------
// Vues
// ---------------------------------------------------------------------------------------------------------------------

const teachersOf = (school: SchoolRec) => activeMembers(school).filter((member) => member.role !== 'learner');
const learnersOf = (school: SchoolRec) => activeMembers(school).filter((member) => member.role === 'learner');
const requestsOf = (school: SchoolRec) => school.members.filter((member) => member.status === 'pending');

function card(school: SchoolRec) {
  return { id: school.id, name: school.name, description: school.description, color: school.color, logoUrl: school.logoUrl,
    teacherCount: teachersOf(school).length, learnerCount: learnersOf(school).length };
}

function adminRow(school: SchoolRec) {
  const principal = principalOf(school);
  return {
    id: school.id, name: school.name, color: school.color, logoUrl: school.logoUrl, status: school.status, listed: school.settings.listed,
    principal: principal ? personView(principal) : null, teacherCount: teachersOf(school).length, learnerCount: learnersOf(school).length,
    pendingRequests: requestsOf(school).length, createdAt: school.createdAt,
  };
}

const memberView = (member: MemberRec) => ({ ...personView(member), role: member.role, joinedAt: member.joinedAt,
  referentId: member.role === 'learner' ? member.referentId : null });
const requestView = (member: MemberRec) => ({ memberId: member.profileId, displayName: memberName(member), photoUrl: personView(member).photoUrl,
  role: member.role === 'learner' ? 'learner' : 'teacher', message: member.message, requestedAt: member.requestedAt });

function adminDetail(school: SchoolRec) {
  return {
    ...adminRow(school), description: school.description, settings: { ...school.settings }, inviteCode: school.settings.codeEnabled ? school.inviteCode : null,
    teachers: teachersOf(school).map(memberView), learners: learnersOf(school).map(memberView), requests: requestsOf(school).map(requestView),
    createdBy: school.createdBy, updatedAt: school.updatedAt, suspendedAt: school.suspendedAt, suspensionReason: school.suspensionReason,
    deletedAt: school.deletedAt, deletionReason: school.deletionReason,
    // Invitations de professeurs envoyées par le principal (EVO-104), les 50 dernières : tenues par mock-schools.
    teacherInvitations: teacherInvitationsOf(school.id),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Sans session (inscription)
// ---------------------------------------------------------------------------------------------------------------------

function publicSearch({ query }: Context) {
  const unknown = [...query.keys()].find((key) => key !== 'q');
  if (unknown) throw invalid('Paramètre non autorisé.');
  const q = folded(checkQuery(query.get('q')));
  return schoolData().schools
    .filter((school) => school.status === 'active' && school.settings.listed && folded(school.name).includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    .slice(0, 20)
    .map(card);
}

function publicCode({ params }: Context) {
  const code = normalizeCode(decodeURIComponent(params[0]));
  const school = code ? schoolOfCode(code) : undefined;
  if (!school || school.status !== 'active') throw notFound('Code inconnu.');
  return { id: school.id, name: school.name };
}

// ---------------------------------------------------------------------------------------------------------------------
// Inscription : intention d'école et accord d'analyse
// ---------------------------------------------------------------------------------------------------------------------

interface Intent { action: 'create' | 'join' | 'code'; name?: string; description?: string; schoolId?: string; code?: string }

/** Forme de l'intention (400) puis contrôle « en base » (409), comme SchoolRules.checkIntent et SchoolStore.checkIntent. */
function checkIntent(value: unknown, role: unknown): Intent | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw invalid('L’école doit être un objet JSON.');
  const body = value as Json;
  const action = body.action;
  if (action !== 'create' && action !== 'join' && action !== 'code') throw invalid('Action d’école inconnue : create, join ou code.');
  if (action === 'create') {
    fields(body, ['action', 'name', 'description']);
    if (role !== 'teacher') throw invalid('Seul un professeur crée une école.');
    const name = checkName(body.name);
    const description = checkDescription(body.description);
    if (nameTaken(name, null)) throw conflict(NAME_TAKEN);
    return { action, name, description };
  }
  if (action === 'join') {
    fields(body, ['action', 'schoolId']);
    const id = textField(body, 'schoolId');
    if (!id || !id.trim()) throw invalid('Choisissez l’école à rejoindre.');
    if (!/^[0-9a-f-]{36}$/i.test(id.trim())) throw invalid('Champ invalide : schoolId.');
    const school = schoolById(id.trim().toLowerCase());
    if (!school || school.status === 'deleted') throw conflict('Cette école n’existe plus.');
    if (school.status === 'suspended') throw conflict(SUSPENDED);
    return { action, schoolId: school.id };
  }
  fields(body, ['action', 'code']);
  if (role !== 'learner') throw invalid('Le code d’invitation d’une école est réservé aux élèves.');
  const code = normalizeCode(textField(body, 'code'));
  const school = code ? schoolOfCode(code) : undefined;
  if (!code || !school) throw conflict(UNKNOWN_CODE_SIGNUP);
  if (school.status === 'suspended') throw conflict(SUSPENDED);
  return { action, code, schoolId: school.id };
}

/** Intention appliquée à l'ouverture du compte ; un échec abandonne l'intention sans empêcher l'ouverture. */
function applyIntent(user: UserRec, intent: Intent) {
  const at = now();
  if (intent.action === 'create') {
    if (!intent.name || nameTaken(intent.name, null)) return;
    const id = newId();
    schoolData().schools.push({
      id, name: intent.name, description: intent.description ?? '', color: 'sapin', logoUrl: null, status: 'active', settings: defaultSettings(),
      inviteCode: Array.from({ length: 8 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join(''),
      members: [{ profileId: user.id, name: user.displayName, role: 'principal', status: 'active', requestedAt: at, joinedAt: at, message: '', referentId: null }],
      createdBy: user.id, createdAt: at, updatedAt: at, suspendedAt: null, suspensionReason: '', deletedAt: null, deletionReason: '',
    });
    recordJournal(user.id, 'identity.school_created', 'a créé l’école', { school: id });
    return;
  }
  const school = intent.schoolId ? schoolById(intent.schoolId) : undefined;
  if (!school || school.status !== 'active' || membershipOf(user.id)) return;
  if (intent.action === 'join') {
    school.members.push({ profileId: user.id, name: user.displayName, role: user.role === 'teacher' ? 'teacher' : 'learner', status: 'pending',
      requestedAt: at, joinedAt: null, message: '', referentId: null });
    recordJournal(user.id, 'identity.school_request_created', 'a demandé à rejoindre l’école', { school: school.id });
    return;
  }
  const principal = principalOf(school);
  school.members.push({ profileId: user.id, name: user.displayName, role: 'learner', status: 'active', requestedAt: at, joinedAt: at, message: '',
    referentId: principal?.profileId ?? null });
  if (principal && userById(principal.profileId)) user.teacherId = principal.profileId;
  recordJournal(user.id, 'identity.school_member_joined', 'a rejoint l’école', { learner: user.id, school: school.id });
}

async function guardSignup(context: Context, session: boolean) {
  const { body } = context;
  const intent = checkIntent(body.school, body.role);
  if (body.analyticsConsent !== undefined && typeof body.analyticsConsent !== 'boolean') {
    throw invalid('Indiquez si vous acceptez l’analyse de votre utilisation (vrai ou faux).');
  }
  const consent = body.analyticsConsent === true;
  const result = await context.next();
  if (!session) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    schoolData().signupIntents.push({ email, role: body.role === 'teacher' ? 'teacher' : 'learner', intent: intent ? { ...intent } : null,
      analyticsConsent: consent, at: now() });
    return result;
  }
  const user = userById(mockAccounts['google-nouveau'] ?? '');
  if (user) {
    recordAnalyticsConsent(user.id, consent);
    if (intent) applyIntent(user, intent);
  }
  return result;
}

// ---------------------------------------------------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------------------------------------------------

function requireAdmin(actor: UserRec) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
}

/** Administrateur avec le droit « schools.manage » (403 sinon). */
function requireManager(actor: UserRec) {
  requireAdmin(actor);
  if (!activeRightsOf(actor.id).includes('schools.manage')) throw forbidden('Vous n’avez pas le droit de gérer les écoles.');
}

function found(id: string): SchoolRec {
  const school = schoolById(id.toLowerCase());
  if (!school) throw notFound(NOT_FOUND);
  return school;
}

function reason(body: Json, required: boolean): string {
  fields(body, ['reason']);
  const value = textField(body, 'reason');
  const text = (value ?? '').trim();
  if (text.length > 500) throw invalid('Le motif doit tenir en 500 caractères.');
  if (required && !text) throw invalid('Indiquez le motif.');
  return text;
}

function list({ actor, query }: Context) {
  requireAdmin(actor);
  const raw = query.get('q');
  const q = raw && raw.trim() ? folded(checkQuery(raw)) : null;
  const status = query.get('status') || null;
  if (status && !['active', 'suspended', 'deleted'].includes(status)) throw invalid('État inconnu : active, suspended ou deleted.');
  return schoolData().schools
    .filter((school) => (status ? school.status === status : school.status !== 'deleted') && (!q || folded(school.name).includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    .slice(0, 500)
    .map(adminRow);
}

function detail({ actor, params }: Context) {
  requireAdmin(actor);
  return adminDetail(found(params[0]));
}

function update({ actor, params, body }: Context) {
  requireManager(actor);
  const school = found(params[0]);
  fields(body, ['name', 'description', 'color']);
  const name = body.name === undefined || body.name === null ? null : checkName(body.name);
  const description = body.description === undefined || body.description === null ? null : checkDescription(body.description);
  const colorValue = textField(body, 'color');
  if (name === null && description === null && colorValue === null) throw invalid('Indiquez le nom, la description ou la couleur.');
  if (colorValue !== null && !(schoolColors as readonly string[]).includes(colorValue)) throw invalid('Couleur inconnue.');
  if (school.status === 'deleted') throw conflict(DELETED);
  if (name !== null && nameTaken(name, school.id)) throw conflict(NAME_TAKEN);
  const changed = (name !== null && name !== school.name) || (description !== null && description !== school.description)
    || (colorValue !== null && colorValue !== school.color);
  if (name !== null) school.name = name;
  if (description !== null) school.description = description;
  if (colorValue !== null) school.color = colorValue as SchoolColor;
  if (changed) {
    school.updatedAt = now();
    recordJournal(actor.id, 'identity.school_updated', 'a modifié la présentation de l’école', { school: school.id });
  }
  return adminDetail(school);
}

function suspend({ actor, params, body }: Context) {
  requireManager(actor);
  const school = found(params[0]);
  const text = reason(body, true);
  if (school.status === 'deleted') throw conflict(DELETED);
  if (school.status === 'suspended') throw conflict('Cette école est déjà suspendue.');
  Object.assign(school, { status: 'suspended', suspendedAt: now(), suspensionReason: text, updatedAt: now() });
  recordJournal(actor.id, 'identity.school_suspended', 'a suspendu l’école', { school: school.id });
  return adminDetail(school);
}

function reactivate({ actor, params, body }: Context) {
  requireManager(actor);
  const school = found(params[0]);
  reason(body, false);
  if (school.status === 'deleted') throw conflict(DELETED);
  if (school.status !== 'suspended') throw conflict('Cette école n’est pas suspendue.');
  Object.assign(school, { status: 'active', suspendedAt: null, suspensionReason: '', updatedAt: now() });
  recordJournal(actor.id, 'identity.school_reactivated', 'a réactivé l’école', { school: school.id });
  return adminDetail(school);
}

function remove({ actor, params, body }: Context) {
  requireManager(actor);
  const school = found(params[0]);
  const text = reason(body, true);
  if (school.status === 'deleted') throw conflict(DELETED);
  // Adhésions closes et demandes refusées ; les élèves gardent leur référent comme élèves personnels, comptes intacts.
  Object.assign(school, { status: 'deleted', deletedAt: now(), deletionReason: text, suspendedAt: null, suspensionReason: '', members: [], updatedAt: now() });
  recordJournal(actor.id, 'identity.school_deleted', 'a supprimé l’école', { school: school.id });
  return adminDetail(school);
}

function changePrincipal({ actor, params, body }: Context) {
  requireManager(actor);
  const school = found(params[0]);
  fields(body, ['memberId']);
  const memberId = textField(body, 'memberId');
  if (!memberId || !memberId.trim()) throw invalid('Choisissez le professeur qui devient principal.');
  if (!/^[0-9a-f-]{36}$/i.test(memberId.trim())) throw invalid('Champ invalide : memberId.');
  if (school.status === 'deleted') throw conflict(DELETED);
  const target = school.members.find((member) => member.profileId === memberId.trim().toLowerCase());
  if (target?.status === 'active' && target.role === 'principal') throw conflict('Ce professeur est déjà le principal de l’école.');
  if (!target || target.status !== 'active' || target.role !== 'teacher') throw conflict('Le nouveau principal doit être un professeur actif de l’école.');
  const previous = principalOf(school);
  if (previous) previous.role = 'teacher';
  target.role = 'principal';
  school.updatedAt = now();
  recordJournal(actor.id, 'identity.school_principal_changed', 'a transmis le rôle de professeur principal',
    { school: school.id, target: target.profileId });
  return adminDetail(school);
}

/**
 * POST /admin/schools/{id}/members/{memberId}/remove `{ reason }` (EVO-104) : retire un professeur ou un élève, jamais le
 * principal ; les élèves d'un professeur retiré restent dans l'école, le principal devient leur référent.
 */
function removeMember({ actor, params, body }: Context) {
  requireManager(actor);
  const school = found(params[0]);
  const text = reason(body, true);
  if (school.status === 'deleted') throw conflict(DELETED);
  const memberId = params[1].toLowerCase();
  const target = school.members.find((member) => member.profileId === memberId && member.status === 'active');
  if (!target) throw notFound('Membre introuvable.');
  if (target.role === 'principal') throw conflict('Le principal ne peut pas être retiré : transmettez d’abord son rôle à un autre professeur.');
  school.members = school.members.filter((member) => member !== target);
  if (target.role === 'teacher') {
    const principal = principalOf(school);
    for (const member of school.members) if (member.referentId === target.profileId) member.referentId = principal?.profileId ?? null;
  }
  school.updatedAt = now();
  removeMemberByAdmin(school.id, target.profileId);
  recordJournal(actor.id, 'identity.school_member_left', `a retiré ${memberName(target)} de l’école (motif : ${text})`,
    { school: school.id, target: target.profileId });
  return adminDetail(school);
}

export const routes: Route[] = [
  ['GET', /^\/public\/schools$/, publicSearch],
  ['GET', /^\/public\/schools\/code\/([^/]+)$/, publicCode],
  ['POST', /^\/public\/signup$/, (context) => guardSignup(context, false)],
  ['POST', /^\/signup\/completion$/, (context) => guardSignup(context, true)],
  ['GET', /^\/admin\/schools$/, list],
  ['GET', new RegExp(`^/admin/schools/${UUID}$`), detail],
  ['PUT', new RegExp(`^/admin/schools/${UUID}$`), update],
  ['POST', new RegExp(`^/admin/schools/${UUID}/suspend$`), suspend],
  ['POST', new RegExp(`^/admin/schools/${UUID}/reactivate$`), reactivate],
  ['POST', new RegExp(`^/admin/schools/${UUID}/deletion$`), remove],
  ['POST', new RegExp(`^/admin/schools/${UUID}/principal$`), changePrincipal],
  ['POST', new RegExp(`^/admin/schools/${UUID}/members/${UUID}/remove$`), removeMember],
];
