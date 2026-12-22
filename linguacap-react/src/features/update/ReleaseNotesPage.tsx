/**
 * Page « Nouveautés » (EVO-139) : historique des mises en production (`release-notes.ts`), la plus récente en premier,
 * avec leur version et leur date. Dans l'espace (`/espace/nouveautes`, lien de « Mon profil ») : les nouveautés du profil
 * du compte par défaut, « Toutes » ou un autre profil au choix. Page publique (`/nouveautes`, lien « Nouveautés » du pied
 * de page) : toutes les nouveautés par défaut.
 */
import { useMemo, useState } from 'react';
import { PageHeading } from '../../components/ui';
import { Chip } from '../../design/kit';
import type { Profile } from '../../integration/api';
import { ReleaseList, VersionLine } from './UpdateNotice';
import { audiencesOf, audienceTitles, notesFor, releaseAudiences, sortedReleases, type ReleaseAudience } from './release-notes';
import './update.css';

type Filter = 'own' | 'any' | Exclude<ReleaseAudience, 'all'>;

export function ReleaseNotesPage({ profile }: { profile?: Pick<Profile, 'role' | 'tester' | 'school'> | null }) {
  const mine = useMemo(() => (profile ? audiencesOf(profile) : null), [profile]);
  const [filter, setFilter] = useState<Filter>(mine ? 'own' : 'any');
  const audiences: readonly ReleaseAudience[] | null = filter === 'any' ? null : filter === 'own' ? mine : ['all', filter];
  const releases = sortedReleases().filter((entry) => notesFor(entry, audiences).length > 0);
  const choices: { value: Filter; label: string }[] = [
    ...(mine ? [{ value: 'own' as const, label: 'Pour moi' }] : []),
    { value: 'any' as const, label: 'Toutes' },
    ...releaseAudiences.filter((audience): audience is Exclude<ReleaseAudience, 'all'> => audience !== 'all')
      .map((audience) => ({ value: audience, label: audienceTitles[audience] })),
  ];
  return (
    <div className={`up-page${profile ? '' : ' container up-public'}`}>
      <PageHeading title="Nouveautés" description="Ce qui change à chaque mise à jour de LinguaKlar, la plus récente en premier." />
      <VersionLine href={null} />
      <div className="up-filter" role="group" aria-label="Nouveautés à afficher">
        {choices.map((choice) => (
          <Chip key={choice.value} selected={filter === choice.value} onClick={() => setFilter(choice.value)}>{choice.label}</Chip>
        ))}
      </div>
      {releases.length > 0
        ? <ReleaseList releases={releases} audiences={audiences} />
        : <p className="up-none">Aucune nouveauté pour ce profil pour le moment.</p>}
    </div>
  );
}
