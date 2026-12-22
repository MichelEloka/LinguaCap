/*
 * Inscription publique (EVO-016, plan vague 3 §7.2) : `/inscription`, une page en trois étapes (profil, coordonnées,
 * envoi). L'envoi part sans session (`POST /public/signup`) avec la vérification anti-robot ; la réponse est toujours la
 * même, qu'un compte existe ou non. La suite passe par l'e-mail reçu (`/activer-compte`), où la personne choisit son mot de
 * passe : avec l'accès immédiat (EVO-095), l'espace s'ouvre aussitôt, en attendant la validation de l'équipe ; sinon la
 * page « Votre demande est entre les mains de l'équipe » attend la validation. « Continuer avec Google » (EVO-097)
 * remplace le formulaire : l'inscription se termine après Google.
 * EVO-098 : l'étape « profil » demande aussi comment la personne utilise LinguaKlar (seule, avec son école, avec un
 * professeur ; professeur indépendant, qui crée ou rejoint son école) : l'intention d'école part avec la demande. Accord
 * facultatif à l'analyse de l'utilisation (décision du 16/12/2026), non coché, à l'envoi.
 * EVO-149 : plus de question en double. L'inscription ne demande que le rôle, le nom, l'adresse, l'âge (15 ans ou plus)
 * et, pour un professeur, un lien professionnel facultatif ; le mot de passe se choisit avec le lien reçu par e-mail. La
 * langue apprise (accueil de l'élève), les langues enseignées et la présentation (questionnaire du professeur) se
 * choisissent une seule fois, en construisant le profil.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, BookOpenCheck, CalendarCheck2, Check, Clock3, GraduationCap, Headphones, Inbox, KeyRound, Link2, LogIn, Mail, MailCheck,
  MessageSquare, Presentation, Send, ShieldCheck, UserPlus, UserRound, UsersRound,
} from 'lucide-react';
import { type PickerLanguage } from '../../components/LanguagePicker';
import { Callout } from '../../design/kit';
import { Checkbox, FormSteps, RadioCards, SubmitButton, TextField } from '../../design/kit-form';
import { languages as staticLanguages } from '../../domain/languages';
import { useSignedIn } from '../../integration/api';
import { signupHead } from '../../seo/app-heads';
import { usePageHead } from '../../seo/head';
import { usePublicLanguages } from '../../integration/languages';
import {
  ACTIVATION_LINK_DAYS, emailPattern, failureStatus, linkPattern, readPublicSignupSettings, SIGNUP_LIMITS, SIGNUP_SENT_TEXT, signupOpen,
  submitSignup, type PublicSignupSettings, type SignupForm, type SignupRole,
} from '../../integration/account';
import { PRIVACY_VERSION, TERMS_VERSION } from '../legal/legal-texts';
import { AccessHead, AccessLayout } from '../access/access-layout';
import { TurnstileWidget } from './Turnstile';
import { GoogleButton, googleSignInAvailable, OrSeparator } from './GoogleButton';
import { emptySchoolDraft, SchoolPathChoice, schoolErrors, schoolIntentOf, schoolRecap, type SchoolDraft } from './SignupSchool';
import { PendingValidationNotice } from './PendingValidationBanner';
import './account.css';

const stepTitles = ['Votre profil', 'Vos coordonnées', 'Vérification et envoi'];
type Step = 0 | 1 | 2;
const LAST_STEP: Step = 2;

interface Draft {
  role: SignupRole | null;
  displayName: string;
  email: string;
  link: string;
  terms: boolean;
  privacy: boolean;
  adult: boolean;
  /** Accord facultatif à l'analyse de l'utilisation, non coché par défaut. */
  analytics: boolean;
  /** Chemin choisi après le rôle et école (EVO-098). */
  school: SchoolDraft;
}
const emptyDraft: Draft = {
  role: null, displayName: '', email: '', link: '', terms: false, privacy: false, adult: false, analytics: false, school: emptySchoolDraft,
};

