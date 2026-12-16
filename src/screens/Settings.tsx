import { useEffect, useRef, useState } from 'react';
import { useApp } from '../state';
import { href } from '../router';
import { NEW_PER_DAY_MAX, NEW_PER_DAY_MIN } from '../lib/srs';
import {
  loadAllProgress, loadSettingsUpdatedAt, makeBackup, parseBackup, resetAll, resetLanguage, restoreBackup, type Backup, type CardDirection,
} from '../lib/progress';
import { makeSyncData } from '../lib/sync';
import { useSync, type CodeKind } from '../sync';
import { isCompleteCode, normalizeCode, shouldAutoSubmit, RESEND_COOLDOWN_S } from '../lib/authCode';
import { hasVoiceFor, ttsSupported } from '../lib/speech';
import { Bar } from '../components/ui';
import { AUDIO_RATES, type AudioRate } from '../lib/progress';
import {
  cacheSupported, countCached, downloadAudio, formatMB, packAudioRefs, packAudioUrls, removeAudio, type DownloadProgress,
} from '../lib/audioCache';
import type { PackIndexEntry } from '../lib/types';

export function SettingsScreen() {
  const { settings, setSettings, pack, currentId, index, reloadFromStorage, speak } = useApp();
  const sync = useSync();
  const signedIn = !!(sync.enabled && sync.email);
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<{ name: string; backup: Backup } | null>(null);

  const exportProgress = () => {
    const backup = makeBackup(settings, currentId, loadAllProgress(), new Date(), loadSettingsUpdatedAt());
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lingo-progress-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg({ ok: true, text: 'Progress exported.' });
  };

  const importProgress = async (file: File) => {
    const res = parseBackup(await file.text());
    if (!res.ok) { setMsg({ ok: false, text: `Import failed: ${res.error}` }); setPendingImport(null); return; }
    setMsg(null);
    setPendingImport({ name: file.name, backup: res.backup });
  };

  const langsOf = (b: Backup) => Object.keys(b.progress).join(', ') || 'no languages';

  /** Merge: combine the backup with current progress (same rules as cloud sync; nothing is lost). */
  const importMerge = () => {
    if (!pendingImport) return;
    const b = pendingImport.backup;
    sync.mergeIn(makeSyncData(b.settings, b.settingsUpdatedAt ?? 0, b.progress));
    setPendingImport(null);
    setMsg({ ok: true, text: `Merged backup into your progress (${langsOf(b)}).` });
  };

  /** Replace: wipe current progress, use the backup as-is (and overwrite the cloud copy when signed in). */
  const importReplace = async () => {
    if (!pendingImport) return;
    const b = pendingImport.backup;
    const cloud = signedIn ? ' This also overwrites your cloud copy.' : '';
    if (!window.confirm(`Replace ALL current progress with this backup (${langsOf(b)})?${cloud}`)) return;
    restoreBackup(b);
    reloadFromStorage();
    setPendingImport(null);
    setMsg({ ok: true, text: `Imported progress for ${langsOf(b)} (replaced).` });
    if (signedIn) await sync.replaceRemote();
  };

  const cloudNote = signedIn ? ' It is also removed from your cloud copy.' : '';
  const resetCurrent = async () => {
    if (currentId && window.confirm(`Reset all ${pack?.manifest.name ?? currentId} progress? This cannot be undone (export first!).${cloudNote}`)) {
      if (signedIn) await sync.syncNow(); // pick up other devices' changes to the languages we keep
      resetLanguage(currentId);
      reloadFromStorage();
      setMsg({ ok: true, text: 'Language progress reset.' });
      if (signedIn) await sync.replaceRemote();
    }
  };
  const resetEverything = async () => {
    if (window.confirm(`Reset EVERYTHING (all languages and settings)? This cannot be undone.${cloudNote}`)) {
      resetAll();
      reloadFromStorage();
      setMsg({ ok: true, text: 'Everything reset.' });
      if (signedIn) await sync.replaceRemote();
    }
  };

  const voiceOk = pack ? hasVoiceFor(pack.manifest.speechLang, pack.manifest.altSpeechLangs) : true;

  return (
    <div className="stack settings">
      <h1>Settings</h1>
      {msg && <div className={`card ${msg.ok ? 'notice' : 'error'}`} role="status">{msg.text}</div>}

      {sync.enabled && <AccountSection />}

      <section className="card stack">
        <h2 className="h3">Frequency maxxing</h2>
        <label className="field">
          <span>New words per day: <b>{settings.newPerDay}</b> <small className="muted">(Buster: 10–20)</small></span>
          <input type="range" min={NEW_PER_DAY_MIN} max={NEW_PER_DAY_MAX} value={settings.newPerDay} onChange={(e) => setSettings({ newPerDay: Number(e.target.value) })} />
        </label>
        <label className="field">
          <span>Max reviews per day</span>
          <input type="number" inputMode="numeric" min={10} max={9999} value={settings.maxReviewsPerDay}
            onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 10) setSettings({ maxReviewsPerDay: Math.min(9999, Math.round(n)) }); }} />
        </label>
        <label className="field">
          <span>Review card direction</span>
          <select value={settings.direction} onChange={(e) => setSettings({ direction: e.target.value as CardDirection })}>
            <option value="forward">Word → meaning</option>
            <option value="reverse">Meaning → word</option>
            <option value="mixed">Mixed</option>
          </select>
        </label>
        <label className="field check">
          <input type="checkbox" checked={settings.showRoman} onChange={(e) => setSettings({ showRoman: e.target.checked })} />
          <span>Show romanisation (when the language has it)</span>
        </label>
      </section>

      <section className="card stack">
        <h2 className="h3">Readings</h2>
        <label className="field check">
          <input type="checkbox" checked={settings.showReadings} onChange={(e) => setSettings({ showReadings: e.target.checked })} />
          <span>Show readings (kana) above words and under examples</span>
        </label>
        <label className="field check">
          <input type="checkbox" checked={settings.showPitch} onChange={(e) => setSettings({ showPitch: e.target.checked })} />
          <span>Show pitch accent on card backs (when the language has it)</span>
        </label>
      </section>

      <section className="card stack">
        <h2 className="h3">Audio</h2>
        <label className="field check">
          <input type="checkbox" checked={settings.autoPlayAudio} onChange={(e) => setSettings({ autoPlayAudio: e.target.checked })} />
          <span>Auto-play word audio on new cards and reveals</span>
        </label>
        <div className="field">
          <span id="audio-rate-label">Recorded audio speed</span>
          <div className="segmented" role="radiogroup" aria-labelledby="audio-rate-label">
            {AUDIO_RATES.map((r: AudioRate) => (
              <button key={r} type="button" role="radio" aria-checked={settings.audioRate === r} className={settings.audioRate === r ? 'on' : ''} onClick={() => setSettings({ audioRate: r })}>
                {r}×
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          <span>Speech rate (device voice, used when there's no recording): <b>{settings.speechRate.toFixed(2)}×</b></span>
          <input type="range" min={0.5} max={1.5} step={0.05} value={settings.speechRate} onChange={(e) => setSettings({ speechRate: Number(e.target.value) })} />
        </label>
        {!ttsSupported() ? (
          <p className="muted small">This browser has no speech synthesis, so only recorded audio can play.</p>
        ) : pack && (
          <>
            <button type="button" className="btn" onClick={() => speak(pack.words[0]?.word ?? pack.manifest.nativeName)}>🔊 Test device voice ({pack.manifest.speechLang})</button>
            {!voiceOk && <p className="muted small">No {pack.manifest.speechLang} voice found on this device — install one in your OS speech settings for better audio.</p>}
          </>
        )}
      </section>

      <OfflineAudioSection />

      <section className="card stack">
        <h2 className="h3">Backup</h2>
        <p className="muted small">Progress lives in this browser's localStorage. Export regularly, especially before clearing browser data or switching phones.</p>
        <button type="button" className="btn block" onClick={exportProgress}>⬇ Export progress (JSON)</button>
        <button type="button" className="btn block" onClick={() => fileRef.current?.click()}>⬆ Import progress (JSON)</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void importProgress(f); e.target.value = ''; }} />
        {pendingImport && (
          <div className="card notice stack-sm" role="group" aria-label="Import options">
            <p className="small"><b>{pendingImport.name}</b>: progress for {langsOf(pendingImport.backup)}{pendingImport.backup.exportedAt && `, exported ${pendingImport.backup.exportedAt.slice(0, 10)}`}.</p>
            <p className="small muted"><b>Merge</b> keeps everything from both (newest review per word wins). <b>Replace</b> discards your current progress.</p>
            <div className="row-gap">
              <button type="button" className="btn primary" onClick={importMerge}>Merge</button>
              <button type="button" className="btn danger" onClick={() => void importReplace()}>Replace</button>
              <button type="button" className="link-btn" onClick={() => setPendingImport(null)}>Cancel</button>
            </div>
          </div>
        )}
        {currentId && <button type="button" className="btn block danger" onClick={() => void resetCurrent()}>Reset {pack?.manifest.name ?? currentId} progress</button>}
        <button type="button" className="btn block danger" onClick={() => void resetEverything()}>Reset everything</button>
      </section>

      <section className="card stack about">
        <h2 className="h3">About</h2>
        <p>
          <b>Lingo</b> turns the 3-step method from Buster (<a href="https://www.instagram.com/busterlanguages/" target="_blank" rel="noopener noreferrer">@busterlanguages</a>)
          into a daily routine: 1. <b>Frequency maxxing</b> · 2. <b>Context maxxing</b> · 3. <b>Activate everything</b> — repeated for about 3 to 12 months.
        </p>
        {pack ? (
          <>
            <h3 className="h4">{pack.manifest.flag} {pack.manifest.name} pack v{pack.manifest.version} <small className="muted">({pack.manifest.updated})</small></h3>
            {pack.manifest.hasRomanization && pack.manifest.romanizationName && <p className="small muted">Romanisation: {pack.manifest.romanizationName}</p>}
            <ul className="sources">
              {pack.manifest.sources.map((s) => (
                <li key={s.name}>
                  {s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a> : s.name}
                  <div className="muted small">{s.license} · {s.usedFor}</div>
                </li>
              ))}
            </ul>
            {pack.manifest.notes && <p className="small muted">{pack.manifest.notes}</p>}
          </>
        ) : null}
        <p className="small muted">{index?.packs.length ?? 0} language packs installed. <a href={href('pick')}>Switch language</a></p>
        <a className="btn block" href={href('credits')}>Credits &amp; licences</a>
      </section>
    </div>
  );
}

