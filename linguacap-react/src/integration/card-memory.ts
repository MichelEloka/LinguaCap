/*
 * Mémorisation des cartes (EVO-124) : FSRS-4.5, mêmes formules et mêmes paramètres que le service (CardFsrs.java,
 * CardRules.fsrsReview). Sert au simulateur et à l'aperçu des boutons quand le service n'a pas donné `next`.
 * Notes : again = 1, hard = 2, good = 3, easy = 4. R(t, S) = (1 + F·t/S)^D, D = −0,5, F = 19/81, donc R(S, S) = 0,9 ;
 * I(r, S) = S/F·(r^(1/D) − 1). Les étapes de 1 et 10 minutes (10 minutes après un oubli) restent ; pendant les étapes, S et
 * D ne changent pas, sauf à la toute première note.
 */
import type { CardGrade, CardState } from './cards';

export const FSRS_W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246,
  1.587, 0.2272, 2.8755] as const;
const DECAY = -0.5;
const FACTOR = 19 / 81;
const MAX_INTERVAL = 365;
const MINUTE = 60_000;
export const retentionChoices = [0.8, 0.85, 0.9, 0.95] as const;

export interface Memory { stability: number; difficulty: number }
const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;
const clampD = (value: number) => Math.max(1, Math.min(10, value));
const memory = (stability: number, difficulty: number): Memory => ({
  stability: round(Math.max(0.01, Math.min(36_500, stability)), 4), difficulty: round(clampD(difficulty), 3),
});
const gradeNumber = (grade: CardGrade) => ({ again: 1, hard: 2, good: 3, easy: 4 })[grade];

export const retrievability = (elapsedDays: number, stability: number) => (1 + FACTOR * Math.max(0, elapsedDays) / stability) ** DECAY;
export const interval = (retention: number, stability: number) => stability / FACTOR * (retention ** (1 / DECAY) - 1);
export const intervalDays = (retention: number, stability: number) => Math.max(1, Math.min(MAX_INTERVAL, Math.round(interval(retention, stability))));
const initialDifficulty = (g: number) => clampD(FSRS_W[4] - (g - 3) * FSRS_W[5]);
export const initialMemory = (g: number) => memory(FSRS_W[g - 1], initialDifficulty(g));
function nextDifficulty(d: number, g: number) {
  return clampD(FSRS_W[7] * initialDifficulty(3) + (1 - FSRS_W[7]) * (d - FSRS_W[6] * (g - 3)));
}
export function reviewMemory(current: Memory, g: number, elapsedDays: number): Memory {
  const { stability: s, difficulty: d } = current;
  const r = retrievability(elapsedDays, s);
  const next = g === 1
    ? Math.min(s, FSRS_W[11] * d ** -FSRS_W[12] * ((s + 1) ** FSRS_W[13] - 1) * Math.exp(FSRS_W[14] * (1 - r)))
    : s * (1 + Math.exp(FSRS_W[8]) * (11 - d) * s ** -FSRS_W[9] * (Math.exp(FSRS_W[10] * (1 - r)) - 1)
      * (g === 2 ? FSRS_W[15] : 1) * (g === 4 ? FSRS_W[16] : 1));
  return memory(next, nextDifficulty(d, g));
}

/** Mémoire estimée d'une carte SM-2 sans journal (conversion) : S = intervalle, D = 9 − 3,18·(facilité − 1,30). */
export function estimateMemory(card: { state: CardState; intervalDays: number; ease?: number; reps?: number }): Memory | null {
  if (card.state === 'review' || card.state === 'relearning') return memory(Math.max(1, card.intervalDays), 9 - 3.18 * ((card.ease ?? 2.5) - 1.3));
  if (card.state === 'learning') return initialMemory(3);
  return null;
}

/** Carte à planifier : état, étape, intervalle, facilité (SM-2, tenue à jour), dernière note et mémoire FSRS. */
export interface FsrsCard {
  state: CardState; step?: number; intervalDays: number; ease?: number; lastReviewedAt?: string | null;
  stability?: number | null; difficulty?: number | null;
}
export interface FsrsOutcome {
  state: CardState; step: number; intervalDays: number; dueAt: Date; memory: Memory; lapse: boolean; retrievability: number | null;
}