/**
 * Langues proposées : la liste statique (drapeaux, « Bientôt ») ; une langue est ouverte si le catalogue public l'annonce
 * avec des niveaux publiés (même règle que l'accueil). Sans réponse du catalogue, l'état de la liste statique.
 */
export function useSignupLanguages(): { shown: PickerLanguage[]; open: string[] } {
  const { languages: published } = usePublicLanguages();
  return useMemo(() => {
    const open = published ? published.map((language) => language.id) : staticLanguages.filter((language) => language.status === 'available').map((language) => language.id);
    const shown = staticLanguages.map((language) => {
      const live = published?.find((item) => item.id === language.id);
      return {
        id: language.id, name: language.name, nativeName: language.nativeName, position: language.position,
        status: open.includes(language.id) ? 'available' as const : 'coming_soon' as const,
        levels: live ? live.levels.map((level) => ({ code: level.code, position: level.position })) : undefined,
      };
    });
    return { shown, open };
  }, [published]);
}

function fieldErrors(draft: Draft, step: Step): Record<string, string> {
  const errors: Record<string, string> = {};
  if (step === 0 && !draft.role) errors.role = 'Choisissez votre profil.';
  if (step === 0) Object.assign(errors, schoolErrors(draft.role, draft.school));
  if (step === 1) {
    const name = draft.displayName.trim();
    if (name.length < SIGNUP_LIMITS.nameMin || name.length > SIGNUP_LIMITS.nameMax) errors.displayName = `Indiquez votre nom (${SIGNUP_LIMITS.nameMin} à ${SIGNUP_LIMITS.nameMax} caractères).`;
    if (!emailPattern.test(draft.email.trim()) || draft.email.trim().length > SIGNUP_LIMITS.emailMax) errors.email = 'Indiquez une adresse e-mail valide.';
    if (draft.role === 'teacher' && draft.link.trim() && !linkPattern.test(draft.link.trim())) errors.link = 'Le lien doit commencer par https:// (300 caractères au plus).';
  }
  if (step === 2) {
    if (!draft.terms) errors.terms = 'Acceptez les conditions d’utilisation pour continuer.';
    if (!draft.privacy) errors.privacy = 'Confirmez avoir lu la politique de confidentialité.';
    if (!draft.adult) errors.adult = `L’inscription est réservée aux personnes de ${SIGNUP_LIMITS.minimumAge} ans ou plus.`;
  }
  return errors;
}

/** Message d'erreur d'un champ hors du kit (même dessin que l'erreur d'un champ du kit). */
export function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? <small className="kit-field-error acct-field-error" id={id}>{message}</small> : null;
}

export function SignupPage() {
  usePageHead(signupHead);
  const { loading, signedIn } = useSignedIn();
  if (!loading && signedIn) return <Navigate to="/espace" replace />;
  if (!signupOpen) return <SignupClosed />;
  return <SignupWizard />;
}

function signupPitch(role: SignupRole | null, immediate = true): ReactNode {
  if (role === 'teacher') {
    return (
      <>
        <h2>Enseignez avec LinguaKlar.</h2>
        <ul>
          <li><UsersRound size={18} aria-hidden="true" />Suivez vos élèves et leurs progrès séance après séance</li>
          <li><BookOpenCheck size={18} aria-hidden="true" />Construisez leurs parcours avec le catalogue LinguaKlar</li>
          <li><MessageSquare size={18} aria-hidden="true" />Corrigez et encouragez au même endroit</li>
        </ul>
      </>
    );
  }
  return (
    <>
      <h2>Rejoignez LinguaKlar.</h2>
      <ul>
        <li><CalendarCheck2 size={18} aria-hidden="true" />Un planning adapté à votre rythme</li>
        <li><Headphones size={18} aria-hidden="true" />Des leçons avec des voix natives et des exercices corrigés</li>
        <li><ShieldCheck size={18} aria-hidden="true" />{immediate
          ? 'Votre espace s’ouvre dès votre adresse confirmée'
          : 'Chaque demande est relue par l’équipe avant l’ouverture du compte'}</li>
      </ul>
    </>
  );
}

