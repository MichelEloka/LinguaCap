/*
 * Téléphone vérifié par SMS (EVO-096). Le numéro reçoit un code envoyé par LinguaKlar (Twilio Verify) ; le code saisi
 * fait du numéro celui du compte. Seuls ce compte et l'administration le voient. Trois usages :
 * - écran « Vérifiez votre numéro de téléphone » avant l'espace, quand l'administration rend la vérification
 *   obligatoire (`phone.required`) ;
 * - carte « Téléphone » de « Mon profil › Sécurité » (ajouter, changer ou vérifier son numéro) ;
 * - formulaire commun aux deux, en deux temps : numéro, puis code.
 * Rien ne s'affiche tant que l'envoi des SMS n'est pas en service (`phone.available`).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BadgeCheck, LogOut, MessageSquareText, PencilLine, RotateCcw, Smartphone } from 'lucide-react';
import { Callout, Card, useToast } from '../../design/kit';
import type { AccountPhone, ProfileV2 } from '../../integration/api';
import { failureStatus, formatPhone, requestPhoneCode, verifyPhoneCode } from '../../integration/account';
import { AccessHead, AccessLayout } from '../access/access-layout';
import './account.css';

const errorText = (failure: unknown, fallback: string) => (failure instanceof Error && failure.message ? failure.message : fallback);

/** Numéro, puis code reçu ; `onVerified` reçoit le profil à jour. */
export function PhoneForm({ token, phone, onVerified, onCancel }: {
  token: string; phone: AccountPhone; onVerified: (profile: ProfileV2) => void; onCancel?: () => void;
}) {
  const [number, setNumber] = useState(phone.pending ? formatPhone(phone.pending) : '');
  const [step, setStep] = useState<'number' | 'code'>(phone.pending ? 'code' : 'number');
  const [sentTo, setSentTo] = useState(phone.pending);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const codeField = useRef<HTMLInputElement>(null);

  useEffect(() => { if (step === 'code') codeField.current?.focus(); }, [step]);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    if (!number.trim()) { setError('Indiquez votre numéro de téléphone mobile.'); return; }
    setBusy(true);
    setError('');
    try {
      await requestPhoneCode(token, number.trim());
      setSentTo(number.trim());
      setCode('');
      setStep('code');
    } catch (failure) {
      setError(errorText(failure, 'Le code n’a pas pu être envoyé. Réessayez dans un instant.'));
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!/^\d{4,10}$/.test(code.replace(/\s+/g, ''))) { setError('Indiquez le code reçu par SMS.'); return; }
    setBusy(true);
    setError('');
    try {
      onVerified(await verifyPhoneCode(token, code));
    } catch (failure) {
      setError(errorText(failure, failureStatus(failure) === 409 ? 'Code incorrect.' : 'La vérification a échoué. Réessayez dans un instant.'));
      setBusy(false);
    }
  }

  if (step === 'code') {
    return (
      <form className="acc-fields ph-form" onSubmit={verify} noValidate>
        <p className="acct-hint" role="status">
          Un code vient d’être envoyé par SMS au {sentTo?.startsWith('+') ? formatPhone(sentTo) : sentTo}. Il est valable 10 minutes.
        </p>
        <label className="field">Code reçu par SMS
          <input ref={codeField} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={12} value={code}
            onChange={(event) => setCode(event.target.value)} placeholder="123456" aria-invalid={Boolean(error)} />
        </label>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
          <BadgeCheck size={18} aria-hidden="true" /> {busy ? 'Vérification…' : 'Valider le code'}
        </button>
        <div className="ph-links">
          <button type="button" className="text-link" onClick={() => void send()} disabled={busy}>
            <RotateCcw size={15} aria-hidden="true" /> Renvoyer un code
          </button>
          <button type="button" className="text-link" onClick={() => { setError(''); setStep('number'); }} disabled={busy}>
            <PencilLine size={15} aria-hidden="true" /> Changer de numéro
          </button>
          {onCancel && <button type="button" className="text-link" onClick={onCancel} disabled={busy}>Annuler</button>}
        </div>
      </form>
    );
  }

  return (
    <form className="acc-fields ph-form" onSubmit={send} noValidate>
      <label className="field">Numéro de téléphone mobile
        <input name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={24} value={number}
          onChange={(event) => setNumber(event.target.value)} placeholder="+33 6 12 34 56 78" aria-invalid={Boolean(error)}
          aria-describedby="ph-number-hint" />
        <small id="ph-number-hint" className="acct-hint">Avec l’indicatif du pays : +33 pour la France, +237 pour le Cameroun…</small>
      </label>
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
        <MessageSquareText size={18} aria-hidden="true" /> {busy ? 'Envoi…' : 'Recevoir un code par SMS'}
      </button>
      {onCancel && <div className="ph-links"><button type="button" className="text-link" onClick={onCancel} disabled={busy}>Annuler</button></div>}
    </form>
  );
}

