/**
 * Séance de cartes : présente les cartes dans l'ordre du service, retourne la carte (bouton, clic, Espace ou Entrée),
 * note la réponse (boutons pleine largeur avec la prochaine échéance, touches 1 à 4), corrige aussitôt la face « genre »,
 * remet les cartes en étape (1 à 10 min) dans la même séance, enregistre chaque révision (POST …/review, idempotent par
 * `clientId`, nouvel essai puis retour de la carte si l'envoi échoue), permet de mettre une carte de côté (avec
 * « Annuler ») et termine par un bilan encourageant. EVO-124 : séance minutée (minuteur, « Séance terminée »,
 * « Continuer »), son automatique et exemples selon les réglages de l'élève.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, CheckCircle2, EyeOff, Flame, Keyboard, Layers, Plus, RotateCw, Timer, Trophy, Undo2 } from 'lucide-react';
import { StatCard } from '../../components/ui';
import { ProgressRing, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { isOfflineQueued } from '../../integration/offline';
import {
  cardGrades, cardHeadword, cardLimits, facetLabels, gradeLabels, gradePreviews, isCardReadable, localizedCard, notifyCardsChanged, outcomeFor,
  type CardContext, type CardGrade, type CardReviewResult, type CardsDeck, type CardsSummary, type ReviewCard,
} from '../../integration/cards';
import type { GermanArticle } from '../../integration/v4';
import { useSegmentAudio, useSpeechAttempt } from './card-media';
import { errorText, plural } from './cards-data';
import { Flashcard, genderArticles } from './Flashcard';
import './cards.css';
import { AdSlot } from '../ads/ads';
import { featureTarget } from '../../integration/feedback';
import { RatingPrompt } from '../feedback/ratings';

/** Avance permise sur une carte en étape quand il ne reste rien d'autre (comme « apprendre en avance » : 20 min). */
const AHEAD_MS = 20 * 60_000;
const RETRY_MS = 1500;

interface Later { card: ReviewCard; due: number }
interface Run {
  queue: ReviewCard[];
  later: Later[];
  current: ReviewCard | null;
  phase: 'front' | 'back';
  gender: GermanArticle | null;
  /** Face « genre » déjà notée : carte remise en étape au passage à la suivante. */
  pendingLater: Later | null;
  ended: boolean;
  key: number;
}
export interface Answer { clientId: string; cardId: string; grade: CardGrade; ms: number; wasNew: boolean }

export interface SessionTotals { reviewed: number; correct: number; newCards: number; ms: number }

function nextRun(queue: ReviewCard[], later: Later[], key: number): Run {
  const sorted = [...later].sort((a, b) => a.due - b.due);
  const now = Date.now();
  const base = { phase: 'front' as const, gender: null, pendingLater: null, ended: false, key };
  if (sorted[0] && sorted[0].due <= now) return { ...base, queue, later: sorted.slice(1), current: sorted[0].card };
  if (queue.length) return { ...base, queue: queue.slice(1), later: sorted, current: queue[0] };
  if (sorted[0] && sorted[0].due <= now + AHEAD_MS) return { ...base, queue, later: sorted.slice(1), current: sorted[0].card };
  return { ...base, queue, later: sorted, current: null };
}

export const newClientId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (char) => (Number(char) ^ (Math.random() * 16) >> (Number(char) / 4)).toString(16)));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function totalsOf(answers: Answer[]): SessionTotals {
  return {
    reviewed: answers.length,
    correct: answers.filter((answer) => answer.grade !== 'again').length,
    newCards: new Set(answers.filter((answer) => answer.wasNew).map((answer) => answer.cardId)).size,
    ms: answers.reduce((sum, answer) => sum + answer.ms, 0),
  };
}

