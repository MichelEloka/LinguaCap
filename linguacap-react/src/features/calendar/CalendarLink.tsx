/**
 * « Voir le calendrier » (EVO-153) : lien du planning, de « Mes rencontres » et de l'agenda des rencontres du professeur
 * vers le calendrier, dans la vue utile (`vue` : jour, semaine, mois ou liste).
 */
import { Link } from 'react-router-dom';
import { CalendarRange } from 'lucide-react';
import { CALENDAR_PATH } from './calendar-navigation';

export function CalendarLink({ view, className = 'btn btn-outline btn-sm' }: { view?: 'jour' | 'semaine' | 'mois' | 'liste'; className?: string }) {
  return (
    <Link className={className} to={view ? `${CALENDAR_PATH}?vue=${view}` : CALENDAR_PATH}>
      <CalendarRange size={16} aria-hidden="true" /> Voir le calendrier
    </Link>
  );
}
