/**
 * Création guidée d'une classe (EVO-120, plan §2.5), dans un panneau, en quatre étapes (composant `Steps` du kit) :
 * 1. critère (« Même objectif (niveau visé) » ou « Même niveau atteint (la classe suit le niveau) ») et niveau ;
 * 2. élèves proposés, cochés quand ils correspondent ; « Ajouter d'autres élèves » replié ;
 * 3. nom proposé (« B1 · objectif », « Niveau A2 »), description, co-professeurs (classe d'école) ;
 * 4. récapitulatif, puis « Créer la classe ».
 * La création est rejouable (clientId fixé à l'ouverture du panneau).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { Callout, Drawer, SkeletonCard, Steps, useToast } from '../../design/kit';
import { levelCodes, type LevelCode } from '../../integration/v2';
import {
  classLimits, classModeLabels, createClass, fetchCandidates, suggestedClassName,
  type ClassCandidate, type ClassCandidates, type ClassDetail, type ClassMode,
} from '../../integration/classes';
import { errorText, newClientId } from '../exchanges/common';
import { LevelTag } from './class-parts';

const modeHints: Record<ClassMode, string> = {
  target: 'Les élèves qui visent ce niveau. Le niveau de la classe reste celui que vous choisissez.',
  reached: 'Les élèves qui ont atteint ce niveau. La classe suit ensuite le niveau atteint par la majorité de ses élèves.',
};
const stepTitles = ['Critère de la classe', 'Élèves', 'Nom et professeurs', 'Vérifier et créer'];

function levelsText(candidate: ClassCandidate) {
  const parts = [candidate.currentLevel ? `en cours ${candidate.currentLevel}` : 'sans parcours en cours'];
  if (candidate.targetLevel) parts.push(`vise ${candidate.targetLevel}`);
  return parts.join(' · ');
}

export function ClassCreateWizard({ token, onClose, onCreated }: { token: string; onClose: () => void; onCreated: (clazz: ClassDetail) => void }) {
  const toast = useToast();
  const ids = { name: useId(), description: useId() };
  const clientId = useRef(newClientId()).current;
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<ClassMode>('target');
  const [level, setLevel] = useState<LevelCode>('A2');
  const [candidates, setCandidates] = useState<ClassCandidates | null>(null);
  const [loadError, setLoadError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [teachers, setTeachers] = useState<Set<string>>(new Set());
  const [name, setName] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Élèves proposés relus à chaque changement de critère ou de niveau ; ceux qui correspondent sont cochés.
  useEffect(() => {
    let active = true;
    setCandidates(null);
    setLoadError('');
    fetchCandidates(token, mode, level).then((found) => {
      if (!active) return;
      setCandidates(found);
      setSelected(new Set(found.learners.filter((item) => item.matches && item.classCount < classLimits.learnerClasses)
        .slice(0, classLimits.learners).map((item) => item.id)));
    }, (failure: unknown) => { if (active) setLoadError(errorText(failure)); });
    return () => { active = false; };
  }, [token, mode, level]);
  useEffect(() => { if (!nameEdited) setName(suggestedClassName(mode, level)); }, [mode, level, nameEdited]);

  const matching = useMemo(() => (candidates?.learners ?? []).filter((item) => item.matches), [candidates]);
  const others = useMemo(() => (candidates?.learners ?? []).filter((item) => !item.matches), [candidates]);
  const school = candidates?.scope.kind === 'school';
  const nameProblem = name.trim().length < classLimits.nameMin || name.trim().length > classLimits.nameMax
    ? 'Le nom compte de 2 à 60 caractères.' : '';
  const tooMany = selected.size > classLimits.learners;

  function toggle(set: Set<string>, value: string, update: (next: Set<string>) => void) {
    const next = new Set(set);
    if (next.has(value)) next.delete(value); else next.add(value);
    update(next);
  }

  async function create() {
    if (busy || nameProblem || tooMany) return;
    setBusy(true);
    setError('');
    try {
      const created = await createClass(token, {
        name, description, mode, levelCode: level, learnerIds: [...selected], teacherIds: [...teachers], clientId,
      });
      toast(`La classe « ${created.name} » est créée.`);
      onCreated(created);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const pick = (candidate: ClassCandidate) => {
    const full = candidate.classCount >= classLimits.learnerClasses && !selected.has(candidate.id);
    return (
      <li key={candidate.id}>
        <label className={`cl-pick${full ? ' is-disabled' : ''}`}>
          <input type="checkbox" checked={selected.has(candidate.id)} disabled={full}
            onChange={() => toggle(selected, candidate.id, setSelected)} aria-describedby={`${candidate.id}-levels`} />
          <span>
            <strong translate="no">{candidate.displayName}</strong>
            <small id={`${candidate.id}-levels`}>{levelsText(candidate)}{full ? ' · déjà dans 10 classes' : ''}</small>
          </span>
        </label>
      </li>
    );
  };

  const body = (() => {
    if (step === 0) {
      return (
        <>
          <fieldset className="cl-choices">
            <legend className="cl-step-title">Regrouper les élèves par…</legend>
            {(['target', 'reached'] as const).map((value) => (
              <label key={value} className="cl-choice">
                <input type="radio" name="class-mode" checked={mode === value} onChange={() => setMode(value)} />
                <strong>{classModeLabels[value]}</strong>
                <small>{modeHints[value]}</small>
              </label>
            ))}
          </fieldset>
          <div className="cl-form">
            <span className="cl-step-title" id="cl-level-label">Niveau</span>
            <div className="cl-levels" role="radiogroup" aria-labelledby="cl-level-label">
              {levelCodes.map((code) => (
                <button key={code} type="button" role="radio" aria-checked={level === code} className="kit-chip" onClick={() => setLevel(code)}>
                  {code}
                </button>
              ))}
            </div>
          </div>
        </>
      );
    }
    if (step === 1) {
      if (loadError) return <Callout tone="warning">{loadError}</Callout>;
      if (!candidates) return <SkeletonCard lines={4} label="Recherche des élèves…" />;
      return (
        <>
          <p className="cl-hint">
            {school ? 'Élèves de votre école' : 'Élèves que vous suivez'}{' '}
            {mode === 'reached' ? `qui ont atteint le niveau ${level}` : `qui visent le niveau ${level}`} : cochez ceux de la classe.
          </p>
          {matching.length ? (
            <ul className="cl-picks" aria-label="Élèves proposés">{matching.map(pick)}</ul>
          ) : (
            <Callout tone="info">Aucun élève ne correspond encore à ce critère : ajoutez-en d’autres ci-dessous, ou plus tard.</Callout>
          )}
          {others.length > 0 && (
            <details className="cl-more">
              <summary>Ajouter d’autres élèves ({others.length})</summary>
              <ul className="cl-picks" aria-label="Autres élèves">{others.map(pick)}</ul>
            </details>
          )}
          <p className="cl-hint" aria-live="polite">{selected.size} élève{selected.size > 1 ? 's' : ''} choisi{selected.size > 1 ? 's' : ''} (60 au plus).</p>
          {tooMany && <Callout tone="warning">Une classe accueille 60 élèves au plus.</Callout>}
        </>
      );
    }
    if (step === 2) {
      return (
        <div className="cl-form">
          <label htmlFor={ids.name}>Nom de la classe
            <input id={ids.name} value={name} maxLength={classLimits.nameMax} aria-invalid={Boolean(nameProblem)}
              onChange={(event) => { setName(event.target.value); setNameEdited(true); }} />
          </label>
          {nameProblem && <small className="res-error" role="alert">{nameProblem}</small>}
          <label htmlFor={ids.description}>Description (facultative)
            <textarea id={ids.description} rows={3} maxLength={classLimits.descriptionMax} value={description}
              onChange={(event) => setDescription(event.target.value)} placeholder="Groupe du mardi soir, préparation du certificat B1." />
          </label>
          <small className="cl-count">{description.length} / {classLimits.descriptionMax}</small>
          {school && (candidates?.teachers.length ?? 0) > 0 && (
            <fieldset className="cl-choices">
              <legend className="cl-step-title">Autres professeurs de la classe (facultatif)</legend>
              <ul className="cl-picks" aria-label="Professeurs de l’école">
                {candidates?.teachers.map((teacher) => (
                  <li key={teacher.id}>
                    <label className="cl-pick">
                      <input type="checkbox" checked={teachers.has(teacher.id)} disabled={!teachers.has(teacher.id) && teachers.size >= classLimits.teachers - 1}
                        onChange={() => toggle(teachers, teacher.id, setTeachers)} />
                      <span><strong translate="no">{teacher.displayName}</strong></span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
          {!school && <p className="cl-hint">Classe personnelle : vous en êtes le seul professeur.</p>}
        </div>
      );
    }
    return (
      <>
        <dl className="cl-recap">
          <div><dt>Nom</dt><dd translate="no">{name.trim()}</dd></div>
          <div><dt>Critère</dt><dd>{classModeLabels[mode]}</dd></div>
          <div><dt>Niveau</dt><dd><LevelTag level={level} /></dd></div>
          <div><dt>Élèves</dt><dd>{selected.size}</dd></div>
          {school && <div><dt>Co-professeurs</dt><dd>{teachers.size}</dd></div>}
          <div><dt>Appartient à</dt><dd>{school ? 'votre école' : 'vous (classe personnelle)'}</dd></div>
        </dl>
        <p className="cl-hint">Chaque élève ajouté est prévenu et retrouve la classe dans « Mes classes ».</p>
        {error && <div role="alert"><Callout tone="warning" title="Création impossible">{error}</Callout></div>}
      </>
    );
  })();

  const canContinue = step === 0 || (step === 1 && Boolean(candidates) && !tooMany) || (step === 2 && !nameProblem);
  const footer = (
    <div className="cl-wizard-foot">
      {step > 0
        ? <button type="button" className="btn btn-outline" onClick={() => setStep(step - 1)} disabled={busy}><ArrowLeft size={17} aria-hidden="true" /> Retour</button>
        : <button type="button" className="btn btn-outline" onClick={onClose}>Annuler</button>}
      {step < 3
        ? <button type="button" className="btn btn-primary" onClick={() => setStep(step + 1)} disabled={!canContinue}>Continuer <ArrowRight size={17} aria-hidden="true" /></button>
        : <button type="button" className="btn btn-primary" onClick={() => void create()} disabled={busy || Boolean(nameProblem) || tooMany}>
            <Check size={17} aria-hidden="true" /> {busy ? 'Création…' : 'Créer la classe'}
          </button>}
    </div>
  );

  return (
    <Drawer wide title="Créer une classe" description={`Étape ${step + 1} sur 4 · ${stepTitles[step]}`} onClose={onClose} footer={footer}>
      <div className="cl-wizard">
        <Steps total={4} current={step} done={step} label="Étapes de la création" />
        {body}
      </div>
    </Drawer>
  );
}
