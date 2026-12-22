import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BookOpenCheck, GraduationCap, PencilLine, UserPlus, Users } from 'lucide-react';
import { LanguagePicker } from '../../components/LanguagePicker';
import { Card, Segmented, useToast } from '../../design/kit';
import { languages as staticLanguages } from '../../domain/languages';
import { parseProfile, requestApi, type ProfileV2 } from '../../integration/api';
import { publishedCodes, useLanguages } from '../../integration/languages';
import {
  gradingDelayLabels, gradingDelays, levelCodes, levelLabel,
  type CourseCreationMode, type GradingDelayHours, type LevelCode, type TeacherProfile, type TeacherProfileRequest,
} from '../../integration/v2';
import { ChoiceGrid } from '../journey';
import { DirectoryPreview } from '../directory/DirectoryPreview';
import { profileErrorText } from './profile-model';
import { qualificationSentence } from '../../integration/language-certificates';

/** Préférences d'enseignement modifiables à tout moment (mêmes champs que le questionnaire d'accueil du professeur). */
export interface TeachingDraft {
  languages: string[]; levels: LevelCode[]; maxLearners: number | null; gradingDelayHours: GradingDelayHours | null;
  acceptingNewStudents: boolean | null; courseCreationMode: CourseCreationMode | null;
}

export function teachingDraftOf(profile: TeacherProfile | null): TeachingDraft {
  return {
    languages: profile?.languages ?? [], levels: profile?.levels ?? [], maxLearners: profile?.maxLearners ?? null,
    gradingDelayHours: profile?.gradingDelayHours ?? null, acceptingNewStudents: profile?.acceptingNewStudents ?? null,
    courseCreationMode: profile?.courseCreationMode ?? null,
  };
}

const delayShort: Record<GradingDelayHours, string> = { 24: '24 h', 48: '48 h', 72: '3 jours', 168: '1 semaine' };
const learnerPresets = [5, 10, 20, 30];

/**
 * Carte « Enseignement » du professeur : langues et niveaux enseignés, disponibilité pour de nouveaux élèves, construction
 * des cours, nombre d'élèves envisagé et délai de correction. PUT /me/teacher-profile sans `bio` : la présentation, unique,
 * s'enregistre avec l'identité. Suivie de « Ma fiche dans l'annuaire » (EVO-023) : la fiche proposée aux élèves sans
 * professeur, relue après chaque enregistrement du profil, avec l'interrupteur « Apparaître dans la recherche des
 * élèves » (EVO-105).
 */
