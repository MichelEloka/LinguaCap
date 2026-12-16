/*
 * Simulateur · journal « qui a fait quoi » (EVO-099), aux formes de journal.ts, comme Suivi :
 * - `GET /admin/journal?actorId=&learnerId=&schoolId=&type=&from=&to=&cursor=` : toute l'administration (403 sinon) ;
 * - `GET /schools/{id}/journal?teacherId=&learnerId=&from=&to=&cursor=` : professeurs actifs de l'école (principal compris)
 *   et administration ; élève ou professeur d'ailleurs : 403 ; école suspendue : 409 ; inconnue ou supprimée : 404 ;
 * - `GET /learners/{id}/history?cursor=` : référent, professeurs de l'école de l'élève, administration (403 sinon).
 * Plus récent d'abord, pages de 50, curseur « <microsecondes>_<uuid> ». Le supra administrateur n'y figure jamais :
 * `recordJournal` ignore ses actions (aucune entrée d'exemple ne le cite).
 *
 * Données d'exemple (`extensionState('journal')`) : une soixantaine d'entrées sur six semaines, autour de l'École des
 * Tilleuls (Marie Weber, Sophie Lambert, Nora, Yanis, Chloé), des élèves personnels de Marie Weber (Léa, Awa), du Lycée
 * Victor-Hugo et de l'administration (Inès Morel) ; de quoi passer à la page suivante dans le journal de l'administration.
 * Les actions des écoles faites dans le simulateur (administration, inscription) s'y ajoutent.
 */
import { conflict, extensionState, forbidden, invalid, IDS, newId, notFound, userById, UUID, type Context, type Route } from './mock-api';
import { adminRankOf } from './mock-admins';
import {
  activeSchoolOf, isTeacherRole, memberName, SCHOOL_IDS, SCHOOL_PEOPLE, schoolById, schoolData,
} from './mock-school-data';

interface Ref { id: string | null; name: string | null }
interface EntryRec {
  id: string; occurredAt: string; action: string; summary: string;
  actor: { id: string | null; name: string; role: string | null; schoolId: string | null; schoolName: string | null };
  learner: Ref | null; target: Ref | null; school: Ref | null;
}
interface JournalData { entries: EntryRec[] }

const PAGE = 50;
const HOUR = 3_600_000;
const HISTORY_REFUSED = 'L’historique de cet élève est réservé à son professeur référent, aux professeurs de son école et à l’administration.';

/** Nom d'un compte : celui du simulateur, sinon celui d'un membre des écoles d'exemple. */
function nameOf(id: string): string {
  const user = userById(id);
  if (user) return user.displayName;
  for (const school of schoolData().schools) {
    const member = school.members.find((item) => item.profileId === id);
    if (member) return memberName(member);
  }
  return 'Compte inconnu';
}

function actorOf(id: string) {
  const membership = activeSchoolOf(id);
  const user = userById(id);
  return {
    id, name: nameOf(id), role: membership ? membership.member.role : user?.role ?? null,
    schoolId: membership?.school.id ?? null, schoolName: membership?.school.name ?? null,
  };
}

const refOf = (id: string | null | undefined): Ref | null => (id ? { id, name: nameOf(id) } : null);
const schoolRef = (id: string | null | undefined): Ref | null => {
  const school = id ? schoolById(id) : undefined;
  return school ? { id: school.id, name: school.name } : null;
};

function build(at: string, actorId: string, action: string, summary: string,
  extra: { learner?: string | null; target?: string | null; school?: string | null } = {}): EntryRec {
  return { id: newId(), occurredAt: at, action, summary, actor: actorOf(actorId), learner: refOf(extra.learner), target: refOf(extra.target),
    school: schoolRef(extra.school) };
}

