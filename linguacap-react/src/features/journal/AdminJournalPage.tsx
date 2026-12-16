/*
 * Administration · « Journal » (EVO-099, `/espace/journal`) : qui a fait quoi sur la plateforme, plus récent d'abord,
 * pour tout administrateur. Filtres : auteur, élève, école, type d'action, dates. Les listes viennent des comptes
 * (`/admin/users`) et des écoles (`/admin/schools`, supprimées comprises) ; un lien `?eleve=<id>` ouvre le journal d'un élève.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Callout } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { fetchAdminSchools } from '../../integration/admin-schools';
import { fetchAdminJournal, type JournalFilters } from '../../integration/journal';
import type { AdminUser } from '../pilot/AccountsPilot';
import { getError } from '../pilot/admin-common';
import { JournalList, type JournalOption } from './JournalList';

const roleGroups: Record<string, string> = { teacher: 'Professeurs', learner: 'Élèves', admin: 'Administration', staff: 'Équipe', follower: 'Suiveurs' };
const byName = (a: JournalOption, b: JournalOption) => a.name.localeCompare(b.name, 'fr');

export function AdminJournalPage({ token }: { token: string }) {
  const [params] = useSearchParams();
  const [initial] = useState<JournalFilters>(() => ({
    actorId: params.get('auteur') ?? undefined, learnerId: params.get('eleve') ?? undefined, schoolId: params.get('ecole') ?? undefined,
  }));
  const [people, setPeople] = useState<{ actors: JournalOption[]; learners: JournalOption[] }>({ actors: [], learners: [] });
  const [schools, setSchools] = useState<JournalOption[]>([]);
  const [warning, setWarning] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    requestApi<AdminUser[]>('/admin/users', token).then(
      (users) => {
        if (!active) return;
        const known = users.filter((user) => user.status !== 'pending');
        const actors = known.map((user) => ({ id: user.id, name: user.displayName, group: roleGroups[user.role] ?? 'Autres comptes' }))
          .sort((a, b) => a.group.localeCompare(b.group, 'fr') || byName(a, b));
        const learners = known.filter((user) => user.role === 'learner').map((user) => ({ id: user.id, name: user.displayName })).sort(byName);
        setPeople({ actors, learners });
      },
      (problem: unknown) => { if (active) setWarning(getError(problem)); },
    );
    Promise.all([fetchAdminSchools(token), fetchAdminSchools(token, { status: 'deleted' })]).then(
      ([open, deleted]) => {
        if (active) setSchools([...open, ...deleted].map((school) => ({ id: school.id, name: school.name })).sort(byName));
      },
      () => { if (active) setSchools([]); },
    );
    return () => { active = false; };
  }, [token]);

  return (
    <div className="staff-page">
      <PageHeading title="Journal" description="Qui a fait quoi : actions des professeurs, des élèves et de l’administration, les plus récentes d’abord. Le texte des messages n’y figure jamais."
        action={(
          <button type="button" className="icon-button lc-refresh" onClick={() => setReload((count) => count + 1)} aria-label="Actualiser le journal" title="Actualiser">
            <RefreshCw size={18} aria-hidden="true" />
          </button>
        )} />
      {warning && <Callout tone="warning" title="Filtres par personne indisponibles">{warning}</Callout>}
      <section className="kit-card jr-card" aria-label="Journal des actions">
        <JournalList label="Journal des actions" reloadKey={reload} initialFilters={initial}
          read={(filters, cursor) => fetchAdminJournal(token, filters, cursor)}
          filters={{ actors: people.actors, learners: people.learners, schools, types: true, dates: true }}
          learnerHref={(id) => `/espace/eleves/${encodeURIComponent(id)}?onglet=historique`} />
      </section>
    </div>
  );
}
