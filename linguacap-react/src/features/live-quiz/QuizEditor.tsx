/**
 * Éditeur d'un quiz en direct (EVO-122, EVO-126), `/espace/quiz/nouveau` et `/espace/quiz/:quizId` : titre, niveau, temps
 * par question, partage avec l'école, questions (choix de 2 à 4 réponses ou vrai-faux, bonnes réponses cochées, durée,
 * points doubles, explication), « Générer avec LinguaKlar » (brouillon à relire, jamais enregistré d'office), historique,
 * lancement. Un quiz d'école se modifie avec sa version : 409 si un collègue vient de l'enregistrer.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, History, Lightbulb, Play, Plus, Save, Trash2 } from 'lucide-react';
import { Badge, Dialog, PageHeading } from '../../components/ui';
import { Callout, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { errorText, newClientId, plural } from '../exchanges/common';
import {
  createLiveQuiz, generateLiveQuiz, getLiveQuiz, liveGenerateKinds, liveLevels, updateLiveQuiz, type LiveGenerated,
  type LiveGenerateKind, type LiveQuestion, type LiveQuizDetail,
} from '../../integration/live-quiz';
import { HistoryDrawer, LaunchDialog } from './LiveQuizPage';
import { TileLetter } from './live-ui';
import './live-quiz.css';

interface Draft { title: string; levelCode: string; questionSeconds: number; share: boolean; source: 'teacher' | 'generated'; questions: (LiveQuestion & { key: string })[] }

const keyed = (question: LiveQuestion) => ({ ...question, key: newClientId() });
const blank = (): LiveQuestion & { key: string } => keyed({ kind: 'choice', prompt: '', options: [{ id: 'a', label: '' }, { id: 'b', label: '' }],
  correctIds: [], seconds: null, points: 'standard', explanation: '', sourceRef: null });
const strip = (questions: Draft['questions']): LiveQuestion[] => questions.map(({ key: _key, ...question }) => question);
const durations = [5, 10, 15, 20, 30, 45, 60, 90, 120];

/** Premier problème d'une question, dit comme le serveur, ou null. */
function problemOf(question: LiveQuestion, number: number): string | null {
  if (!question.prompt.trim()) return `Question ${number} : l’énoncé compte de 1 à 200 caractères.`;
  if (question.kind === 'choice' && question.options.some((option) => !option.label.trim())) return `Question ${number} : chaque réponse compte de 1 à 80 caractères.`;
  if (!question.correctIds.length) return `Question ${number} : cochez la bonne réponse.`;
  if (question.correctIds.length === question.options.length) return `Question ${number} : toutes les réponses ne peuvent pas être justes.`;
  return null;
}

