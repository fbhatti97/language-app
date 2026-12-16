// Scans packs/<id>/ folders, validates every pack, copies valid packs to
// public/packs/<id>/ and writes public/packs/index.json. The app discovers
// languages ONLY from that index, so adding a folder + rebuilding is all it
// takes to add a language. Folders starting with "_" or "." (e.g. _template)
// are skipped. Any validation error fails the run (and therefore the build).
import { readdirSync, readFileSync, existsSync, mkdirSync, rmSync, copyFileSync, writeFileSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  validateManifest, validateWords, validateGrammar, validateResources, validateSpeaking, validateScripts,
  validateTips, validateCredits,
} from './pack-schema.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_PACKS_DIR = join(ROOT, 'packs');
export const DEFAULT_OUT_DIR = join(ROOT, 'public', 'packs');

function readJson(path, errors, label) {
  if (!existsSync(path)) { errors.push(`${label}: file not found`); return undefined; }
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (e) { errors.push(`${label}: invalid JSON (${e.message})`); return undefined; }
}

/**
 * Validate one pack folder. Returns { entry, audioFiles, errors }.
 * `audioFiles` lists every referenced audio file (relative to the pack folder,
 * unique, sorted). They're copied next to the JSON but are NOT part of
 * `entry.files` (that list is precached by the service worker; audio isn't).
 */
export function validatePack(dir, folderName) {
  const errors = [];
  const manifest = readJson(join(dir, 'pack.json'), errors, 'pack.json');
  if (!manifest) return { errors };
  errors.push(...validateManifest(manifest, folderName));
  if (errors.length) return { errors };
  const f = manifest.files;
  const hasRomanization = manifest.hasRomanization;
  const words = readJson(join(dir, f.words), errors, f.words);
  const grammar = readJson(join(dir, f.grammar), errors, f.grammar);
  const resources = readJson(join(dir, f.resources), errors, f.resources);
  const speaking = readJson(join(dir, f.speaking), errors, f.speaking);
  const scripts = f.scripts ? readJson(join(dir, f.scripts), errors, f.scripts) : undefined;
  const tips = f.tips ? readJson(join(dir, f.tips), errors, f.tips) : undefined;
  const credits = f.credits ? readJson(join(dir, f.credits), errors, f.credits) : undefined;

  if (credits !== undefined) errors.push(...validateCredits(credits, { file: f.credits }));
  if (tips !== undefined) errors.push(...validateTips(tips, { file: f.tips }));
  // Without a credits file every audio ref is reported below ("credits.json is required").
  const creditIds = new Set(Array.isArray(credits) ? credits.filter((x) => x && typeof x === 'object').map((x) => x.id) : []);
  /** @type {{ src: string, kind: string, at: string }[]} */
  const audioRefs = [];
  const ctx = { creditIds: f.credits ? creditIds : undefined, audioRefs };
  if (words !== undefined) errors.push(...validateWords(words, { hasRomanization, file: f.words, ...ctx }));
  if (grammar !== undefined) errors.push(...validateGrammar(grammar, { hasRomanization, file: f.grammar, ...ctx }));
  if (resources !== undefined) errors.push(...validateResources(resources, { file: f.resources }));
  if (speaking !== undefined && Array.isArray(words))
    errors.push(...validateSpeaking(speaking, new Set(words.map((w) => w && w.id)), { file: f.speaking, ...ctx }));
  if (scripts !== undefined) errors.push(...validateScripts(scripts, { file: f.scripts, ...ctx }));

  // Audio: credits.json is required, every referenced file must exist.
  if (audioRefs.length && !f.credits)
    errors.push(`pack.json .files.credits: is required because the pack has audio (${audioRefs.length} refs, first at ${audioRefs[0].at})`);
  /** @type {Map<string, { kind: string, bytes: number }>} */
  const audio = new Map();
  const missing = new Set();
  for (const ref of audioRefs) {
    if (audio.has(ref.src) || missing.has(ref.src)) continue;
    const full = join(dir, ref.src);
    let st = null;
    try { st = statSync(full); } catch { /* missing */ }
    if (!st || !st.isFile()) { missing.add(ref.src); errors.push(`${ref.at}.src: audio file "${ref.src}" not found in the pack folder`); continue; }
    audio.set(ref.src, { kind: ref.kind, bytes: st.size });
  }
  if (errors.length) return { errors };

  const scriptList = scripts ? scripts.scripts : [];
  const audioFiles = [...audio.keys()].sort();
  const audioStats = { native: 0, tts: 0, files: audioFiles.length, bytes: 0 };
  for (const { kind, bytes } of audio.values()) {
    if (kind === 'native' || kind === 'tts') audioStats[kind] += 1;
    audioStats.bytes += bytes;
  }
  const entry = {
    id: manifest.id,
    name: manifest.name,
    nativeName: manifest.nativeName,
    flag: manifest.flag,
    speechLang: manifest.speechLang,
    direction: manifest.direction,
    hasRomanization: manifest.hasRomanization,
    scriptsFirst: manifest.scriptsFirst,
    version: manifest.version,
    updated: manifest.updated,
    counts: {
      words: words.length,
      grammar: grammar.length,
      resources: resources.length,
      speaking: speaking.length,
      scripts: scriptList.length,
      scriptLessons: scriptList.reduce((n, s) => n + s.lessons.length, 0),
      tips: Array.isArray(tips) ? tips.length : 0,
    },
    // Unique audio files by kind (native/tts), total files and their total size in bytes.
    audio: audioStats,
    hasAudio: audioFiles.length > 0,
    // JSON files only, relative to packs/<id>/. The service worker precaches
    // exactly these; audio is cached on demand (see scripts/sw-template.js).
    files: ['pack.json', ...Object.values(f)],
  };
  return { entry, audioFiles, errors };
}

