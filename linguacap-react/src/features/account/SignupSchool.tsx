/*
 * Inscription · profil (EVO-098) : après « J'apprends une langue » ou « J'enseigne », la personne dit comment elle va
 * utiliser LinguaKlar, chaque choix expliqué par une phrase :
 * - élève : seul, à son rythme ; avec son école (recherche par nom ou code d'invitation) ; avec un professeur (lien
 *   d'invitation reçu, sinon l'annuaire « Professeurs » une fois le compte ouvert) ;
 * - professeur : en indépendant ; en créant son école (nom, description) ; en rejoignant son école (recherche par nom).
 * L'intention d'école (`school` : create, join ou code) part avec la demande d'inscription ou la fin d'une inscription
 * avec Google ; Identités la contrôle et l'applique à l'ouverture du compte. Partagé par SignupPage et SignupCompletion.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Building2, Check, GraduationCap, KeyRound, School, Search, UserRound, UsersRound } from 'lucide-react';
import { Callout, Segmented } from '../../design/kit';
import { schoolColorSwatches } from '../../design/palette';
import {
  findSchoolByCode, normalizeSchoolCode, SCHOOL_LIMITS, schoolCodeShape, schoolQuery, searchPublicSchools, type SchoolCard, type SchoolCodeView,
  type SchoolIntent,
} from '../../integration/public-schools';
import type { SignupRole } from '../../integration/account';
import './signup-school.css';

export type LearnerPath = 'solo' | 'school' | 'teacher';
export type TeacherPath = 'solo' | 'create' | 'join';

/** Choix de l'étape « profil » ; gardé par la page tant que l'inscription n'est pas envoyée. */
export interface SchoolDraft {
  learnerPath: LearnerPath;
  teacherPath: TeacherPath;
  /** Élève qui rejoint une école : par son nom ou par son code. */
  find: 'name' | 'code';
  /** École choisie dans la recherche (élève ou professeur qui rejoint). */
  chosen: Pick<SchoolCard, 'id' | 'name'> | null;
  code: string;
  /** Code vérifié (`GET /public/schools/code/{code}`) ou refusé, pour le code saisi à ce moment. */
  codeSchool: { code: string; school: SchoolCodeView } | null;
  codeError: { code: string; message: string } | null;
  /** Professeur qui crée son école. */
  name: string;
  description: string;
}

export const emptySchoolDraft: SchoolDraft = {
  learnerPath: 'solo', teacherPath: 'solo', find: 'name', chosen: null, code: '', codeSchool: null, codeError: null, name: '', description: '',
};

const learnerOptions: { value: LearnerPath; icon: ReactNode; title: string; text: string }[] = [
  { value: 'solo', icon: <UserRound size={20} aria-hidden="true" />, title: 'Seul, à mon rythme',
    text: 'Un parcours personnalisé, en autonomie. Vous pourrez rejoindre une école ou choisir un professeur plus tard.' },
  { value: 'school', icon: <School size={20} aria-hidden="true" />, title: 'Avec mon école',
    text: 'Votre établissement utilise LinguaKlar : trouvez-le par son nom, ou saisissez le code donné par votre professeur.' },
  { value: 'teacher', icon: <GraduationCap size={20} aria-hidden="true" />, title: 'Avec un professeur',
    text: 'Un professeur vous suit, corrige vos travaux et ajuste votre parcours.' },
];
const teacherOptions: { value: TeacherPath; icon: ReactNode; title: string; text: string }[] = [
  { value: 'solo', icon: <UserRound size={20} aria-hidden="true" />, title: 'En indépendant',
    text: 'Vous suivez vos propres élèves et construisez leurs parcours.' },
  { value: 'create', icon: <Building2 size={20} aria-hidden="true" />, title: 'Je crée mon école',
    text: 'Vous en devenez le professeur principal : vous accueillez vos collègues et vos élèves, sur demande ou par un code.' },
  { value: 'join', icon: <UsersRound size={20} aria-hidden="true" />, title: 'Je rejoins mon école',
    text: 'Votre établissement est déjà sur LinguaKlar : son professeur principal accepte votre demande.' },
];

const codeOf = (draft: SchoolDraft) => normalizeSchoolCode(draft.code);
const verifiedCode = (draft: SchoolDraft) => (draft.codeSchool && draft.codeSchool.code === codeOf(draft) ? draft.codeSchool.school : null);

