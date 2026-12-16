/*
 * Journal « qui a fait quoi » (EVO-099, contrat 1.34.0), servi par Suivi, plus récent d'abord, par pages de 50
 * (`nextCursor` : page suivante, null à la fin) :
 * - `GET /schools/{id}/journal?teacherId=&learnerId=&from=&to=&cursor=` : actions des professeurs de l'école et
 *   événements de l'école, pour ses professeurs (principal compris) et l'administration ;
 * - `GET /admin/journal?actorId=&learnerId=&schoolId=&type=&from=&to=&cursor=` : tout administrateur ;
 * - `GET /learners/{id}/history?cursor=` : qui a fait quoi sur un élève, pour son référent, les professeurs de son école
 *   et l'administration.
 * Une entrée ne porte jamais le texte d'un message ; le supra administrateur n'y figure jamais (Suivi l'exclut).
 */
import { requestApi } from './api';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const textOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null);

/** Auteur, nom figé au moment de l'action (« Compte supprimé » après effacement), école de l'auteur à ce moment. */
export interface JournalActor { id: string | null; name: string; role: string | null; schoolId: string | null; schoolName: string | null }
export interface JournalRef { id: string | null; name: string | null }
export interface JournalEntry {
  id: string;
  occurredAt: string;
  /** Type d'événement (identity.*, learning.*, assessment.*) ou action de Suivi (tracking.*). */
  action: string;
  /** Phrase française courte (« a corrigé la mission : validée »), sans contenu de message. */
  summary: string;
  actor: JournalActor;
  learner: JournalRef | null;
  target: JournalRef | null;
  school: JournalRef | null;
}
export interface JournalPage { entries: JournalEntry[]; nextCursor: string | null }

/**
 * Filtres d'une lecture du journal : chaque route n'en garde que les siens (`actorId` devient `teacherId` pour le journal
 * d'une école ; l'historique d'un élève n'en a aucun). Dates « AAAA-MM-JJ », jours inclus (heure de Paris).
 */
export interface JournalFilters { actorId?: string; learnerId?: string; schoolId?: string; type?: string; from?: string; to?: string }

/** Lecture d'une page : `cursor` null pour la première. */
export type JournalReader = (filters: JournalFilters, cursor: string | null) => Promise<JournalPage>;

/** Producteurs proposés par le filtre de type (le service accepte aussi un type exact). */
export const journalProducers = [
  { value: 'identity', label: 'Comptes et écoles' },
  { value: 'learning', label: 'Parcours et séances' },
  { value: 'assessment', label: 'Évaluations et corrections' },
  { value: 'tracking', label: 'Messages et suivi' },
] as const;

const cursorPattern = /^\d{1,19}_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function ref(raw: unknown): JournalRef | null {
  if (!isObject(raw)) return null;
  const id = textOrNull(raw.id);
  const name = textOrNull(raw.name);
  return id || name ? { id, name } : null;
}

function entry(raw: unknown): JournalEntry | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || typeof raw.occurredAt !== 'string') return null;
  const actor = isObject(raw.actor) ? raw.actor : {};
  return {
    id: raw.id, occurredAt: raw.occurredAt, action: typeof raw.action === 'string' ? raw.action : '',
    summary: typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary : 'a effectué une modification',
    actor: {
      id: textOrNull(actor.id), name: textOrNull(actor.name) ?? 'Compte inconnu', role: textOrNull(actor.role),
      schoolId: textOrNull(actor.schoolId), schoolName: textOrNull(actor.schoolName),
    },
    learner: ref(raw.learner), target: ref(raw.target), school: ref(raw.school),
  };
}

export function parseJournalPage(raw: unknown): JournalPage {
  const data = isObject(raw) ? raw : {};
  const entries = (Array.isArray(data.entries) ? data.entries : []).map(entry).filter((item): item is JournalEntry => item !== null);
  const next = typeof data.nextCursor === 'string' && cursorPattern.test(data.nextCursor) ? data.nextCursor : null;
  return { entries, nextCursor: next };
}

function query(values: Record<string, string | null | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (!value) continue;
    if ((key === 'from' || key === 'to') && !datePattern.test(value)) continue;
    params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** Journal d'une école (professeurs de l'école et administration) ; `actorId` filtre un professeur de l'école. */
export async function fetchSchoolJournal(token: string, schoolId: string, filters: JournalFilters = {}, cursor: string | null = null): Promise<JournalPage> {
  const search = query({ teacherId: filters.actorId, learnerId: filters.learnerId, from: filters.from, to: filters.to, cursor });
  return parseJournalPage(await requestApi<unknown>(`/schools/${encodeURIComponent(schoolId)}/journal${search}`, token));
}

/** Journal de l'administration, tous filtres. */
export async function fetchAdminJournal(token: string, filters: JournalFilters = {}, cursor: string | null = null): Promise<JournalPage> {
  const search = query({ actorId: filters.actorId, learnerId: filters.learnerId, schoolId: filters.schoolId, type: filters.type,
    from: filters.from, to: filters.to, cursor });
  return parseJournalPage(await requestApi<unknown>(`/admin/journal${search}`, token));
}

/** Historique d'un élève (son référent, les professeurs de son école, l'administration). */
export async function fetchLearnerHistory(token: string, learnerId: string, cursor: string | null = null): Promise<JournalPage> {
  return parseJournalPage(await requestApi<unknown>(`/learners/${encodeURIComponent(learnerId)}/history${query({ cursor })}`, token));
}
