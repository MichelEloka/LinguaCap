/**
 * Avis des élèves sur leur professeur (EVO-073, EVO-074) : note de 1 à 5 étoiles et commentaire facultatif, un avis par
 * élève et par professeur, modifiable à tout moment (`PUT /teachers/{id}/review`), réservé à un élève actuel ou ancien.
 * L'auteur est affiché « Prénom I. ». Le professeur lit ses avis sur son profil (onglet « Mes avis ») et peut les demander
 * à ses élèves (`POST /me/review-requests`, une fois par élève tous les 30 jours) ; l'élève sollicité reçoit un avis qui
 * ouvre la notation depuis son contrat (`/espace/contrat?avis=1`). L'administration masque un avis avec un motif.
 */
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, MessageSquareQuote, PencilLine, Send, Star, UsersRound } from 'lucide-react';
import { Dialog } from '../../components/ui';
import { Callout, Card, Skeleton, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { errorText } from '../onboarding/onboarding-kit';
import './directory.css';
import { useLiveTick } from '../../integration/live';

export interface TeacherReview {
  id: string; author: string; rating: number; comment: string; createdAt: string; updatedAt: string; hidden: boolean;
  hiddenReason: string | null;
}
export interface MyTeacherReview { id: string; rating: number; comment: string; createdAt: string; updatedAt: string; hidden: boolean }
export interface TeacherReviews {
  teacherId: string; learners: number; average: number | null; count: number; reviews: TeacherReview[];
  mine: MyTeacherReview | null; canReview: boolean; requestedAt: string | null;
}
export interface ReviewRequestsResult { requested: number; skipped: number }

export const REVIEW_MAX = 1000;
const REASON_MAX = 500;
const ratingLabels: Record<number, string> = { 1: 'Décevant', 2: 'Moyen', 3: 'Bien', 4: 'Très bien', 5: 'Excellent' };

export const fetchTeacherReviews = (token: string, teacherId: string) =>
  requestApi<TeacherReviews>(`/teachers/${encodeURIComponent(teacherId)}/reviews`, token);
export const saveTeacherReview = (token: string, teacherId: string, rating: number, comment: string) =>
  requestApi<TeacherReviews>(`/teachers/${encodeURIComponent(teacherId)}/review`, token, { method: 'PUT', body: { rating, comment } });
export const requestTeacherReviews = (token: string, learnerIds?: string[]) =>
  requestApi<ReviewRequestsResult>('/me/review-requests', token, { method: 'POST', body: learnerIds?.length ? { learnerIds } : {} });
export const hideTeacherReview = (token: string, reviewId: string, reason: string) =>
  requestApi<TeacherReviews>(`/admin/teacher-reviews/${encodeURIComponent(reviewId)}/hide`, token, { method: 'POST', body: { reason } });
export const showTeacherReview = (token: string, reviewId: string) =>
  requestApi<TeacherReviews>(`/admin/teacher-reviews/${encodeURIComponent(reviewId)}/show`, token, { method: 'POST', body: {} });

/** « 4,6 » : moyenne au dixième, à la française. */
export const averageText = (value: number) => value.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const reviewCountText = (count: number) => (count === 0 ? 'Aucun avis' : `${count} avis`);
/** « 3 décembre 2026 » : date d'un avis, sans l'heure. */
const reviewDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
export const learnersText = (count: number) => (count === 0 ? 'Aucun élève suivi' : count === 1 ? '1 élève suivi' : `${count} élèves suivis`);

/** Étoiles d'une note (lecture seule), remplies à la fraction près (4,5 : quatre et demie), nommées pour les lecteurs d'écran. */
export function Stars({ value, size = 15, label }: { value: number; size?: number; label?: string }) {
  const name = label ?? (Number.isInteger(value) ? `${value} étoile${value > 1 ? 's' : ''} sur 5` : `${averageText(value)} sur 5`);
  const fill = `${(Math.min(5, Math.max(0, value)) / 5) * 100}%`;
  const row = (on: boolean) => [1, 2, 3, 4, 5].map((index) => <Star key={index} size={size} aria-hidden="true" className={on ? 'is-on' : ''} />);
  return (
    <span className="rv-stars" role="img" aria-label={name}>
      <span className="rv-stars-row">{row(false)}</span>
      <span className="rv-stars-fill" style={{ width: fill }} aria-hidden="true">{row(true)}</span>
    </span>
  );
}

/** Résumé d'une fiche : « ★ 4,6 · 12 avis » et le nombre d'élèves suivis. */
export function ReviewSummary({ average, count, learners, compact = false }: {
  average: number | null; count: number; learners?: number; compact?: boolean;
}) {
  return (
    <span className={`rv-summary${compact ? ' is-compact' : ''}`}>
      {average !== null && count > 0 ? (
        <span className="rv-summary-rating">
          <Star size={compact ? 14 : 16} aria-hidden="true" className="is-on" />
          <span className="sr-only">Note moyenne </span><strong>{averageText(average)}</strong><span className="sr-only"> sur 5</span>
          <span>· {reviewCountText(count)}</span>
        </span>
      ) : <span className="rv-summary-rating is-empty"><Star size={compact ? 14 : 16} aria-hidden="true" /> Pas encore d’avis</span>}
      {learners !== undefined && <span className="rv-summary-learners"><UsersRound size={compact ? 14 : 16} aria-hidden="true" /> {learnersText(learners)}</span>}
    </span>
  );
}

/** Choix de la note : cinq étoiles en boutons radio (flèches du clavier), chacune nommée (« 4 étoiles : Très bien »). */
function StarPicker({ value, onChange, invalid, labelledBy }: {
  value: number | null; onChange: (value: number) => void; invalid: boolean; labelledBy: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, rating: number) {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = Math.min(5, Math.max(1, rating + delta));
    onChange(next);
    (event.currentTarget.parentElement?.children[next - 1] as HTMLElement | undefined)?.focus();
  }
  const shown = hover ?? value ?? 0;
  return (
    <div className="rv-picker-wrap">
      <div className="rv-picker" role="radiogroup" aria-labelledby={labelledBy} aria-invalid={invalid || undefined}
        onMouseLeave={() => setHover(null)}>
        {[1, 2, 3, 4, 5].map((rating) => {
          const checked = value === rating;
          return (
            <button key={rating} type="button" role="radio" aria-checked={checked}
              tabIndex={checked || (value === null && rating === 1) ? 0 : -1}
              aria-label={`${rating} étoile${rating > 1 ? 's' : ''} : ${ratingLabels[rating]}`}
              className={`rv-picker-star${rating <= shown ? ' is-on' : ''}`}
              onMouseEnter={() => setHover(rating)} onClick={() => onChange(rating)} onKeyDown={(event) => keyboard(event, rating)}>
              <Star size={30} aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <span className="rv-picker-label" aria-hidden="true">{shown ? ratingLabels[shown] : 'Choisissez une note'}</span>
    </div>
  );
}

/** Fenêtre de notation (création ou modification) ; `onSaved` reçoit les avis relus par le service. */
export function ReviewDialog({ token, teacherId, teacherName, mine, onClose, onSaved }: {
  token: string; teacherId: string; teacherName: string; mine: MyTeacherReview | null; onClose: () => void;
  onSaved: (view: TeacherReviews) => void;
}) {
  const toast = useToast();
  const ratingId = useId();
  const commentId = useId();
  const [rating, setRating] = useState<number | null>(mine?.rating ?? null);
  const [comment, setComment] = useState(mine?.comment ?? '');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const length = [...comment.trim()].length;
  const tooLong = length > REVIEW_MAX;

  async function save() {
    setTouched(true);
    if (busy || rating === null || tooLong) return;
    setBusy(true);
    setError('');
    try {
      const view = await saveTeacherReview(token, teacherId, rating, comment.trim());
      toast(mine ? 'Votre avis est modifié.' : 'Merci : votre avis est publié.');
      onSaved(view);
      onClose();
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={mine ? 'Modifier votre avis' : `Votre avis sur ${teacherName}`} onClose={onClose}>
      <form className="rv-form" onSubmit={(event) => { event.preventDefault(); void save(); }} noValidate>
        <p className="rv-form-intro">Les élèves qui cherchent un professeur voient votre note et votre commentaire, signés de votre prénom
          et de l’initiale de votre nom. Vous pouvez les modifier à tout moment.</p>
        <div className="rv-field">
          <span id={ratingId} className="rv-label">Votre note</span>
          <StarPicker value={rating} onChange={setRating} invalid={touched && rating === null} labelledBy={ratingId} />
          {touched && rating === null && <small className="rv-problem" role="alert">Choisissez une note de 1 à 5 étoiles.</small>}
        </div>
        <div className="rv-field">
          <label htmlFor={commentId} className="rv-label">Votre commentaire <span className="rv-optional">facultatif</span></label>
          <textarea id={commentId} rows={5} value={comment} onChange={(event) => setComment(event.target.value)}
            placeholder="Ce qui vous aide, ce qui pourrait être mieux…" aria-invalid={tooLong || undefined}
            aria-describedby={`${commentId}-count`} />
          <small id={`${commentId}-count`} className={`rv-count${tooLong ? ' is-over' : ''}`}>{length} / {REVIEW_MAX} caractères</small>
        </div>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="rv-actions">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>Annuler</button>
          <button type="submit" className="btn btn-primary" disabled={busy || tooLong}>
            <Send size={16} aria-hidden="true" /> {busy ? 'Envoi…' : mine ? 'Enregistrer mon avis' : 'Publier mon avis'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Un avis : auteur, étoiles, date et commentaire ; pour l'administration, masquer (motif) ou rendre visible. */
function ReviewItem({ review, moderation }: { review: TeacherReview; moderation?: { token: string; onChange: (view: TeacherReviews) => void } }) {
  const toast = useToast();
  const [hiding, setHiding] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const edited = review.updatedAt !== review.createdAt;

  async function moderate(hide: boolean) {
    if (!moderation || busy) return;
    if (hide && !reason.trim()) { setError('Indiquez pourquoi cet avis est masqué.'); return; }
    setBusy(true);
    setError('');
    try {
      const view = hide ? await hideTeacherReview(moderation.token, review.id, reason.trim()) : await showTeacherReview(moderation.token, review.id);
      toast(hide ? 'L’avis est masqué.' : 'L’avis est de nouveau visible.');
      setHiding(false);
      setReason('');
      moderation.onChange(view);
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={`rv-item${review.hidden ? ' is-hidden' : ''}`}>
      <div className="rv-item-head">
        <strong>{review.author}</strong>
        <Stars value={review.rating} size={14} />
        <small>{edited ? 'Modifié le ' : ''}{reviewDate(review.updatedAt)}</small>
      </div>
      {review.comment ? <p className="rv-item-text" translate="no">{review.comment}</p> : <p className="rv-item-text is-empty">Note sans commentaire.</p>}
      {review.hidden && <p className="rv-item-hidden"><EyeOff size={14} aria-hidden="true" /> Masqué : {review.hiddenReason}</p>}
      {moderation && (
        <div className="rv-item-actions">
          {review.hidden
            ? <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void moderate(false)}><Eye size={15} aria-hidden="true" /> Rendre visible</button>
            : <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setError(''); setHiding(true); }}><EyeOff size={15} aria-hidden="true" /> Masquer…</button>}
          {error && !hiding && <small className="rv-problem" role="alert">{error}</small>}
        </div>
      )}
      {hiding && (
        <Dialog title="Masquer cet avis ?" onClose={() => setHiding(false)}>
          <div className="rv-form">
            <p className="rv-form-intro">L’avis de {review.author} ne sera plus affiché ni compté dans la moyenne. L’élève verra qu’il est masqué.</p>
            <label className="rv-field">
              <span className="rv-label">Motif (gardé par l’administration)</span>
              <textarea rows={3} value={reason} maxLength={REASON_MAX} onChange={(event) => setReason(event.target.value)} />
            </label>
            {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
            <div className="rv-actions">
              <button type="button" className="btn btn-outline" onClick={() => setHiding(false)} disabled={busy}>Annuler</button>
              <button type="button" className="btn btn-danger" onClick={() => void moderate(true)} disabled={busy}>
                <EyeOff size={16} aria-hidden="true" /> {busy ? 'Masquage…' : 'Masquer l’avis'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </li>
  );
}

/** Liste des avis, les plus récents d'abord. */
export function ReviewList({ reviews, empty, moderation }: {
  reviews: TeacherReview[]; empty: string; moderation?: { token: string; onChange: (view: TeacherReviews) => void };
}) {
  if (!reviews.length) return <p className="rv-empty">{empty}</p>;
  return <ul className="rv-list">{reviews.map((review) => <ReviewItem key={review.id} review={review} moderation={moderation} />)}</ul>;
}

/**
 * Avis de l'élève sur son professeur, dans la carte « Votre professeur » du contrat : demande ouverte du professeur,
 * avis donné (modifiable) ou bouton pour en donner un. `?avis=1` (lien de l'avis de demande) ouvre la notation.
 */
export function MyTeacherReview({ token, teacherId, teacherName }: { token: string; teacherId: string; teacherName: string }) {
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<TeacherReviews | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const asked = params.get('avis') === '1';
  // EVO-080 : demande d'avis reçue, avis masqué ou rétabli par l'administration : relus en direct.
  const live = useLiveTick(['directory', 'learner'], { minGapMs: 1500 });

  useEffect(() => {
    let active = true;
    setFailed(false);
    fetchTeacherReviews(token, teacherId).then((value) => { if (active) setView(value); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [token, teacherId, live]);

  useEffect(() => {
    if (!asked || !view) return;
    if (view.canReview) setOpen(true);
    setParams((current) => { const copy = new URLSearchParams(current); copy.delete('avis'); return copy; }, { replace: true });
  }, [asked, view]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return null;
  if (!view) return <div className="rv-mine" aria-hidden="true"><Skeleton width="60%" height={14} /><Skeleton width="85%" /></div>;
  if (!view.canReview) return null;
  const { mine } = view;
  return (
    <section className="rv-mine" aria-label="Votre avis sur votre professeur">
      {view.requestedAt && (
        <Callout tone="info" title={`${teacherName} aimerait votre avis`}>
          <p>Une note de 1 à 5 étoiles et, si vous voulez, un commentaire : il aide les autres élèves à choisir.</p>
        </Callout>
      )}
      {mine ? (
        <div className="rv-mine-given">
          <span className="rv-mine-head"><strong>Votre avis</strong><Stars value={mine.rating} size={15} /></span>
          {mine.comment && <p className="rv-item-text">« <span translate="no">{mine.comment}</span> »</p>}
          {mine.hidden && <p className="rv-item-hidden"><EyeOff size={14} aria-hidden="true" /> L’équipe LinguaKlar a masqué cet avis : il n’est plus affiché ni compté.</p>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
            <PencilLine size={15} aria-hidden="true" /> Modifier mon avis
          </button>
        </div>
      ) : (
        <div className="rv-mine-empty">
          {!view.requestedAt && <p>Votre avis aide les autres élèves à choisir leur professeur.</p>}
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen(true)}>
            <Star size={15} aria-hidden="true" /> Donner mon avis
          </button>
        </div>
      )}
      {open && <ReviewDialog token={token} teacherId={teacherId} teacherName={teacherName} mine={mine}
        onClose={() => setOpen(false)} onSaved={setView} />}
    </section>
  );
}

/** Onglet « Mes avis » du professeur (`/espace/profil?onglet=avis`) : moyenne, avis de ses élèves et demande d'avis. */
export function TeacherReviewsPanel({ token, teacherId }: { token: string; teacherId: string }) {
  const toast = useToast();
  const [view, setView] = useState<TeacherReviews | null>(null);
  const [failure, setFailure] = useState('');
  const [retry, setRetry] = useState(0);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // EVO-080 : avis donné ou modifié par un élève, masqué par l'administration : relus en direct.
  const live = useLiveTick(['directory', 'learner'], { minGapMs: 1500 });

  useEffect(() => {
    let active = true;
    setFailure('');
    fetchTeacherReviews(token, teacherId).then((value) => { if (active) setView(value); }, (problem: unknown) => { if (active) setFailure(errorText(problem)); });
    return () => { active = false; };
  }, [token, teacherId, retry, live]);

  async function ask() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { requested, skipped } = await requestTeacherReviews(token);
      setAsking(false);
      toast(requested === 0
        ? 'Vos élèves ont déjà été sollicités il y a moins de 30 jours.'
        : `Demande envoyée à ${requested === 1 ? '1 élève' : `${requested} élèves`}${skipped ? ` (${skipped} déjà sollicité${skipped > 1 ? 's' : ''} ce mois-ci)` : ''}.`);
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  }

  if (failure) {
    return <div role="alert"><Callout tone="warning" title="Avis indisponibles"><p>{failure}</p>
      <button type="button" className="btn btn-outline btn-sm" onClick={() => setRetry((value) => value + 1)}>Réessayer</button></Callout></div>;
  }
  if (!view) return <div className="kit-skeleton-card" aria-label="Chargement de vos avis…" role="status"><Skeleton width="40%" height={18} /><Skeleton width="80%" /><Skeleton width="65%" /></div>;
  return (
    <div className="rv-panel" id="avis">
      <Card title="Vos avis" icon={<MessageSquareQuote size={18} />}
        description="Vos élèves, actuels ou anciens, vous notent de 1 à 5 étoiles. Les élèves qui cherchent un professeur voient votre moyenne et leurs commentaires."
        action={<button type="button" className="btn btn-primary btn-sm" onClick={() => { setError(''); setAsking(true); }}>
          <Send size={15} aria-hidden="true" /> Demander un avis à mes élèves</button>}>
        <div className="rv-panel-head">
          <span className="rv-panel-average">{view.average !== null && view.count > 0 ? averageText(view.average) : '–'}</span>
          <span className="rv-panel-meta">
            {view.average !== null && view.count > 0 && <Stars value={view.average} size={18} label={`Note moyenne ${averageText(view.average)} sur 5`} />}
            <span>{reviewCountText(view.count)} · {learnersText(view.learners)}</span>
          </span>
        </div>
        <ReviewList reviews={view.reviews} empty="Pas encore d’avis. Demandez à vos élèves ce qu’ils pensent de votre accompagnement." />
      </Card>
      {asking && (
        <Dialog title="Demander un avis à vos élèves ?" onClose={() => setAsking(false)}>
          <div className="rv-form">
            <ul className="dir-leave-list">
              <li>Chacun de vos élèves actuels reçoit une notification qui l’invite à vous noter, quand il le souhaite.</li>
              <li>Un élève déjà sollicité depuis moins de 30 jours n’est pas relancé.</li>
              <li>Les avis sont publics dans l’annuaire, signés du prénom et de l’initiale de l’élève.</li>
            </ul>
            {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
            <div className="rv-actions">
              <button type="button" className="btn btn-outline" onClick={() => setAsking(false)} disabled={busy}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={() => void ask()} disabled={busy}>
                <Send size={16} aria-hidden="true" /> {busy ? 'Envoi…' : 'Envoyer la demande'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

const SHEET_PREVIEW = 5;

/**
 * Volet de l'annuaire (EVO-073) : moyenne, nombre d'avis et élèves suivis, avis des élèves (les cinq plus récents, puis
 * tous) ; un ancien élève du professeur peut y donner ou modifier son avis.
 */
export function DirectoryTeacherReviews({ token, teacherId, teacherName }: { token: string; teacherId: string; teacherName: string }) {
  const [view, setView] = useState<TeacherReviews | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    fetchTeacherReviews(token, teacherId).then((value) => { if (active) setView(value); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [token, teacherId]);

  return (
    <section className="dir-sheet-section rv-sheet" aria-label="Avis des élèves">
      <h3>Avis des élèves</h3>
      {failed ? <p className="rv-empty">Les avis ne sont pas disponibles pour le moment.</p> : !view ? (
        <div role="status" aria-label="Chargement des avis…"><Skeleton width="50%" height={16} /><Skeleton width="90%" /><Skeleton width="75%" /></div>
      ) : (
        <>
          <ReviewSummary average={view.average} count={view.count} learners={view.learners} />
          <ReviewList reviews={all ? view.reviews : view.reviews.slice(0, SHEET_PREVIEW)}
            empty={`${teacherName} n’a pas encore d’avis de ses élèves.`} />
          {!all && view.reviews.length > SHEET_PREVIEW && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(true)}>Voir les {view.reviews.length} avis</button>
          )}
          {view.canReview && (
            <div className="rv-mine-empty">
              <p>{view.mine ? 'Vous avez donné votre avis sur ce professeur.' : 'Vous avez été suivi par ce professeur : votre avis aide les autres élèves.'}</p>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen(true)}>
                {view.mine ? <><PencilLine size={15} aria-hidden="true" /> Modifier mon avis</> : <><Star size={15} aria-hidden="true" /> Donner mon avis</>}
              </button>
            </div>
          )}
          {open && <ReviewDialog token={token} teacherId={teacherId} teacherName={teacherName} mine={view.mine}
            onClose={() => setOpen(false)} onSaved={setView} />}
        </>
      )}
    </section>
  );
}

/**
 * Fiche de compte d'un professeur (administration, EVO-073) : avis de ses élèves, masqués compris avec leur motif ;
 * masquer (motif) ou rendre visible demande le droit « Modifier les comptes ».
 */
export function AdminTeacherReviews({ token, teacherId, canModerate }: { token: string; teacherId: string; canModerate: boolean }) {
  const [view, setView] = useState<TeacherReviews | null>(null);
  const [failure, setFailure] = useState('');
  const live = useLiveTick(['directory', 'learner'], { minGapMs: 1500 });

  useEffect(() => {
    let active = true;
    setFailure('');
    fetchTeacherReviews(token, teacherId).then((value) => { if (active) setView(value); }, (problem: unknown) => { if (active) setFailure(errorText(problem)); });
    return () => { active = false; };
  }, [token, teacherId, live]);

  if (failure) return <Callout tone="warning">{failure}</Callout>;
  if (!view) return <div role="status" aria-label="Chargement des avis…"><Skeleton width="50%" height={16} /><Skeleton width="85%" /></div>;
  const hidden = view.reviews.filter((review) => review.hidden).length;
  return (
    <div className="rv-admin">
      <ReviewSummary average={view.average} count={view.count} learners={view.learners} />
      {hidden > 0 && <small className="rv-admin-hidden">{hidden === 1 ? '1 avis masqué' : `${hidden} avis masqués`}, hors de la moyenne.</small>}
      <ReviewList reviews={view.reviews} empty="Aucun avis pour le moment."
        moderation={canModerate ? { token, onChange: setView } : undefined} />
      {!canModerate && view.reviews.length > 0 && <small className="rv-admin-hidden">Masquer un avis demande le droit « Modifier les comptes ».</small>}
    </div>
  );
}
