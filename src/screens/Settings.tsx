import { useRef, useState } from 'react';
import { useApp } from '../state';
import { href } from '../router';
import { NEW_PER_DAY_MAX, NEW_PER_DAY_MIN } from '../lib/srs';
import { loadAllProgress, makeBackup, parseBackup, resetAll, resetLanguage, restoreBackup, type CardDirection } from '../lib/progress';
import { hasVoiceFor, ttsSupported } from '../lib/speech';

export function SettingsScreen() {
  const { settings, setSettings, pack, currentId, index, reloadFromStorage, speak } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const exportProgress = () => {
    const backup = makeBackup(settings, currentId, loadAllProgress());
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
    if (!res.ok) { setMsg({ ok: false, text: `Import failed: ${res.error}` }); return; }
    const langs = Object.keys(res.backup.progress);
    if (!window.confirm(`Replace ALL current progress with this backup (${langs.length ? langs.join(', ') : 'no languages'})?`)) return;
    restoreBackup(res.backup);
    reloadFromStorage();
    setMsg({ ok: true, text: `Imported progress for ${langs.join(', ') || 'no languages'}.` });
  };

  const resetCurrent = () => {
    if (currentId && window.confirm(`Reset all ${pack?.manifest.name ?? currentId} progress? This cannot be undone (export first!).`)) {
      resetLanguage(currentId);
      reloadFromStorage();
      setMsg({ ok: true, text: 'Language progress reset.' });
    }
  };
  const resetEverything = () => {
    if (window.confirm('Reset EVERYTHING (all languages and settings)? This cannot be undone.')) {
      resetAll();
      reloadFromStorage();
      setMsg({ ok: true, text: 'Everything reset.' });
    }
  };

  const voiceOk = pack ? hasVoiceFor(pack.manifest.speechLang, pack.manifest.altSpeechLangs) : true;

  return (
    <div className="stack settings">
      <h1>Settings</h1>
      {msg && <div className={`card ${msg.ok ? 'notice' : 'error'}`} role="status">{msg.text}</div>}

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
        <h2 className="h3">Audio</h2>
        <label className="field">
          <span>Speech rate: <b>{settings.speechRate.toFixed(2)}×</b></span>
          <input type="range" min={0.5} max={1.5} step={0.05} value={settings.speechRate} onChange={(e) => setSettings({ speechRate: Number(e.target.value) })} />
        </label>
        {!ttsSupported() ? (
          <p className="muted small">This browser has no speech synthesis, so audio buttons are hidden.</p>
        ) : pack && (
          <>
            <button type="button" className="btn" onClick={() => speak(pack.words[0]?.word ?? pack.manifest.nativeName)}>🔊 Test voice ({pack.manifest.speechLang})</button>
            {!voiceOk && <p className="muted small">No {pack.manifest.speechLang} voice found on this device — install one in your OS speech settings for better audio.</p>}
          </>
        )}
      </section>

      <section className="card stack">
        <h2 className="h3">Backup</h2>
        <p className="muted small">Progress lives in this browser's localStorage. Export regularly, especially before clearing browser data or switching phones.</p>
        <button type="button" className="btn block" onClick={exportProgress}>⬇ Export progress (JSON)</button>
        <button type="button" className="btn block" onClick={() => fileRef.current?.click()}>⬆ Import progress (JSON)</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void importProgress(f); e.target.value = ''; }} />
        {currentId && <button type="button" className="btn block danger" onClick={resetCurrent}>Reset {pack?.manifest.name ?? currentId} progress</button>}
        <button type="button" className="btn block danger" onClick={resetEverything}>Reset everything</button>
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
      </section>
    </div>
  );
}
