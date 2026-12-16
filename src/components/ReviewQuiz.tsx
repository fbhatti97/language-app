import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioCredit, ListenButton, PitchAccent, Roman, TargetText, usePlayAudio, WordText } from './ui';
import { buildQuizCard, gradeResult, isChoiceMode, isTypedMode, matchTyped, type MatchResult, type QuizCard } from '../lib/reviewQuiz';
import type { CardState, Grade } from '../lib/srs';
import type { Word } from '../lib/types';
import type { CardDirection } from '../lib/progress';

export interface QuizOutcome {
  grade: Grade;
  /** counted as right for session accuracy (includes "almost" and the override) */
  correct: boolean;
  almost: boolean;
}

interface Props {
  word: Word;
  card: CardState | undefined;
  pool: Word[];
  direction: CardDirection;
  day: string;
  attempt: number;
  speechLang: string;
  autoPlayAudio: boolean;
  showRoman: boolean;
  onDone(o: QuizOutcome): void;
}

interface Answer {
  result: MatchResult;
  pickedId?: string;
  typed?: string;
  elapsedMs: number;
  grade: Grade;
  overridden?: boolean;
}

const PROMPT: Record<QuizCard['mode'], string> = {
  'mc-meaning': 'What does this word mean?',
  'mc-word': 'Which word means this?',
  'listen-meaning': 'Listen, then pick the meaning.',
  'listen-word': 'Listen, then pick the word you heard.',
  'type-word': 'Type the word for this.',
  'type-meaning': 'Type the meaning in English.',
};

