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
} from './pack-schema.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_PACKS_DIR = join(ROOT, 'packs');
export const DEFAULT_OUT_DIR = join(ROOT, 'public', 'packs');

function readJson(path, errors, label) {
  if (!existsSync(path)) { errors.push(`${label}: file not found`); return undefined; }
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (e) { errors.push(`${label}: invalid JSON (${e.message})`); return undefined; }
}

/** Validate one pack folder. Returns { entry, files, errors }. */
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
  if (words !== undefined) errors.push(...validateWords(words, { hasRomanization, file: f.words }));
  if (grammar !== undefined) errors.push(...validateGrammar(grammar, { hasRomanization, file: f.grammar }));
  if (resources !== undefined) errors.push(...validateResources(resources, { file: f.resources }));
  if (speaking !== undefined && Array.isArray(words))
    errors.push(...validateSpeaking(speaking, new Set(words.map((w) => w && w.id)), { file: f.speaking }));
  if (scripts !== undefined) errors.push(...validateScripts(scripts, { file: f.scripts }));
  if (errors.length) return { errors };

  const scriptList = scripts ? scripts.scripts : [];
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
    },
    // Relative to packs/<id>/ — lets the service worker / app know every file.
    files: ['pack.json', ...Object.values(f)],
  };
  return { entry, errors };
}

/**
 * Scan a packs directory. Returns { index, errors } where errors is { [folder]: string[] }.
 * @param {string} [packsDir]
 * @returns {{ index: { generated: string, packs: any[] }, errors: Record<string, string[]> }}
 */
export function scanPacks(packsDir = DEFAULT_PACKS_DIR) {
  /** @type {any[]} */
  const packs = [];
  /** @type {Record<string, string[]>} */
  const errors = {};
  if (!existsSync(packsDir)) return { index: { generated: new Date().toISOString(), packs }, errors: { '.': [`packs directory not found: ${packsDir}`] } };
  const folders = readdirSync(packsDir)
    .filter((n) => !n.startsWith('_') && !n.startsWith('.'))
    .filter((n) => statSync(join(packsDir, n)).isDirectory())
    .sort();
  for (const name of folders) {
    const res = validatePack(join(packsDir, name), name);
    if (res.errors.length) errors[name] = res.errors;
    else packs.push(res.entry);
  }
  if (folders.length === 0) errors['.'] = ['no language packs found'];
  packs.sort((a, b) => a.name.localeCompare(b.name));
  return { index: { generated: new Date().toISOString(), packs }, errors };
}

export function formatErrors(errors) {
  return Object.entries(errors)
    .map(([pack, list]) => `  pack "${pack}":\n${list.map((e) => `    - ${e}`).join('\n')}`)
    .join('\n');
}

/** Validate, then copy valid packs + write index.json into outDir. Throws on any error. */
export function generate({ packsDir = DEFAULT_PACKS_DIR, outDir = DEFAULT_OUT_DIR } = {}) {
  const { index, errors } = scanPacks(packsDir);
  if (Object.keys(errors).length) {
    throw new Error(`Language pack validation failed:\n${formatErrors(errors)}`);
  }
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const p of index.packs) {
    mkdirSync(join(outDir, p.id), { recursive: true });
    for (const file of p.files) copyFileSync(join(packsDir, p.id, file), join(outDir, p.id, file));
  }
  writeFileSync(join(outDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  return index;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const index = generate();
    console.log(`packs/index.json: ${index.packs.map((p) => `${p.id} (${p.counts.words} words)`).join(', ')}`);
  } catch (e) {
    console.error(`\n✖ ${e.message}\n`);
    process.exit(1);
  }
}