/** Jours civils de Paris entre deux instants (approximation au jour près : suffisant pour le simulateur et l'aperçu). */
const parisDay = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(date);
function elapsedDays(from: string | null | undefined, now: Date) {
  if (!from) return 0;
  return Math.max(0, Math.round((Date.parse(parisDay(now)) - Date.parse(parisDay(new Date(from)))) / 86_400_000));
}

/**
 * Révision FSRS d'une carte (même règle que CardRules.fsrsReview) ; `dueAfter(days)` donne l'échéance d'un intervalle
 * (minuit à Paris) et `fuzz` la dispersion des intervalles (±5 %).
 */
export function fsrsSchedule(card: FsrsCard, grade: CardGrade, now: Date, retention: number, dueAfter: (days: number) => Date,
  fuzz: (days: number) => number = (days) => days): FsrsOutcome {
  const g = gradeNumber(grade);
  const at = (minutes: number) => new Date(now.getTime() + minutes * MINUTE);
  const graduate = (days: number, mem: Memory, r: number | null = null): FsrsOutcome => {
    const bounded = Math.max(1, Math.min(MAX_INTERVAL, days));
    return { state: 'review', step: 0, intervalDays: bounded, dueAt: dueAfter(bounded), memory: mem, lapse: false, retrievability: r };
  };
  const steps = (state: 'learning' | 'relearning', step: number, kept: number, mem: Memory, minutes: number): FsrsOutcome =>
    ({ state, step, intervalDays: kept, dueAt: at(minutes), memory: mem, lapse: false, retrievability: null });
  if (card.state === 'new') {
    const first = initialMemory(g);
    if (g === 4) return graduate(intervalDays(retention, first.stability), first);
    return g === 3 ? steps('learning', 1, 0, first, 10) : steps('learning', 0, 0, first, 1);
  }
  const current = card.stability && card.difficulty ? { stability: card.stability, difficulty: card.difficulty }
    : estimateMemory({ state: card.state, intervalDays: card.intervalDays, ease: card.ease }) ?? initialMemory(3);
  if (card.state === 'learning' || card.state === 'relearning') {
    const relearning = card.state === 'relearning';
    const good = intervalDays(retention, current.stability);
    const step = Math.max(0, Math.min(card.step ?? 0, relearning ? 0 : 1));
    const kept = relearning ? good : 0;
    const stepMinutes = relearning ? [10] : [1, 10];
    if (g === 1) return steps(card.state, 0, kept, current, stepMinutes[0]);
    if (g === 2) return steps(card.state, step, kept, current, stepMinutes[step]);
    if (g === 3) return step + 1 < stepMinutes.length ? steps(card.state, step + 1, kept, current, stepMinutes[step + 1]) : graduate(good, current);
    return graduate(Math.min(MAX_INTERVAL, good + 1), current);
  }
  const elapsed = card.lastReviewedAt ? elapsedDays(card.lastReviewedAt, now) : Math.max(0, card.intervalDays);
  const r = round(retrievability(elapsed, current.stability), 3);
  if (g === 1) {
    const lapsed = reviewMemory(current, 1, elapsed);
    return { state: 'relearning', step: 0, intervalDays: intervalDays(retention, lapsed.stability), dueAt: at(10), memory: lapsed, lapse: true, retrievability: r };
  }
  const hard = reviewMemory(current, 2, elapsed);
  const good = reviewMemory(current, 3, elapsed);
  const easy = reviewMemory(current, 4, elapsed);
  let h = fuzz(intervalDays(retention, hard.stability));
  let gd = fuzz(intervalDays(retention, good.stability));
  let e = fuzz(intervalDays(retention, easy.stability));
  h = Math.min(h, gd);
  gd = Math.max(gd, h + 1);
  e = Math.max(e, gd + 1);
  const pick = g === 2 ? [h, hard] as const : g === 3 ? [gd, good] as const : [e, easy] as const;
  return graduate(Math.min(MAX_INTERVAL, pick[0]), pick[1], r);
}
