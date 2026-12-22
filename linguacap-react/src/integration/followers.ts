/*
 * Contrat JSON des suiveurs (EVO-022, vague 4, contrat 1.16.0) : liens élève ↔ suiveur chez Identités, synthèse lue par le
 * suiveur chez Suivi. Le fil de messages élève ↔ suiveur est le canal `follower` de la messagerie (exchanges.ts) : aucune
 * route ici. Mêmes conventions que exchanges.ts : records sérialisés tels quels, `null` explicite, dates ISO 8601, erreurs
 * `{ code, message }` (INVALID_INPUT 400, FORBIDDEN 403, NOT_FOUND 404, CONFLICT 409).
 *
 * Routes (Identités) :
 * - Élève : GET /me/followers → `FollowerLinkList` ; POST /me/followers `FollowerInviteRequest` → 202 `{ message }` (même
 *   réponse quelle que soit l'adresse ; 5 invitations par jour, 3 liens ouverts au plus : 409) ;
 *   POST /me/followers/{linkId}/(revoke|accept|decline) `{}` → `FollowerLink` (retrait d'un lien imposé : 403).
 * - Suiveur : GET /me/followed → `FollowedList` ; POST /me/followed/{linkId}/accept `{ adultDeclared: true }` (400 sans la
 *   déclaration) et POST /me/followed/{linkId}/leave `{}` (lien imposé : 403) → `FollowedList`.
 * - Référent et administration : GET /learners/{id}/followers → `LearnerFollowers` ; POST /learners/{id}/followers
 *   `FollowerInviteRequest` → 202 `{ message }` (`pending_learner`, ou `active` et `imposed` pour un élève de moins de
 *   15 ans) ; POST /learners/{id}/followers/{linkId}/revoke `{}` (administration ; le référent pour un lien imposé) ;
 *   PUT /learners/{id}/under-15 `{ under15, parentalConsent }` → `LearnerFollowers` (passage à vrai sans
 *   `parentalConsent: true` : 400, 1.30.0).
 * Route (Suivi) : GET /tracking/followed/{learnerId} → `FollowerView` (404 sans lien actif). `objective.examDate` reste null
 * tant que Suivi ne connaît pas de date de session.
 *
 * Ce module ne contient que des types, des libellés et des lectures sûres : aucun appel réseau.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Liens
// ---------------------------------------------------------------------------------------------------------------------

/** Lien de l'élève avec son suiveur : parent, tuteur ou tutrice, ou autre proche. */
export type FollowerRelation = 'parent' | 'tutor' | 'other';
export const followerRelations: readonly FollowerRelation[] = ['parent', 'tutor', 'other'];
/**
 * États d'un lien : invitation envoyée (compte du suiveur pas encore activé ou lien pas encore accepté par lui), en attente
 * de l'accord de l'élève (proposé par le professeur ou l'administration), actif, suspendu (lien actif dont l'un des deux
 * comptes n'est plus actif : aucun accès du suiveur, fil en lecture seule), refusé, retiré, expiré (7 jours).
 */
export type FollowerLinkStatus = 'invited' | 'pending_learner' | 'active' | 'suspended' | 'declined' | 'revoked' | 'expired';
const linkStatuses: readonly FollowerLinkStatus[] = ['invited', 'pending_learner', 'active', 'suspended', 'declined', 'revoked', 'expired'];
export type FollowerInviterRole = 'learner' | 'teacher' | 'admin';
export type FollowerEndReason = 'learner' | 'follower' | 'staff' | 'expired' | 'erasure';

/**
 * Lien vu par l'élève, son professeur référent ou l'administration. `followerId` null tant que l'invitation n'est pas
 * ouverte ; `displayName` : nom donné à l'invitation, puis celui du compte du suiveur ; jamais d'adresse. `imposed` : lien
 * posé par le professeur ou l'administration pour un élève de moins de 15 ans (retrait par eux seuls).
 */
