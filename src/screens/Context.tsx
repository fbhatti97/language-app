import { usePack } from '../state';
import { StepBadge } from '../components/ui';
import { LEVELS, type Level, type ResourceType } from '../lib/types';
import { learnerLevel, wordsLearned } from '../lib/stats';
import { emptyDayLog } from '../lib/progress';

const TYPE_LABEL: Record<ResourceType, string> = { youtube: '▶ YouTube', podcast: '🎧 Podcast', course: '📘 Course' };
const LEVEL_LABEL: Record<Level, string> = { superbeginner: 'Superbeginner', beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };

export function TypeBadge({ type }: { type: ResourceType }) {
  return <span className={`badge type-${type}`}>{TYPE_LABEL[type] ?? type}</span>;
}
export function LevelBadge({ level }: { level: Level }) {
  return <span className={`badge level-${level}`}>{LEVEL_LABEL[level] ?? level}</span>;
}

export function Context() {
  const { pack, progress, update, today } = usePack();
  const name = pack.manifest.name;
  const q = encodeURIComponent(`${name} comprehensible input`);
  const minutes = (progress.log[today] ?? emptyDayLog()).minutes;
  const myLevel = learnerLevel(wordsLearned(progress));

  const toggleFav = (id: string) =>
    update((p) => ({ ...p, favourites: p.favourites.includes(id) ? p.favourites.filter((f) => f !== id) : [...p.favourites, id] }));
  const addMinutes = (n: number) => update((p) => p, { studied: n > 0, log: { minutes: n } });

  return (
    <div className="stack">
      <StepBadge n={2}>Context maxxing</StepBadge>
      <section className="card stack">
        <p className="quote">
          “Go on to YouTube and search <b>{name.toLowerCase()} comprehensible input</b> and do the same for podcasts.” Watch easy content
          you can mostly understand, so your brain picks up patterns and new words naturally.
        </p>
        <a className="btn primary block" href={`https://www.youtube.com/results?search_query=${q}`} target="_blank" rel="noopener noreferrer">
          Search YouTube: “{name} comprehensible input” ↗
        </a>
        <div className="row-gap">
          <a className="btn" href={`https://open.spotify.com/search/${q}/podcasts`} target="_blank" rel="noopener noreferrer">Spotify podcasts ↗</a>
          <a className="btn" href={`https://podcasts.apple.com/search?term=${q}`} target="_blank" rel="noopener noreferrer">Apple Podcasts ↗</a>
        </div>
      </section>

      <section className="card">
        <div className="row-between">
          <span><b>{minutes}</b> min watched/listened today</span>
          {minutes > 0 && <button type="button" className="link-btn" onClick={() => addMinutes(-Math.min(5, minutes))}>−5</button>}
        </div>
        <div className="row-gap">
          {[5, 10, 15, 30].map((n) => (
            <button key={n} type="button" className="btn" onClick={() => addMinutes(n)}>+{n} min</button>
          ))}
        </div>
      </section>

      {LEVELS.map((level) => {
        const list = pack.resources.filter((r) => r.level === level);
        if (!list.length) return null;
        const sorted = [...list].sort((a, b) => Number(progress.favourites.includes(b.id)) - Number(progress.favourites.includes(a.id)));
        return (
          <section key={level} className="stack-sm">
            <h2 className="h3">{LEVEL_LABEL[level]} {level === myLevel && <span className="pill">your level</span>}</h2>
            {sorted.map((r) => {
              const fav = progress.favourites.includes(r.id);
              return (
                <article key={r.id} className="card resource">
                  <div className="row-between">
                    <div className="badges"><TypeBadge type={r.type} /></div>
                    <button type="button" className="icon-btn" aria-pressed={fav} aria-label={fav ? `Unfavourite ${r.title}` : `Favourite ${r.title}`} onClick={() => toggleFav(r.id)}>
                      {fav ? '★' : '☆'}
                    </button>
                  </div>
                  <h3>{r.title}</h3>
                  <p className="muted small">{r.description}</p>
                  <div className="row-gap">
                    {r.links.map((l) => (
                      <a key={l.url} className="btn" href={l.url} target="_blank" rel="noopener noreferrer">{l.label} ↗</a>
                    ))}
                  </div>
                </article>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
