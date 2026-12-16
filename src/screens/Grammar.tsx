import { usePack } from '../state';
import { href } from '../router';
import { ListenButton, ReadingLine, Roman, StepBadge, TargetText } from '../components/ui';

export function GrammarList() {
  const { pack, progress } = usePack();
  const read = pack.grammar.filter((g) => progress.grammarRead[g.id]).length;
  return (
    <div className="stack">
      <StepBadge n={1}>Frequency maxxing · grammar</StepBadge>
      <p className="quote">Just the essential grammar rules — the ones “that don't bore you to death”. {read}/{pack.grammar.length} read.</p>
      <ol className="lesson-list card">
        {pack.grammar.map((g) => (
          <li key={g.id}>
            <a className="row-link" href={href(`grammar/${g.id}`)}>
              <span>{progress.grammarRead[g.id] ? '✅' : '⬜'} <b>{g.title}</b><br /><small className="muted">{g.summary}</small></span>
              <span aria-hidden="true">›</span>
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function GrammarDetail({ id }: { id: string }) {
  const { pack, progress, update, today } = usePack();
  const idx = pack.grammar.findIndex((g) => g.id === id);
  const g = pack.grammar[idx];
  if (!g) return <div className="card">Grammar point not found. <a href={href('grammar')}>All grammar</a></div>;
  const read = !!progress.grammarRead[g.id];
  const next = pack.grammar.slice(idx + 1).find((x) => !progress.grammarRead[x.id]) ?? pack.grammar[idx + 1];

  const toggle = () =>
    update((p) => {
      const gr = { ...p.grammarRead };
      if (gr[g.id]) delete gr[g.id]; else gr[g.id] = today;
      return { ...p, grammarRead: gr };
    }, { studied: !read });

  return (
    <div className="stack">
      <a href={href('grammar')} className="back">‹ All grammar</a>
      <article className="card stack">
        <h1>{g.title}</h1>
        <p className="lead">{g.summary}</p>
        <p>{g.explanation}</p>
        <div className="pattern"><span className="muted small">Pattern</span><code>{g.pattern}</code></div>
        <h2 className="h3">Examples</h2>
        <ul className="examples">
          {g.examples.map((ex, i) => (
            <li key={i}>
              <div className="example-line"><TargetText>{ex.text}</TargetText> <ListenButton text={ex.text} audio={ex.audio} small /></div>
              <ReadingLine text={ex.text} reading={ex.reading} />
              <Roman text={ex.roman} />
              <div className="muted">{ex.translation}</div>
            </li>
          ))}
        </ul>
        <button type="button" className={`btn block ${read ? '' : 'primary'}`} onClick={toggle}>
          {read ? '✓ Read — mark as unread' : 'Mark as read'}
        </button>
        {next && <a className="btn block" href={href(`grammar/${next.id}`)}>Next: {next.title}</a>}
      </article>
    </div>
  );
}
