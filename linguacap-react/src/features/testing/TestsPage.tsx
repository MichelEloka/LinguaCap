/**
 * Page /espace/tests (EVO-058). Testeur : « Mes tests » (tableau des fonctionnalités) et, pour un élève, « Modules » (avis
 * sur les modules). Administration : « Synthèse », « Retours », « Modules », « Testeurs », plus « Mes tests » quand elle
 * est testeuse. L'onglet est dans l'adresse (`?onglet=synthese|retours|modules|testeurs|mes-tests`) ; `?fonction=<id>`
 * ouvre une fonctionnalité (« Mes tests » pour un testeur, « Synthèse » sinon), `?retour=<id>` un retour de la file,
 * `?module=<id>` les avis d'un module.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClipboardList, FlaskConical, Inbox, LayoutGrid, Star, UsersRound } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Callout, SkeletonCard, TabPanel, Tabs } from '../../design/kit';
import { requestApi, type Profile } from '../../integration/api';
import { fetchTestOverview, type TestOverview } from '../../integration/testing';
import type { AdminUser } from '../pilot/AccountsPilot';
import { errorText } from '../exchanges/common';
import { useAttention } from '../exchanges/attention';
import { TesterBoard } from './tester-board';
import { TesterModulesTab } from './module-reviews';
import { AdminFeedback, AdminModules, AdminSynthesis, AdminTesters } from './admin-tests';
import './testing.css';
import { useLiveTick } from '../../integration/live';

type TestsTab = 'synthese' | 'retours' | 'modules' | 'testeurs' | 'mes-tests';

/** Synthèse et comptes de l'administration, relus après une action (retour traité, avis lu). */
function useAdminData(token: string, enabled: boolean) {
  const attention = useAttention();
  const signal = attention.count('tests') ?? 0;
  const [overview, setOverview] = useState<TestOverview | null>(null);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState('');
  const [usersError, setUsersError] = useState('');
  const [reload, setReload] = useState(0);
  // EVO-080 : résultats et avis des testeurs, comptes changés : relus en direct.
  const liveTests = useLiveTick(['tests'], { enabled, minGapMs: 2000 });
  const liveUsers = useLiveTick(['accounts'], { enabled, minGapMs: 3000 });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fetchTestOverview(token).then((value) => { if (active) { setOverview(value); setError(''); } }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, enabled, reload, signal, liveTests]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    requestApi<AdminUser[]>('/admin/users', token).then((value) => { if (active) setUsers(value); }, (failure: unknown) => { if (active) setUsersError(errorText(failure)); });
    return () => { active = false; };
  }, [token, enabled, liveUsers]);
  const refresh = useCallback(() => setReload((value) => value + 1), []);
  return { overview, users, error, usersError, refresh };
}

export function TestsPage({ token, profile }: { token: string; profile: Profile }) {
  const [params, setParams] = useSearchParams();
  const admin = profile.role === 'admin';
  const tester = profile.tester === true;
  const tabs: TestsTab[] = admin ? ['synthese', 'retours', 'modules', 'testeurs', ...(tester ? ['mes-tests' as const] : [])]
    : ['mes-tests', ...(profile.role === 'learner' ? ['modules' as const] : [])];
  const requested = params.get('onglet') as TestsTab | null;
  // Un lien d'avis (`?fonction=`) mène le testeur à son tableau ; l'administration non testeuse à la synthèse.
  const fallback: TestsTab = params.get('fonction') && tester ? 'mes-tests' : tabs[0];
  const tab: TestsTab = requested && tabs.includes(requested) ? requested : fallback;
  const data = useAdminData(token, admin);

  // Changer d'onglet referme ce qui était ouvert (fonctionnalité, retour, module).
  const select = (next: TestsTab) => setParams(next === tabs[0] ? {} : { onglet: next }, { replace: true });

  const openRetour = useCallback((id: string) => setParams({ onglet: 'retours', retour: id }), [setParams]);

  const labels: Record<TestsTab, { label: string; icon: ReactElement; count?: number }> = {
    synthese: { label: 'Synthèse', icon: <LayoutGrid size={16} aria-hidden="true" /> },
    retours: { label: 'Retours', icon: <Inbox size={16} aria-hidden="true" />, count: data.overview?.todo.feedback || undefined },
    modules: { label: 'Modules', icon: <Star size={16} aria-hidden="true" />, count: admin ? data.overview?.todo.reviews || undefined : undefined },
    testeurs: { label: 'Testeurs', icon: <UsersRound size={16} aria-hidden="true" /> },
    'mes-tests': { label: 'Mes tests', icon: <ClipboardList size={16} aria-hidden="true" /> },
  };

  const adminView = (render: (overview: TestOverview) => ReactElement) => data.error && !data.overview ? (
    <div role="alert"><Callout tone="warning" title="Synthèse indisponible"><p>{data.error}</p>
      <button type="button" className="btn btn-outline btn-sm" onClick={data.refresh}>Réessayer</button>
    </Callout></div>
  ) : !data.overview ? <SkeletonCard lines={6} label="Chargement de la synthèse…" /> : render(data.overview);

  const retoursOpen = tab === 'retours' && Boolean(params.get('retour'));
  return (
    <div className={`ts-page${retoursOpen ? ' has-detail' : ''}`}>
      <PageHeading title={admin ? 'Tests' : 'Espace testeur'}
        description={admin ? 'Couverture du catalogue, retours des testeurs et avis sur les modules.'
          : 'Vérifiez chaque fonctionnalité de LinguaKarl et dites-nous ce qui marche, ce qui coince et ce qui pourrait être mieux. Merci de votre aide !'}
        action={<span className="ts-heading-mark" aria-hidden="true"><FlaskConical size={22} /></span>} />
      {tabs.length > 1 && (
        <Tabs label="Espace Tests" idPrefix="tests" value={tab} onChange={(id) => select(id as TestsTab)}
          tabs={tabs.map((id) => ({ id, label: labels[id].label, icon: labels[id].icon, count: labels[id].count }))} />
      )}
      <TabPanel id={tab} idPrefix="tests">
        {tab === 'mes-tests' && <TesterBoard token={token} profile={profile} />}
        {tab === 'modules' && (admin
          ? adminView((overview) => <AdminModules token={token} overview={overview} onChanged={data.refresh} />)
          : <TesterModulesTab token={token} />)}
        {tab === 'synthese' && adminView((overview) => <AdminSynthesis token={token} overview={overview} onOpenRetour={openRetour} />)}
        {tab === 'retours' && <AdminFeedback token={token} onChanged={data.refresh} />}
        {tab === 'testeurs' && adminView((overview) => <AdminTesters overview={overview} users={data.users} error={data.usersError} />)}
      </TabPanel>
    </div>
  );
}
