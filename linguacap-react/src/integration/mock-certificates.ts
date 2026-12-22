/*
 * Simulateur · certificats LinguaKlar et professeurs certifiés (EVO-108 à EVO-111, décisions du 16/12/2026), aux formes de
 * certificates.ts et language-certificates.ts. Branché par mock-api.ts tôt dans les modules d'extension (avant
 * mock-account, mock-exams et mock-directory, dont il complète ou garde des routes par `next()`). Données dans
 * `extensionState('certificates')` (`?reset` les efface) ; les scans déposés restent en mémoire (adresses `blob:`), jamais
 * dans sessionStorage : après un rechargement, l'administration voit un spécimen.
 *
 * - Public, sans session : `GET /public/certificates/{code}` (casse et espaces tolérés ; 404 « Aucun certificat ne porte
 *   ce code. »). Trois certificats d'exemple, codes fixes : `LK-B1-7KQ4-M2XA` (B1 valide de Nora Lefèvre, `eleve-parcours`,
 *   12 décembre 2026), `LK-A2-9RTW-4HNC` (A2 valide de Hugo Petit, `eleve-autonome`, 28 octobre 2026), `LK-B2-3FPD-6YJH`
 *   (B2 de Léa Durand, retiré le 9 décembre 2026 pour fraude), `LK-B1-4MZP-8TRC` (B1 valide de Hugo, 16 décembre 2026 :
 *   Hugo, majeur, peut demander à devenir professeur ; Nora, moins de 15 ans, ne le peut pas).
 * - `GET /me/certificates`, `GET /users/{id}/certificates` (certificats retirés exclus ; externes vérifiés en résumé).
 * - Dépôt d'un certificat externe (professeur ou élève) : `POST /me/language-certificates` (contrôles : organisme, niveau
 *   B1 au moins, numéro, date passée, type et taille du scan ; un seul en attente ; 10 dépôts par 24 h), dépôt simulé
 *   (`mockUploadCertificateFile`, octets contrôlés à la finalisation comme Médias), `POST …/{id}/finalize`, `DELETE …/{id}`.
 * - Administration, droit `certificates.verify` : `GET /admin/language-certificates?status=`, `…/{id}/file` (60 secondes),
 *   `…/verify`, `…/refuse` `{ reason }` ; `POST /admin/certificates/{code}/revoke` `{ reason }`. Contrôles automatiques
 *   (`checks`) : organisme non reconnu, numéro trop court, date dans le futur, même numéro sur un autre compte.
 * - Devenir professeur : `GET|POST /me/teacher-application` (élève majeur — ici : non marqué « moins de 15 ans » — titulaire
 *   d'un certificat LinguaKlar B1 ou plus) ; administration (`signups.decide`) : `GET /admin/teacher-applications?status=`
 *   (route supposée, absente du plan), `POST …/{id}/approve|refuse`. À l'approbation : rôle professeur (accueil du
 *   professeur à faire), parcours d'élève clos, référent et suiveurs prévenus et détachés, adhésion d'élève à l'école
 *   terminée, certificats gardés.
 * - Qualification des professeurs (`teaching` de `GET /me`) : certificat LinguaKlar valide ou externe vérifié de niveau B1
 *   au moins → `qualified`, niveaux enseignables strictement inférieurs ; sinon échéance de 30 jours (posée à la première
 *   lecture pour un professeur sans échéance) : `pending` (certificat en attente), `missing`, puis `expired`. Pendant les
 *   30 jours, le professeur garde l'annuaire et prend de nouveaux élèves ; ensuite, il garde ses élèves mais quitte
 *   l'annuaire (raison `not_certified`) et n'en prend plus (demandes de suivi, invitations). Niveaux du profil limités aux
 *   niveaux enseignables une fois qualifié (400).
 * - Comptes simulés ajoutés : `?as=professeur-a-verifier` (Olivier Marchand, telc B1 en attente, échéance dans 9 jours),
 *   `?as=professeur-sans-certificat` (Élodie Faure, ÖSD B1 refusé, échéance dans 6 jours, rappel non lu),
 *   `?as=professeur-expire` (Bruno Lefort, échéance passée depuis 2 jours, hors de l'annuaire). Marie Weber est certifiée
 *   B2 (Goethe-Institut, vérifié), les fiches d'exemple de l'annuaire aussi ; Hugo Petit a un Goethe B1 en attente.
 * - Examen de passage : la file et la correction reviennent aux correcteurs indépendants (droit `certificates.grade`),
 *   jamais au référent de l'élève ni à un professeur de son école (copie lisible, `canGrade` faux) ; la réussite délivre le
 *   certificat LinguaKlar du niveau (rejouable par tentative), l'élève et son référent sont prévenus.
 * - Cloche : « À traiter » `language_certificates`, `certification_grading`, `teacher_applications` ; avis
 *   `certificate_issued`, `certificate_revoked`, `teacher_certificate_required|verified|refused|expired`,
 *   `teacher_application_approved|refused`.
 * - Exemption du certificat (EVO-142, décisions du 22/12/2026) : `GET|POST /admin/teachers/{id}/certificate-exemption`
 *   (lecture : toute l'administration ; exemption : droit `certificates.exempt`, niveau A1 à B2 et motif obligatoires),
 *   `POST …/revoke` `{ reason }` (chef ou supra administrateur seulement). L'exemption donne le titre (`qualified`) et les
 *   niveaux A1 au niveau choisi inclus ; avec un certificat, le plus favorable des deux (`exemptUpTo` dans `teaching`).
 *   Retirée, le professeur revient au statut de ses certificats et de son échéance ; ses élèves restent. Journal (motif
 *   compris, jamais le supra) ; avis `teacher_certificate_exempted|exemption_revoked` au professeur.
 * - Titre en attente (`certificatePending`) : `GET /me/teacher`, fiches de `GET /teachers`, vue du suiveur
 *   (`GET /tracking/followed/{id}`). Avis `teacher_title_pending` à l'élève rattaché à un professeur sans titre (une fois
 *   par couple : réaffectation par l'administration, demande de suivi acceptée ; oublié quand l'élève quitte ce
 *   professeur) et `teacher_title_acquired` à ses élèves actuels quand le titre est acquis (exemption, certificat).
 */
import {
  conflict, extensionState, fixedId, forbidden, HttpError, IDS, invalid, mockAccounts, newId, notFound, now, state, userById, UUID,
  type Context, type Json, type Route, type UserRec,
} from './mock-api';
import type { AdminRight } from './admin-rights';
import { activeRightsOf, adminRankOf } from './mock-admins';
import { notify } from './mock-exchanges';
import { learnerUnder15 } from './mock-followers';
import { recordJournal } from './mock-journal';
import { activeSchoolOf, isTeacherRole } from './mock-school-data';
import { CERTIFICATE_ALPHABET } from './certificates';
import { certificateDate } from './language-certificates';
import type { TeacherProfile } from './v2';

const DAY = 86_400_000;
const GRACE_DAYS = 30;
const UPLOAD_MINUTES = 30;
const MAX_BYTES = 5 * 1024 * 1024;
const DAILY_UPLOADS = 10;
const REASON_MAX = 500;
const MOTIVATION = { min: 40, max: 1500 } as const;
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
const COURSE_LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
const ORGANIZATIONS = ['goethe', 'telc', 'osd', 'testdaf', 'dsh', 'other'] as const;
type Organization = (typeof ORGANIZATIONS)[number];
type ExternalStatus = 'pending' | 'verified' | 'refused' | 'withdrawn';

const ORGANIZATION_LABELS: Record<Organization, string> = {
  goethe: 'Goethe-Institut', telc: 'telc', osd: 'ÖSD', testdaf: 'TestDaF', dsh: 'DSH', other: 'Autre organisme',
};
const VERIFY_URLS: Record<Organization, string | null> = {
  goethe: 'https://www.goethe.de/verify', telc: 'https://www.telc.net/', osd: 'https://www.osd.at/', testdaf: 'https://www.testdaf.de/',
  dsh: null, other: null,
};
const rank = (level: string) => (LEVELS as readonly string[]).indexOf(level);

// ---------------------------------------------------------------------------------------------------------------------
// Données
// ---------------------------------------------------------------------------------------------------------------------

interface SkillRec { skill: 'lecture' | 'ecoute' | 'ecrit' | 'oral'; score: number }
interface LinguaKlarRec {
  id: string; userId: string; code: string; status: 'valid' | 'revoked'; holderName: string; levelCode: string; issuedAt: string;
  examTitle: string; skills: SkillRec[]; examAttemptId: string | null; revokedAt: string | null; revokedReason: string | null; revokedBy: string | null;
}
interface ExternalRec {
  id: string; userId: string; organization: Organization; levelCode: string; certificateNumber: string; issuedOn: string; mimeType: string;
  status: ExternalStatus; submittedAt: string; decidedAt: string | null; decidedBy: string | null; refusalReason: string | null;
  documentId: string | null; fileErased: boolean;
}
interface DocumentRec {
  id: string; ownerId: string; organization: Organization; levelCode: string; certificateNumber: string; issuedOn: string; mimeType: string;
  size: number; createdAt: string; expiresAt: string; status: 'pending' | 'received' | 'removed'; reason: string | null;
  received: { size: number; detected: string | null; pdfComplete: boolean } | null;
}
interface ApplicationRec {
  id: string; userId: string; motivation: string; languages: string[]; certificateCode: string | null; status: 'pending' | 'approved' | 'refused';
  submittedAt: string; decidedAt: string | null; decidedBy: string | null; refusalReason: string | null;
}
interface CertificatesData {
  linguaklar: LinguaKlarRec[]; external: ExternalRec[]; documents: DocumentRec[]; applications: ApplicationRec[];
  /** Échéance des 30 jours d'un professeur sans certificat vérifié. */
  deadlines: Record<string, string>;
  seededNotices: boolean;
  /** EVO-142 (facultatifs : absents d'un état enregistré avant) : exemptions, avis « en attente » par couple élève–professeur. */
  exemptions?: ExemptionRec[];
  titleNotices?: Record<string, string>;
}
interface ExemptionRec {
  id: string; teacherId: string; levelCode: string; reason: string; grantedBy: string | null; grantedAt: string;
  revokedAt: string | null; revokedBy: string | null; revokedReason: string | null;
}

