/**
 * Entraînement libre au bilan intermédiaire (/espace/bibliotheque/entrainement/:attemptId) : parties fermées notées,
 * écrit et oral en auto-entraînement, sauvegarde automatique, remise, score par partie et par compétence, puis corrigé
 * question par question avec les explications (décision du 25 novembre : `review`, servi après la remise seulement ;
 * l'examen blanc du parcours reste sans corrigé). Aucun lien avec le contrat ni avec la correction par un professeur.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, BookOpen, Check, CheckCircle2, ClipboardCheck, CloudCheck, Dumbbell, Headphones, Hourglass, ListChecks,
  LoaderCircle, Lock, Mic, PenLine, RotateCcw, Send, Target, X,
} from 'lucide-react';
import { Badge, Dialog } from '../../components/ui';
import { AudioPlayer, Callout, Facts, ProgressRing, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import type { PracticeExamReview, PracticeViewReview } from '../../integration/practice';
import { competenceLabels, examKindLabels, type PracticePart, type PracticeView } from '../../integration/v2';
import { BilingualText, germanOf } from '../pilot/bilingual';
import { ConsigneChoice, ConsigneLanguageProvider, ConsigneText, useConsigneScope } from '../pilot/consignes';
import { LessonContent } from '../pilot/LessonContent';
import { QuestionCard } from '../pilot/study-question';
import { ReviewCard } from '../pilot/study-review';
import { errorText, momentText } from '../onboarding/onboarding-kit';
import './library.css';
import '../practice/practice.css';
import { AdSlot } from '../ads/ads';
import { examTarget } from '../../integration/feedback';
import { RatingPrompt } from '../feedback/ratings';
import { useFocusMode } from '../exchanges/focus';

type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';
const partIcons: Record<string, typeof BookOpen> = { lecture: BookOpen, ecoute: Headphones, 'expression-ecrite': PenLine, 'expression-orale': Mic };

function SaveState({ status }: { status: SaveStatus }) {
  const busy = status === 'pending' || status === 'saving';
  const Icon = busy ? LoaderCircle : status === 'error' ? AlertTriangle : CloudCheck;
  const text = busy ? 'Enregistrement…' : status === 'error' ? 'Échec de l’enregistrement' : status === 'saved' ? 'Réponses enregistrées' : 'Enregistrement automatique';
  return <span className={`px-save is-${status}`}><Icon size={15} className={busy ? 'ld-spin' : undefined} aria-hidden="true" />{text}</span>;
}

function PartMedia({ part, exam }: { part: PracticePart; exam: PracticeView }) {
  if (!part.placements.length) return null;
  return (
    <div className="px-media">
      {[...part.placements].sort((a, b) => a.position - b.position).map((placement) => {
        const url = exam.media[`${placement.assetId}@${placement.assetVersion}`];
        if (!url) return <p key={placement.position} className="px-media-missing"><AlertTriangle size={15} aria-hidden="true" /> Support indisponible pour le moment.</p>;
        return placement.usage === 'audio'
          ? <AudioPlayer key={placement.position} src={url} title={placement.caption ?? 'Document sonore'} />
          : <figure key={placement.position} className="px-figure"><img src={url} alt={placement.alt ?? ''} />{placement.caption && <figcaption>{placement.caption}</figcaption>}</figure>;
      })}
    </div>
  );
}

const closedParts = (exam: PracticeView) => exam.definition.parts.filter((part) => part.mode === 'closed' && !part.selfPractice);
/** Vue de l'entraînement avec son corrigé (contrat 1.14.0) ; un service antérieur ne sert pas `review`. */
type ExamView = PracticeView & Partial<PracticeViewReview>;

/**
 * Corrigé après la remise : partie par partie (repliable), réponse donnée, réponse attendue, explication et retour du
 * choix ; filtre « À corriger » pour revoir seulement les erreurs.
 */
