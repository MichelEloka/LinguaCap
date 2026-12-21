/*
 * Certificats LinguaKarl (décision du 16/12/2026) : délivrés automatiquement quand un élève réussit l'examen d'un
 * niveau (A1, A2, B1, B2), vérifiables par tout le monde, sans compte, sur `/certificat/<code>`.
 * - `GET /public/certificates/{code}` (sans jeton) → `PublicCertificate` ; 404 « Aucun certificat ne porte ce code. ».
 * - Code : `LK-<niveau>-XXXX-XXXX`, alphabet sans caractères ambigus (ni 0, 1, I, L, O) ; la saisie tolère minuscules,
 *   espaces et tirets oubliés (`normalizeCertificateCode`).
 */
import { requestApi } from './api';

export const certificateLevels = ['A1', 'A2', 'B1', 'B2'] as const;
export type CertificateLevel = (typeof certificateLevels)[number];
export const certificateSkills = ['lecture', 'ecoute', 'ecrit', 'oral'] as const;
export type CertificateSkill = (typeof certificateSkills)[number];

export interface CertificateSkillScore { skill: CertificateSkill; score: number }

export interface PublicCertificate {
  code: string;
  status: 'valid' | 'revoked';
  /** Nom figé à la délivrance. */
  holderName: string;
  levelCode: CertificateLevel;
  issuedAt: string;
  examTitle: string;
  /** Lecture, écoute, écrit, oral (0 à 100), toujours dans cet ordre. */
  skills: CertificateSkillScore[];
  revokedAt: string | null;
  revokedReason: string | null;
}

/** Alphabet des codes : chiffres et lettres sans 0, 1, I, L ni O (lisibles sans confusion, à l'écrit comme à l'oral). */
export const CERTIFICATE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const certificateCodeShape = /^LK-(A1|A2|B1|B2)-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/;
/** Exemple montré dans le champ de saisie. */
export const CERTIFICATE_CODE_EXAMPLE = 'LK-B1-7KQ4-M2XA';
/** Adresse publique de vérification, imprimée sur le certificat (la même en développement : c'est celle du document). */
export const CERTIFICATE_SITE = 'linguakarl.emichfer.org';
export const certificatePath = (code: string) => `/certificat/${code}`;
export const certificateUrl = (code: string) => `https://${CERTIFICATE_SITE}${certificatePath(code)}`;

/**
 * Code saisi ramené à sa forme canonique : majuscules, espaces et séparateurs retirés, tirets remis à leur place
 * (`lk b1 7kq4m2xa` → `LK-B1-7KQ4-M2XA`). Une saisie partielle est formatée au fil de la frappe (`lkb17k` → `LK-B1-7K`).
 */
export function normalizeCertificateCode(value: string): string {
  // Adresse collée en entier (…/certificat/LK-B1-…) : seul le code compte.
  const tail = value.split(/certificat\//i).pop() ?? '';
  const raw = tail.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const parts = [raw.slice(0, 2), raw.slice(2, 4), raw.slice(4, 8), raw.slice(8, 12)].filter(Boolean);
  return parts.join('-');
}

/** Caractères impossibles dans un code (0, 1, I, L, O après le préfixe), pour un message précis. */
export function ambiguousCharacters(code: string): string[] {
  const body = code.replace(/^LK-?/, '').replace(/^(A1|A2|B1|B2)-?/, '').replace(/-/g, '');
  return [...new Set([...body].filter((char) => !CERTIFICATE_ALPHABET.includes(char)))];
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isLevel = (value: unknown): value is CertificateLevel => certificateLevels.includes(value as CertificateLevel);
const isSkill = (value: unknown): value is CertificateSkill => certificateSkills.includes(value as CertificateSkill);
const dateText = (value: unknown) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null);

/** Réponse du service lue avec prudence : un certificat mal formé est refusé plutôt qu'affiché faux. */
export function parsePublicCertificate(raw: unknown): PublicCertificate {
  const invalid = () => new Error('La réponse du service ne correspond pas au contrat attendu.');
  if (!isObject(raw) || typeof raw.code !== 'string' || typeof raw.holderName !== 'string' || !isLevel(raw.levelCode)) throw invalid();
  const issuedAt = dateText(raw.issuedAt);
  if (!issuedAt || (raw.status !== 'valid' && raw.status !== 'revoked')) throw invalid();
  const scores = new Map<CertificateSkill, number>();
  for (const item of Array.isArray(raw.skills) ? raw.skills : []) {
    if (!isObject(item) || !isSkill(item.skill) || typeof item.score !== 'number' || !Number.isFinite(item.score)) continue;
    scores.set(item.skill, Math.min(100, Math.max(0, Math.round(item.score))));
  }
  return {
    code: raw.code,
    status: raw.status,
    holderName: raw.holderName.trim(),
    levelCode: raw.levelCode,
    issuedAt,
    examTitle: typeof raw.examTitle === 'string' && raw.examTitle.trim() ? raw.examTitle.trim() : `Examen de passage ${raw.levelCode}`,
    skills: certificateSkills.filter((skill) => scores.has(skill)).map((skill) => ({ skill, score: scores.get(skill)! })),
    revokedAt: raw.status === 'revoked' ? dateText(raw.revokedAt) : null,
    revokedReason: raw.status === 'revoked' && typeof raw.revokedReason === 'string' && raw.revokedReason.trim() ? raw.revokedReason.trim() : null,
  };
}

/** Certificat d'un code, lu sans session ; l'erreur du service (404 « Aucun certificat ne porte ce code. ») est remontée. */
export async function fetchPublicCertificate(code: string): Promise<PublicCertificate> {
  const raw = await requestApi<unknown>(`/public/certificates/${encodeURIComponent(normalizeCertificateCode(code))}`);
  return parsePublicCertificate(raw);
}
