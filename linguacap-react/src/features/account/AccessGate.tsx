import { useEffect, useState, type ReactNode } from 'react';
import {
  CalendarX2, CheckCircle2, Clock3, Download, EyeOff, GraduationCap, Hourglass, Languages, LogOut, MailCheck, MoonStar, Power, RotateCcw,
  ShieldAlert, ShieldCheck, Trash2, Undo2, UserCheck,
} from 'lucide-react';
import { Dialog } from '../../components/ui';
import { LanguageFlag } from '../../components/LanguagePicker';
import { Callout, useToast } from '../../design/kit';
import { languageName } from '../../domain/languages';
import { fetchProfile, isRestricted, type Profile, type ProfileV2 } from '../../integration/api';
import {
  cancelMyDeletion, chooseNativeLanguage, daysUntil, downloadMyData, fetchMyDeletion, formatLongDate, formatShortDate, reactivateMyAccount,
  invitedByLabel, withdrawSignup, type AccountDeletion,
} from '../../integration/account';
import { activeLocale, locales, localeNames, type Locale } from '../../i18n/locale';
import { AccessHead, AccessLayout, useInvitationOrigin } from '../access/access-layout';
import { PhoneGate } from './PhoneVerification';
import './account.css';

/**
 * Garde d'accès de l'espace connecté (vague 3, §2.1 ; signature partagée §10.4) : un compte `open` voit `children`
 * (l'espace et son cadre) ; un compte restreint (`pending_approval`, `deletion_scheduled`, `deactivated`, état inconnu) voit seulement sa
 * page d'état, sans cadre ni cloche (la passerelle refuse de toute façon les autres routes : 403 `ACCOUNT_RESTRICTED`).
 */
export function AccessGate({ profile, token, children, onSignOut, signingOut = false, onProfileChange }: {
  profile: Profile;
  token: string;
  children: ReactNode;
  onSignOut?: () => void;
  signingOut?: boolean;
  onProfileChange?: (profile: ProfileV2) => void;
}) {
  const signOut = onSignOut ?? (() => undefined);
  if (!isRestricted(profile)) {
    // Langue pas encore choisie (EVO-070) : la question passe avant l'espace, une seule fois.
    if (profile.nativeLanguage === null && onProfileChange) {
      return <LanguageQuestion token={token} onSignOut={signOut} signingOut={signingOut} onProfileChange={onProfileChange} />;
    }
    // Téléphone vérifié exigé par l'administration (EVO-096) : avant l'espace, une fois la langue choisie.
    if (profile.phone?.required && onProfileChange) {
      return <PhoneGate profile={profile as ProfileV2} token={token} onProfileChange={onProfileChange} onSignOut={signOut} signingOut={signingOut} />;
    }
    return <>{children}</>;
  }
  const state = profile.access?.state;
  if (state === 'pending_approval') return <PendingApproval profile={profile} token={token} onSignOut={signOut} signingOut={signingOut} />;
  if (state === 'deletion_scheduled') {
    return <DeletionScheduled profile={profile} token={token} onSignOut={signOut} signingOut={signingOut} onProfileChange={onProfileChange} />;
  }
  if (state === 'deactivated') {
    return <Deactivated profile={profile} token={token} onSignOut={signOut} signingOut={signingOut} onProfileChange={onProfileChange} />;
  }
  return <RestrictedAccount token={token} onSignOut={signOut} signingOut={signingOut} onProfileChange={onProfileChange} />;
}

