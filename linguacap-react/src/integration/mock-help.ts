/**
 * Simulateur · aide contextuelle (EVO-119), aux formes de help.ts : `GET /help`, `PUT /help/tips/{tipId}`,
 * `PUT /help/settings`, `POST /help/reset`, comme HelpResource côté Suivi (choix par compte, valables sur tous les
 * appareils ; « plus tard » : retour dans quatre jours). Aide activée au départ, comme en production ; les parcours
 * automatisés ne voient les bulles que s'ils les demandent (`automatedBrowser`, features/help/calm.ts).
 */
import type { Context, Route } from './mock-api';
import { extensionState, invalid } from './mock-api';
import type { HelpChoice, HelpState } from './help';

interface HelpData { settings: Record<string, { enabled: boolean; resetAt: string | null }>; choices: Record<string, HelpChoice[]> }

const TIP = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const LATER_MS = 4 * 24 * 3_600_000;
const data = () => extensionState<HelpData>('help', () => ({ settings: {}, choices: {} }));

function view(userId: string): HelpState {
  const store = data();
  const settings = store.settings[userId] ?? { enabled: true, resetAt: null };
  return { enabled: settings.enabled, resetAt: settings.resetAt, choices: [...(store.choices[userId] ?? [])].sort((a, b) => a.tipId.localeCompare(b.tipId)) };
}

function onlyKeys(body: Record<string, unknown>, keys: string[]) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid('Un objet JSON est attendu.');
  for (const key of Object.keys(body)) if (!keys.includes(key)) throw invalid(`Champ inconnu : ${key}.`);
}

export const routes: Route[] = [
  ['GET', /^\/help$/, ({ actor }: Context) => view(actor.id)],
  ['PUT', /^\/help\/tips\/([^/]+)$/, ({ actor, body, params }: Context) => {
    const tipId = decodeURIComponent(params[0] ?? '');
    if (tipId.length > 60 || !TIP.test(tipId)) throw invalid('Aide inconnue : identifiant en minuscules et tirets, 60 caractères au plus.');
    onlyKeys(body as Record<string, unknown>, ['choice']);
    const choice = (body as { choice?: unknown }).choice;
    if (choice !== 'later' && choice !== 'mastered') throw invalid('Choix inconnu : later (revoir plus tard) ou mastered (ne plus revoir).');
    const store = data();
    const at = new Date();
    const list = (store.choices[actor.id] ?? []).filter((item) => item.tipId !== tipId);
    list.push({ tipId, choice, until: choice === 'later' ? new Date(at.getTime() + LATER_MS).toISOString() : null, updatedAt: at.toISOString() });
    store.choices[actor.id] = list;
    return view(actor.id);
  }],
  ['PUT', /^\/help\/settings$/, ({ actor, body }: Context) => {
    onlyKeys(body as Record<string, unknown>, ['enabled']);
    const enabled = (body as { enabled?: unknown }).enabled;
    if (typeof enabled !== 'boolean') throw invalid('Indiquez enabled (vrai ou faux).');
    const store = data();
    store.settings[actor.id] = { enabled, resetAt: store.settings[actor.id]?.resetAt ?? null };
    return view(actor.id);
  }],
  ['POST', /^\/help\/reset$/, ({ actor, body }: Context) => {
    onlyKeys(body as Record<string, unknown>, []);
    const store = data();
    store.choices[actor.id] = [];
    store.settings[actor.id] = { enabled: true, resetAt: new Date().toISOString() };
    return view(actor.id);
  }],
];
