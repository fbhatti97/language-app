// Vite plugin: after the bundle is written, list every file in dist/ (app
// shell, icons, manifest and ALL pack files copied from public/packs) as
// relative URLs and write dist/sw.js from scripts/sw-template.js.
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), 'sw-template.js');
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

export function buildServiceWorker(outDir) {
  const files = listFiles(outDir).filter((f) => !SKIP.has(f) && !f.endsWith('.map'));
  const hash = createHash('sha256');
  for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)));
  const version = hash.digest('hex').slice(0, 12);
  const precache = ['./', ...files];
  const sw = readFileSync(TEMPLATE, 'utf8')
    .replace('__VERSION__', version)
    .replace('__PRECACHE__', JSON.stringify(precache, null, 2));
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