function seed(): JournalData {
  const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
  const { tilleuls, hugo, institut } = SCHOOL_IDS;
  const { sophie, antoine, chloe, lina } = SCHOOL_PEOPLE;
  const entries: EntryRec[] = [
    build(ago(3), IDS.weber, 'tracking.message_sent', 'a envoyé un message', { learner: IDS.suivi }),
    build(ago(5), IDS.weber, 'tracking.message_sent', 'a envoyé un message', { learner: IDS.parcours }),
    build(ago(6), IDS.weber, 'learning.contract_accepted', 'a validé le contrat', { learner: IDS.parcours }),
    build(ago(9), IDS.parcours, 'learning.path_created', 'a créé le parcours', { learner: IDS.parcours }),
    build(ago(20), sophie, 'learning.course_recommended', 'a recommandé un cours', { learner: chloe }),
    build(ago(26), sophie, 'assessment.mission_reviewed', 'a corrigé la mission : validée', { learner: IDS.yanis }),
    build(ago(27), antoine, 'tracking.message_sent', 'a envoyé un message', { learner: lina }),
    build(ago(30), IDS.morel, 'identity.signup_rejected', 'a refusé une demande d’inscription'),
    build(ago(44), chloe, 'identity.school_member_joined', 'a rejoint l’école', { learner: chloe, school: tilleuls }),
    build(ago(50), IDS.weber, 'identity.school_settings_changed', 'a modifié les réglages de l’école', { school: tilleuls }),
    build(ago(70), IDS.weber, 'identity.teacher_assigned', 'a changé le professeur référent', { learner: chloe, target: sophie, school: tilleuls }),
    build(ago(75), IDS.morel, 'identity.school_suspended', 'a suspendu l’école', { school: institut }),
    build(ago(98), IDS.morel, 'identity.school_updated', 'a modifié la présentation de l’école', { school: tilleuls }),
    build(ago(120), IDS.weber, 'learning.path_adjusted', 'a modifié le planning', { learner: IDS.awa }),
    build(ago(122), antoine, 'identity.school_settings_changed', 'a modifié les réglages de l’école', { school: hugo }),
    build(ago(40 * 24), IDS.weber, 'identity.school_created', 'a créé l’école', { school: tilleuls }),
  ];
  // Six semaines d'activité ordinaire : séances de Yanis, corrections et messages des professeurs de l'école.
  const routine: [string, string, string, string][] = [
    [IDS.yanis, 'learning.session_completed', 'a terminé une séance', IDS.yanis],
    [IDS.weber, 'assessment.attempt_graded', 'a corrigé le bilan', IDS.yanis],
    [sophie, 'tracking.message_sent', 'a envoyé un message', chloe],
    [IDS.weber, 'learning.course_recommended', 'a recommandé un cours', IDS.parcours],
  ];
  for (let day = 2; day <= 40; day += 1) {
    const [actor, action, summary, learner] = routine[day % routine.length];
    entries.push(build(ago(day * 24 + 8), actor, action, summary, { learner }));
    if (day % 3 === 0) entries.push(build(ago(day * 24 + 15), IDS.weber, 'tracking.message_sent', 'a envoyé un message', { learner: IDS.suivi }));
  }
  return { entries };
}

const journal = () => extensionState<JournalData>('journal', seed);

/**
 * Ajoute une action au journal (comme Suivi depuis les tables de sortie) : nom, rôle et école de l'auteur figés à cet
 * instant. Les actions du supra administrateur ne sont jamais écrites.
 */
export function recordJournal(actorId: string, action: string, summary: string,
  extra: { learner?: string | null; target?: string | null; school?: string | null } = {}) {
  if (adminRankOf(actorId) === 'super') return;
  journal().entries.push(build(new Date().toISOString(), actorId, action, summary, extra));
}

// ---------------------------------------------------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------------------------------------------------

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cursorPattern = /^(\d{1,19})_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const typePattern = /^[a-z]+(\.[a-z0-9_]{1,70})?$/;
const parisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });

function optionalId(query: URLSearchParams, name: string): string | null {
  const value = query.get(name);
  if (value === null || value === '') return null;
  if (!uuidPattern.test(value)) throw invalid(`Identifiant « ${name} » invalide.`);
  return value.toLowerCase();
}
function day(query: URLSearchParams, name: string): string | null {
  const value = query.get(name);
  if (value === null || value === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(new Date(`${value}T12:00:00Z`).getTime())) {
    throw invalid(`Date « ${name} » invalide : utilisez le format AAAA-MM-JJ.`);
  }
  return value;
}
function typeFilter(query: URLSearchParams): string | null {
  const value = query.get('type');
  if (value === null || value === '') return null;
  if (!typePattern.test(value)) throw invalid('Type d’action invalide.');
  return value;
}