function SignOutButton({ onSignOut, signingOut, primary = false }: { onSignOut: () => void; signingOut: boolean; primary?: boolean }) {
  return (
    <button type="button" className={`btn ${primary ? 'btn-primary' : 'btn-ghost'} btn-block`} onClick={onSignOut} disabled={signingOut}>
      <LogOut size={17} aria-hidden="true" /> {signingOut ? 'Déconnexion…' : 'Se déconnecter'}
    </button>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Langue de l'interface, demandée à la première connexion (EVO-070)
// ---------------------------------------------------------------------------------------------------------------------

/** Chaque langue se présente dans sa langue : la page est bilingue et ne se traduit pas. */
const languageOffers: Record<Locale, { title: string; text: string }> = {
  fr: { title: 'Français', text: 'L’interface en français, les mots allemands traduits en français.' },
  en: { title: 'English', text: 'The interface in English, German words translated into English.' },
};

function LanguageQuestion({ token, onSignOut, signingOut, onProfileChange }: {
  token: string; onSignOut: () => void; signingOut: boolean; onProfileChange: (profile: ProfileV2) => void;
}) {
  const [busy, setBusy] = useState<Locale | null>(null);
  const [error, setError] = useState('');
  // La langue déjà choisie sur la page de connexion de ce navigateur est proposée en premier.
  const preferred = activeLocale();
  const ordered = [preferred, ...locales.filter((locale) => locale !== preferred)];

  async function choose(locale: Locale) {
    setBusy(locale);
    setError('');
    try {
      onProfileChange(await chooseNativeLanguage(token, locale));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'L’enregistrement a échoué. Réessayez. · Saving failed. Please try again.');
      setBusy(null);
    }
  }

  return (
    <AccessLayout languageSwitch={false} pitch={(
      <div translate="no">
        <h2>Bienvenue sur LinguaKlar.</h2>
        <p className="acc-pitch-alt" lang="en">Welcome to LinguaKlar.</p>
      </div>
    )}>
      <div className="acc-form acct-state lq-form" translate="no">
        <AccessHead icon={<Languages size={24} aria-hidden="true" />} title="Choisissez votre langue">
          <span lang="en" className="lq-alt">Choose your language</span>
        </AccessHead>
        <div className="lq-options" role="group" aria-label="Langue · Language">
          {ordered.map((locale) => (
            <button key={locale} type="button" lang={locale} className={`lq-option${locale === preferred ? ' is-preferred' : ''}`}
              onClick={() => void choose(locale)} disabled={busy !== null || signingOut} aria-busy={busy === locale || undefined}>
              <strong>{languageOffers[locale].title}</strong>
              <span>{languageOffers[locale].text}</span>
            </button>
          ))}
        </div>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <p className="acct-hint">
          Modifiable à tout moment dans « Mon profil › Préférences ».<br />
          <span lang="en">You can change it at any time in “My profile › Preferences”.</span>
        </p>
        <div className="acct-actions"><SignOutButton onSignOut={onSignOut} signingOut={signingOut} /></div>
      </div>
    </AccessLayout>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Inscription en attente de validation (EVO-016, §7.2 étape 4)
// ---------------------------------------------------------------------------------------------------------------------

function PendingApproval({ profile, token, onSignOut, signingOut }: { profile: Profile; token: string; onSignOut: () => void; signingOut: boolean }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const signup = profile.access?.signup ?? null;
  const role = signup?.role ?? (profile.role === 'teacher' ? 'teacher' : profile.role === 'follower' ? 'follower' : 'learner');
  // Compte ouvert par une invitation (EVO-134) : la page dit qui a invité et ce qui s'ouvrira.
  const invitedBy = signup?.invitedBy ?? null;
  // EVO-117 : compte invité par une école, page à son image (logo, nom, couleur).
  const school = useInvitationOrigin(invitedBy?.kind === 'school' ? token : null)?.school ?? null;
  const languages = role === 'learner'
    ? (profile.languageId ? [profile.languageId] : [])
    : role === 'teacher' ? profile.teacherProfile?.languages ?? [] : [];
  const roleName = role === 'teacher' ? 'Professeur' : role === 'follower' ? 'Suiveur' : 'Élève';
  const nextStep = role === 'teacher' ? 'Accueil et premiers élèves' : role === 'follower' ? 'Suivi des progrès de l’élève' : 'Accueil et premier parcours';
  const opened = !invitedBy ? null : invitedBy.kind === 'school'
    ? `Dès la validation, vous ferez partie de ${invitedBy.schoolName ? `l’école « ${invitedBy.schoolName} »` : 'l’école qui vous a invité'}.`
    : invitedBy.kind === 'follower'
      ? `Dès la validation, vous pourrez accepter de suivre ${invitedBy.learnerName ?? 'l’élève qui vous a invité'}.`
      : invitedBy.kind === 'tester' ? 'Dès la validation, votre compte de test et l’espace « Tests » s’ouvriront.'
        : `Dès la validation, votre parcours commencera avec ${invitedBy.name ? `votre professeur ${invitedBy.name}` : 'votre professeur'}.`;

  async function withdraw() {
    setBusy(true);
    setError('');
    try {
      await withdrawSignup(token);
      setConfirming(false);
      toast('Votre demande est retirée et vos informations effacées.');
      onSignOut();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Le retrait de la demande a échoué. Réessayez.');
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccessLayout languageSwitch={false} school={school} pitch={(
      <>
        <h2>Bienvenue chez LinguaKlar, {profile.displayName.split(' ')[0]}.</h2>
        <ol className="acct-pitch-steps">
          <li className="is-done"><MailCheck size={18} aria-hidden="true" />Adresse confirmée, mot de passe choisi</li>
          <li className="is-current"><UserCheck size={18} aria-hidden="true" />{invitedBy ? 'Validation de votre compte par l’équipe' : 'Validation de votre demande par l’équipe'}</li>
          <li><GraduationCap size={18} aria-hidden="true" />{nextStep}</li>
        </ol>
      </>
    )}>
      <div className="acc-form acct-state">
        {invitedBy ? (
          <AccessHead icon={<Hourglass size={24} aria-hidden="true" />} title="Votre compte attend la validation de l’équipe">
            <span className="acct-invited-line">{invitedByLabel(invitedBy)}</span>
            {' '}Pour la sécurité de chacun, l’équipe LinguaKlar vérifie chaque compte invité avant de l’ouvrir. Vous recevrez un
            e-mail dès que le vôtre sera ouvert.
          </AccessHead>
        ) : (
          <AccessHead icon={<Hourglass size={24} aria-hidden="true" />} title="Votre demande est entre les mains de l’équipe">
            Nous vérifions chaque inscription avant d’ouvrir le compte. Vous recevrez un e-mail dès que le vôtre sera ouvert.
          </AccessHead>
        )}
        {opened && <p className="acct-hint">{opened}</p>}
        <dl className="acct-summary">
          <div><dt>Profil</dt><dd>{roleName}</dd></div>
          {languages.length > 0 && (
            <div><dt>{role === 'teacher' ? (languages.length > 1 ? 'Langues enseignées' : 'Langue enseignée') : 'Langue apprise'}</dt>
              <dd className="acct-flags">{languages.map((id) => <span key={id}><LanguageFlag languageId={id} />{languageName(id)}</span>)}</dd></div>
          )}
          {profile.email && <div><dt>Adresse</dt><dd className="acct-wrap">{profile.email}</dd></div>}
          {signup && <div><dt>{invitedBy ? 'Compte créé' : 'Demande envoyée'}</dt><dd>{formatShortDate(signup.submittedAt)}</dd></div>}
        </dl>
        {/* EVO-149 : ce que devient le compte sans validation, dit clairement (refus = effacement immédiat, e-mail). */}
        <div className="pv-notice" role="note">
          <ShieldCheck size={18} aria-hidden="true" />
          <div>
            <strong>{invitedBy ? 'Votre compte doit être validé par l’équipe LinguaKlar' : 'Votre demande doit être validée par l’équipe LinguaKlar'}</strong>
            <p>{invitedBy
              ? 'S’il n’est pas validé, votre compte sera supprimé avec ses données. Vous en serez informé par e-mail, de même que la personne qui vous a invité.'
              : 'Si elle n’est pas validée, votre compte sera supprimé avec ses données. Vous en serez informé par e-mail.'}</p>
          </div>
        </div>
        <p className="acct-delay"><Clock3 size={16} aria-hidden="true" />Délai indicatif : quelques jours ouvrés.</p>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="acct-actions">
          <SignOutButton onSignOut={onSignOut} signingOut={signingOut} primary />
          <button type="button" className="btn btn-ghost btn-block acct-quiet-danger" onClick={() => setConfirming(true)} disabled={busy || signingOut}>
            <Undo2 size={17} aria-hidden="true" /> Retirer ma demande
          </button>
        </div>
      </div>
      {confirming && (
        <Dialog title="Retirer votre demande ?" onClose={() => setConfirming(false)}>
          <div className="admin-confirm acct-confirm">
            <p>Votre demande est close et vos informations sont effacées tout de suite. Vous pourrez refaire une demande plus tard.</p>
            <div className="admin-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setConfirming(false)}>Garder ma demande</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void withdraw()}>
                <Undo2 size={17} aria-hidden="true" /> {busy ? 'Retrait…' : 'Retirer ma demande'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </AccessLayout>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Suppression programmée (EVO-049, §5.3)
// ---------------------------------------------------------------------------------------------------------------------

const erasedItems = ['Votre compte, votre adresse et votre mot de passe', 'Vos réponses, productions écrites et enregistrements', 'Vos messages, questions et notifications', 'Votre photo et votre présentation'];
const keptItems = ['Des chiffres d’usage, sans nom ni adresse', 'Les signalements envoyés, détachés de votre compte'];

function DeletionScheduled({ profile, token, onSignOut, signingOut, onProfileChange }: {
  profile: Profile; token: string; onSignOut: () => void; signingOut: boolean; onProfileChange?: (profile: ProfileV2) => void;
}) {
  const toast = useToast();
  const access = profile.access?.deletion ?? null;
  const [deletion, setDeletion] = useState<AccountDeletion | null>(null);
  const [busy, setBusy] = useState<'cancel' | 'export' | null>(null);
  const [error, setError] = useState('');

  // État détaillé (attente des élèves à confier, échec, exécution en cours) : route permise en état restreint.
  useEffect(() => {
    let active = true;
    fetchMyDeletion(token).then((value) => { if (active) setDeletion(value); }, () => undefined);
    return () => { active = false; };
  }, [token]);

  const scheduledFor = deletion?.scheduledFor ?? access?.scheduledFor ?? null;
  const cancellable = deletion ? deletion.cancellable && (deletion.status === 'scheduled' || deletion.status === 'waiting') : Boolean(access?.cancellable);
  const byAdmin = (deletion?.requestedBy ?? access?.requestedBy) === 'admin';
  const days = scheduledFor ? daysUntil(scheduledFor) : null;

  async function cancel() {
    setBusy('cancel');
    setError('');
    try {
      await cancelMyDeletion(token);
      const next = await fetchProfile(token);
      toast('Suppression annulée : votre compte est de nouveau ouvert.');
      onProfileChange?.(next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'L’annulation a échoué. Réessayez.');
    } finally {
      setBusy(null);
    }
  }

  async function exportData() {
    setBusy('export');
    setError('');
    try {
      const name = await downloadMyData(token);
      toast(`Vos données sont téléchargées (${name}).`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Le téléchargement a échoué. Réessayez.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <AccessLayout languageSwitch={false} pitch={(
      <>
        <h2>Vos données vous appartiennent.</h2>
        <ul>
          <li><Download size={18} aria-hidden="true" />Téléchargez-les à tout moment avant la suppression</li>
          <li><RotateCcw size={18} aria-hidden="true" />Changez d’avis tant que la date n’est pas passée</li>
          <li><ShieldCheck size={18} aria-hidden="true" />Seuls des chiffres d’usage sans nom sont gardés</li>
        </ul>
      </>
    )}>
      <div className="acc-form acct-state">
        <AccessHead icon={<CalendarX2 size={24} aria-hidden="true" />} tone="danger"
          title={scheduledFor ? `Votre compte sera supprimé le ${formatLongDate(scheduledFor)}` : 'Votre compte va être supprimé'}>
          {byAdmin
            ? 'L’administration a programmé la suppression de votre compte. Vous avez reçu un e-mail à ce sujet.'
            : 'Vous avez demandé la suppression de votre compte. Votre espace est fermé en attendant.'}
        </AccessHead>
        {days !== null && deletion?.status !== 'processing' && deletion?.status !== 'failed' && (
          <div className="acct-countdown" aria-label={days > 0 ? `Plus que ${days} jour${days > 1 ? 's' : ''} avant la suppression` : 'Suppression au prochain passage'}>
            <strong>{Math.max(days, 0)}</strong>
            <span>{days > 0 ? `jour${days > 1 ? 's' : ''} avant la suppression` : 'Suppression au prochain passage'}</span>
          </div>
        )}
        {deletion?.status === 'waiting' && (
          <Callout tone="info" title="Vos élèves d’abord">
            {deletion.learnersToReassign ? `${deletion.learnersToReassign} élève${deletion.learnersToReassign > 1 ? 's' : ''} doi${deletion.learnersToReassign > 1 ? 'vent' : 't'}` : 'Vos élèves doivent'} être
            confiés à un autre professeur : la suppression aura lieu juste après.
          </Callout>
        )}
        {deletion?.status === 'processing' && <Callout tone="info" title="Effacement en cours">Vos données sont en train d’être effacées.</Callout>}
        {deletion?.status === 'failed' && <Callout tone="info" title="Effacement en cours">L’effacement reprendra automatiquement au prochain passage quotidien.</Callout>}
        <div className="acct-erase">
          <section>
            <h2><Trash2 size={16} aria-hidden="true" />Ce qui sera effacé</h2>
            <ul>{erasedItems.map((item) => <li key={item}>{item}</li>)}</ul>
          </section>
          <section>
            <h2><ShieldCheck size={16} aria-hidden="true" />Ce qui est gardé</h2>
            <ul>{keptItems.map((item) => <li key={item}>{item}</li>)}</ul>
          </section>
        </div>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="acct-actions">
          {cancellable ? (
            <button type="button" className="btn btn-primary btn-block" onClick={() => void cancel()} disabled={busy !== null || signingOut}>
              <RotateCcw size={17} aria-hidden="true" /> {busy === 'cancel' ? 'Annulation…' : 'Annuler la suppression'}
            </button>
          ) : byAdmin && (
            <p className="acct-hint">Pour toute question, répondez à l’e-mail reçu de l’administration.</p>
          )}
          <button type="button" className="btn btn-outline btn-block" onClick={() => void exportData()} disabled={busy !== null}>
            {busy === 'export' ? <span className="acct-spinner" aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}
            {busy === 'export' ? 'Préparation du fichier…' : 'Télécharger mes données'}
          </button>
          <SignOutButton onSignOut={onSignOut} signingOut={signingOut} />
        </div>
      </div>
    </AccessLayout>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Compte désactivé par la personne (EVO-071) : réactivation confirmée à la reconnexion
// ---------------------------------------------------------------------------------------------------------------------

function Deactivated({ profile, token, onSignOut, signingOut, onProfileChange }: {
  profile: Profile; token: string; onSignOut: () => void; signingOut: boolean; onProfileChange?: (profile: ProfileV2) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const since = profile.access?.deactivation?.since ?? null;

  async function reactivate() {
    setBusy(true);
    setError('');
    try {
      const next = await reactivateMyAccount(token);
      toast('Votre compte est réactivé. Bon retour sur LinguaKlar !');
      onProfileChange?.(next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'La réactivation a échoué. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccessLayout languageSwitch={false} pitch={(
      <>
        <h2>Votre compte vous attend.</h2>
        <ul>
          <li><EyeOff size={18} aria-hidden="true" />Personne ne le voit tant qu’il est désactivé</li>
          <li><ShieldCheck size={18} aria-hidden="true" />Votre parcours, vos cartes et vos messages sont gardés</li>
          <li><RotateCcw size={18} aria-hidden="true" />Tout reprend là où vous l’aviez laissé</li>
        </ul>
      </>
    )}>
      <div className="acc-form acct-state">
        <AccessHead icon={<MoonStar size={24} aria-hidden="true" />} title="Vous avez désactivé votre compte">
          {since ? `Depuis le ${formatLongDate(since)}, ` : 'Depuis votre demande, '}votre compte est en pause : il n’apparaît plus
          nulle part et vous ne recevez plus de rappels. Voulez-vous le réactiver ?
        </AccessHead>
        <dl className="acct-summary">
          <div><dt>Compte</dt><dd>{profile.displayName}</dd></div>
          {profile.email && <div><dt>Adresse</dt><dd className="acct-wrap">{profile.email}</dd></div>}
        </dl>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="acct-actions">
          <button type="button" className="btn btn-primary btn-block" onClick={() => void reactivate()} disabled={busy || signingOut}>
            <Power size={17} aria-hidden="true" /> {busy ? 'Réactivation…' : 'Réactiver mon compte'}
          </button>
          <SignOutButton onSignOut={onSignOut} signingOut={signingOut} />
        </div>
        <p className="acct-hint">Pour le supprimer définitivement, réactivez-le puis ouvrez « Mon profil › Sécurité ».</p>
      </div>
    </AccessLayout>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// État inconnu de cette version de l'interface : restreint par prudence
// ---------------------------------------------------------------------------------------------------------------------

function RestrictedAccount({ token, onSignOut, signingOut, onProfileChange }: {
  token: string; onSignOut: () => void; signingOut: boolean; onProfileChange?: (profile: ProfileV2) => void;
}) {
  const [busy, setBusy] = useState(false);
  async function retry() {
    setBusy(true);
    try {
      onProfileChange?.(await fetchProfile(token));
    } catch {
      // L'état reste affiché ; un nouvel essai reste possible.
    } finally {
      setBusy(false);
    }
  }
  return (
    <AccessLayout languageSwitch={false}>
      <div className="acc-form acct-state">
        <AccessHead icon={<ShieldAlert size={24} aria-hidden="true" />} tone="warning" title="Votre compte est momentanément restreint">
          Votre espace n’est pas disponible pour le moment. Réessayez dans quelques instants ou contactez l’administration.
        </AccessHead>
        <div className="acct-actions">
          <button type="button" className="btn btn-primary btn-block" onClick={() => void retry()} disabled={busy}>
            <CheckCircle2 size={17} aria-hidden="true" /> {busy ? 'Vérification…' : 'Réessayer'}
          </button>
          <SignOutButton onSignOut={onSignOut} signingOut={signingOut} />
        </div>
      </div>
    </AccessLayout>
  );
}
