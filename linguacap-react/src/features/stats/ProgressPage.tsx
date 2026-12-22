/**
 * « Mes progrès » (EVO-152) : une seule page de l'espace élève pour les statistiques (EVO-130 : temps de travail,
 * régularité, réussite, progression, examens, cartes) et les résultats (scores aux exercices, missions corrigées). Deux
 * onglets, gardés dans l'adresse : `/espace/progres` (Statistiques) et `/espace/progres?onglet=resultats` (Résultats).
 * Les anciennes adresses `/espace/statistiques` et `/espace/resultats` y mènent (progress-routes.tsx), liens des avis
 * déjà envoyés compris.
 */
import { ChartLine, ChartNoAxesCombined } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { PageHeading } from '../../components/ui';
import { TabPanel, Tabs } from '../../design/kit';
import { LearnerDashboard } from '../pilot/LearnerDashboard';
import type { ProgressTab } from './progress-routes';
import { LearnerStatsView } from './StatsPage';
import './stats.css';

const tabs = [
  { id: 'statistiques', label: 'Statistiques', icon: <ChartLine size={16} aria-hidden="true" /> },
  { id: 'resultats', label: 'Résultats', icon: <ChartNoAxesCombined size={16} aria-hidden="true" /> },
];
const descriptions: Record<ProgressTab, string> = {
  statistiques: 'Votre temps de travail, votre régularité et vos réussites, comparés à la période précédente.',
  resultats: 'Vos scores aux exercices, leur évolution et les retours de votre professeur.',
};

export function ProgressPage({ token, name }: { token: string; name: string }) {
  const [search, setSearch] = useSearchParams();
  const tab: ProgressTab = search.get('onglet') === 'resultats' ? 'resultats' : 'statistiques';
  const choose = (id: string) => {
    const next = new URLSearchParams(search);
    if (id === 'resultats') next.set('onglet', 'resultats');
    else next.delete('onglet');
    setSearch(next, { replace: true });
  };
  return (
    <div className="st-page pg-page">
      <PageHeading title="Mes progrès" description={descriptions[tab]} />
      <Tabs tabs={tabs} value={tab} onChange={choose} label="Mes progrès" idPrefix="progres" />
      <TabPanel id={tab} idPrefix="progres">
        {tab === 'statistiques' ? <LearnerStatsView token={token} /> : <LearnerDashboard token={token} name={name} view="results" bare />}
      </TabPanel>
    </div>
  );
}
