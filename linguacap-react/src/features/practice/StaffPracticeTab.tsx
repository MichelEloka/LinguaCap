/**
 * Fiche élève du professeur (et du correcteur, de l'administration), onglet « Entraînement » : progression par type,
 * résultats des modèles de certification, dernières séries faites, propositions envoyées et leur suite ; action
 * « Proposer une série » (type, série, mot facultatif). Lectures : GET /learning/practice et
 * /learning/practice-recommendations avec `learnerId`.
 * EVO-018 et EVO-020 : tentatives d'examens blancs du niveau consulté (résultat selon la règle du format), action
 * « Proposer un examen blanc » (sujet publié du niveau, nom exact de son format, mot facultatif ; même POST
 * /learning/practice-recommendations, `activityId` = clé du sujet « b1-m3 » ou « b1-c1 ») et réglage « Productions
 * d’entraînement en auto-évaluation » (GET et PUT /assessments/grading-settings/{learnerId}, décision Q8).
 */
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Award, CheckCircle2, ClipboardCheck, Dumbbell, Flag, History, PenLine, Send, Target, Timer, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, StatCard } from '../../components/ui';
import { Card, Drawer, ListItem, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  practiceLimits, resultPercent, sectionLabels, type PracticeOverview, type PracticeRecommendation, type PracticeSkill,
} from '../../integration/practice';
import type { LevelCode } from '../../integration/v2';
import {
  formatChip, isMockKey, ruleShort, statusLabels, type GradingSettings, type MockAttemptSummary, type MockExamList, type MockResult, type MockSubject,
} from '../../integration/blancs';
import { EmptyScene } from '../pilot/learner-common';
import { blockShort, inOrder, MockMention, mockSectionNames, SectionPills, skillsDiffer, useMockList } from './mock-common';
import { bucketOf, errorText, minutesText, orderedSkills, PracticeError, plural, SeriesState, SkillTile, usePractice } from './practice-common';
import '../pilot/learner-dashboard.css';
import { useLiveTick } from '../../integration/live';

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });

function ProposeDrawer({ overview, learnerId, learnerName, proposals, token, onClose, onDone }: {
  overview: PracticeOverview; learnerId: string; learnerName: string; proposals: PracticeRecommendation[]; token: string; onClose: () => void; onDone: () => void;
}) {
  const toast = useToast();
  const formId = useId();
  const skills = orderedSkills(overview);
  const pending = new Set(proposals.filter((item) => !item.dismissedAt).map((item) => item.activityId));
  const firstOpen = (skill: PracticeSkill | undefined) => skills.find((view) => view.skill === skill)?.series
    .find((series) => !pending.has(series.activityId) && bucketOf(series) !== 'done')?.activityId ?? '';
  const weakest = [...skills].filter((view) => view.averagePercent !== null).sort((a, b) => (a.averagePercent ?? 0) - (b.averagePercent ?? 0))[0]?.skill ?? skills[0]?.skill;
  const [skill, setSkill] = useState<PracticeSkill | undefined>(weakest);
  const [activityId, setActivityId] = useState(() => firstOpen(weakest));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const view = skills.find((item) => item.skill === skill);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activityId || !overview.level) { setError('Choisissez une série à proposer.'); return; }
    setBusy(true);
    setError('');
    try {
      await requestApi<PracticeRecommendation>('/learning/practice-recommendations', token, {
        method: 'POST', body: { learnerId, levelCode: overview.level, activityId, note: note.trim() },
      });
      toast(`Série proposée à ${learnerName}.`);
      onDone();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <Drawer title="Proposer une série" description={`À ${learnerName}, niveau ${overview.level} : elle apparaîtra dans ses recommandations.`} onClose={onClose}
      footer={<div className="xs-drawer-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="submit" form={formId} className="btn btn-primary" disabled={busy || !activityId}><Send size={16} aria-hidden="true" /> {busy ? 'Envoi…' : 'Proposer'}</button>
      </div>}>
      <form id={formId} className="xs-propose" onSubmit={submit}>
        <label>Type d’exercices
          <select value={skill ?? ''} onChange={(event) => { const next = event.target.value as PracticeSkill; setSkill(next); setActivityId(firstOpen(next)); }}>
            {skills.map((item) => <option key={item.skill} value={item.skill}>{item.label}{item.averagePercent !== null ? ` · moyenne ${item.averagePercent} %` : ''}</option>)}
          </select>
        </label>
        <label>Série
          <select value={activityId} onChange={(event) => setActivityId(event.target.value)} required>
            <option value="" disabled>Choisir une série</option>
            {view?.series.map((series, index) => {
              const state = pending.has(series.activityId) ? ' · déjà proposée' : series.toReview ? ' · à revoir'
                : series.lastResult ? ` · faite (${series.lastResult.correct}/${series.lastResult.total})` : '';
              return <option key={series.activityId} value={series.activityId} disabled={pending.has(series.activityId)}>{index + 1}. {series.title}{state}</option>;
            })}
          </select>
        </label>
        <label>Un mot pour l’élève (facultatif)
          <textarea rows={3} maxLength={practiceLimits.noteChars} value={note} onChange={(event) => setNote(event.target.value)}
            placeholder="Par exemple : pour revoir les subordonnées avant notre prochaine séance." />
          <small className="xs-propose-note">{note.length}/{practiceLimits.noteChars}</small>
        </label>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
      </form>
    </Drawer>
  );
}

