/*
 * Contrat JSON de l'espace « Tests » (EVO-058, contrat 1.17.0, service Suivi). Mêmes conventions que reports.ts : records
 * Java sérialisés tels quels, `null` explicite, aucun champ omis ; dates ISO 8601 ; erreurs `{ code, message }`
 * (INVALID_INPUT 400, FORBIDDEN 403, NOT_FOUND 404, CONFLICT 409).
 *
 * Routes (testeur : `tester` vrai au profil, quel que soit le rôle ; l'administration voit la synthèse) :
 * - GET /tests/me → `MyTests` (verdicts et avis sur les modules de l'appelant).
 * - PUT /tests/results `{ featureId, verdict: ok|ko, text?, clientId }` → `TestResultResponse` ; un « ne marche pas »
 *   (texte obligatoire) ouvre un retour (signalement `target.kind = feature`, catégorie `bug`) servi à l'administration.
 * - POST /tests/ideas `{ featureId, text, clientId }` → 201 `Report` (200 si `clientId` est rejoué), catégorie `idea`.
 * - PUT /tests/module-reviews/{moduleId} `ModuleReviewRequest` → `ModuleReview` (un avis par testeur et par module).
 * - Administration : GET /tests/overview → `TestOverview` ; GET /tests/module-reviews[?moduleId=] → `ModuleReviewList` ;
 *   POST /tests/module-reviews/{reviewId}/handle `{}` → `ModuleReview` ; PUT /admin/users/{userId}/testing
 *   `{ tester, testAccount }` → `AdminUserDetail` ; GET /tests/features/{featureId}/results → `TestFeatureResults`
 *   (EVO-133 : qui a marqué quoi, verdict de chaque testeur et historique avec l'auteur de chaque changement).
 * - Les retours se lisent comme des signalements : GET /reports?scope=mine&target=feature (testeur),
 *   GET /reports?scope=queue&target=feature&status= (administration), GET /reports/{id}, actions /reports/{id}/….
 *   Lien d'un avis au testeur : `/espace/tests?fonction=<featureId>`. Un « corrigé » (`resolve` `fixed`) d'un « ne marche
 *   pas » remet le verdict du testeur à `retest` (« À retester »).
 *
 * Débits : retours hors du plafond des signalements (10 par jour) ; 100 par jour et par testeur ; 3 ouverts par testeur et
 * par fonctionnalité (409).
 */
import { requestApi } from './api';
import type { Report, ReportList, ReportPerson, ReportStatus } from './reports';

/** Identifiant stable d'une fonctionnalité du catalogue : `<profil>.<domaine>.<fonctionnalité>`. */
export const FEATURE_ID = /^(learner|teacher|follower|admin|common)(\.[a-z0-9]+(-[a-z0-9]+)*){2}$/;

/** `retest` : posé par l'équipe (« Corrigé, à retester ») ; le testeur ne l'envoie jamais. */
export type TestVerdict = 'ok' | 'ko' | 'retest';

export interface TestResult { featureId: string; verdict: TestVerdict; updatedAt: string }
export interface TestResultRequest { featureId: string; verdict: 'ok' | 'ko'; text?: string; clientId: string }
export interface TestResultResponse { result: TestResult; report: Report | null }
export interface TestIdeaRequest { featureId: string; text: string; clientId: string }

export interface ModuleReviewRequest {
  moduleTitle: string;
  levelCode?: string;
  languageId?: string;
  trackVersionId?: string;
  rating: number;
  opinion?: string;
  improvements?: string;
}

/** Avis d'un testeur sur un module. `reviewer` : administration seulement (null pour le testeur). */
export interface ModuleReview {
  id: string;
  moduleId: string;
  moduleTitle: string;
  levelCode: string | null;
  languageId: string | null;
  trackVersionId: string | null;
  rating: number;
  opinion: string;
  improvements: string;
  createdAt: string;
  updatedAt: string;
  handledAt: string | null;
  reviewer: ReportPerson | null;
}

export interface MyTests { results: TestResult[]; reviews: ModuleReview[] }

/** Qui a marqué quoi (EVO-133) : verdict courant d'un testeur, avec son nom et sa date. */
export interface TesterVerdict { tester: ReportPerson; verdict: TestVerdict; updatedAt: string }
/** Marque du testeur ou changement d'état (« à retester » : l'administrateur qui a corrigé) ; changedBy null : inconnu. */
export interface TestVerdictChange { tester: ReportPerson; verdict: TestVerdict; at: string; changedBy: ReportPerson | null }
/** GET /tests/features/{featureId}/results (administration) : plus récents d'abord ; historique de 200 lignes au plus. */
export interface TestFeatureResults { featureId: string; results: TesterVerdict[]; history: TestVerdictChange[] }
export interface ModuleReviewList { reviews: ModuleReview[] }

export interface FeatureStat { featureId: string; ok: number; ko: number; retest: number; feedbackOpen: number; ideasOpen: number; lastAt: string | null }
export interface TesterStat { testerId: string; role: string; ok: number; ko: number; retest: number; ideas: number; reviews: number; lastActivityAt: string | null }
export interface ModuleStat { moduleId: string; moduleTitle: string; levelCode: string | null; reviews: number; average: number; unhandled: number }
export interface TestOverview {
  features: FeatureStat[];
  testers: TesterStat[];
  modules: ModuleStat[];
  todo: { feedback: number; reviews: number };
}

