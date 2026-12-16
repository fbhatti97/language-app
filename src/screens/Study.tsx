import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePack } from '../state';
import { href } from '../router';
import { AudioCredit, ListenButton, PitchAccent, ReadingLine, Roman, StepBadge, TargetText, usePlayAudio, WordText } from '../components/ui';
import { newCard, planSession, schedule } from '../lib/srs';
import { wordsLocked } from '../lib/stats';
import { emptyDayLog } from '../lib/progress';
import type { Word } from '../lib/types';
import { ReviewQuiz, type QuizOutcome } from '../components/ReviewQuiz';

type Item = { id: string; kind: 'new' | 'review' };


function Example({ word }: { word: Word }) {
  return (
    <div className="example">
      <div className="example-line"><TargetText>{word.example.text}</TargetText> <ListenButton text={word.example.text} audio={word.example.audio} small label="Listen to example" /></div>
      <ReadingLine text={word.example.text} reading={word.example.reading} />
      <Roman text={word.example.roman} />
      <div className="muted">{word.example.translation}</div>
    </div>
  );
}

function WordHead({ word }: { word: Word }) {
  return <div className="flash-word"><WordText big text={word.word} reading={word.reading} /> <ListenButton text={word.word} audio={word.audio} /></div>;
}

export function Study() {
  const { pack, progress, settings, today, update } = usePack();
  const words = useMemo(() => new Map(pack.words.map((w) => [w.id, w])), [pack]);
  const locked = wordsLocked(pack, progress);

  const [queue, setQueue] = useState<Item[] | null>(null);
  const [attempts, setAttempts] = useState<Record<string, number>>({});
  const [showRoman, setShowRoman] = useState(false);
  const [stats, setStats] = useState({ newWords: 0, reviews: 0, again: 0, quizzed: 0, correct: 0 });

  // Build the session once per mount.
  useEffect(() => {
    if (queue !== null || locked) return;
    const log = progress.log[today] ?? emptyDayLog();
    const plan = planSession(pack.words, progress.cards, today, settings, log.reviews);
    setQueue([...plan.reviewIds.map((id) => ({ id, kind: 'review' as const })), ...plan.newIds.map((id) => ({ id, kind: 'new' as const }))]);
  }, [queue, locked, pack, progress, today, settings]);

  const item = queue?.[0];
  const word = item ? words.get(item.id) : undefined;
  const card = item ? progress.cards[item.id] : undefined;

  // Auto-play: new cards when they appear, reviews on reveal (from the tap).
  const playItem = usePlayAudio();
  const autoPlay = useCallback((w: Word | undefined) => {
    if (w && settings.autoPlayAudio) void playItem({ text: w.word, audio: w.audio, auto: true });
  }, [settings.autoPlayAudio, playItem]);
  const autoKey = item && item.kind === 'new' ? item.id : null;
  useEffect(() => {
    if (autoKey) autoPlay(words.get(autoKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoKey]);

  const advance = useCallback((requeue?: Item) => {
    setQueue((q) => (q ? [...q.slice(1), ...(requeue ? [requeue] : [])] : q));
    setShowRoman(false);
  }, []);

  const learnNew = useCallback(() => {
    if (!item) return;
    update((p) => (p.cards[item.id] ? p : { ...p, cards: { ...p.cards, [item.id]: newCard(item.id, today) } }), { studied: true, log: { newWords: 1 } });
    setStats((s) => ({ ...s, newWords: s.newWords + 1 }));
    advance({ id: item.id, kind: 'review' }); // test it at the end of the session
  }, [item, update, today, advance]);

  // Auto-graded quiz result -> SRS grade.
  const grade = useCallback((o: QuizOutcome) => {
    if (!item || !card) return;
    const g = o.grade;
    update((p) => ({ ...p, cards: { ...p.cards, [item.id]: schedule(p.cards[item.id] ?? card, g, today) } }), { studied: true, log: { reviews: 1 } });
    setStats((s) => ({ ...s, reviews: s.reviews + 1, again: s.again + (g === 'again' ? 1 : 0), quizzed: s.quizzed + 1, correct: s.correct + (o.correct ? 1 : 0) }));
    if (g === 'again') setAttempts((a) => ({ ...a, [item.id]: (a[item.id] ?? 0) + 1 }));
    advance(g === 'again' ? { id: item.id, kind: 'review' } : undefined);
  }, [item, card, update, today, advance]);

  // Keyboard: space/enter reveal, 1–4 grade.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!item || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (item.kind === 'new' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); learnNew(); return; }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, learnNew]);

  if (locked) {
    return (
      <div className="card stack">
        <StepBadge n={1}>Frequency maxxing</StepBadge>
        <p>Learn to read the script first — your words unlock when the script starter is done.</p>
        <a className="btn primary block" href={href('scripts')}>Go to script starter</a>
      </div>
    );
  }
  if (!queue) return <div className="loading">Preparing session…</div>;

  if (!item || !word) {
    const total = stats.newWords + stats.reviews;
    return (
      <div className="card stack center">
        <StepBadge n={1}>Frequency maxxing</StepBadge>
        <h1>{total ? 'Session complete 🎉' : 'Nothing due right now'}</h1>
        {total > 0 ? (
          <ul className="summary">
            <li><b>{stats.newWords}</b> new words</li>
            <li><b>{stats.reviews}</b> reviews</li>
            <li><b>{stats.quizzed ? Math.round((stats.correct / stats.quizzed) * 100) : 100}%</b> quiz accuracy ({stats.correct}/{stats.quizzed})</li>
          </ul>
        ) : (
          <p className="muted">You've done today's reviews and new words. Come back tomorrow — or move on to steps 2 and 3.</p>
        )}
        <a className="btn primary block" href={href('')}>Back to Today</a>
        <a className="btn block" href={href('words')}>Browse your words</a>
        <a className="btn block" href={href('context')}>Step 2: Context maxxing</a>
      </div>
    );
  }

  const remaining = queue.length;

  return (
    <div className="stack study">
      <div className="row-between">
        <StepBadge n={1}>Frequency maxxing</StepBadge>
        <span className="pill" aria-live="polite">{remaining} left</span>
      </div>

      {item.kind === 'new' ? (
        <div className="card flash">
          <div className="tag new">New word</div>
          <WordHead word={word} />
          {word.roman && (showRoman || settings.showRoman ? <Roman text={word.roman} force /> : (
            <button type="button" className="link-btn" onClick={() => setShowRoman(true)}>Show romanisation</button>
          ))}
          <div className="gloss">{word.gloss}</div>
          <PitchAccent pitch={word.pitch} />
          <div className="muted small">{word.pos}{word.freqRank ? ` · frequency rank #${word.freqRank}` : ''}</div>
          <Example word={word} />
          <AudioCredit audio={word.audio} />
          <button type="button" className="btn primary block" onClick={learnNew}>Got it — next</button>
          <p className="muted small center">You'll be quizzed on it at the end of this session.</p>
        </div>
      ) : (
        <ReviewQuiz
          key={item.id + ':' + (attempts[item.id] ?? 0)}
          word={word}
          card={card}
          pool={pack.words}
          direction={settings.direction}
          day={today}
          attempt={attempts[item.id] ?? 0}
          speechLang={pack.manifest.speechLang}
          autoPlayAudio={settings.autoPlayAudio}
          showRoman={settings.showRoman}
          onDone={grade}
        />
      )}
      <div className="row-between small study-links">
        <a className="muted" href={href('words')}>Browse words</a>
        <a className="muted" href={href('')}>End session</a>
      </div>
    </div>
  );
}
