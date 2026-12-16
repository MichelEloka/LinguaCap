/**
 * Ouverture des inscriptions par rôle dans le simulateur (EVO-092, contrat 1.32.0), comme Identités :
 * - `GET /admin/signup-settings` : lu par toute l'administration (403 pour les autres rôles) ;
 * - `PUT /admin/signup-settings` `{ learner?, teacher? }` : changement partiel, droit « signups.open » (supra et chef
 *   administrateur d'office, ou donné à un administrateur) ;
 * - `GET /public/signup-settings` (sans session) : rôles ouverts ;
 * - `POST /public/signup` : 409 pour un rôle fermé, avant tout le reste (les demandes déjà reçues ne changent pas).
 * L'inscription publique du simulateur est toujours « en service » (`available`), comme `SIGNUP_OPEN=true`.
 */
import { conflict, extensionState, forbidden, invalid, type Context, type Route } from './mock-api';
import { activeRightsOf } from './mock-admins';

interface SignupSettingsData { learner: boolean; teacher: boolean; updatedAt: string | null }

const settings = () => extensionState<SignupSettingsData>('signup-settings', () => ({ learner: true, teacher: true, updatedAt: null }));
const view = () => { const data = settings(); return { learner: data.learner, teacher: data.teacher, available: true, updatedAt: data.updatedAt }; };
const closedMessages = {
  learner: 'Les inscriptions des élèves sont fermées pour le moment.',
  teacher: 'Les inscriptions des professeurs sont fermées pour le moment.',
} as const;

function readSettings({ actor }: Context) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
  return view();
}

function updateSettings(context: Context) {
  const { actor, body } = context;
  readSettings(context);
  if (!activeRightsOf(actor.id).includes('signups.open')) throw forbidden('Vous n’avez pas le droit d’ouvrir ou de fermer les inscriptions.');
  // Comme Identités : un champ inconnu est ignoré ; learner, teacher ou les deux sont attendus.
  const change = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const keys = (['learner', 'teacher'] as const).filter((key) => change[key] !== undefined && change[key] !== null);
  if (!keys.length) throw invalid('Indiquez learner, teacher ou les deux.');
  if (keys.some((key) => typeof change[key] !== 'boolean')) throw invalid('Indiquez vrai ou faux pour chaque rôle.');
  const data = settings();
  const next = { learner: (change.learner as boolean | undefined) ?? data.learner, teacher: (change.teacher as boolean | undefined) ?? data.teacher };
  if (next.learner !== data.learner || next.teacher !== data.teacher) Object.assign(data, next, { updatedAt: new Date().toISOString() });
  return view();
}

function publicSettings() {
  const data = settings();
  return { learner: data.learner, teacher: data.teacher };
}

async function guardSignup(context: Context) {
  const role = typeof context.body === 'object' && context.body !== null ? (context.body as { role?: unknown }).role : null;
  if ((role === 'learner' || role === 'teacher') && !settings()[role]) throw conflict(closedMessages[role]);
  return context.next();
}

export const routes: Route[] = [
  ['GET', /^\/public\/signup-settings$/, publicSettings],
  ['GET', /^\/admin\/signup-settings$/, readSettings],
  ['PUT', /^\/admin\/signup-settings$/, updateSettings],
  ['POST', /^\/public\/signup$/, guardSignup],
];
