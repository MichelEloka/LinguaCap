/**
 * Avis de testeur sur les modules (EVO-058) : note de 1 à 5 nommée, avis sur la qualité et axes d'amélioration
 * (PUT /tests/module-reviews/{moduleId}, un avis par testeur et par module, modifiable). Servi à trois endroits pour un
 * élève testeur : l'onglet « Modules » de l'espace Tests, la page d'un module de la bibliothèque (carte) et l'en-tête
 * d'une séance (bouton compact). Ce module n'importe pas le catalogue des fonctionnalités (bibliothèque et séance légères).
 */
import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CheckCircle2, FlaskConical, MessageSquareText, PencilLine, Star } from 'lucide-react';
import { Badge, EmptyState } from '../../components/ui';
import { Callout, Drawer, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import type { Library, LibraryLevel, LibraryModule } from '../../integration/v2';
import { useLiveSignal } from '../../integration/live';
import {
  fetchMyTests, ratingLabels, saveModuleReview, testLimits, testTextProblem, type ModuleReview, type ModuleReviewRequest, type MyTests,
} from '../../integration/testing';
import { errorText } from '../exchanges/common';
import { useTester } from './tester-context';
import './testing.css';

/** Module à noter : ce que l'avis enregistre avec la note (titre, niveau, langue, version du parcours). */
export interface ReviewedModule {
  moduleId: string;
  moduleTitle: string;
  levelCode?: string | null;
  languageId?: string | null;
  trackVersionId?: string | null;
  position?: number;
}

export function reviewedModule(level: Pick<LibraryLevel, 'levelCode' | 'trackVersionId'>, module: Pick<LibraryModule, 'id' | 'title' | 'position'>, languageId: string | null): ReviewedModule {
  return { moduleId: module.id, moduleTitle: module.title, levelCode: level.levelCode, languageId, trackVersionId: level.trackVersionId, position: module.position };
}

// Les avis de l'appelant, partagés entre les écrans ouverts pendant la session (une seule lecture de /tests/me).
let shared: { token: string; promise: Promise<MyTests> } | null = null;
const listeners = new Set<(tests: MyTests) => void>();

export function loadMyTests(token: string, fresh = false): Promise<MyTests> {
  if (!shared || shared.token !== token || fresh) {
    const promise = fetchMyTests(token);
    shared = { token, promise };
    promise.catch(() => { if (shared?.promise === promise) shared = null; });
  }
  return shared.promise;
}

/** Remplace la copie partagée (après un verdict ou un avis) et prévient les écrans abonnés. */
export function publishMyTests(token: string, tests: MyTests) {
  shared = { token, promise: Promise.resolve(tests) };
  listeners.forEach((listener) => listener(tests));
}

export function useMyTests(token: string, enabled = true) {
  const [tests, setTests] = useState<MyTests | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useLiveSignal(['tests'], () => setReload((value) => value + 1), { enabled });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setError('');
    loadMyTests(token, reload > 0).then((value) => { if (active) setTests(value); }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    const listen = (value: MyTests) => { if (active) setTests(value); };
    listeners.add(listen);
    return () => { active = false; listeners.delete(listen); };
  }, [token, enabled, reload]);
  return { tests, error, retry: () => setReload((value) => value + 1) };
}

/** Enregistre l'avis rendu par le service dans la copie partagée. */
function rememberReview(token: string, review: ModuleReview, current: MyTests | null) {
  const base = current ?? { results: [], reviews: [] };
  publishMyTests(token, { ...base, reviews: [review, ...base.reviews.filter((item) => item.moduleId !== review.moduleId)] });
}

/** Étoiles d'une note (lecture seule), avec le libellé pour les lecteurs d'écran. */
export function RatingStars({ value, size = 15, withLabel = false }: { value: number; size?: number; withLabel?: boolean }) {
  const rounded = Math.round(value);
  const label = Number.isInteger(value) ? `${value} sur 5 : ${ratingLabels[value] ?? ''}` : `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} sur 5 en moyenne`;
  return (
    <span className="ts-stars" role="img" aria-label={label}>
      {[1, 2, 3, 4, 5].map((index) => <Star key={index} size={size} aria-hidden="true" className={index <= rounded ? 'is-on' : ''} />)}
      {withLabel && <span className="ts-stars-label" aria-hidden="true">{Number.isInteger(value) ? ratingLabels[value] : value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}</span>}
    </span>
  );
}