export function ReviewQuiz({ word, card, pool, direction, day, attempt, speechLang, autoPlayAudio, showRoman, onDone }: Props) {
  const quiz = useMemo(() => buildQuizCard(card, word, pool, direction, day, attempt), [card, word, pool, direction, day, attempt]);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [typed, setTyped] = useState('');
  const startRef = useRef(Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const play = usePlayAudio();
  const listen = quiz.mode.startsWith('listen-');

  // New card: reset timer, play audio for listening cards, focus typed input.
  useEffect(() => {
    startRef.current = Date.now();
    if (listen) void play({ text: word.word, audio: word.audio });
    if (isTypedMode(quiz.mode)) inputRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz]);

  const finish = useCallback((result: MatchResult, extra: { pickedId?: string; typed?: string }) => {
    if (answer) return;
    const elapsedMs = Date.now() - startRef.current;
    const correct = result !== 'wrong';
    const grade = gradeResult({ correct, almost: result === 'almost', elapsedMs, typed: isTypedMode(quiz.mode) });
    setAnswer({ result, elapsedMs, grade, ...extra });
    // Feedback: play the word's audio.
    if (autoPlayAudio || listen) void play({ text: word.word, audio: word.audio, auto: true });
  }, [answer, quiz.mode, autoPlayAudio, listen, play, word]);

  const pick = (c: Word) => finish(c.id === word.id ? 'correct' : 'wrong', { pickedId: c.id });
  const submitTyped = () => { if (typed.trim()) finish(matchTyped(typed, word, quiz.answerLang, speechLang), { typed: typed.trim() }); };
  const override = () => setAnswer((a) => (a ? { ...a, overridden: true, grade: 'good' } : a));
  const next = () => {
    if (!answer) return;
    const correct = answer.result !== 'wrong' || !!answer.overridden;
    onDone({ grade: answer.grade, correct, almost: answer.result === 'almost' });
  };

  const fbRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!answer) return;
    nextRef.current?.focus({ preventScroll: true });
    // Keep the verdict and Next in view on a phone.
    fbRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [answer]);

  // Keyboard: 1–4 pick an option, Enter = Next after answering.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && answer) { e.preventDefault(); next(); return; }
      if (!answer && isChoiceMode(quiz.mode) && /^[1-4]$/.test(e.key) && (e.target as HTMLElement)?.tagName !== 'INPUT') {
        const c = quiz.choices[Number(e.key) - 1];
        if (c) pick(c);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const wantsWord = quiz.mode === 'mc-word' || quiz.mode === 'listen-word';
  const ok = answer && (answer.result !== 'wrong' || answer.overridden);

  return (
    <div className="card flash rq" data-mode={quiz.mode}>
      <div className="tag">{card?.status === 'review' ? 'Review' : 'Learning'} · quiz</div>
      <p className="rq-prompt">{PROMPT[quiz.mode]}</p>

      <div className="rq-cue">
        {listen && (
          <button type="button" className="btn rq-play" onClick={() => void play({ text: word.word, audio: word.audio })} aria-label="Play the word again">
            <span aria-hidden="true">🔊</span> Play again
          </button>
        )}
        {quiz.mode === 'mc-meaning' && <div className="flash-word"><WordText big text={word.word} reading={word.reading} /> <ListenButton text={word.word} audio={word.audio} /></div>}
        {quiz.mode === 'type-meaning' && (
          <div className="flash-word"><WordText big text={word.word} reading={word.reading} /> {answer && <ListenButton text={word.word} audio={word.audio} />}</div>
        )}
        {(quiz.mode === 'mc-word' || quiz.mode === 'type-word') && <div className="gloss big">{word.gloss}</div>}
      </div>

      {isChoiceMode(quiz.mode) && (
        <div className={'choices rq-choices' + (wantsWord ? ' target' : '')} role="group" aria-label="Answer options">
          {quiz.choices.map((c, i) => {
            let cls = 'btn choice';
            if (answer) {
              if (c.id === word.id) cls += ' right';
              else if (c.id === answer.pickedId) cls += ' wrong';
              else cls += ' dim';
            }
            return (
              <button key={c.id} type="button" className={cls} disabled={!!answer} onClick={() => pick(c)} data-correct={c.id === word.id ? '1' : '0'}>
                <small className="rq-num" aria-hidden="true">{i + 1}</small>
                {wantsWord ? <TargetText>{c.word}</TargetText> : <span>{c.gloss}</span>}
              </button>
            );
          })}
        </div>
      )}

      {isTypedMode(quiz.mode) && (
        <form className="rq-typed" onSubmit={(e) => { e.preventDefault(); if (answer) next(); else submitTyped(); }}>
          <input
            ref={inputRef}
            className={'rq-input' + (answer ? (ok ? ' right' : ' wrong') : '')}
            type="text"
            value={answer?.typed ?? typed}
            onChange={(e) => setTyped(e.target.value)}
            readOnly={!!answer}
            lang={quiz.answerLang === 'english' ? 'en' : speechLang}
            autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            enterKeyHint={answer ? 'next' : 'done'}
            placeholder={quiz.answerLang === 'english' ? 'Meaning in English' : 'Type the word'}
            aria-label={quiz.answerLang === 'english' ? 'Your answer: the meaning in English' : 'Your answer: the word'}
          />
          {!answer && <button type="submit" className="btn primary" disabled={!typed.trim()}>Check</button>}
        </form>
      )}

      <div className="rq-feedback" aria-live="polite" ref={fbRef}>
        {answer && (
          <>
            <p className={'rq-verdict ' + (ok ? (answer.result === 'almost' && !answer.overridden ? 'almost' : 'ok') : 'bad')}>
              {answer.overridden ? '✓ Marked as correct' : answer.result === 'correct' ? '✓ Correct!' : answer.result === 'almost' ? '≈ Almost — check the spelling' : '✗ Not quite'}
            </p>
            {isTypedMode(quiz.mode) && answer.result !== 'correct' && !answer.overridden && (
              <p className="small">You wrote: <b>{answer.typed}</b></p>
            )}
            <div className="rq-answer">
              <div className="flash-word"><WordText text={word.word} reading={word.reading} /> <ListenButton text={word.word} audio={word.audio} small /></div>
              {word.roman && (showRoman || answer.result !== 'correct') && <Roman text={word.roman} force />}
              <div className="gloss">{word.gloss}</div>
              <PitchAccent pitch={word.pitch} />
            </div>
            {word.example?.text && (
              <div className="example">
                <div className="example-line"><TargetText>{word.example.text}</TargetText> <ListenButton text={word.example.text} audio={word.example.audio} small label="Listen to example" /></div>
                <div className="muted">{word.example.translation}</div>
              </div>
            )}
            <p className="muted small rq-grade">Rated <b>{answer.grade[0].toUpperCase() + answer.grade.slice(1)}</b>{answer.grade === 'again' ? ' · you’ll see it again this session' : ''}</p>
            {isTypedMode(quiz.mode) && answer.result === 'wrong' && !answer.overridden && (
              <button type="button" className="link-btn rq-override" onClick={override}>I was actually right</button>
            )}
            <AudioCredit audio={word.audio} />
            <button ref={nextRef} type="button" className="btn primary block rq-next" onClick={next}>Next</button>
          </>
        )}
      </div>
    </div>
  );
}

