/**
 * Notes des contenus (EVO-091) : étoiles de 1 à 5 nommées, motifs rapides pour une note de 3 ou moins, commentaire
 * facultatif. Deux entrées : l'invitation discrète en fin de module, d'exercice ou d'examen (`RatingPrompt`, carte dans la
 * page, jamais une fenêtre, que l'on peut ignorer ; le service décide si elle se montre) et le bouton « Noter » toujours
 * disponible (`RateButton`, panneau latéral). Une note par compte et par contenu, modifiable ; lue par l'administration seule.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, MessageSquareHeart, PencilLine, Star } from 'lucide-react';
import { Drawer } from '../../design/kit';
import { tokenOwner, type AccountRole } from '../../integration/api';
import {
  canRate, dismissPrompt, feedbackLimits, feedbackViewer, feedbackViewerId, feedbackTextProblem, ratingBody, ratingReasons, reasonLabels, saveRating, starLabels,
  type FeedbackOccasion, type PromptDismissChoice, type Rating, type RatingReason, type RatingTarget, type RatingTargetKind,
} from '../../integration/feedback';
import { errorText } from '../exchanges/common';
import { deferPrompt, forgetDeferred, rememberRating, settlePrompt, useMyRating, usePrompt } from './store';
import './feedback.css';

const questions: Record<RatingTargetKind, string> = {
  module: 'Qu’avez-vous pensé de ce module ?',
  course: 'Que pensez-vous de ce cours ?',
  exercise: 'Cette série vous a-t-elle plu ?',
  exam: 'Comment avez-vous trouvé cet examen ?',
  feature: 'Que pensez-vous de cette fonctionnalité ?',
};
const rateLabels: Record<RatingTargetKind, string> = {
  module: 'Noter ce module', course: 'Noter ce cours', exercise: 'Noter cette série', exam: 'Noter cet examen', feature: 'Noter cette fonctionnalité',
};

/** Étoiles d'une note (lecture seule), avec le libellé pour les lecteurs d'écran. */
export function Stars({ value, size = 15, withLabel = false }: { value: number; size?: number; withLabel?: boolean }) {
  const rounded = Math.round(value);
  const exact = Number.isInteger(value);
  const label = exact ? `${value} sur 5 : ${starLabels[value] ?? ''}` : `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} sur 5 en moyenne`;
  return (
    <span className="fb-stars" role="img" aria-label={label}>
      {[1, 2, 3, 4, 5].map((index) => <Star key={index} size={size} aria-hidden="true" className={index <= rounded ? 'is-on' : ''} />)}
      {withLabel && <span className="fb-stars-label" aria-hidden="true">{exact ? starLabels[value] : value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}</span>}
    </span>
  );
}

/** Choix de la note : cinq boutons radio nommés (« 4 sur 5 : Bon »), flèches du clavier comprises. */
export function StarPicker({ value, onChange, label, invalid = false, compact = false, onPick }: {
  value: number | null; onChange: (value: number) => void; label: string; invalid?: boolean; compact?: boolean;
  /** Note choisie d'un geste (clic, toucher, Entrée ou Espace) : les flèches déplacent seulement le choix (EVO-127). */
  onPick?: (value: number) => void;
}) {
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, rating: number) {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = Math.min(5, Math.max(1, rating + delta));
    onChange(next);
    (event.currentTarget.parentElement?.children[next - 1] as HTMLElement | undefined)?.focus();
  }
  return (
    <div className={`fb-picker${compact ? ' is-compact' : ''}`} role="radiogroup" aria-label={label} aria-invalid={invalid || undefined}>
      {[1, 2, 3, 4, 5].map((rating) => {
        const checked = value === rating;
        return (
          <button key={rating} type="button" role="radio" aria-checked={checked} tabIndex={checked || (value === null && rating === 1) ? 0 : -1}
            aria-label={`${rating} sur 5 : ${starLabels[rating]}`}
            className={`fb-picker-option${value !== null && rating <= value ? ' is-filled' : ''}`}
            onClick={() => { onChange(rating); onPick?.(rating); }}
            onKeyDown={(event) => keyboard(event, rating)}>
            <Star size={compact ? 22 : 24} aria-hidden="true" />
            <small>{starLabels[rating]}</small>
          </button>
        );
      })}
    </div>
  );
}

