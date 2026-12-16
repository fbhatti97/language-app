// SM-2 style spaced-repetition scheduler. Pure functions, day granularity.
//
// States:
//   learning   – just introduced; due today until graded Hard/Good/Easy once.
//   review     – graduated; interval grows with the ease factor.
//   relearning – a review card graded Again (a lapse); due again today.
//
// Rules:
//   Again: reps -> 0, due today. On a review card: lapses+1, ease -0.20.
//   Hard : ease -0.15, interval * 1.2 (at least +1 day).
//   Good : 1 day -> 6 days -> interval * ease (always at least +1 day).
//   Easy : ease +0.15, Good interval * 1.3 (always longer than Good).
//   Ease never drops below 1.3. Intervals are capped at 10 years.

import { addDays, diffDays, type DayKey } from './dates';

export type Grade = 'again' | 'hard' | 'good' | 'easy';
export const GRADES: Grade[] = ['again', 'hard', 'good', 'easy'];
export type CardStatus = 'learning' | 'review' | 'relearning';

export interface CardState {
  id: string;
  status: CardStatus;
  ease: number;
  interval: number; // days
  reps: number; // successful reviews in a row
  lapses: number;
  due: DayKey;
  introduced: DayKey;
  lastReviewed: DayKey | null;
  /** epoch ms of the last local change (intro/review); set by the app, used by sync merge */
  updatedAt?: number;
}

export const DEFAULT_EASE = 2.5;
export const MIN_EASE = 1.3;
export const MAX_INTERVAL = 3650;
export const MATURE_INTERVAL = 21;

export interface SrsSettings {
  newPerDay: number; // 5–30, default 15
  maxReviewsPerDay: number; // default 200
}
export const DEFAULT_SRS: SrsSettings = { newPerDay: 15, maxReviewsPerDay: 200 };
export const NEW_PER_DAY_MIN = 5;
export const NEW_PER_DAY_MAX = 30;

const clampEase = (e: number) => Math.max(MIN_EASE, Math.round(e * 100) / 100);
const clampInterval = (i: number) => Math.min(MAX_INTERVAL, Math.max(1, Math.round(i)));

/** A freshly introduced card: in learning, due today. */
export function newCard(id: string, today: DayKey): CardState {
  return { id, status: 'learning', ease: DEFAULT_EASE, interval: 0, reps: 0, lapses: 0, due: today, introduced: today, lastReviewed: null };
}

/** Apply a grade on day `today` and return the new card state. */
export function schedule(card: CardState, grade: Grade, today: DayKey): CardState {
  const base = { ...card, lastReviewed: today };

  if (grade === 'again') {
    const lapse = card.status === 'review';
    return {
      ...base,
      status: card.status === 'learning' ? 'learning' : 'relearning',
      reps: 0,
      lapses: card.lapses + (lapse ? 1 : 0),
      ease: lapse ? clampEase(card.ease - 0.2) : card.ease,
      interval: 0,
      due: today,
    };
  }

  // Graduating from (re)learning.
  if (card.status !== 'review') {
    const ease = grade === 'easy' ? clampEase(card.ease + 0.15) : grade === 'hard' ? clampEase(card.ease - 0.15) : card.ease;
    const interval = grade === 'easy' ? (card.status === 'learning' ? 4 : 2) : 1;
    return { ...base, status: 'review', ease, interval, reps: 1, due: addDays(today, interval) };
  }

  const prev = Math.max(1, card.interval);
  const goodInterval = clampInterval(Math.max(prev + 1, card.reps <= 1 ? 6 : prev * card.ease));
  let ease = card.ease;
  let interval: number;
  if (grade === 'hard') {
    ease = clampEase(card.ease - 0.15);
    interval = clampInterval(Math.max(prev + 1, prev * 1.2));
  } else if (grade === 'good') {
    interval = goodInterval;
  } else {
    ease = clampEase(card.ease + 0.15);
    interval = clampInterval(Math.max(goodInterval + 1, goodInterval * 1.3));
  }
  return { ...base, status: 'review', ease, interval, reps: card.reps + 1, due: addDays(today, interval) };
}

export function isDue(card: CardState, today: DayKey): boolean {
  return diffDays(card.due, today) >= 0;
}

export function isMature(card: CardState): boolean {
  return card.status === 'review' && card.interval >= MATURE_INTERVAL;
}

/** Preview the next interval (days) for each grade — for button labels. */
export function previewIntervals(card: CardState, today: DayKey): Record<Grade, number> {
  const out = {} as Record<Grade, number>;
  for (const g of GRADES) out[g] = diffDays(today, schedule(card, g, today).due);
  return out;
}

/** Due cards, most overdue first, then by learning order. */
export function dueCards(cards: Record<string, CardState>, today: DayKey, orderOf: (id: string) => number = () => 0): CardState[] {
  return Object.values(cards)
    .filter((c) => isDue(c, today))
    .sort((a, b) => a.due.localeCompare(b.due) || orderOf(a.id) - orderOf(b.id));
}

export function clampNewPerDay(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_SRS.newPerDay;
  return Math.min(NEW_PER_DAY_MAX, Math.max(NEW_PER_DAY_MIN, Math.round(n)));
}

/** How many new words may still be introduced today. */
export function newQuotaRemaining(newPerDay: number, introducedToday: number): number {
  return Math.max(0, clampNewPerDay(newPerDay) - introducedToday);
}

/** How many reviews may still be done today. */
export function reviewQuotaRemaining(maxReviewsPerDay: number, reviewedToday: number): number {
  return Math.max(0, maxReviewsPerDay - reviewedToday);
}

export function countIntroducedOn(cards: Record<string, CardState>, day: DayKey): number {
  return Object.values(cards).filter((c) => c.introduced === day).length;
}

/** The next `n` words (by `order`) that have not been introduced yet. */
export function selectNewWords<W extends { id: string; order: number }>(words: W[], cards: Record<string, CardState>, n: number): W[] {
  if (n <= 0) return [];
  return [...words].sort((a, b) => a.order - b.order).filter((w) => !cards[w.id]).slice(0, n);
}

export interface SessionPlan { reviewIds: string[]; newIds: string[] }

/** Due reviews first (capped by today's review quota), then new words up to today's remaining quota. */
export function planSession<W extends { id: string; order: number }>(
  words: W[],
  cards: Record<string, CardState>,
  today: DayKey,
  settings: SrsSettings,
  reviewedToday: number,
): SessionPlan {
  const order = new Map(words.map((w) => [w.id, w.order]));
  const reviewIds = dueCards(cards, today, (id) => order.get(id) ?? 0)
    .filter((c) => order.has(c.id))
    .slice(0, reviewQuotaRemaining(settings.maxReviewsPerDay, reviewedToday))
    .map((c) => c.id);
  const remaining = newQuotaRemaining(settings.newPerDay, countIntroducedOn(cards, today));
  const newIds = selectNewWords(words, cards, remaining).map((w) => w.id);
  return { reviewIds, newIds };
}