/** Choix de la note : cinq grands boutons radio, chacun nommé (« 4 · Bon »). */
function RatingPicker({ value, onChange, invalid }: { value: number | null; onChange: (value: number) => void; invalid: boolean }) {
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, rating: number) {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = Math.min(5, Math.max(1, rating + delta));
    onChange(next);
    (event.currentTarget.parentElement?.children[next - 1] as HTMLElement | undefined)?.focus();
  }
  return (
    <div className="ts-rating" role="radiogroup" aria-label="Note du module" aria-invalid={invalid || undefined}>
      {[1, 2, 3, 4, 5].map((rating) => {
        const checked = value === rating;
        return (
          <button key={rating} type="button" role="radio" aria-checked={checked} tabIndex={checked || (value === null && rating === 1) ? 0 : -1}
            aria-label={`${rating} sur 5 : ${ratingLabels[rating]}`}
            className={`ts-rating-option${value !== null && rating <= value ? ' is-filled' : ''}`} onClick={() => onChange(rating)} onKeyDown={(event) => keyboard(event, rating)}>
            <Star size={22} aria-hidden="true" />
            <strong>{rating}</strong>
            <small>{ratingLabels[rating]}</small>
          </button>
        );
      })}
    </div>
  );
}

/** Formulaire de l'avis (création ou modification). */
export function ModuleReviewDrawer({ token, module, review, onClose, onSaved }: {
  token: string; module: ReviewedModule; review: ModuleReview | null; onClose: () => void; onSaved?: (review: ModuleReview) => void;
}) {
  const toast = useToast();
  const [rating, setRating] = useState<number | null>(review?.rating ?? null);
  const [opinion, setOpinion] = useState(review?.opinion ?? '');
  const [improvements, setImprovements] = useState(review?.improvements ?? '');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const opinionProblem = testTextProblem(opinion, { required: false, max: testLimits.review });
  const improvementsProblem = testTextProblem(improvements, { required: false, max: testLimits.review });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    if (busy || rating === null || opinionProblem || improvementsProblem) return;
    setBusy(true);
    setError('');
    const body: ModuleReviewRequest = {
      moduleTitle: module.moduleTitle.slice(0, testLimits.moduleTitle), rating, opinion: opinion.trim(), improvements: improvements.trim(),
      ...(module.levelCode ? { levelCode: module.levelCode } : {}),
      ...(module.languageId ? { languageId: module.languageId } : {}),
      ...(module.trackVersionId ? { trackVersionId: module.trackVersionId } : {}),
    };
    try {
      const saved = await saveModuleReview(token, module.moduleId, body);
      const current = await loadMyTests(token).catch(() => null);
      rememberReview(token, saved, current);
      toast(review ? 'Avis mis à jour : merci.' : 'Merci : votre avis est enregistré.');
      onSaved?.(saved);
      onClose();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title={review ? 'Modifier mon avis' : 'Donner mon avis'} onClose={onClose}
      description={<>{module.levelCode ? `${module.levelCode} · ` : ''}{module.position ? `Module ${module.position} · ` : ''}{module.moduleTitle}</>}
      footer={<>
        <button type="button" className="btn btn-outline" onClick={onClose}>Annuler</button>
        <button type="submit" className="btn btn-primary" form="ts-review-form" disabled={busy}>
          <CheckCircle2 size={17} aria-hidden="true" /> {busy ? 'Enregistrement…' : 'Enregistrer mon avis'}
        </button>
      </>}>
      <form id="ts-review-form" className="ts-form" onSubmit={submit} noValidate>
        {review?.handledAt && <Callout tone="success" title="Pris en compte par l’équipe">Vous pouvez encore modifier votre avis : l’équipe verra la nouvelle version.</Callout>}
        <fieldset className="ts-fieldset">
          <legend>Votre note</legend>
          <RatingPicker value={rating} onChange={setRating} invalid={touched && rating === null} />
          {touched && rating === null && <p className="ts-field-error" role="alert">Choisissez une note de 1 à 5.</p>}
        </fieldset>
        <label className="ts-field">
          <span>Votre avis sur la qualité</span>
          <textarea rows={5} value={opinion} maxLength={testLimits.review} onChange={(event) => setOpinion(event.target.value)}
            placeholder="Clarté des leçons, intérêt des exercices, sons et images, difficulté…" />
          <small className="ts-counter">{[...opinion.trim()].length.toLocaleString('fr-FR')} / {testLimits.review.toLocaleString('fr-FR')}</small>
          {touched && opinionProblem && <span className="ts-field-error" role="alert">{opinionProblem}</span>}
        </label>
        <label className="ts-field">
          <span>Axes d’amélioration</span>
          <textarea rows={5} value={improvements} maxLength={testLimits.review} onChange={(event) => setImprovements(event.target.value)}
            placeholder="Ce qui rendrait ce module plus clair, plus utile ou plus agréable." />
          <small className="ts-counter">{[...improvements.trim()].length.toLocaleString('fr-FR')} / {testLimits.review.toLocaleString('fr-FR')}</small>
          {touched && improvementsProblem && <span className="ts-field-error" role="alert">{improvementsProblem}</span>}
        </label>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      </form>
    </Drawer>
  );
}