const microsOf = (entry: EntryRec) => BigInt(new Date(entry.occurredAt).getTime()) * 1000n;
const newestFirst = (a: EntryRec, b: EntryRec) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id);

/** Page de 50 après le curseur (plus récent d'abord). */
function page(entries: EntryRec[], query: URLSearchParams) {
  const raw = query.get('cursor');
  let rest = [...entries].sort(newestFirst);
  if (raw) {
    const match = cursorPattern.exec(raw);
    if (!match) throw invalid('Curseur de page invalide.');
    const micros = BigInt(match[1]);
    const id = match[2];
    rest = rest.filter((entry) => microsOf(entry) < micros || (microsOf(entry) === micros && entry.id < id));
  }
  const shown = rest.slice(0, PAGE);
  const last = shown[shown.length - 1];
  const nextCursor = rest.length > PAGE && last ? `${microsOf(last)}_${last.id}` : null;
  return { entries: shown.map((entry) => structuredClone(entry)), nextCursor };
}

function inDays(entry: EntryRec, from: string | null, to: string | null) {
  const value = parisDay.format(new Date(entry.occurredAt));
  return (!from || value >= from) && (!to || value <= to);
}

function adminJournal({ actor, query }: Context) {
  if (actor.role !== 'admin') throw forbidden('Le journal est réservé à l’administration.');
  const actorId = optionalId(query, 'actorId');
  const learnerId = optionalId(query, 'learnerId');
  const schoolId = optionalId(query, 'schoolId');
  const type = typeFilter(query);
  const from = day(query, 'from');
  const to = day(query, 'to');
  const entries = journal().entries.filter((entry) => (!actorId || entry.actor.id === actorId)
    && (!learnerId || entry.learner?.id === learnerId)
    && (!schoolId || entry.school?.id === schoolId || entry.actor.schoolId === schoolId)
    && (!type || entry.action === type || entry.action.startsWith(`${type}.`))
    && inDays(entry, from, to));
  return page(entries, query);
}

function schoolJournal({ actor, params, query }: Context) {
  const school = schoolById(params[0].toLowerCase());
  if (!school || school.status === 'deleted') throw notFound('École introuvable.');
  if (actor.role !== 'admin') {
    const member = school.members.find((item) => item.profileId === actor.id && item.status === 'active');
    if (!member || !isTeacherRole(member.role)) throw forbidden('Le journal de l’école est réservé à ses professeurs.');
  }
  if (school.status === 'suspended') throw conflict('Cette école est suspendue.');
  const teacherId = optionalId(query, 'teacherId');
  const learnerId = optionalId(query, 'learnerId');
  const from = day(query, 'from');
  const to = day(query, 'to');
  const entries = journal().entries.filter((entry) => {
    const byTeacher = entry.actor.schoolId === school.id && (entry.actor.role === 'principal' || entry.actor.role === 'teacher');
    return (byTeacher || entry.school?.id === school.id) && (!teacherId || entry.actor.id === teacherId)
      && (!learnerId || entry.learner?.id === learnerId) && inDays(entry, from, to);
  });
  return page(entries, query);
}

function learnerHistory({ actor, params, query }: Context) {
  const learnerId = params[0].toLowerCase();
  if (actor.role !== 'admin' && actor.role !== 'teacher') throw forbidden(HISTORY_REFUSED);
  const learner = userById(learnerId);
  if (!learner || learner.role !== 'learner') throw notFound('Élève introuvable.');
  if (actor.role === 'teacher' && learner.teacherId !== actor.id) {
    const mine = activeSchoolOf(actor.id);
    const theirs = activeSchoolOf(learnerId);
    const colleague = mine && theirs && mine.school.id === theirs.school.id && isTeacherRole(mine.member.role) && theirs.member.role === 'learner';
    if (!colleague) throw forbidden(HISTORY_REFUSED);
  }
  return page(journal().entries.filter((entry) => entry.learner?.id === learnerId), query);
}

export const routes: Route[] = [
  ['GET', /^\/admin\/journal$/, adminJournal],
  ['GET', new RegExp(`^/schools/${UUID}/journal$`), schoolJournal],
  ['GET', new RegExp(`^/learners/${UUID}/history$`), learnerHistory],
];
