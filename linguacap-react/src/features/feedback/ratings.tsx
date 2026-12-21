/**
 * Notes des contenus (EVO-091) : étoiles de 1 à 5 nommées, motifs rapides pour une note de 3 ou moins, commentaire
 * facultatif. Deux entrées : l'invitation discrète en fin de module, d'exercice ou d'examen (`RatingPrompt`, carte dans la
 * page, jamais une fenêtre, que l'on peut ignorer ; le service décide si elle se montre) et le bouton « Noter » toujours
 * disponible (`RateButton`, panneau latéral). Une note par compte et par contenu, modifiable ; lue par l'administration seule.
 */
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, MessageSquareHeart, PencilLine, Star } from 'lucide-react';
import { Drawer } from '../../design/kit';
import type { AccountRole } from '../../integration/api';
import {
  canRate, feedbackLimits, feedbackViewer, feedbackTextProblem, ratingBody, ratingReasons, reasonLabels, saveRating, starLabels,
  type Rating, type RatingReason, type RatingTarget, type RatingTargetKind,
} from '../../integration/feedback';
import { errorText } from '../exchanges/common';
import { rememberRating, settlePrompt, useMyRating, usePromptDecision } from './store';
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
export function StarPicker({ value, onChange, label, invalid = false, compact = false }: {
  value: number | null; onChange: (value: number) => void; label: string; invalid?: boolean; compact?: boolean;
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
            className={`fb-picker-option${value !== null && rating <= value ? ' is-filled' : ''}`} onClick={() => onChange(rating)}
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
 * Invitation discrète à noter un contenu, en fin de module, d'exercice ou d'examen : carte dans la page (jamais une
 * fenêtre), « Ne pas noter » la retire. Le service décide si elle se montre (une fois par contenu, rythme limité).
 */
export function RatingPrompt({ token, target, question, enabled = true }: {
  token: string; target: RatingTarget; question?: string; enabled?: boolean;
}) {
  const ask = usePromptDecision(token, enabled ? { kind: target.kind, ref: target.ref } : null);
  const [draft, setDraft] = useState<Draft>(draftOf(null));
  const [state, setState] = useState<'open' | 'sending' | 'sent' | 'dismissed'>('open');
  const [error, setError] = useState('');
  const titleId = useId();
  if (!ask || state === 'dismissed') return null;

  if (state === 'sent') {
    return (
      <section className="fb-prompt is-done" aria-labelledby={titleId}>
        <span className="fb-prompt-icon is-done" aria-hidden="true"><CheckCircle2 size={20} /></span>
        <div role="status">
          <h2 id={titleId}>Merci pour votre note !</h2>
          <p>Elle aide l’équipe à améliorer LinguaKlar. Vous la retrouvez dans <Link to="/espace/mes-retours">Mes retours</Link>.</p>
        </div>
      </section>
    );
  }

  async function send() {
    setState('sending');
    setError('');
    const result = await submitRating(token, target, draft);
    if (result.error) { setError(result.error); setState('open'); return; }
    settlePrompt(token, target);
    setState('sent');
  }

  function dismiss() {
    settlePrompt(token, target);
    setState('dismissed');
  }

  return (
    <section className="fb-prompt" aria-labelledby={titleId}>
      <div className="fb-prompt-head">
        <span className="fb-prompt-icon" aria-hidden="true"><MessageSquareHeart size={20} /></span>
        <div>
          <h2 id={titleId}>{question ?? questions[target.kind]}</h2>
          <p><span className="fb-prompt-title">{target.title}</span> · Votre avis n’est lu que par l’équipe LinguaKlar.</p>
        </div>
      </div>
      <RatingFields draft={draft} onChange={(next) => { setDraft(next); setError(''); }} kind={target.kind} invalid={Boolean(error) && draft.rating === null}
        compact showComment={draft.rating !== null} />
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      <div className="fb-prompt-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void send()} disabled={state === 'sending'}>
          {state === 'sending' ? 'Envoi…' : 'Envoyer ma note'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={dismiss} disabled={state === 'sending'}>Ne pas noter</button>
      </div>
    </section>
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
        <p className="fb-drawer-lead">{questions[target.kind]} Votre note et votre commentaire ne sont lus que par l’équipe LinguaKlar.</p>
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