function GradeBar({ card, onGrade, suggestion }: { card: ReviewCard; onGrade: (grade: CardGrade) => void; suggestion: CardGrade | null }) {
  const previews = useMemo(() => gradePreviews(card), [card]);
  return (
    <div className="rc-grades" role="group" aria-label="Comment vous en êtes-vous souvenu ?">
      {cardGrades.map((grade, index) => (
        <button key={grade} type="button" className={`rc-grade is-${grade}${suggestion === grade ? ' is-suggested' : ''}`} onClick={() => onGrade(grade)}
          aria-keyshortcuts={String(index + 1)} aria-label={`${gradeLabels[grade]}, revient ${previews[grade]}${suggestion === grade ? ' (suggéré)' : ''}`}>
          <span className="rc-grade-label">{gradeLabels[grade]}</span>
          <small>{previews[grade]}</small>
          <kbd aria-hidden="true">{index + 1}</kbd>
        </button>
      ))}
    </div>
  );
}

function encouragement(percent: number, reviewed: number) {
  if (!reviewed) return 'Aucune carte révisée cette fois-ci : vos cartes vous attendent quand vous voulez.';
  if (percent >= 85) return 'Excellent ! Votre mémoire est en pleine forme : ces mots reviendront dans plusieurs jours.';
  if (percent >= 60) return 'Beau travail : les mots encore fragiles reviendront bientôt pour s’ancrer.';
  return 'Chaque révision compte : les mots difficiles reviendront plus souvent, jusqu’à devenir faciles.';
}

/** Bilan de fin de séance (complet sur la page, ramassé dans la révision d'un module). */
export function SessionRecap({ totals, summary, compact = false, actions }: {
  totals: SessionTotals; summary: CardsSummary | null; compact?: boolean; actions?: ReactNode;
}) {
  const percent = totals.reviewed ? Math.round((totals.correct / totals.reviewed) * 100) : 0;
  const minutes = Math.max(1, Math.round(totals.ms / 60_000));
  const streak = summary?.streakDays;
  if (compact) {
    return (
      <div className="rc-recap is-compact" role="status">
        <span className="rc-recap-check" aria-hidden="true"><Check size={20} strokeWidth={2.25} /></span>
        <div>
          <strong>{totals.reviewed ? `${plural(totals.reviewed, 'carte révisée', 'cartes révisées')} · ${percent} % de réussite` : 'Étape des cartes terminée'}</strong>
          <p>{encouragement(percent, totals.reviewed)}{streak ? ` Série : ${plural(streak, 'jour')} de suite.` : ''}</p>
        </div>
        {actions}
      </div>
    );
  }
  return (
    <section className="rc-recap lc-enter" aria-labelledby="rc-recap-title">
      <div className="rc-recap-art" aria-hidden="true">
        <ProgressRing value={percent} size={120} stroke={6} color={percent >= 60 ? 'var(--brand)' : 'var(--warning)'} label={`${percent} % de réussite`}>
          <span className="rc-recap-ring"><strong>{percent}<small> %</small></strong><small>réussies</small></span>
        </ProgressRing>
      </div>
      <h2 id="rc-recap-title">{totals.reviewed ? 'Séance terminée, bravo !' : 'Séance interrompue'}</h2>
      <p className="rc-recap-text">{encouragement(percent, totals.reviewed)}</p>
      <div className="rc-recap-stats lc-stagger">
        <StatCard label="Cartes révisées" value={totals.reviewed} icon={<Layers size={20} />} />
        <StatCard label="Nouveaux mots" value={totals.newCards} icon={<Plus size={20} />} />
        <StatCard label="Temps" value={`${minutes} min`} icon={<Timer size={20} />} />
        {streak !== undefined
          ? <StatCard label="Série" value={plural(streak, 'jour')} note={streak > 1 ? 'de suite, continuez demain !' : 'revenez demain pour la prolonger'} icon={<Flame size={20} />} />
          : <StatCard label="Aujourd’hui" value={summary ? plural(summary.reviewedToday, 'révision') : '—'} icon={<Trophy size={20} />} />}
      </div>
      {actions && <div className="rc-recap-actions">{actions}</div>}
    </section>
  );
}

