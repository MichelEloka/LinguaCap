/*
 * Contrat JSON des signalements (EVO-048, vague 3, contrat 1.15.0, service Suivi, `ReportResource`). Mêmes conventions
 * que exchanges.ts : records Java sérialisés tels quels, `null` explicite, aucun champ omis ; dates ISO 8601 ; erreurs
 * `{ code, message }` (INVALID_INPUT 400, FORBIDDEN 403, NOT_FOUND 404, CONFLICT 409).
 *
 * Routes :
 * - POST /reports `CreateReportRequest` → 201 `Report` (200 si `clientId` est rejoué) ; 400 forme, ancre ou élément
 *   invalide, ou message de l'appelant lui-même ; 403 message d'un fil ou d'une question que l'appelant ne lit pas ;
 *   404 activité ou message introuvable (un message masqué n'est signalable que par l'administration) ; 409 débit
 *   (10 par jour du pilote, 3 ouverts du même auteur sur un même élément). Pendant un examen (`context: "exam"`), le
 *   signalement est permis : il cite la partie de l'épreuve (300 caractères) et n'est servi qu'à l'administration, jamais
 *   aux comptes Catalogue. Une activité du Ciné-club ou d'un examen se signale sans `trackVersionId`.
 * - GET /reports?scope=mine|queue[&status=new|in_progress|resolved|rejected][&category=] → `ReportList` (`events` vide) ;
 *   GET /reports/{id} → `Report` avec `events` (pour le signaleur : réponses et changements d'état seulement).
 * - POST /reports/{id}/take `{}`, /reply `{ text, clientId }`, /note `{ text }`, /resolve `{ resolution, text?, duplicateOf? }`,
 *   /reject `{ text? }`, /reopen `{}`, /hide-message `{}` (administration, cible message ; résout « moderated » tous les
 *   signalements ouverts sur ce message), /read `{}` (signaleur) → `Report`.
 *
 * Qui traite (Q7) : l'administration pour tout ; les comptes avec permission Catalogue pour les erreurs de contenu et
 * les sons ou images défectueux d'une activité, hors examen ; la modération des messages à l'administration seule. Un
 * signalement n'est vu que de son auteur et de l'équipe qui le traite ; pour le signaleur, les réponses sont signées
 * « L'équipe LinguaKarl » (`authorRole: "team"`). Avis au signaleur : catégorie `report`, genres `report_answered` et
 * `report_resolved`, lien `/espace/signalements?report=<id>`.
 *
 * Ce module contient les types, les libellés et le relevé du contexte technique (aucun appel réseau).
 */
import type { QuestionAnchor } from './exchanges';

/**
 * `idea` (EVO-058, contrat 1.17.0) : proposition d'amélioration d'un testeur, réservée à la cible `feature` ; jamais
 * proposée dans « Signaler un problème » (`reportCategories` ne la liste pas).
 */
export type ReportCategory = 'bug' | 'content' | 'media' | 'inappropriate' | 'other' | 'idea';
export const reportCategories: readonly ReportCategory[] = ['bug', 'content', 'media', 'inappropriate', 'other'];
/**
 * `feature` (EVO-058) : fonctionnalité du catalogue des testeurs (`featureId`), retour « ne marche pas » ou idée d'un
 * testeur, traité par l'administration seule ; exclu de « Mes signalements » et de la file sans le filtre `target=feature`.
 */
export type ReportTargetKind = 'activity' | 'message' | 'question_message' | 'screen' | 'feature' | 'peer_message' | 'wall_post'
  | 'group_message';
/** Où se trouvait l'élément signalé ; un signalement `exam` n'est servi qu'à l'administration. */
export type ReportContext = 'session' | 'library' | 'practice' | 'cine' | 'exam' | 'screen';
export type ReportStatus = 'new' | 'in_progress' | 'resolved' | 'rejected';
/** `moderated` est posée par le masquage du message, jamais choisie dans « Résoudre ». */
export type ReportResolution = 'fixed' | 'duplicate' | 'not_reproducible' | 'not_an_issue' | 'moderated' | 'other';
export const chosenResolutions: readonly ReportResolution[] = ['fixed', 'duplicate', 'not_reproducible', 'not_an_issue', 'other'];
export type ReportRole = 'learner' | 'teacher' | 'follower' | 'staff' | 'admin';
/** Auteur d'une étape : `team` pour le signaleur (réponse signée « L'équipe LinguaKarl »). */
export type ReportEventRole = ReportRole | 'team';

