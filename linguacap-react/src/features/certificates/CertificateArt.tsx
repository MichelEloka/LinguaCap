/**
 * Le certificat LinguaKarl affiché dans la page : le dessin vectoriel de certificate-art.ts inséré tel quel, qui prend
 * la largeur de son conteneur (proportions A4 paysage gardées) et emploie les polices de l'application. Une image pour
 * les lecteurs d'écran (description complète) ; jamais traduit (document en français).
 */
import { useId, useMemo } from 'react';
import '@fontsource-variable/source-serif-4/opsz-italic.css';
import type { PublicCertificate } from '../../integration/certificates';
import { certificateSummary, certificateSvg } from './certificate-art';
import './certificates.css';

export function CertificateArt({ certificate, className }: { certificate: PublicCertificate; className?: string }) {
  const prefix = `lcc${useId().replace(/[^A-Za-z0-9]/g, '')}`;
  const markup = useMemo(() => certificateSvg(certificate, { idPrefix: prefix, embedded: true }), [certificate, prefix]);
  return (
    <div className={`cert-art${certificate.status === 'revoked' ? ' is-revoked' : ''}${className ? ` ${className}` : ''}`}
      role="img" aria-label={certificateSummary(certificate)} translate="no" lang="fr"
      data-certificate-code={certificate.code} dangerouslySetInnerHTML={{ __html: markup }} />
  );
}
