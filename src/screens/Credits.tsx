import { useEffect, useState, type ReactNode } from 'react';
import { useApp } from '../state';
import { href } from '../router';
import { loadPackCredits } from '../lib/packs';
import type { Credit, CreditKind, PackManifest } from '../lib/types';

const KIND_TITLES: Record<CreditKind, string> = { native: 'Native recordings', tts: 'AI voices', data: 'Data' };
const KINDS: CreditKind[] = ['native', 'tts', 'data'];

type Loaded = { id: string; manifest?: PackManifest; credits: Credit[]; error?: string };

function Ext({ url, children }: { url?: string | null; children: ReactNode }) {
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">{children}</a> : <>{children}</>;
}

/** #/credits — sources and licences for every installed pack, plus the app itself. */
export function CreditsScreen() {
  const { index } = useApp();
  const [packs, setPacks] = useState<Loaded[] | null>(null);

  useEffect(() => {
    if (!index) return;
    let alive = true;
    Promise.all(index.packs.map((p) => loadPackCredits(p)
      .then((r): Loaded => ({ id: p.id, ...r }))
      .catch((e: Error): Loaded => ({ id: p.id, credits: [], error: e.message }))))
      .then((list) => { if (alive) setPacks(list); });
    return () => { alive = false; };
  }, [index]);

  return (
    <div className="stack credits">
      <a href={href('settings')} className="back">‹ Settings</a>
      <h1>Credits</h1>

      <section className="card stack-sm">
        <h2 className="h3">Lingo</h2>
        <p className="small">
          The method comes from Buster (<a href="https://www.instagram.com/busterlanguages/" target="_blank" rel="noopener noreferrer">@busterlanguages</a>).
          The app's code is a personal project. Content in each language pack keeps its own licence, as listed below.
        </p>
        <p className="small muted">
          Native audio comes from <a href="https://lingualibre.org/" target="_blank" rel="noopener noreferrer">Lingua Libre</a> volunteers
          on Wikimedia Commons. Each word's <i>source</i> link (on the card, under the example) opens the original file page.
          Audio marked as AI voice was generated locally with a text-to-speech model.
        </p>
      </section>

      {!packs && <div className="loading">Loading credits…</div>}
      {packs?.map((p) => {
        const entry = index?.packs.find((x) => x.id === p.id);
        return (
          <section key={p.id} className="card stack-sm" aria-labelledby={`credits-${p.id}`}>
            <h2 className="h3" id={`credits-${p.id}`}>{entry?.flag} {entry?.name ?? p.id}</h2>
            {p.error && <p className="small bad">Could not load credits: {p.error}</p>}
            {entry?.hasAudio && (
              <p className="small muted">
                Audio: {entry.audio.native} native recording{entry.audio.native === 1 ? '' : 's'}
                {entry.audio.tts > 0 && <>, {entry.audio.tts} AI voice file{entry.audio.tts === 1 ? '' : 's'}</>}.
              </p>
            )}
            {p.manifest && (
              <>
                <h3 className="h4">Sources</h3>
                <ul className="sources">
                  {p.manifest.sources.map((s) => (
                    <li key={s.name}>
                      <Ext url={s.url}>{s.name}</Ext>
                      <div className="muted small">{s.license} · {s.usedFor}</div>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {KINDS.map((kind) => {
              const list = p.credits.filter((c) => c.kind === kind);
              if (!list.length) return null;
              return (
                <div key={kind}>
                  <h3 className="h4"><span className={`kind-dot ${kind}`} aria-hidden="true" /> {KIND_TITLES[kind]}</h3>
                  <ul className="sources">
                    {list.map((c) => (
                      <li key={c.id}>
                        <Ext url={c.url}>{c.title}</Ext>
                        <div className="muted small">
                          {c.author} · <Ext url={c.licenseUrl}>{c.license}</Ext>
                          {typeof c.count === 'number' && <> · {c.count} file{c.count === 1 ? '' : 's'}</>}
                        </div>
                        {c.note && <div className="muted small">{c.note}</div>}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
