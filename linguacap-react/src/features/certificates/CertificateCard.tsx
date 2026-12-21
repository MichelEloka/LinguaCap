/**
 * Vignette d'un certificat LinguaKarl, réutilisable (profil d'un élève ou d'un professeur) : le certificat en petit,
 * son niveau, sa date, son code et son état, et les actions Voir (page publique de vérification), Télécharger le PDF,
 * Image PNG, Imprimer et Partager (lien de vérification). Sur téléphone, « Enregistrer dans mes photos » s'ajoute.
 */
import { Link } from 'react-router-dom';
import { Eye } from 'lucide-react';
import { certificatePath, type PublicCertificate } from '../../integration/certificates';
import { CertificateArt } from './CertificateArt';
import { CertificateActions, type CertificateAction } from './certificate-actions';
import { isTouchDevice } from './certificate-export';
import './certificates.css';

const displayDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });

export function CertificateCard({ certificate, headingLevel = 3 }: { certificate: PublicCertificate; headingLevel?: 2 | 3 | 4 }) {
  const Heading = `h${headingLevel}` as 'h2' | 'h3' | 'h4';
  const revoked = certificate.status === 'revoked';
  const path = certificatePath(certificate.code);
  const actions: CertificateAction[] = ['pdf', 'png', 'print', ...(isTouchDevice() ? ['photos' as const] : []), 'share'];
  return (
    <article className={`cert-card${revoked ? ' is-revoked' : ''}`} aria-label={`Certificat ${certificate.levelCode}`}>
      <div className="cert-card-layout">
        <Link className="cert-card-thumb" to={path} aria-label={`Voir le certificat ${certificate.levelCode} en grand`} tabIndex={-1}>
          <CertificateArt certificate={certificate} />
        </Link>
        <div className="cert-card-body">
          <div className="cert-card-head">
            <span className="cert-card-level" aria-hidden="true">{certificate.levelCode}</span>
            <div>
              <Heading>Certificat de langue allemande {certificate.levelCode}</Heading>
              <p>Délivré le {displayDate(certificate.issuedAt)} · <span className="cert-code" translate="no">{certificate.code}</span></p>
            </div>
            <span className={`badge ${revoked ? 'badge-red' : 'badge-green'}`}>{revoked ? 'Retiré' : 'Authentique'}</span>
          </div>
          <div className="cert-card-actions">
            <CertificateActions certificate={certificate} actions={actions} size="sm" primary={false} label={`Actions du certificat ${certificate.levelCode}`}
              leading={<Link className="btn btn-secondary btn-sm" to={path}><Eye size={17} strokeWidth={1.75} aria-hidden="true" /><span>Voir</span></Link>} />
          </div>
        </div>
      </div>
    </article>
  );
}
