/**
 * Langue des consignes du simulateur (EVO-128) : GET et PUT /learning/instruction-language, comme Apprentissage.
 *
 * - Réglage général (auto : A1 en français, A2 et plus en allemand ; de ; fr) et choix par cours ou par examen
 *   (identifiant du module, exam-<niveau>, mock-<niveau>…) : de ou fr ; auto retire le choix d'un cours.
 * - Seul l'élève lit et modifie ses choix ; gardés avec l'état du simulateur (remis à zéro par `?reset=1`).
 */
import type { Context, Route } from './mock-api';
import { extensionState, forbidden, invalid } from './mock-api';

type Language = 'de' | 'fr';
interface Choices { general: 'auto' | Language; scopes: Record<string, Language> }
const data = () => extensionState<Record<string, Choices>>('instruction-languages', () => ({}));
const SCOPE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function mine(learnerId: string): Choices {
  const store = data();
  return (store[learnerId] ??= { general: 'auto', scopes: {} });
}
const view = (choices: Choices) => ({ general: choices.general, scopes: { ...choices.scopes } });

export const routes: Route[] = [
  ['GET', /^\/learning\/instruction-language$/, ({ actor }: Context) => {
    if (actor.role !== 'learner') throw forbidden('Réservé à l’élève.');
    return view(mine(actor.id));
  }],
  ['PUT', /^\/learning\/instruction-language$/, ({ actor, body }: Context) => {
    if (actor.role !== 'learner') throw forbidden('Réservé à l’élève.');
    const scope = typeof body.scope === 'string' ? body.scope.trim() : '';
    const language = body.language;
    if (scope && (scope.length > 80 || !SCOPE.test(scope))) throw invalid('Cours inconnu : indiquez l’identifiant du module ou de l’examen.');
    if (language !== 'auto' && language !== 'de' && language !== 'fr') {
      throw invalid('Langue des consignes : allemand (de), français (fr) ou selon le niveau (auto).');
    }
    const choices = mine(actor.id);
    if (!scope) choices.general = language;
    else if (language === 'auto') delete choices.scopes[scope];
    else choices.scopes[scope] = language;
    return view(choices);
  }],
];
