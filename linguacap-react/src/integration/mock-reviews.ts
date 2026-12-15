/*
 * Simulateur · avis des élèves sur leur professeur (EVO-073, EVO-074), branché par mock-api.ts avant `mock-directory`
 * (il complète l'annuaire et la fin de l'accompagnement par `next()`).
 *
 * - `GET /teachers/{id}/reviews` : élève (professeur actif), le professeur lui-même, administration ; 403 pour un autre
 *   professeur ou un suiveur ; 404 pour un compte qui n'est pas professeur. Avis masqués : ni listés ni comptés, sauf pour
 *   l'administration.
 * - `PUT /teachers/{id}/review` `{ rating 1-5, comment? ≤ 1000 }` : élève actuel ou ancien (403 sinon) ; un avis par élève,
 *   modifiable ; le professeur reçoit l'avis `directory_review_received`.
 * - `POST /me/review-requests` `{ learnerIds? }` (professeur) → `{ requested, skipped }` : élèves actuels, une demande par
 *   élève tous les 30 jours ; chaque élève reçoit l'avis `directory_review_requested` (lien `/espace/contrat?avis=1`).
 * - `POST /admin/teacher-reviews/{id}/hide` `{ reason }` et `/show` `{}` (administration).
 * - Annuaire (EVO-073) : chaque fiche (`GET /teachers`, `GET /me/directory-card`, `GET|PUT /admin/teachers/{id}/directory`)
 *   reçoit `learners`, `average` et `reviewCount`.
 * - Fin de l'accompagnement (`POST /me/teacher/leave`, `POST /learners/{id}/release`) : l'ancien professeur est gardé dans
 *   l'historique de l'élève, qui peut encore le noter.
 * - Exemples : Marie Weber a deux avis (Yanis 5 étoiles, Awa 4) ; Nora (élève de Marie Weber) n'a pas encore donné le
 *   sien ; Anna Keller trois avis, Sophie Lambert un, Karim Haddad aucun (élèves fictifs sans compte).
 */
import {
  conflict, extensionState, forbidden, invalid, newId, notFound, now, state, userById, IDS, UUID,
  type Context, type Route, type UserRec,
} from './mock-api';
import { notify } from './mock-exchanges';

const DAY = 86_400_000;
const COOLDOWN_DAYS = 30;
const MAX_COMMENT = 1000;
const MAX_REASON = 500;

interface ReviewRec {
  id: string; teacherId: string; learnerId: string; author: string; rating: number; comment: string; createdAt: string;
  updatedAt: string; hiddenAt: string | null; hiddenBy: string | null; hiddenReason: string | null;
}
interface ReviewState {
  reviews: ReviewRec[];
  /** Dernière demande d'avis, par « professeur:élève ». */
  requests: Record<string, string>;
  /** Anciens professeurs de chaque élève (fin de l'accompagnement). */
  former: Record<string, string[]>;
}

const extraId = (n: number) => `00000000-0000-4000-8000-${(0x2a0 + n).toString(16).padStart(12, '0')}`;
/** Élèves suivis par les fiches d'exemple de l'annuaire (sans compte de connexion). */
const EXTRA_LEARNERS: Record<string, number> = { [extraId(1)]: 13, [extraId(2)]: 21, [extraId(3)]: 4 };
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString();

function seed(): ReviewState {
  const review = (teacherId: string, learnerId: string, author: string, rating: number, comment: string, days: number): ReviewRec => ({
    id: newId(), teacherId, learnerId, author, rating, comment, createdAt: iso(-days), updatedAt: iso(-days), hiddenAt: null, hiddenBy: null,
    hiddenReason: null,
  });
  return {
    reviews: [
      review(IDS.weber, IDS.yanis, 'Yanis B.', 5, 'Corrections rapides et toujours expliquées. Les séances sont claires et je progresse vraiment à l’oral.', 9),
      review(IDS.weber, IDS.awa, 'Awa D.', 4, 'Très patiente et précise. J’aimerais un peu plus d’exercices de conversation.', 21),
      review(extraId(1), newId(), 'Camille R.', 5, 'Grâce à elle, j’ose enfin parler allemand. Beaucoup d’encouragements.', 12),
      review(extraId(1), newId(), 'Thomas B.', 5, 'Une prononciation impeccable et des séances vivantes.', 30),
      review(extraId(1), newId(), 'Inès M.', 4, '', 44),
      review(extraId(2), newId(), 'Julien P.', 4, 'Exigeante mais juste : les corrections détaillées m’ont fait gagner beaucoup de temps.', 18),
    ],
    requests: {},
    former: {},
  };
}
const data = () => extensionState<ReviewState>('reviews', seed);

