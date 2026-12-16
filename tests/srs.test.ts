import { describe, it, expect } from 'vitest';
import {
  newCard, schedule, isDue, isMature, dueCards, planSession, newQuotaRemaining, selectNewWords,
  clampNewPerDay, countIntroducedOn, reviewQuotaRemaining, previewIntervals, MIN_EASE, type CardState,
} from '../src/lib/srs';
import { addDays, diffDays, toDayKey, isDayKey } from '../src/lib/dates';

const D0 = '2026-12-16';

function graduate(id = 'w', today = D0): CardState {
  return schedule(newCard(id, today), 'good', today);
}

describe('dates', () => {
  it('adds days across month/year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29'); // leap year
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(addDays(D0, 0)).toBe(D0);
  });
  it('diffDays is DST-proof and signed', () => {
    expect(diffDays('2026-03-28', '2026-03-30')).toBe(2); // EU DST switch
    expect(diffDays('2026-11-01', '2026-10-31')).toBe(-1);
    expect(diffDays('2026-01-01', '2027-01-01')).toBe(365);
  });
  it('toDayKey uses the local calendar date', () => {
    expect(toDayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(toDayKey(new Date(2026, 0, 6, 0, 1))).toBe('2026-01-06');
  });
  it('validates day keys', () => {
    expect(isDayKey('2026-02-30')).toBe(false);
    expect(isDayKey('2026-2-3')).toBe(false);
    expect(isDayKey('2026-02-28')).toBe(true);
  });
});

