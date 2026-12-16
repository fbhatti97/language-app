import { describe, it, expect } from 'vitest';
import { emptyProgress, makeBackup, parseBackup, validateProgress, sanitizeSettings, bumpLog, DEFAULT_SETTINGS } from '../src/lib/progress';
import { newCard, schedule } from '../src/lib/srs';

describe('progress + backup', () => {
  const p = { ...emptyProgress('ko'), cards: { 'ko-a': schedule(newCard('ko-a', '2026-12-16'), 'good', '2026-12-16') }, startedOn: '2026-12-16', studyDays: ['2026-12-16'] };

  it('round-trips a backup', () => {
    const b = makeBackup(DEFAULT_SETTINGS, 'ko', { ko: p });
    const res = parseBackup(JSON.stringify(b));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.backup.progress.ko.cards['ko-a'].interval).toBe(1);
  });

  it('rejects junk', () => {
    expect(parseBackup('not json')).toEqual({ ok: false, error: 'File is not valid JSON.' });
    expect(parseBackup('{"foo":1}')).toMatchObject({ ok: false, error: 'This is not a Lingo backup file.' });
    const broken = makeBackup(DEFAULT_SETTINGS, 'ko', { ko: { ...p, cards: { 'ko-a': { ...p.cards['ko-a'], ease: 0.5 } } } });
    expect(parseBackup(JSON.stringify(broken))).toMatchObject({ ok: false });
    const wrongLang = makeBackup(DEFAULT_SETTINGS, 'ko', { es: p });
    expect(parseBackup(JSON.stringify(wrongLang))).toMatchObject({ ok: false });
  });

  it('validates progress and sanitises settings', () => {
    expect(validateProgress(p, 'ko')).toEqual([]);
    expect(validateProgress({ ...p, studyDays: ['yesterday'] }, 'ko')).toContain('bad studyDays');
    expect(sanitizeSettings({ newPerDay: 100, direction: 'sideways', speechRate: 9 })).toEqual({ ...DEFAULT_SETTINGS, newPerDay: 30, speechRate: 1.5 });
  });

  it('bumps the day log', () => {
    const q = bumpLog(bumpLog(p, '2026-12-16', { minutes: 10 }), '2026-12-16', { minutes: 5, reviews: 1 });
    expect(q.log['2026-12-16']).toEqual({ newWords: 0, reviews: 1, minutes: 15, speaking: 0 });
  });
});
