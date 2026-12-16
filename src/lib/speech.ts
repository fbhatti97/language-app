// Text-to-speech via the browser's speechSynthesis, plus optional speech
// recognition. Everything degrades gracefully when unsupported.

let voicesCache: SpeechSynthesisVoice[] = [];

export function ttsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

function refreshVoices() {
  if (ttsSupported()) voicesCache = window.speechSynthesis.getVoices();
}
if (ttsSupported()) {
  refreshVoices();
  window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
}

/** Best voice: exact BCP-47 match, then alternates, then same base language. */
export function pickVoice<V extends { lang: string; localService?: boolean }>(voices: V[], lang: string, alts: string[] = []): V | null {
  const norm = (l: string) => l.replace('_', '-').toLowerCase();
  for (const l of [lang, ...alts]) {
    const exact = voices.filter((v) => norm(v.lang) === norm(l));
    if (exact.length) return exact.find((v) => v.localService) ?? exact[0];
  }
  const baseLang = norm(lang).split('-')[0];
  return voices.find((v) => norm(v.lang).split('-')[0] === baseLang) ?? null;
}

export function hasVoiceFor(lang: string, alts: string[] = []): boolean {
  refreshVoices();
  return !!pickVoice(voicesCache, lang, alts);
}

export interface SpeakOptions { lang: string; alts?: string[]; rate?: number; onEnd?: () => void }

/** Speak `text`. Returns false if speech synthesis is unavailable. */
export function speak(text: string, { lang, alts = [], rate = 0.9, onEnd }: SpeakOptions): boolean {
  if (!ttsSupported()) return false;
  try {
    refreshVoices();
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = rate;
    const v = pickVoice(voicesCache, lang, alts);
    if (v) u.voice = v;
    if (onEnd) { u.onend = onEnd; u.onerror = onEnd; }
    synth.speak(u);
    return true;
  } catch {
    return false;
  }
}

// ---- speech recognition (optional) ----

interface RecognitionResultEvent { results: ArrayLike<ArrayLike<{ transcript: string }>> }
export interface Recognizer {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognizerCtor = new () => Recognizer;

function recognizerCtor(): RecognizerCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognizerCtor; webkitSpeechRecognition?: RecognizerCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function recognitionSupported(): boolean {
  return recognizerCtor() !== null;
}

/** Listen once; resolves with the transcript (or rejects with an error code). */
export function listenOnce(lang: string): { promise: Promise<string>; stop: () => void } {
  const Ctor = recognizerCtor();
  if (!Ctor) return { promise: Promise.reject(new Error('unsupported')), stop: () => {} };
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  const promise = new Promise<string>((resolve, reject) => {
    let got = '';
    rec.onresult = (e) => { got = e.results[0]?.[0]?.transcript ?? ''; };
    rec.onerror = (e) => reject(new Error(e.error));
    rec.onend = () => resolve(got);
    try { rec.start(); } catch (err) { reject(err as Error); }
  });
  return { promise, stop: () => { try { rec.stop(); } catch { /* ignore */ } } };
}
