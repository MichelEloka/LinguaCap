/**
 * Questions sur le cours (EVO-013), côté listes : boîte « Questions » du personnel (/espace/questions : Ouvertes,
 * Répondues, Closes, filtre par élève, « Voir dans l'activité », « Répondre »), « Mes questions » de l'élève (même adresse),
 * carte « Questions des élèves » de l'accueil professeur et onglet « Questions » de la fiche élève. Chaque message de
 * l'autre partie peut être signalé (EVO-048) ; un message masqué par la modération se lit comme tel. `ActivityPreviewDrawer`
 * (activité lue sans corrigé, élément marqué) sert aussi à la file des signalements.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, CircleCheck, CircleHelp, Eye, HelpCircle, MessageSquareReply, RotateCcw, Send } from 'lucide-react';
import { Badge, EmptyState, PageHeading } from '../../components/ui';
import { Callout, Card, Drawer, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  anchorKindLabels, contextLabels, questionLimits, questionStatusLabels, type CourseQuestion, type QuestionList, type QuestionMessage, type QuestionStatus,
} from '../../integration/exchanges';
import type { Moderated } from '../../integration/reports';
import type { LibraryActivity } from '../../integration/v2';
import { useLiveSignal } from '../../integration/live';
import { useRealtimeStatus } from '../../integration/realtime';
import { LessonContent } from '../pilot/LessonContent';
import { MediaSequence } from '../pilot/study-media';
import { BilingualText } from '../pilot/bilingual';
import { notifyAttentionChanged, useAttention } from './attention';
import { errorText, firstNameOf, fullMoment, newClientId, PersonAvatar, plural, shortMoment } from './common';
import { AnchorSlot, QuestionAnchorsProvider, type AnchorMark } from './QuestionAnchors';
import { ModeratedText, ReportLink } from '../reports/ReportActions';
import './exchanges.css';
import { OnlineBadge } from '../presence/OnlineBadge';

type Side = 'learner' | 'staff';

/** Questions lues en direct (relues quand la cloche signale un changement) ; `query` : paramètres sans « ? ». */
function useQuestions(token: string, query: string) {
  const attention = useAttention();
  const status = useRealtimeStatus();
  const signal = status === 'live' ? 'live' : `${attention.count('questions')}/${attention.count('answers')}`;
  const [questions, setQuestions] = useState<CourseQuestion[] | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  // Nouvelle question ou réponse (EVO-065) ; sans temps réel, la cloche sert de signal.
  useLiveSignal(['questions'], () => setReload((value) => value + 1));
  useEffect(() => {
    let active = true;
    requestApi<QuestionList>(`/questions?${query}`, token).then((list) => {
      if (!active) return;
      setError('');
      setQuestions(list.questions);
    }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, query, reload, signal]);
  const replace = useCallback((question: CourseQuestion) => {
    setQuestions((list) => list && list.map((item) => item.id === question.id ? question : item));
  }, []);
  return { questions, error, retry: () => setReload((value) => value + 1), replace };
}

function Excerpt({ question }: { question: CourseQuestion }) {
  return (
    <figure className="ex-quote is-compact">
      <figcaption>{anchorKindLabels[question.anchor.kind]}</figcaption>
      {question.anchor.kind === 'activity' ? <p>{question.activityTitle}</p> : <blockquote><BilingualText text={question.anchor.excerpt} /></blockquote>}
    </figure>
  );
}

const isHidden = (message: QuestionMessage) => (message as QuestionMessage & Moderated).hidden === true;

function Conversation({ question, side, token }: { question: CourseQuestion; side: Side; token?: string }) {
  return (
    <ol className="ex-aq-thread">
      {question.messages.map((message) => {
        // Signaler : un message de l'autre partie (réponse pour l'élève, question pour le personnel), encore visible.
        const other = side === 'learner' ? message.authorRole !== 'learner' : message.authorRole === 'learner';
        return (
          <li key={message.id} className={message.authorRole === 'learner' ? 'is-learner' : 'is-staff'}>
            <span className="ex-aq-author rp-author-line">
              <span>{message.authorRole === 'learner' ? side === 'learner' ? 'Vous' : message.authorName : message.mine ? 'Vous' : message.authorName}
                <time dateTime={message.sentAt} title={fullMoment(message.sentAt)}> · {shortMoment(message.sentAt)}</time></span>
              {token && other && !message.mine && !isHidden(message) && (
                <ReportLink token={token} description={`Signaler ${side === 'learner' ? 'la réponse' : 'le message'} de ${message.authorName}`}
                  target={{ kind: 'question_message', questionMessageId: message.id, excerpt: message.text, authorName: message.authorName }} />
              )}
            </span>
            <ModeratedText text={message.text} hidden={isHidden(message)} />
          </li>
        );
      })}
    </ol>
  );
}

function QuestionCard({ question, side, token, onReply, onView }: {
  question: CourseQuestion; side: Side; token: string; onReply?: () => void; onView?: () => void;
}) {
  const status = questionStatusLabels[question.status];
  return (
    <article className={`ex-qcard is-${question.status}${question.unseen ? ' is-unseen' : ''}`} aria-label={`Question de ${question.learnerName} sur « ${question.activityTitle} »`}>
      <header className="ex-qcard-head">
        {side === 'staff' && <PersonAvatar name={question.learnerName} size={40} />}
        <div className="ex-qcard-who">
          <strong>{side === 'staff' ? question.learnerName : question.activityTitle}</strong>
          {side === 'staff' && <OnlineBadge id={question.learnerId} />}
          <small>{side === 'staff' ? <>{question.activityTitle}</> : <>{contextLabels[question.context]}</>} · {question.levelCode} · {shortMoment(question.createdAt)}</small>
        </div>
        <span className="ex-qcard-tags">
          {question.unseen && <Badge tone="blue">{side === 'staff' ? 'Nouvelle' : 'Nouvelle réponse'}</Badge>}
          <Badge tone={status.tone}>{side === 'staff' ? status.staff : status.learner}</Badge>
        </span>
      </header>
      <Excerpt question={question} />
      <Conversation question={question} side={side} token={token} />
      <footer className="ex-qcard-actions">
        {side === 'staff' && onView && <button type="button" className="btn btn-ghost btn-sm" onClick={onView}><Eye size={15} aria-hidden="true" /> Voir dans l’activité</button>}
        {side === 'learner' && question.link && <Link className="btn btn-ghost btn-sm" to={question.link}><BookOpen size={15} aria-hidden="true" /> Voir dans l’activité</Link>}
        {side === 'staff' && !question.canReply && <small className="ex-qcard-readonly">Lecture seule : la personne qui suit cet élève répond.</small>}
        {side === 'staff' && onReply && question.canReply && question.status !== 'closed' && (
          <button type="button" className={`btn btn-sm ${question.status === 'open' ? 'btn-primary' : 'btn-outline'}`} onClick={onReply}>
            <MessageSquareReply size={15} aria-hidden="true" /> {question.status === 'open' ? 'Répondre' : 'Compléter la réponse'}
          </button>
        )}
      </footer>
    </article>
  );
}

/**
 * « Voir dans l'activité » : l'activité lue sans corrigé (bibliothèque), l'élément d'une question (`focus`) ou d'un
 * signalement (`mark`) marqué.
 */
export function ActivityPreviewDrawer({ token, trackVersionId, activityId, title, description, focus = null, mark = null, onClose }: {
  token: string; trackVersionId: string; activityId: string; title: string; description: string; focus?: CourseQuestion | null;
  mark?: AnchorMark | null; onClose: () => void;
}) {
  const [activity, setActivity] = useState<LibraryActivity | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    requestApi<LibraryActivity>(`/learning/library/${encodeURIComponent(trackVersionId)}/activities/${encodeURIComponent(activityId)}`, token)
      .then((view) => { if (active) setActivity(view); }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [trackVersionId, activityId, token, reload]);
  const renew = () => setReload((value) => value + 1);
  return (
    <Drawer wide title={title} description={description} onClose={onClose}>
      {error ? <p className="inline-message warning" role="alert">{error}</p> : !activity ? <SkeletonCard lines={6} label="Chargement de l’activité…" /> : (
        <QuestionAnchorsProvider token={token} mode="highlight" focus={focus} mark={mark}
          activity={{ trackVersionId: activity.trackVersionId, activityId: activity.id, title: activity.title }}>
          <div className="ex-preview">
            <MediaSequence placements={activity.placements.filter((placement) => !placement.questionId)} onRenew={renew} />
            {activity.lesson?.description && <LessonContent text={activity.lesson.description} anchors />}
            {activity.questions.length > 0 && (
              <ol className="ex-preview-questions">
                {activity.questions.map((item, index) => (
                  <li key={item.id}>
                    <p><span className="ex-preview-number">{index + 1}</span><BilingualText text={item.prompt} /></p>
                    <AnchorSlot anchor={{ kind: 'question', ref: item.id, index, excerpt: item.prompt }} />
                  </li>
                ))}
              </ol>
            )}
          </div>
        </QuestionAnchorsProvider>
      )}
    </Drawer>
  );
}

function ReplyDrawer({ question, token, onClose, onDone }: { question: CourseQuestion; token: string; onClose: () => void; onDone: (question: CourseQuestion) => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [clientId] = useState(newClientId);

  useEffect(() => {
    if (!question.unseen) return;
    requestApi<CourseQuestion>(`/questions/${question.id}/read`, token, { method: 'POST', body: {} })
      .then((updated) => { onDone(updated); notifyAttentionChanged(); }, () => undefined);
  }, [question.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(path: 'messages' | 'close') {
    if (path === 'messages' && !text.trim()) { setError('Écrivez votre réponse.'); return; }
    setBusy(true);
    setError('');
    try {
      const updated = path === 'messages'
        ? await requestApi<CourseQuestion>(`/questions/${question.id}/messages`, token, { method: 'POST', body: { text: text.trim(), clientId } })
        : await requestApi<CourseQuestion>(`/questions/${question.id}/close`, token, { method: 'POST', body: {} });
      onDone(updated);
      toast(path === 'messages' ? `Réponse envoyée à ${question.learnerName}.` : 'Question close.');
      notifyAttentionChanged();
      onClose();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <Drawer title={`Répondre à ${question.learnerName}`} description={`${question.activityTitle} · ${question.levelCode}`} onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={() => void send('close')} disabled={busy} title="Clore la question sans répondre">Clore</button>
        <button type="button" className="btn btn-primary" onClick={() => void send('messages')} disabled={busy || !text.trim()}><Send size={16} aria-hidden="true" /> {busy ? 'Envoi…' : 'Envoyer'}</button>
      </>}>
      <Excerpt question={question} />
      <Conversation question={question} side="staff" token={token} />
      <div className="field">
        <label htmlFor="ex-reply-text">Votre réponse</label>
        <textarea id="ex-reply-text" rows={7} maxLength={questionLimits.answer} value={text} autoFocus
          placeholder={`Expliquez simplement, avec un exemple si possible. ${firstNameOf(question.learnerName)} lira la réponse sous l’élément cité.`}
          onChange={(event) => { setText(event.target.value); setError(''); }} />
        <small className="ex-field-hint">{text.length} / {questionLimits.answer.toLocaleString('fr-FR')}</small>
      </div>
      {error && <p className="inline-message warning" role="alert">{error}</p>}
    </Drawer>
  );
}

type Filter = QuestionStatus;

/** Liste de questions du personnel (page, fiche élève) : filtres, réponse et lecture dans l'activité. */
function StaffQuestionList({ token, learnerId, showLearnerFilter }: { token: string; learnerId?: string; showLearnerFilter: boolean }) {
  const [params, setParams] = useSearchParams();
  const { questions, error, retry, replace } = useQuestions(token, learnerId ? `learnerId=${encodeURIComponent(learnerId)}` : '');
  const [filter, setFilter] = useState<Filter>('open');
  const [learner, setLearner] = useState('');
  const [viewing, setViewing] = useState<CourseQuestion | null>(null);
  const focusId = params.get('question');
  const replying = questions?.find((question) => question.id === focusId && question.canReply) ?? null;

  const counts = useMemo(() => ({
    open: questions?.filter((question) => question.status === 'open').length ?? 0,
    answered: questions?.filter((question) => question.status === 'answered').length ?? 0,
    closed: questions?.filter((question) => question.status === 'closed').length ?? 0,
  }), [questions]);
  const learners = useMemo(() => [...new Map((questions ?? []).map((question) => [question.learnerId, question.learnerName])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], 'fr')), [questions]);
  const shown = (questions ?? []).filter((question) => question.status === filter && (!learner || question.learnerId === learner));
  const openReply = (question: CourseQuestion | null) => {
    const next = new URLSearchParams(params);
    if (question) next.set('question', question.id); else next.delete('question');
    setParams(next, { replace: true });
  };

  if (error && !questions) {
    return (
      <div role="alert"><Callout tone="warning" title="Questions indisponibles"><p>{error}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={retry}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button></Callout></div>
    );
  }
  return (
    <div className="ex-questions">
      <div className="ex-questions-tools">
        <Segmented<Filter> label="État des questions" value={filter} onChange={setFilter} options={[
          { value: 'open', label: `Ouvertes${counts.open ? ` (${counts.open})` : ''}` },
          { value: 'answered', label: `Répondues${counts.answered ? ` (${counts.answered})` : ''}` },
          { value: 'closed', label: `Closes${counts.closed ? ` (${counts.closed})` : ''}` },
        ]} />
        {showLearnerFilter && learners.length > 1 && (
          <label className="ex-select"><span className="sr-only">Filtrer par élève</span>
            <select value={learner} onChange={(event) => setLearner(event.target.value)}>
              <option value="">Tous les élèves</option>
              {learners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
      </div>
      {!questions ? <SkeletonCard lines={4} label="Chargement des questions…" /> : shown.length === 0 ? (
        <Card>
          <EmptyState icon={filter === 'open' ? <CircleCheck size={26} /> : <CircleHelp size={26} />}
            title={filter === 'open' ? 'Aucune question en attente' : filter === 'answered' ? 'Aucune question répondue' : 'Aucune question close'}
            description={filter === 'open' ? 'Les questions de vos élèves sur un passage, une question ou un support du cours arriveront ici.' : undefined} />
        </Card>
      ) : (
        <div className="ex-qlist lc-stagger">
          {shown.map((question) => (
            <QuestionCard key={question.id} question={question} side="staff" token={token} onReply={() => openReply(question)} onView={() => setViewing(question)} />
          ))}
        </div>
      )}
      {replying && <ReplyDrawer key={replying.id} question={replying} token={token} onClose={() => openReply(null)} onDone={replace} />}
      {viewing && (
        <ActivityPreviewDrawer token={token} trackVersionId={viewing.trackVersionId} activityId={viewing.activityId} title={viewing.activityTitle}
          description={`${viewing.levelCode} · ${contextLabels[viewing.context]} · question de ${viewing.learnerName}`} focus={viewing} onClose={() => setViewing(null)} />
      )}
    </div>
  );
}

/** Onglet « Questions » de la fiche élève. */
export function StaffQuestionsTab({ token, learnerId }: { token: string; learnerId: string }) {
  return <div className="staff-page-body"><StaffQuestionList token={token} learnerId={learnerId} showLearnerFilter={false} /></div>;
}

/** « Mes questions » de l'élève : toutes ses questions, réponses lues à l'affichage. */
function LearnerQuestions({ token }: { token: string }) {
  const { questions, error, retry, replace } = useQuestions(token, '');
  const [filter, setFilter] = useState<'all' | QuestionStatus>('all');
  useEffect(() => {
    for (const question of questions ?? []) {
      if (!question.unseen) continue;
      requestApi<CourseQuestion>(`/questions/${question.id}/read`, token, { method: 'POST', body: {} })
        .then((updated) => { replace({ ...updated, unseen: true }); notifyAttentionChanged(); }, () => undefined);
    }
  }, [questions?.map((question) => `${question.id}:${question.unseen}`).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = (questions ?? []).filter((question) => filter === 'all' || question.status === filter);
  if (error && !questions) {
    return <div role="alert"><Callout tone="warning" title="Questions indisponibles"><p>{error}</p>
      <button type="button" className="btn btn-outline btn-sm" onClick={retry}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button></Callout></div>;
  }
  return (
    <div className="ex-questions">
      <div className="ex-questions-tools">
        <Segmented label="État des questions" value={filter} onChange={setFilter} options={[
          { value: 'all', label: 'Toutes' }, { value: 'open', label: 'En attente' }, { value: 'answered', label: 'Répondues' }, { value: 'closed', label: 'Résolues' },
        ]} />
      </div>
      {!questions ? <SkeletonCard lines={4} label="Chargement de vos questions…" /> : shown.length === 0 ? (
        <Card>
          <EmptyState icon={<HelpCircle size={26} />} title={questions.length ? 'Aucune question dans cette catégorie' : 'Aucune question pour le moment'}
            description="Dans une leçon ou un exercice, touchez « Poser une question » puis le « ? » à côté du passage qui vous pose problème."
            action={<Link className="btn btn-outline btn-sm" to="/espace/bibliotheque">Ouvrir la bibliothèque <ArrowRight size={15} aria-hidden="true" /></Link>} />
        </Card>
      ) : <div className="ex-qlist lc-stagger">{shown.map((question) => <QuestionCard key={question.id} question={question} side="learner" token={token} />)}</div>}
    </div>
  );
}

/** Page /espace/questions : boîte du personnel ou « Mes questions » de l'élève. */
export function QuestionsPage({ token, side }: { token: string; side: Side }) {
  return (
    <div className="ex-page staff-page">
      <PageHeading title={side === 'staff' ? 'Questions des élèves' : 'Mes questions'}
        description={side === 'staff' ? 'Questions posées sur un passage, une question ou un support du cours, les plus récentes d’abord.'
          : 'Vos questions sur le cours et les réponses reçues. Elles restent privées.'} />
      {side === 'staff' ? <StaffQuestionList token={token} showLearnerFilter /> : <LearnerQuestions token={token} />}
    </div>
  );
}

/** Carte « Questions des élèves » de l'accueil professeur : nombre en attente et trois dernières. */
export function StaffQuestionsCard({ token }: { token: string }) {
  const { questions: all, error } = useQuestions(token, 'status=open');
  if (error || !all) return null;
  // Seules les questions auxquelles ce compte répond (l'administration lit les autres sans y répondre).
  const questions = all.filter((question) => question.canReply);
  return (
    <Card title="Questions des élèves" description={questions.length ? plural(questions.length, 'question en attente', 'questions en attente') : 'Aucune question en attente'}
      icon={<HelpCircle size={18} />} flush className="ex-home-questions"
      action={<Link className="btn btn-ghost btn-sm" to="/espace/questions">Tout voir <ArrowRight size={16} aria-hidden="true" /></Link>}>
      {questions.length ? (
        <ul className="ex-home-qlist lc-stagger">
          {questions.slice(0, 3).map((question) => (
            <li key={question.id}>
              <Link className="ex-home-q" to={`/espace/questions?question=${question.id}`} aria-label={`Répondre à ${question.learnerName} : ${question.activityTitle}`}>
                <PersonAvatar name={question.learnerName} size={36} />
                <span className="ex-home-q-main">
                  <strong>{question.learnerName}<small> · {question.activityTitle}</small></strong>
                  <span translate="no">{question.messages.at(-1)?.text}</span>
                </span>
                <span className="ex-home-q-end">{question.unseen && <i className="ex-unread-dot" aria-hidden="true" />}<time dateTime={question.updatedAt}>{shortMoment(question.updatedAt)}</time></span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="ex-muted ex-home-q-empty">Les questions de vos élèves sur le cours s’afficheront ici.</p>}
    </Card>
  );
}