/** Vérification exigée par l'administration : l'espace s'ouvre une fois le numéro vérifié. */
export function PhoneGate({ profile, token, onProfileChange, onSignOut, signingOut }: {
  profile: ProfileV2; token: string; onProfileChange: (profile: ProfileV2) => void; onSignOut: () => void; signingOut: boolean;
}) {
  const toast = useToast();
  return (
    <AccessLayout>
      <div className="acc-form acct-state">
        <AccessHead icon={<Smartphone size={24} aria-hidden="true" />} title="Vérifiez votre numéro de téléphone">
          LinguaKlar demande à chaque compte un numéro de téléphone mobile vérifié. Seule l’administration le voit.
        </AccessHead>
        <PhoneForm token={token} phone={profile.phone ?? { number: null, pending: null, verified: false, required: true, available: true }}
          onVerified={(next) => { toast('Votre numéro de téléphone est vérifié.'); onProfileChange(next); }} />
        <div className="acct-actions">
          <button type="button" className="btn btn-ghost btn-block" onClick={onSignOut} disabled={signingOut}>
            <LogOut size={17} aria-hidden="true" /> {signingOut ? 'Déconnexion…' : 'Se déconnecter'}
          </button>
        </div>
      </div>
    </AccessLayout>
  );
}

/** Carte « Téléphone » de « Mon profil › Sécurité ». */
export function PhoneCard({ me, token, onChanged }: { me: ProfileV2; token: string | null; onChanged: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const phone = me.phone;
  if (!phone?.available || !token) return null;
  return (
    <Card title="Téléphone" icon={<Smartphone size={18} />}
      description="Un numéro mobile vérifié par SMS. Seule l’administration de LinguaKlar le voit.">
      {phone.number && !editing && (
        <div className="pf-email-row">
          <span className="pf-email-icon" aria-hidden="true"><Smartphone size={20} /></span>
          <div className="pf-email-text">
            <small>Numéro actuel</small>
            <strong className="pf-email" data-testid="telephone-actuel">{formatPhone(phone.number)}</strong>
          </div>
          <span className="badge badge-green pf-verified"><BadgeCheck size={14} aria-hidden="true" /> Vérifié</span>
        </div>
      )}
      {editing ? (
        <PhoneForm token={token} phone={phone} onCancel={() => setEditing(false)}
          onVerified={() => { setEditing(false); toast('Votre numéro de téléphone est vérifié.'); onChanged(); }} />
      ) : (
        <div className="pf-card-actions">
          <button type="button" className="btn btn-outline" onClick={() => setEditing(true)}>
            <PencilLine size={17} aria-hidden="true" /> {phone.number ? 'Changer de numéro' : phone.pending ? 'Saisir le code reçu' : 'Ajouter un numéro'}
          </button>
        </div>
      )}
    </Card>
  );
}