const isExtra = (id: string) => id in EXTRA_LEARNERS;
function teacherOf(id: string): UserRec | 'extra' | null {
  if (isExtra(id)) return 'extra';
  const user = userById(id);
  return user && user.role === 'teacher' ? user : null;
}
const activeLearners = (teacherId: string) => (isExtra(teacherId) ? EXTRA_LEARNERS[teacherId]
  : state().users.filter((user) => user.role === 'learner' && user.teacherId === teacherId && user.status === 'active').length);
const wasLearnerOf = (learner: UserRec, teacherId: string) => learner.teacherId === teacherId || (data().former[learner.id] ?? []).includes(teacherId);

/** Auteur affiché : « Prénom I. ». */
function authorName(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'Un élève';
  if (words.length === 1) return words[0];
  return `${words[0]} ${[...words[words.length - 1]][0].toLocaleUpperCase('fr-FR')}.`;
}

/** Statistiques d'une fiche : moyenne au dixième et nombre des avis visibles, élèves suivis. */
export function reviewStats(teacherId: string) {
  const visible = data().reviews.filter((review) => review.teacherId === teacherId && !review.hiddenAt);
  const total = visible.reduce((sum, review) => sum + review.rating, 0);
  return { learners: activeLearners(teacherId), average: visible.length ? Math.round((total / visible.length) * 10) / 10 : null, count: visible.length };
}

function view(actor: UserRec, teacherId: string) {
  const admin = actor.role === 'admin';
  const learner = actor.role === 'learner';
  const all = data().reviews.filter((review) => review.teacherId === teacherId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const own = learner ? all.find((review) => review.learnerId === actor.id) ?? null : null;
  const canReview = learner && wasLearnerOf(actor, teacherId);
  const requested = learner ? data().requests[`${teacherId}:${actor.id}`] ?? null : null;
  const pending = canReview && requested && (!own || own.updatedAt < requested) ? requested : null;
  return {
    teacherId, ...reviewStats(teacherId),
    reviews: all.filter((review) => admin || !review.hiddenAt).slice(0, 100).map((review) => ({
      id: review.id, author: review.author, rating: review.rating, comment: review.comment, createdAt: review.createdAt, updatedAt: review.updatedAt,
      hidden: admin && Boolean(review.hiddenAt), hiddenReason: admin ? review.hiddenReason : null,
    })),
    mine: own && { id: own.id, rating: own.rating, comment: own.comment, createdAt: own.createdAt, updatedAt: own.updatedAt, hidden: Boolean(own.hiddenAt) },
    canReview, requestedAt: pending,
  };
}

function readable(actor: UserRec, teacherId: string) {
  const teacher = teacherOf(teacherId);
  if (!teacher) throw notFound('Professeur introuvable.');
  if (actor.role === 'admin') return;
  if (actor.role === 'teacher') {
    if (actor.id === teacherId) return;
    throw forbidden('Un professeur ne voit que ses propres avis.');
  }
  if (actor.role !== 'learner') throw forbidden('Les avis sont réservés aux élèves, au professeur et à l’administration.');
  if (teacher !== 'extra' && teacher.status !== 'active') throw notFound('Professeur introuvable.');
}

function save({ actor, params, body }: Context) {
  const teacherId = params[0];
  if (actor.role !== 'learner') throw forbidden('Seuls les élèves donnent un avis à un professeur.');
  if (!teacherOf(teacherId)) throw notFound('Professeur introuvable.');
  const rating = body.rating;
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) throw invalid('Choisissez une note de 1 à 5 étoiles.');
  const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
  if ([...comment].length > MAX_COMMENT) throw invalid(`Votre avis dépasse ${MAX_COMMENT} caractères.`);
  if (!wasLearnerOf(actor, teacherId)) throw forbidden('Vous ne pouvez donner un avis qu’à un professeur qui vous suit ou vous a suivi.');
  const existing = data().reviews.find((review) => review.teacherId === teacherId && review.learnerId === actor.id);
  const at = now();
  if (existing) Object.assign(existing, { rating, comment, updatedAt: at, author: authorName(actor.displayName) });
  else data().reviews.push({ id: newId(), teacherId, learnerId: actor.id, author: authorName(actor.displayName), rating, comment, createdAt: at,
    updatedAt: at, hiddenAt: null, hiddenBy: null, hiddenReason: null });
  notify(isExtra(teacherId) ? null : teacherId, 'directory_review_received',
    existing ? `${actor.displayName} a modifié son avis` : `${actor.displayName} vous a donné son avis`,
    'Lisez-le sur votre profil, avec la note moyenne de vos élèves.', '/espace/profil#avis', actor.id);
  return view(actor, teacherId);
}

