/**
 * Publicités du simulateur (EVO-085, contrat 1.29.0), comme Identités :
 * - réglage par compte, activé par défaut ; `PUT /admin/users/{id}/ads` `{ enabled }` ; `adsEnabled` sur les comptes de
 *   l'administration ;
 * - réglage général : `GET /admin/ads` et `PUT /admin/ads` `{ enabled?, placements? }` (interrupteur de la plateforme,
 *   emplacements accueil, bibliotheque, module, examens, cartes, fiches) ;
 * - `GET /public/ads` (sans session, EVO-090) : emplacements publics actifs (`fiches`) ;
 * - les deux réglages demandent le droit « ads.manage » (supra et chef administrateur d'office, ou donné à un
 *   administrateur) ;
 * - `GET /me` → `ads { shown, child, placements }` (jamais pour le supra ni le chef administrateur ; child : élève de
 *   moins de 15 ans).
 */
import { conflict, extensionState, forbidden, invalid, notFound, userById, UUID, type Context, type Json, type Route } from './mock-api';
import { activeRightsOf, adminRankOf } from './mock-admins';
import { learnerUnder15 } from './mock-followers';
import { accountAdPlacements, adPlacements, publicAdPlacements, type AdPlacement } from '../features/ads/ads-config';

interface AdsData { disabled: string[]; enabled: boolean; off: AdPlacement[]; updatedAt: string | null }

const ads = () => extensionState<AdsData>('ads', () => ({ disabled: [], enabled: true, off: [], updatedAt: null }));
const enabledFor = (id: string) => !ads().disabled.includes(id);
const ranked = (id: string, role: string) => role === 'admin' && (adminRankOf(id) === 'super' || adminRankOf(id) === 'chief');

async function mapNext<T>(context: Context, change: (payload: T) => T | void) {
  const result = await context.next();
  const wrapped = typeof result === 'object' && result !== null && 'status' in result && 'body' in result && Object.keys(result).length === 2;
  const payload = (wrapped ? (result as { body: unknown }).body : result) as T;
  if (!payload) return result;
  const changed = change(payload) ?? payload;
  return wrapped ? { ...(result as { status: number }), body: changed } : changed;
}

function placementsFor(id: string, role: string): AdPlacement[] {
  const data = ads();
  if (!data.enabled || !enabledFor(id) || ranked(id, role)) return [];
  return accountAdPlacements.filter((placement) => !data.off.includes(placement));
}

/** GET /public/ads : emplacements publics actifs, selon le réglage général seul (aucun compte). */
function publicSettings() {
  const data = ads();
  return { placements: data.enabled ? publicAdPlacements.filter((placement) => !data.off.includes(placement)) : [] };
}

const withAds = (context: Context) => mapNext<Json>(context, (profile) => {
  if (profile.id !== context.actor.id) return;
  const { actor } = context;
  const placements = placementsFor(actor.id, actor.role);
  return { ...profile, ads: { shown: placements.length > 0, child: actor.role === 'learner' && learnerUnder15(actor.id), placements } };
});
const adminRow = (row: Json) => (typeof row?.id === 'string' ? { ...row, adsEnabled: enabledFor(row.id) } : row);
const withDetail = (context: Context) => mapNext<Json>(context, (detail) => (
  detail.user && typeof detail.user === 'object' ? { ...detail, user: adminRow(detail.user as Json) } : detail
));

function requireAdsRight({ actor }: Context) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
  if (!activeRightsOf(actor.id).includes('ads.manage')) throw forbidden('Vous n’avez pas le droit de régler les publicités.');
}

async function setAds(context: Context) {
  const { actor, body, params, request } = context;
  requireAdsRight(context);
  const user = userById(params[0]);
  if (!user || (adminRankOf(user.id) === 'super' && user.id !== actor.id)) throw notFound('Compte introuvable.');
  if (typeof body?.enabled !== 'boolean') throw invalid('Indiquez enabled (vrai ou faux).');
  if (ranked(user.id, user.role)) throw conflict('Le supra administrateur et le chef administrateur ne voient jamais de publicité.');
  const disabled = ads().disabled.filter((id) => id !== user.id);
  ads().disabled = body.enabled ? disabled : [...disabled, user.id];
  return request(`/admin/users/${user.id}`);
}

function settingsView() {
  const data = ads();
  return {
    enabled: data.enabled,
    placements: Object.fromEntries(adPlacements.map((placement) => [placement, !data.off.includes(placement)])),
    updatedAt: data.updatedAt,
  };
}

function getSettings(context: Context) {
  requireAdsRight(context);
  return settingsView();
}

function updateSettings(context: Context) {
  requireAdsRight(context);
  const { body } = context;
  const enabled = body?.enabled;
  const placements = body?.placements;
  if (enabled !== undefined && typeof enabled !== 'boolean') throw invalid('Indiquez vrai ou faux pour enabled.');
  if (placements !== undefined && (typeof placements !== 'object' || placements === null || Array.isArray(placements))) {
    throw invalid('Indiquez placements sous forme d’objet.');
  }
  const entries = Object.entries((placements ?? {}) as Record<string, unknown>);
  if (enabled === undefined && entries.length === 0) throw invalid('Indiquez enabled, placements ou les deux.');
  for (const [placement, value] of entries) {
    if (!adPlacements.includes(placement as AdPlacement)) throw invalid('Emplacement inconnu : accueil, bibliotheque, module, examens, cartes ou fiches.');
    if (typeof value !== 'boolean') throw invalid('Indiquez vrai ou faux pour chaque emplacement.');
  }
  const data = ads();
  const off = new Set(data.off);
  for (const [placement, value] of entries) {
    if (value) off.delete(placement as AdPlacement);
    else off.add(placement as AdPlacement);
  }
  const nextEnabled = typeof enabled === 'boolean' ? enabled : data.enabled;
  const nextOff = adPlacements.filter((placement) => off.has(placement));
  if (nextEnabled !== data.enabled || nextOff.join() !== data.off.join()) {
    data.enabled = nextEnabled;
    data.off = nextOff;
    data.updatedAt = new Date().toISOString();
  }
  return settingsView();
}

export const routes: Route[] = [
  ['GET', /^\/public\/ads$/, publicSettings],
  ['GET', /^\/admin\/ads$/, getSettings],
  ['PUT', /^\/admin\/ads$/, updateSettings],
  ['PUT', new RegExp(`^/admin/users/${UUID}/ads$`), setAds],
  ['GET', /^\/me$/, withAds],
  ['PUT', /^\/me\/(profile|teacher-profile|language|native-language)$/, withAds],
  ['GET', /^\/admin\/users$/, (context) => mapNext<Json[]>(context, (rows) => (Array.isArray(rows) ? rows.map(adminRow) : rows))],
  ['GET', new RegExp(`^/admin/users/${UUID}$`), withDetail],
  ['PUT', new RegExp(`^/admin/users/${UUID}/[a-z-]+$`), withDetail],
  ['DELETE', new RegExp(`^/admin/users/${UUID}/photo$`), withDetail],
];