/** Codes fixes des certificats d'exemple (page publique, recettes). */
export const MOCK_CERTIFICATE_CODES = {
  b1Valid: 'LK-B1-7KQ4-M2XA', a2Valid: 'LK-A2-9RTW-4HNC', revoked: 'LK-B2-3FPD-6YJH', b1Hugo: 'LK-B1-4MZP-8TRC',
} as const;
export const CERT_IDS = {
  olivier: fixedId(0x2c01), elodie: fixedId(0x2c02), bruno: fixedId(0x2c03),
  noraB1: fixedId(0x2c11), hugoA2: fixedId(0x2c12), leaB2: fixedId(0x2c13), hugoB1: fixedId(0x2c14),
  weberGoethe: fixedId(0x2c21), olivierTelc: fixedId(0x2c22), elodieOsd: fixedId(0x2c23), hugoGoethe: fixedId(0x2c24),
  annaTelc: fixedId(0x2c25), sophieGoethe: fixedId(0x2c26), karimTestdaf: fixedId(0x2c27),
} as const;
/** Fiches d'exemple de l'annuaire (mock-directory, sans compte de connexion). */
const DIRECTORY_EXTRAS = { anna: fixedId(0x2a1), sophie: fixedId(0x2a2), karim: fixedId(0x2a3) } as const;
const EXTRA_NAMES: Record<string, string> = { [DIRECTORY_EXTRAS.anna]: 'Anna Keller', [DIRECTORY_EXTRAS.sophie]: 'Sophie Lambert', [DIRECTORY_EXTRAS.karim]: 'Karim Haddad' };

const ago = (days: number, hours = 0) => new Date(Date.now() - days * DAY - hours * 3_600_000).toISOString();
const ahead = (days: number) => new Date(Date.now() + days * DAY).toISOString();

/** Professeurs simulés ajoutés au chargement, avec leur profil d'enseignement (accueil terminé). */
function ensureAccounts() {
  const users = state().users;
  const teacherProfile = (levels: TeacherProfile['levels'], accepting: boolean, bio: string): TeacherProfile => ({
    languages: ['de'], levels, maxLearners: 12, gradingDelayHours: 72, bio, onboardedAt: ago(60), acceptingNewStudents: accepting,
    courseCreationMode: 'linguacap',
  });
  const add = (id: string, displayName: string, email: string, profile: TeacherProfile) => {
    if (users.some((user) => user.id === id)) return;
    users.push({ id, displayName, email, role: 'teacher', permissions: [], teacherId: null, reviewerId: null, languageId: null, teacherProfile: profile,
      status: 'active', createdAt: ago(75), lastSeenAt: ago(1) });
  };
  add(CERT_IDS.olivier, 'Olivier Marchand', 'olivier.marchand@exemple.fr', teacherProfile(['A1'], false,
    'Professeur des écoles passionné d’allemand, j’accompagne des débutants avec beaucoup d’oral, de chansons et de jeux de rôle.'));
  add(CERT_IDS.elodie, 'Élodie Faure', 'elodie.faure@exemple.fr', teacherProfile(['A1', 'A2'], false,
    'Formatrice en langues depuis huit ans, je prépare des adultes aux situations du quotidien et aux premiers échanges professionnels.'));
  add(CERT_IDS.bruno, 'Bruno Lefort', 'bruno.lefort@exemple.fr', teacherProfile(['A1'], true,
    'Ancien guide touristique à Berlin, je fais découvrir l’allemand par la ville, ses quartiers et ses habitants, à votre rythme.'));
  mockAccounts['professeur-a-verifier'] = CERT_IDS.olivier;
  mockAccounts['professeur-sans-certificat'] = CERT_IDS.elodie;
  mockAccounts['professeur-expire'] = CERT_IDS.bruno;
}
ensureAccounts();

function seed(): CertificatesData {
  ensureAccounts();
  const linguaklar: LinguaKlarRec[] = [
    { id: CERT_IDS.noraB1, userId: IDS.parcours, code: MOCK_CERTIFICATE_CODES.b1Valid, status: 'valid', holderName: 'Nora Lefèvre', levelCode: 'B1',
      issuedAt: '2026-12-12T15:20:00Z', examTitle: 'Examen de passage B1', examAttemptId: null, revokedAt: null, revokedReason: null, revokedBy: null,
      skills: [{ skill: 'lecture', score: 86 }, { skill: 'ecoute', score: 78 }, { skill: 'ecrit', score: 74 }, { skill: 'oral', score: 81 }] },
    { id: CERT_IDS.hugoA2, userId: IDS.autonome, code: MOCK_CERTIFICATE_CODES.a2Valid, status: 'valid', holderName: 'Hugo Petit', levelCode: 'A2',
      issuedAt: '2026-10-28T09:45:00Z', examTitle: 'Examen de passage A2', examAttemptId: null, revokedAt: null, revokedReason: null, revokedBy: null,
      skills: [{ skill: 'lecture', score: 92 }, { skill: 'ecoute', score: 88 }, { skill: 'ecrit', score: 79 }, { skill: 'oral', score: 84 }] },
    // B1 de Hugo : élève majeur, il peut demander à devenir professeur (Nora, moins de 15 ans, ne le peut pas).
    { id: CERT_IDS.hugoB1, userId: IDS.autonome, code: MOCK_CERTIFICATE_CODES.b1Hugo, status: 'valid', holderName: 'Hugo Petit', levelCode: 'B1',
      issuedAt: '2026-12-16T10:30:00Z', examTitle: 'Examen de passage B1', examAttemptId: null, revokedAt: null, revokedReason: null, revokedBy: null,
      skills: [{ skill: 'lecture', score: 81 }, { skill: 'ecoute', score: 76 }, { skill: 'ecrit', score: 70 }, { skill: 'oral', score: 77 }] },
    { id: CERT_IDS.leaB2, userId: IDS.suivi, code: MOCK_CERTIFICATE_CODES.revoked, status: 'revoked', holderName: 'Léa Durand', levelCode: 'B2',
      issuedAt: '2026-12-02T11:00:00Z', examTitle: 'Examen de passage B2', examAttemptId: null, revokedAt: '2026-12-09T16:30:00Z',
      revokedReason: 'Fraude constatée lors de l’épreuve d’expression écrite.', revokedBy: IDS.morel,
      skills: [{ skill: 'lecture', score: 71 }, { skill: 'ecoute', score: 69 }, { skill: 'ecrit', score: 66 }, { skill: 'oral', score: 72 }] },
  ];
  const external = (id: string, userId: string, organization: Organization, levelCode: string, certificateNumber: string, issuedOn: string,
    status: ExternalStatus, submittedDays: number, decided: { days: number; reason?: string } | null): ExternalRec => ({
    id, userId, organization, levelCode, certificateNumber, issuedOn, mimeType: 'image/png', status, submittedAt: ago(submittedDays, 3),
    decidedAt: decided ? ago(decided.days, 2) : null, decidedBy: decided ? IDS.morel : null, refusalReason: decided?.reason ?? null,
    documentId: null, fileErased: status !== 'pending',
  });
  return {
    linguaklar,
    external: [
      external(CERT_IDS.weberGoethe, IDS.weber, 'goethe', 'B2', 'GZB2-2019-118734', '2019-06-14', 'verified', 6, { days: 4 }),
      external(CERT_IDS.annaTelc, DIRECTORY_EXTRAS.anna, 'telc', 'B2', '4471-2208-0192', '2017-03-02', 'verified', 20, { days: 18 }),
      external(CERT_IDS.sophieGoethe, DIRECTORY_EXTRAS.sophie, 'goethe', 'C1', 'GZC1-2015-040577', '2015-11-20', 'verified', 20, { days: 17 }),
      external(CERT_IDS.karimTestdaf, DIRECTORY_EXTRAS.karim, 'testdaf', 'C1', 'TD-2018-77341', '2018-07-09', 'verified', 19, { days: 16 }),
      external(CERT_IDS.olivierTelc, CERT_IDS.olivier, 'telc', 'B1', '4721-0938-1150', '2021-05-28', 'pending', 2, null),
      external(CERT_IDS.elodieOsd, CERT_IDS.elodie, 'osd', 'B1', 'ZB1-55120', '2020-02-11', 'refused', 12,
        { days: 9, reason: 'Le numéro ne figure pas dans le registre de l’ÖSD : déposez une copie lisible du certificat complet.' }),
      external(CERT_IDS.hugoGoethe, IDS.autonome, 'goethe', 'B1', 'GZB1-2009-004512', '2009-04-03', 'pending', 1, null),
    ],
    documents: [],
    applications: [],
    deadlines: { [CERT_IDS.olivier]: ahead(9), [CERT_IDS.elodie]: ahead(6), [CERT_IDS.bruno]: ago(2), [IDS.braun]: ahead(GRACE_DAYS) },
    seededNotices: false,
    exemptions: [],
    titleNotices: {},
  };
}
const data = () => extensionState<CertificatesData>('certificates', seed);
const exemptions = () => (data().exemptions ??= []);
const titleNotices = () => (data().titleNotices ??= {});
/** Scans déposés pendant la visite (adresses `blob:`), par dépôt. */
const files = new Map<string, string>();

