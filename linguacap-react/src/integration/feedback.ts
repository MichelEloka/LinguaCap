/*
 * Contrat JSON « Avis et notes » (EVO-091, contrat 1.31.0, service Suivi). Mêmes conventions que reports.ts : records
 * Java sérialisés tels quels, `null` explicite, aucun champ omis ; dates ISO 8601 ; erreurs `{ code, message }`
 * (INVALID_INPUT 400, FORBIDDEN 403, NOT_FOUND 404, CONFLICT 409).
 *
 * Tout compte donne son avis (LinguaKlar en général ou une fonctionnalité) et note les contenus : l'élève les modules, les
 * cours, les exercices, les examens et les fonctionnalités ; le professeur les cours et les fonctionnalités ; le suiveur,
 * l'équipe et l'administration les fonctionnalités. Avis et notes ne remontent qu'à l'administration (jamais aux autres
 * utilisateurs ni au professeur), qui répond et marque « traité » (« Vous avez dit, nous avons fait »).
 *
 * Routes (contracts/README.md, « Avis et notes ») :
 * - GET /feedback/me → `MyFeedback` ; POST /feedback → 201 `FeedbackItem` (200 si `clientId` est rejoué) ;
 *   POST /feedback/prompts → `PromptDecision` ; POST /feedback/nps → 201 `NpsResponse` ;
 *   PUT /feedback/ratings/{targetKind}/{targetRef} → `Rating` ; GET /feedback/{id} → `FeedbackItem`.
 * - Administration : GET /feedback/inbox, POST /feedback/{id}/reply|handle|reopen, GET /feedback/ratings,
 *   GET /feedback/kpis.
 */
import { requestApi, type AccountRole } from './api';
import type { ReportPerson, ReportRole } from './reports';

export type FeedbackKind = 'app' | 'feature' | 'rating' | 'nps';
export type FeedbackStatus = 'new' | 'handled';
export type RatingTargetKind = 'module' | 'course' | 'exercise' | 'exam' | 'feature';
export type RatingReason = 'too_hard' | 'unclear' | 'bug' | 'audio' | 'too_long' | 'too_easy';
export type RatingSource = 'prompt' | 'manual';

export const ratingReasons: readonly RatingReason[] = ['too_hard', 'unclear', 'bug', 'audio', 'too_long', 'too_easy'];
export const ratingTargetKinds: readonly RatingTargetKind[] = ['module', 'course', 'exercise', 'exam', 'feature'];

/** Rubrique du catalogue des fonctionnalités : `<profil>.<rubrique>`. */
export const FEEDBACK_AREA = /^(learner|teacher|follower|admin|common)\.[a-z0-9]+(-[a-z0-9]+)*$/;
/** Identifiant d'un contenu noté (module, cours `de-b1`, exercice, examen, rubrique). */
export const RATING_REF = /^[a-z0-9][a-z0-9.-]{0,79}$/;

export interface FeedbackRequest { kind: 'app' | 'feature'; area?: string | null; screen?: string | null; text: string; clientId: string }
export interface RatingRequest {
  title: string;
  levelCode?: string | null;
  languageId?: string | null;
  trackVersionId?: string | null;
  rating: number;
  reasons?: RatingReason[];
  comment?: string | null;
}
export interface FeedbackRatingLink { targetKind: RatingTargetKind; targetRef: string; targetTitle: string; rating: number; reasons: RatingReason[] }
export interface FeedbackReply { id: string; kind: 'reply' | 'handled'; text: string | null; author: string; createdAt: string }
/** `author` : administration seulement (null pour l'auteur) ; `testAccount` toujours faux pour l'auteur. */
export interface FeedbackItem {
  id: string;
  number: number;
  kind: FeedbackKind;
  area: string | null;
  screen: string | null;
  text: string;
  status: FeedbackStatus;
  createdAt: string;
  updatedAt: string;
  handledAt: string | null;
  author: ReportPerson | null;
  testAccount: boolean;
  rating: FeedbackRatingLink | null;
  npsScore: number | null;
  replies: FeedbackReply[];
}
export interface Rating {
  targetKind: RatingTargetKind;
  targetRef: string;
  targetTitle: string;
  levelCode: string | null;
  languageId: string | null;
  trackVersionId: string | null;
  rating: number;
  reasons: RatingReason[];
  comment: string | null;
  feedbackId: string | null;
  source: RatingSource;
  createdAt: string;
  updatedAt: string;
}
export interface MyFeedback { ratings: Rating[]; items: FeedbackItem[]; nps: { eligible: boolean; lastAnsweredAt: string | null } }
/**
 * Moment d'une demande d'avis facultative (EVO-127) : fin de module (toujours ; un autre jour si une demande a déjà eu
 * lieu), fin de séance ou de jeu (une fois par jour au plus), première utilisation d'une fonctionnalité (une fois).
 */
