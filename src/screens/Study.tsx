import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePack } from '../state';
import { href } from '../router';
import { AudioCredit, ListenButton, PitchAccent, ReadingLine, Roman, StepBadge, TargetText, usePlayAudio, WordText } from '../components/ui';
import { newCard, planSession, previewIntervals, schedule, type Grade } from '../lib/srs';
import { wordsLocked } from '../lib/stats';
import { emptyDayLog } from '../lib/progress';
import type { Word } from '../lib/types';

type Item = { id: string; kind: 'new' | 'review' };

const GRADE_UI: { g: Grade; label: string; key: string }[] = [
  { g: 'again', label: 'Again', key: '1' },
  { g: 'hard', label: 'Hard', key: '2' },
  { g: 'good', label: 'Good', key: '3' },
  { g: 'easy', label: 'Easy', key: '4' },
];

function fmtInterval(days: number) {
  if (days <= 0) return 'today';
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.round(days / 30)}mo`;
  return `${(days / 365).toFixed(1)}y`;
}

/** Deterministic per-card/day coin flip for "mixed" direction. */
function isReverse(direction: string, id: string, day: string) {
  if (direction !== 'mixed') return direction === 'reverse';
  let h = 0;
  for (const ch of id + day) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (h & 1) === 1;
}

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
  const [revealed, setRevealed] = useState(false);
  const [showRoman, setShowRoman] = useState(false);
  const [stats, setStats] = useState({ newWords: 0, reviews: 0, again: 0 });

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
  const reverse = item ? isReverse(settings.direction, item.id, today) : false;

  // Auto-play: new cards when they appear, reviews on reveal (from the tap).
  const playItem = usePlayAudio();
  const autoPlay = useCallback((w: Word | undefined) => {
    if (w && settings.autoPlayAudio) void playItem({ text: w.word, audio: w.audio, auto: true });
  }, [settings.autoPlayAudio, playItem]);
  const reveal = useCallback(() => { setRevealed(true); autoPlay(word); }, [autoPlay, word]);
  const autoKey = item && item.kind === 'new' ? item.id : null;
  useEffect(() => {
    if (autoKey) autoPlay(words.get(autoKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoKey]);

  const advance = useCallback((requeue?: Item) => {
    setQueue((q) => (q ? [...q.slice(1), ...(requeue ? [requeue] : [])] : q));
    setRevealed(false);
    setShowRoman(false);
  }, []);

  const learnNew = useCallback(() => {
    if (!item) return;
    update((p) => (p.cards[item.id] ? p : { ...p, cards: { ...p.cards, [item.id]: newCard(item.id, today) } }), { studied: true, log: { newWords: 1 } });
    setStats((s) => ({ ...s, newWords: s.newWords + 1 }));
    advance({ id: item.id, kind: 'review' }); // test it at the end of the session
  }, [item, update, today, advance]);

  const grade = useCallback((g: Grade) => {
    if (!item || !card) return;
    update((p) => ({ ...p, cards: { ...p.cards, [item.id]: schedule(p.cards[item.id] ?? card, g, today) } }), { studied: true, log: { reviews: 1 } });
    setStats((s) => ({ ...s, reviews: s.reviews + 1, again: s.again + (g === 'again' ? 1 : 0) }));
    advance(g === 'again' ? { id: item.id, kind: 'review' } : undefined);
  }, [item, card, update, today, advance]);

  // Keyboard: space/enter reveal, 1–4 grade.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!item || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (item.kind === 'new' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); learnNew(); return; }
      if (item.kind === 'review' && !revealed && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); reveal(); return; }
      const gu = GRADE_UI.find((x) => x.key === e.key);
      if (gu && revealed && item.kind === 'review') grade(gu.g);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, revealed, learnNew, grade, reveal]);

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
            <li><b>{stats.reviews ? Math.round(((stats.reviews - stats.again) / stats.reviews) * 100) : 100}%</b> remembered</li>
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
  const preview = card ? previewIntervals(card, today) : null;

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
        <div className="card flash">
          <div className="tag">{card?.status === 'review' ? 'Review' : 'Learning'}{reverse ? ' · meaning → word' : ''}</div>
          {reverse ? (
            <div className="gloss big">{word.gloss}</div>
          ) : (
            <>
              <WordHead word={word} />
              {word.roman && !revealed && (showRoman ? <Roman text={word.roman} force /> : (
                <button type="button" className="link-btn" onClick={() => setShowRoman(true)}>Show romanisation</button>
              ))}
            </>
          )}
          {!revealed ? (
            <button type="button" className="btn primary block reveal" onClick={reveal}>Tap to reveal</button>
          ) : (
            <>
              <hr />
              {reverse ? (
                <WordHead word={word} />
              ) : (
                <div className="gloss">{word.gloss}</div>
              )}
              <Roman text={word.roman} />
              <PitchAccent pitch={word.pitch} />
              <Example word={word} />
              <div className="grades" role="group" aria-label="How well did you remember?">
                {GRADE_UI.map(({ g, label }) => (
                  <button key={g} type="button" className={`btn grade ${g}`} onClick={() => grade(g)}>
                    {label}
                    {preview && <small>{fmtInterval(preview[g])}</small>}
                  </button>
                ))}
              </div>
              <AudioCredit audio={word.audio} />
            </>
          )}
        </div>
      )}
      <div className="row-between small study-links">
        <a className="muted" href={href('words')}>Browse words</a>
        <a className="muted" href={href('')}>End session</a>
      </div>
    </div>
  );
}