function ExamCorrection({ exam, review }: { exam: ExamView; review: PracticeExamReview }) {
  const [filter, setFilter] = useState<'all' | 'wrong'>('all');
  const parts = closedParts(exam).filter((part) => (review[part.id] ?? []).length > 0);
  const all = parts.flatMap((part) => review[part.id] ?? []);
  const right = all.filter((item) => item.status === 'correct').length;
  if (!all.length) return null;
  return (
    <section className="kit-card px-correction" aria-labelledby="px-correction-title">
      <header className="px-correction-head">
        <span className="px-correction-icon" aria-hidden="true"><ListChecks size={19} /></span>
        <div className="px-correction-titles">
          <h2 id="px-correction-title" className="px-card-title">Corrigé question par question</h2>
          <p><span className="px-count is-right"><Check size={12} strokeWidth={2.25} aria-hidden="true" /> {right} juste{right > 1 ? 's' : ''}</span>
            {all.length - right > 0 && <span className="px-count is-wrong"><X size={12} strokeWidth={2.25} aria-hidden="true" /> {all.length - right} à corriger</span>}</p>
        </div>
        {all.length - right > 0 && <Segmented<'all' | 'wrong'> label="Questions affichées" value={filter} onChange={setFilter}
          options={[{ value: 'all', label: 'Toutes' }, { value: 'wrong', label: 'À corriger' }]} />}
      </header>
      {parts.map((part, index) => {
        const items = review[part.id] ?? [];
        const shown = filter === 'wrong' ? items.filter((item) => item.status !== 'correct') : items;
        const Icon = partIcons[part.competence] ?? BookOpen;
        const good = items.filter((item) => item.status === 'correct').length;
        return (
          <details key={part.id} className="px-correction-part" open={index === 0 || filter === 'wrong'}>
            <summary>
              <span className={`px-pill-icon is-${part.competence}`} aria-hidden="true"><Icon size={14} /></span>
              <span className="px-correction-part-title"><small>Partie {exam.definition.parts.indexOf(part) + 1} · {competenceLabels[part.competence] ?? part.competence}</small>{part.title}</span>
              <span className={`px-pill-count${good === items.length ? ' is-full' : ''}`}>{good}/{items.length}</span>
            </summary>
            <div className="px-correction-list">
              {/* Les liens des médias sont servis aussi après la remise : le document se relit avec le corrigé. */}
              {shown.length > 0 && <PartMedia part={part} exam={exam} />}
              {shown.length
                ? shown.map((item) => <ReviewCard key={item.id} review={item} index={Math.max(0, part.questions.findIndex((question) => question.id === item.id))} />)
                : <p className="px-correction-empty"><CheckCircle2 size={16} aria-hidden="true" /> Aucune erreur dans cette partie.</p>}
            </div>
          </details>
        );
      })}
    </section>
  );
}