// ---------------------------------------------------------------------------------------------------------------------
// Règles
// ---------------------------------------------------------------------------------------------------------------------

const teachableOf = (level: string | null) => (level && rank(level) >= rank('B1') ? COURSE_LEVELS.filter((item) => rank(item) < rank(level)) : []);
const teachingSentence = (level: string) => {
  const levels = teachableOf(level);
  return `Votre certificat ${level} vous permet d’enseigner jusqu’au niveau ${levels[levels.length - 1]}.`;
};
/** Phrase de la limite des niveaux : celle de l'exemption quand elle ouvre le plus de niveaux (EVO-142), celle du certificat sinon. */
const limitSentence = (qualification: { level: string | null; exemptUpTo: string | null }) => (qualification.exemptUpTo
  && exemptLevelsOf(qualification.exemptUpTo).length > teachableOf(qualification.level).length
  ? `Votre exemption du certificat vous permet d’enseigner jusqu’au niveau ${qualification.exemptUpTo}.`
  : teachingSentence(qualification.level ?? ''));
const isTeacher = (user: UserRec | undefined) => user?.role === 'teacher';
const hasRight = (actor: UserRec, right: AdminRight) => actor.role === 'admin' && activeRightsOf(actor.id).includes(right);

interface Qualification {
  level: string | null; source: 'linguaklar' | 'external' | null; teachableLevels: string[]; status: 'qualified' | 'pending' | 'missing' | 'expired';
  deadline: string | null;
  /** EVO-142 : niveau maximal de l'exemption en cours, ou null. */
  exemptUpTo: string | null;
}

/** Exemption en cours d'un professeur (EVO-142), ou null. */
const currentExemption = (userId: string) => exemptions().find((item) => item.teacherId === userId && !item.revokedAt) ?? null;
/** Niveaux ouverts par une exemption : de A1 au niveau choisi inclus. */
const exemptLevelsOf = (upTo: string) => COURSE_LEVELS.filter((item) => rank(item) <= rank(upTo));

/** Meilleur certificat (B1 ou plus) d'un compte : LinguaKlar valide ou externe vérifié. */
function bestCertificate(userId: string): { level: string; source: 'linguaklar' | 'external'; organizationLabel: string | null } | null {
  const store = data();
  const options = [
    ...store.linguaklar.filter((item) => item.userId === userId && item.status === 'valid')
      .map((item) => ({ level: item.levelCode, source: 'linguaklar' as const, organizationLabel: null })),
    ...store.external.filter((item) => item.userId === userId && item.status === 'verified')
      .map((item) => ({ level: item.levelCode, source: 'external' as const, organizationLabel: ORGANIZATION_LABELS[item.organization] })),
  ].filter((item) => rank(item.level) >= rank('B1')).sort((a, b) => rank(b.level) - rank(a.level));
  return options[0] ?? null;
}
/**
 * Échéance des 30 jours, posée à la première lecture d'un professeur sans échéance (le rappel de la création d'un compte
 * vient de Suivi : le simulateur ne l'écrit pas, la cloche des comptes d'exemple reste telle quelle).
 */
function deadlineOf(userId: string): string {
  const store = data();
  store.deadlines[userId] ??= ahead(GRACE_DAYS);
  return store.deadlines[userId];
}
export function qualificationOf(userId: string): Qualification {
  const best = bestCertificate(userId);
  // EVO-142 : une exemption en cours donne aussi le titre ; avec un certificat, le plus favorable des deux (le niveau et la
  // source restent ceux du certificat, pour la mention « Certifié »).
  const exemptUpTo = currentExemption(userId)?.levelCode ?? null;
  if (best || exemptUpTo) {
    const certified = best ? teachableOf(best.level) : [];
    const exempted = exemptUpTo ? exemptLevelsOf(exemptUpTo) : [];
    return { level: best?.level ?? null, source: best?.source ?? null, teachableLevels: exempted.length > certified.length ? exempted : certified,
      status: 'qualified', deadline: null, exemptUpTo };
  }
  const deadline = deadlineOf(userId);
  const pending = data().external.some((item) => item.userId === userId && item.status === 'pending');
  const status = pending ? 'pending' : Date.parse(deadline) <= Date.now() ? 'expired' : 'missing';
  return { level: null, source: null, teachableLevels: [], status, deadline, exemptUpTo: null };
}
/** EVO-142 : professeur dont le titre n'est pas acquis (ni certificat vérifié, ni exemption) : « Professeur en attente de certificat ». */
function titlePending(userId: string | null | undefined): boolean {
  return Boolean(userId && isTeacher(userById(userId)) && qualificationOf(userId).status !== 'qualified');
}
/** Un professeur prend de nouveaux élèves : certifié, ou dans ses 30 jours. */
function acceptsNewLearners(userId: string) {
  const qualification = qualificationOf(userId);
  return qualification.status === 'qualified' || Date.parse(qualification.deadline ?? '') > Date.now();
}
const certificationOf = (userId: string) => {
  const best = bestCertificate(userId);
  return best ? { level: best.level, source: best.source, organizationLabel: best.organizationLabel } : null;
};

// ---------------------------------------------------------------------------------------------------------------------
// Vues
// ---------------------------------------------------------------------------------------------------------------------

const publicView = (item: LinguaKlarRec) => ({
  code: item.code, status: item.status, holderName: item.holderName, levelCode: item.levelCode, issuedAt: item.issuedAt, examTitle: item.examTitle,
  skills: structuredClone(item.skills), revokedAt: item.revokedAt, revokedReason: item.revokedReason,
});
const externalView = (item: ExternalRec) => ({
  id: item.id, kind: 'external', levelCode: item.levelCode, status: item.status, organization: item.organization,
  organizationLabel: ORGANIZATION_LABELS[item.organization], certificateNumber: item.certificateNumber, issuedOn: item.issuedOn,
  submittedAt: item.submittedAt, decidedAt: item.decidedAt, refusalReason: item.refusalReason, fileAvailable: item.status === 'pending' && !item.fileErased,
});
const normalizedNumber = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
/**
 * Contrôles automatiques, codes d'Identités (`LanguageCertificateCheck`, liste vide : rien à signaler) : même numéro sur un
 * autre compte, organisme hors liste, certificat délivré il y a plus de 15 ans. Le reste (niveau, forme du numéro, date
 * future) est refusé dès le dépôt.
 */
function checksOf(item: ExternalRec): string[] {
  const checks: string[] = [];
  const twin = data().external.find((other) => other.id !== item.id && other.userId !== item.userId && other.organization === item.organization
    && other.status !== 'withdrawn' && normalizedNumber(other.certificateNumber) === normalizedNumber(item.certificateNumber));
  if (twin) checks.push('duplicate');
  if (item.organization === 'other') checks.push('organization_other');
  const limit = new Date();
  limit.setUTCFullYear(limit.getUTCFullYear() - 15);
  if (item.issuedOn < limit.toISOString().slice(0, 10)) checks.push('issued_long_ago');
  return checks;
}
const nameOf = (userId: string) => userById(userId)?.displayName ?? EXTRA_NAMES[userId] ?? 'Compte supprimé';
const adminView = (item: ExternalRec) => ({
  id: item.id, user: { id: item.userId, displayName: nameOf(item.userId), role: userById(item.userId)?.role ?? 'teacher' },
  organization: item.organization, organizationLabel: ORGANIZATION_LABELS[item.organization], levelCode: item.levelCode,
  certificateNumber: item.certificateNumber, issuedOn: item.issuedOn, submittedAt: item.submittedAt, status: item.status,
  verifyUrl: VERIFY_URLS[item.organization], checks: checksOf(item), fileAvailable: item.status === 'pending' && !item.fileErased,
  decidedAt: item.decidedAt, decidedByName: item.decidedBy ? userById(item.decidedBy)?.displayName ?? null : null, refusalReason: item.refusalReason,
});

function myCertificates({ actor }: Context) {
  const store = data();
  const linguaklar = store.linguaklar.filter((item) => item.userId === actor.id)
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)).map((item) => ({ id: item.id, kind: 'linguaklar', ...publicView(item) }));
  const external = store.external.filter((item) => item.userId === actor.id).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)).map(externalView);
  return { certificates: [...linguaklar, ...external], teaching: isTeacher(actor) ? qualificationOf(actor.id) : null };
}

function userCertificates({ params }: Context) {
  const id = params[0];
  if (!userById(id) && !EXTRA_NAMES[id]) throw notFound('Compte introuvable.');
  const store = data();
  return {
    certificates: store.linguaklar.filter((item) => item.userId === id && item.status === 'valid')
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)).map(publicView),
    external: store.external.filter((item) => item.userId === id && item.status === 'verified')
      .sort((a, b) => rank(b.levelCode) - rank(a.levelCode))
      .map((item) => ({ organizationLabel: ORGANIZATION_LABELS[item.organization], levelCode: item.levelCode, year: Number(item.issuedOn.slice(0, 4)) || null, verified: true })),
  };
}

