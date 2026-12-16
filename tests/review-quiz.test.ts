import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  acceptedTargetForms, buildChoices, buildQuizCard, cardStrength, englishAnswers, gradeResult, matchTyped, normalizeTarget, pickQuizMode, resolveDirection,
} from '../src/lib/reviewQuiz';
import type { Word } from '../src/lib/types';
import type { CardState } from '../src/lib/srs';

const w = (id: string, word: string, gloss: string, pos = 'noun', extra: Partial<Word> = {}): Word =>
  ({ id, order: 1, word, gloss, pos, example: { text: '', translation: '' }, ...extra });
const card = (p: Partial<CardState>): CardState =>
  ({ id: 'x', status: 'review', ease: 2.5, interval: 10, reps: 3, lapses: 0, due: '2026-12-16', introduced: '2026-12-01', lastReviewed: '2026-12-10', ...p });
const packWords = (l: string): Word[] => { const j = JSON.parse(readFileSync('packs/' + l + '/words.json', 'utf8')); return Array.isArray(j) ? j : j.words; };

describe('typed matching: English meanings', () => {
  it('accepts any listed meaning, ignoring case, spaces and punctuation', () => {
    const see = w('ko-보다', '보다', 'to see, to watch');
    expect(matchTyped('see', see, 'english', 'ko-KR')).toBe('correct');
    expect(matchTyped('  To Watch! ', see, 'english', 'ko-KR')).toBe('correct');
    expect(matchTyped('to see, to watch', see, 'english', 'ko-KR')).toBe('correct');
    expect(matchTyped('hear', see, 'english', 'ko-KR')).toBe('wrong');
  });
  it('handles semicolons, slashes and parenthetical notes', () => {
    expect(englishAnswers('that, which; than')).toEqual(expect.arrayContaining(['that', 'which', 'than']));
    expect(matchTyped('than', w('a', 'que', 'that, which; than'), 'english', 'es-ES')).toBe('correct');
    expect(matchTyped('the', w('b', 'la', 'the (feminine)'), 'english', 'es-ES')).toBe('correct');
    expect(matchTyped('please do', w('c', 'x', 'please give me; please (do)'), 'english', 'ja-JP')).toBe('correct');
  });
  it('tolerates a small typo on longer answers', () => {
    const m = w('d', 'x', 'tomorrow morning');
    expect(matchTyped('tomorow morning', m, 'english', 'es-ES')).toBe('almost');
    expect(matchTyped('cat', w('e', 'x', 'dog'), 'english', 'es-ES')).toBe('wrong');
  });
  it('every pack word accepts its own gloss', () => {
    for (const l of ['ko', 'es', 'ja', 'tr']) for (const x of packWords(l)) expect(matchTyped(x.gloss, x, 'english', l), l + ' ' + x.id).toBe('correct');
  });
});

describe('typed matching: target words', () => {
  it('Spanish/Turkish ignore accents but keep the letters otherwise', () => {
    expect(matchTyped('lutfen', w('tr-lütfen', 'lütfen', 'please'), 'target', 'tr-TR')).toBe('correct');
    expect(matchTyped('ESTACION', w('es-estación', 'estación', 'station'), 'target', 'es-ES')).toBe('correct');
  });
  it('Korean is matched in hangul', () => {
    const boda = w('ko-보다', '보다', 'to see', 'verb', { roman: 'boda' });
    expect(matchTyped('보다', boda, 'target', 'ko-KR')).toBe('correct');
    expect(matchTyped('보다.', boda, 'target', 'ko-KR')).toBe('correct');
    expect(matchTyped('가다', boda, 'target', 'ko-KR')).toBe('wrong');
    expect(matchTyped('boda', boda, 'target', 'ko-KR')).toBe('almost'); // romanisation: check spelling
  });
  it('Japanese accepts kanji or kana reading, and katakana for hiragana', () => {
    const nani = w('ja-何', '何', 'what', 'pronoun', { reading: 'なに', roman: 'nani' });
    expect(matchTyped('何', nani, 'target', 'ja-JP')).toBe('correct');
    expect(matchTyped('なに', nani, 'target', 'ja-JP')).toBe('correct');
    expect(matchTyped('ナニ', nani, 'target', 'ja-JP')).toBe('correct');
    expect(acceptedTargetForms(nani, 'ja-JP')).toEqual(expect.arrayContaining(['何', 'なに']));
    // dakuten matters
    expect(normalizeTarget('が', 'ja-JP')).not.toBe(normalizeTarget('か', 'ja-JP'));
  });
  it('every pack word accepts its own spelling', () => {
    for (const [l, lang] of [['ko', 'ko-KR'], ['es', 'es-ES'], ['ja', 'ja-JP'], ['tr', 'tr-TR']]) for (const x of packWords(l)) {
      expect(matchTyped(x.word, x, 'target', lang), l + ' ' + x.id).toBe('correct');
      if (x.reading) expect(matchTyped(x.reading, x, 'target', lang)).toBe('correct');
    }
  });
});