export interface FollowerLink {
  id: string;
  learnerId: string;
  followerId: string | null;
  displayName: string;
  photoUrl: string | null;
  relation: FollowerRelation;
  status: FollowerLinkStatus;
  invitedByRole: FollowerInviterRole;
  invitedByName: string | null;
  imposed: boolean;
  createdAt: string;
  acceptedAt: string | null;
  endedAt: string | null;
  endedReason: FollowerEndReason | null;
  /** Invitation : fin de validité ; null sinon. */
  expiresAt?: string | null;
  /**
   * Pièce d'identité du suiveur vérifiée par l'administration (EVO-102, contrat 1.35.0) : badge « Identité vérifiée »
   * sur un lien actif. Absent d'une passerelle antérieure : false.
   */
  identityVerified: boolean;
  /** Compte du suiveur ouvert par l'invitation, en attente de la validation de l'administration (EVO-134). */
  awaitingApproval?: boolean;
}
export interface FollowerLinkList { followers: FollowerLink[] }
/**
 * Suiveurs d'un élève vus par son référent ou l'administration, avec la case « moins de 15 ans » et, pour un élève de
 * moins de 15 ans (EVO-102), l'échéance du suiveur accepté (`followerDeadline`, null avec un lien actif) et la présence
 * d'un lien actif (`followerAccepted`).
 */
export interface LearnerFollowers {
  learnerId: string;
  under15: boolean;
  followers: FollowerLink[];
  followerDeadline: string | null;
  followerAccepted: boolean;
}
export interface FollowerInviteRequest { email: string; displayName: string; relation: FollowerRelation }
export interface FollowerInviteResult { message: string }

/** Élève suivi (lien actif), vu par le suiveur. */
export interface FollowedLearner {
  linkId: string;
  learnerId: string;
  displayName: string;
  photoUrl: string | null;
  relation: FollowerRelation;
  since: string;
  imposed: boolean;
}
/**
 * Invitation reçue par le suiveur (« Léa vous invite à suivre ses progrès »), à accepter avec la déclaration de majorité.
 * `displayName` : nom de l'élève ; l'identifiant de l'élève n'est connu qu'après l'accord.
 */
export interface FollowedInvitation {
  linkId: string;
  displayName: string;
  photoUrl: string | null;
  relation: FollowerRelation;
  invitedByRole: FollowerInviterRole;
  imposed: boolean;
  createdAt: string;
  expiresAt: string | null;
}
export interface FollowedList { learners: FollowedLearner[]; invitations: FollowedInvitation[] }

/** Bornes (contrôlées aussi par Identités). */
export const followerLimits = { openLinks: 3, followed: 5, invitationsPerDay: 5, displayName: 80, email: 254 } as const;

export const relationLabels: Record<FollowerRelation, { label: string; short: string }> = {
  parent: { label: 'Parent', short: 'parent' },
  tutor: { label: 'Tuteur ou tutrice', short: 'tuteur ou tutrice' },
  other: { label: 'Autre proche', short: 'proche' },
};
export const relationOf = (value: unknown): FollowerRelation => (value === 'parent' || value === 'tutor' ? value : 'other');

/** Libellés d'état : pour l'élève (`learner`) et pour le personnel (`staff`), avec leur ton. */
export const linkStatusLabels: Record<FollowerLinkStatus, { learner: string; staff: string; tone: 'green' | 'amber' | 'blue' | 'neutral' }> = {
  invited: { learner: 'Invitation envoyée', staff: 'Invitation envoyée', tone: 'blue' },
  pending_learner: { learner: 'Attend votre accord', staff: 'Attend l’accord de l’élève', tone: 'amber' },
  active: { learner: 'Actif', staff: 'Actif', tone: 'green' },
  suspended: { learner: 'Suspendu', staff: 'Suspendu', tone: 'amber' },
  declined: { learner: 'Refusé', staff: 'Refusé', tone: 'neutral' },
  revoked: { learner: 'Retiré', staff: 'Retiré', tone: 'neutral' },
  expired: { learner: 'Expiré', staff: 'Expiré', tone: 'neutral' },
};
/** Lien ouvert : compté dans les 3 suiveurs au plus. */
export const isOpenLink = (link: Pick<FollowerLink, 'status'>) =>
  link.status === 'invited' || link.status === 'pending_learner' || link.status === 'active' || link.status === 'suspended';
/** Explication d'un lien suspendu : l'un des deux comptes n'est plus actif. */
export const suspendedText = 'Suivi suspendu : l’un des deux comptes n’est plus actif. Le suiveur n’a plus accès aux progrès et le fil reste en lecture seule.';

/** Adresse électronique plausible (le service fait foi). */
export const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

