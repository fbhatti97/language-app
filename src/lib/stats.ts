// Dashboard maths: streak, journey day, learner level, resource suggestion,
// unlocked speaking prompts, script gating. All pure.

import { addDays, diffDays, type DayKey } from './dates';
import { isMature } from './srs';
import type { LanguageProgress } from './progress';
import type { Level, Pack, Resource, SpeakingPrompt, WritingScript } from './types';
import { LEVELS } from './types';

/** Consecutive study days ending today (or yesterday, if today isn't done yet). */
export function streak(studyDays: DayKey[], today: DayKey): number {
  const set = new Set(studyDays);
  let day = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (set.has(day)) { n++; day = addDays(day, -1); }
  return n;
}

export interface Journey {
  day: number; // 1-based; 0 = not started
  month: number; // 1-based
  /** 0..1 across the full 12-month window */
  progress: number;
  /** 0..1 position of the 3-month marker */
  minMarker: number;
  label: string;
}

export const JOURNEY_MIN_DAYS = 91; // ~3 months
export const JOURNEY_MAX_DAYS = 365; // ~12 months

export function journey(startedOn: DayKey | null, today: DayKey): Journey {
  const minMarker = JOURNEY_MIN_DAYS / JOURNEY_MAX_DAYS;
  if (!startedOn) return { day: 0, month: 0, progress: 0, minMarker, label: 'Day 1 starts with your first study session' };
  const day = Math.max(1, diffDays(startedOn, today) + 1);
  const month = Math.floor((day - 1) / 30.4375) + 1;
  const progress = Math.min(1, day / JOURNEY_MAX_DAYS);
  const tail = month > 12 ? 'past the 12-month mark' : 'of 3–12';
  return { day, month, progress, minMarker, label: `Day ${day} · month ${month} ${tail}` };
}

export function wordsLearned(p: LanguageProgress): number {
  return Object.keys(p.cards).length;
}

export function matureCount(p: LanguageProgress): number {
  return Object.values(p.cards).filter(isMature).length;
}

/** Rough CI level from the number of words introduced. */
export function learnerLevel(learned: number): Level {
  if (learned < 150) return 'superbeginner';
  if (learned < 600) return 'beginner';
  if (learned < 2000) return 'intermediate';
  return 'advanced';
}

/** Pick a resource for the learner's level (closest available level, favourites first), rotating daily. */
export function suggestResource(resources: Resource[], level: Level, favourites: string[], seed: number): Resource | null {
  if (!resources.length) return null;
  const target = LEVELS.indexOf(level);
  const byDistance = [...LEVELS].sort((a, b) => {
    const da = Math.abs(LEVELS.indexOf(a) - target), db = Math.abs(LEVELS.indexOf(b) - target);
    return da - db || LEVELS.indexOf(a) - LEVELS.indexOf(b);
  });
  for (const lv of byDistance) {
    const pool = resources.filter((r) => r.level === lv);
    if (!pool.length) continue;
    const favs = pool.filter((r) => favourites.includes(r.id));
    const list = favs.length ? favs : pool;
    return list[((seed % list.length) + list.length) % list.length];
  }
  return null;
}

export function unlockedPrompts(prompts: SpeakingPrompt[], cards: Record<string, unknown>): SpeakingPrompt[] {
  return prompts.filter((s) => s.requires.every((id) => id in cards));
}

export function requiredScripts(scripts: WritingScript[]): WritingScript[] {
  return scripts.filter((s) => s.required);
}

/** Lessons left in required scripts (0 if skipped). */
export function scriptLessonsRemaining(pack: Pack, p: LanguageProgress): number {
  if (p.scriptsSkipped) return 0;
  return requiredScripts(pack.scripts).reduce((n, s) => n + s.lessons.filter((l) => !p.scriptLessonsDone[l.id]).length, 0);
}

/** For packs with scriptsFirst, words stay locked until every required script lesson is done (or skipped). */
export function wordsLocked(pack: Pack, p: LanguageProgress): boolean {
  return pack.manifest.scriptsFirst && scriptLessonsRemaining(pack, p) > 0;
}

export function nextUnreadGrammar(pack: Pack, p: LanguageProgress) {
  return pack.grammar.find((g) => !p.grammarRead[g.id]) ?? null;
}
