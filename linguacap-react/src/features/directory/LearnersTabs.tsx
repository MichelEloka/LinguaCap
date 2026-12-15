/**
 * Onglets « Mes élèves » et « Demandes de suivi » (EVO-023, plan vague 4 §8.7) en tête de la liste des élèves
 * (`staff-learners.tsx`) et des demandes (`RequestsPage.tsx`) : les demandes restent dans « Élèves », sans entrée de
 * navigation propre. Module léger, chargé avec la liste des élèves.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Tabs } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { attentionChangedEvent } from '../../integration/exchanges';
import { parseRequestList } from '../../integration/directory';
import { REQUESTS_PATH } from './directory-navigation';
import './directory.css';
import { useLiveTick } from '../../integration/live';

/**
 * Nombre de demandes en attente (professeur : reçues ; administration : toutes) : `undefined` pendant la lecture, null si
 * la route ne répond pas (service antérieur : l'onglet n'est pas proposé). Relu à chaque changement signalé à la cloche.
 */
export function usePendingRequestCount(token: string) {
  const [count, setCount] = useState<number | null | undefined>(undefined);
  // EVO-080 : demande reçue, retirée ou expirée : relue en direct.
  const live = useLiveTick(['directory', 'assignments']);
  useEffect(() => {
    let active = true;
    const read = () => requestApi('/teacher-requests?status=pending', token).then(
      (value) => { if (active) setCount(parseRequestList(value).filter((request) => request.status === 'pending').length); },
      () => { if (active) setCount((current) => (current === undefined ? null : current)); },
    );
    void read();
    // Relu après une acceptation, un refus ou un retrait (`notifyAttentionChanged`).
    window.addEventListener(attentionChangedEvent, read);
    return () => { active = false; window.removeEventListener(attentionChangedEvent, read); };
  }, [token, live]);
  return count;
}

/**
 * Onglets « Mes élèves » et « Demandes de suivi » en tête de la liste des élèves et des demandes, affichés d'emblée (pas de
 * saut de mise en page) ; si la route des demandes ne répond pas (service antérieur), la liste des élèves reste seule.
 */
export function LearnersTabs({ token, current, admin, children }: { token: string; current: 'eleves' | 'demandes'; admin: boolean; children: ReactNode }) {
  const navigate = useNavigate();
  const count = usePendingRequestCount(token);
  const tabs = count !== null || current === 'demandes';
  return (
    <>
      {tabs && (
        <div className="dir-tabs">
          <Tabs label="Élèves et demandes de suivi" idPrefix="eleves-onglets" value={current}
            onChange={(id) => navigate(id === 'demandes' ? REQUESTS_PATH : '/espace/eleves')}
            tabs={[{ id: 'eleves', label: admin ? 'Élèves' : 'Mes élèves' }, { id: 'demandes', label: 'Demandes de suivi', count: count ?? undefined }]} />
        </div>
      )}
      <div className="dir-tabpanel" {...(tabs ? { role: 'tabpanel', id: `eleves-onglets-panel-${current}`, 'aria-labelledby': `eleves-onglets-${current}` } : {})}>
        {children}
      </div>
    </>
  );
}
