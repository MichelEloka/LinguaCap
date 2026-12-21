/**
 * Questions sur un élément du cours (EVO-013), côté activité. `QuestionAnchorsProvider` entoure une activité (séance,
 * bibliothèque, espace exercices) ; `LessonContent`, les questions d'exercice et les supports rendent après chaque
 * élément un `<AnchorSlot anchor=… />`, qui ne rend rien hors de ce contexte.
 *
 * - Élève (`mode="ask"`) : « Poser une question » en tête d'activité active un mode question qui montre un bouton « ? »
 *   au bord de chaque bloc, question et support ; le choix ouvre un panneau qui cite l'élément. Sous l'élément s'affiche
 *   ensuite « Votre question · en attente », puis la réponse dépliable (« Je n'ai pas compris », « Résolu »).
 *   Une question dont l'élément n'existe plus va dans l'encart « Sur une version précédente de cette activité ».
 * - Personnel (`mode="highlight"`) : « Voir dans l'activité » marque l'élément de la question choisie (`focus`) ou d'un
 *   signalement (`mark`).
 * - Signalement (EVO-048) : « Signaler », à côté de « Poser une question », active le même mode de choix avec un drapeau
 *   au bord de chaque élément ; « Toute l'activité » dans la barre du bas ; le choix ouvre `ReportDialog`.
 */
import { createPortal } from 'react-dom';
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Check, CheckCircle2, ChevronDown, CircleHelp, Clock3, Flag, HelpCircle, LayoutList, MessageCircleQuestion, MessageSquareReply, RotateCcw, Send, X,
} from 'lucide-react';
import { Drawer, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  anchorKindLabels, questionLimits, sameAnchor, type AskQuestionRequest, type CourseQuestion, type QuestionAnchor, type QuestionContext,
  type QuestionList, type QuestionMessage,
} from '../../integration/exchanges';
import type { Moderated } from '../../integration/reports';
import type { TeacherCard } from '../../integration/v2';
import { ModeratedText, ReportLink } from '../reports/ReportActions';
import { ReportDialog } from '../reports/ReportDialog';
import { notifyAttentionChanged, useAttention } from './attention';
import { errorText, firstNameOf, newClientId, shortMoment } from './common';
import './exchanges.css';
import { useLiveTick } from '../../integration/live';

export interface ActivityRef { trackVersionId: string; activityId: string; title: string }

/** Élément marqué dans « Voir dans l'activité » : question d'un élève ou signalement. */
export interface AnchorMark { id: string; anchor: QuestionAnchor; title: string; text: string; tone: 'question' | 'report' }

/** Mode de choix d'un élément : poser une question, ou signaler un problème. */
type Picking = 'ask' | 'report' | null;

interface AnchorsValue {
  mode: 'ask' | 'highlight';
  picking: Picking;
  register: (id: string, anchor: QuestionAnchor) => void;
  unregister: (id: string) => void;
  questionsAt: (id: string) => CourseQuestion[];
  highlighted: (id: string) => AnchorMark | null;
  pick: (anchor: QuestionAnchor) => void;
  replace: (question: CourseQuestion) => void;
  token: string;
}
const AnchorsContext = createContext<AnchorsValue | null>(null);

const delayText = (hours: number | null | undefined) => hours ? hours >= 168 ? 'une semaine' : `${hours} h` : null;

/** Affectation des questions aux emplacements rendus : identifiant ou extrait (empreinte), sinon position, sinon encart. */
function assign<T extends { anchor: QuestionAnchor }>(questions: T[], slots: Map<string, QuestionAnchor>) {
  const bySlot = new Map<string, T[]>();
  const orphans: T[] = [];
  const whole: T[] = [];
  const entries = [...slots.entries()];
  for (const question of questions) {
    if (question.anchor.kind === 'activity') { whole.push(question); continue; }
    const exact = entries.find(([, anchor]) => sameAnchor(question.anchor, anchor) === 'exact');
    const near = exact ?? entries.find(([, anchor]) => anchor.kind === question.anchor.kind && question.anchor.kind !== 'question'
      && question.anchor.index !== null && anchor.index === question.anchor.index);
    if (near) bySlot.set(near[0], [...(bySlot.get(near[0]) ?? []), question]);
    else orphans.push(question);
  }
  return { bySlot, orphans, whole };
}