// ---------------------------------------------------------------------------------------------------------------------
// Synthèse lue par le suiveur (Suivi, liste blanche de champs)
// ---------------------------------------------------------------------------------------------------------------------

/** Certificat visé (EVO-021) : copie de l'entrée du catalogue. */
export interface FollowTargetCertificate { name: string; issuer: string; format: string | null; levelCode: string; retired?: boolean }
export interface FollowObjective {
  startLevel: string | null;
  targetLevel: string | null;
  targetDate: string | null;
  targetCertificate: FollowTargetCertificate | null;
  examDate: string | null;
}
/** État du niveau en cours : à jour, en retard, en pause, terminé, pas encore commencé. */
export type FollowStatus = 'on_track' | 'late' | 'paused' | 'completed' | 'not_started';
export interface FollowLevel { code: string; title: string; progressPercent: number; status: FollowStatus }
export interface FollowDay { date: string; minutes: number }
export interface FollowWeek { minutes: number; sessionsDone: number; sessionsPlanned: number; days?: FollowDay[] }
export interface FollowMockSection { section: string; percent: number }
export interface FollowMockExams { count: number; last: { family: string; levelCode: string; sections: FollowMockSection[] } | null }
export interface FollowMilestone { kind: string; date: string; label: string }

/**
 * Synthèse d'un élève pour son suiveur (§7.3 du plan) : jamais de réponse, de copie, de note de professeur, de message
 * d'un autre fil, d'adresse ni d'autre suiveur. `week.days` (7 jours, du plus ancien au plus récent) : facultatif.
 */
export interface FollowerView {
  learner: { id: string; displayName: string; photoUrl: string | null; languageId: string | null };
  objective: FollowObjective | null;
  level: FollowLevel | null;
  week: FollowWeek;
  weeks: { weekStart: string; minutes: number }[];
  lateSessions: number;
  nextDueDate: string | null;
  competences: { competence: string; percent: number }[];
  mockExams: FollowMockExams;
  milestones: FollowMilestone[];
  /** certificatePending (EVO-142) : le professeur n'a pas encore son titre (« Professeur en attente de certificat »). */
  teacher: { displayName: string; certificatePending?: boolean } | null;
  thread: { unread: number; lastMessageAt: string | null };
  freshness: { syncedAt: string | null } | null;
  /** Série de jours prévus tenus d'affilée (EVO-066, contrat 1.20.0) ; null d'un service antérieur. */
  streak: { current: number; best: number } | null;
  /**
   * Rencontres en ligne avec le professeur (EVO-137), pour le suiveur d'un élève de moins de 15 ans seulement : nombre de
   * rencontres tenues, date de la dernière, dernier compte rendu et sa date ; null sinon (ou d'un service antérieur).
   */
  meetings: FollowMeetings | null;
}
export interface FollowMeetings { held: number; lastHeldAt: string | null; lastReport: string | null; lastReportAt: string | null }

export const followStatusLabels: Record<FollowStatus, { label: string; tone: 'green' | 'amber' | 'neutral' | 'blue' }> = {
  on_track: { label: 'À jour', tone: 'green' },
  late: { label: 'En retard', tone: 'amber' },
  paused: { label: 'En pause', tone: 'neutral' },
  completed: { label: 'Niveau terminé', tone: 'green' },
  not_started: { label: 'Parcours à venir', tone: 'blue' },
};

export const mockSectionLabels: Record<string, string> = { lesen: 'Lesen', hoeren: 'Hören', schreiben: 'Schreiben', sprechen: 'Sprechen' };
export const mockFamilyLabels: Record<string, string> = { goethe: 'Goethe', telc: 'telc', osd: 'ÖSD', testdaf: 'TestDaF', linguacap: 'LinguaKlar' };

// ---------------------------------------------------------------------------------------------------------------------
// Lectures sûres (un champ absent ou inattendu ne casse jamais l'écran)
// ---------------------------------------------------------------------------------------------------------------------

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const textOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null);
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
const percent = (value: unknown) => Math.max(0, Math.min(100, count(value)));
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isObject) : []);

const inviter = (value: unknown): FollowerInviterRole => (value === 'teacher' || value === 'admin' ? value : 'learner');
const endReason = (value: unknown): FollowerEndReason | null =>
  (value === 'learner' || value === 'follower' || value === 'staff' || value === 'expired' || value === 'erasure' ? value : null);

