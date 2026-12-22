/*
 * Inscription terminée après une première connexion avec Google (EVO-097) : la session est reconnue (adresse vérifiée
 * par Google) mais n'a pas encore de compte LinguaKlar (`GET /me` : 403 SIGNUP_REQUIRED). La personne choisit son profil
 * et sa langue, indique son nom, confirme avoir 15 ans ou plus et accepte les textes ; `POST /signup/completion` crée le
 * compte, ouvert aussitôt avec l'accès immédiat (EVO-095), ou en attente de validation sinon.
 * EVO-098 : même choix de chemin que l'inscription par e-mail (seul, avec son école, avec un professeur ; professeur
 * indépendant, qui crée ou rejoint son école) et accord facultatif à l'analyse de l'utilisation.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, GraduationCap, LogOut, Mail, Presentation, Send, UserPlus } from 'lucide-react';
import { LanguagePicker } from '../../components/LanguagePicker';
import { Callout } from '../../design/kit';
import {
  completeSignup, failureStatus, linkPattern, readPublicSignupSettings, SIGNUP_LIMITS, type PublicSignupSettings, type SignupCompletion,
  type SignupRole,
} from '../../integration/account';
import { PRIVACY_VERSION, TERMS_VERSION } from '../legal/legal-texts';
import { AccessHead, AccessLayout } from '../access/access-layout';
import { ANALYTICS_HINT, Consent, FieldError, useSignupLanguages } from './SignupPage';
import { emptySchoolDraft, SchoolPathChoice, schoolErrors, schoolIntentOf, type SchoolDraft } from './SignupSchool';
import './account.css';

const closedRoleText: Record<SignupRole, string> = {
  learner: 'Les inscriptions des élèves sont fermées pour le moment.',
  teacher: 'Les inscriptions des professeurs sont fermées pour le moment.',
};

export function SignupCompletionPage({ token, email, suggestedName, onDone, onSignOut, signingOut }: {
  token: string; email: string; suggestedName: string; onDone: () => void; onSignOut: () => void; signingOut: boolean;
}) {
  const { shown, open } = useSignupLanguages();
  const [roles, setRoles] = useState<PublicSignupSettings | null>(null);
  const [role, setRole] = useState<SignupRole | null>(null);
  const [languageId, setLanguageId] = useState<string | null>(null);
  const [languages, setLanguages] = useState<string[]>([]);
  const [displayName, setDisplayName] = useState(suggestedName.slice(0, SIGNUP_LIMITS.nameMax));
  const [motivation, setMotivation] = useState('');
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
  const errors: Record<string, string> = {};
  if (!role) errors.role = 'Choisissez votre profil.';
  if (role === 'learner' && (!languageId || !open.includes(languageId))) errors.language = 'Choisissez la langue que vous voulez apprendre.';
  if (teacher && languages.length < 1) errors.language = 'Choisissez au moins une langue enseignée.';
  const name = displayName.trim();
  if (name.length < SIGNUP_LIMITS.nameMin || name.length > SIGNUP_LIMITS.nameMax) {
    errors.displayName = `Indiquez votre nom (${SIGNUP_LIMITS.nameMin} à ${SIGNUP_LIMITS.nameMax} caractères).`;
  }
  if (teacher) {
    const length = motivation.trim().length;
    if (length < SIGNUP_LIMITS.motivationMin) errors.motivation = `Présentez-vous en ${SIGNUP_LIMITS.motivationMin} caractères au moins.`;
    if (link.trim() && !linkPattern.test(link.trim())) errors.link = 'Le lien doit commencer par https:// (300 caractères au plus).';
  }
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
      ...(teacher
        ? { languages, motivation: motivation.trim(), ...(link.trim() ? { link: link.trim() } : {}) }
        : { languageId: languageId ?? undefined }),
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

  return (
    <AccessLayout wide>
      <form className="acc-form acct-signup" onSubmit={submit} noValidate>
        <AccessHead icon={<UserPlus size={24} aria-hidden="true" />} title="Terminez votre inscription">
          {roles?.immediateAccess === false
            ? 'Votre adresse est vérifiée par Google. Quelques informations, puis l’équipe valide votre demande avant d’ouvrir votre compte.'
            : 'Votre adresse est vérifiée par Google. Quelques informations, et votre espace s’ouvre aussitôt.'}
        </AccessHead>
        <p className="acct-sent-address"><Mail size={16} aria-hidden="true" /><span className="acct-wrap">{email}</span></p>

        <fieldset className="acct-roles" aria-describedby={visible.role ? 'signup-role-error' : undefined}>
          <legend className="acct-step-title">Vous êtes…</legend>
          {([
            { value: 'learner', icon: <GraduationCap size={22} aria-hidden="true" />, title: 'J’apprends une langue', text: 'Un parcours personnalisé, à votre rythme, en autonomie.' },
            { value: 'teacher', icon: <Presentation size={22} aria-hidden="true" />, title: 'J’enseigne', text: 'Suivez vos élèves et construisez leurs parcours. Votre profil est vérifié par l’équipe.' },
          ] as const).map((option) => {
            const shut = roles !== null && !roles[option.value];
            return (
              <label key={option.value} className={`acct-role${role === option.value ? ' is-selected' : ''}${shut ? ' is-closed' : ''}`}>
                <input type="radio" name="role" value={option.value} checked={role === option.value} disabled={shut}
                  onChange={() => { setFailure(''); setRole(option.value); }} />
                <span className="acct-role-icon">{option.icon}</span>
                <span className="acct-role-text"><strong>{option.title}</strong><small>{shut ? 'Inscriptions fermées pour le moment.' : option.text}</small></span>
                <span className="acct-role-check" aria-hidden="true"><Check size={14} /></span>
              </label>
            );
          })}
          <FieldError id="signup-role-error" message={visible.role} />
        </fieldset>
        {role && <SchoolPathChoice role={role} draft={school} errors={visible}
          onChange={(change) => { setFailure(''); setSchool((current) => change(current)); }} />}

        {role && (
          <div className="acct-languages">
            {teacher ? (
              <LanguagePicker multiple label="Langues enseignées" languages={shown} selectable={open} value={languages}
                onChange={(ids) => setLanguages(ids.slice(0, SIGNUP_LIMITS.teacherLanguagesMax))}
                description={`Une langue au moins, ${SIGNUP_LIMITS.teacherLanguagesMax} au plus. Les langues « Bientôt » s’ouvriront plus tard.`} />
            ) : (
              <LanguagePicker label="Langue apprise" languages={shown} selectable={open} value={languageId} onChange={setLanguageId}
                description="Les langues « Bientôt » s’ouvriront plus tard." />
            )}
            <FieldError id="signup-language-error" message={visible.language} />
          </div>
        )}

        <div className="acc-fields">
          <label>Nom affiché
            <input name="displayName" autoComplete="name" value={displayName} maxLength={SIGNUP_LIMITS.nameMax} placeholder="Prénom Nom"
              onChange={(event) => setDisplayName(event.target.value)} aria-invalid={Boolean(visible.displayName)}
              aria-describedby={visible.displayName ? 'signup-displayName-error' : undefined} />
            <FieldError id="signup-displayName-error" message={visible.displayName} />
          </label>
          {teacher && (
            <>
              <label>Présentation
                <textarea name="motivation" rows={5} value={motivation} maxLength={SIGNUP_LIMITS.motivationMax}
                  placeholder="Votre parcours, les publics avec qui vous travaillez, ce que vous attendez de LinguaKlar…"
                  onChange={(event) => setMotivation(event.target.value)} aria-invalid={Boolean(visible.motivation)}
                  aria-describedby={visible.motivation ? 'signup-motivation-error' : undefined} />
                <FieldError id="signup-motivation-error" message={visible.motivation} />
              </label>
              <label>Lien professionnel (facultatif)
                <input name="link" type="url" inputMode="url" value={link} maxLength={SIGNUP_LIMITS.linkMax} placeholder="https://"
                  onChange={(event) => setLink(event.target.value)} aria-invalid={Boolean(visible.link)}
                  aria-describedby={visible.link ? 'signup-link-error' : undefined} />
                <FieldError id="signup-link-error" message={visible.link} />
              </label>
            </>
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

        {failure && <div role="alert"><Callout tone="warning">{failure}</Callout></div>}
        <div className="acct-wizard-actions">
          <button type="button" className="btn btn-ghost" onClick={onSignOut} disabled={busy || signingOut}>
            <LogOut size={17} aria-hidden="true" /> {signingOut ? 'Déconnexion…' : 'Se déconnecter'}
          </button>
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
            {busy ? <><span className="acct-spinner is-light" aria-hidden="true" /> Inscription…</> : <><Send size={18} aria-hidden="true" /> Terminer mon inscription</>}
          </button>
        </div>
      </form>
    </AccessLayout>
  );
}
