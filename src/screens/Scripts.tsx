import { useMemo, useState } from 'react';
import { usePack } from '../state';
import { href, navigate } from '../router';
import { ListenButton, StepBadge, TargetText, usePlayAudio } from '../components/ui';
import { buildQuiz, type QuizQuestion } from '../lib/quiz';
import { scriptLessonsRemaining, wordsLocked } from '../lib/stats';

export function Scripts() {
  const { pack, progress, update } = usePack();
  const locked = wordsLocked(pack, progress);
  const left = scriptLessonsRemaining(pack, progress);

  const skip = () => {
    if (window.confirm('Skip the script starter? Only do this if you can already read this script. You can still open the lessons any time.')) {
      update((p) => ({ ...p, scriptsSkipped: true }));
      navigate('');
    }
  };

  if (!pack.scripts.length) return <div className="card">This language has no writing-system lessons.</div>;

  return (
    <div className="stack">
      <StepBadge n={1}>Frequency maxxing · script starter</StepBadge>
      {locked && (
        <div className="card notice">
          <p>Learn to read first: finish the required lessons below ({left} left) and your first words unlock.</p>
          <button type="button" className="btn block" onClick={skip}>Skip — I already know this script</button>
        </div>
      )}
      {pack.scripts.map((s) => (
        <section key={s.id} className="card">
          <h2>{s.name} {s.required ? <span className="pill">required</span> : <span className="pill muted">optional</span>}</h2>
          <p className="muted">{s.intro}</p>
          <ol className="lesson-list">
            {s.lessons.map((l) => {
              const done = !!progress.scriptLessonsDone[l.id];
              return (
                <li key={l.id}>
                  <a className="row-link" href={href(`scripts/${l.id}`)}>
                    <span>{done ? '✅' : '⬜'} {l.title} <small className="muted">· {l.items.length} symbols</small></span>
                    <span aria-hidden="true">›</span>
                  </a>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

function Quiz({ questions, onFinish }: { questions: QuizQuestion[]; onFinish: (score: number) => void }) {
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [correct, setCorrect] = useState(0);
  const q = questions[i];
  const choose = (c: string) => {
    if (picked) return;
    setPicked(c);
    if (c === q.answer) setCorrect((n) => n + 1);
  };
  const next = () => {
    if (i + 1 >= questions.length) onFinish(correct);
    else { setI(i + 1); setPicked(null); }
  };
  return (
    <div className="card quiz center">
      <div className="muted small">Question {i + 1} of {questions.length}</div>
      <div className="symbol huge"><TargetText>{q.symbol}</TargetText></div>
      <div className="choices">
        {q.choices.map((c) => (
          <button
            key={c}
            type="button"
            className={`btn choice${picked ? (c === q.answer ? ' right' : c === picked ? ' wrong' : '') : ''}`}
            onClick={() => choose(c)}
            disabled={!!picked && c !== picked && c !== q.answer}
          >
            {c}
          </button>
        ))}
      </div>
      {picked && (
        <button type="button" className="btn primary block" onClick={next} autoFocus>
          {picked === q.answer ? 'Correct! ' : `It's “${q.answer}”. `}{i + 1 >= questions.length ? 'See score' : 'Next'}
        </button>
      )}
    </div>
  );
}

export function ScriptLessonView({ lessonId }: { lessonId: string }) {
  const { pack, progress, update, today, settings } = usePack();
  const playItem = usePlayAudio();
  const found = useMemo(() => {
    for (const s of pack.scripts) {
      const idx = s.lessons.findIndex((l) => l.id === lessonId);
      if (idx >= 0) return { script: s, lesson: s.lessons[idx], next: s.lessons[idx + 1] ?? pack.scripts[pack.scripts.indexOf(s) + 1]?.lessons[0] };
    }
    return null;
  }, [pack, lessonId]);
  const [mode, setMode] = useState<'learn' | 'quiz' | 'result'>('learn');
  const [score, setScore] = useState(0);
  const [quizKey, setQuizKey] = useState(0);
  const questions = useMemo(
    () => (found ? buildQuiz(found.lesson.items, found.script.lessons.flatMap((l) => l.items)) : []),
    [found, quizKey],
  );

  if (!found) return <div className="card">Lesson not found. <a href={href('scripts')}>Back to lessons</a></div>;
  const { script, lesson, next } = found;
  const done = !!progress.scriptLessonsDone[lesson.id];

  const markDone = () => {
    update((p) => ({ ...p, scriptLessonsDone: { ...p.scriptLessonsDone, [lesson.id]: p.scriptLessonsDone[lesson.id] ?? today } }), { studied: true });
  };

  return (
    <div className="stack">
      <a href={href('scripts')} className="back">‹ {script.name}</a>
      <h1>{lesson.title} {done && <span className="pill ok">done</span>}</h1>
      {mode === 'learn' && (
        <>
          <p>{lesson.explanation}</p>
          <div className="symbol-grid">
            {lesson.items.map((it) => (
              <div key={it.symbol} className="card symbol-card">
                <button type="button" className="symbol-btn" onClick={() => void playItem({ text: it.symbol, audio: it.audio })} aria-label={`Hear ${it.symbol} (${it.roman})`}>
                  <TargetText>{it.symbol}</TargetText>
                </button>
                <div className="symbol-roman">{it.roman} {it.example && <ListenButton text={it.example.text} audio={it.example.audio} small label="Listen to the example" />}</div>
                {it.hint && <div className="muted small">{it.hint}</div>}
                {it.example && (
                  <div className="symbol-example">
                    <TargetText>{it.example.text}</TargetText>
                    {settings.showReadings && it.example.reading && it.example.reading !== it.example.text && <span className="muted"> · <span lang={pack.manifest.speechLang}>{it.example.reading}</span></span>}
                    {it.example.roman && <span className="muted"> · {it.example.roman}</span>}
                    {it.example.gloss && <div className="small">{it.example.gloss}</div>}
                  </div>
                )}
              </div>
            ))}
          </div>
          <button type="button" className="btn primary block" onClick={() => { setQuizKey((k) => k + 1); setMode('quiz'); }}>Quick quiz</button>
          {!done && <button type="button" className="link-btn center" onClick={markDone}>Mark done without quiz</button>}
        </>
      )}
      {mode === 'quiz' && <Quiz key={quizKey} questions={questions} onFinish={(s) => { setScore(s); setMode('result'); markDone(); }} />}
      {mode === 'result' && (
        <div className="card center stack">
          <h2>{score} / {questions.length} correct</h2>
          <p className="muted">{score === questions.length ? 'Perfect!' : score / questions.length >= 0.7 ? 'Nice — keep going.' : "You'll get it. Review the symbols and try again."}</p>
          <p className="ok">✓ Lesson marked done</p>
          {next ? (
            <a className="btn primary block" href={href(`scripts/${next.id}`)}>Next lesson: {next.title}</a>
          ) : (
            <a className="btn primary block" href={href(wordsLocked(pack, progress) ? 'scripts' : 'study')}>
              {wordsLocked(pack, progress) ? 'Back to lessons' : 'Start learning words'}
            </a>
          )}
          <button type="button" className="btn block" onClick={() => { setQuizKey((k) => k + 1); setMode('quiz'); }}>Retry quiz</button>
          <button type="button" className="btn block" onClick={() => setMode('learn')}>Review symbols</button>
        </div>
      )}
    </div>
  );
}
