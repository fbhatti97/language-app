import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { audioUrl, play, getAudioState, stop, _resetAudioForTests } from '../src/lib/audio';
import { downloadAudio, packAudioRefs, packAudioUrls, countCached, removeAudio, AUDIO_CACHE } from '../src/lib/audioCache';
import type { AudioRef, Pack } from '../src/lib/types';

const ref: AudioRef = { src: 'audio/w/ab12cd34ef.mp3', kind: 'native', credit: 'c' };
const g = globalThis as Record<string, unknown>;

describe('audioUrl', () => {
  it('is relative: packs/<id>/<src>', () => {
    expect(audioUrl('es', ref)).toBe('packs/es/audio/w/ab12cd34ef.mp3');
    expect(audioUrl('pt-BR', { src: './audio/x.ogg' })).toBe('packs/pt-BR/audio/x.ogg');
    expect(new URL(audioUrl('es', ref), 'https://u.github.io/language-app/#/study').href)
      .toBe('https://u.github.io/language-app/packs/es/audio/w/ab12cd34ef.mp3');
  });
});

describe('play()', () => {
  let spoken: { text: string; lang: string }[];
  let audioBehaviour: 'ok' | 'fail' | 'notallowed';
  let instances: MockAudio[];

  class MockAudio {
    src = '';
    preload = '';
    playbackRate = 1;
    defaultPlaybackRate = 1;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    paused = true;
    constructor() { instances.push(this); }
    play() {
      if (audioBehaviour === 'ok') { this.paused = false; return Promise.resolve(); }
      const e = new Error('nope');
      e.name = audioBehaviour === 'notallowed' ? 'NotAllowedError' : 'NotSupportedError';
      return Promise.reject(e);
    }
    pause() { this.paused = true; }
  }
  class MockUtterance {
    lang = ''; rate = 1; voice: unknown = null; onend: (() => void) | null = null; onerror: (() => void) | null = null;
    constructor(public text: string) {}
  }

  beforeEach(() => {
    _resetAudioForTests();
    spoken = [];
    instances = [];
    audioBehaviour = 'ok';
    g.Audio = MockAudio;
    g.SpeechSynthesisUtterance = MockUtterance;
    g.window = {
      speechSynthesis: {
        getVoices: () => [],
        cancel: vi.fn(),
        speak: (u: MockUtterance) => { spoken.push({ text: u.text, lang: u.lang }); },
      },
    };
  });
  afterEach(() => { delete g.Audio; delete g.SpeechSynthesisUtterance; delete g.window; });

  const base = { packId: 'es', text: 'hola', lang: 'es-ES' };

  it('plays recorded audio with one shared element', async () => {
    expect(await play({ ...base, ref, rate: 0.75 })).toBe('audio');
    expect(instances).toHaveLength(1);
    expect(instances[0].src).toBe('packs/es/audio/w/ab12cd34ef.mp3');
    expect(instances[0].playbackRate).toBe(0.75);
    expect(getAudioState()).toEqual({ key: ref.src, status: 'playing', via: 'audio' });
    await play({ ...base, ref: { ...ref, src: 'audio/w/other.mp3' } });
    expect(instances).toHaveLength(1);
    instances[0].onended?.();
    expect(getAudioState().status).toBe('idle');
    expect(spoken).toEqual([]);
  });

  it('falls back to speechSynthesis when there is no ref', async () => {
    expect(await play({ ...base })).toBe('speech');
    expect(spoken).toEqual([{ text: 'hola', lang: 'es-ES' }]);
    expect(instances).toHaveLength(0);
  });

  it('falls back to speechSynthesis when loading/playing fails', async () => {
    audioBehaviour = 'fail';
    expect(await play({ ...base, ref })).toBe('speech');
    expect(spoken).toEqual([{ text: 'hola', lang: 'es-ES' }]);
    expect(getAudioState()).toMatchObject({ status: 'playing', via: 'speech' });
  });

  it('shows "no audio" (error state) when neither works, without throwing', async () => {
    audioBehaviour = 'fail';
    delete g.window;
    expect(await play({ ...base, ref })).toBe('none');
    expect(getAudioState()).toEqual({ key: ref.src, status: 'error', via: null });
    delete g.Audio;
    expect(await play({ ...base })).toBe('none');
    expect(getAudioState().status).toBe('error');
  });

  it('stays quiet when auto-play is blocked', async () => {
    audioBehaviour = 'notallowed';
    expect(await play({ ...base, ref, auto: true })).toBe('none');
    expect(spoken).toEqual([]);
    expect(getAudioState().status).toBe('idle');
  });

  it('a newer play() supersedes an older one; stop() resets', async () => {
    const first = play({ ...base, ref });
    const second = play({ ...base, text: 'adiós' });
    expect(await first).toBe('none');
    expect(await second).toBe('speech');
    stop();
    expect(getAudioState().status).toBe('idle');
  });
});