export type FeedbackOccasion = 'module_end' | 'session_end' | 'game_end' | 'first_use';
export interface PromptRequest { targetKind: RatingTargetKind | 'nps'; targetRef?: string; occasion?: FeedbackOccasion; game?: string }
/** `retryAfter` (EVO-127) : quand redemander (remise à plus tard, autre demande déjà faite ce jour-là), null sinon. */
export interface PromptDecision { ask: boolean; promptKey: string | null; retryAfter?: string | null }
/** « Plus tard » (retour dans trois jours) ou « Ne plus demander pour ceci » (EVO-127). */
export type PromptDismissChoice = 'later' | 'never';
export interface PromptDismissal { promptKey: string; choice: PromptDismissChoice; retryAfter: string | null }
/** Rubriques notées à la fin d'une séance et d'un jeu (EVO-127). */
export const SESSION_AREA = 'learner.seance';
export const GAME_AREA = 'learner.jeux';
export interface NpsRequest { score: number; comment?: string | null; clientId: string }
export interface NpsResponse { id: string; score: number; comment: string | null; createdAt: string }
export interface FeedbackReplyRequest { text: string; clientId: string }
export interface FeedbackHandleRequest { text?: string | null }
export interface FeedbackInbox { items: FeedbackItem[]; counts: { new: number; handled: number } }
export interface RatingSummary { count: number; average: number | null; distribution: number[]; reasons: { reason: RatingReason; count: number }[] }
export interface RatingListItem {
  id: string; rater: ReportPerson; rating: number; reasons: RatingReason[]; comment: string | null; source: RatingSource; testAccount: boolean;
  createdAt: string; updatedAt: string;
}
export interface RatingList { summary: RatingSummary; items: RatingListItem[] }
export interface LowRatedContent {
  targetKind: RatingTargetKind; targetRef: string; targetTitle: string; levelCode: string | null; average: number; count: number; topReasons: RatingReason[];
}
export interface FeedbackKpis {
  from: string;
  to: string;
  testAccountsExcluded: number;
  ratingsByKind: { targetKind: RatingTargetKind; count: number; average: number | null; distribution: number[] }[];
  ratingTrend: { weekStart: string; count: number; average: number | null }[];
  promptFunnel: { shown: number; answered: number; rate: number | null };
  reasons: { reason: RatingReason; count: number; share: number }[];
  lowRated: LowRatedContent[];
  alertRule: { below: number; minCount: number };
  nps: {
    score: number | null; responses: number; promoters: number; passives: number; detractors: number;
    trend: { month: string; score: number | null; responses: number }[];
  };
  byArea: { area: string; feedback: number; ratings: number; average: number | null }[];
  byRole: { role: ReportRole; feedback: number; ratings: number; average: number | null }[];
  inbox: { new: number; handled: number; medianHoursToFirstReply: number | null };
}

/** Correction enregistrée (copie, mission, répétition orale) : l'invitation à noter l'outil de correction peut paraître. */
export const correctionSavedEvent = 'linguacap:correction-saved';

/** Limites du contrat. */
export const feedbackLimits = { text: 1000, reply: 2000, title: 160, perDay: 5 } as const;

// ——— Libellés ———

/** Note de 1 à 5, chaque valeur nommée (mêmes mots que les avis des testeurs). */
export const starLabels: Record<number, string> = { 1: 'À revoir', 2: 'Insuffisant', 3: 'Correct', 4: 'Bon', 5: 'Excellent' };

export const reasonLabels: Record<RatingReason, string> = {
  too_hard: 'Trop difficile', unclear: 'Consigne peu claire', bug: 'Bug ou blocage', audio: 'Problème de son', too_long: 'Trop long', too_easy: 'Trop facile',
};

export const targetKindLabels: Record<RatingTargetKind, { one: string; many: string }> = {
  module: { one: 'Module', many: 'Modules' },
  course: { one: 'Cours', many: 'Cours' },
  exercise: { one: 'Exercice', many: 'Exercices' },
  exam: { one: 'Examen', many: 'Examens' },
  feature: { one: 'Fonctionnalité', many: 'Fonctionnalités' },
};