function publicCertificate({ params }: Context) {
  const code = decodeURIComponent(params[0] ?? '').toUpperCase().replace(/\s+/g, '');
  const found = data().linguaklar.find((certificate) => certificate.code === code);
  if (!found) throw notFound('Aucun certificat ne porte ce code.');
  return publicView(found);
}

// ---------------------------------------------------------------------------------------------------------------------
// Dépôt d'un certificat externe
// ---------------------------------------------------------------------------------------------------------------------

const mimeTypes: readonly string[] = ['image/jpeg', 'image/png', 'application/pdf'];
const resourceLabel = (mime: string) => (mime === 'image/jpeg' ? 'image JPEG' : mime === 'image/png' ? 'image PNG' : 'document PDF');
const todayText = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function depositor(actor: UserRec) {
  if (actor.role !== 'teacher' && actor.role !== 'learner') throw forbidden('Le dépôt d’un certificat de langue est réservé aux professeurs et aux élèves.');
}
function checkFields(body: Json) {
  if (!(ORGANIZATIONS as readonly string[]).includes(body.organization as string)) throw invalid('Choisissez l’organisme qui a délivré le certificat.');
  if (!(LEVELS as readonly string[]).includes(body.levelCode as string)) throw invalid('Choisissez le niveau du certificat.');
  if (rank(body.levelCode as string) < rank('B1')) throw invalid('Pour enseigner, le certificat doit être de niveau B1 au moins.');
  const number = typeof body.certificateNumber === 'string' ? body.certificateNumber.trim() : '';
  if (number.length < 3 || number.length > 60) throw invalid('Recopiez le numéro du certificat tel qu’il y figure (3 à 60 caractères).');
  const issuedOn = typeof body.issuedOn === 'string' ? body.issuedOn : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issuedOn) || Number.isNaN(Date.parse(issuedOn))) throw invalid('Indiquez la date de délivrance du certificat.');
  if (issuedOn > todayText()) throw invalid('La date de délivrance ne peut pas être dans le futur.');
  if (typeof body.mimeType !== 'string' || !mimeTypes.includes(body.mimeType)) throw invalid('Choisissez une photo JPEG ou PNG, ou un PDF, de votre certificat.');
  if (typeof body.size !== 'number' || body.size <= 0 || body.size > MAX_BYTES) throw invalid('Un certificat pèse 5 Mo au plus.');
  return { organization: body.organization as Organization, levelCode: body.levelCode as string, certificateNumber: number, issuedOn };
}
function noPending(actor: UserRec) {
  if (data().external.some((item) => item.userId === actor.id && item.status === 'pending')) {
    throw conflict('Un certificat attend déjà la vérification : retirez-le pour en déposer un autre.');
  }
}

function reserve({ actor, body }: Context) {
  depositor(actor);
  const fields = checkFields(body);
  noPending(actor);
  const store = data();
  if (store.documents.filter((item) => item.ownerId === actor.id && Date.parse(item.createdAt) > Date.now() - DAY).length >= DAILY_UPLOADS) {
    throw conflict('Trop de dépôts de certificat aujourd’hui : réessayez demain.');
  }
  const document: DocumentRec = { id: newId(), ownerId: actor.id, ...fields, mimeType: body.mimeType as string, size: Math.round(body.size as number),
    createdAt: now(), expiresAt: new Date(Date.now() + UPLOAD_MINUTES * 60_000).toISOString(), status: 'pending', reason: null, received: null };
  store.documents.push(document);
  // Pas d'adresse de stockage dans le simulateur : l'interface dépose par `mockUploadCertificateFile`.
  return { status: 201, body: { id: document.id, uploadUrl: null, maxBytes: MAX_BYTES, expiresAt: document.expiresAt } };
}

function sniff(bytes: Uint8Array) {
  const starts = (...signature: number[]) => signature.every((value, index) => bytes[index] === value);
  const detected = starts(0xff, 0xd8, 0xff) ? 'image/jpeg' : starts(0x89, 0x50, 0x4e, 0x47) ? 'image/png'
    : starts(0x25, 0x50, 0x44, 0x46) ? 'application/pdf' : null;
  const tail = new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 1024)));
  return { detected, pdfComplete: tail.includes('%%EOF') };
}

/** Dépôt simulé d'un scan réservé sans adresse de stockage (appelé par api.ts, simulateur seulement). */
export async function mockUploadCertificateFile(id: string, file: Blob): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 150));
  const document = data().documents.find((item) => item.id === id);
  if (!document || document.status !== 'pending') throw new Error('Le stockage a refusé le fichier. Réessayez ou recommencez le dépôt.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  document.received = { size: bytes.length, ...sniff(bytes) };
  const previous = files.get(id);
  if (previous) URL.revokeObjectURL(previous);
  files.set(id, URL.createObjectURL(new Blob([bytes], { type: document.mimeType })));
}

function refusalOf(document: DocumentRec): string | null {
  const received = document.received;
  if (!received || received.size === 0) return 'Le fichier reçu est vide.';
  if (received.size > MAX_BYTES) return 'Le fichier dépasse 5 Mo.';
  if (received.size !== document.size) return 'Le fichier reçu ne correspond pas à celui annoncé : relancez l’envoi.';
  if (received.detected !== document.mimeType) return `Le contenu du fichier ne correspond pas à son type (${resourceLabel(document.mimeType)} attendu).`;
  if (document.mimeType === 'application/pdf' && !received.pdfComplete) return 'Le PDF reçu est incomplet : relancez l’envoi.';
  return null;
}

function finalize({ actor, params }: Context) {
  depositor(actor);
  const store = data();
  const document = store.documents.find((item) => item.id === params[0]);
  if (!document || document.ownerId !== actor.id) throw notFound('Dépôt introuvable.');
  // Rejoué sur un dépôt déjà confié à l'administration : même certificat.
  const existing = store.external.find((item) => item.documentId === document.id);
  if (existing) return externalView(existing);
  if (document.status !== 'pending') throw conflict(`${document.reason ?? 'Ce dépôt est clos.'} Choisissez de nouveau votre certificat.`);
  if (Date.parse(document.expiresAt) <= Date.now()) {
    document.status = 'removed';
    document.reason = `Dépôt non finalisé dans les ${UPLOAD_MINUTES} minutes.`;
    files.delete(document.id);
    throw conflict('L’envoi du certificat a expiré : recommencez.');
  }
  if (!document.received) throw conflict('Le fichier n’a pas été reçu en entier : relancez l’envoi.');
  const refusal = refusalOf(document);
  if (refusal) {
    document.status = 'removed';
    document.reason = refusal;
    files.delete(document.id);
    throw new HttpError(422, 'UNPROCESSABLE', refusal);
  }
  document.status = 'received';
  try {
    noPending(actor);
  } catch (error) {
    files.delete(document.id);
    throw error;
  }
  const record: ExternalRec = {
    id: newId(), userId: actor.id, organization: document.organization, levelCode: document.levelCode, certificateNumber: document.certificateNumber,
    issuedOn: document.issuedOn, mimeType: document.mimeType, status: 'pending', submittedAt: now(), decidedAt: null, decidedBy: null,
    refusalReason: null, documentId: document.id, fileErased: false,
  };
  store.external.push(record);
  return externalView(record);
}

function withdraw({ actor, params }: Context) {
  depositor(actor);
  const record = data().external.find((item) => item.id === params[0] && item.userId === actor.id);
  if (!record) throw notFound('Certificat introuvable.');
  if (record.status !== 'pending') throw conflict('Ce certificat a déjà été examiné : il ne se retire plus.');
  record.status = 'withdrawn';
  record.decidedAt = now();
  record.fileErased = true;
  if (record.documentId) files.delete(record.documentId);
  return { withdrawn: true };
}

// ---------------------------------------------------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------------------------------------------------

function verifier(actor: UserRec) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
  if (!hasRight(actor, 'certificates.verify')) throw forbidden('Il vous faut le droit « Vérifier les certificats de langue ».');
}
function listExternal({ actor, query }: Context) {
  verifier(actor);
  const status = query.get('status') || 'pending';
  if (!['pending', 'verified', 'refused', 'all'].includes(status)) throw invalid('Filtre inconnu : pending, verified, refused ou all.');
  const list = data().external.filter((item) => (status === 'all' ? item.status !== 'withdrawn' : item.status === status))
    .sort(status === 'pending' ? (a, b) => a.submittedAt.localeCompare(b.submittedAt)
      : (a, b) => (b.decidedAt ?? b.submittedAt).localeCompare(a.decidedAt ?? a.submittedAt));
  return { certificates: list.slice(0, 200).map(adminView) };
}
function findExternal(id: string) {
  const record = data().external.find((item) => item.id === id);
  if (!record) throw notFound('Certificat introuvable.');
  return record;
}

