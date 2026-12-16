/*
 * Onglet « Historique » de la fiche d'un élève (EVO-099) : qui a fait quoi sur cet élève, plus récent d'abord. Lisible par
 * son professeur référent, les professeurs de son école et l'administration ; un autre compte lit le refus du service tel quel.
 */
import { fetchLearnerHistory } from '../../integration/journal';
import { JournalList } from './JournalList';

export function LearnerHistoryTab({ learnerId, learnerName, token }: { learnerId: string; learnerName: string; token: string }) {
  return (
    <div className="staff-page-body">
      <p className="jr-intro">{`Les actions qui concernent ${learnerName} : celles de ses professeurs, de l’administration et les siennes. Le texte des messages n’y figure jamais.`}</p>
      <JournalList label={`Historique de ${learnerName}`} showLearner={false}
        read={(_filters, cursor) => fetchLearnerHistory(token, learnerId, cursor)}
        emptyTitle="Aucune action pour le moment"
        emptyDescription="Séances, corrections, messages et changements de professeur apparaîtront ici." />
    </div>
  );
}