export function QuizEditor({ token, canShare }: { token: string; canShare: boolean }) {
  const { quizId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const titleId = useId();
  const [quiz, setQuiz] = useState<LiveQuizDetail | null>(null);
  const [draft, setDraft] = useState<Draft | null>(quizId ? null : { title: '', levelCode: 'A1', questionSeconds: 20, share: canShare, source: 'teacher', questions: [blank()] });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [conflict, setConflict] = useState(false);
  const [generating, setGenerating] = useState(!quizId && params.get('generer') === '1');
  const [launching, setLaunching] = useState(false);
  const [history, setHistory] = useState(false);
  const clientId = useMemo(() => newClientId(), []);

  function load(id: string) {
    setProblem('');
    setConflict(false);
    getLiveQuiz(token, id).then((detail) => {
      setQuiz(detail);
      setDraft({ title: detail.title, levelCode: detail.levelCode, questionSeconds: detail.questionSeconds, share: detail.shared,
        source: detail.source, questions: detail.questions.map(keyed) });
      setDirty(false);
    }, (failure) => setProblem(errorText(failure)));
  }
  useEffect(() => { if (quizId) load(quizId); }, [quizId]); // eslint-disable-line react-hooks/exhaustive-deps

  const readOnly = Boolean(quiz && !quiz.canEdit);
  const change = (next: Partial<Draft>) => { setDraft((current) => (current ? { ...current, ...next } : current)); setDirty(true); };
  const changeQuestion = (index: number, next: Partial<LiveQuestion>) => setDraft((current) => {
    if (!current) return current;
    setDirty(true);
    return { ...current, questions: current.questions.map((question, position) => (position === index ? { ...question, ...next } : question)) };
  });
  const move = (index: number, delta: number) => setDraft((current) => {
    if (!current) return current;
    const questions = [...current.questions];
    const [item] = questions.splice(index, 1);
    questions.splice(index + delta, 0, item);
    setDirty(true);
    return { ...current, questions };
  });

  async function save(): Promise<LiveQuizDetail | null> {
    if (!draft) return null;
    const invalid = draft.questions.map((question, index) => problemOf(question, index + 1)).find(Boolean);
    if (draft.title.trim().length < 3) { setProblem('Le titre du quiz compte de 3 à 80 caractères.'); return null; }
    if (!draft.questions.length) { setProblem('Ajoutez au moins une question.'); return null; }
    if (invalid) { setProblem(invalid); return null; }
    setBusy(true);
    setProblem('');
    setConflict(false);
    try {
      const body = { title: draft.title.trim(), levelCode: draft.levelCode, questionSeconds: draft.questionSeconds, questions: strip(draft.questions) };
      const saved = quiz
        ? await updateLiveQuiz(token, quiz.id, { ...body, shareWithSchool: draft.share, version: quiz.version })
        : await createLiveQuiz(token, { ...body, shareWithSchool: draft.share, source: draft.source, clientId });
      setQuiz(saved);
      setDirty(false);
      toast(saved.released ? 'Le quiz a quitté la bibliothèque de l’école.' : 'Quiz enregistré.');
      if (saved.released) navigate('/espace/quiz', { replace: true });
      else if (!quiz) navigate(`/espace/quiz/${saved.id}`, { replace: true });
      return saved;
    } catch (failure) {
      setProblem(errorText(failure));
      setConflict((failure as { status?: number }).status === 409 && errorText(failure).includes('rechargez'));
      return null;
    } finally {
      setBusy(false);
    }
  }

  if (!draft) {
    return (
      <div className="staff-page lq-page">
        {problem ? <p className="inline-message warning" role="alert">{problem}</p> : <SkeletonCard lines={5} label="Chargement du quiz…" />}
        <Link className="text-link" to="/espace/quiz"><ArrowLeft size={16} aria-hidden="true" /> Retour aux quiz</Link>
      </div>
    );
  }

  return (
    <div className="staff-page lq-page lq-editor">
      <Link className="text-link" to="/espace/quiz"><ArrowLeft size={16} aria-hidden="true" /> Quiz en direct</Link>
      <PageHeading title={quiz ? (readOnly ? quiz.title : 'Modifier le quiz') : 'Nouveau quiz'}
        description={quiz ? `${quiz.shared ? `Quiz de l’école · créé par ${quiz.author.name}` : 'Quiz personnel'} · version ${quiz.version}` : 'Écrivez vos questions ou laissez LinguaKlar en proposer à partir des cours.'}
        action={(
          <div className="lq-heading-actions">
            {quiz && <button type="button" className="btn btn-ghost" onClick={() => setHistory(true)}><History size={16} aria-hidden="true" /> Historique</button>}
            {!readOnly && <button type="button" className="btn btn-outline" onClick={() => setGenerating(true)}><Lightbulb size={16} aria-hidden="true" /> Générer avec LinguaKlar</button>}
            {quiz && quiz.canEdit && (
              <button type="button" className="btn btn-outline" disabled={busy} onClick={async () => {
                if (dirty && !(await save())) return;
                setLaunching(true);
              }}><Play size={16} aria-hidden="true" /> Lancer</button>
            )}
            {!readOnly && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}><Save size={16} aria-hidden="true" /> {busy ? 'Enregistrement…' : 'Enregistrer'}</button>}
          </div>
        )} />
      {readOnly && <Callout tone="info">Lecture seule : vous pouvez dupliquer ce quiz pour le modifier.</Callout>}
      {quiz?.archivedAt && <Callout tone="warning">Ce quiz est archivé.</Callout>}
      {problem && (
        <p className="inline-message warning" role="alert">{problem}
          {conflict && quiz && <> <button type="button" className="btn btn-outline btn-sm" onClick={() => load(quiz.id)}>Recharger le quiz</button></>}</p>
      )}
      <fieldset className="lq-settings panel" disabled={readOnly}>
        <div className="field lq-title-field">
          <label htmlFor={titleId}>Titre</label>
          <input id={titleId} maxLength={80} value={draft.title} placeholder="Par exemple : les nombres de 1 à 20"
            onChange={(event) => change({ title: event.target.value })} />
        </div>
        <div className="field">
          <label htmlFor={`${titleId}-level`}>Niveau</label>
          <select id={`${titleId}-level`} value={draft.levelCode} onChange={(event) => change({ levelCode: event.target.value })}>
            {liveLevels.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${titleId}-seconds`}>Temps par question</label>
          <select id={`${titleId}-seconds`} value={draft.questionSeconds} onChange={(event) => change({ questionSeconds: Number(event.target.value) })}>
            {durations.map((value) => <option key={value} value={value}>{value} secondes</option>)}
          </select>
        </div>
        {(canShare || draft.share) && (
          <label className="lq-check">
            <input type="checkbox" checked={draft.share} disabled={Boolean(quiz && !quiz.canArchive && quiz.shared)}
              onChange={(event) => change({ share: event.target.checked })} />
            <span>Partager avec les professeurs de mon école</span>
          </label>
        )}
      </fieldset>

      <ol className="lq-edit-questions">
        {draft.questions.map((question, index) => (
          <QuestionCard key={question.key} question={question} number={index + 1} count={draft.questions.length} readOnly={readOnly}
            onChange={(next) => changeQuestion(index, next)} onMove={(delta) => move(index, delta)}
            onRemove={() => change({ questions: draft.questions.filter((_, position) => position !== index) })} />
        ))}
      </ol>
      {!readOnly && draft.questions.length < 50 && (
        <button type="button" className="btn btn-outline" onClick={() => change({ questions: [...draft.questions, blank()] })}>
          <Plus size={16} aria-hidden="true" /> Ajouter une question</button>
      )}

      {generating && (
        <GenerateDialog token={token} levelCode={draft.levelCode} existing={draft.questions.map((question) => question.prompt)}
          onClose={() => setGenerating(false)} onAdd={(proposed) => {
          setGenerating(false);
          const empty = draft.questions.length === 1 && !draft.questions[0].prompt.trim();
          // EVO-147 : jamais deux fois le même énoncé dans un quiz.
          const seen = new Set((empty ? [] : draft.questions).map((question) => promptKey(question.prompt)));
          const questions = proposed.filter((question) => !seen.has(promptKey(question.prompt)) && seen.add(promptKey(question.prompt)));
          change({ questions: [...(empty ? [] : draft.questions), ...questions.map(keyed)].slice(0, 50),
            source: empty && !quiz ? 'generated' : draft.source, title: draft.title || `Quiz LinguaKlar · ${draft.levelCode}` });
          toast(`${plural(questions.length, 'question ajoutée', 'questions ajoutées')} : relisez-les avant d’enregistrer.`);
        }} />
      )}
      {launching && quiz && <LaunchDialog token={token} quiz={quiz} onClose={() => setLaunching(false)}
        onLaunched={(gameId) => navigate(`/espace/quiz/partie/${gameId}`)} />}
      {history && quiz && <HistoryDrawer token={token} quiz={quiz} onClose={() => setHistory(false)} />}
    </div>
  );
}

function QuestionCard({ question, number, count, readOnly, onChange, onMove, onRemove }: {
  question: LiveQuestion; number: number; count: number; readOnly: boolean; onChange: (next: Partial<LiveQuestion>) => void;
  onMove: (delta: number) => void; onRemove: () => void;
}) {
  const id = useId();
  const toggle = (optionId: string) => {
    if (question.kind === 'true_false') { onChange({ correctIds: [optionId] }); return; }
    onChange({ correctIds: question.correctIds.includes(optionId) ? question.correctIds.filter((item) => item !== optionId) : [...question.correctIds, optionId] });
  };
  const setKind = (kind: LiveQuestion['kind']) => onChange(kind === 'true_false'
    ? { kind, options: [{ id: 'a', label: 'Vrai' }, { id: 'b', label: 'Faux' }], correctIds: question.correctIds.slice(0, 1).filter((item) => item === 'a' || item === 'b') }
    : { kind, options: question.kind === 'true_false' ? [{ id: 'a', label: '' }, { id: 'b', label: '' }] : question.options });
  const renumber = (options: LiveQuestion['options'], correct: string[]) => {
    const map = new Map(options.map((option, index) => [option.id, 'abcd'[index]]));
    return { options: options.map((option, index) => ({ ...option, id: 'abcd'[index] })), correctIds: correct.filter((item) => map.has(item)).map((item) => map.get(item)!) };
  };
  return (
    <li className="lq-edit-question panel">
      <fieldset disabled={readOnly}>
        <legend className="lq-edit-legend">Question {number}
          {question.sourceRef && <Badge>Proposée par LinguaKlar</Badge>}</legend>
        <Segmented label={`Type de la question ${number}`} value={question.kind} onChange={setKind}
          options={[{ value: 'choice', label: 'Choix' }, { value: 'true_false', label: 'Vrai ou faux' }]} />
        <div className="field">
          <label htmlFor={`${id}-prompt`}>Énoncé</label>
          <textarea id={`${id}-prompt`} rows={2} maxLength={200} value={question.prompt} onChange={(event) => onChange({ prompt: event.target.value })} />
        </div>
        <div className="lq-edit-options" role="group" aria-label={`Réponses de la question ${number}`}>
          {question.options.map((option, index) => (
            <div key={option.id} className="lq-edit-option">
              <TileLetter index={index} />
              {question.kind === 'true_false' ? <span className="lq-edit-fixed">{option.label}</span> : (
                <input aria-label={`Réponse ${index + 1}`} maxLength={80} value={option.label}
                  onChange={(event) => onChange({ options: question.options.map((item) => (item.id === option.id ? { ...item, label: event.target.value } : item)) })} />
              )}
              <label className="lq-check">
                <input type={question.kind === 'true_false' ? 'radio' : 'checkbox'} name={`${id}-correct`} checked={question.correctIds.includes(option.id)}
                  onChange={() => toggle(option.id)} />
                <span>Bonne réponse</span>
              </label>
              {question.kind === 'choice' && question.options.length > 2 && (
                <button type="button" className="icon-button" aria-label={`Retirer la réponse ${index + 1}`}
                  onClick={() => onChange(renumber(question.options.filter((item) => item.id !== option.id), question.correctIds.filter((item) => item !== option.id)))}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
          {question.kind === 'choice' && question.options.length < 4 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ options: [...question.options, { id: 'abcd'[question.options.length], label: '' }] })}>
              <Plus size={15} aria-hidden="true" /> Ajouter une réponse</button>
          )}
        </div>
        <div className="lq-edit-row">
          <div className="field">
            <label htmlFor={`${id}-seconds`}>Durée</label>
            <select id={`${id}-seconds`} value={question.seconds ?? ''} onChange={(event) => onChange({ seconds: event.target.value ? Number(event.target.value) : null })}>
              <option value="">Comme le quiz</option>
              {durations.map((value) => <option key={value} value={value}>{value} s</option>)}
            </select>
          </div>
          <label className="lq-check">
            <input type="checkbox" checked={question.points === 'double'} onChange={(event) => onChange({ points: event.target.checked ? 'double' : 'standard' })} />
            <span>Points doubles</span>
          </label>
        </div>
        <div className="field">
          <label htmlFor={`${id}-explanation`}>Explication montrée après la réponse (facultatif)</label>
          <input id={`${id}-explanation`} maxLength={300} value={question.explanation} onChange={(event) => onChange({ explanation: event.target.value })} />
        </div>
        {!readOnly && (
          <div className="lq-edit-tools">
            <button type="button" className="icon-button" aria-label={`Monter la question ${number}`} disabled={number === 1} onClick={() => onMove(-1)}><ArrowUp size={16} aria-hidden="true" /></button>
            <button type="button" className="icon-button" aria-label={`Descendre la question ${number}`} disabled={number === count} onClick={() => onMove(1)}><ArrowDown size={16} aria-hidden="true" /></button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onRemove}><Trash2 size={15} aria-hidden="true" /> Supprimer la question</button>
          </div>
        )}
      </fieldset>
    </li>
  );
}

/** « Générer avec LinguaKlar » : niveau, nombre et genres de questions, modules du cours ; brouillon à cocher. */
/**
 * Énoncé ramené à sa forme simple (minuscules, espaces, guillemets, apostrophes et ponctuation finale), comme le serveur
 * (`LiveSafety.promptKey`) : deux énoncés de même forme sont la même question.
 */
const promptKey = (prompt: string) => prompt.normalize('NFC').replace(/’/g, "'").replace(/[«»“”„"‹›]/g, ' ')
  .replace(/\s+/g, ' ').trim().replace(/[\s.!?…:;]+$/u, '').toLowerCase();

function GenerateDialog({ token, levelCode, existing, onClose, onAdd }: {
  token: string; levelCode: string; existing: string[]; onClose: () => void; onAdd: (questions: LiveQuestion[]) => void;
}) {
  const known = new Set(existing.filter((prompt) => prompt.trim()).map(promptKey));
  const id = useId();
  const [level, setLevel] = useState(levelCode);
  const [count, setCount] = useState(10);
  const [kinds, setKinds] = useState<LiveGenerateKind[]>(liveGenerateKinds.map((kind) => kind.value));
  const [modules, setModules] = useState<string[]>([]);
  const [result, setResult] = useState<LiveGenerated | null>(null);
  const [kept, setKept] = useState<boolean[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function propose(seed?: number) {
    if (!kinds.length) { setProblem('Choisissez au moins un genre de question.'); return; }
    setBusy(true);
    setProblem('');
    try {
      const generated = await generateLiveQuiz(token, { levelCode: level, count, kinds, moduleIds: modules.length ? modules : undefined, seed });
      setResult(generated);
      // Question déjà dans le quiz : proposée décochée (jamais deux fois le même énoncé).
      setKept(generated.questions.map((question) => !known.has(promptKey(question.prompt))));
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const chosen = result ? result.questions.filter((_, index) => kept[index]) : [];
  return (
    <Dialog title="Générer avec LinguaKlar" onClose={onClose}>
      <p className="muted">LinguaKlar propose des questions à partir du cours publié du niveau : vocabulaire, genre des noms et exercices. Rien n’est enregistré avant votre relecture.</p>
      <div className="lq-generate">
        <div className="field">
          <label htmlFor={`${id}-level`}>Niveau du cours</label>
          <select id={`${id}-level`} value={level} onChange={(event) => { setLevel(event.target.value); setModules([]); setResult(null); }}>
            {liveLevels.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-count`}>Nombre de questions</label>
          <select id={`${id}-count`} value={count} onChange={(event) => setCount(Number(event.target.value))}>
            {[5, 8, 10, 12, 15, 20].map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </div>
      </div>
      <fieldset className="lq-kinds">
        <legend>Genres de questions</legend>
        {liveGenerateKinds.map((kind) => (
          <label key={kind.value} className="lq-check">
            <input type="checkbox" checked={kinds.includes(kind.value)}
              onChange={(event) => setKinds(event.target.checked ? [...kinds, kind.value] : kinds.filter((item) => item !== kind.value))} />
            <span>{kind.label}</span>
          </label>
        ))}
      </fieldset>
      {result && result.sources.modules.length > 1 && (
        <fieldset className="lq-kinds">
          <legend>Modules du cours (tous si aucun n’est coché)</legend>
          {result.sources.modules.map((module) => (
            <label key={module.id} className="lq-check">
              <input type="checkbox" checked={modules.includes(module.id)}
                onChange={(event) => setModules(event.target.checked ? [...modules, module.id] : modules.filter((item) => item !== module.id))} />
              <span>{module.title}</span>
            </label>
          ))}
        </fieldset>
      )}
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      {result && (
        <ol className="lq-proposals" aria-label="Questions proposées">
          {result.questions.map((question, index) => (
            <li key={`${result.sources.seed}-${index}`}>
              <label className="lq-check">
                <input type="checkbox" checked={kept[index] ?? false} onChange={(event) => setKept(kept.map((value, position) => (position === index ? event.target.checked : value)))} />
                <span><strong>{question.prompt}</strong>
                  <small className="muted">{question.options.map((option) => (question.correctIds.includes(option.id) ? `✓ ${option.label}` : option.label)).join(' · ')}</small>
                  {known.has(promptKey(question.prompt)) && <small className="lq-known">Déjà dans le quiz</small>}</span>
              </label>
            </li>
          ))}
        </ol>
      )}
      <div className="lq-dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        {result && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => propose()}>Autres questions</button>}
        {!result
          ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => propose()}>{busy ? 'Préparation…' : 'Proposer des questions'}</button>
          : <button type="button" className="btn btn-primary" disabled={!chosen.length} onClick={() => onAdd(chosen)}>Ajouter {plural(chosen.length, 'question')}</button>}
      </div>
    </Dialog>
  );
}