describe('offline audio download', () => {
  function memStorage() {
    const store = new Map<string, unknown>();
    const cache = {
      keys: async () => [...store.keys()].map((url) => ({ url }) as Request),
      match: async (k: string) => store.get(k) as Response | undefined,
      put: async (k: string, v: unknown) => { store.set(k, v); },
      delete: async (k: string) => store.delete(k),
    };
    return { store, opened: [] as string[], open: async function (name: string) { this.opened.push(name); return cache as unknown as Cache; } };
  }

  const pack = {
    words: [
      { audio: { src: 'audio/w/1.mp3' }, example: { audio: { src: 'audio/s/1.mp3' } } },
      { audio: { src: 'audio/w/1.mp3' }, example: {} },
      { example: {} },
    ],
    grammar: [{ examples: [{ audio: { src: 'audio/g/1.mp3' } }, {}] }],
    speaking: [{ audio: { src: 'audio/p/1.mp3' } }, {}],
    scripts: [],
  } as unknown as Pack;

  it('collects unique refs from words, examples, grammar and speaking', () => {
    const refs = packAudioRefs(pack);
    expect(refs.map((r) => r.src)).toEqual(['audio/w/1.mp3', 'audio/s/1.mp3', 'audio/g/1.mp3', 'audio/p/1.mp3']);
    expect(packAudioUrls('es', refs, 'https://u.github.io/app/#/settings')[0]).toBe('https://u.github.io/app/packs/es/audio/w/1.mp3');
  });

  it('downloads with at most 4 concurrent requests, reports progress, counts and removes', async () => {
    const storage = memStorage();
    const urls = Array.from({ length: 10 }, (_, i) => `https://x/packs/es/audio/${i}.mp3`);
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchFn = async () => {
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
      return new Response('x', { status: 200 });
    };
    const seen: number[] = [];
    const r = await downloadAudio(urls, { storage, fetchFn, onProgress: (p) => seen.push(p.done) });
    expect(r).toEqual({ done: 10, total: 10, failed: 0, aborted: false });
    expect(maxInFlight).toBe(4);
    expect(seen.at(-1)).toBe(10);
    expect(storage.opened.every((n) => n === AUDIO_CACHE)).toBe(true);
    expect(await countCached(urls, storage)).toBe(10);
    expect(await removeAudio(urls.slice(0, 3), storage)).toBe(3);
    expect(await countCached(urls, storage)).toBe(7);
  });

  it('can be cancelled and reports failures', async () => {
    const storage = memStorage();
    const urls = Array.from({ length: 20 }, (_, i) => `https://x/a/${i}.mp3`);
    const ctrl = new AbortController();
    let calls = 0;
    const fetchFn = async () => {
      calls++;
      if (calls === 3) ctrl.abort();
      if (calls === 2) return new Response('', { status: 404 });
      return new Response('x', { status: 200 });
    };
    const r = await downloadAudio(urls, { storage, fetchFn, signal: ctrl.signal });
    expect(r.aborted).toBe(true);
    expect(r.done).toBeLessThan(20);
    expect(calls).toBeLessThanOrEqual(6);
  });

  it('throws a clear error without the Cache API', async () => {
    await expect(downloadAudio(['u'], { storage: null })).rejects.toThrow(/Cache API/);
  });
});
