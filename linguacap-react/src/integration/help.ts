/*
 * Contrat JSON « Aide contextuelle » (EVO-119, service Suivi). Records Java sérialisés tels quels, `null` explicite ;
 * erreurs `{ code, message }` (INVALID_INPUT 400, CONFLICT 409).
 *
 * L'interface choisit l'aide à montrer (catalogue par profil de `features/help/help-tips.ts`, une bulle par jour et par
 * appareil, jamais pendant une activité ni une fenêtre ouverte) ; Suivi garde les choix du compte, valables sur tous ses
 * appareils :
 * - GET /help → `HelpState` ;
 * - PUT /help/tips/{tipId} `{ choice: later | mastered }` → `HelpState` (« Revoir l'aide plus tard » : elle revient dans
 *   quatre jours ; « Je maîtrise déjà : ne plus revoir ») ;
 * - PUT /help/settings `{ enabled }` → `HelpState` (Mon profil › Préférences) ;
 * - POST /help/reset `{}` → `HelpState` (« Revoir toutes les aides » : choix effacés, aide activée).
 */
import { requestApi } from './api';

export type HelpChoiceKind = 'later' | 'mastered';
export interface HelpChoice { tipId: string; choice: HelpChoiceKind; until: string | null; updatedAt: string }
export interface HelpState { enabled: boolean; resetAt: string | null; choices: HelpChoice[] }

/** Identifiant d'une aide : mots en minuscules et chiffres reliés par un tiret, 60 caractères au plus. */
export const HELP_TIP_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** Aide à montrer selon le choix gardé : jamais si maîtrisée ; remise à plus tard, à partir de sa date de retour. */
export function helpTipDue(state: HelpState, tipId: string, now = Date.now()): boolean {
  const choice = state.choices.find((item) => item.tipId === tipId);
  if (!choice) return true;
  if (choice.choice === 'mastered') return false;
  return !choice.until || Date.parse(choice.until) <= now;
}

// ——— Appels (chemins littéraux : le test de contrat les relit) ———

export const fetchHelpState = (token: string) => requestApi<HelpState>('/help', token);

export const chooseHelpTip = (token: string, tipId: string, choice: HelpChoiceKind) =>
  requestApi<HelpState>(`/help/tips/${encodeURIComponent(tipId)}`, token, { method: 'PUT', body: { choice } });

export const saveHelpSettings = (token: string, enabled: boolean) =>
  requestApi<HelpState>('/help/settings', token, { method: 'PUT', body: { enabled } });

export const resetHelpTips = (token: string) => requestApi<HelpState>('/help/reset', token, { method: 'POST', body: {} });
