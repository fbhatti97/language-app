import { describe, it, expect } from 'vitest';
import { emptyProgress, migrateProgress, validateProgress, dayToMs, parseBackup, DEFAULT_SETTINGS, type LanguageProgress } from '../src/lib/progress';
import { newCard, schedule, type CardState } from '../src/lib/srs';
import { makeSyncData, mergeData, mergeProgress, parseSyncData, sameData, touch, type SyncData } from '../src/lib/sync';
import { streak } from '../src/lib/stats';

const D1 = '2026-12-14';
const D2 = '2026-12-15';
const D3 = '2026-12-16';

const card = (id: string, day: string, at: number, extra: Partial<CardState> = {}): CardState => ({ ...newCard(id, day), updatedAt: at, ...extra });

function prog(langId: string, patch: Partial<LanguageProgress> = {}): LanguageProgress {
  return migrateProgress({ ...emptyProgress(langId), ...patch });
}

const mac: SyncData = makeSyncData({ ...DEFAULT_SETTINGS, newPerDay: 20 }, 1000, {
  ko: prog('ko', {
    startedOn: D1, studyDays: [D1, D3],
    cards: {
      a: card('a', D1, 100, { reps: 1, status: 'review', interval: 1, due: D2, lastReviewed: D1 }),
      b: card('b', D1, 500, { reps: 2, status: 'review', interval: 6, due: '2026-12-21', lastReviewed: D3 }),
      onlyMac: card('onlyMac', D3, 600),
    },
    log: { [D1]: { newWords: 3, reviews: 5, minutes: 10, speaking: 0 }, [D3]: { newWords: 1, reviews: 2, minutes: 0, speaking: 1 } },
    grammarRead: { g1: D3 }, scriptLessonsDone: { s1: D1 }, favourites: ['r1'],
    speaking: { p1: { grade: 'close', day: D1, at: 100 } },
  }),
});

const phone: SyncData = makeSyncData({ ...DEFAULT_SETTINGS, newPerDay: 10 }, 2000, {
  ko: prog('ko', {
    startedOn: D2, studyDays: [D2, D3],
    cards: {
      a: card('a', D1, 900, { reps: 2, status: 'review', interval: 6, due: '2026-12-21', lastReviewed: D3 }),
      b: card('b', D1, 400, { reps: 1, status: 'review', interval: 1, due: D2, lastReviewed: D2 }),
      onlyPhone: card('onlyPhone', D2, 300),
    },
    log: { [D2]: { newWords: 2, reviews: 0, minutes: 5, speaking: 0 }, [D3]: { newWords: 0, reviews: 7, minutes: 15, speaking: 0 } },
    grammarRead: { g1: D2, g2: D2 }, scriptLessonsDone: { s2: D2 }, favourites: ['r2'], scriptsSkipped: true,
    speaking: { p1: { grade: 'nailed', day: D2, at: 200 }, p2: { grade: 'missed', day: D2, at: 150 } },
  }),
  es: prog('es', { startedOn: D3, studyDays: [D3], cards: { e1: card('e1', D3, 700) } }),
});

describe('mergeData', () => {
  const m = mergeData(mac, phone);
  const ko = m.progress.ko;

  it('newest review wins per card', () => {
    expect(ko.cards.a.reps).toBe(2); // phone's a is newer
    expect(ko.cards.a.updatedAt).toBe(900);
    expect(ko.cards.b.reps).toBe(2); // mac's b is newer
    expect(ko.cards.b.lastReviewed).toBe(D3);
  });

  it('equal timestamps: more reps wins, regardless of order', () => {
    const x = prog('ko', { cards: { a: card('a', D1, 50, { reps: 1 }) } });
    const y = prog('ko', { cards: { a: card('a', D1, 50, { reps: 3 }) } });
    expect(mergeProgress(x, y).cards.a.reps).toBe(3);
    expect(mergeProgress(y, x).cards.a.reps).toBe(3);
  });

  it('drops nothing from either side', () => {
    expect(Object.keys(m.progress).sort()).toEqual(['es', 'ko']);
    expect(Object.keys(ko.cards).sort()).toEqual(['a', 'b', 'onlyMac', 'onlyPhone']);
    expect(ko.studyDays).toEqual([D1, D2, D3]);
    expect(ko.startedOn).toBe(D1);
    expect(ko.grammarRead).toEqual({ g1: D2, g2: D2 }); // union, earliest day
    expect(ko.scriptLessonsDone).toEqual({ s1: D1, s2: D2 });
    expect(ko.favourites).toEqual(['r1', 'r2']);
    expect(ko.scriptsSkipped).toBe(true);
    expect(ko.speaking.p1.grade).toBe('nailed');
    expect(ko.speaking.p2.grade).toBe('missed');
    expect(m.progress.es.cards.e1).toBeDefined();
  });

  it('counters are max per day; streak recomputes from the union', () => {
    expect(ko.log[D1]).toEqual({ newWords: 3, reviews: 5, minutes: 10, speaking: 0 });
    expect(ko.log[D2]).toEqual({ newWords: 2, reviews: 0, minutes: 5, speaking: 0 });
    expect(ko.log[D3]).toEqual({ newWords: 1, reviews: 7, minutes: 15, speaking: 1 });
    expect(streak(ko.studyDays, D3)).toBe(3);
  });

  it('settings come from the side changed most recently', () => {
    expect(m.settings.newPerDay).toBe(10);
    expect(m.settingsUpdatedAt).toBe(2000);
    expect(mergeData(phone, mac).settings.newPerDay).toBe(10);
    const newerMac = { ...mac, settingsUpdatedAt: 3000 };
    expect(mergeData(newerMac, phone).settings.newPerDay).toBe(20);
    expect(mergeData(phone, newerMac).settings.newPerDay).toBe(20);
  });

  it('is idempotent: merge(x, x) = x, and merging the result again changes nothing', () => {
    expect(sameData(mergeData(mac, mac), mac)).toBe(true);
    expect(sameData(mergeData(phone, phone), phone)).toBe(true);
    expect(sameData(mergeData(m, m), m)).toBe(true);
    expect(sameData(mergeData(m, phone), m)).toBe(true);
    expect(sameData(mergeData(mac, m), m)).toBe(true);
  });

  it('is commutative (settings aside when timestamps differ, which they do here, so fully)', () => {
    expect(sameData(mergeData(mac, phone), mergeData(phone, mac))).toBe(true);
  });

  it('handles a missing remote / empty sides', () => {
    expect(sameData(mergeData(mac, null), mac)).toBe(true);
    const empty = makeSyncData(DEFAULT_SETTINGS, 0, {});
    expect(sameData(mergeData(empty, mac), mac)).toBe(true);
    expect(sameData(mergeData(mac, empty), mac)).toBe(true);
  });

  it('removals with a newer edit win; older removals lose to newer adds', () => {
    const base = prog('ko', { favourites: ['r1'], grammarRead: { g1: D1 } });
    const removed = touch(base, { ...base, favourites: [], grammarRead: {} }, 5000);
    expect(removed.edits).toMatchObject({ 'fav:r1': 5000, 'grammar:g1': 5000 });
    const merged = mergeProgress(base, removed);
    expect(merged.favourites).toEqual([]);
    expect(merged.grammarRead).toEqual({});
    expect(sameData(mergeProgress(removed, base), merged)).toBe(true);
    // re-added later on the other device → present again
    const readded = touch(removed, { ...removed, favourites: ['r1'] }, 6000);
    expect(mergeProgress(removed, readded).favourites).toEqual(['r1']);
  });
});

