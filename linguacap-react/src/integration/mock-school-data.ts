/*
 * Simulateur · données des écoles (EVO-098), partagées par les écoles de l'inscription et de l'administration
 * (mock-school-admin.ts), le journal (mock-journal.ts) et les messages (mock-exchanges.ts : « Prénom Nom · École »).
 * Données dans `extensionState('school-admin')`, recopiées avec l'état (`?reset` les efface).
 *
 * Écoles d'exemple :
 * - « École des Tilleuls » (`…ec01`, bleu marine, code DEUTSCH2) : principale Marie Weber (`?as=professeur`), professeure
 *   Sophie Lambert ; élèves Nora Lefèvre (`?as=eleve-parcours`) et Yanis Benali (référente Marie Weber), Chloé Martin
 *   (référente Sophie Lambert) ; demandes en attente d'Élise Fontaine (professeure) et de Tom Girard (élève). Léa Durand
 *   reste une élève personnelle de Marie Weber, hors de l'école.
 * - « Lycée Victor-Hugo » (`…ec02`, bordeaux) et « Collège Les Marronniers » (`…ec05`, violet) : actives et visibles.
 * - « Institut franco-allemand » (`…ec03`) : suspendue ; « Atelier des langues » (`…ec04`) : supprimée.
 */
import { extensionState, fixedId, IDS, userById } from './mock-api';
import type { SchoolColor } from '../design/palette';

export type SchoolState = 'active' | 'suspended' | 'deleted';
export type MemberRole = 'principal' | 'teacher' | 'learner';
export interface SchoolSettingsRec {
  learnerApproval: 'any_teacher' | 'principal'; codeEnabled: boolean; wallEnabled: boolean; peerMessages: boolean; rankingEnabled: boolean;
  listed: boolean;
}
/** Adhésion : membre actif ou demande en attente ; `name` sert aux comptes qui n'existent que dans les écoles d'exemple. */
export interface MemberRec {
  profileId: string; name: string; role: MemberRole; status: 'active' | 'pending'; requestedAt: string | null; joinedAt: string | null;
  message: string; referentId: string | null;
}
export interface SchoolRec {
  id: string; name: string; description: string; color: SchoolColor; logoUrl: string | null; status: SchoolState;
  settings: SchoolSettingsRec; inviteCode: string | null; members: MemberRec[]; createdBy: string | null; createdAt: string;
  updatedAt: string; suspendedAt: string | null; suspensionReason: string; deletedAt: string | null; deletionReason: string;
}
/** Intention d'école gardée sur une demande d'inscription par e-mail (appliquée à l'ouverture du compte). */
export interface KeptIntent { email: string; role: 'learner' | 'teacher'; intent: Record<string, unknown> | null; analyticsConsent: boolean; at: string }
interface SchoolData { schools: SchoolRec[]; signupIntents: KeptIntent[] }

export const TILLEULS_ID = '00000000-0000-4000-8000-00000000ec01';
export const SCHOOL_IDS = {
  tilleuls: TILLEULS_ID, hugo: fixedId(0xec02), institut: fixedId(0xec03), atelier: fixedId(0xec04), marronniers: fixedId(0xec05),
} as const;
/** Comptes qui n'existent que dans les écoles d'exemple (professeurs et élèves d'autres établissements). */
export const SCHOOL_PEOPLE = {
  sophie: fixedId(0xec11), antoine: fixedId(0xec12), martin: fixedId(0xec13), nadia: fixedId(0xec14), elise: fixedId(0xec15),
  chloe: fixedId(0xec21), tom: fixedId(0xec22), lina: fixedId(0xec23), mehdi: fixedId(0xec24), jade: fixedId(0xec25),
} as const;

const DAY = 86_400_000;
const daysAgo = (days: number, hour = 10) => {
  const date = new Date(Date.now() - days * DAY);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
};
export const defaultSettings = (): SchoolSettingsRec => ({
  learnerApproval: 'any_teacher', codeEnabled: true, wallEnabled: true, peerMessages: true, rankingEnabled: true, listed: true,
});

function active(profileId: string, name: string, role: MemberRole, joined: number, referentId: string | null = null): MemberRec {
  return { profileId, name, role, status: 'active', requestedAt: daysAgo(joined + 1), joinedAt: daysAgo(joined), message: '', referentId };
}
function pending(profileId: string, name: string, role: 'teacher' | 'learner', asked: number, message: string): MemberRec {
  return { profileId, name, role, status: 'pending', requestedAt: daysAgo(asked, 18), joinedAt: null, message, referentId: null };
}

