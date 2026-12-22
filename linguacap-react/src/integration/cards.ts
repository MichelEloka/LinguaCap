/*
 * Contrat JSON des cartes de révision (EVO-047, contrat 1.14.0, plan P2 §8) : jeu de cartes de l'élève tiré du lexique des
 * modules commencés et des mots de son carnet qui ont une traduction, faces « sens », « rappel », « genre » et
 * « prononciation », répétition espacée (SM-2 simplifié, jour du pilote à Paris). Mêmes conventions que v4.ts et cine.ts :
 * records Java sérialisés tels quels, `null` explicite ; erreurs `{ code, message }` (INVALID_INPUT 400, FORBIDDEN 403,
 * NOT_FOUND 404, CONFLICT 409).
 *
 * Routes (Apprentissage) :
 * - GET /learning/cards?context=deck|session&sessionId=&limit=1..50 → `CardsDeck` (le jeu se complète à la lecture) ;
 * - POST /learning/cards/{cardId}/review `CardReviewRequest` → `CardReviewResult` (idempotent par `clientId`, 600 par jour) ;
 * - POST /learning/cards/{cardId}/suspend et /unsuspend → `CardReviewResult` (unsuspend : 409 si la source a disparu) ;
 * - GET /learning/cards/summary?learnerId= (élève, référent, correcteur, administration) → `CardsOverview` ;
 * - GET et PUT /learning/cards/settings → `CardSettings`.
 * Aucune carte n'entre dans les résultats, le contrat, les durées ni le planning.
 *
 * Ce module ne contient que des types et de petites aides (libellés, aperçu des prochaines échéances, jour de Paris) :
 * aucun appel réseau.
 */
import { activeLocale } from '../i18n/locale';
import { pilotToday, PILOT_ZONE } from './pilot-day';
import type { LevelCode } from './v2';
import type { GermanArticle, PartOfSpeech } from './v4';

// ---------------------------------------------------------------------------------------------------------------------
// Formes
// ---------------------------------------------------------------------------------------------------------------------

/** Faces d'un mot : allemand → français, français → allemand, der/die/das, prononciation (écouter puis répéter). */
export type CardFacet = 'meaning' | 'recall' | 'gender' | 'pronunciation';
export type CardState = 'new' | 'learning' | 'review' | 'relearning' | 'suspended';
export type CardGrade = 'again' | 'hard' | 'good' | 'easy';
/** `deck` : page « Mes cartes » ; `session` : étape « Cartes du jour » de la révision d'un module (séance). */
export type CardContext = 'deck' | 'session';
export type CardSourceKind = 'lexicon' | 'word';

export const cardFacets: readonly CardFacet[] = ['meaning', 'recall', 'gender', 'pronunciation'];
export const cardGrades: readonly CardGrade[] = ['again', 'hard', 'good', 'easy'];

/**
 * Origine d'une carte : entrée du lexique d'un module (`levelCode`, `moduleId`, `moduleTitle`, `entryId`) ou mot du carnet
 * (`wordId` ; un mot du carnet identique à une entrée de lexique se rattache à l'entrée). Champs sans objet : null.
 */
export interface CardSource {
  kind: CardSourceKind;
  levelCode: LevelCode | null;
  moduleId: string | null;
  moduleTitle: string | null;
  entryId: string | null;
  wordId: string | null;
}

/** Segment du son du lexique (secondes) ; adresse temporaire (cinq minutes), à relire si elle a expiré. */
export interface CardAudio { url: string; start: number; end: number }

export interface ReviewCard {
  id: string;
  facet: CardFacet;
  state: CardState;
  /** Prochaine échéance (null pour une carte nouvelle). */
  dueAt: string | null;
  intervalDays: number;
  source: CardSource;
  /** Mot sans article (« Kopf ») ; pour un mot du carnet, tel qu'il a été noté. */
  word: string;
  article: GermanArticle | null;
  plural: string | null;
  partOfSpeech: PartOfSpeech | null;
  translation: string;
  /** Traduction anglaise de l'entrée du lexique (EVO-070) ; null pour un mot du carnet. Voir `localizedCard`. */
  translationEn?: string | null;
  example: string | null;
  audio: CardAudio | null;
  /**
   * Issue de chaque note, calculée par le service (aperçu « dans 10 min », « demain », « dans 3 j » sous les boutons) ;
   * null pour une carte mise de côté.
   */
  next: CardOutcomes | null;
}

/** Issue d'une note : état, prochaine échéance et intervalle en jours (0 pendant les étapes). */
export interface CardNextOutcome { state: CardState; dueAt: string; intervalDays: number }
export type CardOutcomes = Record<CardGrade, CardNextOutcome>;

