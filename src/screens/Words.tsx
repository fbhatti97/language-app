import { useState } from 'react';
import { usePack } from '../state';
import { href } from '../router';
import { ListenButton, Roman, StepBadge, WordText } from '../components/ui';

/** Browse view: the words you've learned (or the whole pack), each with a Listen button. */
export function Words() {
  const { pack, progress } = usePack();
  const learned = pack.words.filter((w) => progress.cards[w.id]);
  const [mode, setMode] = useState<'learned' | 'all'>(learned.length ? 'learned' : 'all');
  const list = mode === 'learned' ? learned : pack.words;
  return (
    <div className="stack">
      <a href={href('study')} className="back">‹ Study</a>
      <StepBadge n={1}>Frequency maxxing · words</StepBadge>
      <div className="segmented" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'learned'} className={mode === 'learned' ? 'on' : ''} onClick={() => setMode('learned')}>
          Learned ({learned.length})
        </button>
        <button type="button" role="tab" aria-selected={mode === 'all'} className={mode === 'all' ? 'on' : ''} onClick={() => setMode('all')}>
          All ({pack.words.length})
        </button>
      </div>
      {list.length === 0 ? (
        <div className="card">No words learned yet. <a href={href('study')}>Start a session</a>.</div>
      ) : (
        <ul className="word-list card">
          {list.map((w) => (
            <li key={w.id} className={progress.cards[w.id] ? 'learned' : ''}>
              <div className="word-main">
                <WordText text={w.word} reading={w.reading} />
                <Roman text={w.roman} />
                <div className="muted small">{w.gloss}</div>
              </div>
              <ListenButton text={w.word} audio={w.audio} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
