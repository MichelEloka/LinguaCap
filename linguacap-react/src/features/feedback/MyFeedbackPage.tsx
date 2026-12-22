/**
 * « Mes retours » (EVO-091, `/espace/mes-retours`) : les avis de l'appelant avec les réponses signées « L'équipe
 * LinguaKlar », ce que l'équipe en a fait (« Vous avez dit, nous avons fait ») et ses notes, modifiables. `?retour=<id>`
 * (lien des avis de la cloche) met l'avis en avant. Rien de tout cela n'est montré aux autres utilisateurs.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, MessageSquareHeart, MessageSquareText, PencilLine, Star } from 'lucide-react';
import { LogoMark } from '../../components/Logo';
import { Badge, EmptyState, PageHeading } from '../../components/ui';
import { SkeletonCard } from '../../design/kit';
import type { AccountRole } from '../../integration/api';
import {
  areaTitle, feedbackKindLabels, feedbackStatusLabels, reasonLabels, targetKindLabels, type FeedbackItem, type Rating, type RatingTarget,
} from '../../integration/feedback';
import { FeedbackDialog } from './FeedbackDialog';
import { RatingDrawer, Stars } from './ratings';
import { useMyFeedback } from './store';
import './feedback.css';

const dateOf = (value: string) => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

function subjectOf(item: FeedbackItem) {
  if (item.rating) return `${targetKindLabels[item.rating.targetKind].one} · ${item.rating.targetTitle}`;
  if (item.kind === 'feature') return `Fonctionnalité · ${areaTitle(item.area)}`;
  if (item.kind === 'nps') return `Note de recommandation · ${item.npsScore ?? '—'} sur 10`;
  return feedbackKindLabels[item.kind];
}

function ItemCard({ item, highlighted }: { item: FeedbackItem; highlighted: boolean }) {
  const status = feedbackStatusLabels[item.status];
  return (
    <li id={`retour-${item.id}`} className={`fb-item${highlighted ? ' is-highlighted' : ''}`} tabIndex={highlighted ? -1 : undefined}>
      <div className="fb-item-head">
        <span className="fb-item-subject">{subjectOf(item)}</span>
        <Badge tone={status.tone}>{status.author}</Badge>
      </div>
      <p className="fb-item-text">{item.text}</p>
      <p className="fb-item-meta">Avis n° {item.number} · envoyé le {dateOf(item.createdAt)}</p>
      {item.replies.length > 0 && (
        <ol className="fb-replies" aria-label="Réponses de l’équipe">
          {item.replies.map((reply) => (
            <li key={reply.id} className={`fb-reply is-${reply.kind}`}>
              <strong>{reply.kind === 'handled' ? <><CheckCircle2 size={15} aria-hidden="true" /> Traité par {reply.author}</> : reply.author}</strong>
              {reply.text && <p>{reply.text}</p>}
              <small>{dateOf(reply.createdAt)}</small>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

const targetOfRating = (rating: Rating): RatingTarget => ({
  kind: rating.targetKind, ref: rating.targetRef, title: rating.targetTitle, levelCode: rating.levelCode, languageId: rating.languageId,
  trackVersionId: rating.trackVersionId,
});

export function MyFeedbackPage({ token, role }: { token: string; role: AccountRole }) {
  const { value, error, retry } = useMyFeedback(token);
  const [params] = useSearchParams();
  const focus = params.get('retour');
  const [giving, setGiving] = useState(false);
  const [editing, setEditing] = useState<Rating | null>(null);

  useEffect(() => {
    if (!focus || !value) return;
    const element = document.getElementById(`retour-${focus}`);
    element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    element?.focus({ preventScroll: true });
  }, [focus, value]);

  const done = value?.items.filter((item) => item.status === 'handled' && item.replies.some((reply) => reply.kind === 'handled' && reply.text)) ?? [];

  return (
    <div className="fb-page">
      <PageHeading title="Mes retours"
        description="Vos avis et vos notes, avec les réponses de l’équipe LinguaKlar. Ni votre professeur ni les autres utilisateurs ne les voient."
        action={<button type="button" className="btn btn-primary" onClick={() => setGiving(true)}><MessageSquareHeart size={17} aria-hidden="true" /> Donner mon avis</button>} />

      {error && !value && (
        <div className="inline-message warning" role="alert">{error} <button type="button" className="btn btn-ghost btn-sm" onClick={retry}>Réessayer</button></div>
      )}
      {!value && !error && <SkeletonCard lines={4} label="Chargement de vos retours…" />}

      {value && (
        <>
          {done.length > 0 && (
            <section className="fb-section fb-done" aria-labelledby="fb-done-title">
              <h2 id="fb-done-title"><LogoMark size={20} className="fb-done-mark" /> Vous avez dit, nous avons fait</h2>
              <ul>
                {done.map((item) => {
                  const handled = [...item.replies].reverse().find((reply) => reply.kind === 'handled');
                  return (
                    <li key={item.id}>
                      <p className="fb-done-said">« {item.text.length > 160 ? `${item.text.slice(0, 159)}…` : item.text} »</p>
                      <p className="fb-done-did"><CheckCircle2 size={15} aria-hidden="true" /> {handled?.text}</p>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="fb-section" aria-labelledby="fb-items-title">
            <h2 id="fb-items-title"><MessageSquareText size={18} aria-hidden="true" /> Mes avis</h2>
            {value.items.length ? (
              <ul className="fb-items">
                {value.items.map((item) => <ItemCard key={item.id} item={item} highlighted={item.id === focus} />)}
              </ul>
            ) : (
              <EmptyState icon={<MessageSquareHeart size={26} />} title="Aucun avis pour le moment"
                description="Une idée, une gêne, un coup de cœur ? L’équipe lit chaque avis et vous répond ici."
                action={<button type="button" className="btn btn-outline btn-sm" onClick={() => setGiving(true)}>Donner mon avis</button>} />
            )}
          </section>

          <section className="fb-section" aria-labelledby="fb-ratings-title">
            <h2 id="fb-ratings-title"><Star size={18} aria-hidden="true" /> Mes notes</h2>
            {value.ratings.length ? (
              <ul className="fb-ratings">
                {value.ratings.map((rating) => (
                  <li key={`${rating.targetKind}/${rating.targetRef}`} className="fb-rating-row">
                    <div className="fb-rating-main">
                      <span className="fb-rating-kind">{targetKindLabels[rating.targetKind].one}{rating.levelCode ? ` · ${rating.levelCode}` : ''}</span>
                      <strong>{rating.targetTitle}</strong>
                      {rating.reasons.length > 0 && <span className="fb-rating-reasons">{rating.reasons.map((reason) => reasonLabels[reason]).join(' · ')}</span>}
                      {rating.comment && <span className="fb-rating-comment">« {rating.comment} »</span>}
                    </div>
                    <Stars value={rating.rating} withLabel />
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(rating)}
                      aria-label={`Modifier ma note : ${rating.targetTitle}`}>
                      <PencilLine size={15} aria-hidden="true" /> Modifier
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="fb-empty">Vous n’avez encore rien noté. En fin de module, de série d’exercices ou d’examen, LinguaKlar vous le propose de
                temps en temps ; vous pouvez aussi noter un module ou un cours depuis la bibliothèque.</p>
            )}
          </section>
        </>
      )}

      {giving && <FeedbackDialog token={token} role={role} screen={window.location.pathname} onClose={() => setGiving(false)} />}
      {editing && <RatingDrawer token={token} target={targetOfRating(editing)} rating={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
