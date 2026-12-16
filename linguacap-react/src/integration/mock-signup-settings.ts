/**
 * Réglages des inscriptions dans le simulateur (EVO-092, contrat 1.32.0 ; EVO-095 et EVO-096, contrat 1.33.0), comme
 * Identités :
 * - `GET /admin/signup-settings` : lu par toute l'administration (403 pour les autres rôles) ;
 * - `PUT /admin/signup-settings` `{ learner?, teacher?, immediateAccess?, phoneRequired? }` : changement partiel ; chaque
 *   réglage exige son droit : « signups.open » (rôles), « signups.immediate » (accès immédiat), supra ou chef
 *   administrateur (téléphone exigé, 409 tant que l'envoi des SMS n'est pas en service) ;
 * - `GET /public/signup-settings` (sans session) : rôles ouverts et accès immédiat ;
 * - `POST /public/signup` : 409 pour un rôle fermé, avant tout le reste (les demandes déjà reçues ne changent pas).
 * L'inscription publique du simulateur est toujours « en service » (`available`), comme `SIGNUP_OPEN=true` ; l'envoi des
 * SMS aussi (`phoneAvailable`, code simulé de mock-phone.ts).
 */
import { conflict, extensionState, forbidden, invalid, type Context, type Route } from './mock-api';
import { activeRightsOf, adminRankOf } from './mock-admins';

interface SignupSettingsData {
  learner: boolean; teacher: boolean; immediateAccess?: boolean; phoneRequired?: boolean; updatedAt: string | null;
}

const settings = () => extensionState<SignupSettingsData>('signup-settings',
  () => ({ learner: true, teacher: true, immediateAccess: true, phoneRequired: false, updatedAt: null }));
/** Réglages en vigueur (un état enregistré avant EVO-095 n'a pas les deux derniers). */
export function signupSettingsNow() {
  const data = settings();
  return { learner: data.learner, teacher: data.teacher, immediateAccess: data.immediateAccess ?? true, phoneRequired: data.phoneRequired ?? false };
}
const view = () => ({ ...signupSettingsNow(), phoneAvailable: true, available: true, updatedAt: settings().updatedAt });
const closedMessages = {
  learner: 'Les inscriptions des élèves sont fermées pour le moment.',
  teacher: 'Les inscriptions des professeurs sont fermées pour le moment.',
} as const;
const fields = ['learner', 'teacher', 'immediateAccess', 'phoneRequired'] as const;

function readSettings({ actor }: Context) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
  return view();
}

function updateSettings(context: Context) {
  const { actor, body } = context;
  readSettings(context);
  // Comme Identités : un champ inconnu est ignoré ; un réglage au moins est attendu.
  const change = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const keys = fields.filter((key) => change[key] !== undefined && change[key] !== null);
  if (!keys.length) throw invalid('Indiquez learner, teacher, immediateAccess ou phoneRequired.');
  if (keys.some((key) => typeof change[key] !== 'boolean')) throw invalid('Indiquez vrai ou faux pour chaque réglage.');
  const rights = activeRightsOf(actor.id);
  if ((keys.includes('learner') || keys.includes('teacher')) && !rights.includes('signups.open')) {
    throw forbidden('Vous n’avez pas le droit d’ouvrir ou de fermer les inscriptions.');
  }
  if (keys.includes('immediateAccess') && !rights.includes('signups.immediate')) {
    throw forbidden('Vous n’avez pas le droit de régler l’accès immédiat à l’inscription.');
  }
  if (keys.includes('phoneRequired')) {
    const rank = adminRankOf(actor.id);
    if (rank !== 'super' && rank !== 'chief') throw forbidden('Seul le supra ou le chef administrateur règle la vérification du téléphone.');
    if (change.phoneRequired === true && !view().phoneAvailable) {
      throw conflict('La vérification du téléphone n’est pas encore en service : configurez d’abord l’envoi des SMS.');
    }
  }
  const data = settings();
  const current = signupSettingsNow();
  const next = Object.fromEntries(fields.map((key) => [key, (change[key] as boolean | undefined) ?? current[key]])) as ReturnType<typeof signupSettingsNow>;
  if (fields.some((key) => next[key] !== current[key])) Object.assign(data, next, { updatedAt: new Date().toISOString() });
  return view();
}

function publicSettings() {
  const { learner, teacher, immediateAccess } = signupSettingsNow();
  return { learner, teacher, immediateAccess };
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
