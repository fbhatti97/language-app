/* Lingo service worker — generated at build time by scripts/sw-plugin.mjs.
   Every URL below is RELATIVE to this file, so the app works from `/` and
   from a GitHub Pages subpath. Precaches the app shell and all pack JSON.
   Pack audio (packs/<id>/audio/...) is NOT precached: it is cached on demand,
   cache-first, in the separate long-lived AUDIO_CACHE ('lingo-audio-v1'),
   which survives app updates. */
const VERSION = '__VERSION__';
const CACHE = 'lingo-' + VERSION;
const PRECACHE = __PRECACHE__;

/* ---- audio helpers, inlined from scripts/sw-audio.mjs ---- */
__AUDIO_HELPERS__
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
