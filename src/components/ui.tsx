import { useState, type ReactNode } from 'react';
import { useApp } from '../state';
import { ttsSupported } from '../lib/speech';

export function SpeakButton({ text, label = 'Play audio', small = false }: { text: string; label?: string; small?: boolean }) {
  const { speak } = useApp();
  const [failed, setFailed] = useState(false);
  if (!ttsSupported()) return null;
  return (
    <button
      type="button"
      className={`icon-btn speak${small ? ' small' : ''}`}
      aria-label={`${label}: ${text}`}
      title={failed ? 'No voice available for this language on this device' : label}
      onClick={(e) => { e.stopPropagation(); setFailed(!speak(text)); }}
    >
      🔊
    </button>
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