/** État d'un avis : « Pas encore noté » ou étoiles, et « Pris en compte par l'équipe ». */
function ReviewState({ review }: { review: ModuleReview | null }) {
  if (!review) return <span className="ts-review-none">Pas encore noté</span>;
  return (
    <span className="ts-review-state">
      <RatingStars value={review.rating} withLabel />
      {review.handledAt && <Badge tone="green"><CheckCircle2 size={12} aria-hidden="true" />Pris en compte par l’équipe</Badge>}
    </span>
  );
}

/** Carte « Votre avis de testeur sur ce module » de la page d'un module (bibliothèque), testeurs seulement. */
export function ModuleReviewCard({ token, module }: { token: string; module: ReviewedModule }) {
  const { tester } = useTester();
  const { tests } = useMyTests(token, tester);
  const [open, setOpen] = useState(false);
  if (!tester) return null;
  const review = tests?.reviews.find((item) => item.moduleId === module.moduleId) ?? null;
  return (
    <section className="ts-module-card" aria-labelledby={`ts-module-card-${module.moduleId}`}>
      <span className="ts-module-card-icon" aria-hidden="true"><FlaskConical size={18} /></span>
      <div className="ts-module-card-text">
        <h3 id={`ts-module-card-${module.moduleId}`}>Votre avis de testeur sur ce module</h3>
        {tests ? <ReviewState review={review} /> : <span className="ts-review-none">Chargement de votre avis…</span>}
      </div>
      <button type="button" className="btn btn-soft btn-sm" onClick={() => setOpen(true)} disabled={!tests}>
        {review ? <><PencilLine size={15} aria-hidden="true" /> Modifier mon avis</> : <><MessageSquareText size={15} aria-hidden="true" /> Donner mon avis</>}
      </button>
      {open && <ModuleReviewDrawer token={token} module={module} review={review} onClose={() => setOpen(false)} />}
    </section>
  );
}

