/** Briques communes de « Mon école » : marque de l'école (logo ou initiale), badges de rôle, confirmations, relecture du profil. */
import { useState, type ReactNode } from 'react';
import { Badge, Dialog } from '../../components/ui';
import { Callout } from '../../design/kit';
import { profileChangedEvent, type SchoolRole } from '../../integration/api';
import { schoolRoleLabels, type SchoolCard } from '../../integration/schools';
import { errorText } from '../exchanges/common';

/** Logo de l'école, sinon son initiale sur la couleur de l'espace. */
export function SchoolMark({ school, size = 48 }: { school: Pick<SchoolCard, 'name' | 'logoUrl'>; size?: number }) {
  if (school.logoUrl) {
    return <span className="sc-mark has-logo" style={{ width: size, height: size }}><img src={school.logoUrl} alt={school.name} /></span>;
  }
  return <span className="sc-mark" style={{ width: size, height: size, fontSize: Math.round(size * .45) }} aria-hidden="true">{school.name.trim().charAt(0).toUpperCase()}</span>;
}

export function RoleBadge({ role }: { role: SchoolRole }) {
  return <Badge tone={role === 'principal' ? 'green' : 'neutral'}>{schoolRoleLabels[role]}</Badge>;
}

/** L'espace relit le profil : école, rôle, couleur et logo à jour dans la navigation. */
export const refreshProfile = () => window.dispatchEvent(new Event(profileChangedEvent));

/** « 3 professeurs · 12 élèves ». */
export function memberCounts({ teacherCount: teachers, learnerCount: learners }: Pick<SchoolCard, 'teacherCount' | 'learnerCount'>) {
  if (teachers > 1) return learners > 1 ? `${teachers} professeurs · ${learners} élèves` : `${teachers} professeurs · ${learners} élève`;
  return learners > 1 ? `${teachers} professeur · ${learners} élèves` : `${teachers} professeur · ${learners} élève`;
}

/**
 * Confirmation d'une action (retrait, départ, transmission du rôle) : texte, bouton d'action et message d'erreur du
 * service ; la fenêtre reste ouverte tant que l'action échoue.
 */
export function ConfirmDialog({ title, children, confirm, danger = false, onConfirm, onClose }: {
  title: string; children: ReactNode; confirm: string; danger?: boolean; onConfirm: () => Promise<void>; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run() {
    setBusy(true);
    setError('');
    try {
      await onConfirm();
      onClose();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="sc-stack">
        {children}
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="sc-row is-end">
          <button type="button" className="btn btn-outline" onClick={onClose}>Annuler</button>
          <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy} onClick={() => void run()}>
            {busy ? 'Un instant…' : confirm}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Fenêtre avec un message facultatif (demande d'adhésion, acceptation ou refus) : 300 caractères au plus. */
export function MessageDialog({ title, intro, confirm, placeholder, danger = false, onSend, onClose }: {
  title: string; intro: ReactNode; confirm: string; placeholder: string; danger?: boolean; onSend: (message: string) => Promise<void>; onClose: () => void;
}) {
  const [message, setMessage] = useState('');
  return (
    <ConfirmDialog title={title} confirm={confirm} danger={danger} onConfirm={() => onSend(message)} onClose={onClose}>
      <div className="sc-hint">{intro}</div>
      <label>Message (facultatif)
        <textarea value={message} maxLength={300} rows={3} placeholder={placeholder} onChange={(event) => setMessage(event.target.value)} />
      </label>
      <span className="sc-count sc-hint" aria-hidden="true">{`${[...message].length} / 300`}</span>
    </ConfirmDialog>
  );
}
