import { useMemo, useRef, useState } from 'react';
import { usePack } from '../state';
import { href } from '../router';
import { ListenButton, ReadingLine, Roman, StepBadge, TargetText } from '../components/ui';
import { unlockedPrompts } from '../lib/stats';
import { listenOnce, recognitionSupported } from '../lib/speech';
import { similarity } from '../lib/similarity';
import { shuffle } from '../lib/quiz';
import type { SpeakGrade } from '../lib/progress';
import type { AudioRef } from '../lib/types';

interface Drill { key: string; promptId?: string; prompt: string; hint?: string; target: string; roman?: string; reading?: string; audio?: AudioRef }

const GRADE_ORDER: Record<string, number> = { missed: 0, undefined: 1, close: 2, nailed: 3 };

function Mic({ lang, target }: { lang: string; target: string }) {
  const [state, setState] = useState<'idle' | 'listening' | 'error'>('idle');
  const [heard, setHeard] = useState<string | null>(null);
  const stopRef = useRef<() => void>(() => {});
  if (!recognitionSupported()) return null;
  const start = () => {
    setHeard(null);
    setState('listening');
    const { promise, stop } = listenOnce(lang);
    stopRef.current = stop;
    promise.then((t) => { setHeard(t); setState('idle'); }).catch(() => setState('error'));
  };
  const score = heard !== null ? similarity(heard, target) : null;
  return (
    <div className="mic">
      {state === 'listening' ? (
        <button type="button" className="btn block listening" onClick={() => stopRef.current()}>🎙️ Listening… tap to stop</button>
      ) : (
        <button type="button" className="btn block" onClick={start}>🎙️ {heard !== null ? 'Try again' : 'Check with microphone'}</button>
      )}
      {state === 'error' && <p className="muted small">Couldn't use the microphone (permission or no speech heard).</p>}
      {heard !== null && (
        <div className="heard">
          <div className="muted small">I heard:</div>
          <div><TargetText>{heard || '—'}</TargetText></div>
          <div className={`score ${score! >= 85 ? 'ok' : score! >= 60 ? 'warn' : 'bad'}`}>{score}% match</div>
        </div>
      )}
    </div>
  );
}

export function Speak() {
  const { pack, progress, update, today } = usePack();
  const [mode, setMode] = useState<'prompts' | 'words'>('prompts');
  const [i, setI] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(0);

  const unlocked = unlockedPrompts(pack.speaking, progress.cards);
  const learnedWords = pack.words.filter((w) => progress.cards[w.id]);

  // Freeze the drill list per mode/round so grading doesn't reshuffle it.
  const drills = useMemo<Drill[]>(() => {
    if (mode === 'prompts') {
      const list = shuffle(unlocked).sort((a, b) => GRADE_ORDER[String(progress.speaking[a.id]?.grade)] - GRADE_ORDER[String(progress.speaking[b.id]?.grade)]);
      return list.map((s) => ({ key: s.id, promptId: s.id, prompt: s.prompt, target: s.target, roman: s.roman, reading: s.reading, audio: s.audio }));
    }
    return shuffle(learnedWords).slice(0, 20).map((w) => ({
      key: w.id,
      prompt: `Say: “${w.example.translation}”`,
      hint: `uses ${w.word} (${w.gloss})`,
      target: w.example.text,
      roman: w.example.roman,
      reading: w.example.reading,
      audio: w.example.audio,
    }));
  }, [mode, round, pack]);

  const drill = drills[i];
  const switchMode = (m: 'prompts' | 'words') => { setMode(m); setI(0); setRevealed(false); setRound((r) => r + 1); };

  const grade = (g: SpeakGrade) => {
    if (!drill) return;
    update(
      (p) => (drill.promptId ? { ...p, speaking: { ...p.speaking, [drill.promptId]: { grade: g, day: today } } } : p),
      { studied: true, log: { speaking: 1 } },
    );
    setDone((n) => n + 1);
    setRevealed(false);
    setI((n) => n + 1);
  };

  return (
    <div className="stack">
      <StepBadge n={3}>Activate everything</StepBadge>
      <p className="quote">“Speaking a language to learn it is a myth — but it helps you get better at using what you already know.” You'll be bad at first. Accept it.</p>

      <div className="segmented" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'prompts'} className={mode === 'prompts' ? 'on' : ''} onClick={() => switchMode('prompts')}>
          Prompts ({unlocked.length}/{pack.speaking.length})
        </button>
        <button type="button" role="tab" aria-selected={mode === 'words'} className={mode === 'words' ? 'on' : ''} onClick={() => switchMode('words')}>
          Say your learned words
        </button>
      </div>

      {drills.length === 0 ? (
        <div className="card">
          {mode === 'prompts'
            ? <>No prompts unlocked yet — they only use words you've already learned. <a href={href('study')}>Learn some words</a>.</>
            : <>Learn a few words first, then come back to say their example sentences. <a href={href('study')}>Start a session</a>.</>}
        </div>
      ) : !drill ? (
        <div className="card center stack">
          <h2>Round done — {done} said out loud 💪</h2>
          <button type="button" className="btn primary block" onClick={() => { setI(0); setRound((r) => r + 1); }}>Another round</button>
          <a className="btn block" href={href('')}>Back to Today</a>
        </div>
      ) : (
        <div className="card stack speak-card">
          <div className="muted small">{i + 1} / {drills.length}</div>
          <div className="prompt">{drill.prompt}</div>
          {drill.hint && <div className="muted small">{drill.hint}</div>}
          <Mic key={drill.key + round} lang={pack.manifest.speechLang} target={drill.target} />
          {!revealed ? (
            <button type="button" className="btn primary block" onClick={() => setRevealed(true)}>I said it — show the answer</button>
          ) : (
            <>
              <div className="answer">
                <div className="example-line answer-line"><TargetText>{drill.target}</TargetText> <ListenButton text={drill.target} audio={drill.audio} label="Listen to the model answer" /></div>
                <ReadingLine text={drill.target} reading={drill.reading} />
                <Roman text={drill.roman} />
              </div>
              <div className="grades three" role="group" aria-label="How did it go?">
                <button type="button" className="btn grade again" onClick={() => grade('missed')}>Missed</button>
                <button type="button" className="btn grade hard" onClick={() => grade('close')}>Close</button>
                <button type="button" className="btn grade easy" onClick={() => grade('nailed')}>Nailed it</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
