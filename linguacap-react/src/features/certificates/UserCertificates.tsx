/**
 * Certificats d'un autre compte, visibles par tout le monde (EVO-108 à EVO-111) : certificats LinguaKarl valides (niveau,
 * date, code, lien de la page publique de vérification) et résumé des certificats d'autres organismes vérifiés
 * (organisme, niveau, année, badge « Vérifié par LinguaKarl »), jamais le scan ni le numéro. Utilisé dans la fiche d'un
 * professeur de l'annuaire et dans la fiche d'un compte de l'administration, où le droit « Vérifier les certificats de
 * langue » ajoute « Retirer » sur un certificat LinguaKarl (motif affiché sur la page publique).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, ExternalLink, ShieldOff } from 'lucide-react';
import { Dialog } from '../../components/ui';
import { SkeletonCard, useToast } from '../../design/kit';
import { certificatePath, type PublicCertificate } from '../../integration/certificates';
import {
  certificateDate, CERTIFICATE_LIMITS, fetchUserCertificates, revokeLinguaKarlCertificate, type UserCertificates as UserCertificatesData,
} from '../../integration/language-certificates';
import { errorText } from '../exchanges/common';
import '../minors/minors.css';
import './certificates.css';
import './language-certificates.css';

export function UserCertificates({ token, userId, name, canRevoke = false, empty, onLoaded }: {
  token: string; userId: string; name: string; canRevoke?: boolean;
  /** Texte sans certificat ; rien n'est affiché s'il est absent. */
  empty?: string;
  onLoaded?: (data: UserCertificatesData) => void;
}) {
  const [data, setData] = useState<UserCertificatesData | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [revoking, setRevoking] = useState<PublicCertificate | null>(null);

  useEffect(() => {
    let active = true;
    fetchUserCertificates(token, userId).then(
      (next) => { if (active) { setData(next); setError(''); onLoaded?.(next); } },
      (failure: unknown) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, [token, userId, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !data) return <p className="lcert-muted" role="alert">{error}</p>;
  if (!data) return <SkeletonCard lines={1} label="Chargement des certificats…" />;
  if (!data.certificates.length && !data.external.length) return empty ? <p className="lcert-muted">{empty}</p> : null;

  return (
    <>
      <ul className="lcert-public" aria-label={`Certificats de ${name}`}>
        {data.certificates.map((certificate) => (
          <li key={certificate.code}>
            <span className="lcert-level" aria-hidden="true">{certificate.levelCode}</span>
            <span className="lcert-public-text">
              <strong>Certificat LinguaKarl {certificate.levelCode}</strong>
              <small>Délivré le {certificateDate(certificate.issuedAt)} · <span className="cert-code" translate="no">{certificate.code}</span></small>
            </span>
            <span className="lcert-public-side">
              <Link className="btn btn-ghost btn-sm" to={certificatePath(certificate.code)} aria-label={`Vérifier le certificat ${certificate.levelCode} de ${name}`}>
                <ExternalLink size={14} aria-hidden="true" /> Vérifier
              </Link>
              {canRevoke && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRevoking(certificate)}
                  aria-label={`Retirer le certificat ${certificate.levelCode} de ${name}`}>
                  <ShieldOff size={14} aria-hidden="true" /> Retirer
                </button>
              )}
            </span>
          </li>
        ))}
        {data.external.map((certificate, index) => (
          <li key={`${certificate.organizationLabel}-${certificate.levelCode}-${index}`}>
            <span className="lcert-level" aria-hidden="true">{certificate.levelCode}</span>
            <span className="lcert-public-text">
              <strong>{certificate.organizationLabel} {certificate.levelCode}</strong>
              <small>{certificate.year ? `Obtenu en ${certificate.year}` : 'Certificat d’un autre organisme'}</small>
            </span>
            <span className="lcert-public-side">
              <span className="badge badge-green lcert-verified"><BadgeCheck size={13} aria-hidden="true" />Vérifié par LinguaKarl</span>
            </span>
          </li>
        ))}
      </ul>
      {revoking && (
        <RevokeDialog token={token} certificate={revoking} onClose={() => setRevoking(null)}
          onRevoked={() => { setRevoking(null); setReload((value) => value + 1); }} />
      )}
    </>
  );
}

/** Retrait d'un certificat LinguaKarl avec un motif (500 caractères au plus), affiché sur la page publique. */
export function RevokeDialog({ token, certificate, onClose, onRevoked }: {
  token: string; certificate: PublicCertificate; onClose: () => void; onRevoked: (certificate: PublicCertificate | null) => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const length = reason.trim().length;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = reason.trim();
    if (!text) { setError('Indiquez le motif du retrait : il est affiché sur la page publique du certificat.'); return; }
    if (text.length > CERTIFICATE_LIMITS.reason) { setError('Le motif du retrait compte 500 caractères au plus.'); return; }
    setBusy(true);
    setError('');
    try {
      const next = await revokeLinguaKarlCertificate(token, certificate.code, text);
      toast(`Certificat ${certificate.code} retiré : sa page de vérification l’indique désormais.`);
      onRevoked(next);
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Retirer le certificat ${certificate.levelCode} de ${certificate.holderName}`} onClose={onClose}>
      <form className="mn-refuse" onSubmit={(event) => void submit(event)}>
        <p className="muted">Le certificat <span className="cert-code" translate="no">{certificate.code}</span> ne sera plus valable. Sa page de
          vérification reste en ligne et affiche le retrait avec ce motif ; son titulaire est prévenu.</p>
        <label>Motif du retrait
          <textarea value={reason} maxLength={CERTIFICATE_LIMITS.reason + 50} onChange={(event) => setReason(event.target.value)}
            placeholder="Par exemple : fraude constatée lors de l’épreuve écrite." autoFocus />
        </label>
        <small className={length > CERTIFICATE_LIMITS.reason ? 'is-over' : undefined} aria-live="polite">{length} / {CERTIFICATE_LIMITS.reason}</small>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        <div className="mn-confirm-actions">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn-danger" disabled={busy}><ShieldOff size={16} aria-hidden="true" /> Retirer le certificat</button>
        </div>
      </form>
    </Dialog>
  );
}
