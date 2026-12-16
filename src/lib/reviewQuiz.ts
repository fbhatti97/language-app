// Auto-graded active-recall quizzes for the daily review. Pure functions, no pack-specific code:
// behaviour comes from the word data (reading, roman, audio) and the pack's speech language.
import type { Word } from './types';
import type { CardState, Grade } from './srs';
import { shuffle } from './quiz';
import { levenshtein } from './similarity';

export type QuizMode = 'mc-meaning' | 'mc-word' | 'listen-meaning' | 'listen-word' | 'type-word' | 'type-meaning';
export type Direction = 'forward' | 'reverse' | 'mixed';

export interface QuizCard {
  mode: QuizMode;
  word: Word;
  /** multiple choice: option ids' words (in display order) */
  choices: Word[];
  /** typed: what the learner types */
  answerLang: 'target' | 'english';
}

export function isChoiceMode(m: QuizMode) { return m.startsWith('mc-') || m.startsWith('listen-'); }
export function isTypedMode(m: QuizMode) { return m.startsWith('type-'); }
export function isListenMode(m: QuizMode) { return m.startsWith('listen-'); }

/** Deterministic 0..1 hash from a string (stable per card/day so re-renders don't reshuffle). */
export function hash01(s: string): number {
  let h = 2166136261;
  for (const ch of s) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}
function seededRand(seed: string) {
  let n = Math.floor(hash01(seed) * 2 ** 31) || 1;
  return () => { n = (n * 48271) % 2147483647; return n / 2147483647; };
}

export type Strength = 'weak' | 'medium' | 'strong';
export function cardStrength(card: CardState | undefined): Strength {
  if (!card) return 'weak';
  if (card.status === 'learning' || card.status === 'relearning') return 'weak';
  if (card.reps <= 2 || card.interval < 4) return 'weak';
  if (card.reps <= 4 || card.interval < 15) return 'medium';
  return 'strong';
}

/** forward = word → meaning, reverse = meaning → word. */
export function resolveDirection(direction: Direction, id: string, day: string): 'forward' | 'reverse' {
  if (direction !== 'mixed') return direction;
  return hash01(id + day) < 0.5 ? 'reverse' : 'forward';
}

export function pickQuizMode(card: CardState | undefined, word: Word, dir: 'forward' | 'reverse', seed: string): QuizMode {
  const s = cardStrength(card);
  const r = hash01(seed + ':mode');
  if (s === 'weak') {
    if (word.audio && r < 0.3) return dir === 'forward' ? 'listen-meaning' : 'listen-word';
    return dir === 'forward' ? 'mc-meaning' : 'mc-word';
  }
  if (s === 'medium') {
    if (word.audio && r < 0.4) return dir === 'forward' ? 'listen-meaning' : 'listen-word';
    if (r < 0.7) return dir === 'forward' ? 'mc-meaning' : 'mc-word';
    return dir === 'forward' ? 'type-meaning' : 'type-word';
  }
  // strong: typed recall, occasionally listening
  if (word.audio && r < 0.15) return dir === 'forward' ? 'listen-meaning' : 'listen-word';
  return dir === 'forward' ? 'type-meaning' : 'type-word';
}

const normGloss = (g: string) => g.toLowerCase().replace(/\s+/g, ' ').trim();

/** 4 options incl. the answer; distractors prefer the same part of speech, never share the answer's text. */
export function buildChoices(word: Word, pool: Word[], by: 'gloss' | 'word', seed: string, n = 4): Word[] {
  const key = (w: Word) => (by === 'gloss' ? normGloss(w.gloss) : w.word.trim());
  const seen = new Set([key(word)]);
  const others = pool.filter((w) => w.id !== word.id);
  const rand = seededRand(seed + ':choices');
  const same = shuffle(others.filter((w) => w.pos === word.pos), rand);
  const rest = shuffle(others.filter((w) => w.pos !== word.pos), rand);
  const out: Word[] = [];
  for (const w of [...same, ...rest]) {
    if (out.length >= n - 1) break;
    if (seen.has(key(w))) continue;
    seen.add(key(w));
    out.push(w);
  }
  return shuffle([word, ...out], rand);
}

export function buildQuizCard(card: CardState | undefined, word: Word, pool: Word[], direction: Direction, day: string, attempt = 0): QuizCard {
  const dir = resolveDirection(direction, word.id, day);
  const seed = word.id + day + ':' + attempt;
  const mode = pickQuizMode(card, word, dir, seed);
  const wantsWord = mode === 'mc-word' || mode === 'listen-word';
  const choices = isChoiceMode(mode) ? buildChoices(word, pool, wantsWord ? 'word' : 'gloss', seed) : [];
  return { mode, word, choices, answerLang: mode === 'type-word' ? 'target' : 'english' };
}