export interface CardSessionProps {
  token: string;
  context: CardContext;
  sessionId?: string | null;
  deck: CardsDeck;
  /** Révision d'un module : présentation ramassée, bilan court. */
  compact?: boolean;
  /** Fin de la séance (bilan fermé ou « Terminer ») : derniers compteurs et totaux. */
  onClose: (summary: CardsSummary, totals: SessionTotals) => void;
  /** Page « Mes cartes » : cartes suivantes, quand il en reste à revoir aujourd'hui. */
  loadMore?: () => Promise<CardsDeck>;
  /** Libellé du bouton du bilan qui ferme la séance. */
  closeLabel?: string;
  /** EVO-124 : son automatique de la face « prononciation » et exemples au dos (vrais par défaut). */
  autoplayAudio?: boolean;
  showExamples?: boolean;
}

/** Minuteur d'une séance minutée (EVO-124) : temps restant, et « Séance terminée » quand il est écoulé. */
function useSessionTimer(minutes: number | null | undefined) {
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!minutes) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [minutes]);
  if (!minutes) return null;
  const left = Math.max(0, minutes * 60_000 - (now - startedAt));
  return { left, up: left === 0 && !dismissed, dismiss: () => setDismissed(true), minutes };
}

export function CardSession({ token, context, sessionId = null, deck, compact = false, onClose, loadMore, closeLabel = 'Revenir à mes cartes',
  autoplayAudio = true, showExamples = true }: CardSessionProps) {
  const timer = useSessionTimer(compact ? null : deck.session?.minutes);
  const toast = useToast();
  const root = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const shownAt = useRef(Date.now());
  const loadedAt = useRef(Date.now());
  const [run, setRun] = useState<Run>(() => nextRun(deck.cards.filter(isCardReadable), [], 0));
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [summary, setSummary] = useState<CardsSummary>(deck.summary);
  const [pending, setPending] = useState(0);
  const [undo, setUndo] = useState<ReviewCard | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [announce, setAnnounce] = useState('');
  const current = run.current;
  const finished = current === null || run.ended;

  const renewAudio = useCallback(async () => {
    if (Date.now() - loadedAt.current < 60_000) return;
    const fresh = await (context === 'session' && sessionId
      ? requestApi<CardsDeck>(`/learning/cards?context=session&sessionId=${encodeURIComponent(sessionId)}&limit=${cardLimits.sessionCards}`, token)
      : requestApi<CardsDeck>(`/learning/cards?context=deck&limit=${cardLimits.deckLimit}`, token)).catch(() => null);
    if (!fresh) return;
    loadedAt.current = Date.now();
    const urls = new Map(fresh.cards.map((card) => [card.id, card.audio]));
    const patch = (card: ReviewCard) => (urls.has(card.id) ? { ...card, audio: urls.get(card.id) ?? null } : card);
    setRun((value) => ({ ...value, current: value.current && patch(value.current), queue: value.queue.map(patch),
      later: value.later.map((item) => ({ ...item, card: patch(item.card) })) }));
  }, [context, sessionId, token]);
  const audio = useSegmentAudio(useCallback(() => {
    toast('Le son n’a pas pu être lu : son adresse a peut-être expiré. Réessayez dans un instant.', 'warning');
    void renewAudio();
  }, [toast, renewAudio]));
  const speech = useSpeechAttempt(current?.facet === 'pronunciation' ? cardHeadword(current) : '', run.key, audio.stop);

  // Nouvelle carte : chronomètre, annonce, focus sur la carte (Espace la retourne) ; la face « prononciation » se fait entendre.
  useEffect(() => {
    shownAt.current = Date.now();
    if (!current) return;
    setAnnounce(`${facetLabels[current.facet].label} : ${current.facet === 'recall' ? current.translation : current.facet === 'gender' ? current.word : cardHeadword(current)}`);
    cardRef.current?.focus({ preventScroll: true });
    if (autoplayAudio && current.facet === 'pronunciation' && current.audio?.url) audio.play(`${current.id}:word`, current.audio, false);
    // `audio.play` change à chaque lecture : la carte ne se fait entendre qu'à son arrivée.
  }, [run.key]);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 8000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  const flip = useCallback(() => {
    setRun((value) => (value.current && value.phase === 'front' && value.current.facet !== 'gender' ? { ...value, phase: 'back' } : value));
    window.setTimeout(() => cardRef.current?.focus({ preventScroll: true }), 0);
  }, []);

  const send = useCallback(async (card: ReviewCard, grade: CardGrade, ms: number, clientId: string, attempt = 0): Promise<void> => {
    setPending((value) => value + 1);
    try {
      const result = await requestApi<CardReviewResult>(`/learning/cards/${encodeURIComponent(card.id)}/review`, token, {
        method: 'POST', body: { grade, durationMs: ms, context, sessionId: context === 'session' ? sessionId : null, clientId },
        offline: { label: 'Révision de carte' },
      });
      setSummary(result.summary);
      const fresh = localizedCard(result.card);
      // Carte renvoyée par le service (prochaines échéances `next` à jour) ; son contenu a disparu : elle ne revient pas.
      const gone = !isCardReadable(fresh);
      setRun((value) => ({
        ...value,
        later: value.later.flatMap((item) => (item.card.id !== fresh.id ? [item] : gone ? []
          : [{ card: { ...item.card, ...fresh, audio: fresh.audio ?? item.card.audio }, due: fresh.dueAt ? Date.parse(fresh.dueAt) : item.due }])),
        pendingLater: value.pendingLater?.card.id !== fresh.id ? value.pendingLater : gone ? null
          : { card: { ...value.pendingLater.card, ...fresh, audio: fresh.audio ?? value.pendingLater.card.audio }, due: fresh.dueAt ? Date.parse(fresh.dueAt) : value.pendingLater.due },
        current: value.current?.id === fresh.id && !gone ? { ...value.current, ...fresh, audio: fresh.audio ?? value.current.audio } : value.current,
      }));
      notifyCardsChanged();
    } catch (error) {
      // Hors ligne (EVO-067) : la révision est gardée sur l'appareil et partira au retour d'Internet (idempotente).
      if (isOfflineQueued(error)) return;
      if (attempt === 0) {
        await wait(RETRY_MS);
        return send(card, grade, ms, clientId, 1);
      }
      toast(`La révision de « ${cardHeadword(card)} » n’a pas été enregistrée (${errorText(error)}). La carte revient dans la série.`, 'warning');
      setAnswers((list) => list.filter((answer) => answer.clientId !== clientId));
      setRun((value) => {
        const later = value.later.filter((item) => item.card.id !== card.id);
        return value.current && !value.ended ? { ...value, later, queue: [card, ...value.queue] } : nextRun([card, ...value.queue], later, value.key + 1);
      });
    } finally {
      setPending((value) => value - 1);
    }
  }, [context, sessionId, toast, token]);

  /** Note la carte affichée : enregistrement en arrière-plan, carte remise en étape si elle revient dans les 20 minutes. */
  const grade = useCallback((value: CardGrade, advance = true) => {
    const card = run.current;
    if (!card || run.ended) return;
    const ms = Math.min(600_000, Math.max(0, Date.now() - shownAt.current));
    // Issue annoncée par le service (`next`) : la carte revient dans la séance si son étape tombe dans les 20 minutes. Ses
    // prochaines issues arrivent avec la réponse du service (en attendant, la règle locale).
    const outcome = outcomeFor(card, value);
    const projected: ReviewCard = { ...card, state: outcome.state, intervalDays: outcome.intervalDays, dueAt: outcome.dueAt.toISOString(), next: null };
    const requeue = (outcome.state === 'learning' || outcome.state === 'relearning') && outcome.dueAt.getTime() - Date.now() <= AHEAD_MS
      ? { card: projected, due: outcome.dueAt.getTime() } : null;
    const clientId = newClientId();
    setAnswers((list) => [...list, { clientId, cardId: card.id, grade: value, ms, wasNew: card.state === 'new' }]);
    audio.stop();
    setRun((state) => (advance ? nextRun(state.queue, requeue ? [...state.later, requeue] : state.later, state.key + 1) : { ...state, pendingLater: requeue }));
    void send(card, value, ms, clientId);
  }, [audio, run.current, run.ended, send]);

  const chooseGender = useCallback((article: GermanArticle) => {
    const card = run.current;
    if (!card || card.facet !== 'gender' || run.gender) return;
    setRun((value) => ({ ...value, gender: article, phase: 'back' }));
    grade(article === card.article ? 'good' : 'again', false);
    window.setTimeout(() => cardRef.current?.focus({ preventScroll: true }), 0);
  }, [grade, run.current, run.gender]);

  const proceed = useCallback(() => {
    setRun((value) => nextRun(value.queue, value.pendingLater ? [...value.later, value.pendingLater] : value.later, value.key + 1));
  }, []);

  async function putAside() {
    const card = run.current;
    if (!card) return;
    try {
      await requestApi<CardReviewResult>(`/learning/cards/${encodeURIComponent(card.id)}/suspend`, token, { method: 'POST', body: {} }).then((result) => setSummary(result.summary));
      audio.stop();
      setRun((value) => nextRun(value.queue.filter((item) => item.id !== card.id), value.later.filter((item) => item.card.id !== card.id), value.key + 1));
      setUndo(card);
      notifyCardsChanged();
    } catch (error) {
      toast(errorText(error), 'warning');
    }
  }

  async function restore(card: ReviewCard) {
    setUndo(null);
    try {
      const result = await requestApi<CardReviewResult>(`/learning/cards/${encodeURIComponent(card.id)}/unsuspend`, token, { method: 'POST', body: {} });
      setSummary(result.summary);
      const back = { ...card, ...localizedCard(result.card), audio: result.card.audio ?? card.audio };
      if (isCardReadable(back)) {
        setRun((value) => (value.current && !value.ended ? { ...value, queue: [back, ...value.queue] } : nextRun([back, ...value.queue], value.later, value.key + 1)));
      }
      notifyCardsChanged();
      toast(`« ${cardHeadword(card)} » revient dans vos cartes.`);
    } catch (error) {
      // 409 : la source de la carte a disparu (mot retiré du carnet ou du module), elle ne peut pas revenir.
      const conflict = (error as { status?: number } | null)?.status === 409;
      toast(conflict ? `« ${cardHeadword(card)} » n’est plus dans vos leçons ni dans votre carnet : sa carte ne peut pas revenir.` : errorText(error), 'warning');
    }
  }

  async function more() {
    if (!loadMore) return;
    setLoadingMore(true);
    try {
      const next = await loadMore();
      loadedAt.current = Date.now();
      setSummary(next.summary);
      setRun((value) => nextRun(next.cards.filter((card) => isCardReadable(card) && !value.later.some((item) => item.card.id === card.id)), value.later, value.key + 1));
    } catch (error) {
      toast(errorText(error), 'warning');
    } finally {
      setLoadingMore(false);
    }
  }

  // Raccourcis : Espace ou Entrée retourne la carte (ou passe à la suivante après la face « genre »), 1 à 4 notent ;
  // sur la face « genre », 1, 2 et 3 choisissent der, die, das. Inactifs dans un champ de saisie ou une fenêtre.
  useEffect(() => {
    if (finished) return;
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (!target || target.closest('input, textarea, select, [contenteditable="true"], dialog')) return;
      if (!(target === document.body || root.current?.contains(target))) return;
      const card = run.current;
      if (!card) return;
      if (event.key === ' ' || event.key === 'Enter') {
        if (target.closest('button, a, summary')) return;
        if (card.facet === 'gender') {
          if (run.gender) { event.preventDefault(); proceed(); }
          return;
        }
        if (run.phase === 'front') { event.preventDefault(); flip(); }
        return;
      }
      const digit = Number(event.key);
      if (!Number.isInteger(digit) || digit < 1 || digit > 4) return;
      if (card.facet === 'gender') {
        if (!run.gender && digit <= 3) { event.preventDefault(); chooseGender(genderArticles[digit - 1]); }
      } else if (run.phase === 'back') {
        event.preventDefault();
        grade(cardGrades[digit - 1]);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chooseGender, finished, flip, grade, proceed, run]);

  const totals = useMemo(() => totalsOf(answers), [answers]);
  const remaining = (current && !run.ended ? 1 : 0) + run.queue.length + run.later.length;
  const progress = answers.length + remaining ? (answers.length / (answers.length + remaining)) * 100 : 0;
  const counts = useMemo(() => {
    const all = [...(current && !run.ended ? [current] : []), ...run.queue, ...run.later.map((item) => item.card)];
    return {
      fresh: all.filter((card) => card.state === 'new').length,
      learning: all.filter((card) => card.state === 'learning' || card.state === 'relearning').length,
      review: all.filter((card) => card.state === 'review').length,
    };
  }, [current, run.ended, run.later, run.queue]);
  const suggestion: CardGrade | null = current?.facet === 'pronunciation' && speech.share !== null
    ? speech.share >= 1 ? 'good' : speech.share >= 0.5 ? 'hard' : 'again' : null;
  const leftToday = summary.due + summary.newAvailable;

  if (finished) {
    if (pending > 0) {
      return (
        <section className={`rc-session${compact ? ' is-compact' : ''}`} aria-busy="true">
          <p className="rc-saving" role="status"><RotateCw size={16} aria-hidden="true" className="rc-spin" /> Enregistrement de vos réponses…</p>
        </section>
      );
    }
    const close = () => onClose(summary, totals);
    return (
      <>
      <SessionRecap totals={totals} summary={summary} compact={compact}
        actions={compact ? (
          <button type="button" className="btn btn-soft btn-sm" onClick={close}>Continuer la révision <ArrowRight size={15} aria-hidden="true" /></button>
        ) : (
          <>
            {loadMore && leftToday > 0 && (
              <button type="button" className="btn btn-primary btn-lg" onClick={() => void more()} disabled={loadingMore}>
                <Layers size={18} aria-hidden="true" /> {loadingMore ? 'Chargement…' : `Continuer : ${plural(leftToday, 'carte')} de plus`}
              </button>
            )}
            <button type="button" className={`btn ${loadMore && leftToday > 0 ? 'btn-ghost' : 'btn-primary'} btn-lg`} onClick={close}>
              {leftToday > 0 ? closeLabel : <><CheckCircle2 size={18} aria-hidden="true" /> {closeLabel}</>}
            </button>
          </>
        )} />
      {/* Avis sur les cartes de révision (EVO-091), après une vraie série seulement. */}
      {!compact && totals.reviewed > 0 && (
        <RatingPrompt token={token} target={featureTarget('learner.cartes', 'Cartes de révision')} question="Que pensez-vous des cartes de révision ?" />
      )}
      {/* Fin d'une série de cartes (EVO-085) ; jamais dans l'étape de révision d'une séance (compact). */}
      {!compact && <AdSlot placement="cartes" />}
      </>
    );
  }

  const card = current as ReviewCard;
  return (
    <section ref={root} className={`rc-session${compact ? ' is-compact' : ''}`} aria-label="Séance de cartes">
      <header className="rc-session-head">
        <div className="rc-meter" role="progressbar" aria-label="Avancement de la séance" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
          <span style={{ width: `${progress}%` }} />
        </div>
        <div className="rc-session-meta">
          <span className="rc-counts" role="img" aria-label={`${plural(remaining, 'carte restante', 'cartes restantes')} : ${counts.fresh} nouvelles, ${counts.learning} en cours, ${counts.review} à revoir`}>
            {counts.fresh > 0 && <span className="is-new" title="Nouvelles cartes">{counts.fresh} <small>{counts.fresh > 1 ? 'nouvelles' : 'nouvelle'}</small></span>}
            {counts.learning > 0 && <span className="is-learning" title="En cours d’apprentissage">{counts.learning} <small>en cours</small></span>}
            {counts.review > 0 && <span className="is-review" title="À revoir aujourd’hui">{counts.review} <small>à revoir</small></span>}
          </span>
          {timer && (
            <span className="rc-session-timer" role="timer" aria-label={`Temps restant : ${Math.ceil(timer.left / 60_000)} min`}>
              <Timer size={14} aria-hidden="true" /> {Math.floor(timer.left / 60_000)}:{String(Math.floor((timer.left % 60_000) / 1000)).padStart(2, '0')}
            </span>
          )}
          <button type="button" className="btn btn-ghost btn-sm rc-end" onClick={() => { audio.stop(); setRun((value) => ({ ...value, ended: true })); }}>
            Terminer
          </button>
        </div>
      </header>
      {timer?.up && (
        <div className="rc-undo" role="status">
          <span>Séance terminée : vos {timer.minutes} minutes sont écoulées.</span>
          <span className="rc-empty-actions">
            <button type="button" className="btn btn-soft btn-sm" onClick={timer.dismiss}>Continuer</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => { audio.stop(); setRun((value) => ({ ...value, ended: true })); }}>Voir le bilan</button>
          </span>
        </div>
      )}

      <div className="rc-stage" key={run.key}>
        <div ref={cardRef} tabIndex={-1} className="rc-focus" aria-label={`Carte : ${facetLabels[card.facet].label}`}>
          <Flashcard card={showExamples ? card : { ...card, example: null }} flipped={run.phase === 'back'} onFlip={flip} gender={run.gender} onGender={chooseGender} audio={audio} speech={speech} />
        </div>
      </div>

      <div className="rc-actions">
        {card.facet === 'gender' ? (
          run.gender
            ? <button type="button" className="btn btn-primary btn-lg btn-block" onClick={proceed}>Carte suivante <ArrowRight size={18} aria-hidden="true" /></button>
            : <p className="rc-actions-hint">Choisissez l’article : la carte se corrige aussitôt.</p>
        ) : run.phase === 'front' ? (
          <button type="button" className="btn btn-primary btn-lg btn-block rc-flip" onClick={flip}>
            <RotateCw size={18} aria-hidden="true" /> Voir la réponse
          </button>
        ) : (
          <GradeBar card={card} onGrade={(value) => grade(value)} suggestion={suggestion} />
        )}
      </div>

      <footer className="rc-tools">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void putAside()}>
          <EyeOff size={15} aria-hidden="true" /> Ne plus montrer
        </button>
        <span className="rc-keys"><Keyboard size={14} aria-hidden="true" /> Espace : retourner · 1 à 4 : noter</span>
      </footer>
      {undo && (
        <div className="rc-undo" role="status">
          <span>« <span lang="de">{cardHeadword(undo)}</span> » ({facetLabels[undo.facet].label.toLowerCase()}) est mis de côté.</span>
          <button type="button" className="btn btn-soft btn-sm" onClick={() => void restore(undo)}><Undo2 size={15} aria-hidden="true" /> Annuler</button>
        </div>
      )}
      <p className="sr-only" aria-live="polite">{announce}</p>
    </section>
  );
}