/** Motifs rapides d'une note de 3 ou moins (plusieurs au choix). */
function ReasonChips({ value, onChange }: { value: RatingReason[]; onChange: (value: RatingReason[]) => void }) {
  return (
    <fieldset className="fb-reasons">
      <legend>Qu’est-ce qui n’allait pas ? <span>(facultatif)</span></legend>
      <div>
        {ratingReasons.map((reason) => {
          const selected = value.includes(reason);
          return (
            <button key={reason} type="button" className="kit-chip" aria-pressed={selected}
              onClick={() => onChange(selected ? value.filter((item) => item !== reason) : [...value, reason])}>
              {reasonLabels[reason]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

interface Draft { rating: number | null; reasons: RatingReason[]; comment: string }
const draftOf = (rating: Rating | null | undefined): Draft => ({ rating: rating?.rating ?? null, reasons: rating?.reasons ?? [], comment: rating?.comment ?? '' });

/** Note, motifs et commentaire : partagés par l'invitation et le panneau. */
function RatingFields({ draft, onChange, kind, invalid, compact = false, showComment = true }: {
  draft: Draft; onChange: (draft: Draft) => void; kind: RatingTargetKind; invalid: boolean; compact?: boolean; showComment?: boolean;
}) {
  const commentId = useId();
  return (
    <div className="fb-fields">
      <StarPicker value={draft.rating} label={`Votre note : ${questions[kind]}`} invalid={invalid} compact={compact}
        onChange={(rating) => onChange({ ...draft, rating, reasons: rating <= 3 ? draft.reasons : [] })} />
      {draft.rating !== null && draft.rating <= 3 && <ReasonChips value={draft.reasons} onChange={(reasons) => onChange({ ...draft, reasons })} />}
      {showComment && (
        <div className="fb-comment">
          <label htmlFor={commentId}>Un commentaire ? <span>(facultatif)</span></label>
          <textarea id={commentId} rows={compact ? 2 : 3} maxLength={feedbackLimits.text} value={draft.comment}
            placeholder="Ce qui vous a plu, ce qui serait à améliorer…" onChange={(event) => onChange({ ...draft, comment: event.target.value })} />
        </div>
      )}
    </div>
  );
}

/** Enregistre la note ; renvoie le message d'erreur à afficher, ou null. */
async function submitRating(token: string, target: RatingTarget, draft: Draft): Promise<{ rating?: Rating; error?: string }> {
  if (draft.rating === null) return { error: 'Choisissez une note de 1 à 5 étoiles.' };
  const problem = feedbackTextProblem(draft.comment, { required: false });
  if (problem) return { error: problem };
  try {
    const rating = await saveRating(token, target, ratingBody(target, draft.rating, draft.reasons, draft.comment));
    void rememberRating(token, rating);
    return { rating };
  } catch (failure) {
    return { error: errorText(failure) };
  }
}

/**
 * Demande d'avis facultative (EVO-091, EVO-127), en fin de module, de séance, d'exercice, d'examen ou de jeu, ou après la
 * première utilisation d'une fonctionnalité : carte dans la page (ou bulle, `floating`), jamais une fenêtre. Une note en
 * un geste (toucher une étoile l'enregistre), puis un commentaire et des motifs facultatifs ; « Plus tard » (elle revient
 * dans quelques jours) et « Ne plus demander pour ceci ». Le service décide si elle se montre (`decided` : déjà décidé par
 * l'hôte des demandes) ; une demande écartée parce qu'une autre a eu lieu aujourd'hui est gardée pour un autre jour.
 */
export function RatingPrompt({ token, target, question, enabled = true, occasion, game, decided, floating = false, onDone }: {
  token: string; target: RatingTarget; question?: string; enabled?: boolean;
  occasion?: FeedbackOccasion; game?: string;
  /** Clé de l'invitation déjà accordée par le service (hôte des demandes) : rien n'est redemandé. */
  decided?: string;
  floating?: boolean;
  /** La demande est close (note, plus tard, ne plus demander). */
  onDone?: () => void;
}) {
  const promptTarget = enabled && !decided ? { kind: target.kind, ref: target.ref, occasion, game } : null;
  const decision = usePrompt(token, promptTarget);
  const promptKey = decided ?? (decision?.ask ? decision.promptKey : null);
  const [draft, setDraft] = useState<Draft>(draftOf(null));
  const [state, setState] = useState<'open' | 'sending' | 'rated' | 'commenting' | 'sent' | 'dismissed'>('open');
  const [error, setError] = useState('');
  const titleId = useId();
  const owner = feedbackViewerId() ?? tokenOwner(token);
  const settled = useRef(false);

  // Écartée aujourd'hui (une autre demande a déjà eu lieu) : gardée sur cet appareil pour un autre jour.
  const retryAfter = !decided && decision && !decision.ask ? decision.retryAfter : null;
  useEffect(() => {
    if (retryAfter && owner) deferPrompt(owner, { target, occasion, game, question, retryAfter });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryAfter, owner]);

  if (!promptKey || state === 'dismissed') return null;

  function close() {
    if (settled.current) return;
    settled.current = true;
    settlePrompt(token, { kind: target.kind, ref: target.ref, occasion, game });
    if (owner) forgetDeferred(owner, { target, occasion, game });
  }

  async function save(next: Draft, after: 'rated' | 'sent') {
    const before = state;
    setState(before === 'open' ? 'sending' : 'commenting');
    setError('');
    const result = await submitRating(token, target, next);
    if (result.error) { setError(result.error); setState(before === 'open' ? 'open' : 'rated'); return; }
    close();
    setState(after);
    // Le remerciement reste lisible un instant avant que la bulle se referme.
    if (after === 'sent' && onDone) window.setTimeout(onDone, 2500);
  }

  function pick(rating: number) {
    const next = { ...draft, rating, reasons: rating <= 3 ? draft.reasons : [] };
    setDraft(next);
    void save(next, 'rated');
  }

  function dismiss(choice: PromptDismissChoice) {
    close();
    setState('dismissed');
    onDone?.();
    dismissPrompt(token, promptKey!, choice).then((result) => {
      if (choice === 'later' && result.retryAfter && owner) deferPrompt(owner, { target, occasion, game, question, retryAfter: result.retryAfter });
    }, () => { /* hors ligne : la demande reviendra comme une invitation ignorée */ });
  }

  const className = `fb-prompt${floating ? ' is-floating' : ''}`;
  if (state === 'sent') {
    return (
      <section className={`${className} is-done`} aria-labelledby={titleId}>
        <span className="fb-prompt-icon is-done" aria-hidden="true"><CheckCircle2 size={20} /></span>
        <div role="status">
          <h2 id={titleId}>Merci pour votre avis !</h2>
          <p>Il aide l’équipe à améliorer LinguaKlar. Vous le retrouvez dans <Link to="/espace/mes-retours">Mes retours</Link>.</p>
        </div>
      </section>
    );
  }

  const rated = state === 'rated' || state === 'commenting';
  return (
    <section className={className} aria-labelledby={titleId}>
      <div className="fb-prompt-head">
        <span className={`fb-prompt-icon${rated ? ' is-done' : ''}`} aria-hidden="true">{rated ? <CheckCircle2 size={20} /> : <MessageSquareHeart size={20} />}</span>
        <div role={rated ? 'status' : undefined}>
          <h2 id={titleId}>{rated ? 'Merci pour votre note !' : question ?? questions[target.kind]}</h2>
          <p>{rated
            ? <>Elle est enregistrée. Un mot de plus ? <span className="fb-optional">(facultatif)</span></>
            : <><span className="fb-prompt-title">{target.title}</span> · Facultatif, lu seulement par l’équipe LinguaKlar.</>}</p>
        </div>
      </div>
      <div className="fb-fields">
        <StarPicker value={draft.rating} label={`Votre note : ${question ?? questions[target.kind]}`} compact
          onChange={(rating) => { setDraft({ ...draft, rating, reasons: rating <= 3 ? draft.reasons : [] }); setError(''); }}
          onPick={(rating) => { if (state === 'open' || state === 'rated') pick(rating); }} />
        {rated && <RatingExtras draft={draft} onChange={(next) => { setDraft(next); setError(''); }} />}
      </div>
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      <div className="fb-prompt-actions">
        {rated ? (
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void save(draft, 'sent')}
              disabled={state === 'commenting' || (!draft.comment.trim() && !draft.reasons.length)}>
              {state === 'commenting' ? 'Envoi…' : 'Envoyer mon commentaire'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setState('dismissed'); onDone?.(); }}
              disabled={state === 'commenting'}>Terminer</button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => dismiss('later')} disabled={state === 'sending'}>Plus tard</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => dismiss('never')} disabled={state === 'sending'}>
              Ne plus demander pour ceci
            </button>
          </>
        )}
      </div>
    </section>
  );
}

/** Motifs (note de 3 ou moins) et commentaire facultatifs, après la note en un geste. */
function RatingExtras({ draft, onChange }: { draft: Draft; onChange: (draft: Draft) => void }) {
  const commentId = useId();
  return (
    <>
      {draft.rating !== null && draft.rating <= 3 && <ReasonChips value={draft.reasons} onChange={(reasons) => onChange({ ...draft, reasons })} />}
      <div className="fb-comment">
        <label htmlFor={commentId}>Un commentaire ? <span>(facultatif)</span></label>
        <textarea id={commentId} rows={2} maxLength={feedbackLimits.text} value={draft.comment}
          placeholder="Ce qui vous a plu, ce qui serait à améliorer…" onChange={(event) => onChange({ ...draft, comment: event.target.value })} />
      </div>
    </>
  );
}

/** Panneau « Noter » : création ou modification de la note d'un contenu. */
export function RatingDrawer({ token, target, rating, onClose, onSaved }: {
  token: string; target: RatingTarget; rating: Rating | null | undefined; onClose: () => void; onSaved?: (rating: Rating) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(rating));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formId = useId();
  const sent = useRef(false);

  async function send() {
    if (sent.current) return;
    setBusy(true);
    setError('');
    const result = await submitRating(token, target, draft);
    setBusy(false);
    if (result.error || !result.rating) { setError(result.error ?? 'Le service est momentanément indisponible. Réessayez.'); return; }
    sent.current = true;
    onSaved?.(result.rating);
    onClose();
  }

  return (
    <Drawer title={rating ? 'Modifier ma note' : rateLabels[target.kind]} description={target.title} onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>Annuler</button>
        <button type="submit" form={formId} className="btn btn-primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer ma note'}</button>
      </>}>
      <form id={formId} className="fb-drawer-form" onSubmit={(event) => { event.preventDefault(); void send(); }} noValidate>
        <p className="fb-drawer-lead">{questions[target.kind]} Votre note et votre commentaire ne sont lus que par l’équipe LinguaKarl.</p>
        <RatingFields draft={draft} onChange={(next) => { setDraft(next); setError(''); }} kind={target.kind} invalid={Boolean(error) && draft.rating === null} />
        {error && <p className="inline-message warning" role="alert">{error}</p>}
      </form>
    </Drawer>
  );
}

/** Bouton « Noter ce module » (ou « Ma note : 4/5 » une fois noté), toujours disponible pour les rôles qui notent ce contenu. */
export function RateButton({ token, role, target, className = 'btn btn-outline btn-sm' }: {
  token: string; role?: AccountRole; target: RatingTarget; className?: string;
}) {
  const viewer = role ?? feedbackViewer();
  const allowed = viewer !== null && canRate(viewer, target.kind);
  const rating = useMyRating(token, target, allowed);
  const [open, setOpen] = useState(false);
  if (!allowed) return null;
  return (
    <>
      <button type="button" className={`${className} fb-rate`} onClick={() => setOpen(true)}
        aria-label={rating ? `Modifier ma note : ${rating.rating} sur 5` : rateLabels[target.kind]}>
        {rating
          ? <><PencilLine size={15} aria-hidden="true" /> Ma note : <Stars value={rating.rating} size={13} /></>
          : <><Star size={15} aria-hidden="true" /> {rateLabels[target.kind]}</>}
      </button>
      {open && <RatingDrawer token={token} target={target} rating={rating} onClose={() => setOpen(false)} />}
    </>
  );
}
