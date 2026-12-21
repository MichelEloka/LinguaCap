/*
 * Simulateur · certificats LinguaKarl (décision du 16/12/2026), à la forme décidée pour le serveur :
 * - `GET /public/certificates/{code}`, lu sans session (comme `/public/schools`) : le certificat (`PublicCertificate` de
 *   certificates.ts) ; la casse et les espaces du code sont tolérés ; 404 « Aucun certificat ne porte ce code. ».
 *
 * Trois certificats d'exemple, codes fixes :
 * - `LK-B1-7KQ4-M2XA` : B1 valide de Nora Lefèvre (élève `eleve-parcours`), délivré le 12 décembre 2026 ;
 * - `LK-A2-9RTW-4HNC` : A2 valide de Hugo Petit, délivré le 28 octobre 2026 ;
 * - `LK-B2-3FPD-6YJH` : B2 retiré de Léa Durand, délivré le 2 décembre 2026, retiré le 9 décembre 2026 (fraude constatée).
 */
import { notFound, type Context, type Route } from './mock-api';

export const MOCK_CERTIFICATE_CODES = { b1Valid: 'LK-B1-7KQ4-M2XA', a2Valid: 'LK-A2-9RTW-4HNC', revoked: 'LK-B2-3FPD-6YJH' } as const;

export const mockCertificates = [
  {
    code: MOCK_CERTIFICATE_CODES.b1Valid, status: 'valid', holderName: 'Nora Lefèvre', levelCode: 'B1', issuedAt: '2026-12-12T15:20:00Z',
    examTitle: 'Examen de passage B1',
    skills: [{ skill: 'lecture', score: 86 }, { skill: 'ecoute', score: 78 }, { skill: 'ecrit', score: 74 }, { skill: 'oral', score: 81 }],
    revokedAt: null, revokedReason: null,
  },
  {
    code: MOCK_CERTIFICATE_CODES.a2Valid, status: 'valid', holderName: 'Hugo Petit', levelCode: 'A2', issuedAt: '2026-10-28T09:45:00Z',
    examTitle: 'Examen de passage A2',
    skills: [{ skill: 'lecture', score: 92 }, { skill: 'ecoute', score: 88 }, { skill: 'ecrit', score: 79 }, { skill: 'oral', score: 84 }],
    revokedAt: null, revokedReason: null,
  },
  {
    code: MOCK_CERTIFICATE_CODES.revoked, status: 'revoked', holderName: 'Léa Durand', levelCode: 'B2', issuedAt: '2026-12-02T11:00:00Z',
    examTitle: 'Examen de passage B2',
    skills: [{ skill: 'lecture', score: 71 }, { skill: 'ecoute', score: 69 }, { skill: 'ecrit', score: 66 }, { skill: 'oral', score: 72 }],
    revokedAt: '2026-12-09T16:30:00Z', revokedReason: 'Fraude constatée lors de l’épreuve d’expression écrite.',
  },
] as const;

function certificateOf({ params }: Context) {
  const code = decodeURIComponent(params[0] ?? '').toUpperCase().replace(/\s+/g, '');
  const found = mockCertificates.find((certificate) => certificate.code === code);
  if (!found) throw notFound('Aucun certificat ne porte ce code.');
  return structuredClone(found);
}

export const routes: Route[] = [
  ['GET', /^\/public\/certificates\/([^/]+)$/, certificateOf],
];
