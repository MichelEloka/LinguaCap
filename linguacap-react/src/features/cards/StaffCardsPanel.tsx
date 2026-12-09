/**
 * Fiche élève du professeur et du correcteur, onglet « Mots et cartes » : statistiques des cartes de révision de l'élève,
 * en lecture seule (cartes, apprises, dues aujourd'hui, réussite sur 30 jours, avancement par niveau, activité du jour).
 * Lecture : GET /learning/cards/summary?learnerId=, relue au retour sur l'onglet.
 */
import { CalendarCheck, Eye, Flame, Layers, NotebookPen, RotateCcw, Target, Trophy } from 'lucide-react';
import { EmptyState, StatCard } from '../../components/ui';
import { Callout, Card, SkeletonCard } from '../../design/kit';
import { retentionPercent } from '../../integration/cards';
import { plural, useCardsOverview } from './cards-data';
import './cards.css';

export function StaffCardsPanel({ token, learnerId }: { token: string; learnerId: string }) {
  const { overview, failure, reload } = useCardsOverview(token, learnerId);

  if (failure && !overview) {
    return (
      <div role="alert"><Callout tone="warning" title="Cartes de révision indisponibles">
        <p>{failure}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={reload}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
      </Callout></div>
    );
  }
  if (!overview) return <SkeletonCard lines={4} label="Chargement des cartes de l’élève…" />;

  const { summary, byLevel } = overview;
  const retention = retentionPercent(overview.retention30d);
  return (
    <Card className="rc-staff" title="Cartes de révision" icon={<Layers size={18} />}
      description="Lecture seule : l’élève révise ses cartes dans « Mes cartes » et pendant la révision de chaque module."
      action={<span className="rc-readonly"><Eye size={14} aria-hidden="true" /> Lecture seule</span>}>
      {summary.total === 0 ? (
        <EmptyState icon={<Layers size={26} />} title="Aucune carte pour le moment"
          description="Les mots des modules commencés par l’élève et ceux de son carnet qui ont une traduction deviendront des cartes." />
      ) : (
        <>
          <div className="rc-staff-stats lc-stagger">
            <StatCard label="Cartes" value={summary.total} note={summary.learning ? `${summary.learning} en cours d’apprentissage` : undefined} icon={<Layers size={20} />} />
            <StatCard label="Apprises" value={summary.learned} note="intervalle d’au moins 21 jours" icon={<Trophy size={20} />} />
            <StatCard label="Dues aujourd’hui" value={summary.due} note={summary.newAvailable ? `+ ${plural(summary.newAvailable, 'nouvelle', 'nouvelles')} possibles` : undefined} icon={<CalendarCheck size={20} />} />
            <StatCard label="Réussite sur 30 jours" value={retention === null ? '—' : `${retention} %`} note={retention === null ? 'aucune révision' : 'réponses autres que « À revoir »'} icon={<Target size={20} />} />
          </div>
          <div className="rc-staff-grid">
            <div className="rc-staff-block">
              <h3>Par niveau</h3>
              <ul className="rc-levels">
                {byLevel.map((row) => {
                  const percent = row.total ? Math.round((row.learned / row.total) * 100) : 0;
                  return (
                    <li key={row.levelCode ?? 'carnet'}>
                      <span className={`rc-level-mark${row.levelCode ? '' : ' is-notebook'}`} aria-hidden="true">{row.levelCode ?? <NotebookPen size={15} />}</span>
                      <span className="rc-level-main">
                        <strong>{row.levelCode ? `Niveau ${row.levelCode}` : 'Carnet de mots'}</strong>
                        <span className="rc-level-meter" role="img" aria-label={`${row.learned} cartes apprises sur ${row.total}`}><i style={{ width: `${percent}%` }} /></span>
                      </span>
                      <span className="rc-level-count"><b>{row.learned}</b>/{row.total}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="rc-staff-block">
              <h3>Aujourd’hui</h3>
              <ul className="rc-staff-facts">
                <li><span>Révisions faites</span><strong>{summary.reviewedToday}</strong></li>
                <li><span>Nouvelles cartes vues</span><strong>{summary.newToday}</strong></li>
                {summary.streakDays !== undefined && (
                  <li><span><Flame size={14} aria-hidden="true" /> Série</span><strong>{plural(summary.streakDays, 'jour')}</strong></li>
                )}
              </ul>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
