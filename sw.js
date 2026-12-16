/* Lingo service worker — generated at build time by scripts/sw-plugin.mjs.
   Every URL below is RELATIVE to this file, so the app works from `/` and
   from a GitHub Pages subpath. Precaches the app shell and all pack JSON.
   Pack audio (packs/<id>/audio/...) is NOT precached: it is cached on demand,
   cache-first, in the separate long-lived AUDIO_CACHE ('lingo-audio-v1'),
   which survives app updates. */
const VERSION = '144e772b813a';
const CACHE = 'lingo-' + VERSION;
const PRECACHE = [
  "./",
  "assets/dist-C8iMVlV6.js",
  "assets/index-BAtD0wvz.css",
  "assets/index-NBvSkz8P.js",
  "assets/supabase-CGSXn_C0.js",
  "config.json",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon.svg",
  "icons/maskable-192.png",
  "icons/maskable-512.png",
  "index.html",
  "manifest.webmanifest",
  "packs/es/credits.json",
  "packs/es/grammar.json",
  "packs/es/pack.json",
  "packs/es/resources.json",
  "packs/es/speaking.json",
  "packs/es/tips.json",
  "packs/es/words.json",
  "packs/index.json",
  "packs/ja/credits.json",
  "packs/ja/grammar.json",
  "packs/ja/pack.json",
  "packs/ja/resources.json",
  "packs/ja/scripts.json",
  "packs/ja/speaking.json",
  "packs/ja/tips.json",
  "packs/ja/words.json",
  "packs/ko/credits.json",
  "packs/ko/grammar.json",
  "packs/ko/pack.json",
  "packs/ko/resources.json",
  "packs/ko/scripts.json",
  "packs/ko/speaking.json",
  "packs/ko/tips.json",
  "packs/ko/words.json",
  "packs/tr/credits.json",
  "packs/tr/grammar.json",
  "packs/tr/pack.json",
  "packs/tr/resources.json",
  "packs/tr/scripts.json",
  "packs/tr/speaking.json",
  "packs/tr/tips.json",
  "packs/tr/words.json"
];

/* ---- audio helpers, inlined from scripts/sw-audio.mjs ---- */
// Audio helpers for the service worker. This file is plain JS with no imports:
// scripts/sw-plugin.mjs inlines it into dist/sw.js (stripping the `export`
// keywords), and the tests import it directly. Keep it dependency-free.

/** Separate, long-lived cache for pack audio. Never deleted on activate. */
const AUDIO_CACHE = 'lingo-audio-v1';

/** "packs/<id>/audio/..." (relative to the app root / SW scope). */
const AUDIO_PATH_RE = /^packs\/[^/]+\/audio\//;

/** True if a path relative to the app root is a pack audio file. */
function isAudioPath(relPath) {
  return AUDIO_PATH_RE.test(relPath.replace(/^\.?\//, ''));
}

/** Only complete (200), ok, same-origin ("basic") responses go into the audio cache. */
function shouldCacheAudio(res) {
  return !!res && res.ok === true && res.status === 200 && res.type === 'basic';
}

/**
 * Parse a single-range `Range` header against a resource of `size` bytes.
 * Returns { start, end } (inclusive), null when there is no usable range
 * (missing, not "bytes", multi-range: serve the whole file), or 'unsatisfiable'.
 */
function parseRange(header, size) {
  if (!header) return null;
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(header);
  if (!m) return null;
  const [, a, b] = m;
  if (a === '' && b === '') return null;
  let start;
  let end;
  if (a === '') {
    // suffix range: last N bytes
    const n = Number(b);
    if (n === 0) return 'unsatisfiable';
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(a);
    end = b === '' ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || start > end) return 'unsatisfiable';
  return { start, end };
}

/**
 * Answer a (possibly ranged) request from a complete cached response.
 * Safari's media element sends `Range: bytes=0-` and insists on a 206.
 */
async function rangeResponse(full, rangeHeader) {
  const blob = await full.blob();
  const size = blob.size;
  const type = full.headers.get('content-type') || blob.type || 'audio/mpeg';
  const r = parseRange(rangeHeader, size);
  if (r === null) {
    return new Response(blob, {
      status: 200,
      headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' },
    });
  }
  if (r === 'unsatisfiable') {
    return new Response(null, { status: 416, statusText: 'Range Not Satisfiable', headers: { 'Content-Range': `bytes */${size}` } });
  }
  const part = blob.slice(r.start, r.end + 1, type);
  return new Response(part, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': type,
      'Content-Length': String(part.size),
      'Content-Range': `bytes ${r.start}-${r.end}/${size}`,
      'Accept-Ranges': 'bytes',
    },
  });
}

/**
 * Cache-first audio fetch. `deps` = { cache, fetch, waitUntil } so this can be
 * unit-tested without a real service worker.
 *  - cached: serve it (sliced to a 206 when the request has a Range header);
 *  - not cached, no Range: fetch, store a complete basic 200 copy, return it;
 *  - not cached, Range: pass the ranged request to the network untouched (never
 *    cache a partial response) and fetch + cache the full file in the background.
 */
async function handleAudioRequest(request, deps) {
  const { cache, fetch: fetchFn, waitUntil } = deps;
  const key = request.url.split('#')[0].split('?')[0];
  const range = request.headers.get('range');
  const hit = await cache.match(key);
  if (hit) return range ? rangeResponse(hit, range) : hit;
  if (!range) {
    const res = await fetchFn(request);
    if (shouldCacheAudio(res)) {
      const copy = res.clone();
      waitUntil(cache.put(key, copy).catch(() => {}));
    }
    return res;
  }
  waitUntil(
    fetchFn(key, { credentials: 'same-origin' })
      .then((full) => (shouldCacheAudio(full) ? cache.put(key, full) : undefined))
      .catch(() => {}),
  );
  return fetchFn(request);
}

/* ---- end audio helpers ---- */

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('lingo-') && k !== CACHE && k !== AUDIO_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // external links (YouTube etc.) go to the network
  if (req.mode === 'navigate') {
    // Hash routing: every navigation is the shell.
    event.respondWith(
      fetch(req).catch(() => caches.match(new URL('index.html', self.registration.scope).href))
    );
    return;
  }
  // Pack audio: cache-first in the long-lived audio cache, Range-aware (Safari).
  const scopePath = new URL(self.registration.scope).pathname;
  if (url.pathname.startsWith(scopePath) && isAudioPath(url.pathname.slice(scopePath.length))) {
    event.respondWith(
      caches.open(AUDIO_CACHE)
        .then((cache) => handleAudioRequest(req, { cache, fetch: (r, init) => fetch(r, init), waitUntil: (p) => event.waitUntil(p) }))
        .catch(() => Response.error())
    );
    return;
  }
  // config.json (cloud-sync settings) is network-first so a changed key
  // arrives without a rebuild; the precached copy keeps the app booting offline.
  if (url.href === new URL('config.json', self.registration.scope).href) {
    event.respondWith(networkFirst(req));
    return;
  }
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    }))
  );
});

function networkFirst(req) {
  const cached = () => caches.match(req, { ignoreSearch: true }).then((hit) => hit || Response.error());
  const network = fetch(req).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
      return res;
    }
    return cached();
  });
  // Slow/lying networks: fall back to the cache after 4 s.
  const timeout = new Promise((resolve) => setTimeout(resolve, 4000)).then(cached);
  return Promise.race([network.catch(cached), timeout]);
}
