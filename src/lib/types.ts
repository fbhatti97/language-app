// TypeScript mirror of the pack schema (validated at build time by
// scripts/pack-schema.mjs). See README "Pack schema".

export type ResourceType = 'youtube' | 'podcast' | 'course';
export type Level = 'superbeginner' | 'beginner' | 'intermediate' | 'advanced';
export const LEVELS: Level[] = ['superbeginner', 'beginner', 'intermediate', 'advanced'];

export interface PackSource { name: string; url: string | null; license: string; usedFor: string }

export interface PackManifest {
  id: string;
  name: string;
  nativeName: string;
  flag: string;
  speechLang: string;
  altSpeechLangs?: string[];
  direction: 'ltr' | 'rtl';
  hasRomanization: boolean;
  romanizationName?: string;
  /** Label for the reading line, e.g. "Kana reading". */
  readingName?: string;
  scriptsFirst: boolean;
  version: string;
  updated: string;
  files: { words: string; grammar: string; resources: string; speaking: string; scripts?: string; tips?: string; credits?: string };
  sources: PackSource[];
  notes?: string;
}

export type AudioKind = 'native' | 'tts';

/** A recorded/synthesised audio file shipped with the pack. */
export interface AudioRef {
  /** Relative to the pack folder, e.g. "audio/w/ab12cd34ef.mp3". */
  src: string;
  kind: AudioKind;
  /** Id of an entry in credits.json. */
  credit: string;
  /** URL of the original file page (e.g. on Wikimedia Commons). */
  source?: string;
}

/** Japanese-style pitch accent. `pattern` has one H/L per mora plus one for a following particle. */
export interface Pitch { downstep: number; moras: string[]; pattern: string; label: string }

export interface Example { text: string; translation: string; roman?: string; reading?: string; audio?: AudioRef }

export interface Word {
  id: string;
  order: number;
  word: string;
  gloss: string;
  pos: string;
  roman?: string;
  /** Kana etc.; shown as ruby when it differs from `word`. */
  reading?: string;
  freqRank?: number | null;
  audio?: AudioRef;
  pitch?: Pitch;
  example: Example;
}

export interface GrammarPoint {
  id: string;
  order: number;
  title: string;
  summary: string;
  explanation: string;
  pattern: string;
  examples: Example[];
}

export interface Resource {
  id: string;
  title: string;
  type: ResourceType;
  level: Level;
  description: string;
  links: { label: string; url: string }[];
  verified?: string | boolean;
}

export interface SpeakingPrompt {
  id: string;
  prompt: string;
  target: string;
  roman?: string;
  reading?: string;
  audio?: AudioRef;
  requires: string[];
}

export interface ScriptItem {
  symbol: string;
  roman: string;
  hint?: string;
  audio?: AudioRef;
  example?: { text: string; roman?: string; gloss?: string; reading?: string; audio?: AudioRef };
}
export interface ScriptLesson { id: string; title: string; explanation: string; items: ScriptItem[] }
export interface WritingScript { id: string; name: string; required: boolean; intro: string; lessons: ScriptLesson[] }
export interface ScriptsFile { scripts: WritingScript[] }

export type TipStep = 'scripts' | 'frequency' | 'context' | 'activate' | 'general';
export const TIP_STEPS: TipStep[] = ['scripts', 'frequency', 'context', 'activate', 'general'];
export interface Tip { id: string; step: TipStep; title: string; body: string }

export type CreditKind = 'native' | 'tts' | 'data';
export interface Credit {
  id: string;
  kind: CreditKind;
  title: string;
  author: string;
  license: string;
  licenseUrl?: string | null;
  url?: string | null;
  note?: string;
  count?: number;
}

/** One entry of packs/index.json (written by scripts/gen-pack-index.mjs). */
export interface PackIndexEntry {
  id: string;
  name: string;
  nativeName: string;
  flag: string;
  speechLang: string;
  direction: 'ltr' | 'rtl';
  hasRomanization: boolean;
  scriptsFirst: boolean;
  version: string;
  updated: string;
  counts: { words: number; grammar: number; resources: number; speaking: number; scripts: number; scriptLessons: number; tips: number };
  /** Unique audio files by kind, total files and their total size in bytes. */
  audio: { native: number; tts: number; files: number; bytes: number };
  hasAudio: boolean;
  /** JSON files only (precached by the service worker); audio is never listed here. */
  files: string[];
}
export interface PackIndex { generated: string; packs: PackIndexEntry[] }

/** A fully loaded pack. */
export interface Pack {
  manifest: PackManifest;
  words: Word[]; // sorted by order
  grammar: GrammarPoint[]; // sorted by order
  resources: Resource[];
  speaking: SpeakingPrompt[];
  scripts: WritingScript[];
  tips: Tip[];
  credits: Credit[];
}
