/**
 * Pastille du lien « Mes cartes » : nombre de cartes dues (GET /learning/cards/summary), relu à chaque changement
 * d'écran, après chaque révision (`cardsChangedEvent`) et au retour sur l'onglet. À monter une fois dans l'espace de
 * l'élève (comme la pastille du contrat) ; un service sans cartes ne change rien.
 */
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { cardsHref } from '../../integration/cards';
import { useWorkspaceBadge } from '../workspace/badges';
import { useCardsOverview } from './cards-data';

export function CardsBadge({ token }: { token: string }) {
  const { pathname } = useLocation();
  const { overview, reload } = useCardsOverview(token);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    reload();
  }, [pathname, reload]);
  useWorkspaceBadge(cardsHref, overview?.summary.due);
  return null;
}