/** Profil fermé par l'administration (EVO-092), comme le 409 du service. */
const closedRoleText: Record<SignupRole, string> = {
  learner: 'Les inscriptions des élèves sont fermées pour le moment.',
  teacher: 'Les inscriptions des professeurs sont fermées pour le moment.',
};

const roleChoices = [
  { value: 'learner', icon: <GraduationCap aria-hidden="true" />, title: 'J’apprends une langue', text: 'Un parcours personnalisé, à votre rythme, en autonomie.' },
  { value: 'teacher', icon: <Presentation aria-hidden="true" />, title: 'J’enseigne', text: 'Suivez vos élèves et construisez leurs parcours. Votre profil est vérifié par l’équipe.' },
] as const;

function SignupWizard() {
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [step, setStep] = useState<Step>(0);
  const [reached, setReached] = useState<Step>(0);
  const [showErrors, setShowErrors] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [sent, setSent] = useState<{ message: string; email: string } | null>(null);
  const [closed, setClosed] = useState(false);
  // Rôles ouverts par l'administration (EVO-092) ; un profil fermé reste visible, mais ne se choisit pas.
  const [roles, setRoles] = useState<PublicSignupSettings | null>(null);
  useEffect(() => {
    let active = true;
    void readPublicSignupSettings().then((value) => {
      if (!active) return;
      setRoles(value);
      const only = value.learner !== value.teacher ? (value.learner ? 'learner' : 'teacher') : null;
      if (only) setDraft((current) => (current.role ? current : { ...current, role: only }));
    });
    return () => { active = false; };
  }, []);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const errors = fieldErrors(draft, step);
  const visibleErrors = showErrors ? errors : {};
  const teacher = draft.role === 'teacher';

  // À chaque étape, le titre de l'étape reçoit le focus (lecteurs d'écran, clavier) ; pas au premier affichage.
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    heading.current?.focus();
  }, [step]);

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));

  function goTo(next: Step) {
    setShowErrors(false);
    setFailure('');
    setStep(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (Object.keys(errors).length) { setShowErrors(true); return; }
    if (draft.role && roles && !roles[draft.role]) { setFailure(closedRoleText[draft.role]); return; }
    if (step < LAST_STEP) {
      const next = (step + 1) as Step;
      setReached((current) => (next > current ? next : current));
      goTo(next);
      return;
    }
    if (!captcha) { setFailure('La vérification anti-robot n’est pas terminée : patientez un instant.'); return; }
    setBusy(true);
    setFailure('');
    const form: SignupForm = {
      role: draft.role ?? 'learner',
      displayName: draft.displayName.trim().replace(/\s+/g, ' '),
      email: draft.email.trim().toLowerCase(),
      ...(teacher && draft.link.trim() ? { link: draft.link.trim() } : {}),
      termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, adult: true, captchaToken: captcha,
      analyticsConsent: draft.analytics,
    };
    const school = schoolIntentOf(form.role, draft.school);
    if (school) form.school = school;
    try {
      const message = await submitSignup(form);
      setSent({ message, email: form.email });
    } catch (error) {
      const status = failureStatus(error);
      const message = error instanceof Error ? error.message : '';
      if (status === 409 && /bient[ôo]t/i.test(message)) setClosed(true);
      else if (status === 409 && /ferm[ée]es pour le moment/i.test(message)) {
        // Profil fermé entre-temps par l'administration : la liste des profils se met à jour.
        setFailure(message);
        void readPublicSignupSettings(true).then(setRoles);
      } else if (status === 403) setFailure('La vérification anti-robot n’a pas abouti. Elle recommence : renvoyez votre demande dans un instant.');
      else if (status === 409) setFailure(message || 'Trop de demandes en ce moment : réessayez un peu plus tard.');
      else if (status === 503) setFailure('La vérification est momentanément indisponible. Réessayez dans quelques minutes.');
      else if (status === 400) setFailure(message || 'Un champ n’est pas valide : vérifiez vos informations.');
      else setFailure(message || 'L’envoi a échoué. Vérifiez votre connexion et réessayez.');
      // Un jeton Turnstile ne sert qu'une fois : nouvelle vérification après tout refus.
      setCaptcha(null);
      setCaptchaReset((count) => count + 1);
    } finally {
      setBusy(false);
    }
  }

  if (closed || (roles && !roles.learner && !roles.teacher)) return <SignupClosed />;
  const immediate = roles?.immediateAccess !== false;
  if (sent) return <SignupSent email={sent.email} message={sent.message} role={draft.role ?? 'learner'} immediate={immediate} />;

  const schoolLine = draft.role ? schoolRecap(draft.role, draft.school) : null;
  const roleOptions = roleChoices.map((option) => {
    const shut = roles !== null && !roles[option.value];
    return { value: option.value, icon: option.icon, title: option.title, disabled: shut, description: shut ? 'Inscriptions fermées pour le moment.' : option.text };
  });

  return (
    <AccessLayout wide pitch={signupPitch(draft.role, immediate)}>
      <form className="acc-form acct-signup" onSubmit={submit} noValidate>
        <AccessHead icon={<UserPlus size={24} aria-hidden="true" />} title="Créer un compte">
          {immediate
            ? 'Quelques informations, et votre espace s’ouvre dès votre adresse confirmée.'
            : 'Quelques informations, puis l’équipe valide votre demande avant d’ouvrir votre compte.'}
        </AccessHead>
        {step === 0 && googleSignInAvailable() && (
          <div className="acct-google">
            <GoogleButton signup onError={setFailure} onStart={() => setFailure('')} />
            <p className="acct-hint">Votre adresse est vérifiée par Google : vous choisirez ensuite votre profil.</p>
            <OrSeparator />
          </div>
        )}
        <FormSteps steps={stepTitles} current={step} onSelect={(index) => goTo(index as Step)} label="Étapes de l’inscription" />

        <div className="acct-step lc-enter" key={step}>
          <h2 ref={heading} tabIndex={-1} className="acct-step-title">
            {step === 0 ? 'Vous êtes…' : step === 1 ? 'Comment vous joindre ?' : 'Vérifiez et envoyez votre demande'}
          </h2>

          {step === 0 && (
            <>
              <RadioCards legend="Votre profil" hideLegend name="role" options={roleOptions} value={draft.role} error={visibleErrors.role}
                onChange={(value) => { setFailure(''); update('role', value); }} />
              {!draft.role && <p className="acct-hint">Un professeur vous a invité ? Utilisez plutôt le lien reçu par e-mail.</p>}
            </>
          )}
          {step === 0 && draft.role && (
            <SchoolPathChoice role={draft.role} draft={draft.school} errors={visibleErrors}
              onChange={(change) => { setFailure(''); setDraft((current) => ({ ...current, school: change(current.school) })); }} />
          )}

          {step === 1 && (
            <div className="acct-fields">
              <TextField label="Nom affiché" name="displayName" autoComplete="name" value={draft.displayName} maxLength={SIGNUP_LIMITS.nameMax}
                placeholder="Prénom Nom" icon={<UserRound size={17} />} error={visibleErrors.displayName}
                hint="Visible de vos professeurs et des membres de vos groupes."
                onChange={(event) => update('displayName', event.target.value)} />
              <TextField label="Adresse e-mail" name="email" type="email" autoComplete="email" inputMode="email" value={draft.email}
                maxLength={SIGNUP_LIMITS.emailMax} placeholder="prenom.nom@exemple.fr" icon={<Mail size={17} />} error={visibleErrors.email}
                hint="Vous y recevrez le lien pour choisir votre mot de passe." onChange={(event) => update('email', event.target.value)} />
              {teacher && (
                <TextField label="Lien professionnel" optional name="link" type="url" inputMode="url" value={draft.link} maxLength={SIGNUP_LIMITS.linkMax}
                  placeholder="https://" icon={<Link2 size={17} />} error={visibleErrors.link}
                  hint="Site, page d’établissement ou profil professionnel : il aide l’équipe à vérifier votre profil."
                  onChange={(event) => update('link', event.target.value)} />
              )}
              <p className="acct-later">
                <Check size={15} aria-hidden="true" />
                <span>{teacher
                  ? 'Vos langues enseignées et votre présentation se choisissent une seule fois, dans votre questionnaire de professeur, à l’ouverture de votre espace.'
                  : 'Votre langue et votre niveau se choisissent une seule fois, à l’ouverture de votre espace.'}</span>
              </p>
            </div>
          )}

          {step === 2 && (
            <>
              <dl className="acct-recap">
                <RecapRow label="Profil" value={teacher ? 'Professeur' : 'Élève'} onEdit={() => goTo(0)} />
                <RecapRow label="Nom affiché" value={draft.displayName.trim()} onEdit={() => goTo(1)} />
                <RecapRow label="Adresse e-mail" value={draft.email.trim().toLowerCase()} onEdit={() => goTo(1)} />
                {teacher && draft.link.trim() && <RecapRow label="Lien professionnel" value={draft.link.trim()} onEdit={() => goTo(1)} />}
                {schoolLine && <RecapRow label={schoolLine.label} value={schoolLine.value} onEdit={() => goTo(0)} />}
              </dl>
              <fieldset className="acct-consents">
                <legend className="sr-only">Accords</legend>
                <Consent checked={draft.terms} onChange={(value) => update('terms', value)} error={visibleErrors.terms} id="terms">
                  J’accepte les <Link to="/conditions" target="_blank" rel="noopener">conditions d’utilisation</Link>
                </Consent>
                <Consent checked={draft.privacy} onChange={(value) => update('privacy', value)} error={visibleErrors.privacy} id="privacy">
                  J’ai lu la <Link to="/confidentialite" target="_blank" rel="noopener">politique de confidentialité</Link>
                </Consent>
                <Consent checked={draft.adult} onChange={(value) => update('adult', value)} error={visibleErrors.adult} id="adult">
                  J’ai au moins {SIGNUP_LIMITS.minimumAge} ans
                </Consent>
                <Consent checked={draft.analytics} onChange={(value) => update('analytics', value)} id="analytics" hint={ANALYTICS_HINT}>
                  J’accepte que mon utilisation soit analysée pour améliorer LinguaKlar
                </Consent>
              </fieldset>
              {immediate && <PendingValidationNotice when="signup" />}
              <TurnstileWidget onToken={setCaptcha} resetKey={captchaReset} />
            </>
          )}
        </div>

        {failure && <div role="alert"><Callout tone="warning">{failure}</Callout></div>}
        <div className="acct-wizard-actions">
          {step > 0 && (
            <button type="button" className="btn btn-ghost" onClick={() => goTo((step - 1) as Step)} disabled={busy}>
              <ArrowLeft size={17} aria-hidden="true" /> Retour
            </button>
          )}
          {step < LAST_STEP
            ? <button type="submit" className="btn btn-primary btn-lg">Continuer <ArrowRight size={18} aria-hidden="true" /></button>
            : (
              <SubmitButton size="lg" busy={busy} busyLabel="Envoi…" disabled={!captcha} icon={<Send size={18} aria-hidden="true" />}>
                Envoyer ma demande
              </SubmitButton>
            )}
        </div>
        {reached > 0 && step < reached && <p className="acct-hint acct-resume">Vos réponses sont gardées : continuez jusqu’à l’envoi.</p>}
        <p className="acc-foot">Déjà un compte ?&nbsp;<Link className="text-link" to="/connexion">Se connecter</Link></p>
      </form>
    </AccessLayout>
  );
}