export function PracticeExamPage({ token }: { token: string }) {
  const { attemptId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [exam, setExam] = useState<ExamView | null>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [save, setSave] = useState<SaveStatus>('idle');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const [reload, setReload] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const submitKey = useRef<string | null>(null);
  const id = encodeURIComponent(attemptId);
  // Langue des consignes (EVO-128) : choix propre aux bilans d'entraînement du niveau, sinon profil ou défaut du niveau.
  const consigne = useConsigneScope(token, exam ? `bilan-${exam.levelCode.toLowerCase()}` : null, exam?.levelCode);
  // EVO-146 : bilan d'entraînement en cours, écran concentré.
  useFocusMode('examen', exam?.status === 'in_progress');

  useEffect(() => {
    let active = true;
    setLoadError('');
    requestApi<ExamView>(`/assessments/practice/${id}`, token)
      .then((view) => { if (active) setExam(view); })
      .catch((failure: unknown) => { if (active) setLoadError(errorText(failure)); });
    return () => { active = false; };
  }, [id, token, reload]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const persist = useCallback((answers: PracticeView['answers']) => {
    window.clearTimeout(timer.current);
    setSave('pending');
    timer.current = window.setTimeout(() => {
      setSave('saving');
      requestApi<PracticeView>(`/assessments/practice/${id}/answers`, token, { method: 'PUT', body: { answers } })
        .then(() => { setSave('saved'); setError(''); })
        .catch((failure: unknown) => { setSave('error'); setError(errorText(failure)); });
    }, 500);
  }, [id, token]);

  const questions = useMemo(() => (exam ? closedParts(exam).flatMap((part) => part.questions.map((question) => ({ part, question }))) : []), [exam]);
  const answered = exam ? questions.filter(({ part, question }) => exam.answers[part.id]?.[question.id]).length : 0;

  function answer(part: PracticePart, questionId: string, optionId: string) {
    if (!exam) return;
    submitKey.current = null;
    const answers = { ...exam.answers, [part.id]: { ...exam.answers[part.id], [questionId]: optionId } };
    setExam({ ...exam, answers });
    setMissing((list) => list.filter((item) => item !== `${part.id}/${questionId}`));
    persist(answers);
  }

  async function submit() {
    if (!exam || busy) return;
    setConfirming(false);
    setBusy(true);
    setError('');
    window.clearTimeout(timer.current);
    submitKey.current ??= crypto.randomUUID();
    try {
      await requestApi(`/assessments/practice/${id}/answers`, token, { method: 'PUT', body: { answers: exam.answers } });
      setExam(await requestApi<ExamView>(`/assessments/practice/${id}/submit`, token, { method: 'POST', body: {}, idempotencyKey: submitKey.current }));
      submitKey.current = null;
      toast('Entraînement remis : voici votre score et le corrigé.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function again() {
    if (!exam) return;
    setBusy(true);
    setError('');
    try {
      const view = await requestApi<ExamView>('/assessments/practice', token, { method: 'POST', body: { trackVersionId: exam.trackVersionId, kind: 'midterm' } });
      navigate(`/espace/bibliotheque/entrainement/${encodeURIComponent(view.id)}`);
      setExam(view);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  function askSubmit() {
    if (!exam) return;
    const left = questions.filter(({ part, question }) => !exam.answers[part.id]?.[question.id]).map(({ part, question }) => `${part.id}/${question.id}`);
    setMissing(left);
    setConfirming(true);
  }

  const back = <Link className="text-link px-back" to={`/espace/bibliotheque${exam ? `?niveau=${exam.levelCode}` : ''}`}><ArrowLeft size={16} aria-hidden="true" /> Bibliothèque</Link>;

  if (!exam) {
    return (
      <div className="px-page lc-enter">
        {back}
        {loadError ? (
          <div role="alert" className="px-load-error">
            <Callout tone="warning" title="L’entraînement n’a pas pu être chargé">{loadError}</Callout>
            <button type="button" className="btn btn-outline" onClick={() => setReload((value) => value + 1)}><RotateCcw size={16} aria-hidden="true" /> Réessayer</button>
          </div>
        ) : <><SkeletonCard lines={3} label="Chargement de l’entraînement…" /><SkeletonCard lines={6} /></>}
      </div>
    );
  }

  const parts = exam.definition.parts;
  const result = exam.result;
  const nextOpen = !exam.nextAttemptAt || new Date(exam.nextAttemptAt).getTime() <= Date.now();
  const errorBox = error && <div role="alert"><Callout tone="warning" title="Une action n’a pas abouti">{error}</Callout></div>;

  return (
    <div className="px-page lc-enter">
      {back}
      <header className="px-hero">
        <span className="px-hero-icon" aria-hidden="true"><Dumbbell size={26} /></span>
        <div className="px-hero-text">
          <p className="eyebrow">Entraînement · {examKindLabels[exam.kind]} · niveau {exam.levelCode}</p>
          <h1 id="practice-title">{exam.definition.title}</h1>
          {exam.definition.description && <p className="px-hero-desc"><BilingualText text={exam.definition.description} /></p>}
          <div className="px-hero-badges">
            <Badge tone={exam.status === 'submitted' ? 'green' : 'blue'}>{exam.status === 'submitted' ? 'Remis' : 'En cours'}</Badge>
            {exam.status === 'submitted' && exam.review
              ? <Badge tone="violet"><ListChecks size={12} aria-hidden="true" /> Corrigé disponible</Badge>
              : <Badge tone="violet"><Lock size={12} aria-hidden="true" /> Corrigé après la remise</Badge>}
            <Badge tone="neutral">Ne compte pas pour votre parcours</Badge>
          </div>
        </div>
        <div className="px-hero-facts">
          <Facts items={[
            { label: 'Parties', value: parts.length },
            { label: 'Questions notées', value: questions.length },
            { label: 'Seuil de réussite', value: `${exam.definition.passPercent} %` },
            exam.submittedAt ? { label: 'Remis', value: momentText(exam.submittedAt) } : { label: 'Commencé', value: momentText(exam.startedAt) },
          ]} />
        </div>
      </header>
      {exam.status === 'in_progress' && <ConsigneChoice state={consigne} label="cet entraînement" />}

      <ConsigneLanguageProvider language={consigne.language}>
      {result ? (
        <div className="px-result">
          {errorBox}
          <section className={`px-score ${result.passed ? 'is-passed' : 'is-low'}`} aria-labelledby="px-score-title">
            <ProgressRing value={result.percent} size={140} stroke={8} color={result.passed ? 'var(--success)' : 'var(--warning)'} label={`Score : ${result.percent} %`}>
              <span className="px-score-ring"><strong>{result.percent}<small>%</small></strong><small>score</small></span>
            </ProgressRing>
            <div className="px-score-text">
              <h2 id="px-score-title">{result.passed ? 'Seuil atteint, bravo !' : 'Encore un peu d’entraînement'}</h2>
              <p>{result.passed
                ? `Vous dépassez le seuil de ${exam.definition.passPercent} % sur les parties notées. Le bilan de votre parcours devrait bien se passer.`
                : `Le seuil est de ${exam.definition.passPercent} %. Revoyez les modules concernés dans la bibliothèque, puis réessayez.`}</p>
              <div className="px-score-actions">
                {nextOpen
                  ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void again()}>
                      {busy ? <LoaderCircle size={17} className="ld-spin" aria-hidden="true" /> : <RotateCcw size={17} aria-hidden="true" />} Nouvel entraînement</button>
                  : <p className="px-next"><Hourglass size={15} aria-hidden="true" /> Nouvel essai possible le {momentText(exam.nextAttemptAt)}.</p>}
                <Link className="btn btn-outline" to={`/espace/bibliotheque?niveau=${exam.levelCode}`}>Revoir les cours</Link>
              </div>
            </div>
          </section>
          <div className="px-result-grid">
            <section className="kit-card" aria-labelledby="px-parts-title">
              <h2 id="px-parts-title" className="px-card-title">Par partie</h2>
              <ul className="px-bars">
                {parts.map((part) => {
                  const score = result.parts[part.id];
                  const Icon = partIcons[part.competence] ?? BookOpen;
                  const percent = score && score.total ? Math.round((score.correct / score.total) * 100) : 0;
                  return (
                    <li key={part.id}>
                      <span className="px-bar-name"><Icon size={15} aria-hidden="true" /> {part.title}</span>
                      {score ? <>
                        <span className="px-bar" aria-hidden="true"><span className={percent >= exam.definition.passPercent ? 'is-ok' : 'is-low'} style={{ width: `${Math.max(3, percent)}%` }} /></span>
                        <b>{score.correct}/{score.total}</b>
                      </> : <small className="px-bar-self">Auto-entraînement</small>}
                    </li>
                  );
                })}
              </ul>
            </section>
            <section className="kit-card" aria-labelledby="px-skills-title">
              <h2 id="px-skills-title" className="px-card-title">Par compétence</h2>
              <ul className="px-bars">
                {Object.entries(result.competences).map(([name, score]) => (
                  <li key={name}>
                    <span className="px-bar-name">{competenceLabels[name] ?? name}</span>
                    <span className="px-bar" aria-hidden="true"><span className={score.percent >= exam.definition.passPercent ? 'is-ok' : 'is-low'} style={{ width: `${Math.max(3, score.percent)}%` }} /></span>
                    <b>{score.percent} %</b>
                  </li>
                ))}
              </ul>
            </section>
          </div>
          {exam.review
            ? <ExamCorrection exam={exam} review={exam.review} />
            : <Callout tone="info" title="Corrigé indisponible pour le moment">Vos scores par partie indiquent quoi revoir ; le corrigé détaillé s’affichera ici dès que le service le proposera.</Callout>}
          {/* Entraînement corrigé : invitation discrète à le noter (EVO-091). */}
          <RatingPrompt token={token} target={examTarget(`entrainement-${exam.levelCode}`, `Entraînement · ${examKindLabels[exam.kind]} ${exam.levelCode}`, exam.levelCode)} />
          <AdSlot placement="examens" />
        </div>
      ) : (
        <div className="px-sheet">
          <nav className="px-parts" aria-label="Parties de l’entraînement">
            <ol>
              {parts.map((part, index) => {
                const Icon = partIcons[part.competence] ?? BookOpen;
                const graded = part.mode === 'closed' && !part.selfPractice;
                const done = part.questions.filter((question) => exam.answers[part.id]?.[question.id]).length;
                const complete = graded && done === part.questions.length;
                return (
                  <li key={part.id}>
                    <button type="button" className={`px-part-pill${complete ? ' is-complete' : ''}${graded ? '' : ' is-self'}`}
                      onClick={() => document.getElementById(`px-section-${part.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                      <span className={`px-pill-icon is-${part.competence}`} aria-hidden="true">{complete ? <Check size={13} strokeWidth={2.25} /> : <Icon size={14} />}</span>
                      <span className="px-pill-text"><small>Partie {index + 1}</small>{competenceLabels[part.competence] ?? part.competence}</span>
                      <span className="px-pill-count">{graded ? `${done}/${part.questions.length}` : 'Libre'}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
          {parts.map((part, index) => {
            const Icon = partIcons[part.competence] ?? BookOpen;
            const done = part.questions.filter((question) => exam.answers[part.id]?.[question.id]).length;
            const graded = part.mode === 'closed' && !part.selfPractice;
            return (
              <section key={part.id} id={`px-section-${part.id}`} className="px-part" aria-labelledby={`px-part-${part.id}`}>
                <header className="px-part-head">
                  <span className={`px-part-icon is-${part.competence}`} aria-hidden="true"><Icon size={20} /></span>
                  <div><p className="px-part-kicker">Partie {index + 1} sur {parts.length} · {competenceLabels[part.competence] ?? part.competence}</p><h2 id={`px-part-${part.id}`}>{part.title}</h2></div>
                  {graded
                    ? <Badge tone={done === part.questions.length ? 'green' : 'neutral'}>{done === part.questions.length ? <><Check size={13} strokeWidth={2.25} aria-hidden="true" /> Complète</> : `${done}/${part.questions.length}`}</Badge>
                    : <Badge tone="violet">Auto-entraînement</Badge>}
                </header>
                {part.instructions && (
                  <div className="px-instructions">
                    <ConsigneText fr={part.instructions} de={part.instructionsDe} render={(text) => <LessonContent text={text} compact />} />
                  </div>
                )}
                <PartMedia part={part} exam={exam} />
                {graded ? (
                  <div className="px-questions">
                    {part.questions.map((question, position) => (
                      <QuestionCard key={question.id} index={position} prompt={question.prompt} promptDe={question.promptDe} name={`${part.id}-${question.id}`}
                        options={question.options.map((option) => ({ id: option.id, text: option.label }))}
                        value={exam.answers[part.id]?.[question.id]} missing={missing.includes(`${part.id}/${question.id}`)}
                        onChoose={(optionId) => answer(part, question.id, optionId)} />
                    ))}
                  </div>
                ) : (
                  <Callout tone="tip" title={part.mode === 'oral' ? 'À vous de parler' : part.mode === 'written' ? 'À vous d’écrire' : 'À travailler seul'}>
                    Cette partie n’est pas corrigée pendant l’entraînement. {part.mode === 'oral'
                      ? 'Entraînez-vous à voix haute, en vous chronométrant, puis réécoutez les modèles des leçons.'
                      : 'Rédigez votre texte sur papier ou dans un brouillon, puis relisez-le avec les leçons du module.'}
                    {part.criteria.length > 0 && <> Critères : {part.criteria.map((criterion) => germanOf(criterion.label)).join(', ')}.</>}
                  </Callout>
                )}
              </section>
            );
          })}
          <div className="px-actionbar">
            {errorBox}
            <div className="px-actionbar-row">
              <div className="px-actionbar-info">
                <ProgressRing value={questions.length ? (answered / questions.length) * 100 : 0} size={44} stroke={5} label={`${answered} réponses sur ${questions.length}`}>
                  <small className="lib-ring-mini">{answered}</small>
                </ProgressRing>
                <span><strong>{answered}/{questions.length} réponses</strong><SaveState status={save} /></span>
              </div>
              <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={askSubmit}>
                {busy ? <LoaderCircle size={18} className="ld-spin" aria-hidden="true" /> : <Send size={18} aria-hidden="true" />} {busy ? 'Remise…' : 'Remettre mon entraînement'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirming && exam.status === 'in_progress' && (
        <Dialog title="Remettre votre entraînement ?" onClose={() => setConfirming(false)}>
          <div className="px-confirm">
            {missing.length
              ? <Callout tone="warning" title={`${missing.length} question${missing.length > 1 ? 's' : ''} sans réponse`}>Une question sans réponse compte comme une erreur.</Callout>
              : <Callout tone="success" title="Toutes les questions ont une réponse">Votre score et le corrigé s’afficheront tout de suite.</Callout>}
            <p className="muted"><Target size={14} aria-hidden="true" /> Après la remise, un nouvel essai sera possible au bout de 12 heures.</p>
            <div className="px-confirm-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}><ClipboardCheck size={16} aria-hidden="true" /> Continuer</button>
              <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy}><Send size={16} aria-hidden="true" /> Remettre</button>
            </div>
          </div>
        </Dialog>
      )}
      {exam.status === 'submitted' && !result && <Callout tone="success" title="Entraînement remis"><CheckCircle2 size={14} aria-hidden="true" /> Le score sera bientôt disponible.</Callout>}
      </ConsigneLanguageProvider>
    </div>
  );
}