export function TeachingCard({ token, profile, draft, onDraft, onSaved }: {
  token: string; profile: ProfileV2; draft: TeachingDraft; onDraft: (draft: TeachingDraft) => void; onSaved: (profile: ProfileV2) => void;
}) {
  const toast = useToast();
  const learnersId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { languages: catalogue } = useLanguages(token);
  const saved = teachingDraftOf(profile.teacherProfile ?? null);
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const set = (change: Partial<TeachingDraft>) => onDraft({ ...draft, ...change });
  // Langues proposées : celles qui sont ouvertes, plus celles déjà choisies (les autres arrivent bientôt).
  const offered = (catalogue ?? staticLanguages).filter((language) => language.status === 'available' || draft.languages.includes(language.id));
  const readyLevels = catalogue ? publishedCodes(catalogue.filter((language) => draft.languages.includes(language.id))) : [];
  // Niveaux que le certificat permet d'enseigner (null tant que le professeur n'est pas certifié).
  const teachable = profile.teaching?.status === 'qualified' ? profile.teaching.teachableLevels : null;
  const beyond = teachable ? draft.levels.filter((level) => !teachable.includes(level)) : [];
  const problem = !draft.languages.length ? 'Choisissez au moins une langue.'
    : !draft.levels.length ? 'Choisissez au moins un niveau.'
    : beyond.length ? `${qualificationSentence(profile.teaching)} Retirez ${beyond.join(', ')} de vos niveaux.`
    : draft.acceptingNewStudents === null ? 'Indiquez si vous accueillez de nouveaux élèves.'
    : draft.courseCreationMode === null ? 'Indiquez qui construit vos cours.' : '';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !dirty) return;
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const body: TeacherProfileRequest = {
        languages: draft.languages, levels: draft.levels, maxLearners: draft.maxLearners, gradingDelayHours: draft.gradingDelayHours,
        acceptingNewStudents: draft.acceptingNewStudents as boolean, courseCreationMode: draft.courseCreationMode as CourseCreationMode,
      };
      const result = parseProfile(await requestApi('/me/teacher-profile', token, { method: 'PUT', body }));
      // Seules les préférences changent : le reste du profil (photo, présentation, adresse) est gardé tel quel.
      onSaved({ ...profile, teacherProfile: result.teacherProfile });
      onDraft(teachingDraftOf(result.teacherProfile));
      toast('Vos préférences d’enseignement sont enregistrées.');
    } catch (failure) {
      setError(profileErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  // Fiche d'annuaire relue quand le profil enregistré change (préférences, présentation, nom, photo, présence).
  const revision = JSON.stringify([profile.teacherProfile, profile.bio, profile.displayName, profile.photoUrl]);

  return (
    <>
    <Card title="Enseignement" icon={<GraduationCap size={18} />} className="pf-teaching"
      description="Vos réponses au questionnaire d’accueil, modifiables à tout moment.">
      <form className="pf-form" onSubmit={submit} noValidate>
        <LanguagePicker multiple label="Langues enseignées" languages={offered} value={draft.languages}
          description="Les autres langues arrivent bientôt sur LinguaKlar." onChange={(languages) => set({ languages })} />

        <ChoiceGrid<LevelCode> multiple legend="Niveaux enseignés" layout="tile" columns={3} shortcuts={false} className="pf-levels"
          value={draft.levels} onChange={(levels) => set({ levels })}
          options={levelCodes.map((level) => {
            // EVO-108 à EVO-111 : une fois certifié, seuls les niveaux inférieurs au certificat (un niveau déjà choisi au-delà
            // reste décochable).
            const beyond = Boolean(teachable && !teachable.includes(level));
            return {
              value: level, title: <span className="pf-level-code">{level}</span>, description: levelLabel(level).split(' · ')[1],
              tag: beyond ? 'Hors certificat' : catalogue ? readyLevels.includes(level) ? 'Parcours prêt' : 'Bientôt' : undefined,
              tagTone: beyond ? 'neutral' : readyLevels.includes(level) ? 'success' : 'neutral',
              disabled: beyond && !draft.levels.includes(level),
            };
          })} />
        <p className="pf-levels-hint">
          {teachable ? `${qualificationSentence(profile.teaching)} ` : 'Une fois votre certificat vérifié, vos niveaux se limitent à ceux qu’il permet d’enseigner. '}
          <Link to="/espace/profil?onglet=certificats">{teachable ? 'Voir mes certificats' : 'Déposer un certificat'}</Link>
        </p>

        <ChoiceGrid<'yes' | 'no'> legend="Nouveaux élèves" columns={2} shortcuts={false}
          value={draft.acceptingNewStudents === null ? null : draft.acceptingNewStudents ? 'yes' : 'no'}
          onChange={(value) => set({ acceptingNewStudents: value === 'yes' })}
          options={[
            { value: 'yes', title: 'J’accueille de nouveaux élèves', description: 'Votre fiche peut figurer dans l’annuaire des professeurs.', icon: <UserPlus /> },
            { value: 'no', title: 'J’ai déjà mes élèves', description: 'Vous invitez les élèves que vous suivez.', icon: <Users /> },
          ]} />

        <ChoiceGrid<CourseCreationMode> legend="Construction des cours" columns={2} shortcuts={false}
          value={draft.courseCreationMode} onChange={(courseCreationMode) => set({ courseCreationMode })}
          options={[
            { value: 'self', title: 'Je construis mes cours', description: 'Vous préparez le contenu et la progression.', icon: <PencilLine /> },
            { value: 'linguacap', title: 'LinguaKlar construit mes cours', description: 'Vous partez des cours préparés.', icon: <BookOpenCheck /> },
          ]} />

        <div className="pf-two">
          <div className="pf-field">
            <label htmlFor={learnersId}>Nombre d’élèves envisagé</label>
            <div className="pf-learners">
              <input id={learnersId} type="number" inputMode="numeric" min={1} max={500} value={draft.maxLearners ?? ''} placeholder="À préciser"
                onChange={(event) => {
                  const value = Math.round(Number(event.target.value));
                  set({ maxLearners: event.target.value === '' ? null : Math.min(500, Math.max(1, value || 1)) });
                }} />
              <div className="pf-chips" role="group" aria-label="Nombres suggérés">
                {learnerPresets.map((count) => (
                  <button key={count} type="button" className="kit-chip" aria-pressed={draft.maxLearners === count} onClick={() => set({ maxLearners: count })}>{count}</button>
                ))}
                <button type="button" className="kit-chip" aria-pressed={draft.maxLearners === null} onClick={() => set({ maxLearners: null })}>Je ne sais pas</button>
              </div>
            </div>
          </div>
          <div className="pf-field">
            <span className="pf-label" id={`${learnersId}-delay`}>Délai de correction</span>
            <Segmented<`${GradingDelayHours}`> label="Délai de correction" value={(draft.gradingDelayHours ? `${draft.gradingDelayHours}` : '') as `${GradingDelayHours}`}
              onChange={(value) => set({ gradingDelayHours: Number(value) as GradingDelayHours })}
              options={gradingDelays.map((delay) => ({ value: `${delay}` as `${GradingDelayHours}`, label: delayShort[delay] }))} />
            <small>{draft.gradingDelayHours ? `Vos élèves lisent : « Corrige ${gradingDelayLabels[draft.gradingDelayHours].toLowerCase()} ».` : 'Délai affiché à vos élèves sur votre carte.'}</small>
          </div>
        </div>

        {error && <p className="inline-message warning" role="alert">{error}</p>}
        <div className="pf-form-actions">
          {dirty && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { onDraft(saved); setError(''); }}>Annuler les modifications</button>}
          <button type="submit" className="btn btn-primary" disabled={!dirty || busy}>{busy ? 'Enregistrement…' : 'Enregistrer mes préférences'}</button>
        </div>
      </form>
    </Card>
    <DirectoryPreview token={token} revision={revision} control={<DirectoryListedSwitch token={token} profile={profile} onSaved={onSaved} />} />
    </>
  );
}