function requestReviews({ actor, body }: Context) {
  if (actor.role !== 'teacher') throw forbidden('Seul un professeur demande un avis à ses élèves.');
  const current = state().users.filter((user) => user.role === 'learner' && user.teacherId === actor.id && user.status === 'active');
  const asked = Array.isArray(body.learnerIds) ? body.learnerIds : [];
  if (asked.some((id) => typeof id !== 'string' || !current.some((user) => user.id === id))) throw invalid('Cet élève n’est pas suivi par vous.');
  const targets = asked.length ? current.filter((user) => asked.includes(user.id)) : current;
  if (!targets.length) throw conflict('Vous ne suivez aucun élève pour le moment.');
  let requested = 0;
  let skipped = 0;
  for (const learner of targets) {
    const key = `${actor.id}:${learner.id}`;
    const last = data().requests[key];
    if (last && Date.now() - Date.parse(last) < COOLDOWN_DAYS * DAY) { skipped += 1; continue; }
    data().requests[key] = now();
    notify(learner.id, 'directory_review_requested', `${actor.displayName} aimerait votre avis`,
      'Donnez une note de 1 à 5 étoiles et, si vous voulez, un commentaire : il aide les autres élèves à choisir.',
      '/espace/contrat?avis=1', learner.id);
    requested += 1;
  }
  return { requested, skipped };
}

function moderate(hide: boolean) {
  return ({ actor, params, body }: Context) => {
    if (actor.role !== 'admin') throw forbidden('Réservé à l’administration.');
    const review = data().reviews.find((item) => item.id === params[0]);
    if (!review) throw notFound('Avis introuvable.');
    if (hide) {
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (!reason) throw invalid('Indiquez pourquoi cet avis est masqué.');
      if ([...reason].length > MAX_REASON) throw invalid(`Le motif dépasse ${MAX_REASON} caractères.`);
      Object.assign(review, { hiddenAt: now(), hiddenBy: actor.id, hiddenReason: reason });
    } else {
      Object.assign(review, { hiddenAt: null, hiddenBy: null, hiddenReason: null });
    }
    return view(actor, review.teacherId);
  };
}

const asObject = (value: unknown): Record<string, unknown> | null =>
  (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null);
/** Fiche de l'annuaire complétée (EVO-073) : élèves suivis, moyenne et nombre des avis visibles. */
function withStats(card: unknown) {
  const value = asObject(card);
  if (!value || typeof value.id !== 'string') return card;
  const { learners, average, count } = reviewStats(value.id);
  return { ...value, learners, average, reviewCount: count };
}
/** Réponse `{ listed, reasons, card, hidden }` de la fiche d'un professeur, complétée. */
function cardViewWithStats(view: unknown) {
  const value = asObject(view);
  return value && value.card ? { ...value, card: withStats(value.card) } : view;
}

/** Garde l'ancien professeur d'un élève qui le quitte ou est laissé : il peut encore le noter. */
function remember(learnerId: string, teacherId: string | null) {
  if (!teacherId) return;
  const list = data().former[learnerId] ??= [];
  if (!list.includes(teacherId)) list.push(teacherId);
}

export const routes: Route[] = [
  ['GET', /^\/teachers$/, async ({ next }) => {
    const list = asObject(await next());
    return list && Array.isArray(list.teachers) ? { ...list, teachers: list.teachers.map(withStats) } : list;
  }],
  ['GET', /^\/me\/directory-card$/, async ({ next }) => cardViewWithStats(await next())],
  ['GET', new RegExp(`^/admin/teachers/${UUID}/directory$`), async ({ next }) => cardViewWithStats(await next())],
  ['PUT', new RegExp(`^/admin/teachers/${UUID}/directory$`), async ({ next }) => cardViewWithStats(await next())],
  ['GET', new RegExp(`^/teachers/${UUID}/reviews$`), ({ actor, params }) => {
    readable(actor, params[0]);
    return view(actor, params[0]);
  }],
  ['PUT', new RegExp(`^/teachers/${UUID}/review$`), save],
  ['POST', /^\/me\/review-requests$/, requestReviews],
  ['POST', new RegExp(`^/admin/teacher-reviews/${UUID}/hide$`), moderate(true)],
  ['POST', new RegExp(`^/admin/teacher-reviews/${UUID}/show$`), moderate(false)],
  ['POST', /^\/me\/teacher\/leave$/, async ({ actor, next }) => {
    const before = actor.teacherId;
    const result = await next();
    remember(actor.id, before);
    return result;
  }],
  ['POST', new RegExp(`^/learners/${UUID}/release$`), async ({ actor, params, next }) => {
    const result = await next();
    remember(params[0], actor.id);
    return result;
  }],
];
