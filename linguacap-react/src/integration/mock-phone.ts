/**
 * Téléphone vérifié par SMS dans le simulateur (EVO-096, contrat 1.33.0), comme Identités, l'envoi des SMS étant
 * toujours « en service » et le code reçu toujours 123456 :
 * - `GET /me` (et le profil renvoyé par `PUT /me/…`) : `phone { number, pending, verified, required, available }` ;
 *   `required` suit le réglage « téléphone exigé » des inscriptions, jamais pour le supra ni le chef administrateur ;
 * - `POST /me/phone/code` `{ phone }` → 204 : numéro ramené à la forme +33612345678 (400 sinon), gardé en attente ;
 * - `POST /me/phone/verification` `{ code }` → profil : le numéro en attente devient celui du compte ;
 * - `GET /admin/users` et la fiche : `phone`, `phoneVerified` (administration seule).
 */
import { conflict, extensionState, invalid, UUID, type Context, type Json, type Route } from './mock-api';
import { adminRankOf } from './mock-admins';
import { signupSettingsNow } from './mock-signup-settings';

/** Code reçu par SMS dans le simulateur. */
export const MOCK_SMS_CODE = '123456';

interface PhoneRec { number: string | null; pending: string | null }
const phones = () => extensionState<Record<string, PhoneRec>>('phone', () => ({}));
const of = (id: string): PhoneRec => phones()[id] ?? { number: null, pending: null };

function normalize(value: unknown): string {
  if (typeof value !== 'string') throw invalid('Indiquez un numéro de téléphone complet, avec l’indicatif du pays (par exemple +33 6 12 34 56 78).');
  let number = value.replace(/[\s.\-() ]/g, '');
  if (number.startsWith('00')) number = `+${number.slice(2)}`;
  if (!/^\+[1-9][0-9]{7,14}$/.test(number)) {
    throw invalid('Indiquez un numéro de téléphone complet, avec l’indicatif du pays (par exemple +33 6 12 34 56 78).');
  }
  return number;
}

async function mapNext<T>(context: Context, change: (payload: T) => T | void) {
  const result = await context.next();
  const wrapped = typeof result === 'object' && result !== null && 'status' in result && 'body' in result && Object.keys(result).length === 2;
  const payload = (wrapped ? (result as { body: unknown }).body : result) as T;
  if (!payload) return result;
  const changed = change(payload) ?? payload;
  return wrapped ? { ...(result as { status: number }), body: changed } : changed;
}

const withPhone = (context: Context) => mapNext<Json>(context, (profile) => {
  if (profile.id !== context.actor.id) return;
  const phone = of(context.actor.id);
  const rank = adminRankOf(context.actor.id);
  const required = signupSettingsNow().phoneRequired && !phone.number && rank !== 'super' && rank !== 'chief';
  return { ...profile, phone: { number: phone.number, pending: phone.pending, verified: Boolean(phone.number), required, available: true } };
});
const adminRow = (row: Json) => {
  if (typeof row?.id !== 'string') return row;
  const phone = of(row.id);
  return { ...row, phone: phone.number, phoneVerified: Boolean(phone.number) };
};
const withDetail = (context: Context) => mapNext<Json>(context, (detail) => (
  detail.user && typeof detail.user === 'object' ? { ...detail, user: adminRow(detail.user as Json) } : detail
));

function unknownFields(body: Json, allowed: string) {
  const unknown = Object.keys(body).find((key) => key !== allowed);
  if (unknown) throw invalid(`Champ inconnu : ${unknown}.`);
}

function requestCode({ actor, body }: Context) {
  unknownFields(body, 'phone');
  const number = normalize(body.phone);
  const current = of(actor.id);
  if (current.number === number) throw conflict('Ce numéro est déjà vérifié.');
  phones()[actor.id] = { ...current, pending: number };
  return { status: 204, body: null };
}

function verifyCode({ actor, body, request }: Context) {
  unknownFields(body, 'code');
  const code = typeof body.code === 'string' ? body.code.replace(/\s+/g, '') : '';
  if (!/^\d{4,10}$/.test(code)) throw invalid('Indiquez le code reçu par SMS (4 à 10 chiffres).');
  const current = of(actor.id);
  if (!current.pending) throw conflict('Demandez d’abord un code.');
  if (code !== MOCK_SMS_CODE) throw conflict('Code incorrect.');
  phones()[actor.id] = { number: current.pending, pending: null };
  return request('/me');
}

export const routes: Route[] = [
  ['GET', /^\/me$/, withPhone],
  ['PUT', /^\/me\/(profile|teacher-profile|language|native-language)$/, withPhone],
  ['POST', /^\/me\/phone\/code$/, requestCode],
  ['POST', /^\/me\/phone\/verification$/, verifyCode],
  ['GET', /^\/admin\/users$/, (context) => mapNext<Json[]>(context, (rows) => (Array.isArray(rows) ? rows.map(adminRow) : rows))],
  ['GET', new RegExp(`^/admin/users/${UUID}$`), withDetail],
  ['PUT', new RegExp(`^/admin/users/${UUID}/[a-z-]+$`), withDetail],
];