function RecapRow({ label, value, spoken, onEdit }: { label: string; value: ReactNode; spoken?: string; onEdit: () => void }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit} aria-label={`Modifier : ${label}${spoken ? ` (${spoken})` : ''}`}>Modifier</button>
    </div>
  );
}

/** Accord d'analyse (décision du 16/12/2026) : ce que change le choix, et où le revoir. */
export const ANALYTICS_HINT = 'Facultatif. Sans votre accord, votre compte est exclu des statistiques de LinguaKlar. Vous pouvez changer d’avis à tout moment dans Mon profil, onglet Préférences.';

/** Case d'accord (case du kit) ; `hint` : précision lue avec la case (accord facultatif). */
export function Consent({ id, checked, onChange, error, hint, children }: {
  id: string; checked: boolean; onChange: (value: boolean) => void; error?: string; hint?: string; children: ReactNode;
}) {
  return (
    <Checkbox id={`signup-${id}`} name={id} className="acct-consent" checked={checked} onChange={onChange} error={error} description={hint}
      label={children} />
  );
}

/** Demande envoyée : même message que l'adresse soit nouvelle ou non. */
function SignupSent({ email, message, role, immediate }: { email: string; message: string; role: SignupRole; immediate: boolean }) {
  return (
    <AccessLayout pitch={signupPitch(role, immediate)}>
      <div className="acc-form acct-state" role="status">
        <AccessHead icon={<MailCheck size={24} aria-hidden="true" />} tone="success" title="Vérifiez votre boîte mail">
          {message || SIGNUP_SENT_TEXT}
        </AccessHead>
        <p className="acct-sent-address"><Mail size={16} aria-hidden="true" /><span className="acct-wrap">{email}</span></p>
        <p className="acct-hint">Rien reçu après quelques minutes ? Regardez dans les indésirables. Vous avez déjà un compte avec
          cette adresse ? L’e-mail vous le rappelle : connectez-vous, ou choisissez « Mot de passe oublié ».</p>
        <ol className="acct-next">
          <li><span><Inbox size={16} aria-hidden="true" /></span><div><strong>Ouvrez le lien reçu</strong><small>Valable {ACTIVATION_LINK_DAYS} jours. Pensez à regarder dans les indésirables.</small></div></li>
          <li><span><KeyRound size={16} aria-hidden="true" /></span><div><strong>Choisissez votre mot de passe</strong><small>Votre adresse est confirmée au même moment.</small></div></li>
          {immediate
            ? <li><span><Check size={16} aria-hidden="true" /></span><div><strong>Votre espace s’ouvre</strong><small>Dès votre mot de passe choisi, sans attendre.</small></div></li>
            : <li><span><Clock3 size={16} aria-hidden="true" /></span><div><strong>L’équipe valide votre demande</strong><small>Vous recevez un e-mail dès que votre compte est ouvert.</small></div></li>}
          {immediate && (
            <li><span><ShieldCheck size={16} aria-hidden="true" /></span><div><strong>L’équipe valide votre compte</strong>
              <small>S’il n’est pas validé, il sera supprimé avec ses données. Vous êtes prévenu par e-mail et dans votre espace.</small></div></li>
          )}
        </ol>
        <div className="acct-actions">
          <Link className="btn btn-primary btn-block" to="/"><ArrowLeft size={17} aria-hidden="true" /> Retour à l’accueil</Link>
          <Link className="btn btn-ghost btn-block" to="/connexion"><LogIn size={17} aria-hidden="true" /> J’ai déjà un compte</Link>
        </div>
      </div>
    </AccessLayout>
  );
}

/** Inscriptions fermées (réglage de l'interface, ou 409 « Les inscriptions ouvriront bientôt » du service). */
function SignupClosed() {
  return (
    <AccessLayout>
      <div className="acc-form acct-state">
        <AccessHead icon={<Clock3 size={24} aria-hidden="true" />} title="Les inscriptions ouvriront bientôt">
          Pour le moment, on rejoint LinguaKlar sur invitation d’un professeur ou de l’équipe.
        </AccessHead>
        <Callout tone="info" title="Vous avez reçu une invitation ?">Ouvrez le lien de l’e-mail reçu pour activer votre compte et choisir votre mot de passe.</Callout>
        <div className="acct-actions">
          <Link className="btn btn-primary btn-block" to="/connexion"><LogIn size={17} aria-hidden="true" /> Se connecter</Link>
          <Link className="btn btn-ghost btn-block" to="/"><ArrowLeft size={17} aria-hidden="true" /> Retour à l’accueil</Link>
        </div>
      </div>
    </AccessLayout>
  );
}
