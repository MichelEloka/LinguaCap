/**
 * « En ligne » du simulateur (EVO-081, contrat 1.28.0) : PUT /presence et GET /presence, comme PresenceResource côté Suivi.
 *
 * - Un battement met le compte en ligne ({ online: false } le remet hors ligne) ; sans battement depuis 150 s, il repasse
 *   hors ligne.
 * - Contacts : l'élève voit son professeur, son correcteur et ses suiveurs ; le professeur et le correcteur leurs élèves ;
 *   le suiveur les élèves qu'il suit ; l'administration tout compte en ligne sauf elle-même. L'administration n'est vue
 *   en ligne que par l'administration.
 * - Démonstration : Marie Weber (professeur), Léa et Yanis sont en ligne au départ, pour montrer le point vert.
 */
import type { Context, Route, UserRec } from './mock-api';
import { extensionState, IDS, state, userById } from './mock-api';
import { activeFollowerPairs } from './mock-followers';

const EXPIRY_MS = 150_000;
/** Compte → dernier battement (ms) ; absent ou trop ancien : hors ligne. */
/** EVO-135 : active, compte → dernier battement où la personne se servait de l'appli (absent d'un état plus ancien). */
interface PresenceData { seen: Record<string, number>; offline: string[]; active?: Record<string, number> }

const seed = (): PresenceData => {
  const now = Date.now();
  return { seen: { [IDS.weber]: now, [IDS.suivi]: now, [IDS.yanis]: now }, offline: [] };
};
const data = () => extensionState<PresenceData>('presence', seed);

function isOnline(id: string, now = Date.now()) {
  const store = data();
  const seen = store.seen[id];
  // Comptes de démonstration : toujours en ligne tant qu'ils n'ont pas dit le contraire.
  const demo = id === IDS.weber || id === IDS.suivi || id === IDS.yanis;
  return !store.offline.includes(id) && seen !== undefined && (demo || now - seen < EXPIRY_MS);
}

function contactsOf(viewer: UserRec): string[] {
  const users = state().users.filter((user) => user.id !== viewer.id && user.status === 'active');
  if (viewer.role === 'admin') return users.map((user) => user.id);
  const pairs = activeFollowerPairs();
  const ids = new Set<string>();
  if (viewer.role === 'learner') {
    if (viewer.teacherId) ids.add(viewer.teacherId);
    if (viewer.reviewerId) ids.add(viewer.reviewerId);
    for (const pair of pairs) if (pair.learnerId === viewer.id) ids.add(pair.followerId);
  } else {
    for (const user of users) if (user.role === 'learner' && (user.teacherId === viewer.id || user.reviewerId === viewer.id)) ids.add(user.id);
    for (const pair of pairs) if (pair.followerId === viewer.id) ids.add(pair.learnerId);
  }
  // Un administrateur n'est vu en ligne que par l'administration.
  return [...ids].filter((id) => userById(id)?.role !== 'admin');
}

export const routes: Route[] = [
  ['PUT', /^\/presence$/, ({ actor, body }: Context) => {
    const store = data();
    const online = body.online !== false;
    store.seen[actor.id] = Date.now();
    store.offline = store.offline.filter((id) => id !== actor.id);
    if (!online) store.offline.push(actor.id);
    // EVO-135 : activité dans l'appli (absente : vaut online), comme PresenceResource.
    if (online && body.active !== false) (store.active ??= {})[actor.id] = Date.now();
    return { status: 204, body: null };
  }],
  ['GET', /^\/presence$/, ({ actor }: Context) => {
    const now = Date.now();
    return { online: contactsOf(actor).filter((id) => isOnline(id, now)) };
  }],
];
