/*
 * Contrat JSON du lexique LinguaKlar des jeux (EVO-160), records Java d'Apprentissage (LexiconService) sérialisés tels
 * quels, `null` explicite ; erreurs `{ code, message }`. Droit « Quiz LinguaKlar » (`quizzes.linguaklar`), le même que les
 * quiz et les défis LinguaKlar : 403 sans lui.
 *
 * Le lexique d'un niveau réunit, sans aucune liste extérieure : les mots des cours publiés du niveau et des niveaux
 * d'avant (avec les pluriels et formes que les cours donnent), les mots ajoutés par l'équipe et les mots signalés « ce mot
 * existe » acceptés. Il sert aux jeux de lettres et complète Stadt, Land, Fluss (thèmes des colonnes).
 *
 * Routes : GET /learning/lexicon (?level, source, state, theme, q, offset : 100 mots par page), POST …/words (201),
 * POST …/words/{id} (modifier), …/words/{id}/hide, …/words/{id}/restore, POST …/course-words (thèmes ou état d'un mot des
 * cours), GET …/reports (file des signalements), POST …/reports/{id}/accept, …/reports/{id}/refuse.
 */
import { requestApi } from './api';

export type LexiconSource = 'course' | 'team' | 'report';
export type LexiconState = 'active' | 'hidden';
export type LexiconPart = 'noun' | 'verb' | 'adjective' | 'adverb' | 'preposition' | 'conjunction' | 'pronoun' | 'number' | 'expression' | 'other';

/** Mot du lexique ; `id` null pour un mot des cours jamais réglé ; `forms` : formes acceptées (pluriel compris). */
export interface LexiconWord {
  id: string | null; key: string; word: string; article: 'der' | 'die' | 'das' | null; plural: string | null; partOfSpeech: LexiconPart | string;
  translation: string | null; translationEn: string | null; levelCode: string; source: LexiconSource; state: LexiconState; themes: string[];
  forms: string[]; updatedAt: string | null;
}
/** Niveau : cours publié ou non, mots ajoutés (équipe, signalements), mots masqués, mots signalés en attente. */
export interface LexiconLevel { levelCode: string; published: boolean; added: number; hidden: number; reports: number }
/** Thème de Stadt, Land, Fluss (liste fermée GridCategories) : libellé allemand, français, anglais. */
export interface LexiconTheme { id: string; label: string; labelFr: string; labelEn: string }
export interface LexiconReason { id: string; label: string }
export interface LexiconPage {
  levels: LexiconLevel[]; levelCode: string; total: number; offset: number; limit: number; words: LexiconWord[]; themes: LexiconTheme[];
  reasons: LexiconReason[]; pendingReports: number;
}
export interface LexiconWordRequest {
  levelCode: string; word: string; article: string | null; plural: string | null; partOfSpeech: string; translation: string;
  translationEn: string | null; themes: string[];
}
export interface LexiconCourseRequest { levelCode: string; word: string; article: string | null; themes: string[]; state: LexiconState }
/** Mot signalé : signalements en attente d'un même mot, réunis (le plus ancien d'abord). */
export interface LexiconReportGroup {
  id: string; word: string; levelCode: string; learners: number; games: string[]; themes: string[]; letters: string[]; meanings: string[];
  firstAt: string; lastAt: string; known: LexiconWord | null;
}
export interface LexiconDecided { id: string; word: string; status: 'accepted' | 'refused'; reason: string | null; levelCode: string; game: string; decidedAt: string | null }
export interface LexiconQueue { pending: LexiconReportGroup[]; decided: LexiconDecided[]; reasons: LexiconReason[]; themes: LexiconTheme[] }
export interface LexiconDecision { status: 'accepted' | 'refused'; reports: number; word: LexiconWord | null }
export interface LexiconFilters { level: string; source?: LexiconSource | ''; state?: LexiconState | ''; theme?: string; q?: string; offset?: number }

export const lexiconAdminPath = '/espace/quiz-linguaklar/lexique';
export const sourceLabels: Record<LexiconSource, string> = { course: 'Cours', team: 'Équipe', report: 'Signalement' };
export const stateLabels: Record<LexiconState, string> = { active: 'Actif', hidden: 'Masqué' };
export const partLabels: Record<LexiconPart, string> = {
  noun: 'Nom commun', verb: 'Verbe', adjective: 'Adjectif', adverb: 'Adverbe', preposition: 'Préposition', conjunction: 'Conjonction', pronoun: 'Pronom',
  number: 'Nombre', expression: 'Expression', other: 'Autre',
};
export const lexiconParts = Object.keys(partLabels) as LexiconPart[];
/** Jeu d'un signalement, en clair. */
export const reportGameLabels: Record<string, string> = {
  categories: 'Stadt, Land, Fluss', letters: 'Moisson de mots', longest: 'Mot-fleuve', anagrams: 'Lettres mêlées',
};

const lexiconQuery = (filters: LexiconFilters) => {
  const params = new URLSearchParams({ level: filters.level });
  if (filters.source) params.set('source', filters.source);
  if (filters.state) params.set('state', filters.state);
  if (filters.theme) params.set('theme', filters.theme);
  if (filters.q?.trim()) params.set('q', filters.q.trim().slice(0, 40));
  if (filters.offset) params.set('offset', String(filters.offset));
  return params.toString();
};

export const fetchLexicon = (token: string, filters: LexiconFilters) => requestApi<LexiconPage>(`/learning/lexicon?${lexiconQuery(filters)}`, token);
export const addLexiconWord = (token: string, body: LexiconWordRequest) =>
  requestApi<LexiconWord>('/learning/lexicon/words', token, { method: 'POST', body });
export const updateLexiconWord = (token: string, id: string, body: LexiconWordRequest) =>
  requestApi<LexiconWord>(`/learning/lexicon/words/${encodeURIComponent(id)}`, token, { method: 'POST', body });
export const hideLexiconWord = (token: string, id: string) =>
  requestApi<LexiconWord>(`/learning/lexicon/words/${encodeURIComponent(id)}/hide`, token, { method: 'POST', body: {} });
export const restoreLexiconWord = (token: string, id: string) =>
  requestApi<LexiconWord>(`/learning/lexicon/words/${encodeURIComponent(id)}/restore`, token, { method: 'POST', body: {} });
export const setCourseWord = (token: string, body: LexiconCourseRequest) =>
  requestApi<LexiconWord>('/learning/lexicon/course-words', token, { method: 'POST', body });
export const fetchWordReports = (token: string) => requestApi<LexiconQueue>('/learning/lexicon/reports', token);
export const acceptWordReport = (token: string, id: string, body: LexiconWordRequest) =>
  requestApi<LexiconDecision>(`/learning/lexicon/reports/${encodeURIComponent(id)}/accept`, token, { method: 'POST', body });
export const refuseWordReport = (token: string, id: string, reason: string) =>
  requestApi<LexiconDecision>(`/learning/lexicon/reports/${encodeURIComponent(id)}/refuse`, token, { method: 'POST', body: { reason } });