/**
 * Contexte technique joint par l'interface ; le serveur ne garde que ces clés, bien formées : version de l'application,
 * taille de l'écran (« 390x844 »), navigateur (« Chrome 131 »), système (« Android »), connexion, dernière erreur
 * (300 caractères). Ni chaîne User-Agent complète, ni adresse IP, ni contenu de page.
 */
export interface ReportTechnical { app?: string; viewport?: string; browser?: string; os?: string; online?: boolean; lastError?: string | null }

/** Élément signalé, tel que l'interface l'envoie (une seule famille de champs selon `kind`). */
export interface ReportTargetRequest {
  kind: ReportTargetKind;
  /** Absent pour une séquence du Ciné-club ou une partie d'examen (`context` `cine` ou `exam`). */
  trackVersionId?: string;
  activityId?: string;
  anchor?: QuestionAnchor;
  context?: ReportContext;
  sessionId?: string | null;
  messageId?: string;
  questionMessageId?: string;
  /** `feature` : fonctionnalité du catalogue des testeurs (testeur seulement). */
  featureId?: string;
  /** `peer_message` : message entre élèves ; `wall_post` : publication du fil d'une école (EVO-100, contrat 1.34.0). */
  peerMessageId?: string;
  wallPostId?: string;
  /** `group_message` : message d'un groupe dont l'appelant est membre (EVO-129, contrat 1.38.0). */
  groupMessageId?: string;
}
export interface CreateReportRequest {
  category: ReportCategory;
  target: ReportTargetRequest;
  /** Écran (obligatoire pour la cible `screen`) : modèle de route sans identifiant, `^/[A-Za-z0-9/:._-]{0,119}$`. */
  screen?: string;
  technical: ReportTechnical;
  text: string;
  clientId: string;
}

/**
 * Élément signalé vu par l'interface. `excerpt` : extrait figé (élément d'activité, message cité ; 300 caractères ; vide
 * pour une activité entière, un écran, ou un message masqué hors administration). `link` : écran utile au lecteur
 * (l'activité pour l'élève qui l'a signalée, les messages ou les questions), sinon null. `messageHidden` : le message cité
 * est masqué par la modération.
 */
export interface ReportTargetView {
  kind: ReportTargetKind;
  languageId: string | null;
  levelCode: string | null;
  trackVersionId: string | null;
  activityId: string | null;
  activityTitle: string | null;
  anchor: QuestionAnchor | null;
  excerpt: string;
  context: ReportContext | null;
  sessionId: string | null;
  messageId: string | null;
  questionMessageId: string | null;
  messageHidden: boolean;
  link: string | null;
  /** `feature` : fonctionnalité testée (contrat 1.17.0) ; null ailleurs, absent d'un service antérieur. */
  featureId?: string | null;
  /** Message entre élèves ou publication du fil d'une école signalés (EVO-100) ; null ailleurs. */
  peerMessageId?: string | null;
  wallPostId?: string | null;
  /** Message d'un groupe signalé (EVO-129) ; null ailleurs. */
  groupMessageId?: string | null;
  /** Texte entier du message ou de la publication signalés, pour l'administration seule (null sinon). */
  messageText?: string | null;
}

/**
 * Étape de l'historique. `reply` : réponse visible du signaleur ; `note` : note interne (équipe seulement) ; `status` :
 * changement d'état (`status`, `resolution` éventuelle, texte facultatif).
 */
export interface ReportEvent {
  id: string;
  kind: 'reply' | 'note' | 'status';
  status: ReportStatus | null;
  resolution: ReportResolution | null;
  text: string | null;
  authorName: string;
  authorRole: ReportEventRole;
  mine: boolean;
  visibleToReporter: boolean;
  createdAt: string;
}

/** Personne citée (équipe seulement) : `id` null pour un compte supprimé (« Compte supprimé »). */
export interface ReportPerson { id: string | null; name: string; role: ReportRole | null }

/**
 * Signalement. `number` : numéro court (« n° 12 »). `reporter`, `assignee` : équipe seulement (null pour le signaleur) ;
 * `technical` : signaleur et équipe ; `unseen` : réponse ou changement d'état pas encore vus par le signaleur ;
 * `canHandle` : l'appelant traite ce signalement ; `canHide` : administration, message encore présent et non masqué ;
 * `events` : historique (GET /reports/{id} et actions ; vide dans `ReportList`).
 */
