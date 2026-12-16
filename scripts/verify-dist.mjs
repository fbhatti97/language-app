// Post-build checks: the SW precache list must contain RELATIVE URLs only and
// must include the shell + every pack file listed in packs/index.json; the
// built index.html must not reference absolute /assets paths.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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

const html = readFileSync(join(DIST, 'index.html'), 'utf8');
if (/(src|href)="\/(?!\/)/.test(html)) fail('index.html contains absolute (/...) asset URLs');

console.log(`✔ verify-dist: ${precache.length} precached URLs, all relative; ${index.packs.length} packs (${index.packs.map((p) => p.id).join(', ')}) fully precached`);