function seed(): SchoolData {
  const school = (fields: Partial<SchoolRec> & Pick<SchoolRec, 'id' | 'name' | 'color' | 'members'>, created: number): SchoolRec => ({
    description: '', logoUrl: null, status: 'active', settings: defaultSettings(), inviteCode: null, createdBy: null,
    createdAt: daysAgo(created, 9), updatedAt: daysAgo(created, 9), suspendedAt: null, suspensionReason: '', deletedAt: null,
    deletionReason: '', ...fields,
  });
  return {
    schools: [
      school({
        id: SCHOOL_IDS.tilleuls, name: 'École des Tilleuls', color: 'marine', inviteCode: 'DEUTSCH2', createdBy: IDS.weber,
        description: 'Allemand de la sixième à la terminale : petits groupes, préparation au Goethe-Zertifikat et échanges avec notre école partenaire de Fribourg.',
        members: [
          active(IDS.weber, 'Marie Weber', 'principal', 40),
          active(SCHOOL_PEOPLE.sophie, 'Sophie Lambert', 'teacher', 30),
          active(IDS.parcours, 'Nora Lefèvre', 'learner', 20, IDS.weber),
          active(IDS.yanis, 'Yanis Benali', 'learner', 18, IDS.weber),
          active(SCHOOL_PEOPLE.chloe, 'Chloé Martin', 'learner', 12, SCHOOL_PEOPLE.sophie),
          pending(SCHOOL_PEOPLE.elise, 'Élise Fontaine', 'teacher', 2, 'Professeure d’allemand au collège voisin, je souhaite rejoindre l’équipe.'),
          pending(SCHOOL_PEOPLE.tom, 'Tom Girard', 'learner', 1, 'Bonjour, je suis en seconde B avec Mme Lambert.'),
        ],
      }, 41),
      school({
        id: SCHOOL_IDS.hugo, name: 'Lycée Victor-Hugo', color: 'bordeaux', inviteCode: 'B7W4ZK3M', createdBy: SCHOOL_PEOPLE.antoine,
        description: 'Section européenne allemand : deux heures de discipline non linguistique par semaine.',
        members: [
          active(SCHOOL_PEOPLE.antoine, 'Antoine Leroy', 'principal', 60),
          active(SCHOOL_PEOPLE.lina, 'Lina Moreau', 'learner', 50, SCHOOL_PEOPLE.antoine),
          active(SCHOOL_PEOPLE.mehdi, 'Mehdi Haddad', 'learner', 45, SCHOOL_PEOPLE.antoine),
        ],
      }, 61),
      school({
        id: SCHOOL_IDS.marronniers, name: 'Collège Les Marronniers', color: 'violet', inviteCode: 'R8T3VN6P', createdBy: SCHOOL_PEOPLE.nadia,
        description: 'Bilangue anglais-allemand dès la sixième.',
        settings: { ...defaultSettings(), learnerApproval: 'principal' },
        members: [
          active(SCHOOL_PEOPLE.nadia, 'Nadia Haddad', 'principal', 25),
          active(SCHOOL_PEOPLE.jade, 'Jade Perrin', 'learner', 20, SCHOOL_PEOPLE.nadia),
        ],
      }, 26),
      school({
        id: SCHOOL_IDS.institut, name: 'Institut franco-allemand', color: 'petrole', inviteCode: 'H4C9YD2W', createdBy: SCHOOL_PEOPLE.martin,
        description: 'Cours du soir pour adultes, tous niveaux.', status: 'suspended', suspendedAt: daysAgo(3, 15),
        suspensionReason: 'Présentation trompeuse signalée : vérification en cours avec le principal.',
        members: [active(SCHOOL_PEOPLE.martin, 'Martin Keller', 'principal', 90)],
      }, 91),
      school({
        id: SCHOOL_IDS.atelier, name: 'Atelier des langues', color: 'terracotta', createdBy: null, status: 'deleted',
        description: 'Ateliers de conversation.', deletedAt: daysAgo(10, 11), deletionReason: 'Doublon de l’École des Tilleuls, à la demande de son principal.',
        members: [],
      }, 70),
    ],
    signupIntents: [],
  };
}

export const schoolData = () => extensionState<SchoolData>('school-admin', seed);
export const schoolById = (id: string) => schoolData().schools.find((school) => school.id === id);

/** Nom d'un membre : celui du compte s'il existe dans le simulateur, sinon celui gardé sur l'adhésion. */
export const memberName = (member: MemberRec) => userById(member.profileId)?.displayName ?? member.name;
const photoOf = (id: string) => ((userById(id) as { photoUrl?: string | null } | undefined)?.photoUrl ?? null);
export const personView = (member: MemberRec) => ({ id: member.profileId, displayName: memberName(member), photoUrl: photoOf(member.profileId) });

export const activeMembers = (school: SchoolRec) => school.members.filter((member) => member.status === 'active');
export const principalOf = (school: SchoolRec) => school.members.find((member) => member.status === 'active' && member.role === 'principal') ?? null;
export const isTeacherRole = (role: MemberRole) => role === 'principal' || role === 'teacher';

/** Adhésion active ou en attente d'un compte, dans une école non supprimée. */
export function membershipOf(profileId: string): { school: SchoolRec; member: MemberRec } | null {
  for (const school of schoolData().schools) {
    if (school.status === 'deleted') continue;
    const member = school.members.find((item) => item.profileId === profileId);
    if (member) return { school, member };
  }
  return null;
}

/** École active d'un compte (membre actif), ou null. */
export function activeSchoolOf(profileId: string): { school: SchoolRec; member: MemberRec } | null {
  const found = membershipOf(profileId);
  return found && found.member.status === 'active' && found.school.status === 'active' ? found : null;
}

/**
 * École commune d'un professeur et d'un élève (EVO-099) : le message d'un professeur, membre de l'école de l'élève, porte
 * le nom de l'école, figé à l'envoi. null sinon.
 */
export function sharedSchoolName(authorId: string, learnerId: string): string | null {
  const author = activeSchoolOf(authorId);
  const learner = activeSchoolOf(learnerId);
  if (!author || !learner || author.school.id !== learner.school.id) return null;
  return isTeacherRole(author.member.role) && learner.member.role === 'learner' ? author.school.name : null;
}

/** Comparaison des noms sans casse ni accents (unicité du nom, recherche). */
export const folded = (value: string) => value.toLocaleLowerCase('fr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