describe('card-type selection', () => {
  const audio = { audio: { src: 'a.mp3', kind: 'tts' as const, credit: 'c' } };
  it('strength from SRS state', () => {
    expect(cardStrength(undefined)).toBe('weak');
    expect(cardStrength(card({ status: 'learning', reps: 1 }))).toBe('weak');
    expect(cardStrength(card({ status: 'relearning', reps: 5, interval: 30 }))).toBe('weak');
    expect(cardStrength(card({ reps: 2, interval: 2 }))).toBe('weak');
    expect(cardStrength(card({ reps: 3, interval: 8 }))).toBe('medium');
    expect(cardStrength(card({ reps: 6, interval: 30 }))).toBe('strong');
  });
  it('weak cards get multiple choice or listening; strong cards get typed recall', () => {
    const word = w('a', 'a', 'a', 'noun', audio);
    for (let i = 0; i < 40; i++) {
      const weak = pickQuizMode(card({ status: 'learning' }), word, i % 2 ? 'forward' : 'reverse', 's' + i);
      expect(['mc-meaning', 'mc-word', 'listen-meaning', 'listen-word']).toContain(weak);
      expect(weak.endsWith(i % 2 ? 'meaning' : 'word')).toBe(true);
      const strong = pickQuizMode(card({ reps: 6, interval: 30 }), word, 'reverse', 's' + i);
      expect(['type-word', 'listen-word']).toContain(strong);
    }
  });
  it('never uses listening when the word has no audio', () => {
    const word = w('a', 'a', 'a');
    for (let i = 0; i < 60; i++) for (const c of [card({ status: 'learning' }), card({ reps: 3, interval: 8 }), card({ reps: 6, interval: 30 })]) {
      expect(pickQuizMode(c, word, 'forward', 'k' + i).startsWith('listen-')).toBe(false);
    }
  });
  it('respects the direction setting', () => {
    expect(resolveDirection('forward', 'a', 'd')).toBe('forward');
    expect(resolveDirection('reverse', 'a', 'd')).toBe('reverse');
    const mixed = new Set(Array.from({ length: 50 }, (_, i) => resolveDirection('mixed', 'id' + i, 'd')));
    expect(mixed.size).toBe(2);
  });
  it('builds 4 distinct choices including the answer, preferring the same part of speech', () => {
    for (const l of ['ko', 'es', 'ja', 'tr']) {
      const pool = packWords(l);
      for (const x of pool.slice(0, 60)) {
        const ch = buildChoices(x, pool, 'gloss', x.id);
        expect(ch.length).toBe(4);
        expect(ch.some((c) => c.id === x.id)).toBe(true);
        expect(new Set(ch.map((c) => c.gloss.toLowerCase())).size).toBe(4);
        const cw = buildChoices(x, pool, 'word', x.id);
        expect(new Set(cw.map((c) => c.word)).size).toBe(4);
      }
    }
  });
  it('is stable for the same card and day', () => {
    const pool = packWords('ja');
    const a = buildQuizCard(card({ status: 'learning' }), pool[3], pool, 'mixed', '2026-12-16');
    const b = buildQuizCard(card({ status: 'learning' }), pool[3], pool, 'mixed', '2026-12-16');
    expect(a).toEqual(b);
  });
});

describe('grading', () => {
  it('maps results to SRS grades', () => {
    expect(gradeResult({ correct: false, almost: false, elapsedMs: 1000, typed: true })).toBe('again');
    expect(gradeResult({ correct: true, almost: true, elapsedMs: 1000, typed: true })).toBe('hard');
    expect(gradeResult({ correct: true, almost: false, elapsedMs: 20000, typed: false })).toBe('hard');
    expect(gradeResult({ correct: true, almost: false, elapsedMs: 5000, typed: false })).toBe('good');
    expect(gradeResult({ correct: true, almost: false, elapsedMs: 12000, typed: true })).toBe('good');
    expect(gradeResult({ correct: true, almost: false, elapsedMs: 4000, typed: true })).toBe('easy');
    expect(gradeResult({ correct: false, almost: false, elapsedMs: 4000, typed: true, overridden: true })).toBe('good');
  });
});
