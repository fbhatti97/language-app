import { useApp } from '../state';
import { navigate } from '../router';

export function Picker() {
  const { index, setCurrent, allProgress, currentId } = useApp();
  if (!index) return null;
  return (
    <div className="stack">
      <section className="hero">
        <h1>{currentId ? 'Switch language' : 'Which language are you learning?'}</h1>
        <p className="muted">
          Lingo turns Buster's 3-step method into a daily routine: <b>frequency maxxing</b>, <b>context maxxing</b>,{' '}
          <b>activate everything</b>. “Repeat these three steps for about 3 to 12 months.”
        </p>
      </section>
      {index.packs.length === 0 && <div className="card">No language packs found. Add one under <code>packs/</code> and rebuild.</div>}
      <ul className="pick-list">
        {index.packs.map((p) => {
          const learned = Object.keys(allProgress[p.id]?.cards ?? {}).length;
          return (
            <li key={p.id}>
              <button type="button" className="pick" onClick={() => { setCurrent(p.id); navigate(''); }}>
                <span className="flag big-flag">{p.flag}</span>
                <span className="pick-text">
                  <b>{p.name}</b> <span className="muted">{p.nativeName}</span>
                  <small className="muted">
                    {p.counts.words} words · {p.counts.grammar} grammar points · {p.counts.resources} resources
                    {p.counts.scriptLessons > 0 && ` · ${p.counts.scriptLessons} script lessons`}
                  </small>
                  {learned > 0 && <small className="ok">{learned} words learned</small>}
                </span>
                <span aria-hidden="true">›</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