/** Settings → Offline audio: per installed/active language with audio. */
function OfflineAudioSection() {
  const { index, allProgress, currentId } = useApp();
  const packs = (index?.packs ?? []).filter((p) => p.hasAudio && (p.id === currentId || !!allProgress[p.id]?.startedOn));
  if (!packs.length) return null;
  return (
    <section className="card stack" aria-labelledby="offline-audio-h">
      <h2 className="h3" id="offline-audio-h">Offline audio</h2>
      {!cacheSupported() ? (
        <p className="muted small">This browser can't store audio for offline use. Audio still plays when you're online.</p>
      ) : (
        <>
          <p className="muted small">Audio isn't part of the offline app download. Words you've played are kept automatically; download a whole language here to study offline with sound.</p>
          {packs.map((p) => <OfflineAudioRow key={p.id} entry={p} />)}
        </>
      )}
    </section>
  );
}

function OfflineAudioRow({ entry }: { entry: PackIndexEntry }) {
  const { loadPackById } = useApp();
  const [urls, setUrls] = useState<string[] | null>(null);
  const [cached, setCached] = useState<number | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [busy, setBusy] = useState<'idle' | 'downloading' | 'removing'>('idle');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    loadPackById(entry.id)
      .then((pack) => {
        const list = packAudioUrls(entry.id, packAudioRefs(pack), document.baseURI);
        if (alive) setUrls(list);
        return countCached(list);
      })
      .then((n) => { if (alive) setCached(n); })
      .catch((e: Error) => { if (alive) setNote({ ok: false, text: e.message }); });
    return () => { alive = false; abortRef.current?.abort(); };
  }, [entry.id, loadPackById]);

  const total = urls?.length ?? entry.audio.files;
  const download = async () => {
    if (!urls) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy('downloading');
    setNote(null);
    try {
      const r = await downloadAudio(urls, { signal: ctrl.signal, onProgress: (p) => { setProgress(p); setCached(p.done); } });
      setNote(r.aborted ? { ok: true, text: 'Download cancelled.' }
        : r.failed ? { ok: false, text: `${r.failed} file${r.failed === 1 ? '' : 's'} failed (offline?). Try again later.` }
        : { ok: true, text: 'All audio is available offline.' });
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      abortRef.current = null;
      setBusy('idle');
      setProgress(null);
      setCached(await countCached(urls).catch(() => null));
    }
  };
  const remove = async () => {
    if (!urls) return;
    setBusy('removing');
    try { await removeAudio(urls); setNote({ ok: true, text: 'Offline audio removed.' }); } catch (e) { setNote({ ok: false, text: (e as Error).message }); }
    setCached(await countCached(urls).catch(() => null));
    setBusy('idle');
  };

  const done = progress?.done ?? cached ?? 0;
  return (
    <div className="offline-row stack-sm">
      <div className="row-between">
        <b><span className="flag">{entry.flag}</span> {entry.name}</b>
        <span className="small muted" role="status">{cached === null ? 'Checking…' : `${done} of ${total} cached`}</span>
      </div>
      {(busy === 'downloading' || (cached !== null && cached > 0)) && (
        <Bar value={total ? done / total : 0} label={`${entry.name} offline audio`} />
      )}
      {busy === 'downloading' ? (
        <button type="button" className="btn block" onClick={() => abortRef.current?.abort()}>Cancel download</button>
      ) : (
        <>
          {(cached === null || cached < total) && (
            <button type="button" className="btn block" disabled={!urls || busy !== 'idle'} onClick={() => void download()}>
              ⬇ Download audio for offline ({entry.audio.files} files, {formatMB(entry.audio.bytes)})
            </button>
          )}
          {cached !== null && cached > 0 && (
            <button type="button" className="btn block danger" disabled={busy !== 'idle'} onClick={() => void remove()}>Remove offline audio</button>
          )}
        </>
      )}
      {note && <p className={`small ${note.ok ? 'ok' : 'bad'}`}>{note.text}</p>}
    </div>
  );
}

