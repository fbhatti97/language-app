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
  scriptsFirst: boolean;
  version: string;
  updated: string;
  files: { words: string; grammar: string; resources: string; speaking: string; scripts?: string };
  sources: PackSource[];
  notes?: string;
}

export interface Example { text: string; translation: string; roman?: string }

export interface Word {
  id: string;
  order: number;
  word: string;
  gloss: string;
  pos: string;
  roman?: string;
  freqRank?: number | null;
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

export interface SpeakingPrompt { id: string; prompt: string; target: string; roman?: string; requires: string[] }

export interface ScriptItem {
  symbol: string;
  roman: string;
  hint?: string;
  example?: { text: string; roman?: string; gloss?: string };
}
export interface ScriptLesson { id: string; title: string; explanation: string; items: ScriptItem[] }
export interface WritingScript { id: string; name: string; required: boolean; intro: string; lessons: ScriptLesson[] }
export interface ScriptsFile { scripts: WritingScript[] }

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
  counts: { words: number; grammar: number; resources: number; speaking: number; scripts: number; scriptLessons: number };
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
}