/** Erreurs de l'étape « profil » pour le chemin choisi (clés : school, schoolName, schoolDescription). */
export function schoolErrors(role: SignupRole | null, draft: SchoolDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  if (role === 'learner' && draft.learnerPath === 'school') {
    if (draft.find === 'name') {
      if (!draft.chosen) errors.school = 'Choisissez votre école dans la liste.';
    } else {
      const code = codeOf(draft);
      if (!code) errors.school = 'Saisissez le code donné par votre école.';
      else if (!schoolCodeShape.test(code)) errors.school = 'Le code d’une école compte 8 lettres et chiffres.';
      else if (draft.codeError && draft.codeError.code === code) errors.school = draft.codeError.message;
      else if (!verifiedCode(draft)) errors.school = 'Vérification du code en cours : patientez un instant.';
    }
  }
  if (role === 'teacher' && draft.teacherPath === 'join' && !draft.chosen) errors.school = 'Choisissez votre école dans la liste.';
  if (role === 'teacher' && draft.teacherPath === 'create') {
    const length = [...schoolQuery(draft.name)].length;
    if (length < SCHOOL_LIMITS.nameMin || length > SCHOOL_LIMITS.nameMax) errors.schoolName = 'Indiquez le nom de votre école (3 à 80 caractères).';
    if ([...draft.description.trim()].length > SCHOOL_LIMITS.descriptionMax) errors.schoolDescription = 'La description tient en 1000 caractères au plus.';
  }
  return errors;
}

/** Intention envoyée avec l'inscription, ou rien (seul, avec un professeur, en indépendant). */
export function schoolIntentOf(role: SignupRole, draft: SchoolDraft): SchoolIntent | undefined {
  if (role === 'learner' && draft.learnerPath === 'school') {
    if (draft.find === 'code') return { action: 'code', code: codeOf(draft) };
    return draft.chosen ? { action: 'join', schoolId: draft.chosen.id } : undefined;
  }
  if (role === 'teacher' && draft.teacherPath === 'join') return draft.chosen ? { action: 'join', schoolId: draft.chosen.id } : undefined;
  if (role === 'teacher' && draft.teacherPath === 'create') {
    const description = draft.description.trim();
    return { action: 'create', name: schoolQuery(draft.name), ...(description ? { description } : {}) };
  }
  return undefined;
}

/** Ligne du récapitulatif pour le chemin choisi, ou null (seul, en indépendant). */
export function schoolRecap(role: SignupRole, draft: SchoolDraft): { label: string; value: string } | null {
  if (role === 'learner') {
    if (draft.learnerPath === 'teacher') return { label: 'Professeur', value: 'À choisir dans l’annuaire une fois votre compte ouvert' };
    if (draft.learnerPath !== 'school') return null;
    const coded = verifiedCode(draft);
    if (draft.find === 'code') return { label: 'École', value: coded ? `${coded.name}, par son code d’invitation` : 'Par son code d’invitation' };
    return { label: 'École', value: draft.chosen ? `Demande pour rejoindre ${draft.chosen.name}` : '—' };
  }
  if (draft.teacherPath === 'create') return { label: 'École', value: `Création de ${schoolQuery(draft.name)}, dont vous serez le principal` };
  if (draft.teacherPath === 'join') return { label: 'École', value: draft.chosen ? `Demande pour rejoindre ${draft.chosen.name}` : '—' };
  return null;
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? <small className="acct-field-error" id={id}>{message}</small> : null;
}

/**
 * Choix du chemin après le rôle, et ce qu'il demande (école à trouver, code, école à créer). `onChange` reçoit une
 * fonction de mise à jour : les vérifications en cours (recherche, code) s'appliquent au brouillon le plus récent.
 */
export function SchoolPathChoice({ role, draft, onChange, errors }: {
  role: SignupRole; draft: SchoolDraft; onChange: (update: (draft: SchoolDraft) => SchoolDraft) => void; errors: Record<string, string>;
}) {
  const learner = role === 'learner';
  const options = learner ? learnerOptions : teacherOptions;
  const path = learner ? draft.learnerPath : draft.teacherPath;
  const choose = (value: LearnerPath | TeacherPath) => onChange((current) => (learner
    ? { ...current, learnerPath: value as LearnerPath } : { ...current, teacherPath: value as TeacherPath }));
  return (
    <div className="ss-path">
      <fieldset className="ss-options">
        <legend className="ss-legend">{learner ? 'Comment allez-vous apprendre ?' : 'Comment allez-vous enseigner ?'}</legend>
        {options.map((option) => (
          <label key={option.value} className={`ss-option${path === option.value ? ' is-selected' : ''}`}>
            <input type="radio" name={`signup-path-${role}`} value={option.value} checked={path === option.value} onChange={() => choose(option.value)} />
            <span className="ss-option-icon">{option.icon}</span>
            <span className="ss-option-text"><strong>{option.title}</strong><small>{option.text}</small></span>
            <span className="acct-role-check" aria-hidden="true"><Check size={14} /></span>
          </label>
        ))}
      </fieldset>
      {learner && draft.learnerPath === 'school' && <SchoolFinder draft={draft} onChange={onChange} allowCode error={errors.school} />}
      {learner && draft.learnerPath === 'teacher' && (
        <Callout tone="info" title="Un professeur vous a invité ?">
          Ouvrez plutôt le lien reçu par e-mail : votre compte sera relié à votre professeur. Sinon, continuez : une fois votre compte
          ouvert, choisissez votre professeur dans « Professeurs » et envoyez-lui une demande de suivi.
        </Callout>
      )}
      {!learner && draft.teacherPath === 'join' && <SchoolFinder draft={draft} onChange={onChange} allowCode={false} error={errors.school} />}
      {!learner && draft.teacherPath === 'create' && <CreateSchoolFields draft={draft} onChange={onChange} errors={errors} />}
    </div>
  );
}