/**
 * Compteurs du jour : `due` cartes échues (étapes, révisions), `newAvailable` nouvelles cartes encore proposables
 * aujourd'hui (réglage du nombre de nouvelles cartes), `learning` en cours d'apprentissage, `learned` apprises
 * (intervalle ≥ 21 jours), `total` cartes actives (hors cartes mises de côté), `reviewedToday` et `newToday` révisions et
 * nouvelles cartes vues aujourd'hui (jour du pilote).
 */
export interface CardsSummary {
  due: number;
  newAvailable: number;
  learning: number;
  learned: number;
  total: number;
  reviewedToday: number;
  newToday: number;
  /** Série de jours du pilote consécutifs avec au moins une révision, jusqu'à aujourd'hui (ou hier). */
  streakDays: number;
}

/**
 * GET /learning/cards : jour du pilote, compteurs et cartes à présenter, dans l'ordre (étapes, révisions, nouvelles).
 * `session` (EVO-124) : séance minutée de « Mes cartes » (sans `limit`), null sans durée réglée.
 */
export interface CardsDeck { day: string; summary: CardsSummary; cards: ReviewCard[]; session?: { minutes: number; cards: number } | null }

export interface CardReviewRequest {
  grade: CardGrade;
  /** Temps passé sur la carte (0 à 600 000 ms). */
  durationMs: number;
  context: CardContext;
  sessionId: string | null;
  /** UUID de l'interface : une répétition renvoie la même réponse (200). */
  clientId: string;
}
export interface CardReviewResult { card: ReviewCard; summary: CardsSummary }

/** Avancement par niveau (`levelCode` null : mots du carnet sans entrée de lexique). */
export interface CardsLevelProgress { levelCode: LevelCode | null; total: number; learned: number }
/**
 * GET /learning/cards/summary : compteurs, réussite sur 30 jours (part des révisions notées autrement que « À revoir »,
 * de 0 à 1 ; null sans révision) et avancement par niveau. Lecture seule pour le professeur et le correcteur.
 */
export interface CardsOverview { summary: CardsSummary; retention30d: number | null; byLevel: CardsLevelProgress[] }

/** Réglages de l'élève : nouvelles cartes par jour (0 à 30), révisions au plus (20 à 200), faces actives (au moins une). */
export interface CardSettings {
  newPerDay: number; maxReviews: number; facets: CardFacet[];
  /** EVO-124 : durée de séance (5 à 60 min, null : sans limite). */
  sessionMinutes: number | null;
  reviewOrder: ReviewOrder; newPosition: NewPosition; newOrder: NewOrder;
  /** Exigence de mémorisation (probabilité visée de se souvenir) : 0,80, 0,85, 0,90 ou 0,95. */
  retention: number;
  reminderEnabled: boolean;
  /** Heure du rappel (Paris), de 7 à 21. */
  reminderHour: number;
  autoplayAudio: boolean; showExamples: boolean;
}
export type ReviewOrder = 'due' | 'random' | 'level';
export type NewPosition = 'after' | 'mixed' | 'before';
export type NewOrder = 'course' | 'random';

// ---------------------------------------------------------------------------------------------------------------------
// Limites et libellés
// ---------------------------------------------------------------------------------------------------------------------

export const cardLimits = {
  newPerDayMin: 0, newPerDayMax: 30, newPerDayDefault: 10,
  maxReviewsMin: 20, maxReviewsMax: 200, maxReviewsDefault: 80,
  sessionCards: 15, deckLimit: 50, reviewsPerDay: 600, cardsPerLearner: 9000,
  learnedDays: 21, maxIntervalDays: 365, maxDurationMs: 600_000,
} as const;

