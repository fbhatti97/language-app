import { usePack } from '../state';
import { href } from '../router';
import { groupTips, STEP_TITLES } from '../lib/tips';
import type { Tip, TipStep } from '../lib/types';

export function TipCard({ tip, step }: { tip: Tip; step: TipStep }) {
  return (
    <section className="card tip" aria-labelledby="tip-h">
      <div className="row-between">
        <span className="tip-label">💡 Tip <span className="muted small">· {STEP_TITLES[step]}</span></span>
        <a className="small" href={href('tips')}>All tips ›</a>
      </div>
      <h2 className="h3" id="tip-h">{tip.title}</h2>
      <p className="small">{tip.body}</p>
    </section>
  );
}

/** #/tips — every tip for the current language, grouped by step. */
export function TipsScreen() {
  const { pack } = usePack();
  const groups = groupTips(pack.tips);
  return (
    <div className="stack">
      <a href={href('')} className="back">‹ Today</a>
      <h1>{pack.manifest.flag} {pack.manifest.name} tips</h1>
      {groups.length === 0 && <div className="card">This language pack has no tips yet.</div>}
      {groups.map((g) => (
        <section key={g.step} className="card stack-sm">
          <h2 className="h3">{g.title}</h2>
          {g.tips.map((t) => (
            <div key={t.id} className="tip-item">
              <b>{t.title}</b>
              <p className="small">{t.body}</p>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