export function parseFollowerLink(raw: unknown): FollowerLink {
  const data = isObject(raw) ? raw : {};
  const status = linkStatuses.includes(data.status as FollowerLinkStatus) ? data.status as FollowerLinkStatus : 'expired';
  return {
    id: text(data.id), learnerId: text(data.learnerId), followerId: textOrNull(data.followerId),
    displayName: text(data.displayName, 'Suiveur'), photoUrl: textOrNull(data.photoUrl), relation: relationOf(data.relation), status,
    invitedByRole: inviter(data.invitedByRole), invitedByName: textOrNull(data.invitedByName), imposed: data.imposed === true,
    createdAt: text(data.createdAt), acceptedAt: textOrNull(data.acceptedAt), endedAt: textOrNull(data.endedAt),
    endedReason: endReason(data.endedReason), expiresAt: textOrNull(data.expiresAt), identityVerified: data.identityVerified === true,
    awaitingApproval: data.awaitingApproval === true,
  };
}
export const parseFollowerLinks = (raw: unknown): FollowerLink[] =>
  list(isObject(raw) ? raw.followers : null).map(parseFollowerLink).filter((link) => link.id);
export function parseLearnerFollowers(raw: unknown, learnerId: string): LearnerFollowers {
  const data = isObject(raw) ? raw : {};
  const followers = parseFollowerLinks(data);
  return {
    learnerId: text(data.learnerId, learnerId), under15: data.under15 === true, followers,
    followerDeadline: textOrNull(data.followerDeadline),
    // Passerelle antérieure : un lien actif suffit.
    followerAccepted: typeof data.followerAccepted === 'boolean' ? data.followerAccepted : followers.some((link) => link.status === 'active'),
  };
}
export function parseFollowedList(raw: unknown): FollowedList {
  const data = isObject(raw) ? raw : {};
  return {
    learners: list(data.learners).filter((item) => typeof item.learnerId === 'string' && typeof item.linkId === 'string').map((item) => ({
      linkId: item.linkId as string, learnerId: item.learnerId as string, displayName: text(item.displayName, 'Élève'), photoUrl: textOrNull(item.photoUrl),
      relation: relationOf(item.relation), since: text(item.since), imposed: item.imposed === true,
    })),
    invitations: list(data.invitations).filter((item) => typeof item.linkId === 'string').map((item) => ({
      linkId: item.linkId as string, displayName: text(item.displayName, 'Élève'), photoUrl: textOrNull(item.photoUrl), relation: relationOf(item.relation),
      invitedByRole: inviter(item.invitedByRole), imposed: item.imposed === true, createdAt: text(item.createdAt), expiresAt: textOrNull(item.expiresAt),
    })),
  };
}