// ---------- answer matching ----------

export type MatchResult = 'correct' | 'almost' | 'wrong';

function stripMarks(s: string) { return s.normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFC'); }
function baseNorm(s: string) {
  return s.normalize('NFC').toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
/** Latin-script languages where accents are optional when typing (es, tr, …). CJK/Hangul keep their marks. */
export function ignoresAccents(speechLang: string | undefined): boolean {
  const l = (speechLang ?? '').toLowerCase();
  return !/^(ja|ko|zh|yue)/.test(l);
}

function kataToHira(s: string) {
  return s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

export function normalizeTarget(s: string, speechLang: string | undefined): string {
  let t = baseNorm(s);
  if (ignoresAccents(speechLang)) t = stripMarks(t);
  t = kataToHira(t);
  return t.replace(/\s+/g, '');
}

const LEADING = /^(to|a|an|the)\s+/;
function normEnglish(s: string) {
  return stripMarks(baseNorm(s)).replace(LEADING, '').trim();
}

/** Accepted English answers from a gloss like "to see, to watch", "that, which; than", "please give me; please (do)". */
export function englishAnswers(gloss: string): string[] {
  const out = new Set<string>();
  const add = (x: string) => { const n = normEnglish(x); if (n) out.add(n); };
  add(gloss);
  const noParen = gloss.replace(/\([^)]*\)/g, ' ');
  add(noParen);
  for (const m of gloss.matchAll(/\(([^)]*)\)/g)) {
    // parenthetical alternatives such as "(do)" -> combine with the head word, and standalone notes are skipped
    void m;
  }
  for (const part of noParen.split(/[,;/]|\bor\b/)) {
    add(part);
    // "please (do)" style: handled by adding the parenthetical content to the preceding phrase
  }
  for (const m of gloss.matchAll(/([\p{L}']+)\s*\(([^)=]*)\)/gu)) {
    if (!m[2].includes('=')) add(m[1] + ' ' + m[2]);
  }
  return [...out];
}

function typoTolerance(len: number) { return len >= 8 ? 2 : len >= 4 ? 1 : 0; }

function compare(answer: string, accepted: string[]): MatchResult {
  if (!answer) return 'wrong';
  if (accepted.includes(answer)) return 'correct';
  for (const a of accepted) {
    const tol = typoTolerance(a.length);
    if (tol > 0 && levenshtein(answer, a) <= tol) return 'almost';
  }
  return 'wrong';
}

export function acceptedTargetForms(word: Word, speechLang: string | undefined): string[] {
  const forms = new Set<string>();
  const add = (x?: string) => { if (x) { const n = normalizeTarget(x, speechLang); if (n) forms.add(n); } };
  add(word.word);
  add(word.reading);
  // "X / Y" alternatives in the word itself
  if (/[\/／]/.test(word.word)) word.word.split(/[\/／]/).forEach(add);
  return [...forms];
}

export function matchTyped(input: string, word: Word, answerLang: 'target' | 'english', speechLang: string | undefined): MatchResult {
  if (answerLang === 'english') return compare(normEnglish(input), englishAnswers(word.gloss));
  const ans = normalizeTarget(input, speechLang);
  const accepted = acceptedTargetForms(word, speechLang);
  const r = compare(ans, accepted);
  if (r !== 'wrong') return r;
  // romanisation typed instead of the script: count as almost (shows the right spelling)
  if (word.roman && /[a-z]/.test(ans) && !/[a-z]/.test(normalizeTarget(word.word, speechLang))) {
    const rom = stripMarks(baseNorm(word.roman)).replace(/[\s'-]/g, '');
    const typed = ans.replace(/[\s'-]/g, '');
    if (typed === rom || (rom.length >= 4 && levenshtein(typed, rom) <= 1)) return 'almost';
  }
  return 'wrong';
}

// ---------- grading ----------

export const SLOW_CHOICE_MS = 15_000;
export const SLOW_TYPED_MS = 25_000;
export const FAST_TYPED_MS = 8_000;

export function gradeResult(o: { correct: boolean; almost: boolean; elapsedMs: number; typed: boolean; overridden?: boolean }): Grade {
  if (o.overridden) return 'good';
  if (!o.correct) return 'again';
  if (o.almost) return 'hard';
  if (o.elapsedMs > (o.typed ? SLOW_TYPED_MS : SLOW_CHOICE_MS)) return 'hard';
  if (o.typed && o.elapsedMs <= FAST_TYPED_MS) return 'easy';
  return 'good';
}
