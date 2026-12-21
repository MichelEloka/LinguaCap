/*
 * Textes juridiques (§7.6, décision du responsable produit du 15/12/2026) : tout compte, invité compris, accepte les
 * conditions d'utilisation et la politique de confidentialité en vigueur avant d'utiliser LinguaKarl. La fenêtre ne se
 * ferme pas (ni croix, ni Échap) : « J'accepte », ou « Se déconnecter ». Elle revient à chaque nouvelle version des
 * textes. Rien ne s'affiche tant que les textes ne sont pas validés (`LEGAL_TEXTS_VALIDATED`) ni pour un compte qui a
 * déjà accepté les versions courantes (`termsPending`).
 */
import { useState } from 'react';
import { Check, FileText, LogOut, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Dialog } from '../../components/ui';
import { Callout, useToast } from '../../design/kit';
import type { Profile } from '../../integration/api';
import { acceptCurrentTerms, failureStatus, legalTextsValidated } from '../../integration/account';
import { versionLabel, PRIVACY_VERSION, TERMS_CHANGES, TERMS_VERSION } from '../legal/legal-texts';
import './account.css';

export function TermsPrompt({ profile, token, onAccepted, onSignOut, signingOut = false }: {
  profile: Profile; token: string; onAccepted: () => void; onSignOut: () => void; signingOut?: boolean;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!profile.termsPending || !legalTextsValidated()) return null;

  async function accept() {
    setBusy(true);
    setError('');
    try {
      await acceptCurrentTerms(token, TERMS_VERSION, PRIVACY_VERSION);
      toast('Merci : les textes en vigueur sont acceptés.');
      onAccepted();
    } catch (failure) {
      setError(failureStatus(failure) === 400
        ? 'Ces textes viennent d’être mis à jour : rechargez la page pour lire et accepter les nouvelles versions.'
        : 'L’acceptation n’a pas pu être enregistrée. Réessayez dans un instant.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Conditions d’utilisation et confidentialité" onClose={() => undefined} dismissible={false}>
      <div className="acct-terms">
        <p>Pour utiliser LinguaKarl, lisez puis acceptez les conditions d’utilisation et la politique de confidentialité en
          vigueur. Chaque compte les accepte, une fois par version des textes.</p>
        {TERMS_CHANGES && <p className="acct-terms-changes">{TERMS_CHANGES}</p>}
        <ul className="acct-terms-links">
          <li>
            <Link to="/conditions" target="_blank" rel="noopener">
              <FileText size={18} aria-hidden="true" />
              <span><strong>Conditions d’utilisation</strong><small>Version {versionLabel(TERMS_VERSION)}</small></span>
            </Link>
          </li>
          <li>
            <Link to="/confidentialite" target="_blank" rel="noopener">
              <ShieldCheck size={18} aria-hidden="true" />
              <span><strong>Politique de confidentialité</strong><small>Version {versionLabel(PRIVACY_VERSION)}</small></span>
            </Link>
          </li>
        </ul>
        <p className="acct-terms-note">Les liens s’ouvrent dans un nouvel onglet.</p>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="acct-terms-actions">
          <button type="button" className="btn btn-outline" onClick={onSignOut} disabled={busy || signingOut}>
            <LogOut size={17} aria-hidden="true" /> {signingOut ? 'Déconnexion…' : 'Se déconnecter'}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void accept()} disabled={busy || signingOut}>
            <Check size={17} aria-hidden="true" /> {busy ? 'Enregistrement…' : 'J’accepte'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
