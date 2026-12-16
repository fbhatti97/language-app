// Daily tip selection: prefer tips for the step the learner is on, rotate daily.
import { diffDays, type DayKey } from './dates';
import type { Tip, TipStep } from './types';
import { TIP_STEPS } from './types';

export const STEP_TITLES: Record<TipStep, string> = {
  scripts: 'Learning the script',
  frequency: 'Step 1 · Frequency maxxing',
  context: 'Step 2 · Context maxxing',
  activate: 'Step 3 · Activate everything',
  general: 'General',
};

/**
 * Which step the learner is on:
 *  - required script lessons not done → "scripts"
 *  - fewer than 100 words learned → "frequency"
 *  - fewer than 300 words, or no comprehensible input logged yet → "context"
 *  - otherwise → "activate"
 */
export function currentTipStep({ scriptsLocked, wordsLearned, minutesLogged }: { scriptsLocked: boolean; wordsLearned: number; minutesLogged: number }): TipStep {
  if (scriptsLocked) return 'scripts';
  if (wordsLearned < 100) return 'frequency';
  if (wordsLearned < 300 || minutesLogged === 0) return 'context';
  return 'activate';
}

/** Number of days since 2000-01-01 (stable daily rotation seed). */
export function daySeed(day: DayKey): number {
  return Math.max(0, diffDays('2000-01-01', day));
}

/**
 * Tip of the day. Candidates are the tips for `step` (falling back to
 * "general", then to every tip); the pick rotates once per day.
 */
export function pickTip(tips: Tip[], step: TipStep, day: DayKey): Tip | null {
  if (!tips.length) return null;
  let pool = tips.filter((t) => t.step === step);
  if (!pool.length) pool = tips.filter((t) => t.step === 'general');
  if (!pool.length) pool = tips;
  return pool[daySeed(day) % pool.length];
}

/** Tips grouped by step, in step order (scripts, frequency, context, activate, general); empty groups dropped. */
export function groupTips(tips: Tip[]): { step: TipStep; title: string; tips: Tip[] }[] {
  return TIP_STEPS.map((step) => ({ step, title: STEP_TITLES[step], tips: tips.filter((t) => t.step === step) })).filter((g) => g.tips.length > 0);
}