/** Vrai dans une activité où les questions sur le cours s'affichent (emplacements actifs). */
export function useAnchorsActive() {
  return useContext(AnchorsContext) !== null;
}

/**
 * En-tête d'activité : « Poser une question » et « Signaler » (mode de choix d'un élément, l'un ou l'autre). Rendu par les
 * hôtes (séance, bibliothèque, exercices) sans autre changement.
 */
export function QuestionModeButton() {
  const context = useContext(AnchorsContext) as (AnchorsValue & { toggle?: (mode: 'ask' | 'report') => void }) | null;
  if (!context || context.mode !== 'ask' || !context.toggle) return null;
  const { picking, toggle } = context;
  return (
    <span className="rp-head-actions">
      <button type="button" className={`btn btn-sm ${picking === 'ask' ? 'btn-primary' : 'btn-soft'} ex-ask-toggle`} aria-pressed={picking === 'ask'}
        onClick={() => toggle('ask')}>
        <MessageCircleQuestion size={16} aria-hidden="true" /> {picking === 'ask' ? 'Terminer' : 'Poser une question'}
      </button>
      <button type="button" className={`btn btn-sm ${picking === 'report' ? 'btn-primary is-on' : 'btn-ghost'} rp-report-toggle`} aria-pressed={picking === 'report'}
        title="Signaler un problème dans cette activité" onClick={() => toggle('report')}>
        <Flag size={15} aria-hidden="true" /> {picking === 'report' ? 'Terminer' : 'Signaler'}
      </button>
    </span>
  );
}

/** Emplacement d'une ancre : bouton « ? » ou drapeau en mode de choix, questions de l'élève sur cet élément, ou marque du personnel. */
export function AnchorSlot({ anchor }: { anchor: QuestionAnchor }) {
  const context = useContext(AnchorsContext);
  const id = useId();
  const { kind, ref, index, excerpt } = anchor;
  useEffect(() => {
    if (!context) return;
    context.register(id, { kind, ref, index, excerpt });
    return () => context.unregister(id);
  }, [context?.register, context?.unregister, id, kind, ref, index, excerpt]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!context) return null;
  if (context.mode === 'highlight') {
    const mark = context.highlighted(id);
    return mark ? <HighlightMark mark={mark} /> : null;
  }
  const questions = context.questionsAt(id);
  if (!context.picking && !questions.length) return null;
  const label = kind === 'question' ? 'cette question' : kind === 'media' ? 'ce support' : 'ce passage';
  const quoted = excerpt ? ` : « ${excerpt.slice(0, 60)}${excerpt.length > 60 ? '…' : ''} »` : '';
  return (
    <div className={`ex-slot${context.picking ? ' is-asking' : ''}`}>
      {context.picking === 'ask' && (
        <button type="button" className="ex-slot-ask" onClick={() => context.pick({ kind, ref, index, excerpt })}
          aria-label={`Poser une question sur ${label}${quoted}`} title={`Poser une question sur ${label}`}>
          <HelpCircle size={18} aria-hidden="true" />
        </button>
      )}
      {context.picking === 'report' && (
        <button type="button" className="ex-slot-ask rp-slot-flag" onClick={() => context.pick({ kind, ref, index, excerpt })}
          aria-label={`Signaler ${label}${quoted}`} title={`Signaler ${label}`}>
          <Flag size={17} aria-hidden="true" />
        </button>
      )}
      {questions.map((question) => <AnchoredQuestion key={question.id} question={question} />)}
    </div>
  );
}

function HighlightMark({ mark }: { mark: AnchorMark }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, []);
  const Icon = mark.tone === 'report' ? Flag : CircleHelp;
  return (
    <div ref={ref} className={`ex-highlight${mark.tone === 'report' ? ' rp-highlight' : ''}`} role="note">
      <Icon size={16} aria-hidden="true" />
      <p><strong>{mark.title}</strong><span>{mark.text}</span></p>
    </div>
  );
}

