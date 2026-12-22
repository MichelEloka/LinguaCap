/**
 * Compte ouvert en attendant la validation de l'équipe (EVO-149, demande du 22/12/2026) : inscription avec accès immédiat
 * (EVO-095), encore « à valider » pour l'administration. Le compte s'utilise normalement, mais un refus le supprime avec ses
 * données (refus = effacement immédiat, e-mail de refus) ; aucune date limite n'est fixée.
 *
 * - `PendingValidationBanner` : bandeau permanent de l'accueil de l'espace (élève, professeur) et de « Mon profil », tant
 *   que `/me` renvoie `pendingValidation` ; il disparaît à la validation (avis « Votre compte est validé », notification).
 * - `PendingValidationNotice` : le même message, en encadré, à la fin de l'inscription et à la première connexion.
 */
import { Link, useLocation } from 'react-router-dom';
import { ShieldCheck, UserRound } from 'lucide-react';
import { profileChangedEvent, type Profile } from '../../integration/api';
import { formatShortDate } from '../../integration/account';
import { useLiveSignal } from '../../integration/live';
import './account.css';

export const PENDING_VALIDATION_TITLE = 'Votre compte doit encore être validé par l’équipe LinguaKlar';
export const PENDING_VALIDATION_TEXT = 'S’il n’est pas validé, il sera supprimé avec ses données.';
const NO_DEADLINE_TEXT = 'Aucune date limite n’est fixée : l’équipe relit chaque inscription, en général sous quelques jours ouvrés.';
const INFORMED_TEXT = 'Vous serez prévenu par une notification dès que votre compte sera validé, et par e-mail s’il ne l’est pas.';

/** Écrans où le bandeau reste affiché : accueil de l'espace, accueil de l'élève (première connexion), « Mon profil ». */
const bannerScreens = [/^\/espace\/?$/, /^\/espace\/accueil(\/|$)/, /^\/espace\/profil(\/|$)/];

function meanwhileText(role: Profile['role']) {
  return role === 'teacher'
    ? 'En attendant, votre espace est ouvert : complétez votre profil de professeur, vos langues et votre présentation aident l’équipe à valider votre compte.'
    : 'En attendant, votre espace est ouvert : choisissez votre langue et commencez vos séances.';
}

export function PendingValidationBanner({ profile }: { profile: Profile }) {
  const { pathname } = useLocation();
  const pending = profile.pendingValidation;
  // Validation (ou refus) par l'équipe : la demande change, le profil est relu et le bandeau disparaît sans recharger.
  useLiveSignal(['signups'], () => window.dispatchEvent(new Event(profileChangedEvent)), { enabled: Boolean(pending), minGapMs: 1500 });
  if (!pending || !bannerScreens.some((screen) => screen.test(pathname))) return null;
  const onProfile = pathname.startsWith('/espace/profil');
  return (
    <section className="pv-banner lc-enter" aria-labelledby="pv-banner-title">
      <span className="pv-banner-icon" aria-hidden="true"><ShieldCheck size={20} /></span>
      <div className="pv-banner-text">
        <strong id="pv-banner-title">{PENDING_VALIDATION_TITLE}</strong>
        <p><b>{PENDING_VALIDATION_TEXT}</b> {NO_DEADLINE_TEXT}</p>
        <p>{meanwhileText(profile.role)} {INFORMED_TEXT}</p>
        <small>Inscription envoyée le {formatShortDate(pending.submittedAt)}{pending.source === 'google' ? ' avec Google' : ''}.</small>
      </div>
      {profile.role === 'teacher' && !onProfile && (
        <div className="pv-banner-actions">
          <Link className="btn btn-outline btn-sm" to="/espace/profil"><UserRound size={16} aria-hidden="true" /> Compléter mon profil</Link>
        </div>
      )}
    </section>
  );
}

/**
 * Le message en encadré : `signup` (récapitulatif de l'inscription avec accès immédiat, avant l'ouverture du compte),
 * `welcome` (première connexion d'un compte à valider).
 */
export function PendingValidationNotice({ when, role = 'learner' }: { when: 'signup' | 'welcome'; role?: Profile['role'] }) {
  return (
    <div className="pv-notice" role="note">
      <ShieldCheck size={18} aria-hidden="true" />
      <div>
        <strong>{when === 'signup' ? 'Votre compte sera ensuite validé par l’équipe LinguaKlar' : PENDING_VALIDATION_TITLE}</strong>
        <p>
          {when === 'signup'
            ? 'Votre espace s’ouvre dès votre adresse confirmée ; l’équipe vérifie ensuite votre inscription. S’il n’est pas validé, votre compte sera supprimé avec ses données.'
            : `${PENDING_VALIDATION_TEXT} ${meanwhileText(role)}`}
        </p>
        {when === 'welcome' && <p>{INFORMED_TEXT}</p>}
      </div>
    </div>
  );
}
