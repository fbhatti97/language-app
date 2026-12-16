import { usePack } from '../state';
import { href } from '../router';
import { Bar, StepBadge } from '../components/ui';
import { countIntroducedOn, dueCards, newQuotaRemaining, reviewQuotaRemaining, selectNewWords } from '../lib/srs';
import {
  journey, learnerLevel, matureCount, nextUnreadGrammar, scriptLessonsRemaining, streak, suggestResource,
  unlockedPrompts, wordsLearned, wordsLocked, requiredScripts,
} from '../lib/stats';
import { diffDays } from '../lib/dates';
import { emptyDayLog } from '../lib/progress';
import { LevelBadge, TypeBadge } from './Context';
import { TipCard } from './Tips';
import { currentTipStep, pickTip } from '../lib/tips';

export function Dashboard() {
  const { pack, progress, settings, today, index, allProgress, currentId } = usePack();
  const log = progress.log[today] ?? emptyDayLog();
  const order = new Map(pack.words.map((w) => [w.id, w.order]));
  const due = Math.min(
    dueCards(progress.cards, today).filter((c) => order.has(c.id)).length,
    reviewQuotaRemaining(settings.maxReviewsPerDay, log.reviews),
  );
  const newLeft = selectNewWords(pack.words, progress.cards, newQuotaRemaining(settings.newPerDay, countIntroducedOn(progress.cards, today))).length;
  const learned = wordsLearned(progress);
  const mature = matureCount(progress);
  const j = journey(progress.startedOn, today);
  const s = streak(progress.studyDays, today);
  const locked = wordsLocked(pack, progress);
  const scriptsLeft = scriptLessonsRemaining(pack, progress);
  const grammar = nextUnreadGrammar(pack, progress);
  const grammarRead = Object.keys(progress.grammarRead).filter((id) => pack.grammar.some((g) => g.id === id)).length;
  const level = learnerLevel(learned);
  const seed = progress.startedOn ? diffDays(progress.startedOn, today) : 0;
  const resource = suggestResource(pack.resources, level, progress.favourites, seed);
  const prompts = unlockedPrompts(pack.speaking, progress.cards);
  const reqScripts = requiredScripts(pack.scripts);
  const studiedToday = progress.studyDays.includes(today);

  const minutesLogged = Object.values(progress.log).reduce((n, d) => n + (d.minutes || 0), 0);
  const tipStep = currentTipStep({ scriptsLocked: locked, wordsLearned: learned, minutesLogged });
  const tip = pickTip(pack.tips, tipStep, today);

  const others = (index?.packs ?? []).filter((p) => p.id !== currentId && allProgress[p.id]?.startedOn);

  return (
    <div className="stack">
      <section className="card stats">
        <div className="stat-row">
          <div className="stat"><b>{s}</b><span>day streak{s > 0 && (studiedToday ? ' 🔥' : ' · study today!')}</span></div>
          <div className="stat"><b>{learned}</b><span>words learned</span></div>
          <div className="stat"><b>{mature}</b><span>mature (≥21d)</span></div>
        </div>
        <div className="journey">
          <div className="journey-label"><b>{j.label}</b></div>
          <Bar value={j.progress} marker={j.minMarker} label="Journey progress across 12 months" />
          <div className="journey-scale muted"><span>Day 1</span><span>3 months</span><span>12 months</span></div>
        </div>
      </section>

      {tip && <TipCard tip={tip} step={tip.step} />}

      {/* Step 1 */}
      <section className="card step">
        <StepBadge n={1}>Frequency maxxing</StepBadge>
        <p className="quote">“Languages are built very asymmetrically” — learn the most common words first, plus the essential grammar.</p>
        {locked ? (
          <>
            <p>
              First, learn to read: <b>{reqScripts.map((x) => x.name).join(', ')}</b>. {scriptsLeft} lesson{scriptsLeft === 1 ? '' : 's'} left
              before your first words.
            </p>
            <a className="btn primary block" href={href('scripts')}>Start script starter</a>
          </>
        ) : (
          <>
            <div className="mini-stats">
              <div><b>{due}</b> reviews due</div>
              <div><b>{newLeft}</b> new words left today</div>
            </div>
            {due + newLeft > 0 ? (
              <a className="btn primary block" href={href('study')}>Start session</a>
            ) : (
              <p className="ok">✓ Words done for today. Come back tomorrow{pack.words.length === learned ? ' — you have learned every word in this pack!' : '.'}</p>
            )}
          </>
        )}
        <div className="sub">
          <div className="sub-title">Grammar {grammarRead}/{pack.grammar.length}</div>
          {grammar ? (
            <a className="row-link" href={href(`grammar/${grammar.id}`)}>
              <span><b>Next:</b> {grammar.title}<br /><small className="muted">{grammar.summary}</small></span><span aria-hidden="true">›</span>
            </a>
          ) : (
            <p className="ok">✓ All grammar points read. <a href={href('grammar')}>Review them</a></p>
          )}
        </div>
        {learned > 0 && (
          <a className="row-link subtle" href={href('words')}><span>Browse your words ({learned})</span><span aria-hidden="true">›</span></a>
        )}
        {pack.scripts.length > 0 && !locked && (
          <a className="row-link subtle" href={href('scripts')}><span>Writing system lessons</span><span aria-hidden="true">›</span></a>
        )}
      </section>

      {/* Step 2 */}
      <section className="card step">
        <StepBadge n={2}>Context maxxing</StepBadge>
        <p className="quote">See the language used in real life — easy content you can mostly understand.</p>
        {resource && (
          <div className="resource-suggest">
            <div className="badges"><TypeBadge type={resource.type} /><LevelBadge level={resource.level} /></div>
            <b>{resource.title}</b>
            <p className="muted small">{resource.description}</p>
            <a className="btn block" href={resource.links[0].url} target="_blank" rel="noopener noreferrer">Open {resource.links[0].label} ↗</a>
          </div>
        )}
        <div className="row-between">
          <span className="muted">{log.minutes} min watched/listened today</span>
          <a href={href('context')}>All resources ›</a>
        </div>
      </section>

      {/* Step 3 */}
      <section className="card step">
        <StepBadge n={3}>Activate everything</StepBadge>
        <p className="quote">Speaking helps you use what you already know. You'll be bad at first — accept it.</p>
        <p><b>{prompts.length}</b> of {pack.speaking.length} speaking prompts unlocked{prompts.length === 0 && ' — learn a few words first'}.</p>
        <a className={`btn block${learned === 0 ? ' disabled' : ''}`} href={href('speak')} aria-disabled={learned === 0}>Practise speaking</a>
      </section>

      {others.length > 0 && (
        <section className="card">
          <h2 className="h3">Your other languages</h2>
          <ul className="plain">
            {others.map((p) => {
              const op = allProgress[p.id];
              return (
                <li key={p.id} className="row-between">
                  <span><span className="flag">{p.flag}</span> {p.name}</span>
                  <span className="muted small">
                    {Object.keys(op.cards).length} words · streak {streak(op.studyDays, today)} · {journey(op.startedOn, today).label.split(' · ')[0]}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <p className="credit muted small">Method: Buster (@busterlanguages) — “repeat these three steps for about 3 to 12 months.”</p>
      <p className="credit small"><a href={href('credits')}>Credits &amp; licences</a></p>
    </div>
  );
}