/** Une tentative du sujet a été remise (ou corrigée) après la proposition : l'examen blanc proposé est passé. */
const passedSince = (subject: MockSubject | undefined, since: string) => Boolean(subject?.attempts.some((attempt) =>
  (attempt.status === 'submitted' || attempt.status === 'graded') && attempt.submittedAt && Date.parse(attempt.submittedAt) > Date.parse(since)));

/** Sujet proposé hors du niveau consulté : « Examen blanc B1 · sujet 3 », « Examen blanc B1 · modèle 1 ». */
function mockKeyLabel(key: string) {
  const [level = '', code = ''] = key.split('-');
  return `Examen blanc ${level.toUpperCase()} · ${code.startsWith('c') ? 'modèle' : 'sujet'} ${code.slice(1)}`;
}

/** « 2 séries proposées · 1 examen blanc proposé » : séries et sujets d'examen blanc comptés à part. */
function proposalsText(proposals: { activityId: string }[]) {
  const mocks = proposals.filter((item) => isMockKey(item.activityId)).length;
  const series = proposals.length - mocks;
  const parts = [series ? plural(series, 'série proposée', 'séries proposées') : '', mocks ? plural(mocks, 'examen blanc proposé', 'examens blancs proposés') : ''];
  return parts.filter(Boolean).join(' · ') || 'Aucune proposition pour l’instant';
}

/**
 * « Proposer un examen blanc » : un sujet publié du niveau consulté, rangé sous le nom exact de son format (décision Q6 :
 * texte seul, sans logo, mention « Sujet original LinguaKlar » et non-affiliation), mot facultatif ; même route que les
 * séries, `activityId` = clé du sujet. Un sujet déjà proposé (proposition ouverte) n'est pas proposé deux fois.
 */