/** Spécimen montré quand le scan n'est plus dans cette page (données d'exemple, page rechargée). */
function specimen(record: ExternalRec): string {
  const safe = (value: string) => value.replace(/[<>&"]/g, '');
  const name = safe(nameOf(record.userId));
  const title = safe(`${ORGANIZATION_LABELS[record.organization]} · Zertifikat ${record.levelCode}`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="500" viewBox="0 0 720 500">`
    + `<rect width="720" height="500" rx="24" fill="#f6f3ea"/><rect x="22" y="22" width="676" height="456" rx="16" fill="#fff" stroke="#c7b98f" stroke-width="3"/>`
    + `<text x="360" y="92" text-anchor="middle" font-family="Georgia, serif" font-size="30" font-weight="700" fill="#4a3f22">${title}</text>`
    + `<text x="360" y="130" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" fill="#7a6d48">SPÉCIMEN · Simulateur LinguaKlar · sans valeur</text>`
    + `<text x="80" y="210" font-family="Arial, sans-serif" font-size="17" fill="#7a6d48">Name</text>`
    + `<text x="80" y="244" font-family="Georgia, serif" font-size="28" fill="#2c2614">${name}</text>`
    + `<text x="80" y="306" font-family="Arial, sans-serif" font-size="17" fill="#7a6d48">Nummer</text>`
    + `<text x="80" y="336" font-family="Courier New, monospace" font-size="22" fill="#2c2614">${safe(record.certificateNumber)}</text>`
    + `<text x="420" y="306" font-family="Arial, sans-serif" font-size="17" fill="#7a6d48">Datum</text>`
    + `<text x="420" y="336" font-family="Courier New, monospace" font-size="22" fill="#2c2614">${safe(record.issuedOn)}</text>`
    + `<rect x="80" y="380" width="560" height="2" fill="#c7b98f"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
function fileOf({ actor, params }: Context) {
  verifier(actor);
  const record = findExternal(params[0]);
  if (record.status !== 'pending' || record.fileErased) throw notFound('Ce scan n’est plus disponible : la décision est prise ou le certificat a été retiré.');
  const url = (record.documentId && files.get(record.documentId)) || specimen(record);
  const mimeType = url.startsWith('data:image/svg') ? 'image/png' : record.mimeType;
  return { url, expiresAt: new Date(Date.now() + 60_000).toISOString(), mimeType };
}

async function decide({ actor, params, body }: Context, verified: boolean) {
  verifier(actor);
  let reason: string | null = null;
  if (!verified) {
    reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason) throw invalid('Indiquez le motif du refus.');
    if (reason.length > REASON_MAX) throw invalid('Le motif du refus compte 500 caractères au plus.');
  }
  const record = findExternal(params[0]);
  if (record.status !== 'pending') throw conflict(record.status === 'withdrawn' ? 'Ce certificat a été retiré par son titulaire.' : 'Ce certificat a déjà été examiné.');
  const pendingBefore = titlePending(record.userId);
  Object.assign(record, { status: verified ? 'verified' : 'refused', decidedAt: now(), decidedBy: actor.id, refusalReason: reason, fileErased: true });
  if (verified) titleChanged(record.userId, pendingBefore);
  if (record.documentId) {
    const url = files.get(record.documentId);
    if (url) URL.revokeObjectURL(url);
    files.delete(record.documentId);
  }
  const label = `${ORGANIZATION_LABELS[record.organization]} ${record.levelCode}`;
  if (verified) {
    const levels = teachableOf(record.levelCode);
    notify(record.userId, 'teacher_certificate_verified', 'Votre certificat est vérifié',
      isTeacher(userById(record.userId)) ? `Votre certificat ${label} est vérifié par LinguaKlar : vous enseignez les niveaux ${levels.join(', ')}.`
        : `Votre certificat ${label} est vérifié par LinguaKlar ; le scan a été effacé.`, '/espace/profil?onglet=certificats', null);
  } else {
    notify(record.userId, 'teacher_certificate_refused', 'Votre certificat n’a pas été accepté',
      `Certificat ${label} : ${reason} Vous pouvez en déposer un autre.`, '/espace/profil?onglet=certificats', null);
  }
  return adminView(record);
}

function revoke({ actor, params, body }: Context) {
  verifier(actor);
  const code = decodeURIComponent(params[0] ?? '').toUpperCase().replace(/\s+/g, '');
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason) throw invalid('Indiquez le motif du retrait : il est affiché sur la page publique du certificat.');
  if (reason.length > REASON_MAX) throw invalid('Le motif du retrait compte 500 caractères au plus.');
  const record = data().linguaklar.find((item) => item.code === code);
  if (!record) throw notFound('Aucun certificat ne porte ce code.');
  if (record.status === 'revoked') throw conflict('Ce certificat est déjà retiré.');
  Object.assign(record, { status: 'revoked', revokedAt: now(), revokedReason: reason, revokedBy: actor.id });
  notify(record.userId, 'certificate_revoked', `Votre certificat ${record.levelCode} a été retiré`,
    `Motif : ${reason} La page de vérification l’indique désormais.`, '/espace/profil?onglet=certificats', record.userId);
  return publicView(record);
}

// ---------------------------------------------------------------------------------------------------------------------
// Devenir professeur
// ---------------------------------------------------------------------------------------------------------------------

/** Certificat LinguaKlar valide de niveau B1 ou plus (le plus haut). */
const qualifyingLinguaKlar = (userId: string) => data().linguaklar.filter((item) => item.userId === userId && item.status === 'valid'
  && rank(item.levelCode) >= rank('B1')).sort((a, b) => rank(b.levelCode) - rank(a.levelCode))[0] ?? null;
function eligibility(actor: UserRec): string | null {
  if (actor.role === 'teacher') return 'Votre compte est déjà un compte de professeur.';
  if (actor.role !== 'learner') return 'Devenir professeur est proposé aux élèves.';
  if (learnerUnder15(actor.id)) return 'Il faut être majeur pour devenir professeur sur LinguaKlar.';
  if (!qualifyingLinguaKlar(actor.id)) return 'Il vous faut un certificat LinguaKlar de niveau B1 au moins pour devenir professeur.';
  return null;
}
const lastApplication = (userId: string) => data().applications.filter((item) => item.userId === userId)
  .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))[0] ?? null;
function applicationView(actor: UserRec) {
  const last = lastApplication(actor.id);
  const reason = last?.status === 'pending' ? null : eligibility(actor);
  return {
    status: last?.status ?? 'none', submittedAt: last?.submittedAt ?? null, decidedAt: last?.decidedAt ?? null, refusalReason: last?.refusalReason ?? null,
    motivation: last?.motivation ?? '', languages: last?.languages ?? [], eligible: last?.status !== 'pending' && reason === null, reason,
  };
}
function apply({ actor, body }: Context) {
  if (actor.role !== 'learner') throw forbidden('Devenir professeur est proposé aux élèves.');
  if (lastApplication(actor.id)?.status === 'pending') throw conflict('Votre demande attend déjà la réponse de l’équipe LinguaKlar.');
  const refusal = eligibility(actor);
  if (refusal) throw learnerUnder15(actor.id) ? forbidden(refusal) : conflict(refusal);
  if (body.adult !== true) throw invalid('Confirmez que vous êtes majeur pour devenir professeur.');
  const motivation = typeof body.motivation === 'string' ? body.motivation.trim() : '';
  if ([...motivation].length < MOTIVATION.min) throw invalid(`Présentez votre projet en ${MOTIVATION.min} caractères au moins.`);
  if ([...motivation].length > MOTIVATION.max) throw invalid(`Votre présentation compte ${MOTIVATION.max} caractères au plus.`);
  const languages = Array.isArray(body.languages) ? body.languages.filter((item): item is string => typeof item === 'string') : [];
  if (!languages.length || languages.some((item) => item !== 'de')) throw invalid('Choisissez la langue que vous souhaitez enseigner : l’allemand.');
  const certificate = qualifyingLinguaKlar(actor.id);
  data().applications.push({ id: newId(), userId: actor.id, motivation, languages, certificateCode: certificate?.code ?? null, status: 'pending',
    submittedAt: now(), decidedAt: null, decidedBy: null, refusalReason: null });
  return { status: 201, body: applicationView(actor) };
}
function canDecideSignups(actor: UserRec) {
  return actor.role === 'admin' && hasRight(actor, 'signups.decide');
}
function adminApplicationView(item: ApplicationRec) {
  const certificate = item.certificateCode ? data().linguaklar.find((lk) => lk.code === item.certificateCode) : null;
  return {
    id: item.id, user: { id: item.userId, displayName: nameOf(item.userId), role: userById(item.userId)?.role ?? 'learner' },
    motivation: item.motivation, languages: item.languages,
    certificate: certificate ? { code: certificate.code, levelCode: certificate.levelCode, issuedAt: certificate.issuedAt } : null,
    status: item.status, submittedAt: item.submittedAt, decidedAt: item.decidedAt, refusalReason: item.refusalReason,
  };
}
function listApplications({ actor, query }: Context) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
  const status = query.get('status') || 'pending';
  if (!['pending', 'approved', 'refused', 'all'].includes(status)) throw invalid('Filtre inconnu : pending, approved, refused ou all.');
  return {
    applications: data().applications.filter((item) => status === 'all' || item.status === status)
      .sort((a, b) => (status === 'pending' ? a.submittedAt.localeCompare(b.submittedAt) : b.submittedAt.localeCompare(a.submittedAt))).map(adminApplicationView),
  };
}
function findApplication(actor: UserRec, id: string) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
  if (!canDecideSignups(actor)) throw forbidden('Il vous faut le droit « Valider les inscriptions ».');
  const item = data().applications.find((application) => application.id === id);
  if (!item) throw notFound('Demande introuvable.');
  if (item.status !== 'pending') throw conflict('Cette demande a déjà reçu une réponse.');
  return item;
}

/** Le compte devient professeur : parcours clos, référent, suiveurs et école d'élève détachés (prévenus), certificats gardés. */
function becomeTeacher(user: UserRec, languages: string[]) {
  const referentId = user.teacherId;
  for (const path of state().paths.filter((item) => item.learnerId === user.id && (item.status === 'active' || item.status === 'draft'))) {
    path.status = 'withdrawn';
    path.endedAt = now();
  }
  const followers = (state().extensions?.followers as { links?: { learnerId: string; followerId: string | null; status: string; endedAt: string | null; endedReason: string | null }[] } | undefined)?.links ?? [];
  const open = new Set(['invited', 'pending_learner', 'active', 'suspended']);
  for (const link of followers.filter((item) => item.learnerId === user.id && open.has(item.status))) {
    if (link.followerId && link.status === 'active') {
      notify(link.followerId, 'follow_ended', `${user.displayName} devient professeur`, 'Son parcours d’élève est terminé : le suivi prend fin.', null, null);
    }
    Object.assign(link, { status: 'revoked', endedAt: now(), endedReason: 'staff' });
  }
  const membership = activeSchoolOf(user.id);
  if (membership && membership.member.role === 'learner') {
    membership.school.members = membership.school.members.filter((member) => member.profileId !== user.id);
  }
  if (referentId) {
    notify(referentId, 'assignment_ended', `${user.displayName} devient professeur`,
      'Son compte devient un compte de professeur : son accompagnement d’élève prend fin.', null, null);
  }
  Object.assign(user, {
    role: 'teacher', teacherId: null, reviewerId: null,
    teacherProfile: { languages, levels: [], maxLearners: null, gradingDelayHours: null, bio: '', onboardedAt: null, acceptingNewStudents: null, courseCreationMode: null },
  });
}
function approve({ actor, params }: Context) {
  const item = findApplication(actor, params[0]);
  const user = userById(item.userId);
  if (!user || user.role !== 'learner') throw conflict('Ce compte n’est plus un compte d’élève.');
  if (!qualifyingLinguaKlar(user.id)) throw conflict('Le certificat LinguaKlar de cette personne n’est plus valable.');
  Object.assign(item, { status: 'approved', decidedAt: now(), decidedBy: actor.id });
  becomeTeacher(user, item.languages);
  notify(user.id, 'teacher_application_approved', 'Vous devenez professeur sur LinguaKlar',
    'Votre demande est acceptée : votre espace devient celui d’un professeur. Vos certificats et votre historique sont gardés.', '/espace', null);
  return adminApplicationView(item);
}
function refuse({ actor, params, body }: Context) {
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason) throw invalid('Indiquez le motif du refus.');
  if (reason.length > REASON_MAX) throw invalid('Le motif du refus compte 500 caractères au plus.');
  const item = findApplication(actor, params[0]);
  Object.assign(item, { status: 'refused', decidedAt: now(), decidedBy: actor.id, refusalReason: reason });
  notify(item.userId, 'teacher_application_refused', 'Votre demande pour devenir professeur n’est pas acceptée',
    `Motif : ${reason}`, '/espace/profil?onglet=certificats', null);
  return adminApplicationView(item);
}

// ---------------------------------------------------------------------------------------------------------------------
// Examen de passage : correcteurs indépendants, délivrance du certificat
// ---------------------------------------------------------------------------------------------------------------------

interface AttemptShape {
  id: string; learnerId: string; levelCode: string; status: string;
  result: { decision?: string; sectionScores?: { section: string; percent: number }[]; gradedAt?: string } | null;
}
const attempts = () => ((state().extensions?.['mock-exams'] as { attempts?: AttemptShape[] } | undefined)?.attempts ?? []);
const attemptById = (id: string) => attempts().find((item) => item.id === id);
/** Référent de l'élève ou professeur de son école : voit la copie, ne la corrige jamais. */
function closeToLearner(actor: UserRec, learnerId: string) {
  const learner = userById(learnerId);
  if (learner?.teacherId === actor.id) return true;
  const school = activeSchoolOf(learnerId);
  const mine = activeSchoolOf(actor.id);
  return Boolean(school && mine && school.school.id === mine.school.id && isTeacherRole(mine.member.role));
}
const independentGrader = (actor: UserRec, learnerId: string) => hasRight(actor, 'certificates.grade') && !closeToLearner(actor, learnerId);
const SKILLS: Record<string, SkillRec['skill']> = { lesen: 'lecture', hoeren: 'ecoute', schreiben: 'ecrit', sprechen: 'oral' };

function newCode(level: string) {
  const pick = () => CERTIFICATE_ALPHABET[Math.floor(Math.random() * CERTIFICATE_ALPHABET.length)];
  for (;;) {
    const code = `LK-${level}-${Array.from({ length: 4 }, pick).join('')}-${Array.from({ length: 4 }, pick).join('')}`;
    if (!data().linguaklar.some((item) => item.code === code)) return code;
  }
}
/** Délivrance (rejouable par tentative), puis avis à l'élève et à son référent. */
function issue(attempt: AttemptShape) {
  const store = data();
  if (store.linguaklar.some((item) => item.examAttemptId === attempt.id)) return;
  const learner = userById(attempt.learnerId);
  if (!learner || !(COURSE_LEVELS as readonly string[]).includes(attempt.levelCode)) return;
  const scores = new Map((attempt.result?.sectionScores ?? []).map((score) => [SKILLS[score.section], score.percent]));
  const record: LinguaKlarRec = {
    id: newId(), userId: learner.id, code: newCode(attempt.levelCode), status: 'valid', holderName: learner.displayName, levelCode: attempt.levelCode,
    issuedAt: attempt.result?.gradedAt ?? now(), examTitle: `Examen de passage ${attempt.levelCode}`, examAttemptId: attempt.id,
    skills: (['lecture', 'ecoute', 'ecrit', 'oral'] as const).filter((skill) => scores.has(skill)).map((skill) => ({ skill, score: scores.get(skill) ?? 0 })),
    revokedAt: null, revokedReason: null, revokedBy: null,
  };
  const pendingBefore = titlePending(learner.id);
  store.linguaklar.push(record);
  titleChanged(learner.id, pendingBefore);
  notify(learner.id, 'certificate_issued', `Votre certificat LinguaKlar ${record.levelCode} est délivré`,
    `Bravo : vous avez réussi l’examen de passage ${record.levelCode}. Votre certificat est vérifiable par tous avec le code ${record.code}.`,
    '/espace/profil?onglet=certificats', learner.id);
  if (learner.teacherId) {
    notify(learner.teacherId, 'certificate_issued', `${learner.displayName} obtient le certificat ${record.levelCode}`,
      `L’examen de passage ${record.levelCode} est réussi ; le certificat porte le code ${record.code}.`, `/espace/eleves/${learner.id}`, learner.id);
  }
}

async function mapNext<T>(context: Context, change: (payload: T) => T | void) {
  const result = await context.next();
  const wrapped = typeof result === 'object' && result !== null && 'status' in result && 'body' in result && Object.keys(result).length === 2;
  const payload = (wrapped ? (result as { body: unknown }).body : result) as T;
  if (!payload || typeof payload !== 'object') return result;
  const changed = change(payload) ?? payload;
  return wrapped ? { ...(result as { status: number }), body: changed } : changed;
}

function gradingQueue(context: Context) {
  return mapNext<Json[]>(context, (queue) => (Array.isArray(queue)
    ? queue.filter((item) => item.rule !== 'passage' || independentGrader(context.actor, String(item.learnerId))) : queue));
}
function attemptRead(context: Context) {
  const attempt = attemptById(context.params[0]);
  if (!attempt) return context.next();
  return mapNext<Json>(context, (view) => ({ ...view, canGrade: attempt.status === 'submitted' && independentGrader(context.actor, attempt.learnerId) }));
}
async function attemptGrade(context: Context) {
  const attempt = attemptById(context.params[0]);
  if (!attempt) return context.next();
  const { actor } = context;
  if (closeToLearner(actor, attempt.learnerId)) {
    throw forbidden('L’examen de passage est corrigé par un correcteur indépendant : vous voyez la copie sans pouvoir la noter.');
  }
  if (!hasRight(actor, 'certificates.grade')) throw forbidden('Il vous faut le droit « Corriger les examens de passage ».');
  const result = await context.next();
  const graded = attemptById(attempt.id);
  if (graded?.status === 'graded' && graded.result?.decision === 'validated') issue(graded);
  return result;
}

// ---------------------------------------------------------------------------------------------------------------------
// Compléments des autres modules (profil, annuaire, demandes, invitations, cloche)
// ---------------------------------------------------------------------------------------------------------------------

/** Profil de l'appelant : `teaching` d'un professeur (jamais de `request()` ici : la garde relit GET /me). */
const withTeaching = (context: Context) => mapNext<Json>(context, (profile) => {
  if (profile.id !== context.actor.id || context.actor.role !== 'teacher') return profile;
  return { ...profile, teaching: qualificationOf(context.actor.id) };
});

/** Niveaux du profil limités aux niveaux enseignables, une fois le professeur certifié. */
function guardTeacherProfile(context: Context) {
  const { actor, body } = context;
  if (actor.role === 'teacher' && Array.isArray(body.levels)) {
    const qualification = qualificationOf(actor.id);
    if (qualification.status === 'qualified') {
      const beyond = (body.levels as unknown[]).filter((level): level is string => typeof level === 'string' && !qualification.teachableLevels.includes(level));
      if (beyond.length) throw invalid(`${limitSentence(qualification)} Retirez ${beyond.join(', ')} de vos niveaux.`);
    }
  }
  return withTeaching(context);
}

/** Certificat de la fiche et, pendant les 30 jours, « Professeur en attente de certificat » à sa place (EVO-142). */
const withCertification = (card: Json): Json => (typeof card?.id === 'string'
  ? { ...card, certification: certificationOf(card.id), certificatePending: titlePending(card.id) } : card);
function listedTeachers(context: Context) {
  return mapNext<{ teachers?: Json[] }>(context, (list) => (Array.isArray(list.teachers)
    ? { ...list, teachers: list.teachers.filter((card) => typeof card.id !== 'string' || acceptsNewLearners(card.id)).map(withCertification) } : list));
}
const withCardReason = (context: Context, teacherId: string) => mapNext<Json>(context, (view) => {
  const card = view.card as Json | undefined;
  if (!card) return view;
  const reasons = Array.isArray(view.reasons) ? [...view.reasons as string[]] : [];
  if (!acceptsNewLearners(teacherId) && !reasons.includes('not_certified')) reasons.push('not_certified');
  return { ...view, reasons, listed: reasons.length === 0, card: withCertification(card) };
});

const NO_NEW_LEARNERS = 'Votre échéance de certificat est passée : vous gardez vos élèves actuels mais n’en prenez plus de nouveaux. Faites vérifier un certificat de langue pour accueillir de nouveau.';
function guardRequest(context: Context) {
  const teacherId = typeof context.body.teacherId === 'string' ? context.body.teacherId : '';
  if (isTeacher(userById(teacherId)) && !acceptsNewLearners(teacherId)) throw conflict('Ce professeur n’accueille plus de nouveaux élèves pour le moment.');
  return context.next();
}
async function guardAccept(context: Context) {
  const { actor, params, request } = context;
  if (actor.role === 'teacher') {
    if (!acceptsNewLearners(actor.id)) throw conflict(NO_NEW_LEARNERS);
    const qualification = qualificationOf(actor.id);
    if (qualification.status === 'qualified') {
      const asked = await request<{ summary?: { targetLevel?: string | null; currentLevel?: string | null } | null }>(`/teacher-requests/${params[0]}`).catch(() => null);
      const level = asked?.summary?.targetLevel ?? null;
      if (level && (COURSE_LEVELS as readonly string[]).includes(level) && !qualification.teachableLevels.includes(level)) {
        throw conflict(limitSentence(qualification));
      }
    }
  }
  const result = await context.next();
  // EVO-142 : l'élève accepté par un professeur sans titre est prévenu (une fois pour ce professeur).
  const learner = result && typeof result === 'object' ? (result as Json).learner : null;
  const learnerId = learner && typeof learner === 'object' ? (learner as Json).id : null;
  if (typeof learnerId === 'string') noticePendingTitle(learnerId, actor.id);
  return result;
}
function guardInvitation(context: Context) {
  const { actor, body } = context;
  if (actor.role === 'teacher' && (body.role === undefined || body.role === 'learner') && !acceptsNewLearners(actor.id)) throw conflict(NO_NEW_LEARNERS);
  return context.next();
}

// ---------------------------------------------------------------------------------------------------------------------
// Exemption du certificat et titre de professeur (EVO-142)
// ---------------------------------------------------------------------------------------------------------------------

const CERTIFICATES_LINK = '/espace/profil?onglet=certificats';
const TITLE_LINK = '/espace/contrat';
const span = (upTo: string) => (upTo === 'A1' ? 'le niveau A1' : `les niveaux A1 à ${upTo}`);
const noticeKey = (learnerId: string, teacherId: string) => `${learnerId}:${teacherId}`;
const activeLearnersOf = (teacherId: string) => state().users.filter((user) => user.role === 'learner' && user.status === 'active' && user.teacherId === teacherId);

/** Avis « Votre professeur est en attente de certificat », une fois par couple élève–professeur (comme Identités). */
function noticePendingTitle(learnerId: string | null | undefined, teacherId: string | null | undefined) {
  if (!learnerId || !teacherId || userById(learnerId)?.role !== 'learner' || !titlePending(teacherId)) return;
  const key = noticeKey(learnerId, teacherId);
  if (titleNotices()[key]) return;
  titleNotices()[key] = now();
  const qualification = qualificationOf(teacherId);
  const day = acceptsNewLearners(teacherId) && qualification.deadline ? `, prévue d’ici le ${certificateDate(qualification.deadline)}` : '';
  notify(learnerId, 'teacher_title_pending', 'Votre professeur est en attente de certificat',
    `${nameOf(teacherId)} vous accompagne en attendant la vérification de son certificat de langue${day}. Vous serez prévenu dès qu’il aura obtenu son titre de professeur.`,
    TITLE_LINK, learnerId);
}
/** L'élève quitte ce professeur : l'avis repartira s'il y revient. */
function forgetTitleNotice(learnerId: string, teacherId: string | null | undefined) {
  if (teacherId) delete titleNotices()[noticeKey(learnerId, teacherId)];
}
/** Titre acquis (exemption, certificat vérifié ou délivré) : chaque élève actuel est prévenu. */
function titleChanged(teacherId: string, pendingBefore: boolean) {
  if (!pendingBefore || titlePending(teacherId)) return;
  for (const learner of activeLearnersOf(teacherId)) {
    titleNotices()[noticeKey(learner.id, teacherId)] ??= now();
    notify(learner.id, 'teacher_title_acquired', 'Votre professeur a obtenu son titre',
      `${nameOf(teacherId)} a désormais son titre de professeur LinguaKlar : la mention « Professeur en attente de certificat » disparaît.`,
      TITLE_LINK, learner.id);
  }
}

/** Auteur affiché : « L’équipe LinguaKlar » pour le supra administrateur. */
const authorName = (id: string | null) => (!id ? null : adminRankOf(id) === 'super' ? 'L’équipe LinguaKlar' : userById(id)?.displayName ?? null);
const exemptionView = (item: ExemptionRec) => ({
  id: item.id, levelCode: item.levelCode, teachableLevels: exemptLevelsOf(item.levelCode), reason: item.reason, grantedAt: item.grantedAt,
  grantedByName: authorName(item.grantedBy), revokedAt: item.revokedAt, revokedByName: item.revokedAt ? authorName(item.revokedBy) : null,
  revokedReason: item.revokedReason,
});
const chiefOrSuper = (actor: UserRec) => actor.role === 'admin' && actor.status === 'active'
  && (adminRankOf(actor.id) === 'super' || adminRankOf(actor.id) === 'chief');

function exemptionTarget(actor: UserRec, teacherId: string) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
  const target = userById(teacherId);
  if (!target || (adminRankOf(target.id) === 'super' && target.id !== actor.id)) throw notFound('Compte introuvable.');
  if (target.role !== 'teacher') throw conflict('Seul un professeur peut être exempté du certificat de langue.');
  return target;
}
function teacherExemption(actor: UserRec, teacher: UserRec) {
  const history = exemptions().filter((item) => item.teacherId === teacher.id)
    .sort((a, b) => Number(Boolean(a.revokedAt)) - Number(Boolean(b.revokedAt)) || b.grantedAt.localeCompare(a.grantedAt));
  const current = currentExemption(teacher.id);
  return {
    teacherId: teacher.id, teacherName: teacher.displayName, teaching: qualificationOf(teacher.id), exemption: current ? exemptionView(current) : null,
    history: history.map(exemptionView), canExempt: !current && hasRight(actor, 'certificates.exempt'), canRevoke: Boolean(current) && chiefOrSuper(actor),
  };
}
function exemptionReason(value: unknown, missing: string) {
  const reason = typeof value === 'string' ? value.trim() : '';
  if (!reason) throw invalid(missing);
  if (reason.length > REASON_MAX) throw invalid('Le motif compte 500 caractères au plus.');
  return reason;
}
const journalReason = (reason: string) => {
  const text = reason.replace(/\s+/g, ' ');
  return `, motif : « ${text.length > 110 ? `${text.slice(0, 109)}…` : text} »`;
};

function exempt({ actor, params, body }: Context) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
  if (!hasRight(actor, 'certificates.exempt')) throw forbidden('Vous n’avez pas le droit d’exempter un professeur du certificat de langue.');
  const teacher = exemptionTarget(actor, params[0]);
  const level = typeof body.levelCode === 'string' ? body.levelCode.trim().toUpperCase() : '';
  if (!(COURSE_LEVELS as readonly string[]).includes(level)) throw invalid('Choisissez le niveau le plus haut que ce professeur peut enseigner, de A1 à B2.');
  const reason = exemptionReason(body.reason, 'Indiquez le motif de l’exemption.');
  if (currentExemption(teacher.id)) {
    throw conflict('Ce professeur est déjà exempté du certificat : seul le chef ou le supra administrateur peut retirer l’exemption.');
  }
  const pendingBefore = titlePending(teacher.id);
  exemptions().push({ id: newId(), teacherId: teacher.id, levelCode: level, reason, grantedBy: actor.id, grantedAt: now(),
    revokedAt: null, revokedBy: null, revokedReason: null });
  recordJournal(actor.id, 'identity.teacher_certificate_exempted',
    `a exempté un professeur du certificat de langue (${level === 'A1' ? 'niveau A1' : `niveaux A1 à ${level}`})${journalReason(reason)}`, { target: teacher.id });
  notify(teacher.id, 'teacher_certificate_exempted', 'Vous êtes exempté du certificat de langue',
    `L’équipe LinguaKlar vous a exempté du certificat : votre titre de professeur est acquis et vous pouvez enseigner ${span(level)}.`, CERTIFICATES_LINK, null);
  titleChanged(teacher.id, pendingBefore);
  return teacherExemption(actor, teacher);
}

function revokeExemption({ actor, params, body }: Context) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
  if (!chiefOrSuper(actor)) throw forbidden('Seul le chef ou le supra administrateur peut retirer une exemption du certificat.');
  const teacher = exemptionTarget(actor, params[0]);
  const reason = exemptionReason(body.reason, 'Indiquez le motif du retrait de l’exemption.');
  const current = currentExemption(teacher.id);
  if (!current) throw conflict('Ce professeur n’est pas exempté du certificat.');
  Object.assign(current, { revokedAt: now(), revokedBy: actor.id, revokedReason: reason });
  recordJournal(actor.id, 'identity.teacher_certificate_exemption_revoked',
    `a retiré l’exemption du certificat d’un professeur${journalReason(reason)}`, { target: teacher.id });
  // Ses élèves restent, sans avis : la mention revient, le traitement quotidien ne les prévient pas après coup.
  const pending = titlePending(teacher.id);
  if (pending) for (const learner of activeLearnersOf(teacher.id)) titleNotices()[noticeKey(learner.id, teacher.id)] ??= now();
  const qualification = qualificationOf(teacher.id);
  const day = pending && acceptsNewLearners(teacher.id) && qualification.deadline ? certificateDate(qualification.deadline) : '';
  const text = !pending ? 'Votre certificat vérifié vous permet toujours d’enseigner.'
    : day ? `Ajoutez un certificat de niveau B1 au moins vérifié d’ici le ${day} : vous gardez vos élèves actuels, qui voient « Professeur en attente de certificat ».`
      : 'Ajoutez un certificat de niveau B1 au moins vérifié : vous gardez vos élèves actuels, qui voient « Professeur en attente de certificat ».';
  notify(teacher.id, 'teacher_certificate_exemption_revoked', 'Votre exemption du certificat de langue a été retirée',
    `${text} Écrivez à l’équipe depuis vos messages pour toute question.`, CERTIFICATES_LINK, null);
  return teacherExemption(actor, teacher);
}

/** PUT /admin/users/{id}/teacher : l'élève réaffecté à un professeur sans titre est prévenu. */
async function teacherAssigned(context: Context) {
  const previous = userById(context.params[0])?.teacherId ?? null;
  const result = await context.next();
  const learner = userById(context.params[0]);
  if (learner?.role === 'learner' && learner.teacherId !== previous) {
    forgetTitleNotice(learner.id, previous);
    noticePendingTitle(learner.id, learner.teacherId);
  }
  return result;
}
/** L'élève quitte son professeur, ou le professeur le laisse : l'avis est oublié pour ce couple. */
async function teacherLeft(context: Context, learnerId: string) {
  const previous = userById(learnerId)?.teacherId ?? null;
  const result = await context.next();
  if (userById(learnerId)?.teacherId !== previous) forgetTitleNotice(learnerId, previous);
  return result;
}
/** Carte du professeur de l'élève et vue du suiveur : titre en attente. */
const withTitle = (context: Context) => mapNext<Json>(context, (card) => (typeof card?.id === 'string'
  ? { ...card, certificatePending: titlePending(card.id) } : card));
const followedWithTitle = (context: Context) => mapNext<Json>(context, (view) => {
  const teacher = view.teacher as Json | null | undefined;
  const teacherId = userById(context.params[0])?.teacherId ?? null;
  return teacher && typeof teacher === 'object' ? { ...view, teacher: { ...teacher, certificatePending: titlePending(teacherId) } } : view;
});

interface SummaryShape { total: number; todo:{ kind: string; count: number; link: string; detail?: Record<string, number> | null }[] }
async function withTodos(context: Context) {
  seedNotices();
  const summary = await context.next() as SummaryShape;
  const { actor } = context;
  if (actor.role !== 'admin' || !summary || !Array.isArray(summary.todo)) return summary;
  const todo = [...summary.todo];
  const store = data();
  if (hasRight(actor, 'certificates.verify')) {
    const pending = store.external.filter((item) => item.status === 'pending').length;
    if (pending) todo.push({ kind: 'language_certificates', count: pending, link: '/espace/utilisateurs?onglet=certificats', detail: null });
  }
  if (hasRight(actor, 'certificates.grade')) {
    const copies = attempts().filter((item) => item.status === 'submitted' && independentGrader(actor, item.learnerId)).length;
    if (copies) todo.push({ kind: 'certification_grading', count: copies, link: '/espace/corrections', detail: null });
  }
  if (canDecideSignups(actor)) {
    const pending = store.applications.filter((item) => item.status === 'pending').length;
    if (pending) todo.push({ kind: 'teacher_applications', count: pending, link: '/espace/utilisateurs?onglet=demandes', detail: null });
  }
  const added = todo.slice(summary.todo.length).reduce((sum, item) => sum + item.count, 0);
  return { ...summary, todo, total: summary.total + added };
}

/** Rappels d'exemple des professeurs sans certificat vérifié, ajoutés une fois au magasin des avis. */
function seedNotices() {
  const store = data();
  if (store.seededNotices) return;
  store.seededNotices = true;
  notify(CERT_IDS.elodie, 'teacher_certificate_required', 'Plus que 6 jours pour faire vérifier votre certificat',
    'Sans certificat de langue vérifié à l’échéance, vous gardez vos élèves mais quittez l’annuaire et n’en prenez plus de nouveaux.',
    '/espace/profil?onglet=certificats', null);
  notify(CERT_IDS.bruno, 'teacher_certificate_expired', 'L’échéance de votre certificat est passée',
    'Vous gardez vos élèves actuels, mais vous n’apparaissez plus dans l’annuaire et ne prenez plus de nouveaux élèves.', '/espace/profil?onglet=certificats', null);
}

export const routes: Route[] = [
  // Public, sans session
  ['GET', /^\/public\/certificates\/([^/]+)$/, publicCertificate],
  // Profil de l'appelant : qualification d'un professeur, niveaux limités
  ['GET', /^\/me$/, withTeaching],
  ['PUT', /^\/me\/teacher-profile$/, guardTeacherProfile],
  ['PUT', /^\/me\/(profile|language|native-language)$/, withTeaching],
  // Mes certificats, ceux d'un autre compte
  ['GET', /^\/me\/certificates$/, myCertificates],
  ['GET', new RegExp(`^/users/${UUID}/certificates$`), userCertificates],
  // Dépôt d'un certificat externe
  ['POST', /^\/me\/language-certificates$/, reserve],
  ['POST', new RegExp(`^/me/language-certificates/${UUID}/finalize$`), finalize],
  ['DELETE', new RegExp(`^/me/language-certificates/${UUID}$`), withdraw],
  // Administration
  ['GET', /^\/admin\/language-certificates$/, listExternal],
  ['GET', new RegExp(`^/admin/language-certificates/${UUID}/file$`), fileOf],
  ['POST', new RegExp(`^/admin/language-certificates/${UUID}/verify$`), (context) => decide(context, true)],
  ['POST', new RegExp(`^/admin/language-certificates/${UUID}/refuse$`), (context) => decide(context, false)],
  ['POST', /^\/admin\/certificates\/([^/]+)\/revoke$/, revoke],
  // Devenir professeur
  ['GET', /^\/me\/teacher-application$/, ({ actor }) => applicationView(actor)],
  ['POST', /^\/me\/teacher-application$/, apply],
  ['GET', /^\/admin\/teacher-applications$/, listApplications],
  ['POST', new RegExp(`^/admin/teacher-applications/${UUID}/approve$`), approve],
  ['POST', new RegExp(`^/admin/teacher-applications/${UUID}/refuse$`), refuse],
  // Examen de passage : correcteurs indépendants, certificat à la réussite
  ['GET', /^\/assessments\/grading$/, gradingQueue],
  ['GET', new RegExp(`^/assessments/exams/${UUID}$`), attemptRead],
  ['POST', new RegExp(`^/assessments/exams/${UUID}/grading$`), attemptGrade],
  // Annuaire, demandes de suivi, invitations
  ['GET', /^\/teachers$/, listedTeachers],
  ['GET', /^\/me\/directory-card$/, (context) => withCardReason(context, context.actor.id)],
  ['GET', new RegExp(`^/admin/teachers/${UUID}/directory$`), (context) => withCardReason(context, context.params[0])],
  ['PUT', new RegExp(`^/admin/teachers/${UUID}/directory$`), (context) => withCardReason(context, context.params[0])],
  ['POST', /^\/teacher-requests$/, guardRequest],
  ['POST', new RegExp(`^/teacher-requests/${UUID}/accept$`), guardAccept],
  ['POST', /^\/invitations$/, guardInvitation],
  // Exemption du certificat, titre en attente visible des élèves et des suiveurs (EVO-142)
  ['GET', new RegExp(`^/admin/teachers/${UUID}/certificate-exemption$`), ({ actor, params }) => teacherExemption(actor, exemptionTarget(actor, params[0]))],
  ['POST', new RegExp(`^/admin/teachers/${UUID}/certificate-exemption$`), exempt],
  ['POST', new RegExp(`^/admin/teachers/${UUID}/certificate-exemption/revoke$`), revokeExemption],
  ['PUT', new RegExp(`^/admin/users/${UUID}/teacher$`), teacherAssigned],
  ['POST', /^\/me\/teacher\/leave$/, (context) => teacherLeft(context, context.actor.id)],
  ['POST', new RegExp(`^/learners/${UUID}/release$`), (context) => teacherLeft(context, context.params[0])],
  ['GET', /^\/me\/teacher$/, withTitle],
  ['GET', new RegExp(`^/tracking/followed/${UUID}$`), followedWithTitle],
  // Cloche
  ['GET', /^\/notifications\/summary$/, withTodos],
  ['GET', /^\/notifications$/, (context) => { seedNotices(); return context.next(); }],
];
