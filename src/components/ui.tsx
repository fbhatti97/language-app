import { useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { useApp } from '../state';
import { canPlay, getAudioState, play, stop, subscribeAudio, type PlayResult } from '../lib/audio';
import type { AudioRef, Pitch } from '../lib/types';

/** Subscribe to the shared audio player's state. */
export function useAudioState() {
  return useSyncExternalStore(subscribeAudio, getAudioState, getAudioState);
}

/**
 * Returns a function that plays an item with the current pack's language and
 * the user's speed settings. Call it from a tap handler (iOS needs the gesture).
 */
export function usePlayAudio() {
  const { pack, settings } = useApp();
  return useCallback((o: { text?: string; audio?: AudioRef; auto?: boolean }): Promise<PlayResult> => {
    if (!pack) return Promise.resolve('none');
    return play({
      packId: pack.manifest.id,
      ref: o.audio,
      text: o.text,
      lang: pack.manifest.speechLang,
      alts: pack.manifest.altSpeechLangs,
      rate: settings.audioRate,
      speechRate: settings.speechRate,
      auto: o.auto,
    });
  }, [pack, settings.audioRate, settings.speechRate]);
}

function SpeakerIcon() {
  return (
    <svg className="speaker" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" />
      <path className="wave w1" d="M15 9.2a4 4 0 0 1 0 5.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path className="wave w2" d="M17.6 6.8a7.5 7.5 0 0 1 0 10.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 44px speaker button. Plays the pack's recorded audio when `audio` is given,
 * otherwise (or when it fails) speech synthesis. Tap again to stop.
 */
export function ListenButton({ text, audio, label = 'Listen', small = false }: { text: string; audio?: AudioRef; label?: string; small?: boolean }) {
  const { pack } = useApp();
  const playItem = usePlayAudio();
  const st = useAudioState();
  if (!pack || !canPlay(audio)) return null;
  const key = audio?.src ?? text;
  const status = st.key === key ? st.status : 'idle';
  const busy = status === 'loading' || status === 'playing';
  return (
    <span className="listen-wrap">
      <button
        type="button"
        className={`icon-btn listen ${status}${small ? ' small' : ''}`}
        aria-label={label}
        aria-pressed={busy}
        aria-busy={status === 'loading'}
        onClick={(e) => { e.stopPropagation(); if (busy) stop(); else void playItem({ text, audio }); }}
      >
        <SpeakerIcon />
      </button>
      {status === 'error' && <span className="no-audio" role="status">no audio</span>}
    </span>
  );
}

/** Target-language word with its reading (e.g. kana) as ruby when it differs. */
export function WordText({ text, reading, big = false }: { text: string; reading?: string; big?: boolean }) {
  const { settings } = useApp();
  const show = settings.showReadings && !!reading && reading !== text;
  return (
    <TargetText big={big}>
      {show ? <ruby>{text}<rp>(</rp><rt>{reading}</rt><rp>)</rp></ruby> : text}
    </TargetText>
  );
}

/** Small reading line under an example sentence (when it differs from the text). */
export function ReadingLine({ text, reading }: { text: string; reading?: string }) {
  const { settings, pack } = useApp();
  if (!settings.showReadings || !reading || reading === text) return null;
  return <div className="reading" lang={pack?.manifest.speechLang} aria-label={pack?.manifest.readingName ?? 'Reading'}>{reading}</div>;
}

/**
 * Pitch accent: an overline over high (H) moras, an underline under low (L)
 * ones, a tick where H drops to L, plus a faded slot for the following particle.
 */
export function PitchAccent({ pitch }: { pitch?: Pitch }) {
  const { settings, pack } = useApp();
  if (!pitch || !settings.showPitch || !pitch.moras.length) return null;
  const p = pitch.pattern;
  const n = pitch.moras.length;
  const cls = (i: number) => {
    const hi = p[i] === 'H';
    const c = ['mora', hi ? 'h' : 'l'];
    if (hi && p[i + 1] === 'L') c.push('drop');
    if (i > 0 && hi && p[i - 1] === 'L') c.push('rise');
    return c.join(' ');
  };
  return (
    <div className="pitch" role="img" aria-label={`Pitch accent ${p.slice(0, n)}: ${pitch.label}`}>
      <span className="pitch-moras" aria-hidden="true" lang={pack?.manifest.speechLang}>
        {pitch.moras.map((m, i) => <span key={i} className={cls(i)}>{m}</span>)}
        <span className={`${cls(n)} particle`} title="following particle">+</span>
      </span>
      <span className="pitch-label">{pitch.label}</span>
    </div>
  );
}

/** "Audio: <author>, <license>" with links to the licence and the original file. */
export function AudioCredit({ audio }: { audio?: AudioRef }) {
  const { pack } = useApp();
  if (!audio || !pack) return null;
  const c = pack.credits.find((x) => x.id === audio.credit);
  const who = audio.kind === 'tts' ? `AI voice${c ? ` (${c.title})` : ''}` : c?.author ?? 'unknown';
  return (
    <div className="audio-credit">
      Audio: {who}
      {c && <>, {c.licenseUrl ? <a href={c.licenseUrl} target="_blank" rel="noopener noreferrer">{c.license}</a> : c.license}</>}
      {audio.source && <> · <a href={audio.source} target="_blank" rel="noopener noreferrer">source ↗</a></>}
    </div>
  );
}

/** Romanisation line — only rendered if the setting is on and the text exists. */
export function Roman({ text, force = false }: { text?: string; force?: boolean }) {
  const { settings } = useApp();
  if (!text || (!settings.showRoman && !force)) return null;
  return <div className="roman">{text}</div>;
}

export function Bar({ value, marker, label }: { value: number; marker?: number; label?: string }) {
  return (
    <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} aria-label={label}>
      <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
      {marker !== undefined && <div className="bar-marker" style={{ left: `${marker * 100}%` }} />}
    </div>
  );
}

export function StepBadge({ n, children }: { n: 1 | 2 | 3; children: ReactNode }) {
  return <div className={`step-badge step-${n}`}><span className="step-n">{n}</span>{children}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function TargetText({ children, big = false }: { children: ReactNode; big?: boolean }) {
  const { pack } = useApp();
  return (
    <span className={big ? 'target big' : 'target'} lang={pack?.manifest.speechLang} dir={pack?.manifest.direction}>
      {children}
    </span>
  );
}