const plural = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`);

/** Recherche par nom (et, pour un élève, par code) ; la liste des résultats est un groupe de boutons radio. */
function SchoolFinder({ draft, onChange, allowCode, error }: {
  draft: SchoolDraft; onChange: (update: (draft: SchoolDraft) => SchoolDraft) => void; allowCode: boolean; error?: string;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SchoolCard[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [failure, setFailure] = useState('');
  const latest = useRef(0);
  const byCode = allowCode && draft.find === 'code';
  const q = schoolQuery(query);

  // Recherche après une courte pause de frappe ; seule la réponse à la dernière saisie est gardée.
  useEffect(() => {
    if (byCode || q.length < SCHOOL_LIMITS.queryMin) { setResults(null); setSearching(false); setFailure(''); return; }
    const ticket = ++latest.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchPublicSchools(q).then(
        (found) => { if (ticket === latest.current) { setResults(found); setFailure(''); setSearching(false); } },
        (problem: unknown) => {
          if (ticket !== latest.current) return;
          setResults(null);
          setFailure(problem instanceof Error && problem.message ? problem.message : 'La recherche n’a pas abouti. Réessayez.');
          setSearching(false);
        },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [q, byCode]);

  const errorId = error ? 'signup-school-error' : undefined;
  return (
    <div className="ss-finder">
      {allowCode && (
        <Segmented<'name' | 'code'> label="Trouver votre école" value={draft.find}
          onChange={(find) => onChange((current) => ({ ...current, find }))}
          options={[{ value: 'name', label: 'Par son nom' }, { value: 'code', label: 'Avec un code' }]} />
      )}
      {byCode ? <CodeField draft={draft} onChange={onChange} errorId={errorId} /> : (
        <>
          <label className="ss-search">Nom de votre école
            <span className="ss-search-field">
              <Search size={17} aria-hidden="true" />
              <input type="search" name="schoolSearch" autoComplete="off" value={query} maxLength={SCHOOL_LIMITS.queryMax}
                placeholder="Par exemple : École des Tilleuls" onChange={(event) => setQuery(event.target.value)}
                aria-describedby={['signup-school-search-status', errorId].filter(Boolean).join(' ')} aria-invalid={Boolean(error)} />
            </span>
          </label>
          {draft.chosen && (
            <p className="ss-chosen" role="status"><Check size={16} aria-hidden="true" />
              <span>{`École choisie : ${draft.chosen.name}`}</span></p>
          )}
          <p className="acct-hint" id="signup-school-search-status" role="status">
            {q.length < SCHOOL_LIMITS.queryMin ? 'Saisissez au moins 2 lettres du nom de votre école.'
              : searching ? 'Recherche…'
              : failure ? '' : results && results.length === 0
                ? (allowCode ? 'Aucune école trouvée sous ce nom. Vérifiez l’orthographe, ou demandez son code à votre professeur.'
                  : 'Aucune école trouvée sous ce nom. Vérifiez l’orthographe, ou créez la vôtre.')
                : results ? plural(results.length, 'école trouvée', 'écoles trouvées') : ''}
          </p>
          {failure && <p className="inline-message warning" role="alert">{failure}</p>}
          {results && results.length > 0 && (
            <fieldset className="ss-results">
              <legend className="sr-only">Écoles trouvées</legend>
              {results.map((school) => {
                const selected = draft.chosen?.id === school.id;
                return (
                  <label key={school.id} className={`ss-school${selected ? ' is-selected' : ''}`}>
                    <input type="radio" name="signup-school" value={school.id} checked={selected}
                      onChange={() => onChange((current) => ({ ...current, chosen: { id: school.id, name: school.name } }))} />
                    <span className="ss-school-mark" style={{ background: schoolColorSwatches[school.color] }} aria-hidden="true">
                      {school.logoUrl ? <img src={school.logoUrl} alt="" /> : school.name.trim().charAt(0).toUpperCase()}
                    </span>
                    <span className="ss-school-text">
                      <strong translate="no">{school.name}</strong>
                      {school.description && <small className="ss-school-description" translate="no">{school.description}</small>}
                      <small>{plural(school.teacherCount, 'professeur', 'professeurs')} · {plural(school.learnerCount, 'élève', 'élèves')}</small>
                    </span>
                    <span className="acct-role-check" aria-hidden="true"><Check size={14} /></span>
                  </label>
                );
              })}
            </fieldset>
          )}
        </>
      )}
      <FieldError id="signup-school-error" message={error} />
    </div>
  );
}

/** Code d'invitation : vérifié dès ses 8 caractères saisis, ou par « Vérifier le code ». */
function CodeField({ draft, onChange, errorId }: {
  draft: SchoolDraft; onChange: (update: (draft: SchoolDraft) => SchoolDraft) => void; errorId?: string;
}) {
  const [checking, setChecking] = useState(false);
  const code = codeOf(draft);
  const verified = verifiedCode(draft);
  const refused = draft.codeError && draft.codeError.code === code ? draft.codeError.message : '';

  async function verify(value: string) {
    if (!schoolCodeShape.test(value)) return;
    setChecking(true);
    try {
      const school = await findSchoolByCode(value);
      onChange((current) => ({ ...current, codeSchool: { code: value, school }, codeError: null }));
    } catch (problem) {
      const message = problem instanceof Error && problem.message ? problem.message : 'Le code n’a pas pu être vérifié. Réessayez.';
      onChange((current) => ({ ...current, codeError: { code: value, message } }));
    } finally {
      setChecking(false);
    }
  }

  // Vérification automatique d'un code complet, une fois par code saisi.
  useEffect(() => {
    if (!schoolCodeShape.test(code) || verified || refused) return;
    const timer = window.setTimeout(() => void verify(code), 250);
    return () => window.clearTimeout(timer);
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="ss-code">
      <div className="ss-code-row">
        <label>Code de votre école
          <input name="schoolCode" value={draft.code} maxLength={12} autoComplete="off" autoCapitalize="characters" spellCheck={false}
            placeholder="8 lettres et chiffres" className="ss-code-input" aria-invalid={Boolean(errorId)} aria-describedby={errorId}
            onChange={(event) => { const value = event.target.value; onChange((current) => ({ ...current, code: value })); }} />
        </label>
        <button type="button" className="btn btn-outline" onClick={() => void verify(code)} disabled={checking || !schoolCodeShape.test(code)}>
          <KeyRound size={16} aria-hidden="true" /> {checking ? 'Vérification…' : 'Vérifier le code'}
        </button>
      </div>
      {verified
        ? <p className="ss-chosen" role="status"><Check size={16} aria-hidden="true" /><span>{`Vous rejoindrez ${verified.name} dès l’ouverture de votre compte.`}</span></p>
        : <p className="acct-hint">Le code vous est donné par votre professeur ou votre établissement. Votre professeur principal devient votre référent.</p>}
    </div>
  );
}

/** Professeur qui crée son école : nom (3 à 80 caractères, unique) et description facultative. */
function CreateSchoolFields({ draft, onChange, errors }: {
  draft: SchoolDraft; onChange: (update: (draft: SchoolDraft) => SchoolDraft) => void; errors: Record<string, string>;
}) {
  const length = [...draft.description.trim()].length;
  return (
    <div className="acc-fields ss-create">
      <label>Nom de l’école
        <input name="schoolName" value={draft.name} maxLength={SCHOOL_LIMITS.nameMax} autoComplete="organization" placeholder="Par exemple : École des Tilleuls"
          onChange={(event) => { const value = event.target.value; onChange((current) => ({ ...current, name: value })); }}
          aria-invalid={Boolean(errors.schoolName)} aria-describedby={errors.schoolName ? 'signup-schoolName-error' : undefined} />
        <FieldError id="signup-schoolName-error" message={errors.schoolName} />
      </label>
      <label>Description de l’école (facultatif)
        <textarea name="schoolDescription" rows={3} value={draft.description} maxLength={SCHOOL_LIMITS.descriptionMax}
          placeholder="Votre établissement, vos classes, ce que vos élèves y trouvent…"
          onChange={(event) => { const value = event.target.value; onChange((current) => ({ ...current, description: value })); }}
          aria-invalid={Boolean(errors.schoolDescription)}
          aria-describedby={`signup-schoolDescription-count${errors.schoolDescription ? ' signup-schoolDescription-error' : ''}`} />
        <span className="acct-counter" id="signup-schoolDescription-count">{`${length} / ${SCHOOL_LIMITS.descriptionMax}`}</span>
        <FieldError id="signup-schoolDescription-error" message={errors.schoolDescription} />
      </label>
      <p className="acct-hint">Vous choisirez ensuite sa couleur, qui accepte les élèves et son code d’invitation, dans « Mon école ».</p>
    </div>
  );
}
