/*
 * Inscription terminée après une première connexion avec Google (EVO-097) : la session est reconnue (adresse vérifiée
 * par Google) mais n'a pas encore de compte LinguaKlar (`GET /me` : 403 SIGNUP_REQUIRED). La personne choisit son profil,
 * indique son nom, confirme avoir 15 ans ou plus et accepte les textes ; `POST /signup/completion` crée le compte, ouvert
 * aussitôt avec l'accès immédiat (EVO-095), ou en attente de validation sinon.
 * EVO-098 : même choix de chemin que l'inscription par e-mail (seul, avec son école, avec un professeur ; professeur
 * indépendant, qui crée ou rejoint son école) et accord facultatif à l'analyse de l'utilisation.
 * EVO-149 : comme l'inscription par e-mail, ni langue ni présentation ici (choisies en construisant le profil) ; un lien
 * professionnel facultatif pour un professeur.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, GraduationCap, Link2, LogOut, Mail, Presentation, Send, UserPlus, UserRound } from 'lucide-react';
import { Callout } from '../../design/kit';
import { RadioCards, SubmitButton, TextField } from '../../design/kit-form';
import {
  completeSignup, failureStatus, linkPattern, readPublicSignupSettings, SIGNUP_LIMITS, type PublicSignupSettings, type SignupCompletion,
  type SignupRole,
} from '../../integration/account';
import { PRIVACY_VERSION, TERMS_VERSION } from '../legal/legal-texts';
import { AccessHead, AccessLayout } from '../access/access-layout';
import { ANALYTICS_HINT, Consent } from './SignupPage';
import { emptySchoolDraft, SchoolPathChoice, schoolErrors, schoolIntentOf, type SchoolDraft } from './SignupSchool';
import { PendingValidationNotice } from './PendingValidationBanner';
import './account.css';

const closedRoleText: Record<SignupRole, string> = {
  learner: 'Les inscriptions des élèves sont fermées pour le moment.',
  teacher: 'Les inscriptions des professeurs sont fermées pour le moment.',
};

const roleChoices = [
  { value: 'learner', icon: <GraduationCap aria-hidden="true" />, title: 'J’apprends une langue', text: 'Un parcours personnalisé, à votre rythme, en autonomie.' },
  { value: 'teacher', icon: <Presentation aria-hidden="true" />, title: 'J’enseigne', text: 'Suivez vos élèves et construisez leurs parcours. Votre profil est vérifié par l’équipe.' },
] as const;

export function SignupCompletionPage({ token, email, suggestedName, onDone, onSignOut, signingOut }: {
  token: string; email: string; suggestedName: string; onDone: () => void; onSignOut: () => void; signingOut: boolean;
}) {
  const [roles, setRoles] = useState<PublicSignupSettings | null>(null);
  const [role, setRole] = useState<SignupRole | null>(null);
  const [displayName, setDisplayName] = useState(suggestedName.slice(0, SIGNUP_LIMITS.nameMax));
  const [link, setLink] = useState('');
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [adult, setAdult] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [school, setSchool] = useState<SchoolDraft>(emptySchoolDraft);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  useEffect(() => {
    let active = true;
    void readPublicSignupSettings().then((value) => {
      if (!active) return;
      setRoles(value);
      const only = value.learner !== value.teacher ? (value.learner ? 'learner' : 'teacher') : null;
      if (only) setRole((current) => current ?? only);
    });
    return () => { active = false; };
  }, []);

  const teacher = role === 'teacher';
  const immediate = roles?.immediateAccess !== false;
  const errors: Record<string, string> = {};
  if (!role) errors.role = 'Choisissez votre profil.';
  const name = displayName.trim();
  if (name.length < SIGNUP_LIMITS.nameMin || name.length > SIGNUP_LIMITS.nameMax) {
    errors.displayName = `Indiquez votre nom (${SIGNUP_LIMITS.nameMin} à ${SIGNUP_LIMITS.nameMax} caractères).`;
  }
  if (teacher && link.trim() && !linkPattern.test(link.trim())) errors.link = 'Le lien doit commencer par https:// (300 caractères au plus).';
  if (!terms) errors.terms = 'Acceptez les conditions d’utilisation pour continuer.';
  if (!privacy) errors.privacy = 'Confirmez avoir lu la politique de confidentialité.';
  if (!adult) errors.adult = `L’inscription est réservée aux personnes de ${SIGNUP_LIMITS.minimumAge} ans ou plus.`;
  Object.assign(errors, schoolErrors(role, school));
  const visible = showErrors ? errors : {};

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (Object.keys(errors).length) { setShowErrors(true); return; }
    if (role && roles && !roles[role]) { setFailure(closedRoleText[role]); return; }
    setBusy(true);
    setFailure('');
    const form: SignupCompletion = {
      role: role ?? 'learner', displayName: name.replace(/\s+/g, ' '),
      ...(teacher && link.trim() ? { link: link.trim() } : {}),
      termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, adult: true, analyticsConsent: analytics,
    };
    const intent = schoolIntentOf(form.role, school);
    if (intent) form.school = intent;
    try {
      await completeSignup(token, form);
      onDone();
    } catch (error) {
      const status = failureStatus(error);
      const message = error instanceof Error ? error.message : '';
      if (status === 409 && /ferm[ée]es pour le moment/i.test(message)) void readPublicSignupSettings(true).then(setRoles);
      setFailure(message || (status === 409 ? 'Inscription impossible pour le moment : réessayez plus tard.'
        : 'L’inscription n’a pas abouti. Vérifiez votre connexion et réessayez.'));
      setBusy(false);
    }
  }

  const roleOptions = roleChoices.map((option) => {
    const shut = roles !== null && !roles[option.value];
    return { value: option.value, icon: option.icon, title: option.title, disabled: shut, description: shut ? 'Inscriptions fermées pour le moment.' : option.text };
  });

  return (
    <AccessLayout wide>
      <form className="acc-form acct-signup" onSubmit={submit} noValidate>
        <AccessHead icon={<UserPlus size={24} aria-hidden="true" />} title="Terminez votre inscription">
          {immediate
            ? 'Votre adresse est vérifiée par Google. Quelques informations, et votre espace s’ouvre aussitôt.'
            : 'Votre adresse est vérifiée par Google. Quelques informations, puis l’équipe valide votre demande avant d’ouvrir votre compte.'}
        </AccessHead>
        <p className="acct-sent-address"><Mail size={16} aria-hidden="true" /><span className="acct-wrap">{email}</span></p>

        <RadioCards legend={<span className="acct-step-title">Vous êtes…</span>} name="role" options={roleOptions} value={role} error={visible.role}
          onChange={(value) => { setFailure(''); setRole(value); }} />
        {role && <SchoolPathChoice role={role} draft={school} errors={visible}
          onChange={(change) => { setFailure(''); setSchool((current) => change(current)); }} />}

        <div className="acct-fields">
          <TextField label="Nom affiché" name="displayName" autoComplete="name" value={displayName} maxLength={SIGNUP_LIMITS.nameMax}
            placeholder="Prénom Nom" icon={<UserRound size={17} />} error={visible.displayName}
            hint="Visible de vos professeurs et des membres de vos groupes." onChange={(event) => setDisplayName(event.target.value)} />
          {teacher && (
            <TextField label="Lien professionnel" optional name="link" type="url" inputMode="url" value={link} maxLength={SIGNUP_LIMITS.linkMax}
              placeholder="https://" icon={<Link2 size={17} />} error={visible.link}
              hint="Site, page d’établissement ou profil professionnel : il aide l’équipe à vérifier votre profil."
              onChange={(event) => setLink(event.target.value)} />
          )}
          {role && (
            <p className="acct-later">
              <Check size={15} aria-hidden="true" />
              <span>{teacher
                ? 'Vos langues enseignées et votre présentation se choisissent une seule fois, dans votre questionnaire de professeur, à l’ouverture de votre espace.'
                : 'Votre langue et votre niveau se choisissent une seule fois, à l’ouverture de votre espace.'}</span>
            </p>
          )}
        </div>

        <fieldset className="acct-consents">
          <legend className="sr-only">Accords</legend>
          <Consent checked={terms} onChange={setTerms} error={visible.terms} id="terms">
            J’accepte les <Link to="/conditions" target="_blank" rel="noopener">conditions d’utilisation</Link>
          </Consent>
          <Consent checked={privacy} onChange={setPrivacy} error={visible.privacy} id="privacy">
            J’ai lu la <Link to="/confidentialite" target="_blank" rel="noopener">politique de confidentialité</Link>
          </Consent>
          <Consent checked={adult} onChange={setAdult} error={visible.adult} id="adult">
            J’ai au moins {SIGNUP_LIMITS.minimumAge} ans
          </Consent>
          <Consent checked={analytics} onChange={setAnalytics} id="analytics" hint={ANALYTICS_HINT}>
            J’accepte que mon utilisation soit analysée pour améliorer LinguaKlar
          </Consent>
        </fieldset>
        {immediate && <PendingValidationNotice when="signup" />}

        {failure && <div role="alert"><Callout tone="warning">{failure}</Callout></div>}
        <div className="acct-wizard-actions">
          <button type="button" className="btn btn-ghost" onClick={onSignOut} disabled={busy || signingOut}>
            <LogOut size={17} aria-hidden="true" /> {signingOut ? 'Déconnexion…' : 'Se déconnecter'}
          </button>
          <SubmitButton size="lg" busy={busy} busyLabel="Inscription…" icon={<Send size={18} aria-hidden="true" />}>Terminer mon inscription</SubmitButton>
        </div>
      </form>
    </AccessLayout>
  );
}
