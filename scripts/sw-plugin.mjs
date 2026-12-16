// Vite plugin: after the bundle is written, list every file in dist/ (app
// shell, icons, manifest and all pack JSON copied from public/packs) as
// relative URLs and write dist/sw.js from scripts/sw-template.js.
//
// Pack audio (packs/<id>/audio/**) is excluded from the precache list AND from
// the version hash: it is cached on demand in its own long-lived cache
// ('lingo-audio-v1'), so it must not force a re-install. Audio changes still
// produce a new version because the words/grammar/speaking JSON that reference
// the (content-hashed) audio file names is part of the hash.
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { isAudioPath } from './sw-audio.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = join(HERE, 'sw-template.js');
const AUDIO_HELPERS = join(HERE, 'sw-audio.mjs');
// .nojekyll is a GitHub Pages marker, not an app file.
const SKIP = new Set(['sw.js', '.nojekyll']);

export function listFiles(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full, base));
    else out.push(relative(base, full).split(sep).join('/'));
  }
  return out;
}

/** Files to precache (relative to dist/): everything except sw.js, maps, markers and pack audio. */
export function precacheFiles(outDir) {
  return listFiles(outDir).filter((f) => !SKIP.has(f) && !f.endsWith('.map') && !isAudioPath(f));
}

/** sw-audio.mjs as a classic-script snippet (no `export`). */
export function audioHelpersSource() {
  return readFileSync(AUDIO_HELPERS, 'utf8').replace(/^export\s+/gm, '');
}

export function buildServiceWorker(outDir) {
  const files = precacheFiles(outDir);
  const hash = createHash('sha256');
  for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)));
  const version = hash.digest('hex').slice(0, 12);
  const precache = ['./', ...files];
  const sw = readFileSync(TEMPLATE, 'utf8')
    .replace('__VERSION__', version)
    .replace('__PRECACHE__', () => JSON.stringify(precache, null, 2))
    .replace('__AUDIO_HELPERS__', () => audioHelpersSource());
  writeFileSync(join(outDir, 'sw.js'), sw);
  return { version, precache };
}

export function swPrecachePlugin() {
  let outDir = 'dist';
  return {
    name: 'lingo-sw-precache',
    apply: 'build',
    configResolved(config) { outDir = join(config.root, config.build.outDir); },
    closeBundle() {
      const { precache, version } = buildServiceWorker(outDir);
      console.log(`[lingo-sw] sw.js ${version}: ${precache.length} precached URLs`);
    },
  };
}
