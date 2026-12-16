// Multiple-choice quiz builder for script lessons (symbol -> roman).
import type { ScriptItem } from './types';

export interface QuizQuestion { symbol: string; answer: string; choices: string[] }

export function shuffle<T>(arr: T[], rand: () => number = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** One question per item; distractors come from the lesson first, then the rest of the script. */
export function buildQuiz(items: ScriptItem[], pool: ScriptItem[], rand: () => number = Math.random, nChoices = 4): QuizQuestion[] {
  const lessonRomans = [...new Set(items.map((i) => i.roman))];
  const poolRomans = [...new Set(pool.map((i) => i.roman))];
  return shuffle(items, rand).map((it) => {
    const near = shuffle(lessonRomans.filter((r) => r !== it.roman), rand);
    const far = shuffle(poolRomans.filter((r) => r !== it.roman && !near.includes(r)), rand);
    const distractors = [...near, ...far].slice(0, nChoices - 1);
    return { symbol: it.symbol, answer: it.roman, choices: shuffle([it.roman, ...distractors], rand) };
  });
}
