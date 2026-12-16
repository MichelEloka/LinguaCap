/*
 * Écoles à l'inscription (EVO-098, contrat 1.34.0), sans session : recherche par nom (`GET /public/schools?q=`, écoles
 * actives et visibles dans la recherche, 20 au plus) et école d'un code d'invitation (`GET /public/schools/code/{code}`,
 * 404 « Code inconnu. »). L'intention d'école choisie part avec la demande d'inscription (`school` de
 * PublicSignupRequest et de SignupCompletionRequest) ; Identités la contrôle (400, 409 explicites) et l'applique quand
 * le compte s'ouvre.
 */
import { requestApi } from './api';
import { isSchoolColor, type SchoolColor } from '../design/palette';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0);

/** Règles partagées avec Identités (SchoolRules.java). */
export const SCHOOL_LIMITS = { nameMin: 3, nameMax: 80, descriptionMax: 1000, queryMin: 2, queryMax: 80, codeLength: 8, reasonMax: 500 } as const;

/** École trouvée par la recherche : faits publics, sans nom de personne. */
export interface SchoolCard {
  id: string;
  name: string;
  description: string;
  color: SchoolColor;
  logoUrl: string | null;
  teacherCount: number;
  learnerCount: number;
}

/** École d'un code d'invitation actif. */
export interface SchoolCodeView { id: string; name: string }

/**
 * Intention d'école d'une inscription : créer son école (professeur, qui en devient le principal), demander à en
 * rejoindre une (professeur ou élève, demande en attente), y entrer par son code (élève).
 */
export type SchoolIntent =
  | { action: 'create'; name: string; description?: string }
  | { action: 'join'; schoolId: string }
  | { action: 'code'; code: string };

export function parseSchoolCard(raw: unknown): SchoolCard | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  return {
    id: raw.id, name: raw.name, description: text(raw.description), color: isSchoolColor(raw.color) ? raw.color : 'sapin',
    logoUrl: typeof raw.logoUrl === 'string' && /^https:\/\//.test(raw.logoUrl) ? raw.logoUrl : null,
    teacherCount: count(raw.teacherCount), learnerCount: count(raw.learnerCount),
  };
}

/** Texte cherché ramené à la forme qu'Identités contrôle (espaces réduits). */
export const schoolQuery = (value: string) => value.replace(/\s+/g, ' ').trim();

/** Écoles dont le nom contient le texte (2 caractères au moins, sinon aucune requête). */
export async function searchPublicSchools(query: string): Promise<SchoolCard[]> {
  const q = schoolQuery(query);
  if (q.length < SCHOOL_LIMITS.queryMin) return [];
  const raw = await requestApi<unknown>(`/public/schools?q=${encodeURIComponent(q.slice(0, SCHOOL_LIMITS.queryMax))}`);
  return (Array.isArray(raw) ? raw : []).map(parseSchoolCard).filter((item): item is SchoolCard => item !== null);
}

/** Code saisi : espaces et tirets retirés, en majuscules (Identités ignore la casse). */
export const normalizeSchoolCode = (value: string) => value.replace(/[\s-]/g, '').toUpperCase();
/** Forme d'un code (8 lettres et chiffres) ; un code de la bonne forme peut encore être inconnu (404). */
export const schoolCodeShape = /^[A-Z0-9]{8}$/;

/** École d'un code d'invitation actif ; l'erreur du service (404 « Code inconnu. ») est remontée telle quelle. */
export async function findSchoolByCode(code: string): Promise<SchoolCodeView> {
  const raw = await requestApi<unknown>(`/public/schools/code/${encodeURIComponent(normalizeSchoolCode(code))}`);
  if (!isObject(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') {
    throw new Error('La réponse du service ne correspond pas au contrat attendu.');
  }
  return { id: raw.id, name: raw.name };
}
