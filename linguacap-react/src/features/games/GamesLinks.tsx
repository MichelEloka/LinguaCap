/**
 * Liens vers les jeux depuis « Mon école › Classement » (lot B, EVO-121) : classements des jeux de l'école et défis
 * (le professeur y lance un défi à l'école ou à une classe). La page d'une classe (lot A) pointe vers les mêmes adresses
 * avec `?classe=<id>`.
 */
import { Link } from 'react-router-dom';
import { Medal, Swords } from 'lucide-react';
import './games.css';

export function GamesLinks({ schoolId, teacher }: { schoolId: string; teacher: boolean }) {
  return (
    <div className="gm-strip" style={{ marginTop: 'var(--s-4)' }}>
      <Link className="btn btn-outline" to={`/espace/jeux/classements?ecole=${encodeURIComponent(schoolId)}`}>
        <Medal size={17} aria-hidden="true" /> Classements des jeux
      </Link>
      <Link className="btn btn-outline" to="/espace/jeux/defis">
        <Swords size={17} aria-hidden="true" /> {teacher ? 'Lancer un défi à l’école' : 'Défis'}
      </Link>
    </div>
  );
}
