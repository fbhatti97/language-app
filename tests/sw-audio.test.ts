import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildServiceWorker, precacheFiles } from '../scripts/sw-plugin.mjs';
import {
  AUDIO_CACHE, isAudioPath, parseRange, rangeResponse, shouldCacheAudio, handleAudioRequest,
} from '../scripts/sw-audio.mjs';
import { AUDIO_CACHE as PAGE_AUDIO_CACHE } from '../src/lib/audioCache';

describe('service worker precache', () => {
  let dist: string;
  beforeEach(() => {
    dist = mkdtempSync(join(tmpdir(), 'lingo-dist-'));
    const put = (p: string, body = 'x') => { mkdirSync(join(dist, p, '..'), { recursive: true }); writeFileSync(join(dist, p), body); };
    put('index.html'); put('assets/app.js'); put('packs/index.json'); put('packs/es/words.json');
    put('packs/es/audio/w/abc.mp3', 'AUDIO'); put('packs/ko/audio/s/def.ogg', 'AUDIO');
  });
  afterEach(() => rmSync(dist, { recursive: true, force: true }));

  it('contains no audio, but all JSON', () => {
    const files = precacheFiles(dist);
    expect(files).toEqual(['assets/app.js', 'index.html', 'packs/es/words.json', 'packs/index.json']);
    const { precache } = buildServiceWorker(dist);
    expect(precache.filter((u: string) => /audio|\.mp3|\.ogg/.test(u))).toEqual([]);
    expect(precache).toContain('packs/es/words.json');
  });

  it('audio does not change the version hash', () => {
    const v1 = buildServiceWorker(dist).version;
    writeFileSync(join(dist, 'packs/es/audio/w/abc.mp3'), 'DIFFERENT');
    expect(buildServiceWorker(dist).version).toBe(v1);
    writeFileSync(join(dist, 'packs/es/words.json'), 'changed');
    expect(buildServiceWorker(dist).version).not.toBe(v1);
  });

  it('generated sw.js inlines the audio helpers and keeps the audio cache on activate', () => {
    buildServiceWorker(dist);
    const sw = readFileSync(join(dist, 'sw.js'), 'utf8');
    expect(sw).not.toMatch(/__[A-Z_]+__/);
    expect(sw).not.toMatch(/^export /m);
    expect(sw).toContain(`const AUDIO_CACHE = '${AUDIO_CACHE}'`);
    expect(sw).toContain('k !== AUDIO_CACHE');
    // It parses as a classic script.
    expect(() => new Function(sw)).not.toThrow();
  });

  it('page and service worker agree on the audio cache name', () => {
    expect(AUDIO_CACHE).toBe('lingo-audio-v1');
    expect(PAGE_AUDIO_CACHE).toBe(AUDIO_CACHE);
  });

  it('recognises audio paths', () => {
    expect(isAudioPath('packs/es/audio/w/a.mp3')).toBe(true);
    expect(isAudioPath('./packs/ja/audio/x.ogg')).toBe(true);
    expect(isAudioPath('packs/es/words.json')).toBe(false);
    expect(isAudioPath('assets/audio.js')).toBe(false);
  });
});

