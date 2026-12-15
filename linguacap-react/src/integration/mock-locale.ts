/*
 * Simulateur · langue de l'interface (EVO-070), aux formes du contrat 1.26.0. Branché par mock-api.ts parmi les modules
 * d'extension ; données dans `extensionState('locale')` (`?reset` les efface).
 *
 * - `GET /me` et les profils renvoyés par `PUT /me/…` et `POST /me/reactivation` : `nativeLanguage` (fr, en ou null).
 * - `PUT /me/native-language` `{ nativeLanguage }` → profil.
 * Comptes d'exemple en français, sauf Lukas Braun (`?as=professeur-nouveau`) : comme tout compte créé pendant la simulation,
 * il n'a pas encore choisi et la question s'affiche à l'ouverture de son espace.
 */
import { extensionState, IDS, invalid, state, type Context, type Json, type Route } from './mock-api';

type Language = 'fr' | 'en';

const languages = () => extensionState<Record<string, Language>>('locale', () => Object.fromEntries(
  state().users.filter((user) => user.id !== IDS.braun).map((user) => [user.id, 'fr' as Language]),
));

async function withLanguage(context: Context) {
  const result = await context.next();
  const wrapped = typeof result === 'object' && result !== null && 'status' in result && 'body' in result && Object.keys(result).length === 2;
  const profile = (wrapped ? (result as { body: unknown }).body : result) as Json | null;
  if (!profile || typeof profile.id !== 'string') return result;
  const changed = { ...profile, nativeLanguage: languages()[profile.id] ?? null };
  return wrapped ? { ...(result as { status: number }), body: changed } : changed;
}

export const routes: Route[] = [
  ['GET', /^\/me$/, withLanguage],
  ['PUT', /^\/me\/(profile|teacher-profile|language)$/, withLanguage],
  ['POST', /^\/me\/(reactivation|terms)$/, withLanguage],
  ['PUT', /^\/me\/native-language$/, ({ actor, body, request }) => {
    const value = (body as Json).nativeLanguage;
    if (value !== 'fr' && value !== 'en') throw invalid('Choisissez le français (fr) ou l’anglais (en).');
    languages()[actor.id] = value;
    return request('/me');
  }],
];