export const defaultCardSettings: CardSettings = {
  newPerDay: 10, maxReviews: 80, facets: ['meaning', 'gender', 'pronunciation'], sessionMinutes: null, reviewOrder: 'due',
  newPosition: 'after', newOrder: 'course', retention: 0.9, reminderEnabled: true, reminderHour: 18, autoplayAudio: true, showExamples: true,
};
export const sessionMinuteChoices = [5, 10, 15, 20, 30, 45, 60] as const;
export const reviewOrderLabels: Record<ReviewOrder, string> = { due: 'Les plus en retard d’abord', random: 'Au hasard', level: 'Par niveau' };
export const newPositionLabels: Record<NewPosition, string> = { after: 'Après les révisions', mixed: 'Mêlées aux révisions', before: 'Avant les révisions' };
export const newOrderLabels: Record<NewOrder, string> = { course: 'Dans l’ordre du cours', random: 'Au hasard' };
/** Exigence de mémorisation : libellés de l'interface (EVO-124). */
export const retentionLabels: { value: number; label: string; hint: string }[] = [
  { value: 0.9, label: 'Normale (90 %)', hint: 'Le bon équilibre entre le temps passé et les mots retenus.' },
  { value: 0.95, label: 'Exigeante (95 %)', hint: 'Les cartes reviennent plus souvent : plus de révisions, presque aucun oubli.' },
  { value: 0.85, label: 'Légère (85 %)', hint: 'Moins de révisions chaque jour ; quelques oublis de plus.' },
  { value: 0.8, label: 'Légère (80 %)', hint: 'Le moins de révisions possible ; davantage d’oublis.' },
];
/** Annonce du changement d'algorithme (EVO-124), montrée dans « Mes cartes » et dans les réglages. */
export const memoryNotice = {
  title: 'Nouveau : vos cartes reviennent au meilleur moment',
  text: 'LinguaKlar s’appuie désormais sur un modèle de mémoire plus précis : chaque carte revient quand vous êtes sur le point de l’oublier. Vos prochaines échéances ne changent pas ; les suivantes s’adaptent à vos réponses, souvent plus espacées pour les mots que vous connaissez bien. Vous pouvez régler l’exigence dans les réglages.',
};

export const gradeLabels: Record<CardGrade, string> = { again: 'À revoir', hard: 'Difficile', good: 'Bien', easy: 'Facile' };

export const facetLabels: Record<CardFacet, { label: string; short: string; description: string }> = {
  meaning: { label: 'Sens', short: 'Sens', description: 'Le mot allemand, puis sa traduction en français.' },
  recall: { label: 'Rappel', short: 'Rappel', description: 'Le mot français : retrouvez le mot allemand, avec son article.' },
  gender: { label: 'Genre', short: 'Genre', description: 'Der, die ou das ? Pour les noms, corrigé aussitôt.' },
  pronunciation: { label: 'Prononciation', short: 'Prononciation', description: 'Écoutez, répétez au micro si vous le souhaitez, puis notez-vous.' },
};

/** Page « Mes cartes » dans l'espace de l'élève. */
export const cardsHref = '/espace/cartes';
/**
 * Émis après une révision, une carte mise de côté ou un changement de réglages : la pastille « Mes cartes » et la carte
 * de l'accueil se relisent aussitôt (aucun écran périmé).
 */
export const cardsChangedEvent = 'linguacap:cards-changed';
export function notifyCardsChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(cardsChangedEvent));
}

/** Mot avec son article : « der Kopf ». */
export const cardHeadword = (card: Pick<ReviewCard, 'word' | 'article'>) => (card.article ? `${card.article} ${card.word}` : card.word);

/**
 * Carte présentable : le service renvoie `word` et `translation` vides quand le contenu de la carte a disparu (mot retiré
 * d'un module, par exemple) ; une telle carte est sautée plutôt qu'affichée cassée.
 */
export const isCardReadable = (card: Pick<ReviewCard, 'word' | 'translation'>) => Boolean(card.word?.trim() && card.translation?.trim());
/**
 * Carte dans la langue de l'interface (EVO-070) : en anglais, la traduction anglaise du lexique remplace la française
 * partout (recto, verso, jeux, annonces) ; sans traduction anglaise, la française reste.
 */
export function localizedCard<T extends Pick<ReviewCard, 'translation'> & { translationEn?: string | null }>(card: T): T {
  return activeLocale() === 'en' && card.translationEn?.trim() ? { ...card, translation: card.translationEn } : card;
}
/** Jeu sans les cartes dont le contenu a disparu, dans la langue de l'interface. */
export const readableDeck = (deck: CardsDeck): CardsDeck => ({ ...deck, cards: deck.cards.filter(isCardReadable).map(localizedCard) });

// ---------------------------------------------------------------------------------------------------------------------
// Jour du pilote (Paris) et aperçu des échéances
// ---------------------------------------------------------------------------------------------------------------------

const zoneParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: PILOT_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
/** Décalage de Paris par rapport à UTC à un instant (minutes). */
function parisOffset(instant: number): number {
  const parts = Object.fromEntries(zoneParts.formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - Math.floor(instant / 1000) * 1000) / 60_000);
}
/** Minuit à Paris du jour « AAAA-MM-JJ » (instant exact, heure d'été comprise). */
export function parisMidnight(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  const guess = Date.UTC(year, month - 1, date);
  const first = guess - parisOffset(guess) * 60_000;
  return new Date(guess - parisOffset(first) * 60_000);
}
/** Échéance d'un intervalle en jours : minuit (Paris) du jour du pilote + `days`. */
export function dueAfterDays(days: number, now = new Date()): Date {
  return parisMidnight(pilotToday(days, now));
}