/** Bouton compact « Avis de testeur sur ce module » de l'en-tête d'une séance, testeurs seulement. */
export function ModuleReviewButton({ token, moduleId, levelCode }: { token: string; moduleId: string; levelCode?: string | null }) {
  const { tester } = useTester();
  const { tests } = useMyTests(token, tester);
  const [module, setModule] = useState<ReviewedModule | null>(null);
  const [open, setOpen] = useState(false);

  // Titre, niveau et version du module : relus dans la bibliothèque de l'élève.
  useEffect(() => {
    if (!tester) return;
    let active = true;
    requestApi<Library>('/learning/library', token).then((library) => {
      if (!active) return;
      const levels = [...library.levels].sort((a, b) => Number(b.levelCode === levelCode) - Number(a.levelCode === levelCode));
      for (const level of levels) {
        const found = level.modules.find((item) => item.id === moduleId);
        if (found) { setModule(reviewedModule(level, found, library.languageId)); return; }
      }
    }, () => undefined);
    return () => { active = false; };
  }, [tester, token, moduleId, levelCode]);

  if (!tester || !module) return null;
  const review = tests?.reviews.find((item) => item.moduleId === moduleId) ?? null;
  return (
    <>
      <button type="button" className="btn btn-soft btn-sm ts-session-button" onClick={() => setOpen(true)} disabled={!tests}>
        <FlaskConical size={15} aria-hidden="true" /> Avis de testeur sur ce module
        {review && <RatingStars value={review.rating} size={12} />}
      </button>
      {open && <ModuleReviewDrawer token={token} module={module} review={review} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Onglet « Modules » de l'élève testeur : modules de sa bibliothèque par niveau, avec l'état de son avis. */
export function TesterModulesTab({ token }: { token: string }) {
  const { tests, error: testsError, retry } = useMyTests(token);
  const [library, setLibrary] = useState<Library | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<ReviewedModule | null>(null);

  useEffect(() => {
    let active = true;
    setError('');
    requestApi<Library>('/learning/library', token).then((value) => { if (active) setLibrary(value); }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, reload]);

  const reviews = useMemo(() => new Map((tests?.reviews ?? []).map((review) => [review.moduleId, review])), [tests]);
  const levels = (library?.levels ?? []).filter((level) => level.modules.length > 0);
  const total = levels.reduce((sum, level) => sum + level.modules.length, 0);
  const rated = levels.reduce((sum, level) => sum + level.modules.filter((module) => reviews.has(module.id)).length, 0);

  if (error || testsError) {
    return (
      <div role="alert"><Callout tone="warning" title="Modules indisponibles"><p>{error || testsError}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => { setReload((value) => value + 1); retry(); }}>Réessayer</button>
      </Callout></div>
    );
  }
  if (!library || !tests) return <SkeletonCard lines={5} label="Chargement des modules…" />;
  if (!levels.length) return <EmptyState icon={<FlaskConical size={26} />} title="Aucun module à noter" description="Les modules de votre bibliothèque apparaîtront ici dès leur publication." />;

  return (
    <div className="ts-modules">
      <p className="ts-modules-intro">
        Donnez une note et votre avis sur chaque module que vous parcourez : <strong>{rated} sur {total}</strong> noté{rated > 1 ? 's' : ''}.
        Vous pouvez aussi le faire depuis la page du module dans la bibliothèque, ou pendant une séance.
      </p>
      {levels.map((level) => (
        <section key={level.trackVersionId} className="kit-card is-flush ts-level" aria-labelledby={`ts-level-${level.levelCode}`}>
          <header className="ts-level-head">
            <span className="ts-level-code" aria-hidden="true">{level.levelCode}</span>
            <div><h2 id={`ts-level-${level.levelCode}`}>{level.levelTitle || `Niveau ${level.levelCode}`}</h2>
              <p>{level.modules.filter((module) => reviews.has(module.id)).length} sur {level.modules.length} notés</p></div>
          </header>
          <ul className="ts-module-list">
            {level.modules.map((module) => {
              const review = reviews.get(module.id) ?? null;
              const target = reviewedModule(level, module, library.languageId);
              return (
                <li key={module.id} className="ts-module-row">
                  <span className="ts-module-num" aria-hidden="true">{module.position}</span>
                  <span className="ts-module-main">
                    <strong>{module.title}</strong>
                    <ReviewState review={review} />
                  </span>
                  <button type="button" className={`btn btn-sm ${review ? 'btn-ghost' : 'btn-soft'}`} onClick={() => setEditing(target)}
                    aria-label={`${review ? 'Modifier mon avis' : 'Donner mon avis'} : ${module.title}`}>
                    {review ? <><PencilLine size={15} aria-hidden="true" /> Modifier</> : <><MessageSquareText size={15} aria-hidden="true" /> Donner mon avis</>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {editing && <ModuleReviewDrawer token={token} module={editing} review={reviews.get(editing.moduleId) ?? null} onClose={() => setEditing(null)} />}
    </div>
  );
}
