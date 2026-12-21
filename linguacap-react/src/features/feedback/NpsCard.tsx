/**
 * Note de recommandation (EVO-091) : « Recommanderiez-vous LinguaKlar ? » de 0 à 10, environ tous les trois mois, sur
 * l'accueil de l'élève, du professeur et du suiveur. Carte dans la page (jamais une fenêtre) : « Pas cette fois » la
 * retire ; le service décide quand elle se montre (14 jours après l'arrivée, puis tous les 90 jours, jamais le jour d'une
 * autre invitation à noter). Un commentaire facultatif devient un avis lu par l'administration.
 */
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { CheckCircle2, HeartHandshake } from 'lucide-react';
import type { AccountRole } from '../../integration/api';
import { feedbackLimits, feedbackTextProblem, sendNps } from '../../integration/feedback';
import { errorText, newClientId } from '../exchanges/common';
import { settlePrompt, usePromptDecision } from './store';
import './feedback.css';

const questionOf = (role: AccountRole) => (role === 'teacher'
  ? 'Recommanderiez-vous LinguaKlar à un collègue ?'
  : 'Recommanderiez-vous LinguaKlar à un proche ?');

export function NpsCard({ token, role }: { token: string; role: AccountRole }) {
  const eligible = role === 'learner' || role === 'teacher' || role === 'follower';
  const ask = usePromptDecision(token, eligible ? { kind: 'nps' } : null);
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'open' | 'sending' | 'sent' | 'dismissed'>('open');
  const [error, setError] = useState('');
  const clientId = useRef(newClientId());
  const titleId = useId();
  const commentId = useId();
  if (!ask || state === 'dismissed') return null;

  if (state === 'sent') {
    return (
      <section className="fb-prompt fb-nps is-done" aria-labelledby={titleId}>
        <span className="fb-prompt-icon is-done" aria-hidden="true"><CheckCircle2 size={20} /></span>
        <div role="status">
          <h2 id={titleId}>Merci pour votre réponse !</h2>
          <p>Elle aide l’équipe à faire de LinguaKlar un outil que l’on a envie de recommander.</p>
        </div>
      </section>
    );
  }

  function keyboard(event: KeyboardEvent<HTMLButtonElement>, value: number) {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = Math.min(10, Math.max(0, value + delta));
    setScore(next);
    (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  }

  async function send() {
    if (score === null) { setError('Choisissez une note de 0 à 10.'); return; }
    const problem = feedbackTextProblem(comment, { required: false });
    if (problem) { setError(problem); return; }
    setState('sending');
    setError('');
    try {
      await sendNps(token, { score, ...(comment.trim() ? { comment: comment.trim() } : {}), clientId: clientId.current });
      settlePrompt(token, { kind: 'nps' });
      setState('sent');
    } catch (failure) {
      setError(errorText(failure));
      setState('open');
    }
  }

  return (
    <section className="fb-prompt fb-nps" aria-labelledby={titleId}>
      <div className="fb-prompt-head">
        <span className="fb-prompt-icon" aria-hidden="true"><HeartHandshake size={20} /></span>
        <div>
          <h2 id={titleId}>{questionOf(role)}</h2>
          <p>Une question, une fois par trimestre. Votre réponse n’est lue que par l’équipe LinguaKlar.</p>
        </div>
      </div>
      <div className="fb-nps-scale">
        <div className="fb-nps-options" role="radiogroup" aria-label={`${questionOf(role)} De 0 (pas du tout probable) à 10 (très probable)`}
          aria-invalid={Boolean(error) && score === null || undefined}>
          {Array.from({ length: 11 }, (_, value) => (
            <button key={value} type="button" role="radio" aria-checked={score === value} tabIndex={score === value || (score === null && value === 0) ? 0 : -1}
              aria-label={value === 0 ? '0 : pas du tout probable' : value === 10 ? '10 : très probable' : String(value)}
              className="fb-nps-option" onClick={() => { setScore(value); setError(''); }} onKeyDown={(event) => keyboard(event, value)}>
              {value}
            </button>
          ))}
        </div>
        <div className="fb-nps-ends" aria-hidden="true"><span>Pas du tout probable</span><span>Très probable</span></div>
      </div>
      {score !== null && (
        <div className="fb-comment">
          <label htmlFor={commentId}>{score >= 9 ? 'Qu’est-ce qui vous plaît le plus ?' : 'Que faudrait-il améliorer en priorité ?'} <span>(facultatif)</span></label>
          <textarea id={commentId} rows={2} maxLength={feedbackLimits.text} value={comment} onChange={(event) => { setComment(event.target.value); setError(''); }} />
        </div>
      )}
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      <div className="fb-prompt-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void send()} disabled={state === 'sending'}>
          {state === 'sending' ? 'Envoi…' : 'Envoyer ma réponse'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { settlePrompt(token, { kind: 'nps' }); setState('dismissed'); }} disabled={state === 'sending'}>Pas cette fois</button>
      </div>
    </section>
  );
}