export const feedbackKindLabels: Record<FeedbackKind, string> = {
  app: 'LinguaKlar en général', feature: 'Fonctionnalité', rating: 'Commentaire d’une note', nps: 'Note de recommandation',
};

export const feedbackStatusLabels: Record<FeedbackStatus, { author: string; staff: string; tone: 'blue' | 'green' }> = {
  new: { author: 'Envoyé', staff: 'À traiter', tone: 'blue' },
  handled: { author: 'Traité', staff: 'Traité', tone: 'green' },
};

/**
 * Rubriques proposées dans « Votre avis sur LinguaKlar » : celles du catalogue des fonctionnalités des testeurs
 * (`src/features/testing/catalogue/*.json`, champ `areas`), réduites à ce qu'un utilisateur reconnaît. Le test
 * feedback.spec.ts vérifie que chacune existe dans le catalogue.
 */
const areaTitles: Record<string, string> = {
  'learner.aujourdhui': 'Aujourd’hui',
  'learner.planning': 'Mon planning',
  'learner.seance': 'Séances',
  'learner.activites': 'Leçons et exercices des cours',
  'learner.bibliotheque': 'Bibliothèque',
  'learner.exercices': 'Espace exercices',
  'learner.cartes': 'Cartes de révision',
  'learner.cine': 'Ciné-club',
  'learner.evaluations': 'Diagnostic, bilans et examens',
  'learner.missions': 'Missions écrites et orales',
  'learner.mots': 'Carnet de mots',
  'learner.resultats': 'Mes progrès · Résultats',
  'learner.messages': 'Messages',
  'learner.questions': 'Questions sur le cours',
  'learner.professeurs': 'Annuaire des professeurs',
  'learner.contrat': 'Mon contrat',
  'learner.ecole': 'Mon école',
  // EVO-127 : premières utilisations et fins de jeu ; EVO-130 : statistiques.
  'learner.examens-blancs': 'Examens blancs',
  'learner.certificats': 'Mes certificats',
  'learner.statistiques': 'Mes progrès · Statistiques',
  'learner.jeux': 'Jeux',
  'teacher.vue-ensemble': 'Vue d’ensemble',
  'teacher.eleves': 'Mes élèves',
  'teacher.fiche-eleve': 'Fiche d’un élève',
  'teacher.seances': 'Séances de l’élève',
  'teacher.parcours': 'Parcours, contrat et examen de passage',
  'teacher.resultats': 'Résultats de l’élève',
  'teacher.corrections': 'Corrections',
  'teacher.messages': 'Messages',
  'teacher.questions': 'Questions des élèves',
  'teacher.contrats': 'Contrats',
  'teacher.alertes': 'Alertes',
  'teacher.invitations': 'Invitations',
  'teacher.ressources': 'Mes ressources',
  'teacher.demandes': 'Demandes de suivi',
  'teacher.profil-enseignant': 'Profil d’enseignant et annuaire',
  'teacher.ecole': 'Mon école',
  'follower.suivi': 'Élèves suivis',
  'follower.synthese': 'Synthèse d’un élève',
  'follower.messages': 'Messages',
  'follower.notifications': 'Avis du suivi',
  'follower.identite': 'Pièce d’identité',
  'admin.accueil': 'Vue d’ensemble',
  'admin.eleves': 'Élèves et demandes de suivi',
  'admin.fiche-eleve': 'Fiche d’un élève',
  'admin.corrections': 'Corrections',
  'admin.messages': 'Messages',
  'admin.questions': 'Questions',
  'admin.catalogue': 'Catalogue',
  'admin.mediatheque': 'Médiathèque',
  'admin.signalements': 'Signalements',
  'admin.comptes': 'Utilisateurs',
  'admin.indicateurs': 'Indicateurs',
  'admin.publicites': 'Publicités',
  'admin.ecoles': 'Écoles',
  'admin.journal': 'Journal des actions',
  'admin.mineurs': 'Mineurs sans suiveur',
  'admin.identites': 'Pièces d’identité',
  'common.application': 'Application mobile',
  'common.connexion': 'Connexion et mot de passe',
  'common.cadre': 'Navigation dans l’espace',
  'common.notifications': 'Cloche et notifications',
  'common.profil': 'Mon profil',
  'common.apparence': 'Thème clair ou sombre',
  'common.langue': 'Langue de l’interface',
  'common.apprendre': 'Fiches gratuites',
  'common.erreurs': 'Erreurs et hors connexion',
  'common.aide': 'Bulles d’aide',
};
export const feedbackAreaIds = Object.keys(areaTitles);