describe('SM-2 scheduler', () => {
  it('new cards start in learning and are due today', () => {
    const c = newCard('w', D0);
    expect(c).toMatchObject({ status: 'learning', ease: 2.5, interval: 0, reps: 0, lapses: 0, due: D0, introduced: D0 });
    expect(isDue(c, D0)).toBe(true);
  });

  it('graduates from learning: good = 1 day, easy = 4 days, hard = 1 day', () => {
    expect(schedule(newCard('w', D0), 'good', D0)).toMatchObject({ status: 'review', interval: 1, reps: 1, due: '2026-12-17' });
    expect(schedule(newCard('w', D0), 'easy', D0)).toMatchObject({ interval: 4, due: '2026-12-20', ease: 2.65 });
    expect(schedule(newCard('w', D0), 'hard', D0)).toMatchObject({ interval: 1, ease: 2.35 });
  });

  it('intervals grow with repeated Good answers', () => {
    let c = graduate();
    let day = D0;
    const intervals: number[] = [c.interval];
    for (let i = 0; i < 6; i++) {
      day = c.due;
      c = schedule(c, 'good', day);
      intervals.push(c.interval);
    }
    expect(intervals.slice(0, 3)).toEqual([1, 6, 15]); // 1 -> 6 -> 6*2.5
    for (let i = 1; i < intervals.length; i++) expect(intervals[i]).toBeGreaterThan(intervals[i - 1]);
    expect(c.reps).toBe(7);
    expect(diffDays(day, c.due)).toBe(c.interval);
  });

  it('Easy > Good > Hard for the same card', () => {
    const c = schedule(graduate(), 'good', '2026-12-17'); // interval 6
    const p = previewIntervals(c, '2026-12-23');
    expect(p.again).toBe(0);
    expect(p.hard).toBeGreaterThan(c.interval);
    expect(p.good).toBeGreaterThan(p.hard);
    expect(p.easy).toBeGreaterThan(p.good);
  });

  it('Again on a review card resets to relearning, due the same day, counts a lapse', () => {
    let c = schedule(graduate(), 'good', '2026-12-17');
    c = schedule(c, 'again', '2026-12-23');
    expect(c).toMatchObject({ status: 'relearning', reps: 0, interval: 0, lapses: 1, due: '2026-12-23', ease: 2.3 });
    expect(isDue(c, '2026-12-23')).toBe(true);
    const relearned = schedule(c, 'good', '2026-12-23');
    expect(relearned).toMatchObject({ status: 'review', interval: 1, reps: 1, due: '2026-12-24' });
  });

  it('Again on a learning card keeps it in learning without a lapse', () => {
    const c = schedule(newCard('w', D0), 'again', D0);
    expect(c).toMatchObject({ status: 'learning', lapses: 0, ease: 2.5, due: D0 });
  });

  it('ease never drops below 1.3', () => {
    let c = graduate();
    for (let i = 0; i < 20; i++) {
      c = schedule(c, 'again', c.due);
      c = schedule(c, 'hard', c.due);
      c = schedule(c, 'hard', c.due);
    }
    expect(c.ease).toBe(MIN_EASE);
    expect(c.interval).toBeGreaterThanOrEqual(1);
  });

  it('due-date maths across days, months and years', () => {
    let c = graduate('w', '2026-12-30');
    expect(c.due).toBe('2026-12-31');
    c = schedule(c, 'good', '2026-12-31');
    expect(c.due).toBe('2027-01-06');
    expect(isDue(c, '2027-01-05')).toBe(false);
    expect(isDue(c, '2027-01-06')).toBe(true);
    expect(isDue(c, '2027-02-01')).toBe(true); // overdue still due
  });

  it('mature = review interval >= 21 days', () => {
    let c = graduate();
    expect(isMature(c)).toBe(false);
    while (c.interval < 21) c = schedule(c, 'good', c.due);
    expect(isMature(c)).toBe(true);
  });

  it('dueCards sorts most overdue first then by order', () => {
    const a = { ...graduate('a'), due: '2026-12-10' };
    const b = { ...graduate('b'), due: '2026-12-01' };
    const c = { ...graduate('c'), due: '2026-12-10' };
    const d = { ...graduate('d'), due: '2026-12-20' };
    const order: Record<string, number> = { a: 3, b: 9, c: 1, d: 0 };
    expect(dueCards({ a, b, c, d }, D0, (id) => order[id]).map((x) => x.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('daily quota logic', () => {
  const words = Array.from({ length: 40 }, (_, i) => ({ id: `w${i + 1}`, order: 40 - i })); // reverse input order

  it('clamps new-per-day to 5–30', () => {
    expect(clampNewPerDay(1)).toBe(5);
    expect(clampNewPerDay(99)).toBe(30);
    expect(clampNewPerDay(15)).toBe(15);
    expect(clampNewPerDay(Number.NaN)).toBe(15);
  });

  it('remaining new words = quota - introduced today, never negative', () => {
    expect(newQuotaRemaining(15, 0)).toBe(15);
    expect(newQuotaRemaining(15, 10)).toBe(5);
    expect(newQuotaRemaining(15, 20)).toBe(0);
    expect(reviewQuotaRemaining(200, 250)).toBe(0);
  });

  it('selects the next words by `order`, skipping introduced ones', () => {
    const cards = { w40: newCard('w40', D0) }; // order 1
    expect(selectNewWords(words, cards, 3).map((w) => w.order)).toEqual([2, 3, 4]);
    expect(selectNewWords(words, cards, 0)).toEqual([]);
  });

  it('planSession: reviews first, then new words up to the remaining quota', () => {
    const cards: Record<string, CardState> = {};
    // 10 introduced today (counts against quota), 3 old cards due
    for (let i = 1; i <= 10; i++) cards[`w${41 - i}`] = schedule(newCard(`w${41 - i}`, D0), 'good', D0);
    for (const id of ['w1', 'w2', 'w3']) cards[id] = { ...graduate(id, '2026-12-01'), introduced: '2026-12-01', due: '2026-12-15' };
    const plan = planSession(words, cards, D0, { newPerDay: 15, maxReviewsPerDay: 200 }, 0);
    expect(plan.reviewIds).toEqual(['w3', 'w2', 'w1']); // by order (38, 39, 40)
    expect(plan.newIds).toHaveLength(5);
    expect(countIntroducedOn(cards, D0)).toBe(10);
    // Tomorrow the quota is fresh
    const tomorrow = planSession(words, cards, '2026-12-17', { newPerDay: 15, maxReviewsPerDay: 200 }, 0);
    expect(tomorrow.newIds).toHaveLength(15);
    expect(tomorrow.reviewIds.length).toBe(13);
    // Review cap
    const capped = planSession(words, cards, '2026-12-17', { newPerDay: 15, maxReviewsPerDay: 200 }, 195);
    expect(capped.reviewIds).toHaveLength(5);
  });
});