const MINUTE = 60_000;
export const learningSteps = [1, 10] as const;
export const relearningStepMinutes = 10;
export const easeLimits = { initial: 2.5, min: 1.3, max: 3.5 } as const;

/** Prochain état d'une carte pour une note (sans la dispersion de ±5 % appliquée par le serveur). */
export interface CardOutcome { state: CardState; step: number; intervalDays: number; ease: number; dueAt: Date; lapse: boolean }
/**
 * Données de planification : `step` (étape en cours) et `ease` (facilité) sont internes au service et absents de la vue
 * `ReviewCard` ; sans eux, la règle locale suppose l'étape 0 et la facilité initiale (2,5).
 */
export interface SchedulableCard { state: CardState; intervalDays: number; step?: number; ease?: number }

/**
 * Répétition espacée du plan P2 (§8.3), règle partagée par l'aperçu des boutons et le simulateur :
 * - nouvelle carte ou en apprentissage : étapes 1 min puis 10 min ; « À revoir » revient à l'étape 1 ; « Difficile » répète
 *   l'étape (6 min à la première) ; « Bien » passe à l'étape suivante, puis 1 jour ; « Facile » donne 4 jours ;
 * - carte en révision : « À revoir » = oubli (facilité − 0,20, étape de 10 min, intervalle × 0,3, au moins 1 jour) ;
 *   « Difficile » ×1,2 (facilité − 0,15) ; « Bien » × facilité ; « Facile » × facilité × 1,3 (facilité + 0,15) ; au moins
 *   un jour de plus, 365 jours au plus ;
 * - carte réapprise : « Bien » ou « Facile » la remettent en révision avec son nouvel intervalle (+1 jour pour « Facile »).
 */
export function scheduleCard(card: SchedulableCard, grade: CardGrade, now = new Date(),
  fuzz: (days: number) => number = (days) => days): CardOutcome {
  const ease = card.ease ?? easeLimits.initial;
  const step = card.step ?? 0;
  const interval = Math.max(0, card.intervalDays);
  const at = (minutes: number) => new Date(now.getTime() + minutes * MINUTE);
  const graduate = (days: number, nextEase = ease): CardOutcome => {
    const bounded = Math.min(cardLimits.maxIntervalDays, Math.max(1, days));
    return { state: 'review', step: 0, intervalDays: bounded, ease: nextEase, dueAt: dueAfterDays(bounded, now), lapse: false };
  };
  const clampEase = (value: number) => Math.round(Math.min(easeLimits.max, Math.max(easeLimits.min, value)) * 100) / 100;

  if (card.state === 'new' || card.state === 'learning') {
    const current = Math.min(step, learningSteps.length - 1);
    switch (grade) {
      case 'again': return { state: 'learning', step: 0, intervalDays: 0, ease, dueAt: at(learningSteps[0]), lapse: false };
      case 'hard': return { state: 'learning', step: current, intervalDays: 0, ease,
        dueAt: at(current === 0 ? Math.round((learningSteps[0] + learningSteps[1]) / 2) : learningSteps[current]), lapse: false };
      case 'good': return current + 1 < learningSteps.length
        ? { state: 'learning', step: current + 1, intervalDays: 0, ease, dueAt: at(learningSteps[current + 1]), lapse: false }
        : graduate(1);
      default: return graduate(4);
    }
  }
  if (card.state === 'relearning') {
    switch (grade) {
      case 'again':
      case 'hard': return { state: 'relearning', step: 0, intervalDays: Math.max(1, interval), ease, dueAt: at(relearningStepMinutes), lapse: false };
      case 'good': return graduate(Math.max(1, interval));
      default: return graduate(Math.max(1, interval) + 1);
    }
  }
  // Révision (et, par prudence, carte mise de côté relue comme une révision).
  const base = Math.max(1, interval);
  switch (grade) {
    case 'again': {
      const next = Math.min(cardLimits.maxIntervalDays, Math.max(1, Math.round(base * 0.3)));
      return { state: 'relearning', step: 0, intervalDays: next, ease: clampEase(ease - 0.2), dueAt: at(relearningStepMinutes), lapse: true };
    }
    case 'hard': return graduate(fuzz(Math.max(base + 1, Math.round(base * 1.2))), clampEase(ease - 0.15));
    case 'good': return graduate(fuzz(Math.max(base + 1, Math.round(base * ease))));
    default: return graduate(fuzz(Math.max(base + 1, Math.round(base * ease * 1.3))), clampEase(ease + 0.15));
  }
}

