// Réponses par défaut des écrans statiques (00-core et suivants) pour les lectures ajoutées depuis (cartes de révision,
// Ciné-club) : des données sobres, pour qu'aucune route ne soit signalée « non simulée ». Chargé en dernier (ordre
// alphabétique) : un module plus spécifique qui répond à la même route garde la main. Aucun écran propre.
const summary = { due: 6, newAvailable: 10, learning: 4, learned: 18, total: 42, reviewedToday: 0, newToday: 0, streakDays: 3 };

export function api(role, method, rawPath) {
  const [path] = rawPath.split('?');
  if (method !== 'GET') return undefined;
  if (path === '/learning/cards/summary') {
    return { summary, retention30d: 0.84, byLevel: [{ levelCode: 'A1', total: 38, learned: 18 }, { levelCode: null, total: 4, learned: 0 }] };
  }
  if (path === '/learning/cine') {
    return { learnerId: 'u-l1', languageId: 'de', level: 'A1', films: [], recommendations: [], wordCount: 0 };
  }
  return undefined;
}
