// Audio helpers for the service worker. This file is plain JS with no imports:
// scripts/sw-plugin.mjs inlines it into dist/sw.js (stripping the `export`
// keywords), and the tests import it directly. Keep it dependency-free.

/** Separate, long-lived cache for pack audio. Never deleted on activate. */
export const AUDIO_CACHE = 'lingo-audio-v1';

/** "packs/<id>/audio/..." (relative to the app root / SW scope). */
export const AUDIO_PATH_RE = /^packs\/[^/]+\/audio\//;

/** True if a path relative to the app root is a pack audio file. */
export function isAudioPath(relPath) {
  return AUDIO_PATH_RE.test(relPath.replace(/^\.?\//, ''));
}

/** Only complete (200), ok, same-origin ("basic") responses go into the audio cache. */
export function shouldCacheAudio(res) {
  return !!res && res.ok === true && res.status === 200 && res.type === 'basic';
}

/**
 * Parse a single-range `Range` header against a resource of `size` bytes.
 * Returns { start, end } (inclusive), null when there is no usable range
 * (missing, not "bytes", multi-range: serve the whole file), or 'unsatisfiable'.
 */
export function parseRange(header, size) {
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
export async function rangeResponse(full, rangeHeader) {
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
export async function handleAudioRequest(request, deps) {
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