/** Profil du catalogue d'un rôle : l'équipe et l'administration partagent les rubriques `admin`. */
export function areaProfileOf(role: AccountRole): 'learner' | 'teacher' | 'follower' | 'admin' {
  return role === 'staff' ? 'admin' : role;
}

/** Rubriques d'un rôle (les siennes puis les communes). */
export function feedbackAreasFor(role: AccountRole): { id: string; title: string }[] {
  const profile = areaProfileOf(role);
  const own = feedbackAreaIds.filter((id) => id.startsWith(`${profile}.`));
  const common = feedbackAreaIds.filter((id) => id.startsWith('common.'));
  return [...own, ...common].map((id) => ({ id, title: areaTitles[id] }));
}

/** Titre d'une rubrique (l'identifiant brut si cette version de l'interface ne la connaît pas). */
export const areaTitle = (area: string | null | undefined) => (area ? areaTitles[area] ?? area : '');

const profileLabels: Record<string, string> = { learner: 'Élève', teacher: 'Professeur', follower: 'Suiveur', admin: 'Administration', common: 'Tous' };
/** Profil d'une rubrique (« Élève », « Tous »…), pour l'administration. */
export const areaProfileLabel = (area: string) => profileLabels[area.split('.')[0]] ?? '';

// ——— Contenus notés ———

/** Contenu à noter : genre, identifiant et ce que la note enregistre avec elle. */
export interface RatingTarget {
  kind: RatingTargetKind;
  ref: string;
  title: string;
  levelCode?: string | null;
  languageId?: string | null;
  trackVersionId?: string | null;
}

/** Identifiant accepté par le service : mots en minuscules et chiffres reliés par un seul tiret, 80 caractères au plus. */
export function ratingRef(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '').slice(0, 80).replace(/-+$/, '');
}

export const moduleTarget = (module: { id: string; title: string }, level?: { levelCode?: string | null; trackVersionId?: string | null } | null,
  languageId?: string | null): RatingTarget => ({
  kind: 'module', ref: ratingRef(module.id), title: module.title, levelCode: level?.levelCode ?? null, languageId: languageId ?? null,
  trackVersionId: level?.trackVersionId ?? null,
});

/** Cours d'un niveau : `<langue>-<niveau>` (`de-b1`). */
export const courseTarget = (languageId: string, levelCode: string, title: string, trackVersionId?: string | null): RatingTarget => ({
  kind: 'course', ref: `${languageId}-${levelCode}`.toLowerCase(), title, levelCode, languageId, trackVersionId: trackVersionId ?? null,
});

export const exerciseTarget = (id: string, title: string, levelCode?: string | null): RatingTarget => ({
  kind: 'exercise', ref: ratingRef(id), title, levelCode: levelCode ?? null,
});

/** Examen : `passage-<niveau>-(final|midterm)`, `blanc-<sujet>`, `entrainement-<niveau>`. */
export const examTarget = (ref: string, title: string, levelCode?: string | null): RatingTarget => ({
  kind: 'exam', ref: ratingRef(ref), title, levelCode: levelCode ?? null,
});

export const featureTarget = (area: string, title = areaTitle(area)): RatingTarget => ({ kind: 'feature', ref: area, title });

let viewerRole: AccountRole | null = null;
let viewerId: string | null = null;
/**
 * Rôle (et compte, EVO-127 : demandes gardées sur l'appareil) du compte connecté, posés par l'espace : les écrans
 * partagés par plusieurs rôles n'ont pas à les recevoir.
 */
export function setFeedbackViewer(role: AccountRole | null, id: string | null = null) { viewerRole = role; viewerId = id; }
export const feedbackViewer = () => viewerRole;
export const feedbackViewerId = () => viewerId;

/** Le rôle peut-il noter ce genre de contenu ? (même règle que le service : 403 sinon). */
export function canRate(role: AccountRole, kind: RatingTargetKind): boolean {
  if (kind === 'feature') return true;
  if (role === 'learner') return true;
  return role === 'teacher' && kind === 'course';
}