/** Marque d'une question d'élève (« Question de Yanis ici »). */
const questionMark = (question: CourseQuestion): AnchorMark => ({
  id: question.id, anchor: question.anchor, title: `Question de ${firstNameOf(question.learnerName)} ici`, text: question.messages[0]?.text ?? '', tone: 'question',
});
const isHidden = (message: QuestionMessage) => (message as QuestionMessage & Moderated).hidden === true;

/** Question de l'élève sous son élément : état, réponse dépliable, relance et clôture. */
export function AnchoredQuestion({ question }: { question: CourseQuestion }) {
  const context = useContext(AnchorsContext);
  const toast = useToast();
  const [open, setOpen] = useState(question.unseen);
  const [followUp, setFollowUp] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const staff = question.messages.filter((message) => message.authorRole !== 'learner');
  const answer = staff.at(-1);
  const markedRef = useRef(false);
  const token = context?.token ?? '';

  useEffect(() => {
    if (!open || !question.unseen || markedRef.current || !token) return;
    markedRef.current = true;
    requestApi<CourseQuestion>(`/questions/${question.id}/read`, token, { method: 'POST', body: {} })
      .then((updated) => { context?.replace(updated); notifyAttentionChanged(); }, () => { markedRef.current = false; });
  }, [open, question.unseen, question.id, token, context]);

  async function act(path: 'messages' | 'close', body: object, done: string) {
    if (!token) return;
    setBusy(true);
    try {
      const updated = path === 'messages'
        ? await requestApi<CourseQuestion>(`/questions/${question.id}/messages`, token, { method: 'POST', body })
        : await requestApi<CourseQuestion>(`/questions/${question.id}/close`, token, { method: 'POST', body: {} });
      context?.replace(updated);
      setFollowUp(null);
      toast(done);
      notifyAttentionChanged();
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setBusy(false);
    }
  }

  const state = question.status === 'closed' ? 'closed' : answer && question.status === 'answered' ? 'answered' : 'open';
  const title = state === 'closed' ? 'Question résolue' : state === 'answered' ? `Réponse de ${answer?.authorName}` : 'Votre question · en attente';
  const Icon = state === 'closed' ? CheckCircle2 : state === 'answered' ? MessageSquareReply : Clock3;
  return (
    <div className={`ex-aq is-${state}${open ? ' is-open' : ''}`}>
      <button type="button" className="ex-aq-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="ex-aq-icon" aria-hidden="true"><Icon size={15} /></span>
        <span className="ex-aq-title">{title}{question.unseen && state === 'answered' && <b className="ex-new">Nouveau</b>}</span>
        <small>{shortMoment(question.updatedAt)}</small>
        <ChevronDown className="ex-aq-chevron" size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="ex-aq-body">
          <ol className="ex-aq-thread">
            {question.messages.map((message) => (
              <li key={message.id} className={message.authorRole === 'learner' ? 'is-learner' : 'is-staff'}>
                <span className="ex-aq-author rp-author-line">
                  <span>{message.authorRole === 'learner' ? 'Vous' : message.authorName}</span>
                  {!message.mine && !isHidden(message) && token && (
                    <ReportLink token={token} description={`Signaler la réponse de ${message.authorName}`}
                      target={{ kind: 'question_message', questionMessageId: message.id, excerpt: message.text, authorName: message.authorName }} />
                  )}
                </span>
                <ModeratedText text={message.text} hidden={isHidden(message)} />
              </li>
            ))}
          </ol>
          {question.canReply && question.status !== 'closed' && (
            followUp !== null ? (
              <form className="ex-aq-follow" onSubmit={(event) => { event.preventDefault(); if (followUp.trim()) void act('messages', { text: followUp.trim(), clientId: newClientId() }, 'Relance envoyée.'); }}>
                <label><span className="sr-only">Ce que vous n’avez pas compris</span>
                  <textarea rows={2} maxLength={questionLimits.question} value={followUp} autoFocus placeholder="Qu’est-ce qui reste flou ?"
                    onChange={(event) => setFollowUp(event.target.value)} /></label>
                <div className="ex-aq-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFollowUp(null)}>Annuler</button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !followUp.trim()}><Send size={14} aria-hidden="true" /> Envoyer</button>
                </div>
              </form>
            ) : (
              <div className="ex-aq-actions">
                {state === 'answered' && <button type="button" className="btn btn-outline btn-sm" onClick={() => setFollowUp('')}><RotateCcw size={14} aria-hidden="true" /> Je n’ai pas compris</button>}
                <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={() => void act('close', {}, 'Question marquée résolue.')}>
                  <Check size={14} aria-hidden="true" /> Résolu</button>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}

/** Panneau de saisie : élément cité, question (1 à 1 000 caractères), délai de réponse habituel. */
function AskDrawer({ anchor, activity, token, context, sessionId, onClose, onAsked }: {
  anchor: QuestionAnchor; activity: ActivityRef; token: string; context: QuestionContext; sessionId: string | null;
  onClose: () => void; onAsked: (question: CourseQuestion) => void;
}) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [teacher, setTeacher] = useState<TeacherCard | null | undefined>(undefined);
  const clientId = useRef(newClientId());

  useEffect(() => {
    let active = true;
    requestApi<TeacherCard | null>('/me/teacher', token).then((card) => { if (active) setTeacher(card); }, () => { if (active) setTeacher(null); });
    return () => { active = false; };
  }, [token]);

  async function submit() {
    const value = text.trim();
    if (!value) { setError('Écrivez votre question.'); return; }
    setBusy(true);
    setError('');
    const body: AskQuestionRequest = { trackVersionId: activity.trackVersionId, activityId: activity.activityId, anchor, context, sessionId, text: value, clientId: clientId.current };
    try {
      const question = await requestApi<CourseQuestion>('/questions', token, { method: 'POST', body });
      onAsked(question);
      toast(teacher ? `Question envoyée à ${teacher.displayName}.` : 'Question envoyée.');
      notifyAttentionChanged();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  const delay = delayText(teacher?.gradingDelayHours);
  return (
    <Drawer title="Poser une question" description={activity.title} onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy || !text.trim()}><Send size={16} aria-hidden="true" /> {busy ? 'Envoi…' : 'Envoyer'}</button>
      </>}>
      <figure className="ex-quote">
        <figcaption>{anchorKindLabels[anchor.kind]}</figcaption>
        {anchor.kind === 'activity' ? <p>{activity.title}</p> : <blockquote>{anchor.excerpt || '—'}</blockquote>}
      </figure>
      <div className="field">
        <label htmlFor="ex-ask-text">Votre question</label>
        <textarea id="ex-ask-text" rows={5} maxLength={questionLimits.question} value={text} autoFocus
          placeholder="Par exemple : pourquoi emploie-t-on « sein » ici ?" onChange={(event) => { setText(event.target.value); setError(''); }} />
        <small className="ex-field-hint">{text.length} / {questionLimits.question}</small>
      </div>
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      <p className="ex-ask-note">
        <HelpCircle size={15} aria-hidden="true" />
        <span>
          {teacher ? `${teacher.displayName} vous répond ici, sous l’élément cité.` : teacher === null
            ? 'Votre correcteur ou l’équipe LinguaKarl vous répond ici, sous l’élément cité.' : 'La réponse s’affichera ici, sous l’élément cité.'}
          {delay && <strong> Délai de réponse habituel : {delay}.</strong>}
          <small>Votre question reste privée : seuls vous et la personne qui vous accompagne la voient.</small>
        </span>
      </p>
    </Drawer>
  );
}

/**
 * Contexte des questions d'une activité. `mode="ask"` (élève) : lecture de ses questions sur l'activité (toutes versions du
 * niveau), mode question ou signalement, saisie. `mode="highlight"` (personnel) : `focus` est la question à montrer dans
 * l'activité, ou `mark` l'élément d'un signalement.
 */
export function QuestionAnchorsProvider({ token, activity, context = 'library', sessionId = null, mode = 'ask', focus = null, mark = null, children }: {
  token: string; activity: ActivityRef | null; context?: QuestionContext; sessionId?: string | null; mode?: 'ask' | 'highlight';
  focus?: CourseQuestion | null; mark?: AnchorMark | null; children: ReactNode;
}) {
  const [questions, setQuestions] = useState<CourseQuestion[]>([]);
  const [picking, setPicking] = useState<Picking>(null);
  const [draft, setDraft] = useState<{ anchor: QuestionAnchor; purpose: 'ask' | 'report' } | null>(null);
  const [version, setVersion] = useState(0);
  const slots = useRef(new Map<string, QuestionAnchor>());
  const attention = useAttention();
  const answersSignal = attention.count('answers');
  const key = activity ? `${activity.trackVersionId}/${activity.activityId}` : '';
  // EVO-080 : question posée ou réponse reçue (sur un autre appareil aussi) : relues en direct.
  const live = useLiveTick(['questions'], { enabled: mode === 'ask' && Boolean(activity) });

  useEffect(() => {
    if (mode !== 'ask' || !activity) return;
    let active = true;
    const query = `trackVersionId=${encodeURIComponent(activity.trackVersionId)}&activityId=${encodeURIComponent(activity.activityId)}`;
    requestApi<QuestionList>(`/questions?${query}`, token).then((list) => { if (active) setQuestions(list.questions); }, () => undefined);
    return () => { active = false; };
  }, [token, key, mode, answersSignal, live]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setPicking(null); setDraft(null); }, [key]);

  // Échap quitte le mode de choix.
  useEffect(() => {
    if (!picking) return;
    const leave = (event: KeyboardEvent) => { if (event.key === 'Escape' && !draft) setPicking(null); };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [picking, draft]);

  const register = useCallback((id: string, anchor: QuestionAnchor) => {
    const known = slots.current.get(id);
    if (known && known.kind === anchor.kind && known.ref === anchor.ref && known.index === anchor.index && known.excerpt === anchor.excerpt) return;
    slots.current.set(id, anchor);
    setVersion((value) => value + 1);
  }, []);
  const unregister = useCallback((id: string) => {
    if (slots.current.delete(id)) setVersion((value) => value + 1);
  }, []);

  const focusMark = mode === 'highlight' ? mark ?? (focus ? questionMark(focus) : null) : null;
  const markKey = focusMark ? `${focusMark.id}/${focusMark.anchor.kind}/${focusMark.anchor.ref}/${focusMark.anchor.index}` : '';
  const placement = useMemo(() => assign(mode === 'ask' ? questions : [], slots.current), [mode, questions, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const marks = useMemo(() => assign(focusMark ? [focusMark] : [], slots.current), [markKey, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const replace = useCallback((question: CourseQuestion) => {
    setQuestions((list) => list.some((item) => item.id === question.id) ? list.map((item) => item.id === question.id ? question : item) : [question, ...list]);
  }, []);

  const value = useMemo<AnchorsValue & { toggle: (next: 'ask' | 'report') => void }>(() => ({
    mode, picking, token, register, unregister, replace,
    questionsAt: (id) => placement.bySlot.get(id) ?? [],
    highlighted: (id) => marks.bySlot.get(id)?.[0] ?? null,
    pick: (anchor) => setDraft(picking ? { anchor, purpose: picking } : null),
    toggle: (next) => setPicking((current) => current === next ? null : next),
  }), [mode, picking, token, register, unregister, replace, placement, marks]);

  if (!activity) return <>{children}</>;
  const leftovers = [...placement.whole, ...placement.orphans];
  const whole: QuestionAnchor = { kind: 'activity', ref: null, index: null, excerpt: '' };
  return (
    <AnchorsContext.Provider value={value}>
      {mode === 'ask' && picking === 'ask' && createPortal(
        <div className="ex-ask-banner" role="status">
          <span className="ex-ask-banner-icon" aria-hidden="true"><MessageCircleQuestion size={18} /></span>
          <p><strong>Mode question</strong><span>Touchez <b className="ex-inline-q">?</b> à côté d’un passage, d’une question ou d’un support.</span></p>
          <div className="ex-ask-banner-actions">
            <button type="button" className="btn btn-soft btn-sm" onClick={() => setDraft({ anchor: whole, purpose: 'ask' })}>
              <LayoutList size={15} aria-hidden="true" /> Toute l’activité</button>
            <button type="button" className="icon-button" onClick={() => setPicking(null)} aria-label="Quitter le mode question"><X size={18} aria-hidden="true" /></button>
          </div>
        </div>,
        // Barre flottante en bas de l'écran (hors de la zone animée de l'espace) : la page ne bouge pas.
        document.body,
      )}
      {mode === 'ask' && picking === 'report' && createPortal(
        <div className="ex-ask-banner rp-banner" role="status">
          <span className="ex-ask-banner-icon" aria-hidden="true"><Flag size={18} /></span>
          <p><strong>Signaler un problème</strong><span>Touchez <b className="rp-inline-flag"><Flag size={11} aria-hidden="true" /></b> à côté de l’élément en cause, ou choisissez toute l’activité.</span></p>
          <div className="ex-ask-banner-actions">
            <button type="button" className="btn btn-soft btn-sm" onClick={() => setDraft({ anchor: whole, purpose: 'report' })}>
              <LayoutList size={15} aria-hidden="true" /> Toute l’activité</button>
            <button type="button" className="icon-button" onClick={() => setPicking(null)} aria-label="Quitter le mode signalement"><X size={18} aria-hidden="true" /></button>
          </div>
        </div>,
        document.body,
      )}
      {mode === 'highlight' && focusMark && focusMark.anchor.kind !== 'activity' && marks.orphans.length > 0 && (
        <div className={`ex-highlight is-orphan${focusMark.tone === 'report' ? ' rp-highlight' : ''}`} role="note">
          <CircleHelp size={16} aria-hidden="true" />
          <p><strong>Élément absent de cette version</strong><span>« {focusMark.anchor.excerpt} »</span></p>
        </div>
      )}
      {mode === 'highlight' && focusMark?.tone === 'report' && focusMark.anchor.kind === 'activity' && (
        <div className="ex-highlight is-orphan rp-highlight" role="note">
          <Flag size={16} aria-hidden="true" />
          <p><strong>{focusMark.title}</strong><span>{focusMark.text}</span></p>
        </div>
      )}
      {children}
      {mode === 'ask' && leftovers.length > 0 && (
        <section className="ex-leftovers" aria-label="Vos questions sur cette activité">
          {placement.whole.length > 0 && <>
            <h3><MessageCircleQuestion size={16} aria-hidden="true" /> Vos questions sur cette activité</h3>
            {placement.whole.map((question) => <AnchoredQuestion key={question.id} question={question} />)}
          </>}
          {placement.orphans.length > 0 && <>
            <h3><CircleHelp size={16} aria-hidden="true" /> Sur une version précédente de cette activité</h3>
            {placement.orphans.map((question) => (
              <div key={question.id} className="ex-orphan">
                <blockquote>{question.anchor.excerpt || anchorKindLabels[question.anchor.kind]}</blockquote>
                <AnchoredQuestion question={question} />
              </div>
            ))}
          </>}
        </section>
      )}
      {draft?.purpose === 'ask' && (
        <AskDrawer anchor={draft.anchor} activity={activity} token={token} context={context} sessionId={sessionId} onClose={() => setDraft(null)}
          onAsked={(question) => { replace(question); setDraft(null); setPicking(null); }} />
      )}
      {draft?.purpose === 'report' && (
        <ReportDialog token={token} onClose={() => setDraft(null)} onSent={() => setPicking(null)}
          target={{ kind: 'activity', activity, anchor: draft.anchor, context, sessionId }} />
      )}
    </AnchorsContext.Provider>
  );
}
