/**
 * Publicités du simulateur (EVO-085, contrat 1.29.0), comme Identités : réglage par compte, activé par défaut ;
 * `GET /me` → `ads { shown, child }` (jamais pour le supra ni le chef administrateur ; child : élève de moins de 15 ans) ;
 * `PUT /admin/users/{id}/ads` `{ enabled }` réservé au supra et au chef administrateur ; `adsEnabled` sur les comptes de
 * l'administration.
 */
import { conflict, extensionState, forbidden, invalid, notFound, userById, UUID, type Context, type Json, type Route } from './mock-api';
import { adminRankOf } from './mock-admins';
import { learnerUnder15 } from './mock-followers';

interface AdsData { disabled: string[] }

const ads = () => extensionState<AdsData>('ads', () => ({ disabled: [] }));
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

const withAds = (context: Context) => mapNext<Json>(context, (profile) => {
  if (profile.id !== context.actor.id) return;
  const { actor } = context;
  return { ...profile, ads: {
    shown: enabledFor(actor.id) && !ranked(actor.id, actor.role),
    child: actor.role === 'learner' && learnerUnder15(actor.id),
  } };
});
const adminRow = (row: Json) => (typeof row?.id === 'string' ? { ...row, adsEnabled: enabledFor(row.id) } : row);
const withDetail = (context: Context) => mapNext<Json>(context, (detail) => (
  detail.user && typeof detail.user === 'object' ? { ...detail, user: adminRow(detail.user as Json) } : detail
));

async function setAds(context: Context) {
  const { actor, body, params, request } = context;
  if (actor.role !== 'admin' || !ranked(actor.id, actor.role)) {
    throw forbidden('Seuls le supra administrateur et le chef administrateur règlent les publicités d’un compte.');
  }
  const user = userById(params[0]);
  if (!user || (adminRankOf(user.id) === 'super' && user.id !== actor.id)) throw notFound('Compte introuvable.');
  if (typeof body?.enabled !== 'boolean') throw invalid('Indiquez enabled (vrai ou faux).');
  if (ranked(user.id, user.role)) throw conflict('Le supra administrateur et le chef administrateur ne voient jamais de publicité.');
  const disabled = ads().disabled.filter((id) => id !== user.id);
  ads().disabled = body.enabled ? disabled : [...disabled, user.id];
  return request(`/admin/users/${user.id}`);
}

export const routes: Route[] = [
  ['PUT', new RegExp(`^/admin/users/${UUID}/ads$`), setAds],
  ['GET', /^\/me$/, withAds],
  ['PUT', /^\/me\/(profile|teacher-profile|language|native-language)$/, withAds],
  ['GET', /^\/admin\/users$/, (context) => mapNext<Json[]>(context, (rows) => (Array.isArray(rows) ? rows.map(adminRow) : rows))],
  ['GET', new RegExp(`^/admin/users/${UUID}$`), withDetail],
  ['PUT', new RegExp(`^/admin/users/${UUID}/[a-z-]+$`), withDetail],
  ['DELETE', new RegExp(`^/admin/users/${UUID}/photo$`), withDetail],
];
