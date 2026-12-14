/**
 * Carte « Cartes du jour » de l'accueil de l'élève : cartes à revoir et nouvelles aujourd'hui, série en cours, bouton
 * vers « Mes cartes ». Lecture : GET /learning/cards/summary, relue après chaque révision et au retour sur l'onglet.
 */
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Flame, Layers, Play, Plus, RotateCcw } from 'lucide-react';
import { Card, Skeleton } from '../../design/kit';
import { cardsHref } from '../../integration/cards';
import { EmptyScene } from '../pilot/learner-common';
import { plural, useCardsOverview } from './cards-data';
import '../pilot/learner-dashboard.css';
import './cards.css';

export function CardsTodayCard({ token }: { token: string }) {
  const { overview, failure, reload } = useCardsOverview(token);
  const summary = overview?.summary;
  const todo = summary ? summary.due + summary.newAvailable : 0;
  const streak = summary?.streakDays;

  return (
    <Card className="rc-today" title="Cartes du jour" icon={<Layers size={19} />}
      description={summary ? (todo ? 'Quelques minutes pour retenir vos mots' : summary.total ? 'Vous êtes à jour' : undefined) : undefined}
      action={streak ? <span className="rc-streak" title="Jours de suite avec au moins une révision"><Flame size={14} aria-hidden="true" /> {plural(streak, 'jour')}</span> : undefined}>
      {!overview ? (
        failure ? (
          <div className="rc-today-failure" role="alert">
            <p>Vos cartes sont momentanément indisponibles.</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={reload}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
          </div>
        ) : (
          <div className="rc-today-loading" role="status" aria-label="Chargement des cartes du jour…">
            <Skeleton width="40%" height={34} /><Skeleton width="75%" /><Skeleton width="55%" height={40} radius={12} />
          </div>
        )
      ) : summary && summary.total === 0 ? (
        <EmptyScene art="books" compact title="Vos cartes arrivent bientôt"
          description="Les mots de chaque module commencé deviendront des cartes à réviser chaque jour." />
      ) : summary && todo === 0 ? (
        <div className="rc-today-done">
          <span className="rc-today-check" aria-hidden="true"><CheckCircle2 size={22} strokeWidth={1.75} /></span>
          <p><strong>Tout est à jour.</strong> {summary.reviewedToday ? `${plural(summary.reviewedToday, 'révision')} aujourd’hui : ` : ''}vos prochaines cartes reviennent demain.</p>
          <Link className="text-link" to={cardsHref}>Voir mes cartes <ArrowRight size={15} aria-hidden="true" /></Link>
        </div>
      ) : summary && (
        <div className="rc-today-body">
          <p className="rc-today-count"><strong>{todo}</strong><span>{todo > 1 ? 'cartes à réviser' : 'carte à réviser'}</span></p>
          <ul className="rc-today-tags">
            {summary.due > 0 && <li className="is-review"><RotateCcw size={13} aria-hidden="true" /> {plural(summary.due, 'à revoir', 'à revoir')}</li>}
            {summary.newAvailable > 0 && <li className="is-new"><Plus size={13} aria-hidden="true" /> {plural(summary.newAvailable, 'nouvelle', 'nouvelles')}</li>}
          </ul>
          <Link className="btn btn-primary rc-today-action" to={cardsHref}><Play size={16} fill="currentColor" aria-hidden="true" /> Réviser mes cartes</Link>
        </div>
      )}
    </Card>
  );
}