export interface Report {
  id: string;
  number: number;
  category: ReportCategory;
  status: ReportStatus;
  resolution: ReportResolution | null;
  duplicateOf: string | null;
  duplicateOfNumber: number | null;
  target: ReportTargetView;
  screen: string | null;
  technical: ReportTechnical | null;
  text: string;
  reporter: ReportPerson | null;
  assignee: ReportPerson | null;
  mine: boolean;
  unseen: boolean;
  canHandle: boolean;
  canHide: boolean;
  createdAt: string;
  updatedAt: string;
  events: ReportEvent[];
}
export interface ReportList { reports: Report[]; counts: { new: number; inProgress: number } }

export interface ReportReplyRequest { text: string; clientId: string }
export interface ReportNoteRequest { text: string }
export interface ReportResolveRequest { resolution: ReportResolution; text?: string; duplicateOf?: string }
export interface ReportRejectRequest { text?: string }

/**
 * Message d'un fil ou réponse à une question après la modération (contrat 1.15.0) : `hidden` vrai pour un message masqué.
 * L'administration le reçoit avec son texte ; les autres reçoivent `hiddenMessageText`. Champ absent d'un service
 * antérieur : message visible.
 */
export interface Moderated { hidden?: boolean }
/** Texte servi à la place d'un message masqué, hors administration (`ExchangeRules.HIDDEN_TEXT`). */
export const hiddenMessageText = 'Message masqué par la modération.';

export const reportLimits = { text: 1000, reply: 2000, excerpt: 300, perDay: 10, openPerElement: 3 } as const;

export const reportCategoryLabels: Record<ReportCategory, { label: string; hint: string }> = {
  bug: { label: 'Bogue', hint: 'Un bouton, une page ou un enregistrement ne fonctionne pas.' },
  content: { label: 'Erreur dans le contenu', hint: 'Une faute, une mauvaise réponse attendue, une consigne peu claire.' },
  media: { label: 'Son ou image défectueux', hint: 'Un son coupé, inaudible ou absent, une image qui ne s’affiche pas.' },
  inappropriate: { label: 'Contenu inapproprié', hint: 'Un propos blessant, déplacé ou hors sujet.' },
  other: { label: 'Autre', hint: 'Tout ce qui mérite l’attention de l’équipe.' },
  idea: { label: 'Idée d’amélioration', hint: 'Une proposition d’un testeur pour améliorer une fonctionnalité.' },
};

export const reportStatusLabels: Record<ReportStatus, { reporter: string; staff: string; tone: 'blue' | 'amber' | 'green' | 'neutral' }> = {
  new: { reporter: 'Envoyé', staff: 'Nouveau', tone: 'blue' },
  in_progress: { reporter: 'Pris en charge', staff: 'En cours', tone: 'amber' },
  resolved: { reporter: 'Traité', staff: 'Résolu', tone: 'green' },
  rejected: { reporter: 'Clos', staff: 'Rejeté', tone: 'neutral' },
};

export const reportResolutionLabels: Record<ReportResolution, string> = {
  fixed: 'Corrigé', duplicate: 'Doublon', not_reproducible: 'Non reproductible', not_an_issue: 'Pas un problème', moderated: 'Message masqué',
  other: 'Autre',
};

export const reportTargetLabels: Record<ReportTargetKind, string> = {
  activity: 'Activité', message: 'Message', question_message: 'Réponse à une question', screen: 'Écran', feature: 'Fonctionnalité',
  peer_message: 'Message entre élèves', wall_post: 'Publication du fil de l’école', group_message: 'Message d’un groupe',
};

/**
 * Titre d'une fonctionnalité du catalogue des testeurs, fourni par features/testing/catalog.ts à son chargement : les
 * écrans des signalements n'embarquent pas le catalogue (les retours `feature` ne s'affichent qu'avec l'espace « Tests »).
 */
let featureTitleLookup: ((featureId: string) => string | null) | null = null;
export function setFeatureTitleLookup(lookup: (featureId: string) => string | null) {
  featureTitleLookup = lookup;
}
/** Titre de la fonctionnalité, sinon « Fonctionnalité » (catalogue pas encore chargé ou fonctionnalité retirée). */
export function featureTitleOf(featureId: string | null | undefined): string {
  return (featureId && featureTitleLookup?.(featureId)) || 'Fonctionnalité';
}

export const reportContextLabels: Record<ReportContext, string> = {
  session: 'Séance', library: 'Bibliothèque', practice: 'Exercices', cine: 'Ciné-club', exam: 'Examen', screen: 'Écran',
};