/** Délai lisible avant une échéance : « 1 min », « 10 min », « 3 h », « demain », « 4 j », « 2 mois », « 1 an ». */
export function delayLabel(outcome: Pick<CardOutcome, 'state' | 'intervalDays' | 'dueAt'>, now = new Date()): string {
  if (outcome.state === 'review') {
    const days = outcome.intervalDays;
    if (days <= 1) return 'demain';
    if (days < 30) return `${days} j`;
    if (days < 365) return `${Math.round(days / 30.4)} mois`;
    return '1 an';
  }
  const minutes = Math.max(1, Math.round((outcome.dueAt.getTime() - now.getTime()) / MINUTE));
  return minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
}

/** Issues des quatre notes au format du service (`next` d'une carte), d'après la règle locale. */
export function cardOutcomes(card: SchedulableCard, now = new Date(), fuzz?: (days: number) => number): CardOutcomes {
  const entries = cardGrades.map((grade) => {
    const outcome = scheduleCard(card, grade, now, fuzz);
    return [grade, { state: outcome.state, dueAt: outcome.dueAt.toISOString(), intervalDays: outcome.intervalDays }] as const;
  });
  return Object.fromEntries(entries) as CardOutcomes;
}

/** Issue d'une note : celle calculée par le service (`next`), sinon la règle locale. */
export function outcomeFor(card: Pick<ReviewCard, 'state' | 'intervalDays' | 'next'>, grade: CardGrade, now = new Date()) {
  const known = card.next?.[grade];
  if (known) return { state: known.state, intervalDays: known.intervalDays, dueAt: new Date(known.dueAt) };
  const outcome = scheduleCard(card, grade, now);
  return { state: outcome.state, intervalDays: outcome.intervalDays, dueAt: outcome.dueAt };
}

/** Aperçu sous chaque bouton de note : « dans 1 min », « dans 10 min », « demain », « dans 3 j ». */
export function gradePreviews(card: Pick<ReviewCard, 'state' | 'intervalDays' | 'next'>, now = new Date()): Record<CardGrade, string> {
  const entries = cardGrades.map((grade) => {
    const label = delayLabel(outcomeFor(card, grade, now), now);
    return [grade, label === 'demain' ? label : `dans ${label}`] as const;
  });
  return Object.fromEntries(entries) as Record<CardGrade, string>;
}

/** Réussite affichée en pourcentage (accepte une valeur de 0 à 1 ou déjà en pourcentage). */
export function retentionPercent(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.round(value > 1 ? value : value * 100);
}

/** Lecture tolérante des réglages renvoyés par le service (valeurs par défaut pour un champ absent). */
export function normalizeSettings(value: Partial<CardSettings> | null | undefined): CardSettings {
  const facets = (value?.facets ?? defaultCardSettings.facets).filter((facet): facet is CardFacet => (cardFacets as readonly string[]).includes(facet));
  const pick = <T extends string>(given: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(given as T) ? given as T : fallback);
  const flag = (given: unknown, fallback: boolean) => (typeof given === 'boolean' ? given : fallback);
  const minutes = value?.sessionMinutes;
  return {
    newPerDay: Number.isInteger(value?.newPerDay) ? value?.newPerDay as number : defaultCardSettings.newPerDay,
    maxReviews: Number.isInteger(value?.maxReviews) ? value?.maxReviews as number : defaultCardSettings.maxReviews,
    facets: facets.length ? facets : [...defaultCardSettings.facets],
    sessionMinutes: Number.isInteger(minutes) && (minutes as number) >= 5 && (minutes as number) <= 60 ? minutes as number : null,
    reviewOrder: pick(value?.reviewOrder, ['due', 'random', 'level'] as const, 'due'),
    newPosition: pick(value?.newPosition, ['after', 'mixed', 'before'] as const, 'after'),
    newOrder: pick(value?.newOrder, ['course', 'random'] as const, 'course'),
    retention: [0.8, 0.85, 0.9, 0.95].includes(value?.retention as number) ? value?.retention as number : 0.9,
    reminderEnabled: flag(value?.reminderEnabled, true),
    reminderHour: Number.isInteger(value?.reminderHour) && (value?.reminderHour as number) >= 7 && (value?.reminderHour as number) <= 21
      ? value?.reminderHour as number : 18,
    autoplayAudio: flag(value?.autoplayAudio, true),
    showExamples: flag(value?.showExamples, true),
  };
}
