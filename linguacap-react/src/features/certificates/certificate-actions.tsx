/**
 * Boutons d'export du certificat (page publique, vignette du profil) : PDF, image PNG, impression, enregistrement dans
 * les photos du téléphone, partage ou copie du lien de vérification. Chaque bouton montre son attente (le rendu à
 * 300 ppp prend un instant) et annonce le résultat par un message.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { FileDown, ImageDown, Link2, Loader2, Printer, Share2, Smartphone } from 'lucide-react';
import { useToast } from '../../design/kit';
import { certificateUrl, type PublicCertificate } from '../../integration/certificates';
import {
  certificatePng, downloadCertificatePdf, downloadCertificatePng, isTouchDevice, printCertificate, saveCertificateImage, shareCertificateLink,
} from './certificate-export';

export type CertificateAction = 'pdf' | 'png' | 'print' | 'photos' | 'share' | 'copy';

interface ActionSpec { label: string; icon: ReactNode; run: (certificate: PublicCertificate) => Promise<string | null> }

const iconProps = { size: 17, strokeWidth: 1.75, 'aria-hidden': true } as const;

function useActionSpecs(): Record<CertificateAction, ActionSpec> {
  return {
    pdf: {
      label: 'Télécharger le PDF', icon: <FileDown {...iconProps} />,
      run: async (certificate) => { await downloadCertificatePdf(certificate); return 'PDF du certificat téléchargé.'; },
    },
    png: {
      label: 'Image PNG', icon: <ImageDown {...iconProps} />,
      run: async (certificate) => { await downloadCertificatePng(certificate); return 'Image du certificat téléchargée.'; },
    },
    print: {
      label: 'Imprimer', icon: <Printer {...iconProps} />,
      run: async (certificate) => { await printCertificate(certificate); return null; },
    },
    photos: {
      label: 'Enregistrer dans mes photos', icon: <Smartphone {...iconProps} />,
      run: async (certificate) => {
        const result = await saveCertificateImage(certificate);
        return result === 'shared' ? 'Image du certificat prête : choisissez « Enregistrer l’image ».'
          : result === 'downloaded' ? 'Image du certificat téléchargée.' : null;
      },
    },
    share: {
      label: 'Partager', icon: <Share2 {...iconProps} />,
      run: async (certificate) => {
        const result = await shareCertificateLink(certificate);
        if (result === 'failed') throw new Error('copie');
        return result === 'copied' ? 'Lien de vérification copié.' : null;
      },
    },
    copy: {
      label: 'Copier le lien', icon: <Link2 {...iconProps} />,
      run: async (certificate) => {
        try {
          await navigator.clipboard.writeText(certificateUrl(certificate.code));
        } catch {
          throw new Error('copie');
        }
        return 'Lien de vérification copié.';
      },
    },
  };
}

/** L'image du certificat est préparée d'avance sur téléphone : le partage doit partir dans le geste de la personne. */
export function usePreparedImage(certificate: PublicCertificate | null) {
  useEffect(() => {
    if (!certificate || !isTouchDevice()) return undefined;
    const timer = window.setTimeout(() => { certificatePng(certificate).catch(() => undefined); }, 600);
    return () => window.clearTimeout(timer);
  }, [certificate]);
}

/** Boutons d'export d'un certificat ; `leading` : un lien placé en tête du groupe (« Voir » de la vignette). */
export function CertificateActions({ certificate, actions, size, label = 'Exporter le certificat', primary = true, leading }: {
  certificate: PublicCertificate; actions: CertificateAction[]; size?: 'sm'; label?: string; primary?: boolean; leading?: ReactNode;
}) {
  const toast = useToast();
  const specs = useActionSpecs();
  const [busy, setBusy] = useState<CertificateAction | null>(null);
  usePreparedImage(actions.includes('photos') ? certificate : null);
  const run = async (action: CertificateAction) => {
    if (busy) return;
    setBusy(action);
    try {
      const message = await specs[action].run(certificate);
      if (message) toast(message);
    } catch (error) {
      toast(error instanceof Error && error.message === 'copie'
        ? 'Copie impossible : recopiez l’adresse inscrite sur le certificat.'
        : 'Le certificat n’a pas pu être préparé. Réessayez dans un instant.', 'warning');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="cert-actions" role="group" aria-label={label}>
      {leading}
      {actions.map((action) => (
        <button key={action} type="button" data-action={action} className={`btn ${primary && action === actions[0] ? 'btn-primary' : 'btn-secondary'}${size === 'sm' ? ' btn-sm' : ''}`}
          onClick={() => { void run(action); }} disabled={busy !== null && busy !== action} aria-busy={busy === action}>
          {busy === action ? <Loader2 {...iconProps} className="cert-spin" /> : specs[action].icon}
          <span>{specs[action].label}</span>
        </button>
      ))}
    </div>
  );
}
