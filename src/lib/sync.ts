// Pure, local-first sync model. The whole progress blob (all languages +
// settings) is one JSON document; two copies are combined with `mergeData`,
// which never drops progress from either side:
//
//   cards            newest updatedAt wins (tie: more reps, then more lapses, then a stable order)
//   studyDays        union (streaks are recomputed from it)
//   startedOn        earliest
//   log (per day)    max per counter
//   favourites, grammarRead, scriptLessonsDone, scriptsSkipped
//                    union, except when one side has a *newer* explicit edit
//                    (unfavourite / mark unread) recorded in `edits`
//   speaking         newest `at` (then later day, then better grade)
//   settings         whichever side changed settings most recently (settingsUpdatedAt)
//
// mergeData(x, x) deep-equals x and mergeData(a, b) deep-equals mergeData(b, a)
// (except the settings tie-break, which prefers the first argument).

import type { CardState } from './srs';
import {
  migrateProgress, sanitizeSettings, validateProgress, type DayLog, type LanguageProgress, type Settings, type SpeakRecord,
} from './progress';
import type { DayKey } from './dates';

export interface SyncData {
  format: 'lingo-sync';
  version: 1;
  settings: Settings;
  settingsUpdatedAt: number;
  progress: Record<string, LanguageProgress>;
}