/**
 * « Apparaître dans la recherche des élèves » (EVO-105) : enregistré aussitôt (PUT /me/teacher-profile avec les
 * préférences déjà enregistrées) ; retirée, la fiche n'est plus proposée (raison `not_listed`), les élèves suivis restent.
 */
function DirectoryListedSwitch({ token, profile, onSaved }: { token: string; profile: ProfileV2; onSaved: (profile: ProfileV2) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saved = profile.teacherProfile ?? null;
  const savedListed = saved?.directoryListed !== false;
  // Affiché aussitôt, remis en place si l'enregistrement échoue.
  const [listed, setListed] = useState(savedListed);
  useEffect(() => { setListed(savedListed); }, [savedListed]);
  const ready = Boolean(saved && saved.languages.length && saved.levels.length && saved.acceptingNewStudents !== null && saved.courseCreationMode);

  async function change(next: boolean) {
    if (!saved || !ready || busy) return;
    setListed(next);
    setBusy(true);
    setError('');
    try {
      const body: TeacherProfileRequest = {
        languages: saved.languages, levels: saved.levels, maxLearners: saved.maxLearners, gradingDelayHours: saved.gradingDelayHours,
        acceptingNewStudents: saved.acceptingNewStudents as boolean, courseCreationMode: saved.courseCreationMode as CourseCreationMode, directoryListed: next,
      };
      const result = parseProfile(await requestApi('/me/teacher-profile', token, { method: 'PUT', body }));
      onSaved({ ...profile, teacherProfile: result.teacherProfile });
      toast(next ? 'Votre fiche peut de nouveau être proposée aux élèves.' : 'Votre fiche est retirée de la recherche des élèves.');
    } catch (failure) {
      setListed(!next);
      setError(profileErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dir-listed">
      <label className="dir-switch-row">
        <span className="dir-switch-text">
          <strong>Apparaître dans la recherche des élèves</strong>
          <small>{listed ? 'Les élèves sans professeur peuvent trouver votre fiche et vous demander un suivi.'
            : 'Votre fiche n’est plus proposée aux élèves ; ceux que vous suivez ne changent pas.'}</small>
        </span>
        <input type="checkbox" className="dir-switch" checked={listed} disabled={!ready || busy} onChange={(event) => void change(event.target.checked)} />
      </label>
      {!ready && <small className="dir-listed-hint">Enregistrez d’abord vos préférences d’enseignement.</small>}
      {error && <p className="inline-message warning" role="alert">{error}</p>}
    </div>
  );
}
