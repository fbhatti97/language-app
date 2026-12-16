// Offline audio download from the page, via the Cache API. Uses the same
// long-lived cache as the service worker ('lingo-audio-v1', see
// scripts/sw-audio.mjs), keyed by the absolute file URL without query/hash.
// Everything takes injectable deps so it can be unit-tested, and degrades to
// "unsupported" when the Cache API is missing (e.g. insecure context).

import { audioUrl } from './audio';
import type { AudioRef, Pack } from './types';

export const AUDIO_CACHE = 'lingo-audio-v1';
export const DOWNLOAD_CONCURRENCY = 4;

type CacheLike = Pick<Cache, 'match' | 'put' | 'delete' | 'keys'>;
type CacheStorageLike = { open(name: string): Promise<CacheLike> };
type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export function cacheSupported(): boolean {
  return typeof caches !== 'undefined' && typeof caches.open === 'function';
}

/** Every audio ref in a pack (words, examples, grammar, speaking, scripts), unique by src. */
export function packAudioRefs(pack: Pick<Pack, 'words' | 'grammar' | 'speaking'> & Partial<Pick<Pack, 'scripts'>>): AudioRef[] {
  const out = new Map<string, AudioRef>();
  const add = (r?: AudioRef) => { if (r && !out.has(r.src)) out.set(r.src, r); };
  for (const w of pack.words) { add(w.audio); add(w.example?.audio); }
  for (const g of pack.grammar) for (const ex of g.examples) add(ex.audio);
  for (const s of pack.speaking) add(s.audio);
  for (const sc of pack.scripts ?? []) for (const l of sc.lessons) for (const it of l.items) { add(it.audio); add(it.example?.audio); }
  return [...out.values()];
}

/** Absolute, query-free URLs of a pack's audio files (the cache keys). */
export function packAudioUrls(packId: string, refs: AudioRef[], baseHref: string): string[] {
  return refs.map((r) => new URL(audioUrl(packId, r), baseHref).href.split('#')[0].split('?')[0]);
}

function defaultStorage(): CacheStorageLike | null {
  return cacheSupported() ? caches : null;
}

/** How many of `urls` are in the audio cache. */
export async function countCached(urls: string[], storage: CacheStorageLike | null = defaultStorage()): Promise<number> {
  if (!storage || !urls.length) return 0;
  const cache = await storage.open(AUDIO_CACHE);
  const keys = new Set((await cache.keys()).map((r) => r.url.split('?')[0]));
  return urls.filter((u) => keys.has(u)).length;
}

export interface DownloadProgress { done: number; total: number; failed: number }

/**
 * Download every URL not yet cached into the audio cache, at most
 * `concurrency` requests at a time. Stops early when `signal` aborts.
 */
export async function downloadAudio(
  urls: string[],
  {
    onProgress, signal, concurrency = DOWNLOAD_CONCURRENCY,
    storage = defaultStorage(), fetchFn = (u, init) => fetch(u, init),
  }: {
    onProgress?: (p: DownloadProgress) => void;
    signal?: AbortSignal;
    concurrency?: number;
    storage?: CacheStorageLike | null;
    fetchFn?: FetchLike;
  } = {},
): Promise<DownloadProgress & { aborted: boolean }> {
  if (!storage) throw new Error('Offline storage (Cache API) is not available in this browser.');
  const cache = await storage.open(AUDIO_CACHE);
  const have = new Set((await cache.keys()).map((r) => r.url.split('?')[0]));
  const total = urls.length;
  let done = urls.filter((u) => have.has(u)).length;
  let failed = 0;
  const todo = urls.filter((u) => !have.has(u));
  onProgress?.({ done, total, failed });
  let next = 0;
  const worker = async () => {
    while (next < todo.length && !signal?.aborted) {
      const url = todo[next++];
      try {
        const res = await fetchFn(url, { signal, credentials: 'same-origin' });
        if (!res.ok || res.status !== 200) throw new Error(`HTTP ${res.status}`);
        await cache.put(url, res);
        done++;
      } catch {
        if (signal?.aborted) break;
        failed++;
      }
      onProgress?.({ done, total, failed });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, todo.length)) }, worker));
  return { done, total, failed, aborted: !!signal?.aborted };
}

/** Remove a pack's audio from the cache. Returns how many entries were deleted. */
export async function removeAudio(urls: string[], storage: CacheStorageLike | null = defaultStorage()): Promise<number> {
  if (!storage) return 0;
  const cache = await storage.open(AUDIO_CACHE);
  const results = await Promise.all(urls.map((u) => cache.delete(u)));
  return results.filter(Boolean).length;
}

export function formatMB(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb < 0.1 ? '<0.1 MB' : `${mb.toFixed(1)} MB`;
}
