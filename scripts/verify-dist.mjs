// Post-build checks: the SW precache list must contain RELATIVE URLs only and
// must include the shell + every pack file listed in packs/index.json; the
// built index.html must not reference absolute /assets paths.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCloudConfig } from './config-check.mjs';
import { isAudioPath, AUDIO_CACHE } from './sw-audio.mjs';

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const fail = (msg) => { console.error(`✖ verify-dist: ${msg}`); process.exit(1); };

const sw = readFileSync(join(DIST, 'sw.js'), 'utf8');
const m = sw.match(/const PRECACHE = (\[[\s\S]*?\]);/);
if (!m) fail('could not find PRECACHE in sw.js');
const precache = JSON.parse(m[1]);
const bad = precache.filter((u) => u.startsWith('/') || /^[a-z]+:/i.test(u) || u.includes('..'));
if (bad.length) fail(`non-relative precache URLs: ${bad.join(', ')}`);

const missingOnDisk = precache.filter((u) => u !== './' && !existsSync(join(DIST, u)));
if (missingOnDisk.length) fail(`precached files missing from dist: ${missingOnDisk.join(', ')}`);

const required = ['./', 'index.html', 'manifest.webmanifest', 'packs/index.json', 'icons/icon-192.png', 'icons/icon-512.png'];
const index = JSON.parse(readFileSync(join(DIST, 'packs', 'index.json'), 'utf8'));
for (const p of index.packs) for (const f of p.files) required.push(`packs/${p.id}/${f}`);
const missing = required.filter((u) => !precache.includes(u));
if (missing.length) fail(`precache is missing: ${missing.join(', ')}`);
if (!precache.some((u) => /^assets\/.*\.js$/.test(u))) fail('precache has no JS bundle');

// Audio is cached on demand, never precached; the copied files must exist in dist.
const precachedAudio = precache.filter((u) => isAudioPath(u) || /\.(mp3|ogg|m4a|wav)$/i.test(u));
if (precachedAudio.length) fail(`audio must not be precached: ${precachedAudio.slice(0, 5).join(', ')}${precachedAudio.length > 5 ? ` (+${precachedAudio.length - 5} more)` : ''}`);
if (!sw.includes(`'${AUDIO_CACHE}'`)) fail(`sw.js does not define the ${AUDIO_CACHE} cache`);
if (/__[A-Z_]+__/.test(sw)) fail('sw.js still contains template placeholders');
let audioFiles = 0;
for (const p of index.packs) {
  if (!p.audio || !p.audio.files) continue;
  const dir = join(DIST, 'packs', p.id, 'audio');
  if (!existsSync(dir)) fail(`pack ${p.id} has ${p.audio.files} audio files but dist/packs/${p.id}/audio is missing`);
  audioFiles += p.audio.files;
}

// Cloud-sync config: present, precached (offline boot), and never a secret key.
const ROOT = resolve(DIST, '..');
for (const file of [join(ROOT, 'public', 'config.json'), join(DIST, 'config.json')]) {
  if (!existsSync(file)) fail(`${file} is missing`);
  let cfg;
  try { cfg = JSON.parse(readFileSync(file, 'utf8')); } catch { fail(`${file} is not valid JSON`); }
  const problems = checkCloudConfig(cfg);
  if (problems.length) fail(`${file}: ${problems.join('; ')}`);
}
if (!precache.includes('config.json')) fail('precache is missing config.json');
if (!existsSync(join(DIST, '.nojekyll'))) fail('dist/.nojekyll is missing (GitHub Pages)');
const manifest = JSON.parse(readFileSync(join(DIST, 'manifest.webmanifest'), 'utf8'));
if (manifest.start_url !== './' || manifest.scope !== './') fail('manifest start_url/scope must be "./" (GitHub Pages subpath)');
const absIcons = manifest.icons.filter((i) => i.src.startsWith('/') || /^[a-z]+:/i.test(i.src) || !existsSync(join(DIST, i.src)));
if (absIcons.length) fail(`manifest icons must be relative and exist: ${absIcons.map((i) => i.src).join(', ')}`);

const html = readFileSync(join(DIST, 'index.html'), 'utf8');
if (/(src|href)="\/(?!\/)/.test(html)) fail('index.html contains absolute (/...) asset URLs');

console.log(`✔ verify-dist: ${precache.length} precached URLs, all relative; ${index.packs.length} packs (${index.packs.map((p) => p.id).join(', ')}) fully precached; ${audioFiles} audio files cached on demand (not precached)`);