export function parseFollowerView(raw: unknown): FollowerView {
  const data = isObject(raw) ? raw : {};
  const learner = isObject(data.learner) ? data.learner : {};
  const objective = isObject(data.objective) ? data.objective : null;
  const certificate = objective && isObject(objective.targetCertificate) ? objective.targetCertificate : null;
  const level = isObject(data.level) ? data.level : null;
  const week = isObject(data.week) ? data.week : {};
  const mock = isObject(data.mockExams) ? data.mockExams : {};
  const last = isObject(mock.last) ? mock.last : null;
  const thread = isObject(data.thread) ? data.thread : {};
  const status = level?.status;
  return {
    learner: { id: text(learner.id), displayName: text(learner.displayName, 'Élève'), photoUrl: textOrNull(learner.photoUrl), languageId: textOrNull(learner.languageId) },
    objective: objective ? {
      startLevel: textOrNull(objective.startLevel), targetLevel: textOrNull(objective.targetLevel), targetDate: textOrNull(objective.targetDate),
      targetCertificate: certificate && typeof certificate.name === 'string' ? {
        name: certificate.name, issuer: text(certificate.issuer), format: textOrNull(certificate.format), levelCode: text(certificate.levelCode),
        ...(certificate.retired === true ? { retired: true } : {}),
      } : null,
      examDate: textOrNull(objective.examDate),
    } : null,
    level: level && typeof level.code === 'string' ? {
      code: level.code, title: text(level.title), progressPercent: percent(level.progressPercent),
      status: status === 'on_track' || status === 'late' || status === 'paused' || status === 'completed' || status === 'not_started' ? status : 'on_track',
    } : null,
    week: {
      minutes: count(week.minutes), sessionsDone: count(week.sessionsDone), sessionsPlanned: count(week.sessionsPlanned),
      ...(Array.isArray(week.days) ? { days: list(week.days).map((day) => ({ date: text(day.date), minutes: count(day.minutes) })).filter((day) => day.date).slice(-7) } : {}),
    },
    weeks: list(data.weeks).map((item) => ({ weekStart: text(item.weekStart), minutes: count(item.minutes) })).filter((item) => item.weekStart).slice(-4),
    lateSessions: count(data.lateSessions),
    nextDueDate: textOrNull(data.nextDueDate),
    competences: list(data.competences).filter((item) => typeof item.competence === 'string')
      .map((item) => ({ competence: item.competence as string, percent: percent(item.percent) })),
    mockExams: {
      count: count(mock.count),
      last: last ? { family: text(last.family), levelCode: text(last.levelCode),
        sections: list(last.sections).filter((item) => typeof item.section === 'string').map((item) => ({ section: item.section as string, percent: percent(item.percent) })) } : null,
    },
    milestones: list(data.milestones).filter((item) => typeof item.label === 'string' && typeof item.date === 'string')
      .map((item) => ({ kind: text(item.kind), date: item.date as string, label: item.label as string })),
    teacher: isObject(data.teacher) && typeof data.teacher.displayName === 'string'
      ? { displayName: data.teacher.displayName, certificatePending: data.teacher.certificatePending === true } : null,
    thread: { unread: count(thread.unread), lastMessageAt: textOrNull(thread.lastMessageAt) },
    freshness: isObject(data.freshness) ? { syncedAt: textOrNull(data.freshness.syncedAt) } : null,
    streak: isObject(data.streak) ? { current: count(data.streak.current), best: count(data.streak.best) } : null,
    meetings: isObject(data.meetings) ? { held: count(data.meetings.held), lastHeldAt: textOrNull(data.meetings.lastHeldAt),
      lastReport: textOrNull(data.meetings.lastReport), lastReportAt: textOrNull(data.meetings.lastReportAt) } : null,
  };
}

/** Ce que le suiveur voit et ne voit jamais (§7.3), affiché dans « Ce que vous voyez ». */
export const followerSees = [
  'Le prénom, le nom et la photo de l’élève, son objectif et son niveau en cours',
  'Son avancement, son temps de travail et ses séances de la semaine et des quatre dernières',
  'Ses séances en retard et la date de la prochaine échéance',
  'Ses pourcentages moyens par compétence et le résultat de ses examens blancs',
  'Ses étapes franchies et le nom de son professeur',
  'Pour un élève de moins de 15 ans : ses rencontres en visio avec son professeur et leur dernier compte rendu',
  'Votre fil de messages avec l’élève',
] as const;
export const followerNeverSees = [
  'Ses réponses, ses copies, ses textes et ses enregistrements',
  'Les notes et commentaires de ses professeurs (sauf le compte rendu des rencontres d’un élève de moins de 15 ans)',
  'Ses échanges avec son professeur, son correcteur ou l’équipe LinguaKlar',
  'Ses autres suiveurs et leurs messages',
  'Son contrat, son carnet de mots, son adresse',
] as const;
/** Les mêmes listes, adressées à l'élève (« Mes suiveurs »). */
export const learnerFollowerSees = [
  'Votre prénom, votre nom, votre photo, votre objectif et votre niveau en cours',
  'Votre avancement, votre temps de travail et vos séances, semaine après semaine',
  'Vos séances en retard et votre prochaine échéance',
  'Vos pourcentages par compétence et vos résultats aux examens blancs',
  'Vos étapes franchies et le nom de votre professeur',
  'Si vous avez moins de 15 ans : vos rencontres en visio avec votre professeur et leur dernier compte rendu',
] as const;
export const learnerFollowerNeverSees = [
  'Vos réponses, vos copies, vos textes et vos enregistrements',
  'Les notes et commentaires de vos professeurs (sauf, avant 15 ans, le compte rendu de vos rencontres)',
  'Vos échanges avec votre professeur, votre correcteur ou l’équipe LinguaKlar',
  'Vos autres suiveurs et leurs messages',
  'Votre contrat, votre carnet de mots, votre adresse',
] as const;