/** Moyenne lisible (« 3,4 »). */
export const formatAverage = (value: number | null | undefined) => (value === null || value === undefined
  ? '—' : value.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

/** Texte d'un avis : obligatoire, longueur maximale, sans caractère de contrôle. */
export function feedbackTextProblem(text: string, { required = true, max = feedbackLimits.text as number } = {}): string | null {
  const trimmed = text.trim();
  if (!trimmed) return required ? 'Écrivez votre avis en quelques mots.' : null;
  if ([...trimmed].length > max) return `Le texte ne doit pas dépasser ${max.toLocaleString('fr-FR')} caractères.`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(trimmed)) return 'Le texte contient un caractère non autorisé.';
  return null;
}

/** Corps d'une note : titre coupé à 160 caractères, motifs pour 3 ou moins seulement, commentaire facultatif. */
export function ratingBody(target: RatingTarget, rating: number, reasons: RatingReason[], comment: string): RatingRequest {
  const text = comment.trim();
  return {
    title: [...target.title.trim()].slice(0, feedbackLimits.title).join('') || 'Sans titre',
    levelCode: target.levelCode ?? null,
    languageId: target.languageId ?? null,
    trackVersionId: target.trackVersionId ?? null,
    rating,
    ...(rating <= 3 && reasons.length ? { reasons } : {}),
    ...(text ? { comment: text } : {}),
  };
}

// ——— Appels (chemins littéraux : le test de contrat les relit) ———

export const fetchMyFeedback = (token: string) => requestApi<MyFeedback>('/feedback/me', token);

export const sendFeedback = (token: string, body: FeedbackRequest) =>
  requestApi<FeedbackItem>('/feedback', token, { method: 'POST', body });

export const askPrompt = (token: string, body: PromptRequest) =>
  requestApi<PromptDecision>('/feedback/prompts', token, { method: 'POST', body });

export const dismissPrompt = (token: string, promptKey: string, choice: PromptDismissChoice) =>
  requestApi<PromptDismissal>('/feedback/prompts/dismiss', token, { method: 'POST', body: { promptKey, choice } });

export const sendNps = (token: string, body: NpsRequest) =>
  requestApi<NpsResponse>('/feedback/nps', token, { method: 'POST', body });

export const saveRating = (token: string, target: Pick<RatingTarget, 'kind' | 'ref'>, body: RatingRequest) =>
  requestApi<Rating>(`/feedback/ratings/${target.kind}/${encodeURIComponent(target.ref)}`, token, { method: 'PUT', body });

export const fetchFeedbackItem = (token: string, id: string) => requestApi<FeedbackItem>(`/feedback/${encodeURIComponent(id)}`, token);

export interface InboxFilters { status?: FeedbackStatus; kind?: FeedbackKind; role?: ReportRole; area?: string; targetKind?: RatingTargetKind }
const queryOf = (filters: object) => {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => [key, String(value)]));
  const text = query.toString();
  return text ? `?${text}` : '';
};

export const fetchFeedbackInbox = (token: string, filters: InboxFilters = {}) =>
  requestApi<FeedbackInbox>(`/feedback/inbox${queryOf(filters)}`, token);

export const replyToFeedback = (token: string, id: string, body: FeedbackReplyRequest) =>
  requestApi<FeedbackItem>(`/feedback/${encodeURIComponent(id)}/reply`, token, { method: 'POST', body });

export const handleFeedback = (token: string, id: string, body: FeedbackHandleRequest) =>
  requestApi<FeedbackItem>(`/feedback/${encodeURIComponent(id)}/handle`, token, { method: 'POST', body });

export const reopenFeedback = (token: string, id: string) =>
  requestApi<FeedbackItem>(`/feedback/${encodeURIComponent(id)}/reopen`, token, { method: 'POST', body: {} });

export const fetchContentRatings = (token: string, target: Pick<RatingTarget, 'kind' | 'ref'>) =>
  requestApi<RatingList>(`/feedback/ratings?targetKind=${target.kind}&targetRef=${encodeURIComponent(target.ref)}`, token);

export interface KpiFilters { from?: string; to?: string; role?: ReportRole; level?: string; targetKind?: RatingTargetKind }
export const fetchFeedbackKpis = (token: string, filters: KpiFilters = {}) =>
  requestApi<FeedbackKpis>(`/feedback/kpis${queryOf(filters)}`, token);
