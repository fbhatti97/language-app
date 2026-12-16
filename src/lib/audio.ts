// Pack audio playback: one shared HTMLAudioElement (so iOS Safari, which
// unlocks an element after its first gesture-initiated play(), keeps playing
// it), with speechSynthesis as the fallback. Never throws.
//
// Call play() directly from a click/tap handler: it calls element.play()
// synchronously, before any await, so the user gesture is preserved.

import { packPath } from './packs';
import { speak, ttsSupported } from './speech';
import type { AudioRef } from './types';

/** Relative URL of an audio file: "packs/<id>/<src>" (never "/packs/..."). */
export function audioUrl(packId: string, ref: Pick<AudioRef, 'src'>): string {
  return packPath(`${encodeURIComponent(packId)}/${ref.src.replace(/^(\.?\/)+/, '')}`);
}

export type AudioStatus = 'idle' | 'loading' | 'playing' | 'error';
export interface AudioState {
  /** Which item the state belongs to (buttons compare it with their own key). */
  key: string | null;
  status: AudioStatus;
  via: 'audio' | 'speech' | null;
}
export type PlayResult = 'audio' | 'speech' | 'none';

export interface PlayOptions {
  packId: string;
  ref?: AudioRef;
  /** Text for the speech-synthesis fallback. */
  text?: string;
  lang: string;
  alts?: string[];
  /** Playback rate for recorded audio (e.g. 0.75 or 1). */
  rate?: number;
  /** Rate for the speech-synthesis fallback. */
  speechRate?: number;
  /** Identifies the button/item; defaults to ref.src or the text. */
  key?: string;
  /** Auto-play (not a tap): fail silently instead of showing "no audio". */
  auto?: boolean;
}

const IDLE: AudioState = { key: null, status: 'idle', via: null };
let state: AudioState = IDLE;
const listeners = new Set<() => void>();
let el: HTMLAudioElement | null = null;
let seq = 0;

function set(next: AudioState) {
  state = next;
  for (const l of listeners) l();
}

export function getAudioState(): AudioState { return state; }
export function subscribeAudio(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function audioElementSupported(): boolean {
  return typeof Audio !== 'undefined';
}

/** Can anything be played at all (recorded audio or speech)? */
export function canPlay(ref?: AudioRef): boolean {
  return (!!ref && audioElementSupported()) || ttsSupported();
}

function element(): HTMLAudioElement {
  if (!el) {
    el = new Audio();
    el.preload = 'auto';
  }
  return el;
}

function halt() {
  if (el) {
    el.onended = null;
    el.onerror = null;
    try { el.pause(); } catch { /* ignore */ }
  }
  if (ttsSupported()) {
    try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
  }
}

/** Stop whatever is playing. */
export function stop() {
  seq++;
  halt();
  set(IDLE);
}

/**
 * Play `ref` (recorded audio) or, if there is none / it fails, speak `text`.
 * Resolves with what actually played. Shows the "no audio" (error) state when
 * neither works, unless `auto` is set.
 */
export function play(opts: PlayOptions): Promise<PlayResult> {
  halt();
  const token = ++seq;
  const key = opts.key ?? opts.ref?.src ?? opts.text ?? '';
  const current = () => token === seq;
  const finish = () => { if (current()) set(IDLE); };

  let fellBack = false;
  const fallback = (): PlayResult => {
    if (!current() || fellBack) return 'none';
    fellBack = true;
    if (el) { el.onended = null; el.onerror = null; }
    if (opts.text) {
      set({ key, status: 'playing', via: 'speech' });
      const ok = speak(opts.text, { lang: opts.lang, alts: opts.alts, rate: opts.speechRate, onEnd: finish });
      if (ok) return 'speech';
    }
    set(opts.auto ? IDLE : { key, status: 'error', via: null });
    return 'none';
  };

  if (!opts.ref || !audioElementSupported()) return Promise.resolve(fallback());

  let a: HTMLAudioElement;
  try { a = element(); } catch { return Promise.resolve(fallback()); }
  set({ key, status: 'loading', via: 'audio' });
  let started: Promise<void>;
  try {
    a.onended = finish;
    // A load/decode error after play() resolved (or on browsers whose play() returns nothing).
    a.onerror = () => { if (current() && !fellBack) fallback(); };
    a.src = audioUrl(opts.packId, opts.ref);
    const rate = opts.rate ?? 1;
    a.defaultPlaybackRate = rate;
    a.playbackRate = rate;
    started = Promise.resolve(a.play());
  } catch (e) {
    started = Promise.reject(e);
  }
  return started.then(
    (): PlayResult => {
      if (!current()) return 'none';
      if (fellBack) return 'speech';
      set({ key, status: 'playing', via: 'audio' });
      return 'audio';
    },
    (err: unknown): PlayResult => {
      if (!current()) return 'none';
      // Auto-play blocked by the browser: stay quiet (speech would be blocked too).
      if (opts.auto && (err as { name?: string } | null)?.name === 'NotAllowedError') { set(IDLE); return 'none'; }
      return fallback();
    },
  );
}

/** Test hook: forget the shared element and state. */
export function _resetAudioForTests() {
  el = null;
  seq = 0;
  state = IDLE;
  listeners.clear();
}