describe('Range handling', () => {
  it('parses ranges', () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange('bytes=0-', 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 });
    expect(parseRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-500', 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=100-', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=20-10', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=0-1,5-6', 100)).toBeNull(); // multi-range: whole file
    expect(parseRange('items=0-1', 100)).toBeNull();
  });

  const full = () => new Response(new Uint8Array(Array.from({ length: 100 }, (_, i) => i)), { headers: { 'Content-Type': 'audio/mpeg' } });

  it('slices a 206 from the cached file (Safari bytes=0-)', async () => {
    const r = await rangeResponse(full(), 'bytes=0-');
    expect(r.status).toBe(206);
    expect(r.headers.get('Content-Range')).toBe('bytes 0-99/100');
    expect(r.headers.get('Content-Length')).toBe('100');
    expect(r.headers.get('Content-Type')).toBe('audio/mpeg');
    expect(r.headers.get('Accept-Ranges')).toBe('bytes');
  });

  it('slices the right bytes', async () => {
    const r = await rangeResponse(full(), 'bytes=10-12');
    expect(r.status).toBe(206);
    expect(r.headers.get('Content-Range')).toBe('bytes 10-12/100');
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([10, 11, 12]);
  });

  it('answers 416 for unsatisfiable ranges and 200 without a usable range', async () => {
    const bad = await rangeResponse(full(), 'bytes=200-');
    expect(bad.status).toBe(416);
    expect(bad.headers.get('Content-Range')).toBe('bytes */100');
    const whole = await rangeResponse(full(), 'bytes=0-1,4-5');
    expect(whole.status).toBe(200);
    expect((await whole.arrayBuffer()).byteLength).toBe(100);
  });

  it('only caches complete, ok, basic responses', () => {
    expect(shouldCacheAudio({ ok: true, status: 200, type: 'basic' })).toBe(true);
    expect(shouldCacheAudio({ ok: true, status: 206, type: 'basic' })).toBe(false);
    expect(shouldCacheAudio({ ok: true, status: 200, type: 'opaque' })).toBe(false);
    expect(shouldCacheAudio({ ok: false, status: 404, type: 'basic' })).toBe(false);
  });
});

describe('handleAudioRequest (cache-first)', () => {
  const URL_ = 'https://x.github.io/lingo/packs/es/audio/w/a.mp3';
  function memCache() {
    const store = new Map<string, Response>();
    return {
      store,
      match: vi.fn(async (k: string) => store.get(k)?.clone()),
      put: vi.fn(async (k: string, r: Response) => { store.set(k, r); }),
    };
  }
  const basic = (body: BodyInit, status = 200) => {
    const r = new Response(body, { status, headers: { 'Content-Type': 'audio/mpeg' } });
    Object.defineProperty(r, 'type', { value: 'basic' });
    return r;
  };
  const req = (range?: string) => new Request(URL_, range ? { headers: { Range: range } } : {});

  it('serves a cached file, sliced when ranged', async () => {
    const cache = memCache();
    cache.store.set(URL_, basic('0123456789'));
    const fetchFn = vi.fn();
    const r = await handleAudioRequest(req('bytes=0-'), { cache, fetch: fetchFn, waitUntil: () => {} });
    expect(r.status).toBe(206);
    expect(await r.text()).toBe('0123456789');
    const r2 = await handleAudioRequest(req(), { cache, fetch: fetchFn, waitUntil: () => {} });
    expect(r2.status).toBe(200);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('fetches and caches a full file when not cached (no Range)', async () => {
    const cache = memCache();
    const waits: Promise<unknown>[] = [];
    const r = await handleAudioRequest(req(), { cache, fetch: async () => basic('abc'), waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(await r.text()).toBe('abc');
    expect(cache.put).toHaveBeenCalledWith(URL_, expect.anything());
  });

  it('ranged + not cached: network for the range, full file cached in the background, partial never cached', async () => {
    const cache = memCache();
    const waits: Promise<unknown>[] = [];
    const fetchFn = vi.fn(async (r: Request | string) => (typeof r === 'string' ? basic('FULLFILE') : basic('FU', 206)));
    const r = await handleAudioRequest(req('bytes=0-1'), { cache, fetch: fetchFn, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(r.status).toBe(206);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(await cache.store.get(URL_)!.text()).toBe('FULLFILE');
  });

  it('does not cache error responses', async () => {
    const cache = memCache();
    const waits: Promise<unknown>[] = [];
    const r = await handleAudioRequest(req(), { cache, fetch: async () => basic('nope', 404), waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(r.status).toBe(404);
    expect(cache.put).not.toHaveBeenCalled();
  });
});
