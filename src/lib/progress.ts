// Per-language progress model + global settings, persisted in localStorage.
// Keys: lingo:v1:settings, lingo:v1:current, lingo:v1:progress:<langId>

import { isDayKey, type DayKey } from './dates';
import { clampNewPerDay, DEFAULT_SRS, type CardState } from './srs';

export interface DayLog {
  newWords: number;
  reviews: number;
  minutes: number; // context maxxing minutes watched/listened
  speaking: number;
}

export interface LanguageProgress {
  version: 1;
  langId: string;
  startedOn: DayKey | null; // day 1 of the journey = first study day
  studyDays: DayKey[]; // sorted, unique
  cards: Record<string, CardState>;
  log: Record<DayKey, DayLog>;
  grammarRead: Record<string, DayKey>;
  scriptLessonsDone: Record<string, DayKey>;
  scriptsSkipped: boolean;
  favourites: string[];
  speaking: Record<string, { grade: SpeakGrade; day: DayKey }>;
}

export type SpeakGrade = 'nailed' | 'close' | 'missed';
export type CardDirection = 'forward' | 'reverse' | 'mixed';

export interface Settings {
  newPerDay: number;
  maxReviewsPerDay: number;
  direction: CardDirection;
  showRoman: boolean;
  speechRate: number; // 0.5–1.5
}

export const DEFAULT_SETTINGS: Settings = {
  ...DEFAULT_SRS,
  direction: 'forward',
  showRoman: true,
  speechRate: 0.9,
};

export function emptyProgress(langId: string): LanguageProgress {
  return {
    version: 1, langId, startedOn: null, studyDays: [], cards: {}, log: {}, grammarRead: {},
    scriptLessonsDone: {}, scriptsSkipped: false, favourites: [], speaking: {},
  };
}

export const emptyDayLog = (): DayLog => ({ newWords: 0, reviews: 0, minutes: 0, speaking: 0 });

/** Record that the learner studied on `day` (sets journey start, streak day). */
export function markStudied(p: LanguageProgress, day: DayKey): LanguageProgress {
  if (p.studyDays.includes(day) && p.startedOn) return p;
  const studyDays = p.studyDays.includes(day) ? p.studyDays : [...p.studyDays, day].sort();
  const startedOn = p.startedOn && p.startedOn <= day ? p.startedOn : studyDays[0];
  return { ...p, studyDays, startedOn };
}

export function bumpLog(p: LanguageProgress, day: DayKey, patch: Partial<DayLog>): LanguageProgress {
  const cur = p.log[day] ?? emptyDayLog();
  const next = { ...cur };
  for (const k of Object.keys(patch) as (keyof DayLog)[]) next[k] = cur[k] + (patch[k] ?? 0);
  return { ...p, log: { ...p.log, [day]: next } };
}

// ---------- validation (used for localStorage reads and backup import) ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function validCard(id: string, c: unknown): string | null {
  if (!isObj(c)) return `card ${id}: not an object`;
  if (c.id !== id) return `card ${id}: id mismatch`;
  if (!['learning', 'review', 'relearning'].includes(c.status as string)) return `card ${id}: bad status`;
  if (!isNum(c.ease) || c.ease < 1.3 - 1e-9) return `card ${id}: bad ease`;
  if (!isNum(c.interval) || c.interval < 0) return `card ${id}: bad interval`;
  if (!isNum(c.reps) || !isNum(c.lapses)) return `card ${id}: bad reps/lapses`;
  if (!isDayKey(c.due) || !isDayKey(c.introduced)) return `card ${id}: bad dates`;
  if (c.lastReviewed !== null && !isDayKey(c.lastReviewed)) return `card ${id}: bad lastReviewed`;
  return null;
}

/** Returns a list of problems; empty = valid. */
export function validateProgress(p: unknown, langId?: string): string[] {
  const errs: string[] = [];
  if (!isObj(p)) return ['progress is not an object'];
  if (p.version !== 1) errs.push('unsupported progress version');
  if (typeof p.langId !== 'string' || (langId !== undefined && p.langId !== langId)) errs.push('langId mismatch');
  if (p.startedOn !== null && !isDayKey(p.startedOn)) errs.push('bad startedOn');
  if (!Array.isArray(p.studyDays) || !p.studyDays.every(isDayKey)) errs.push('bad studyDays');
  if (!isObj(p.cards)) errs.push('bad cards');
  else for (const [id, c] of Object.entries(p.cards)) { const e = validCard(id, c); if (e) { errs.push(e); break; } }
  if (!isObj(p.log)) errs.push('bad log');
  else for (const [d, l] of Object.entries(p.log)) {
    if (!isDayKey(d) || !isObj(l) || !['newWords', 'reviews', 'minutes', 'speaking'].every((k) => isNum(l[k]))) { errs.push(`bad log entry ${d}`); break; }
  }
  for (const k of ['grammarRead', 'scriptLessonsDone', 'speaking'] as const) if (!isObj(p[k])) errs.push(`bad ${k}`);
  if (typeof p.scriptsSkipped !== 'boolean') errs.push('bad scriptsSkipped');
  if (!Array.isArray(p.favourites) || !p.favourites.every((f) => typeof f === 'string')) errs.push('bad favourites');
  return errs;
}

