/*
 * Simulateur · accord d'analyse de l'utilisation (décision du 16/12/2026, plan écoles §9), aux formes décidées pour
 * Identités (que l'intégration ajoute au contrat) :
 * - `GET /me` (et les profils renvoyés par `PUT /me/…`) : `analyticsConsent: { granted, decidedAt }` ; sans décision,
 *   `{ granted: false, decidedAt: null }` (sans accord, le compte est exclu des statistiques) ;
 * - `PUT /me/analytics-consent` `{ granted }` → `{ granted, decidedAt }` (400 si `granted` n'est pas vrai ou faux) ;
 * - inscription : `analyticsConsent` de la demande (mock-school-admin.ts), enregistré quand le compte s'ouvre.
 * Données dans `extensionState('analytics-consent')` (`?reset` les efface).
 */
import { extensionState, invalid, now, type Context, type Json, type Route } from './mock-api';

interface Decision { granted: boolean; decidedAt: string }

const decisions = () => extensionState<Record<string, Decision>>('analytics-consent', () => ({}));
const consentOf = (id: string) => decisions()[id] ?? { granted: false, decidedAt: null };

/** Accord donné ou refusé à l'inscription (case facultative). */
export function recordAnalyticsConsent(userId: string, granted: boolean) {
  decisions()[userId] = { granted, decidedAt: now() };
}

async function withConsent(context: Context) {
  const result = await context.next();
  const wrapped = typeof result === 'object' && result !== null && 'status' in result && 'body' in result && Object.keys(result).length === 2;
  const payload = (wrapped ? (result as { body: unknown }).body : result) as Json | null;
  if (!payload || typeof payload !== 'object' || payload.id !== context.actor.id) return result;
  const changed = { ...payload, analyticsConsent: { ...consentOf(context.actor.id) } };
  return wrapped ? { ...(result as { status: number }), body: changed } : changed;
}

function decide({ actor, body }: Context) {
  const unknown = Object.keys(body).find((key) => key !== 'granted');
  if (unknown) throw invalid(`Champ inconnu : ${unknown}.`);
  if (typeof body.granted !== 'boolean') throw invalid('Indiquez votre choix : granted vaut vrai ou faux.');
  const current = consentOf(actor.id);
  // Même choix : la date de la décision ne change pas.
  if (current.decidedAt === null || current.granted !== body.granted) recordAnalyticsConsent(actor.id, body.granted);
  return { ...consentOf(actor.id) };
}

export const routes: Route[] = [
  ['GET', /^\/me$/, withConsent],
  ['PUT', /^\/me\/(profile|teacher-profile|language|native-language)$/, withConsent],
  ['PUT', /^\/me\/analytics-consent$/, decide],
];
