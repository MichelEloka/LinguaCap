/**
 * « Nouveau message » de l'administration (EVO-144) : choisir le compte à qui écrire au nom de « L'équipe LinguaKlar »
 * (élève, mineur compris, professeur, équipe, suiveur, principal d'école ; jamais un administrateur, qui fait partie de
 * l'équipe). Recherche par nom ou adresse, filtre par profil ; le choix ouvre la conversation de l'équipe de ce compte.
 * Réservé au droit « Écrire aux utilisateurs » (`messages.team`), comme le bouton qui l'ouvre.
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Avatar, Callout, Drawer, SearchField, Segmented, SkeletonCard } from '../../design/kit';
import { requestApi, roleNames } from '../../integration/api';
import type { AdminUser } from '../pilot/AccountsPilot';
import { errorText } from './common';

type Profile = 'all' | 'learner' | 'teacher' | 'follower' | 'staff';
const SHOWN = 60;

export function TeamMessageDialog({ token, onClose, onPick }: { token: string; onClose: () => void; onPick: (accountId: string) => void }) {
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [profile, setProfile] = useState<Profile>('all');
  useEffect(() => {
    let active = true;
    requestApi<AdminUser[]>('/admin/users', token).then((list) => { if (active) setUsers(list); },
      (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token]);

  const accounts = useMemo(() => (users ?? []).filter((user) => user.role !== 'admin' && (user.status === 'active' || user.status === 'disabled')), [users]);
  const shown = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return accounts.filter((user) => (profile === 'all' || user.role === profile)
      && (!query || `${user.displayName} ${user.email ?? ''}`.toLocaleLowerCase('fr').includes(query)))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'fr'));
  }, [accounts, search, profile]);

  return (
    <Drawer title="Nouveau message" onClose={onClose}
      description="Écrivez à un compte au nom de l’équipe LinguaKlar : il lit « L’équipe LinguaKlar » et vous répond dans la même conversation.">
      <div className="ex-team-pick">
        <SearchField label="Rechercher un compte" placeholder="Nom ou adresse électronique" value={search} onChange={setSearch} />
        <Segmented<Profile> label="Profil" value={profile} onChange={setProfile}
          options={[{ value: 'all', label: 'Tous' }, { value: 'learner', label: 'Élèves' }, { value: 'teacher', label: 'Professeurs' },
            { value: 'follower', label: 'Suiveurs' }, { value: 'staff', label: 'Équipe' }]} />
        {error ? <div role="alert"><Callout tone="warning">{error}</Callout></div>
          : !users ? <SkeletonCard lines={4} label="Chargement des comptes…" />
          : shown.length === 0 ? <p className="ex-muted">{search ? 'Aucun compte ne correspond.' : 'Aucun compte de ce profil.'}</p>
          : (
            <>
              <ul className="ex-picker-list" aria-label="Comptes">
                {shown.slice(0, SHOWN).map((user) => (
                  <li key={user.id}>
                    <button type="button" className="ex-picker-row ex-team-pick-row" onClick={() => onPick(user.id)}>
                      <Avatar name={user.displayName} src={(user as AdminUser & { photoUrl?: string | null }).photoUrl ?? undefined} id={user.id} size={34} />
                      <span>
                        <strong translate="no">{user.displayName}</strong>
                        <small>{roleNames[user.role]}{user.status === 'disabled' ? ' · compte désactivé' : ''}</small>
                      </span>
                      <ChevronRight size={17} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              {shown.length > SHOWN && <p className="ex-muted">{`${shown.length - SHOWN} autres comptes : précisez la recherche.`}</p>}
            </>
          )}
      </div>
    </Drawer>
  );
}
