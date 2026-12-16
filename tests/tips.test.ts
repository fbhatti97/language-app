import { describe, it, expect } from 'vitest';
import { currentTipStep, groupTips, pickTip } from '../src/lib/tips';
import { addDays } from '../src/lib/dates';
import type { Tip } from '../src/lib/types';

const tips: Tip[] = [
  { id: 's1', step: 'scripts', title: 'S1', body: 'b' },
  { id: 's2', step: 'scripts', title: 'S2', body: 'b' },
  { id: 'f1', step: 'frequency', title: 'F1', body: 'b' },
  { id: 'c1', step: 'context', title: 'C1', body: 'b' },
  { id: 'g1', step: 'general', title: 'G1', body: 'b' },
];

describe('tips', () => {
  it('works out the current step', () => {
    expect(currentTipStep({ scriptsLocked: true, wordsLearned: 0, minutesLogged: 0 })).toBe('scripts');
    expect(currentTipStep({ scriptsLocked: false, wordsLearned: 20, minutesLogged: 0 })).toBe('frequency');
    expect(currentTipStep({ scriptsLocked: false, wordsLearned: 150, minutesLogged: 30 })).toBe('context');
    expect(currentTipStep({ scriptsLocked: false, wordsLearned: 400, minutesLogged: 0 })).toBe('context');
    expect(currentTipStep({ scriptsLocked: false, wordsLearned: 400, minutesLogged: 30 })).toBe('activate');
  });

  it('prefers tips for the current step and rotates daily', () => {
    const day = '2026-12-16';
    const a = pickTip(tips, 'scripts', day)!;
    const b = pickTip(tips, 'scripts', addDays(day, 1))!;
    expect(a.step).toBe('scripts');
    expect(b.step).toBe('scripts');
    expect(a.id).not.toBe(b.id);
    expect(pickTip(tips, 'scripts', addDays(day, 2))!.id).toBe(a.id);
    expect(pickTip(tips, 'scripts', day)!.id).toBe(a.id); // stable within a day
  });

  it('falls back to general, then to anything', () => {
    expect(pickTip(tips, 'activate', '2026-12-16')!.id).toBe('g1');
    expect(pickTip([tips[0]], 'activate', '2026-12-16')!.id).toBe('s1');
    expect(pickTip([], 'frequency', '2026-12-16')).toBeNull();
  });

  it('groups by step in method order', () => {
    expect(groupTips([tips[4], tips[3], tips[0]]).map((g) => g.step)).toEqual(['scripts', 'context', 'general']);
  });
});
