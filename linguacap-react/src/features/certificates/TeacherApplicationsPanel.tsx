/**
 * Administration, onglet « Demandes d'inscription » de la page Utilisateurs : demandes pour devenir professeur
 * (EVO-108 à EVO-111), à côté des demandes d'inscription. Élève majeur titulaire d'un certificat LinguaKlar B1 ou plus :
 * certificat (lien de vérification), projet d'enseignement, langue ; accepter (le compte devient professeur, parcours
 * d'élève clos, référent, suiveurs et école prévenus) ou refuser avec un motif. Décider demande le droit « Valider les
 * inscriptions » (`signups.decide`) ; sans lui, la liste reste lisible.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, GraduationCap, RefreshCw, UserRoundCheck, UserRoundX } from 'lucide-react';
import { Badge, Dialog } from '../../components/ui';
import { Avatar, Callout, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { certificatePath } from '../../integration/certificates';
import { useLiveSignal } from '../../integration/live';
import {
  approveTeacherApplication, certificateDate, CERTIFICATE_LIMITS, fetchAdminTeacherApplications, refuseTeacherApplication,
  type AdminTeacherApplication, type TeacherApplicationFilter,
} from '../../integration/language-certificates';
import { notifyAttentionChanged } from '../exchanges/attention';
import { getError } from '../pilot/admin-common';
import '../account/account.css';
import '../minors/minors.css';
import './certificates.css';
import './language-certificates.css';

const statusLabels: Record<AdminTeacherApplication['status'], { label: string; tone: 'blue' | 'green' | 'red' }> = {
  pending: { label: 'À décider', tone: 'blue' }, approved: { label: 'Acceptée', tone: 'green' }, refused: { label: 'Refusée', tone: 'red' },
};

function DecideDialog({ token, application, mode, onClose, onDecided }: {
  token: string; application: AdminTeacherApplication; mode: 'approve' | 'refuse'; onClose: () => void; onDecided: (message: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = application.user.displayName;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = reason.trim();
    if (mode === 'refuse') {
      if (!text) { setError('Indiquez le motif du refus.'); return; }
      if (text.length > CERTIFICATE_LIMITS.reason) { setError('Le motif du refus compte 500 caractères au plus.'); return; }
    }
    setBusy(true);
    setError('');
    try {
      if (mode === 'approve') {
        await approveTeacherApplication(token, application.id);
        onDecided(`${name} devient professeur : son espace change à sa prochaine visite.`);
      } else {
        await refuseTeacherApplication(token, application.id, text);
        onDecided(`Demande de ${name} refusée : le motif lui est envoyé.`);
      }
    } catch (failure) {
      setError(getError(failure));
      setBusy(false);
    }
  }

  return (
    <Dialog title={mode === 'approve' ? `Accepter la demande de ${name} ?` : `Refuser la demande de ${name}`} onClose={onClose}>
      <form className="mn-refuse" onSubmit={(event) => void submit(event)}>
        {mode === 'approve' ? (
          <Callout tone="warning" title="Le compte devient un compte de professeur">
            <ul className="lcert-apply-consequences">
              <li>Son parcours d’élève s’arrête ; son professeur, ses suiveurs et son école d’élève sont prévenus et ces liens prennent fin.</li>
              <li>Il garde ses certificats et son historique, puis répond au questionnaire d’accueil des professeurs.</li>
            </ul>
          </Callout>
        ) : (
          <>
            <label>Motif du refus
              <textarea value={reason} maxLength={CERTIFICATE_LIMITS.reason + 50} onChange={(event) => setReason(event.target.value)} autoFocus
                placeholder="Par exemple : présentez davantage votre expérience de l’enseignement." />
            </label>
            <small className={reason.trim().length > CERTIFICATE_LIMITS.reason ? 'is-over' : undefined} aria-live="polite">
              {reason.trim().length} / {CERTIFICATE_LIMITS.reason}
            </small>
          </>
        )}
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        <div className="mn-confirm-actions">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Annuler</button>
          {mode === 'approve' ? (
            <button type="submit" className="btn btn-primary" disabled={busy}><UserRoundCheck size={16} aria-hidden="true" /> Accepter la demande</button>
          ) : (
            <button type="submit" className="btn btn-danger" disabled={busy}><UserRoundX size={16} aria-hidden="true" /> Refuser la demande</button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

export function TeacherApplicationsPanel({ token, canDecide, onLoaded }: {
  token: string; canDecide: boolean;
  /** Demandes en attente lues : le compteur de l'onglet suit. */
  onLoaded?: (pending: number) => void;
}) {
  const toast = useToast();
  const [filter, setFilter] = useState<TeacherApplicationFilter>('pending');
  const [items, setItems] = useState<AdminTeacherApplication[] | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [deciding, setDeciding] = useState<{ application: AdminTeacherApplication; mode: 'approve' | 'refuse' } | null>(null);
  useLiveSignal(['signups', 'accounts'], () => setReload((value) => value + 1), { minGapMs: 1500, enabled: !deciding });

  useEffect(() => {
    let active = true;
    setError('');
    fetchAdminTeacherApplications(token, filter).then(
      (list) => {
        if (!active) return;
        setItems(list);
        if (filter === 'pending') onLoaded?.(list.length);
      },
      (failure: unknown) => { if (active) { setItems(null); setError(getError(failure)); } },
    );
    return () => { active = false; };
  }, [token, filter, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  function decided(message: string) {
    setDeciding(null);
    toast(message);
    notifyAttentionChanged();
    setReload((value) => value + 1);
  }

  return (
    <section className="kit-card is-flush admin-panel lcert-applications" aria-labelledby="lcert-applications-title">
      <div className="admin-panel-head acct-panel-head">
        <h2 id="lcert-applications-title" className="acct-panel-title"><GraduationCap size={18} aria-hidden="true" /> Demandes pour devenir professeur</h2>
        <Segmented<TeacherApplicationFilter> label="État des demandes" value={filter} onChange={setFilter} options={[
          { value: 'pending', label: 'À décider' }, { value: 'approved', label: 'Acceptées' }, { value: 'refused', label: 'Refusées' },
        ]} />
        <button className="icon-button admin-refresh lc-refresh" type="button" onClick={() => setReload((value) => value + 1)}
          aria-label="Actualiser les demandes pour devenir professeur" title="Actualiser">
          <RefreshCw size={18} aria-hidden="true" />
        </button>
      </div>
      {error ? <div className="admin-panel-message" role="alert"><Callout tone="warning">{error}</Callout></div>
        : items === null ? <div className="admin-panel-message"><SkeletonCard lines={2} label="Chargement des demandes pour devenir professeur…" /></div>
        : items.length === 0 ? (
          <p className="admin-panel-message lcert-muted">{filter === 'pending'
            ? 'Aucune demande à décider. Un élève majeur titulaire d’un certificat LinguaKlar B1 ou plus peut demander à devenir professeur depuis son profil.'
            : filter === 'approved' ? 'Aucune demande acceptée.' : 'Aucune demande refusée.'}</p>
        ) : (
          <ul className="acct-rows" aria-label="Demandes pour devenir professeur">
            {items.map((application) => {
              const status = statusLabels[application.status];
              const name = application.user.displayName;
              return (
                <li key={application.id}>
                  <div className="acct-row is-static">
                    <Avatar name={name} id={application.user.id} size={40} />
                    <span className="acct-row-main">
                      <strong>{name}</strong>
                      <small>Demande du {certificateDate(application.submittedAt)} · enseigner l’allemand</small>
                      <span className="acct-row-tags">
                        <Badge tone={status.tone}>{status.label}</Badge>
                        {application.certificate && (
                          <Link className="badge badge-green lcert-verified" to={certificatePath(application.certificate.code)}
                            aria-label={`Vérifier le certificat ${application.certificate.levelCode} de ${name}`}>
                            Certificat LinguaKlar {application.certificate.levelCode} <ExternalLink size={12} aria-hidden="true" />
                          </Link>
                        )}
                      </span>
                      {application.motivation && <p className="lcert-motivation">{application.motivation}</p>}
                      {application.status === 'refused' && application.refusalReason && <small className="acct-reason">Motif : {application.refusalReason}</small>}
                      {application.status !== 'pending' && application.decidedAt && (
                        <small>{application.status === 'approved' ? 'Acceptée' : 'Refusée'} le {certificateDate(application.decidedAt)}</small>
                      )}
                    </span>
                    {application.status === 'pending' && canDecide && (
                      <span className="acct-row-actions">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setDeciding({ application, mode: 'refuse' })}
                          aria-label={`Refuser la demande de ${name}`}>Refuser…</button>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => setDeciding({ application, mode: 'approve' })}
                          aria-label={`Accepter la demande de ${name}`}>Accepter</button>
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      {!canDecide && <p className="admin-panel-foot">Décider demande le droit « Valider les inscriptions ».</p>}
      {deciding && <DecideDialog token={token} application={deciding.application} mode={deciding.mode} onClose={() => setDeciding(null)} onDecided={decided} />}
    </section>
  );
}