/** Limites du contrat. */
export const testLimits = { text: 1000, review: 2000, moduleTitle: 160 } as const;

/** Note d'un module : 1 à 5, chaque valeur nommée. */
export const ratingLabels: Record<number, string> = { 1: 'À revoir', 2: 'Insuffisant', 3: 'Correct', 4: 'Bon', 5: 'Excellent' };

/** Colonnes du tableau du testeur (et états de la synthèse). `todo` : jamais testée. */
export type BoardColumn = 'todo' | 'ko' | 'retest' | 'ok';
export const boardColumns: { id: BoardColumn; label: string; hint: string }[] = [
  { id: 'todo', label: 'À tester', hint: 'Pas encore vérifiées' },
  { id: 'ko', label: 'Ne marche pas', hint: 'Signalées à l’équipe' },
  { id: 'retest', label: 'À retester', hint: 'Corrigées par l’équipe' },
  { id: 'ok', label: 'Ça marche', hint: 'Vérifiées' },
];
export const columnOf = (verdict: TestVerdict | undefined | null): BoardColumn => verdict ?? 'todo';

/** État d'un retour côté testeur (« Mes retours »). */
export function feedbackState(report: Pick<Report, 'status' | 'resolution'>): { label: string; tone: 'blue' | 'amber' | 'green' | 'neutral' | 'red' } {
  if (report.status === 'new') return { label: 'Nouveau', tone: 'blue' };
  if (report.status === 'in_progress') return { label: 'Pris en compte', tone: 'amber' };
  if (report.status === 'rejected') return { label: 'Refusé', tone: 'red' };
  if (report.resolution === 'fixed') return { label: 'Corrigé, à retester', tone: 'green' };
  return { label: 'Clos', tone: 'neutral' };
}
export const isOpenFeedback = (report: Pick<Report, 'status'>) => report.status === 'new' || report.status === 'in_progress';

/** Texte d'un retour ou d'un avis : obligatoire (retour), longueur maximale, sans caractère de contrôle. */
export function testTextProblem(text: string, { required = true, max = testLimits.text as number, empty = 'Décrivez ce qui ne va pas en quelques mots.' } = {}): string | null {
  const trimmed = text.trim();
  if (!trimmed) return required ? empty : null;
  if ([...trimmed].length > max) return `Le texte ne doit pas dépasser ${max.toLocaleString('fr-FR')} caractères.`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(trimmed)) return 'Le texte contient un caractère non autorisé.';
  return null;
}

// ——— Appels (chemins littéraux : le test de contrat les relit) ———

export const fetchMyTests = (token: string) => requestApi<MyTests>('/tests/me', token);

export const saveTestResult = (token: string, body: TestResultRequest) =>
  requestApi<TestResultResponse>('/tests/results', token, { method: 'PUT', body });

export const sendTestIdea = (token: string, body: TestIdeaRequest) =>
  requestApi<Report>('/tests/ideas', token, { method: 'POST', body });

export const saveModuleReview = (token: string, moduleId: string, body: ModuleReviewRequest) =>
  requestApi<ModuleReview>(`/tests/module-reviews/${encodeURIComponent(moduleId)}`, token, { method: 'PUT', body });

export const fetchTestOverview = (token: string) => requestApi<TestOverview>('/tests/overview', token);

/** Verdicts des testeurs et historique d'une fonctionnalité (EVO-133, administration). */
export const fetchFeatureResults = (token: string, featureId: string) =>
  requestApi<TestFeatureResults>(`/tests/features/${encodeURIComponent(featureId)}/results`, token);

export const fetchModuleReviews = (token: string, moduleId?: string) =>
  requestApi<ModuleReviewList>(`/tests/module-reviews${moduleId ? `?moduleId=${encodeURIComponent(moduleId)}` : ''}`, token);

export const handleModuleReview = (token: string, reviewId: string) =>
  requestApi<ModuleReview>(`/tests/module-reviews/${encodeURIComponent(reviewId)}/handle`, token, { method: 'POST', body: {} });

/** Retours du testeur (bugs et idées), les plus récents d'abord. */
export const fetchMyFeedback = (token: string) => requestApi<ReportList>('/reports?scope=mine&target=feature', token);

/** File des retours de l'administration pour un état. */
export const fetchFeedbackQueue = (token: string, status: ReportStatus) =>
  requestApi<ReportList>(`/reports?scope=queue&target=feature&status=${status}`, token);

/** Ouvre un retour ; le marque vu du testeur quand une réponse est nouvelle. */
export const openFeedback = (token: string, report: Pick<Report, 'id' | 'unseen'>) => report.unseen
  ? requestApi<Report>(`/reports/${encodeURIComponent(report.id)}/read`, token, { method: 'POST', body: {} })
  : requestApi<Report>(`/reports/${encodeURIComponent(report.id)}`, token);
