import { useEffect, useState } from 'react';
import { useApp } from './state';
import { href, navigate, useRoute } from './router';
import { Picker } from './screens/Picker';
import { Dashboard } from './screens/Dashboard';
import { Study } from './screens/Study';
import { Scripts, ScriptLessonView } from './screens/Scripts';
import { GrammarList, GrammarDetail } from './screens/Grammar';
import { Context } from './screens/Context';
import { Speak } from './screens/Speak';
import { SettingsScreen } from './screens/Settings';
import { Words } from './screens/Words';
import { TipsScreen } from './screens/Tips';
import { CreditsScreen } from './screens/Credits';
import { useSync } from './sync';

const TABS = [
  { path: '', icon: '🏠', label: 'Today' },
  { path: 'study', icon: '🧠', label: 'Words' },
  { path: 'grammar', icon: '📐', label: 'Grammar' },
  { path: 'context', icon: '📺', label: 'Context' },
  { path: 'speak', icon: '🗣️', label: 'Speak' },
];

const BADGE: Record<string, { icon: string; label: string; cls: string }> = {
  idle: { icon: '☁︎', label: 'Sync idle', cls: '' },
  syncing: { icon: '⟳', label: 'Syncing…', cls: 'syncing' },
  synced: { icon: '✓', label: 'Synced', cls: 'ok' },
  offline: { icon: '⚡', label: 'Offline: changes will sync later', cls: 'warn' },
  error: { icon: '!', label: 'Sync error', cls: 'bad' },
};

/** Small cloud-sync status indicator; renders nothing when sync is off or signed out. */
function SyncBadge() {
  const { enabled, email, state } = useSync();
  if (!enabled || !email) return null;
  const b = BADGE[state.status] ?? BADGE.idle;
  const title = state.error ? `${b.label}: ${state.error}` : b.label;
  return (
    <a className={`sync-badge ${b.cls}`} href={href('settings')} title={title} aria-label={title} role="status">
      <span aria-hidden="true">☁︎</span><span aria-hidden="true" className="sync-badge-state">{b.icon}</span>
    </a>
  );
}

function Header() {
  const { index, currentId, setCurrent } = useApp();
  const [open, setOpen] = useState(false);
  const current = index?.packs.find((p) => p.id === currentId);
  return (
    <header className="topbar">
      <a className="brand" href={href('')}>Lingo</a>
      <div className="topbar-right">
        {index && index.packs.length > 0 && (
          <div className="switcher">
            <button type="button" className="lang-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
              {current ? <><span className="flag">{current.flag}</span> {current.name}</> : 'Pick a language'} ▾
            </button>
            {open && (
              <ul className="lang-menu" role="listbox">
                {index.packs.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={p.id === currentId}
                      onClick={() => { setCurrent(p.id); setOpen(false); navigate(''); }}
                    >
                      <span className="flag">{p.flag}</span> {p.name} <span className="muted">{p.nativeName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <SyncBadge />
        <a className="icon-btn" href={href('settings')} aria-label="Settings">⚙️</a>
      </div>
    </header>
  );
}

function BottomNav({ active }: { active: string }) {
  return (
    <nav className="bottomnav" aria-label="Main">
      {TABS.map((t) => (
        <a key={t.label} href={href(t.path)} className={active === t.path ? 'active' : ''} aria-current={active === t.path ? 'page' : undefined}>
          <span aria-hidden="true">{t.icon}</span>
          <span>{t.label}</span>
        </a>
      ))}
    </nav>
  );
}

export function App() {
  const route = useRoute();
  const { index, indexError, currentId, pack, packError } = useApp();
  const [first, second] = route;

  useEffect(() => {
    document.title = pack ? `Lingo · ${pack.manifest.name}` : 'Lingo';
    document.documentElement.lang = 'en';
  }, [pack]);

  let body: React.ReactNode;
  if (indexError) {
    body = <div className="card error">Could not load language packs: {indexError}</div>;
  } else if (!index) {
    body = <div className="loading">Loading…</div>;
  } else if (first === 'settings') {
    body = <SettingsScreen />;
  } else if (first === 'credits') {
    body = <CreditsScreen />;
  } else if (first === 'pick' || !currentId) {
    body = <Picker />;
  } else if (packError) {
    body = <div className="card error">Could not load this language: {packError}</div>;
  } else if (!pack) {
    body = <div className="loading">Loading {index.packs.find((p) => p.id === currentId)?.name ?? ''}…</div>;
  } else {
    switch (first) {
      case 'study': body = <Study />; break;
      case 'words': body = <Words />; break;
      case 'tips': body = <TipsScreen />; break;
      case 'scripts': body = second ? <ScriptLessonView key={second} lessonId={second} /> : <Scripts />; break;
      case 'grammar': body = second ? <GrammarDetail id={second} /> : <GrammarList />; break;
      case 'context': body = <Context />; break;
      case 'speak': body = <Speak />; break;
      default: body = <Dashboard />;
    }
  }

  const showNav = !!pack && !!currentId && first !== 'pick';
  const active = first === 'scripts' || first === 'words' ? 'study' : first === 'tips' ? '' : first ?? '';
  return (
    <div className={`app${showNav ? ' with-nav' : ''}`}>
      <Header />
      <main className="main" key={currentId ?? "none"}>{body}</main>
      {showNav && <BottomNav active={active} />}
    </div>
  );
}