function ProposeMockDrawer({ list, level, learnerId, learnerName, proposals, token, onClose, onDone }: {
  list: MockExamList; level: LevelCode; learnerId: string; learnerName: string; proposals: PracticeRecommendation[]; token: string;
  onClose: () => void; onDone: () => void;
}) {
  const toast = useToast();
  const formId = useId();
  const subjects = list.formats.flatMap((group) => group.subjects);
  // Rangement par format exact (« Format de type telc Deutsch B1 »), modèles LinguaKlar en dernier comme dans la liste.
  const groups = [...subjects.reduce((map, subject) => map.set(subject.format.label, [...(map.get(subject.format.label) ?? []), subject]),
    new Map<string, MockSubject[]>())];
  const pending = new Set(proposals.filter((item) => !item.dismissedAt).map((item) => item.activityId));
  const passed = (subject: MockSubject) => subject.attempts.find((attempt) => attempt.status === 'graded' || attempt.status === 'submitted');
  const initial = subjects.find((subject) => !pending.has(subject.key) && !passed(subject)) ?? subjects.find((subject) => !pending.has(subject.key));
  const [key, setKey] = useState(initial?.key ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const subject = subjects.find((item) => item.key === key);
  const speaking = subject?.sections.find((section) => section.section === 'sprechen');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!subject) { setError('Choisissez un sujet à proposer.'); return; }
    setBusy(true);
    setError('');
    try {
      await requestApi<PracticeRecommendation>('/learning/practice-recommendations', token, {
        method: 'POST', body: { learnerId, levelCode: level, activityId: subject.key, note: note.trim() },
      });
      toast(`Examen blanc proposé à ${learnerName}.`);
      onDone();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  const stateOf = (item: MockSubject) => {
    if (pending.has(item.key)) return ' · déjà proposé';
    if (list.open?.subjectKey === item.key) return ' · en cours';
    const last = passed(item);
    return last?.submittedAt ? ` · passé le ${dateFormat.format(new Date(last.submittedAt))}${last.result ? ` (${last.result.percent} %)` : ''}` : '';
  };

  return (
    <Drawer title="Proposer un examen blanc" description={`À ${learnerName}, niveau ${level} : le sujet apparaîtra dans ses recommandations, avec un lien vers sa présentation.`}
      onClose={onClose}
      footer={<div className="xs-drawer-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="submit" form={formId} className="btn btn-primary" disabled={busy || !subject}><Send size={16} aria-hidden="true" /> {busy ? 'Envoi…' : 'Proposer'}</button>
      </div>}>
      <form id={formId} className="xs-propose" onSubmit={submit}>
        <label>Sujet
          <select value={key} onChange={(event) => setKey(event.target.value)} required>
            <option value="" disabled>Choisir un sujet</option>
            {groups.map(([label, items]) => (
              <optgroup key={label} label={label}>
                {items.map((item) => (
                  <option key={item.key} value={item.key} disabled={pending.has(item.key)}>{item.title} · {minutesText(item.totalMinutes)}{stateOf(item)}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        {subject && (
          <div key={subject.key} className="mk-propose-subject lc-enter" aria-live="polite">
            <span className="mk-propose-head"><span className="mk-chip">{formatChip(subject.format, level)}</span><strong>{subject.format.label}</strong></span>
            <small><Timer size={13} aria-hidden="true" /> {minutesText(subject.totalMinutes)} · {ruleShort(subject.format, subject.sections)}
              {speaking?.preparationMinutes ? ` · préparation orale ${speaking.preparationMinutes} min` : ''}</small>
            <SectionPills sections={subject.sections} order={subject.format.order} />
            <MockMention format={subject.format} />
          </div>
        )}
        <label>Un mot pour l’élève (facultatif)
          <textarea rows={3} maxLength={practiceLimits.noteChars} value={note} onChange={(event) => setNote(event.target.value)}
            placeholder="Par exemple : en conditions réelles, une semaine avant votre session." />
          <small className="xs-propose-note">{note.length}/{practiceLimits.noteChars}</small>
        </label>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
      </form>
    </Drawer>
  );
}

/** Chiffres d'une tentative selon la règle du format : blocs (telc), épreuves (Goethe, ÖSD) ou total. */
function attemptScores(result: MockResult, subject: MockSubject) {
  const state = (passed: boolean | null, pending?: boolean) => (pending ? 'is-pending' : passed === false ? 'is-low' : passed ? 'is-pass' : '');
  if (result.rule === 'blocks' && result.blocks?.length) {
    return result.blocks.map((block) => ({ key: block.id, label: `${blockShort(block.label)} ${block.pending ? 'en attente' : `${block.percent} %`}`, tone: state(block.passed, block.pending) }));
  }
  if (result.rule === 'global') {
    const pending = result.sections.some((section) => section.pending);
    return [{ key: 'total', label: `Total ${pending ? 'en attente' : `${result.percent} %`}`, tone: state(result.passed, pending) }];
  }
  return inOrder(result.sections, subject.format.order).map((section) => ({
    key: section.section, label: `${mockSectionNames[section.section].de} ${section.pending ? 'en attente' : `${section.percent} %`}`, tone: state(section.passed, section.pending),
  }));
}

/**
 * Carte « Examens blancs » : tentatives du niveau consulté, « Proposer un examen blanc » et réglage d'auto-évaluation des
 * productions d'entraînement. La liste du niveau (GET /assessments/mock-exams avec `learnerId`) est lue par l'onglet.
 */
function StaffMockCard({ token, learnerId, learnerName, level, list, error, onPropose }: {
  token: string; learnerId: string; learnerName: string; level: LevelCode; list: MockExamList | null; error: string; onPropose: () => void;
}) {
  const toast = useToast();
  const [setting, setSetting] = useState<GradingSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const switchId = useId();
  // EVO-080 : réglage changé par un autre membre de l'équipe : relu en direct (jamais pendant un enregistrement).
  const live = useLiveTick(['results'], { learner: learnerId, enabled: !saving, minGapMs: 1500 });

  useEffect(() => {
    let active = true;
    requestApi<GradingSettings>(`/assessments/grading-settings/${encodeURIComponent(learnerId)}`, token)
      .then((value) => { if (active) setSetting(value); }, () => undefined);
    return () => { active = false; };
  }, [token, learnerId, live]);

  async function toggle(next: boolean) {
    const previous = setting;
    // Bascule immédiate, rétablie si l'enregistrement échoue (droits : référent, correcteur désigné ou administration).
    setSetting((current) => (current ? { ...current, selfAssessPractice: next } : current));
    setSaving(true);
    try {
      const saved = await requestApi<GradingSettings>(`/assessments/grading-settings/${encodeURIComponent(learnerId)}`, token, { method: 'PUT', body: { selfAssessPractice: next } });
      setSetting(saved);
      toast(next ? `${learnerName} évaluera ses productions d’entraînement.` : `Les productions d’entraînement de ${learnerName} reviennent dans la file des corrections.`);
    } catch (failure) {
      setSetting(previous);
      toast(errorText(failure), 'warning');
    } finally {
      setSaving(false);
    }
  }

  const attempts = (list?.formats ?? []).flatMap((group) => group.subjects.flatMap((subject) => subject.attempts.map((attempt) => ({ attempt, subject }))))
    .filter(({ attempt }) => attempt.status !== 'abandoned' || attempt.result)
    .sort((a, b) => b.attempt.startedAt.localeCompare(a.attempt.startedAt)).slice(0, 5);
  const stateTone = (attempt: MockAttemptSummary) => (attempt.status === 'graded' ? 'green' : attempt.status === 'submitted' ? 'violet' : attempt.status === 'in_progress' ? 'blue' : 'neutral') as 'green' | 'violet' | 'blue' | 'neutral';
  const subjectCount = (list?.formats ?? []).reduce((sum, group) => sum + group.subjects.length, 0);

  return (
    <Card title="Examens blancs" description={`Niveau ${level} · résultat selon la règle de chaque format`} icon={<ClipboardCheck size={18} />}>
      <div className="mk-staff">
        {!list && !error && <p className="mk-session-note">Chargement des examens blancs…</p>}
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        {list && attempts.length === 0 && (
          <p className="mk-session-note">{learnerName} n’a pas encore passé d’examen blanc au niveau {level}.</p>
        )}
        {attempts.length > 0 && (
          <ul className="mk-staff-list">
            {attempts.map(({ attempt, subject }) => (
              <li key={attempt.id} className="mk-staff-item">
                <div className="mk-staff-head">
                  <span className="mk-chip">{formatChip(subject.format, attempt.levelCode)}</span>
                  <strong>{subject.title}</strong>
                  <Badge tone={stateTone(attempt)}>{statusLabels[attempt.status]}</Badge>
                  {attempt.selfAssessed && <Badge tone="amber">Estimation personnelle</Badge>}
                  <small>le {dateFormat.format(new Date(attempt.submittedAt ?? attempt.startedAt))}</small>
                </div>
                {attempt.result && (
                  <ul className="mk-staff-scores" aria-label="Résultat selon la règle du format">
                    {attemptScores(attempt.result, subject).map((item) => <li key={item.key} className={item.tone || undefined}>{item.label}</li>)}
                  </ul>
                )}
                {attempt.result && skillsDiffer(attempt.result) && (
                  <p className="mk-staff-skills"><span>Par compétence :</span> {attempt.result.skills.map((skill) => `${skill.label} ${skill.points}/${skill.max}`).join(' · ')}</p>
                )}
                {attempt.status === 'submitted' && !attempt.selfAssessed && (
                  <Link className="btn btn-soft btn-sm mk-staff-open" to={`/espace/corrections/${encodeURIComponent(attempt.id)}?blanc=1`}>
                    <PenLine size={15} aria-hidden="true" /> Ouvrir la copie</Link>
                )}
              </li>
            ))}
          </ul>
        )}
        {list && subjectCount > 0 && (
          <div className="mk-staff-propose">
            <span>
              <strong>Un sujet complet pour {learnerName}</strong>
              <small>{plural(subjectCount, 'sujet publié', 'sujets publiés')} au niveau {level}. Le sujet proposé apparaît dans ses recommandations, avec un lien vers sa présentation.</small>
            </span>
            <button type="button" className="btn btn-soft btn-sm" onClick={onPropose}><Send size={15} aria-hidden="true" /> Proposer un examen blanc</button>
          </div>
        )}
        <label className="mk-switch" htmlFor={switchId}>
          <span>
            <strong>Productions d’entraînement en auto-évaluation</strong>
            <small>{setting?.selfAssessPractice
              ? `${learnerName} note ses productions des examens blancs et de l’espace exercices avec la grille, en estimation personnelle. Elles n’entrent plus dans la file des corrections.`
              : `Les productions des examens blancs et de l’espace exercices vont à la file des corrections du professeur référent ou du correcteur désigné.`}</small>
          </span>
          <input id={switchId} type="checkbox" role="switch" checked={setting?.selfAssessPractice ?? false} disabled={!setting || saving}
            onChange={(event) => void toggle(event.target.checked)} />
          <span className="mk-switch-track" aria-hidden="true" />
        </label>
      </div>
    </Card>
  );
}

export function StaffPracticeTab({ token, learnerId, learnerName }: { token: string; learnerId: string; learnerName: string }) {
  const [level, setLevel] = useState<LevelCode | null>(null);
  const { overview, error, reload } = usePractice(token, level, learnerId);
  const [proposals, setProposals] = useState<PracticeRecommendation[]>([]);
  const [proposalsVersion, setProposalsVersion] = useState(0);
  const [proposing, setProposing] = useState(false);
  const [proposingMock, setProposingMock] = useState(false);
  // Examens blancs du niveau consulté : carte « Examens blancs », proposition d'un sujet et titres des sujets proposés.
  const mocks = useMockList(token, overview?.level ?? null, learnerId);
  // EVO-080 : proposition faite ou retirée par un autre membre de l'équipe : relue en direct.
  const liveProposals = useLiveTick(['recommendations'], { learner: learnerId, minGapMs: 1500 });

  useEffect(() => {
    let active = true;
    requestApi<PracticeRecommendation[]>(`/learning/practice-recommendations?learnerId=${encodeURIComponent(learnerId)}`, token)
      .then((list) => { if (active) setProposals(Array.isArray(list) ? list : []); }, () => undefined);
    return () => { active = false; };
  }, [token, learnerId, proposalsVersion, liveProposals]);

  const skills = useMemo(() => orderedSkills(overview), [overview]);
  const latest = useMemo(() => skills.flatMap((view) => view.series.filter((series) => series.lastResult).map((series) => ({ view, series })))
    .sort((a, b) => (b.series.lastResult?.submittedAt ?? '').localeCompare(a.series.lastResult?.submittedAt ?? '')).slice(0, 6), [skills]);

  if (!overview) return error ? <PracticeError message={error} onRetry={reload} title="Entraînement indisponible" /> : <SkeletonCard lines={5} label="Chargement de l’entraînement…" />;
  if (!overview.level || !overview.levels.length) {
    return <Card><EmptyScene art="chart" title="Pas encore d’espace exercices" description="Les banques d’exercices de la langue de l’élève ne sont pas encore publiées." /></Card>;
  }

  const series = skills.flatMap((view) => view.series);
  const done = skills.reduce((sum, view) => sum + view.done, 0);
  const scored = series.filter((item) => item.lastResult);
  const average = scored.length ? Math.round(scored.reduce((sum, item) => sum + resultPercent(item.lastResult), 0) / scored.length) : null;
  const toReview = skills.reduce((sum, view) => sum + view.toReview, 0);
  const productions = series.filter((item) => item.mission && item.mission.status !== 'draft').length;
  const titleOf = (activityId: string) => series.find((item) => item.activityId === activityId)?.title
    ?? overview.certification?.models.flatMap((model) => model.sections.flatMap((section) => section.parts)).find((part) => part.activityId === activityId)?.title;
  const mockSubjects = (mocks.list?.formats ?? []).flatMap((group) => group.subjects);

  return (
    <div className="xs-staff lc-enter">
      <div className="xs-staff-bar">
        {overview.levels.length > 1 ? (
          <Segmented<LevelCode> label="Niveau consulté" value={overview.level} onChange={(value) => setLevel(value)}
            options={overview.levels.map((item) => ({ value: item.levelCode, label: `${item.levelCode}${item.current ? ' · en cours' : ''}` }))} />
        ) : <Badge tone="neutral">Niveau {overview.level}</Badge>}
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setProposing(true)}><Send size={16} aria-hidden="true" /> Proposer une série</button>
      </div>

      <div className="xs-staff-stats lc-stagger">
        <StatCard label="Séries faites" value={`${done}/${series.length}`} icon={<Dumbbell size={20} />} />
        <StatCard label="Moyenne" value={average !== null ? `${average} %` : '—'} note={scored.length ? plural(scored.length, 'série notée', 'séries notées') : undefined} icon={<Target size={20} />} />
        <StatCard label="À revoir" value={toReview} icon={<Flag size={20} />} />
        <StatCard label="Productions" value={productions} note="écrit et oral" icon={<Trophy size={20} />} />
      </div>

      <div className="xs-staff-grid">
        <Card title="Progression par type" description={`Niveau ${overview.level} · moyenne des derniers résultats`} icon={<Target size={18} />}>
          <ul className="xs-skill-bars">
            {skills.map((view) => {
              const value = view.averagePercent ?? 0;
              return (
                <li key={view.skill} className={`xs-tone-${view.skill}`}>
                  <SkillTile skill={view.skill} size="sm" />
                  <span className="xs-bar-name">{view.label}</span>
                  <span className="xs-bar-value">{view.averagePercent !== null ? `${view.averagePercent} %` : '—'}<small>{view.done}/{view.seriesCount} séries{view.toReview ? ` · ${view.toReview} à revoir` : ''}</small></span>
                  <span className={`xs-bar${view.averagePercent !== null && value < 70 ? ' is-low' : ''}`} role="img"
                    aria-label={`${view.label} : ${view.averagePercent !== null ? `${value} %` : 'aucune série notée'}`}><i style={{ width: `${Math.max(view.averagePercent !== null ? 3 : 0, value)}%` }} /></span>
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="xs-group">
          {overview.certification && (
            <Card title="Certification" description="Résultat par épreuve dès que ses parties sont faites" icon={<Award size={18} />}>
              <div className="xs-cert-mini">
                {overview.certification.models.map((model) => {
                  const parts = model.sections.flatMap((section) => section.parts);
                  const partsDone = parts.filter((part) => part.lastResult || (part.mission && part.mission.status !== 'draft')).length;
                  return (
                    <div key={model.model} className="xs-cert-mini-row">
                      <strong>{model.title}</strong>
                      <small>{partsDone}/{parts.length} parties</small>
                      <span className="xs-cert-mini-sections">
                        {model.sections.map((section) => (
                          <span key={section.section} className={section.passed === true ? 'is-passed' : section.passed === false ? 'is-low' : undefined}>
                            {sectionLabels[section.section].de}{section.percent !== null ? ` ${section.percent} %` : ` ${section.parts.filter((part) => part.lastResult || (part.mission && part.mission.status !== 'draft')).length}/${section.parts.length}`}
                          </span>
                        ))}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
          <StaffMockCard token={token} learnerId={learnerId} learnerName={learnerName} level={overview.level} list={mocks.list} error={mocks.error}
            onPropose={() => setProposingMock(true)} />
          <Card flush title="Propositions" description={proposalsText(proposals)} icon={<Send size={18} />}>
            {proposals.length === 0 ? (
              <EmptyScene art="messages" compact title="Proposez une série" description="Elle apparaîtra en tête des recommandations de l’élève."
                action={<button type="button" className="btn btn-soft btn-sm" onClick={() => setProposing(true)}>Proposer une série</button>} />
            ) : (
              <ul className="kit-list">
                {proposals.slice(0, 6).map((item) => {
                  // Sujet d'examen blanc (« b1-m3 ») : titre et état lus dans les examens blancs du niveau consulté.
                  const mock = isMockKey(item.activityId);
                  const subject = mock ? mockSubjects.find((entry) => entry.key === item.activityId) : undefined;
                  const found = series.find((entry) => entry.activityId === item.activityId);
                  const done = mock ? passedSince(subject, item.createdAt) : Boolean(found && !found.proposed && (found.lastResult || found.mission));
                  const state = item.dismissedAt ? { tone: 'neutral' as const, label: 'Écartée' } : done
                    ? { tone: 'green' as const, label: mock ? 'Passé' : 'Faite' } : { tone: 'amber' as const, label: 'En attente' };
                  const title = mock ? subject?.title ?? mockKeyLabel(item.activityId) : titleOf(item.activityId) ?? item.activityId;
                  const kind = mock ? ` · examen blanc${subject ? ` ${formatChip(subject.format, item.levelCode)}` : ''}` : '';
                  return (
                    <ListItem key={item.id} as="li" title={title}
                      leading={mock ? <span className="xs-tile is-sm mk-tile" aria-hidden="true"><ClipboardCheck size={15} /></span> : undefined}
                      subtitle={`${item.levelCode}${kind} · le ${dateFormat.format(new Date(item.createdAt))}${item.note ? ` · « ${item.note} »` : ''}`}
                      trailing={<Badge tone={state.tone}>{state.label}</Badge>} />
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card flush title="Dernières séries" description={latest.length ? `Niveau ${overview.level}` : undefined} icon={<History size={18} />}>
        {latest.length === 0 ? (
          <EmptyScene art="chart" compact title="Aucune série faite à ce niveau" description={`${learnerName} n’a pas encore fait de série d’entraînement au niveau ${overview.level}.`} />
        ) : (
          <ul className="kit-list">
            {latest.map(({ view, series: item }) => (
              <ListItem key={item.activityId} as="li" leading={<SkillTile skill={view.skill} size="sm" />} title={item.title}
                subtitle={`${view.label} · ${dateFormat.format(new Date(item.lastResult?.submittedAt ?? ''))}`}
                trailing={<>{item.toReview ? <Badge tone="violet">À revoir</Badge> : <CheckCircle2 size={16} aria-hidden="true" />}<SeriesState series={item} compact /></>} />
            ))}
          </ul>
        )}
      </Card>

      {proposing && <ProposeDrawer overview={overview} learnerId={learnerId} learnerName={learnerName} proposals={proposals} token={token}
        onClose={() => setProposing(false)} onDone={() => { setProposing(false); setProposalsVersion((value) => value + 1); reload(); }} />}
      {proposingMock && mocks.list && <ProposeMockDrawer list={mocks.list} level={overview.level} learnerId={learnerId} learnerName={learnerName}
        proposals={proposals} token={token} onClose={() => setProposingMock(false)}
        onDone={() => { setProposingMock(false); setProposalsVersion((value) => value + 1); }} />}
    </div>
  );
}
