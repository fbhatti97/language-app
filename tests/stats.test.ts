import { describe, it, expect } from 'vitest';
import { streak, journey, learnerLevel, suggestResource, unlockedPrompts, wordsLocked, scriptLessonsRemaining, matureCount } from '../src/lib/stats';
import { emptyProgress, markStudied } from '../src/lib/progress';
import { similarity, normalizeForCompare } from '../src/lib/similarity';
import { pickVoice } from '../src/lib/speech';
import type { Pack, Resource } from '../src/lib/types';

describe('streak', () => {
  it('counts consecutive days ending today', () => {
    expect(streak(['2026-12-14', '2026-12-15', '2026-12-16'], '2026-12-16')).toBe(3);
  });
  it('stays alive if yesterday was studied but today not yet', () => {
    expect(streak(['2026-12-14', '2026-12-15'], '2026-12-16')).toBe(2);
  });
  it('breaks on a gap', () => {
    expect(streak(['2026-12-10', '2026-12-16'], '2026-12-16')).toBe(1);
    expect(streak(['2026-12-13'], '2026-12-16')).toBe(0);
    expect(streak([], '2026-12-16')).toBe(0);
  });
});

describe('journey', () => {
  it('day 1 = first study day', () => {
    expect(journey('2026-12-16', '2026-12-16')).toMatchObject({ day: 1, month: 1, label: 'Day 1 · month 1 of 3–12' });
    expect(journey('2026-11-29', '2026-12-16').label).toBe('Day 18 · month 1 of 3–12');
    expect(journey('2026-01-01', '2026-04-15').month).toBe(4);
    expect(journey(null, '2026-12-16').day).toBe(0);
    expect(journey('2025-01-01', '2026-12-16').progress).toBe(1);
  });
  it('markStudied sets the start day once', () => {
    let p = markStudied(emptyProgress('ko'), '2026-12-16');
    p = markStudied(p, '2026-12-18');
    p = markStudied(p, '2026-12-18');
    expect(p.startedOn).toBe('2026-12-16');
    expect(p.studyDays).toEqual(['2026-12-16', '2026-12-18']);
  });
});

describe('suggestions and unlocks', () => {
  const res = (id: string, level: Resource['level']): Resource => ({ id, level, title: id, type: 'youtube', description: '', links: [{ label: 'x', url: 'https://x' }] });
  const list = [res('a', 'beginner'), res('b', 'beginner'), res('c', 'intermediate')];

  it('learner level from words learned', () => {
    expect(learnerLevel(0)).toBe('superbeginner');
    expect(learnerLevel(300)).toBe('beginner');
    expect(learnerLevel(5000)).toBe('advanced');
  });
  it('suggests the closest level, prefers favourites, rotates by seed', () => {
    expect(suggestResource(list, 'superbeginner', [], 0)?.id).toBe('a');
    expect(suggestResource(list, 'superbeginner', [], 1)?.id).toBe('b');
    expect(suggestResource(list, 'beginner', ['b'], 0)?.id).toBe('b');
    expect(suggestResource(list, 'advanced', [], 0)?.id).toBe('c');
    expect(suggestResource([], 'beginner', [], 0)).toBeNull();
  });
  it('speaking prompts unlock only when all required words are learned', () => {
    const prompts = [{ id: 's1', prompt: '', target: '', requires: ['a', 'b'] }, { id: 's2', prompt: '', target: '', requires: ['a'] }];
    expect(unlockedPrompts(prompts, { a: 1 }).map((s) => s.id)).toEqual(['s2']);
    expect(unlockedPrompts(prompts, { a: 1, b: 1 })).toHaveLength(2);
  });
  it('words locked until required scripts are done or skipped', () => {
    const pack = {
      manifest: { scriptsFirst: true },
      scripts: [
        { id: 'x', name: 'X', required: true, intro: '', lessons: [{ id: 'l1', title: '', explanation: '', items: [] }, { id: 'l2', title: '', explanation: '', items: [] }] },
        { id: 'y', name: 'Y', required: false, intro: '', lessons: [{ id: 'l3', title: '', explanation: '', items: [] }] },
      ],
    } as unknown as Pack;
    const p = emptyProgress('xx');
    expect(scriptLessonsRemaining(pack, p)).toBe(2);
    expect(wordsLocked(pack, p)).toBe(true);
    expect(wordsLocked(pack, { ...p, scriptLessonsDone: { l1: '2026-12-16', l2: '2026-12-16' } })).toBe(false);
    expect(wordsLocked(pack, { ...p, scriptsSkipped: true })).toBe(false);
    expect(wordsLocked({ ...pack, manifest: { scriptsFirst: false } } as Pack, p)).toBe(false);
    expect(matureCount(p)).toBe(0);
  });
});

describe('similarity + voices', () => {
  it('ignores case, punctuation and accents', () => {
    expect(normalizeForCompare('¡Hola, Señor!')).toBe('hola senor');
    expect(similarity('hola señor', '¡Hola, Señor!')).toBe(100);
    expect(similarity('안녕하세요', '안녕하세요!')).toBe(100);
    expect(similarity('', 'abc')).toBe(0);
    const s = similarity('me llamo faisal', 'Me llamo Faysal.');
    expect(s).toBeGreaterThan(80);
    expect(s).toBeLessThan(100);
  });
  it('picks an exact voice, then alternates, then same base language', () => {
    const voices = [{ lang: 'es-MX' }, { lang: 'en-US' }, { lang: 'ko_KR' }];
    expect(pickVoice(voices, 'es-ES', ['es-MX'])?.lang).toBe('es-MX');
    expect(pickVoice(voices, 'es-ES')?.lang).toBe('es-MX');
    expect(pickVoice(voices, 'ko-KR')?.lang).toBe('ko_KR');
    expect(pickVoice(voices, 'ja-JP')).toBeNull();
  });
});

import { buildQuiz } from '../src/lib/quiz';
describe('script quiz', () => {
  it('builds one question per item with unique choices including the answer', () => {
    const items = [{ symbol: 'あ', roman: 'a' }, { symbol: 'い', roman: 'i' }];
    const pool = [...items, { symbol: 'う', roman: 'u' }, { symbol: 'え', roman: 'e' }, { symbol: 'お', roman: 'o' }];
    const q = buildQuiz(items, pool);
    expect(q).toHaveLength(2);
    for (const x of q) {
      expect(x.choices).toHaveLength(4);
      expect(new Set(x.choices).size).toBe(4);
      expect(x.choices).toContain(x.answer);
    }
    expect(buildQuiz([{ symbol: '一', roman: 'ichi' }], [{ symbol: '一', roman: 'ichi' }])[0].choices).toEqual(['ichi']);
  });
});
