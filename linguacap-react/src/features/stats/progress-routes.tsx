/**
 * Adresses de « Mes progrès » (EVO-152), hors du module chargé à la demande : les anciennes adresses de l'espace élève
 * (`/espace/statistiques`, `/espace/resultats`) redirigent vers l'onglet correspondant, sans attendre la page.
 */
import { Navigate, useLocation } from 'react-router-dom';

export const progressHref = '/espace/progres';
export const progressResultsHref = '/espace/progres?onglet=resultats';
export type ProgressTab = 'statistiques' | 'resultats';

/** Ancienne adresse : vers l'onglet de « Mes progrès », en gardant le reste de la recherche (compte d'essai, etc.). */
export function ProgressRedirect({ tab }: { tab: ProgressTab }) {
  const location = useLocation();
  const search = new URLSearchParams(location.search);
  if (tab === 'resultats') search.set('onglet', 'resultats');
  else search.delete('onglet');
  const query = search.toString();
  return <Navigate to={`${progressHref}${query ? `?${query}` : ''}${location.hash}`} replace />;
}