export function makeSyncData(settings: Settings, settingsUpdatedAt: number, progress: Record<string, LanguageProgress>): SyncData {
  return { format: 'lingo-sync', version: 1, settings, settingsUpdatedAt, progress };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Parse a remote blob. Unknown/empty input → null (nothing remote yet).
 * Invalid languages are skipped (reported in `problems`) rather than
 * failing the whole sync, so one bad entry can never wipe local progress.
 */
export function parseSyncData(raw: unknown): { data: SyncData | null; problems: string[] } {
  if (!isObj(raw) || raw.format !== 'lingo-sync') return { data: null, problems: [] };
  const problems: string[] = [];
  const progress: Record<string, LanguageProgress> = {};
  if (isObj(raw.progress)) {
    for (const [lang, p] of Object.entries(raw.progress)) {
      const errs = validateProgress(p, lang);
      if (errs.length) problems.push(`${lang}: ${errs.join('; ')}`);
      else progress[lang] = migrateProgress(p as LanguageProgress);
    }
  }
  const at = typeof raw.settingsUpdatedAt === 'number' && Number.isFinite(raw.settingsUpdatedAt) ? raw.settingsUpdatedAt : 0;
  return { data: makeSyncData(sanitizeSettings(raw.settings), at, progress), problems };
}

// ---------- merge ----------

/** Deterministic JSON (sorted keys) for comparisons and tie-breaks. */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (isObj(v)) {
    return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

export const sameData = (a: unknown, b: unknown) => stableStringify(a) === stableStringify(b);

function pickCard(a: CardState, b: CardState): CardState {
  const ta = a.updatedAt ?? 0;
  const tb = b.updatedAt ?? 0;
  if (ta !== tb) return ta > tb ? a : b;
  if (a.reps !== b.reps) return a.reps > b.reps ? a : b;
  if (a.lapses !== b.lapses) return a.lapses > b.lapses ? a : b;
  return stableStringify(a) >= stableStringify(b) ? a : b;
}

const minDay = (a: DayKey, b: DayKey) => (a <= b ? a : b);

/**
 * Presence of `key` after merging two sides: the side with the newer edit
 * decides; without a decisive edit, union.
 */
function present(inA: boolean, inB: boolean, editA = 0, editB = 0): boolean {
  if (editA > editB) return inA;
  if (editB > editA) return inB;
  return inA || inB;
}

function mergeDayRecord(
  a: Record<string, DayKey>, b: Record<string, DayKey>, prefix: string, ea: Record<string, number>, eb: Record<string, number>,
): Record<string, DayKey> {
  const out: Record<string, DayKey> = {};
  for (const id of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const k = `${prefix}:${id}`;
    if (!present(id in a, id in b, ea[k], eb[k])) continue;
    out[id] = id in a && id in b ? minDay(a[id], b[id]) : (a[id] ?? b[id]);
  }
  return out;
}

const GRADE_RANK: Record<string, number> = { missed: 0, close: 1, nailed: 2 };

function pickSpeak(a: SpeakRecord, b: SpeakRecord): SpeakRecord {
  const ta = a.at ?? 0;
  const tb = b.at ?? 0;
  if (ta !== tb) return ta > tb ? a : b;
  if (a.day !== b.day) return a.day > b.day ? a : b;
  return (GRADE_RANK[a.grade] ?? 0) >= (GRADE_RANK[b.grade] ?? 0) ? a : b;
}

function mergeLog(a: Record<DayKey, DayLog>, b: Record<DayKey, DayLog>): Record<DayKey, DayLog> {
  const out: Record<DayKey, DayLog> = {};
  for (const day of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const x = a[day];
    const y = b[day];
    if (!x || !y) { out[day] = { ...(x ?? y) }; continue; }
    out[day] = {
      newWords: Math.max(x.newWords, y.newWords),
      reviews: Math.max(x.reviews, y.reviews),
      minutes: Math.max(x.minutes, y.minutes),
      speaking: Math.max(x.speaking, y.speaking),
    };
  }
  return out;
}

function mergeEdits(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) out[k] = Math.max(a[k] ?? 0, b[k] ?? 0);
  return out;
}

export function mergeProgress(localRaw: LanguageProgress, remoteRaw: LanguageProgress): LanguageProgress {
  const a = migrateProgress(localRaw);
  const b = migrateProgress(remoteRaw);
  const ea = a.edits;
  const eb = b.edits;

  const cards: Record<string, CardState> = {};
  for (const id of [...new Set([...Object.keys(a.cards), ...Object.keys(b.cards)])].sort()) {
    const x = a.cards[id];
    const y = b.cards[id];
    cards[id] = x && y ? pickCard(x, y) : (x ?? y);
  }

  const studyDays = [...new Set([...a.studyDays, ...b.studyDays])].sort();
  const starts = [a.startedOn, b.startedOn, studyDays[0]].filter((d): d is DayKey => !!d);
  const startedOn = starts.length ? starts.reduce(minDay) : null;

  // Favourites: sorted so the merge is order-independent (order carries no meaning).
  const favourites = [...new Set([...a.favourites, ...b.favourites])]
    .filter((id) => present(a.favourites.includes(id), b.favourites.includes(id), ea[`fav:${id}`], eb[`fav:${id}`]))
    .sort();

  const speaking: Record<string, SpeakRecord> = {};
  for (const id of [...new Set([...Object.keys(a.speaking), ...Object.keys(b.speaking)])].sort()) {
    const x = a.speaking[id];
    const y = b.speaking[id];
    speaking[id] = x && y ? pickSpeak(x, y) : (x ?? y);
  }

  return {
    version: 2,
    langId: a.langId,
    startedOn,
    studyDays,
    cards,
    log: mergeLog(a.log, b.log),
    grammarRead: mergeDayRecord(a.grammarRead, b.grammarRead, 'grammar', ea, eb),
    scriptLessonsDone: mergeDayRecord(a.scriptLessonsDone, b.scriptLessonsDone, 'script', ea, eb),
    scriptsSkipped: present(a.scriptsSkipped, b.scriptsSkipped, ea.scriptsSkipped, eb.scriptsSkipped),
    favourites,
    speaking,
    edits: mergeEdits(ea, eb),
  };
}

/** Merge two whole sync documents. Either may be null (nothing stored yet). */
export function mergeData(local: SyncData, remote: SyncData | null): SyncData {
  if (!remote) return { ...local, progress: Object.fromEntries(Object.entries(local.progress).map(([k, p]) => [k, mergeProgress(p, p)])) };
  const progress: Record<string, LanguageProgress> = {};
  for (const lang of [...new Set([...Object.keys(local.progress), ...Object.keys(remote.progress)])].sort()) {
    const x = local.progress[lang];
    const y = remote.progress[lang];
    progress[lang] = mergeProgress(x ?? y, y ?? x);
  }
  const useRemoteSettings = remote.settingsUpdatedAt > local.settingsUpdatedAt;
  return makeSyncData(
    useRemoteSettings ? remote.settings : local.settings,
    Math.max(local.settingsUpdatedAt, remote.settingsUpdatedAt),
    progress,
  );
}

// ---------- local change stamping ----------

/**
 * Stamp the timestamps the merge needs after a local edit `prev → next`:
 * changed cards get `updatedAt = now`, changed speaking records `at = now`,
 * and every add/remove of a favourite, read grammar point, script lesson or
 * the scripts-skipped flag is recorded in `edits`.
 */
export function touch(prev: LanguageProgress, next: LanguageProgress, now: number): LanguageProgress {
  if (prev === next) return next;
  let cards = next.cards;
  if (next.cards !== prev.cards) {
    cards = { ...next.cards };
    for (const [id, c] of Object.entries(next.cards)) if (c !== prev.cards[id]) cards[id] = { ...c, updatedAt: now };
  }
  let speaking = next.speaking;
  if (next.speaking !== prev.speaking) {
    speaking = { ...next.speaking };
    for (const [id, s] of Object.entries(next.speaking)) if (s !== prev.speaking[id]) speaking[id] = { ...s, at: now };
  }
  const edits = { ...(next.edits ?? {}) };
  const diffKeys = (x: Iterable<string>, y: Iterable<string>, prefix: string) => {
    const sx = new Set(x);
    const sy = new Set(y);
    for (const id of sx) if (!sy.has(id)) edits[`${prefix}:${id}`] = now;
    for (const id of sy) if (!sx.has(id)) edits[`${prefix}:${id}`] = now;
  };
  diffKeys(prev.favourites, next.favourites, 'fav');
  diffKeys(Object.keys(prev.grammarRead), Object.keys(next.grammarRead), 'grammar');
  diffKeys(Object.keys(prev.scriptLessonsDone), Object.keys(next.scriptLessonsDone), 'script');
  if (prev.scriptsSkipped !== next.scriptsSkipped) edits.scriptsSkipped = now;
  return { ...next, cards, speaking, edits };
}