describe('touch', () => {
  it('stamps changed cards and speaking records only', () => {
    const p = prog('ko', { cards: { a: card('a', D1, 1), b: card('b', D1, 1) } });
    const next = { ...p, cards: { ...p.cards, a: schedule(p.cards.a, 'good', D2) }, speaking: { p1: { grade: 'nailed' as const, day: D2 } } };
    const t = touch(p, next, 42);
    expect(t.cards.a.updatedAt).toBe(42);
    expect(t.cards.b.updatedAt).toBe(1);
    expect(t.speaking.p1.at).toBe(42);
    expect(touch(p, p, 42)).toBe(p);
  });
});

describe('migration of v1 local data', () => {
  const v1 = {
    version: 1, langId: 'ko', startedOn: D1, studyDays: [D2, D1, D2],
    cards: {
      a: { id: 'a', status: 'review', ease: 2.5, interval: 1, reps: 1, lapses: 0, due: D2, introduced: D1, lastReviewed: D1 },
      n: { id: 'n', status: 'learning', ease: 2.5, interval: 0, reps: 0, lapses: 0, due: D2, introduced: D2, lastReviewed: null },
    },
    log: {}, grammarRead: {}, scriptLessonsDone: {}, scriptsSkipped: false, favourites: ['r2', 'r1'], speaking: {},
  };

  it('validates v1 and upgrades it to v2 with card timestamps', () => {
    expect(validateProgress(v1, 'ko')).toEqual([]);
    const m = migrateProgress(v1 as unknown as LanguageProgress);
    expect(m.version).toBe(2);
    expect(m.cards.a.updatedAt).toBe(dayToMs(D1));
    expect(m.cards.n.updatedAt).toBe(dayToMs(D2));
    expect(m.studyDays).toEqual([D1, D2]);
    expect(m.favourites).toEqual(['r1', 'r2']);
    expect(m.edits).toEqual({});
    expect(validateProgress(m, 'ko')).toEqual([]);
    expect(migrateProgress(m)).toEqual(m); // idempotent
  });

  it('an app review today beats a migrated card from another device', () => {
    const old = migrateProgress(v1 as unknown as LanguageProgress);
    const fresh = touch(old, { ...old, cards: { ...old.cards, a: schedule(old.cards.a, 'again', D3) } }, dayToMs(D3) + 3_600_000);
    expect(mergeProgress(old, fresh).cards.a.status).toBe('relearning');
    expect(mergeProgress(fresh, old).cards.a.status).toBe('relearning');
  });

  it('old backups import and migrate', () => {
    const res = parseBackup(JSON.stringify({ app: 'lingo', backupVersion: 1, exportedAt: '2026-12-15T10:00:00.000Z', settings: {}, current: 'ko', progress: { ko: v1 } }));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.backup.progress.ko.version).toBe(2);
      expect(res.backup.progress.ko.cards.a.updatedAt).toBe(dayToMs(D1));
      expect(res.backup.settingsUpdatedAt).toBe(Date.parse('2026-12-15T10:00:00.000Z'));
    }
  });
});

describe('parseSyncData', () => {
  it('treats empty/default rows as "nothing remote"', () => {
    expect(parseSyncData({}).data).toBeNull();
    expect(parseSyncData(undefined).data).toBeNull();
  });
  it('round-trips and reports (but skips) invalid languages', () => {
    const raw = JSON.parse(JSON.stringify({ ...phone, progress: { ...phone.progress, xx: { junk: true } } }));
    const { data, problems } = parseSyncData(raw);
    expect(problems.length).toBe(1);
    expect(sameData(data, phone)).toBe(true);
  });
});