/**
 * Scan a packs directory. Returns { index, errors } where errors is { [folder]: string[] }.
 * @param {string} [packsDir]
 * `audioFiles` maps pack id → referenced audio files (relative to the pack folder).
 * @returns {{ index: { generated: string, packs: any[] }, errors: Record<string, string[]>, audioFiles: Record<string, string[]> }}
 */
export function scanPacks(packsDir = DEFAULT_PACKS_DIR) {
  /** @type {any[]} */
  const packs = [];
  /** @type {Record<string, string[]>} */
  const audioFiles = {};
  /** @type {Record<string, string[]>} */
  const errors = {};
  if (!existsSync(packsDir)) return { index: { generated: new Date().toISOString(), packs }, errors: { '.': [`packs directory not found: ${packsDir}`] }, audioFiles };
  const folders = readdirSync(packsDir)
    .filter((n) => !n.startsWith('_') && !n.startsWith('.'))
    .filter((n) => statSync(join(packsDir, n)).isDirectory())
    .sort();
  for (const name of folders) {
    const res = validatePack(join(packsDir, name), name);
    if (res.errors.length) errors[name] = res.errors;
    else { packs.push(res.entry); audioFiles[res.entry.id] = res.audioFiles; }
  }
  if (folders.length === 0) errors['.'] = ['no language packs found'];
  packs.sort((a, b) => a.name.localeCompare(b.name));
  return { index: { generated: new Date().toISOString(), packs }, errors, audioFiles };
}

export function formatErrors(errors) {
  return Object.entries(errors)
    .map(([pack, list]) => `  pack "${pack}":\n${list.map((e) => `    - ${e}`).join('\n')}`)
    .join('\n');
}

/** Validate, then copy valid packs + write index.json into outDir. Throws on any error. */
export function generate({ packsDir = DEFAULT_PACKS_DIR, outDir = DEFAULT_OUT_DIR } = {}) {
  const { index, errors, audioFiles } = scanPacks(packsDir);
  if (Object.keys(errors).length) {
    throw new Error(`Language pack validation failed:\n${formatErrors(errors)}`);
  }
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const p of index.packs) {
    mkdirSync(join(outDir, p.id), { recursive: true });
    for (const file of p.files) copyFileSync(join(packsDir, p.id, file), join(outDir, p.id, file));
    // Only the referenced audio files, not the whole audio/ folder.
    for (const file of audioFiles[p.id] ?? []) {
      mkdirSync(dirname(join(outDir, p.id, file)), { recursive: true });
      copyFileSync(join(packsDir, p.id, file), join(outDir, p.id, file));
    }
  }
  writeFileSync(join(outDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  return index;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const index = generate();
    console.log(`packs/index.json: ${index.packs.map((p) => `${p.id} (${p.counts.words} words${p.hasAudio ? `, ${p.audio.files} audio files, ${(p.audio.bytes / 1048576).toFixed(1)} MB` : ''})`).join(', ')}`);
  } catch (e) {
    console.error(`\n✖ ${e.message}\n`);
    process.exit(1);
  }
}
