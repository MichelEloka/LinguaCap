/*
 * Inscription publique (EVO-016, plan vague 3 §7.2) : `/inscription`, une page en quatre étapes (profil, langue,
 * coordonnées, envoi). L'envoi part sans session (`POST /public/signup`) avec la vérification anti-robot ; la réponse est
 * toujours la même, qu'un compte existe ou non. La suite passe par l'e-mail reçu (`/activer-compte`) : avec l'accès
 * immédiat (EVO-095), l'espace s'ouvre aussitôt ; sinon la page « Votre demande est entre les mains de l'équipe » attend
 * la validation. « Continuer avec Google » (EVO-097) remplace le formulaire : l'inscription se termine après Google.
 * EVO-098 : l'étape « profil » demande aussi comment la personne utilise LinguaKlar (seule, avec son école, avec un
 * professeur ; professeur indépendant, qui crée ou rejoint son école) : l'intention d'école part avec la demande. Accord
 * facultatif à l'analyse de l'utilisation (décision du 16/12/2026), non coché, à l'envoi.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, BookOpenCheck, CalendarCheck2, Check, Clock3, GraduationCap, Headphones, Inbox, KeyRound, LogIn, Mail, MailCheck,
  MessageSquare, Presentation, Send, ShieldCheck, UserPlus, UsersRound,
} from 'lucide-react';
import { LanguageFlag, LanguagePicker, type PickerLanguage } from '../../components/LanguagePicker';
import { Callout, Steps } from '../../design/kit';
import { languageName, languages as staticLanguages } from '../../domain/languages';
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
import './account.css';

const stepTitles = ['Votre profil', 'Votre langue', 'Vos coordonnées', 'Vérification et envoi'] as const;
type Step = 0 | 1 | 2 | 3;

interface Draft {
  role: SignupRole | null;
  languageId: string | null;
  languages: string[];
  displayName: string;
  email: string;
  motivation: string;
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
  role: null, languageId: null, languages: [], displayName: '', email: '', motivation: '', link: '', terms: false, privacy: false, adult: false,
  analytics: false, school: emptySchoolDraft,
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

function fieldErrors(draft: Draft, step: Step, open: readonly string[]): Record<string, string> {
  const errors: Record<string, string> = {};
  if (step === 0 && !draft.role) errors.role = 'Choisissez votre profil.';
  if (step === 0) Object.assign(errors, schoolErrors(draft.role, draft.school));
  if (step === 1) {
    if (draft.role === 'learner' && (!draft.languageId || !open.includes(draft.languageId))) errors.language = 'Choisissez la langue que vous voulez apprendre.';
    if (draft.role === 'teacher' && draft.languages.length < 1) errors.language = 'Choisissez au moins une langue enseignée.';
    if (draft.role === 'teacher' && draft.languages.length > SIGNUP_LIMITS.teacherLanguagesMax) errors.language = `${SIGNUP_LIMITS.teacherLanguagesMax} langues au plus.`;
  }
  if (step === 2) {
    const name = draft.displayName.trim();
    if (name.length < SIGNUP_LIMITS.nameMin || name.length > SIGNUP_LIMITS.nameMax) errors.displayName = `Indiquez votre nom (${SIGNUP_LIMITS.nameMin} à ${SIGNUP_LIMITS.nameMax} caractères).`;
    if (!emailPattern.test(draft.email.trim()) || draft.email.trim().length > SIGNUP_LIMITS.emailMax) errors.email = 'Indiquez une adresse e-mail valide.';
    if (draft.role === 'teacher') {
      const length = draft.motivation.trim().length;
      if (length < SIGNUP_LIMITS.motivationMin) errors.motivation = `Présentez-vous en ${SIGNUP_LIMITS.motivationMin} caractères au moins.`;
      else if (length > SIGNUP_LIMITS.motivationMax) errors.motivation = `${SIGNUP_LIMITS.motivationMax} caractères au plus.`;
      if (draft.link.trim() && !linkPattern.test(draft.link.trim())) errors.link = 'Le lien doit commencer par https:// (300 caractères au plus).';
    }
  }
  if (step === 3) {
    if (!draft.terms) errors.terms = 'Acceptez les conditions d’utilisation pour continuer.';
    if (!draft.privacy) errors.privacy = 'Confirmez avoir lu la politique de confidentialité.';
    if (!draft.adult) errors.adult = `L’inscription est réservée aux personnes de ${SIGNUP_LIMITS.minimumAge} ans ou plus.`;
  }
  return errors;
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? <small className="acct-field-error" id={id}>{message}</small> : null;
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

function SignupWizard() {
  const { shown, open } = useSignupLanguages();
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
  const errors = fieldErrors(draft, step, open);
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
    if (step < 3) {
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
      ...(teacher
        ? { languages: draft.languages, motivation: draft.motivation.trim(), ...(draft.link.trim() ? { link: draft.link.trim() } : {}) }
        : { languageId: draft.languageId ?? undefined }),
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

  const describedBy = (key: string) => (visibleErrors[key] ? `signup-${key}-error` : undefined);
  const languagesText = teacher ? draft.languages.map(languageName).join(', ') : draft.languageId ? languageName(draft.languageId) : '—';
  const schoolLine = draft.role ? schoolRecap(draft.role, draft.school) : null;

  return (
    <AccessLayout wide pitch={signupPitch(draft.role, immediate)}>
      <form className="acc-form acct-signup" onSubmit={submit} noValidate aria-describedby="signup-progress">
        <AccessHead icon={<UserPlus size={24} aria-hidden="true" />} title="Créer un compte">
          {immediate
            ? 'Quelques informations, et votre espace s’ouvre dès votre adresse confirmée.'
            : 'Quelques informations, puis l’équipe valide votre demande avant d’ouvrir votre compte.'}
        </AccessHead>
        {step === 0 && googleSignInAvailable() && (
          <div className="acct-google">
            <GoogleButton signup onError={setFailure} onStart={() => setFailure('')} />
            <p className="acct-hint">Votre adresse est vérifiée par Google : vous choisirez ensuite votre profil et votre langue.</p>
            <OrSeparator />
          </div>
        )}
        <div className="acct-progress">
          <Steps total={4} current={step} done={step} label={`Étape ${step + 1} sur 4`} />
          <p id="signup-progress"><span>Étape {step + 1} sur 4</span>{stepTitles[step]}</p>
        </div>

        <div className="acct-step lc-enter" key={step}>
          <h2 ref={heading} tabIndex={-1} className="acct-step-title">
            {step === 0 ? 'Vous êtes…' : step === 1 ? (teacher ? 'Quelles langues enseignez-vous ?' : 'Quelle langue voulez-vous apprendre ?')
              : step === 2 ? 'Comment vous joindre ?' : 'Vérifiez et envoyez votre demande'}
          </h2>

          {step === 0 && (
            <fieldset className="acct-roles" aria-describedby={describedBy('role')}>
              <legend className="sr-only">Votre profil</legend>
              {([
                { value: 'learner', icon: <GraduationCap size={22} aria-hidden="true" />, title: 'J’apprends une langue', text: 'Un parcours personnalisé, à votre rythme, en autonomie.' },
                { value: 'teacher', icon: <Presentation size={22} aria-hidden="true" />, title: 'J’enseigne', text: 'Suivez vos élèves et construisez leurs parcours. Votre profil est vérifié par l’équipe.' },
              ] as const).map((option) => {
                const shut = roles !== null && !roles[option.value];
                return (
                  <label key={option.value} className={`acct-role${draft.role === option.value ? ' is-selected' : ''}${shut ? ' is-closed' : ''}`}>
                    <input type="radio" name="role" value={option.value} checked={draft.role === option.value} disabled={shut}
                      onChange={() => { setFailure(''); setDraft((current) => ({ ...current, role: option.value })); }} />
                    <span className="acct-role-icon">{option.icon}</span>
                    <span className="acct-role-text"><strong>{option.title}</strong><small>{shut ? 'Inscriptions fermées pour le moment.' : option.text}</small></span>
                    <span className="acct-role-check" aria-hidden="true"><Check size={14} /></span>
                  </label>
                );
              })}
              <FieldError id="signup-role-error" message={visibleErrors.role} />
              {!draft.role && <p className="acct-hint">Un professeur vous a invité ? Utilisez plutôt le lien reçu par e-mail.</p>}
            </fieldset>
          )}
          {step === 0 && draft.role && (
            <SchoolPathChoice role={draft.role} draft={draft.school} errors={visibleErrors}
              onChange={(change) => { setFailure(''); setDraft((current) => ({ ...current, school: change(current.school) })); }} />
          )}

          {step === 1 && (
            <div className="acct-languages">
              {teacher ? (
                <LanguagePicker multiple label="Langues enseignées" hideLabel languages={shown} selectable={open} value={draft.languages}
                  onChange={(ids) => update('languages', ids.slice(0, SIGNUP_LIMITS.teacherLanguagesMax))}
                  description={`Une langue au moins, ${SIGNUP_LIMITS.teacherLanguagesMax} au plus. Les langues « Bientôt » s’ouvriront plus tard.`} />
              ) : (
                <LanguagePicker label="Langue apprise" hideLabel languages={shown} selectable={open} value={draft.languageId}
                  onChange={(id) => update('languageId', id)} description="Les langues « Bientôt » s’ouvriront plus tard." />
              )}
              <FieldError id="signup-language-error" message={visibleErrors.language} />
            </div>
          )}

          {step === 2 && (
            <div className="acc-fields">
              <label>Nom affiché
                <input name="displayName" autoComplete="name" value={draft.displayName} maxLength={SIGNUP_LIMITS.nameMax} placeholder="Prénom Nom"
                  onChange={(event) => update('displayName', event.target.value)} aria-invalid={Boolean(visibleErrors.displayName)} aria-describedby={describedBy('displayName')} />
                <FieldError id="signup-displayName-error" message={visibleErrors.displayName} />
              </label>
              <label>Adresse e-mail
                <input name="email" type="email" autoComplete="email" inputMode="email" value={draft.email} maxLength={SIGNUP_LIMITS.emailMax}
                  placeholder="prenom.nom@exemple.fr" onChange={(event) => update('email', event.target.value)}
                  aria-invalid={Boolean(visibleErrors.email)} aria-describedby={describedBy('email')} />
                <FieldError id="signup-email-error" message={visibleErrors.email} />
              </label>
              {teacher && (
                <>
                  <label>Présentation
                    <textarea name="motivation" rows={5} value={draft.motivation} maxLength={SIGNUP_LIMITS.motivationMax}
                      placeholder="Votre parcours, les publics avec qui vous travaillez, ce que vous attendez de LinguaKlar…"
                      onChange={(event) => update('motivation', event.target.value)} aria-invalid={Boolean(visibleErrors.motivation)}
                      aria-describedby={`signup-motivation-count${visibleErrors.motivation ? ' signup-motivation-error' : ''}`} />
                    <span className="acct-counter" id="signup-motivation-count">
                      {draft.motivation.trim().length < SIGNUP_LIMITS.motivationMin
                        ? `Encore ${SIGNUP_LIMITS.motivationMin - draft.motivation.trim().length} caractères au moins`
                        : `${draft.motivation.trim().length} / ${SIGNUP_LIMITS.motivationMax}`}
                    </span>
                    <FieldError id="signup-motivation-error" message={visibleErrors.motivation} />
                  </label>
                  <label>Lien professionnel (facultatif)
                    <input name="link" type="url" inputMode="url" value={draft.link} maxLength={SIGNUP_LIMITS.linkMax} placeholder="https://"
                      onChange={(event) => update('link', event.target.value)} aria-invalid={Boolean(visibleErrors.link)} aria-describedby={describedBy('link')} />
                    <FieldError id="signup-link-error" message={visibleErrors.link} />
                  </label>
                </>
              )}
            </div>
          )}

          {step === 3 && (
            <>
              <dl className="acct-recap">
                <RecapRow label="Profil" value={teacher ? 'Professeur' : 'Élève'} onEdit={() => goTo(0)} />
                <RecapRow label={teacher ? 'Langues enseignées' : 'Langue apprise'} onEdit={() => goTo(1)} value={(
                  <span className="acct-flags">{(teacher ? draft.languages : draft.languageId ? [draft.languageId] : []).map((id) => (
                    <span key={id}><LanguageFlag languageId={id} />{languageName(id)}</span>
                  ))}</span>
                )} spoken={languagesText} />
                <RecapRow label="Nom affiché" value={draft.displayName.trim()} onEdit={() => goTo(2)} />
                <RecapRow label="Adresse e-mail" value={draft.email.trim().toLowerCase()} onEdit={() => goTo(2)} />
                {teacher && <RecapRow label="Présentation" value={<span className="acct-recap-quote">{draft.motivation.trim()}</span>} onEdit={() => goTo(2)} />}
                {teacher && draft.link.trim() && <RecapRow label="Lien" value={draft.link.trim()} onEdit={() => goTo(2)} />}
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
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy || (step === 3 && !captcha)}>
            {step < 3 ? <>Continuer <ArrowRight size={18} aria-hidden="true" /></>
              : busy ? <><span className="acct-spinner is-light" aria-hidden="true" /> Envoi…</> : <><Send size={18} aria-hidden="true" /> Envoyer ma demande</>}
          </button>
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

/** Case d'accord ; `hint` : précision lue avec la case (accord facultatif). */
export function Consent({ id, checked, onChange, error, hint, children }: {
  id: string; checked: boolean; onChange: (value: boolean) => void; error?: string; hint?: string; children: ReactNode;
}) {
  const described = [hint ? `signup-${id}-hint` : '', error ? `signup-${id}-error` : ''].filter(Boolean).join(' ');
  return (
    <div className={`acct-consent${error ? ' is-invalid' : ''}`}>
      <label>
        <input type="checkbox" name={id} checked={checked} onChange={(event) => onChange(event.target.checked)}
          aria-invalid={Boolean(error)} aria-describedby={described || undefined} />
        <span>{children}</span>
      </label>
      {hint && <small className="acct-consent-hint" id={`signup-${id}-hint`}>{hint}</small>}
      <FieldError id={`signup-${id}-error`} message={error} />
    </div>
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
