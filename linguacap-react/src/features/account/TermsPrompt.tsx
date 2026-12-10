/*
 * Textes juridiques des comptes existants (§7.6, Q9) : à la connexion suivant leur validation, une fenêtre propose
 * d'accepter les conditions d'utilisation et la politique de confidentialité en vigueur. Le compte n'est jamais bloqué :
 * « Plus tard » (ou Échap) ferme la fenêtre jusqu'à la prochaine connexion. Rien ne s'affiche tant que les textes ne sont
 * pas validés (`LEGAL_TEXTS_VALIDATED`) ni pour un compte qui a déjà accepté les versions courantes (`termsPending`).
 */
import { useState } from 'react';
import { Check, FileText, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Dialog } from '../../components/ui';
import { Callout, useToast } from '../../design/kit';
import type { Profile } from '../../integration/api';
import { acceptCurrentTerms, failureStatus, legalTextsValidated, postponeTerms, termsPostponed } from '../../integration/account';
import { versionLabel, PRIVACY_VERSION, TERMS_VERSION } from '../legal/legal-texts';
import './account.css';

export function TermsPrompt({ profile, token, onAccepted }: { profile: Profile; token: string; onAccepted: () => void }) {
  const toast = useToast();
  const [closed, setClosed] = useState(() => termsPostponed(profile.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!profile.termsPending || closed || !legalTextsValidated()) return null;

  function later() {
    if (busy) return;
    postponeTerms(profile.id);
    setClosed(true);
  }

  async function accept() {
    setBusy(true);
    setError('');
    try {
      await acceptCurrentTerms(token, TERMS_VERSION, PRIVACY_VERSION);
      toast('Merci : les textes en vigueur sont acceptés.');
      setClosed(true);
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
    <Dialog title="Nos textes juridiques évoluent" onClose={later}>
      <div className="acct-terms">
        <p>Pour continuer à utiliser LinguaCap en toute clarté, prenez un moment pour lire et accepter les textes en vigueur.
          Votre espace reste ouvert en attendant.</p>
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
          <button type="button" className="btn btn-outline" onClick={later} disabled={busy}>Plus tard</button>
          <button type="button" className="btn btn-primary" onClick={() => void accept()} disabled={busy}>
            <Check size={17} aria-hidden="true" /> {busy ? 'Enregistrement…' : 'J’accepte'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