export const reportRoleLabels: Record<ReportRole, string> = { learner: 'Élève', teacher: 'Professeur', follower: 'Suiveur', staff: 'Équipe', admin: 'Administration' };

/** Référence courte d'un signalement (« n° 12 »), celle des avis, des doublons et des échanges avec l'équipe. */
export const reportNumber = (report: Pick<Report, 'number'>) => `n° ${report.number}`;

/** Traité : résolu ou rejeté. */
export const isClosedReport = (status: ReportStatus) => status === 'resolved' || status === 'rejected';

// ---------------------------------------------------------------------------------------------------------------------
// Écran et contexte technique
// ---------------------------------------------------------------------------------------------------------------------

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Modèle de route d'un écran, sans identifiant ni paramètre : `/espace/eleves/7f…` → `/espace/eleves/:id`. Segments
 * d'identifiants (UUID, nombres longs, jetons) remplacés, comme le refuse le serveur ; caractères hors `[A-Za-z0-9/:._-]` remplacés par « - » ;
 * 120 caractères au plus.
 */
export function screenPattern(path: string): string {
  const bare = (path.split(/[?#]/)[0] || '/').trim();
  const segments = bare.split('/').filter(Boolean).map((segment) => {
    let value = segment;
    try { value = decodeURIComponent(segment); } catch { /* segment illisible : gardé tel quel */ }
    if (UUID_SEGMENT.test(value) || /^\d{4,}$/.test(value) || /\d{6,}/.test(value) || /[0-9a-f]{8}-[0-9a-f]{4}/i.test(value)
      || /^[A-Za-z0-9_-]{24,}$/.test(value) && /\d/.test(value)) return ':id';
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9:._-]/g, '-').slice(0, 60) || '-';
  });
  return `/${segments.join('/')}`.slice(0, 120);
}

let lastError: string | null = null;
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // Dernière erreur de la page (message seul, 300 caractères), jointe au signalement suivant.
  window.addEventListener('error', (event) => { lastError = String(event.message || '').slice(0, 300) || lastError; });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason as unknown;
    const text = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : '';
    if (text) lastError = text.slice(0, 300);
  });
}

/** Navigateur et système lus dans la chaîne User-Agent, réduits à un nom et une version majeure. */
function browserOf(agent: string): { browser: string; os: string } {
  const pick = (pattern: RegExp, name: string) => { const match = agent.match(pattern); return match ? `${name} ${match[1]}` : null; };
  const browser = pick(/Edg\/(\d+)/, 'Edge') ?? pick(/OPR\/(\d+)/, 'Opera') ?? pick(/SamsungBrowser\/(\d+)/, 'Samsung Internet')
    ?? pick(/Firefox\/(\d+)/, 'Firefox') ?? pick(/CriOS\/(\d+)/, 'Chrome') ?? pick(/Chrome\/(\d+)/, 'Chrome')
    ?? pick(/Version\/(\d+)[\d.]* .*Safari/, 'Safari') ?? 'Autre';
  const os = /Android/.test(agent) ? 'Android' : /iPhone|iPad|iPod/.test(agent) ? 'iOS' : /Windows/.test(agent) ? 'Windows'
    : /Mac OS X|Macintosh/.test(agent) ? 'macOS' : /CrOS/.test(agent) ? 'ChromeOS' : /Linux/.test(agent) ? 'Linux' : 'Autre';
  return { browser, os };
}

/** Version de l'interface : celle du contrat qu'elle suit. */
export const appVersion = 'web 1.15.0';

/** Contexte technique du moment (aucune donnée personnelle). */
export function technicalContext(): ReportTechnical {
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const { browser, os } = browserOf(agent);
  const viewport = typeof window === 'undefined' ? '0x0' : `${Math.round(window.innerWidth)}x${Math.round(window.innerHeight)}`;
  return { app: appVersion, viewport, browser, os, online: typeof navigator === 'undefined' ? true : navigator.onLine, lastError };
}

/** Texte d'un signalement : 1 à 1 000 caractères, sans caractère de contrôle (hors saut de ligne et tabulation). */
export function reportTextProblem(text: string, max: number = reportLimits.text): string | null {
  const trimmed = text.trim();
  if (!trimmed) return 'Décrivez le problème en quelques mots.';
  if ([...trimmed].length > max) return `Le texte ne doit pas dépasser ${max.toLocaleString('fr-FR')} caractères.`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(trimmed)) return 'Le texte contient un caractère non autorisé.';
  return null;
}