export function sanitizeSettings(s: unknown): Settings {
  const o = isObj(s) ? s : {};
  return {
    newPerDay: clampNewPerDay(isNum(o.newPerDay) ? o.newPerDay : DEFAULT_SETTINGS.newPerDay),
    maxReviewsPerDay: isNum(o.maxReviewsPerDay) ? Math.min(9999, Math.max(10, Math.round(o.maxReviewsPerDay))) : DEFAULT_SETTINGS.maxReviewsPerDay,
    direction: ['forward', 'reverse', 'mixed'].includes(o.direction as string) ? (o.direction as CardDirection) : DEFAULT_SETTINGS.direction,
    showRoman: typeof o.showRoman === 'boolean' ? o.showRoman : DEFAULT_SETTINGS.showRoman,
    speechRate: isNum(o.speechRate) ? Math.min(1.5, Math.max(0.5, o.speechRate)) : DEFAULT_SETTINGS.speechRate,
  };
}

// ---------- backup ----------

export interface Backup {
  app: 'lingo';
  backupVersion: 1;
  exportedAt: string;
  settings: Settings;
  current: string | null;
  progress: Record<string, LanguageProgress>;
}

export function makeBackup(settings: Settings, current: string | null, progress: Record<string, LanguageProgress>, now = new Date()): Backup {
  return { app: 'lingo', backupVersion: 1, exportedAt: now.toISOString(), settings, current, progress };
}

export type ParseResult = { ok: true; backup: Backup } | { ok: false; error: string };

/** Parse + validate an uploaded backup file's text. */
export function parseBackup(text: string): ParseResult {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { ok: false, error: 'File is not valid JSON.' }; }
  if (!isObj(data) || data.app !== 'lingo') return { ok: false, error: 'This is not a Lingo backup file.' };
  if (data.backupVersion !== 1) return { ok: false, error: `Unsupported backup version: ${String(data.backupVersion)}` };
  if (!isObj(data.progress)) return { ok: false, error: 'Backup has no progress section.' };
  for (const [lang, p] of Object.entries(data.progress)) {
    const errs = validateProgress(p, lang);
    if (errs.length) return { ok: false, error: `Progress for "${lang}" is invalid: ${errs.join('; ')}` };
  }
  if (data.current !== null && typeof data.current !== 'string') return { ok: false, error: 'Invalid current language.' };
  return {
    ok: true,
    backup: {
      app: 'lingo', backupVersion: 1, exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
      settings: sanitizeSettings(data.settings), current: (data.current as string | null) ?? null,
      progress: data.progress as Record<string, LanguageProgress>,
    },
  };
}

// ---------- localStorage ----------

const PREFIX = 'lingo:v1:';
const KEY_SETTINGS = `${PREFIX}settings`;
const KEY_CURRENT = `${PREFIX}current`;
const progressKey = (id: string) => `${PREFIX}progress:${id}`;

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

function readJson(key: string): unknown {
  const raw = storage()?.getItem(key);
  if (!raw) return undefined;
  try { return JSON.parse(raw); } catch { return undefined; }
}

export function loadSettings(): Settings { return sanitizeSettings(readJson(KEY_SETTINGS)); }
export function saveSettings(s: Settings) { storage()?.setItem(KEY_SETTINGS, JSON.stringify(s)); }
export function loadCurrent(): string | null { return storage()?.getItem(KEY_CURRENT) ?? null; }
export function saveCurrent(id: string | null) {
  if (id) storage()?.setItem(KEY_CURRENT, id); else storage()?.removeItem(KEY_CURRENT);
}

export function loadProgress(langId: string): LanguageProgress {
  const p = readJson(progressKey(langId));
  if (p !== undefined && validateProgress(p, langId).length === 0) {
    return { ...emptyProgress(langId), ...(p as LanguageProgress) };
  }
  return emptyProgress(langId);
}
export function saveProgress(p: LanguageProgress) { storage()?.setItem(progressKey(p.langId), JSON.stringify(p)); }

/** Every language that has stored progress. */
export function loadAllProgress(): Record<string, LanguageProgress> {
  const s = storage();
  const out: Record<string, LanguageProgress> = {};
  if (!s) return out;
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k?.startsWith(`${PREFIX}progress:`)) {
      const id = k.slice(`${PREFIX}progress:`.length);
      out[id] = loadProgress(id);
    }
  }
  return out;
}

export function restoreBackup(b: Backup) {
  resetAll();
  saveSettings(b.settings);
  saveCurrent(b.current);
  for (const p of Object.values(b.progress)) saveProgress(p);
}

export function resetLanguage(langId: string) { storage()?.removeItem(progressKey(langId)); }

export function resetAll() {
  const s = storage();
  if (!s) return;
  const keys: string[] = [];
  for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k?.startsWith(PREFIX)) keys.push(k); }
  keys.forEach((k) => s.removeItem(k));
}