const STATUS_TEXT: Record<string, string> = {
  idle: 'Not synced yet', syncing: 'Syncing…', synced: 'Synced', offline: 'Offline: changes will sync when you are back online', error: 'Sync error',
};

function formatTime(ms: number | null): string {
  if (!ms) return 'never';
  const d = new Date(ms);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Settings → Account (only rendered when public/config.json enables cloud sync). */
function AccountSection() {
  const sync = useSync();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const canPw = !!email.trim() && password.length >= 6;
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const run = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (busyRef.current) return undefined;
    busyRef.current = true; setBusy(true);
    try { return await fn(); } finally { busyRef.current = false; setBusy(false); }
  };

  // In-app code entry: shown instead of the form after Create account / Email me a code /
  // sign-in with an unconfirmed email. Nobody has to tap the emailed link.
  const [codeStep, setCodeStep] = useState<{ kind: CodeKind; email: string; reason: 'created' | 'unconfirmed' | 'email' } | null>(null);
  const [code, setCode] = useState('');
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const cooldown = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);
  const startCooldown = (s: number) => { const t = Date.now(); setNow(t); setCooldownUntil(t + s * 1000); };
  const openCode = (kind: CodeKind, reason: 'created' | 'unconfirmed' | 'email', cool: boolean) => {
    setCode('');
    setCodeStep({ kind, email: email.trim(), reason });
    if (cool) startCooldown(RESEND_COOLDOWN_S); else setCooldownUntil(0);
  };
  const back = () => { setCodeStep(null); setCode(''); sync.clearAuthMessage(); };
  // Signed in (e.g. verified): leave the code screen behind.
  useEffect(() => { if (sync.email) { setCodeStep(null); setCode(''); } }, [sync.email]);

  const signIn = async () => {
    const r = await run(() => sync.signInWithPassword(email, password));
    if (r === 'unconfirmed') openCode('signup', 'unconfirmed', false);
  };
  const signUp = async () => {
    const r = await run(() => sync.signUpWithPassword(email, password));
    if (r === 'confirm') openCode('signup', 'created', true);
  };
  const emailCode = async () => {
    const ok = await run(() => sync.sendEmailCode(email));
    if (ok) openCode('email', 'email', true);
  };
  const verify = async (value = code) => {
    if (!codeStep || !isCompleteCode(value)) return;
    const ok = await run(() => sync.verifyCode(codeStep.email, value, codeStep.kind));
    if (ok === false) setCode('');
  };
  const resend = async () => {
    if (!codeStep || cooldown > 0) return;
    const r = await run(() => sync.resendCode(codeStep.email, codeStep.kind));
    if (!r) return;
    if (r.ok) { setCode(''); startCooldown(RESEND_COOLDOWN_S); } else if (r.wait) startCooldown(r.wait);
  };
  const onCodeChange = (raw: string) => {
    const next = normalizeCode(raw);
    setCode(next);
    // Auto-verify at 8 digits (typed, pasted or iOS one-time-code autofill); other lengths use Verify.
    if (shouldAutoSubmit(next) && next !== code) void verify(next);
  };

  // Reserved-height status line so messages don't push the buttons around.
  const status = (
    <p className={`auth-status small ${sync.authMessage ? (sync.authMessage.ok ? 'ok' : 'bad') : ''}`} role="status" aria-live="polite">
      {sync.authMessage?.text ?? ''}
    </p>
  );

  return (
    <section className="card stack account" aria-labelledby="account-h">
      <h2 className="h3" id="account-h">Account &amp; sync</h2>
      {sync.email && sync.authMessage && <p className={`small ${sync.authMessage.ok ? 'ok' : 'bad'}`} role="status">{sync.authMessage.text}</p>}
      {!sync.ready ? (
        <p className="muted small">Loading…</p>
      ) : sync.email ? (
        <>
          <p>Signed in as <b>{sync.email}</b></p>
          <p className="small">
            <span className={sync.state.status === 'error' ? 'bad' : sync.state.status === 'synced' ? 'ok' : 'muted'}>{STATUS_TEXT[sync.state.status] ?? sync.state.status}</span>
            {' · '}last sync: {formatTime(sync.state.lastSyncAt)}
          </p>
          {sync.state.error && <p className="small bad">{sync.state.error}</p>}
          <div className="row-gap">
            <button type="button" className="btn primary" disabled={busy || sync.state.status === 'syncing'} onClick={() => void run(sync.syncNow)}>Sync now</button>
            <button type="button" className="btn" disabled={busy} onClick={() => void run(sync.signOut)}>Sign out</button>
          </div>
          <p className="muted small">Progress is stored on this device first and synced to your account when online. Signing out keeps it on this device.</p>
        </>
      ) : codeStep ? (
        <div className="stack-sm code-step">
          <p className="code-intro">
            {codeStep.reason === 'created' && <>Account created! </>}
            {codeStep.reason === 'unconfirmed' && <>Your email isn't confirmed yet. </>}
            We emailed a code to <b>{codeStep.email}</b>. Enter it here.
          </p>
          <form className="row-gap code-row" onSubmit={(e) => { e.preventDefault(); void verify(); }}>
            <input
              className="code-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*"
              maxLength={16} aria-label="Code from the email" placeholder="12345678" autoFocus
              value={code} onChange={(e) => onCodeChange(e.target.value)}
            />
            <button type="submit" className="btn primary" disabled={busy || !isCompleteCode(code)}>Verify</button>
          </form>
          {status}
          <p className="muted small">
            {codeStep.reason === 'email'
              ? <>You can type the code here instead of tapping the link in the email, so you never have to leave the app. </>
              : codeStep.reason === 'unconfirmed'
                ? <>Use the code from your confirmation email, or tap <b>Resend code</b> for a new one. No need to leave the app. </>
                : <>Type the code here to confirm your email. No need to tap the link or leave the app. </>}
            Can't find the email? Check your spam or junk folder.
          </p>
          <button type="button" className="btn block" disabled={busy || cooldown > 0} onClick={() => void resend()}>
            {cooldown > 0 ? `Resend code (${cooldown}s)` : 'Resend code'}
          </button>
          <button type="button" className="link-btn back-link" onClick={back}>← Back · use a different email</button>
        </div>
      ) : (
        <>
          <p className="muted small">Optional: sign in to sync progress between your devices. Everything keeps working offline without an account.</p>
          <form className="stack-sm" onSubmit={(e) => { e.preventDefault(); if (canPw) void signIn(); }}>
            <label className="field">
              <span>Email</span>
              <input type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </label>
            <label className="field">
              <span>Password <small className="muted">(at least 6 characters)</small></span>
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </label>
            <div className="row-gap">
              <button type="submit" className="btn primary" disabled={busy || !canPw}>Sign in</button>
              <button type="button" className="btn" disabled={busy || !canPw} onClick={() => void signUp()}>Create account</button>
            </div>
            {status}
            <p className="muted small">New here? Enter your email and a password, then tap <b>Create account</b>. We'll email you a code to type in right here, so you never have to leave the app (this works in the iPhone Home Screen app too). Check your spam or junk folder if it doesn't arrive.</p>
          </form>
          <p className="divider-or">or</p>
          <button type="button" className="btn block" disabled={busy || !email.trim()} onClick={() => void emailCode()}>Email me a code</button>
          <p className="muted small">No password needed: we'll email you a code to type in here.</p>
          {sync.googleEnabled && (
            <>
              <p className="divider-or">or</p>
              <button type="button" className="btn block" disabled={busy} onClick={() => void run(sync.signInWithGoogle)}>Continue with Google</button>
            </>
          )}
        </>
      )}
    </section>
  );
}
