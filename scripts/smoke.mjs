// Optional dev smoke test (not part of `npm test`): serves dist/ under a
// GitHub-Pages-like subpath (/lingo/), drives headless Chrome over CDP,
// visits every screen and fails on console errors / uncaught exceptions.
// Usage: npm run build && node scripts/smoke.mjs [--shots <dir>] [--dummy-config]
//   --dummy-config serves a fake (non-empty) config.json so the cloud-sync UI
//   renders; Supabase calls then fail (example.supabase.co), which must not crash.
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > 0 ? resolve(process.argv[shotsIdx + 1]) : null;
const CHROME = process.env.CHROME ?? 'google-chrome';
const DUMMY = process.argv.includes('--dummy-config');
// The built config.json may be configured (cloud sync on): detect it so the checks match.
const BUILT_CONFIG = await readFile(join(DIST, 'config.json'), 'utf8').then(JSON.parse).catch(() => ({}));
const SYNC_ON = DUMMY || !!(BUILT_CONFIG.supabaseUrl && BUILT_CONFIG.supabaseAnonKey);
const GOOGLE_ON = !DUMMY && SYNC_ON && BUILT_CONFIG.google === true;
const fakeJwt = (p) => [{ alg: 'HS256', typ: 'JWT' }, p].map((o) => Buffer.from(JSON.stringify(o)).toString('base64url')).join('.') + '.c2ln';
const DUMMY_CONFIG = JSON.stringify({ supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: fakeJwt({ iss: 'supabase', ref: 'example', role: 'anon' }) });
const TYPES = { '.mp3': 'audio/mpeg', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/lingo/')) { res.writeHead(404); return res.end('outside subpath: ' + url.pathname); }
  let p = decodeURIComponent(url.pathname.slice('/lingo/'.length)) || 'index.html';
  if (DUMMY && p === 'config.json') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(DUMMY_CONFIG); }
  try {
    const body = await readFile(join(DIST, p));
    res.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}/lingo/`;

const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${join(tmpdir(), 'lingo-smoke-' + Date.now())}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((resolveWs, reject) => {
  let buf = '';
  chrome.stderr.on('data', (d) => { buf += d; const m = buf.match(/ws:\/\/[^\s]+/); if (m) resolveWs(m[0]); });
  setTimeout(() => reject(new Error('chrome did not start')), 15000);
});
const version = await (await fetch(wsUrl.replace('ws://', 'http://').replace(/\/devtools\/browser\/.*/, '/json/list'))).json();
const page = version.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const problems = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
  if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text));
  if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) problems.push(`console.${msg.params.type}: ` + msg.params.args.map((a) => a.value ?? a.description).join(' '));
  if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') problems.push('log: ' + msg.params.entry.text + ' ' + (msg.params.entry.url ?? ''));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (expr, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await evaluate(expr)) return true; await sleep(100); } throw new Error('timeout waiting for: ' + expr); };
const text = () => evaluate('document.body.innerText');
const click = (selectorOrText) => evaluate(`(() => { const els = [...document.querySelectorAll('button, a')]; const el = els.find(e => e.innerText.trim().startsWith(${JSON.stringify(selectorOrText)})); if (!el) return false; el.click(); return true; })()`);
const go = async (hash) => { await evaluate(`location.hash = ${JSON.stringify(hash)}`); await sleep(250); };
let shot = 0;
const snap = async (name) => {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(join(SHOTS, `${String(++shot).padStart(2, '0')}-${name}.png`), Buffer.from(r.result.data, 'base64'));
};
const check = (cond, msg) => { if (!cond) problems.push('assert: ' + msg); else console.log('  ✓ ' + msg); };

try {
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: BASE });
  await waitFor(`document.body.innerText.includes('Korean')`);
  check((await text()).includes('Which language'), 'first run shows the language picker');
  await snap('picker');

  await click('🇰🇷');
  await waitFor(`document.body.innerText.includes('Frequency maxxing')`);
  let t = await text();
  check(t.includes('Script starter') || t.includes('script starter'), 'Korean dashboard gates words behind the script starter');
  check(t.includes('Context maxxing') && t.includes('Activate everything'), 'dashboard shows all 3 steps');
  await snap('dashboard-ko');

  await go('#/scripts/hangul-vowels-1');
  await waitFor(`document.body.innerText.includes('Basic vowels')`);
  await snap('script-lesson');
  await click('Quick quiz');
  for (let i = 0; i < 8; i++) {
    await evaluate(`document.querySelector('.choice').click()`);
    await sleep(50);
    await evaluate(`[...document.querySelectorAll('.quiz .btn.primary')].pop()?.click()`);
    await sleep(50);
  }
  check((await text()).includes('correct'), 'script quiz completes with a score');

  // Skip the rest of the script starter.
  await evaluate(`window.confirm = () => true`);
  await go('#/scripts');
  await click('Skip');
  await waitFor(`document.body.innerText.includes('Start session')`);
  check(true, 'skipping the script unlocks words');
  await click('Start session');
  await waitFor(`document.body.innerText.includes('Got it')`);
  check((await text()).includes('15 left'), 'session has 15 new words (default quota)');
  await snap('study-new');
  for (let i = 0; i < 15; i++) { await click('Got it'); await sleep(30); }
  await waitFor(`!!document.querySelector('.rq')`);
  check(!(await text()).includes('Tap to reveal'), 'review is an auto-graded quiz, not tap-to-reveal');
  check(await evaluate(`document.querySelectorAll('.rq .choice').length === 4`), 'first review quiz is multiple choice with 4 options');
  await evaluate(`document.querySelector('.rq .choice[data-correct="1"]').click()`);
  await sleep(50);
  check((await text()).includes('Correct!'), 'quiz grades the right answer automatically');
  await snap('study-review');
  await click('Next'); await sleep(30);
  for (let i = 0; i < 14; i++) {
    await evaluate(`document.querySelector('.rq .choice[data-correct="1"]')?.click()`); await sleep(20);
    await evaluate(`document.querySelector('.rq-next')?.click()`); await sleep(20);
  }
  await waitFor(`document.body.innerText.includes('Session complete')`);
  check((await text()).includes('quiz accuracy'), 'study session completes with quiz accuracy');
  await snap('study-done');

  await go('#/');
  t = await text();
  check(/\b15\b[\s\S]*words learned/.test(t), 'dashboard shows 15 words learned');
  check(t.includes('Day 1 · month 1 of 3–12'), 'journey shows Day 1');
  check(/1\s*day streak/.test(t), 'streak is 1');
  await snap('dashboard-after');

  await go('#/grammar');
  await click('⬜');
  await waitFor(`document.body.innerText.includes('Pattern')`);
  await snap('grammar-detail');
  await click('Mark as read');
  check((await text()).includes('Read — mark as unread'), 'grammar can be marked read');

  await go('#/context');
  await waitFor(`document.body.innerText.includes('comprehensible input')`);
  check(await evaluate(`[...document.querySelectorAll('a')].some(a => a.href === 'https://www.youtube.com/results?search_query=Korean%20comprehensible%20input')`), 'YouTube CI search link');
  await click('+10 min');
  await evaluate(`document.querySelector('.resource .icon-btn').click()`);
  await sleep(100);
  check((await text()).includes('10 min watched'), 'minutes logged');
  await snap('context');

  await go('#/speak');
  await waitFor(`document.body.innerText.includes('Activate everything')`);
  await snap('speak');
  await click('Say your learned words');
  await sleep(100);
  await click('I said it');
  await sleep(100);
  check((await text()).includes('Nailed it'), 'speaking reveal + self-grade');
  await snap('speak-words');

  await go('#/settings');
  await waitFor(`document.body.innerText.includes('Export progress')`);
  check((await text()).includes('@busterlanguages'), 'about credits @busterlanguages');
  if (!SYNC_ON) {
    await sleep(500);
    t = await text();
    check(!t.includes('Account') && !t.includes('magic link') && !t.includes('Google'), 'empty config.json: no sign-in UI');
    check(!(await evaluate(`!!document.querySelector('.sync-badge')`)), 'empty config.json: no sync badge');
  } else {
    await waitFor(`document.body.innerText.includes('Email me a code')`);
    t = await text();
    check(t.includes('Account & sync') && t.includes('Email me a code'), 'cloud config: Account section renders');
    check(t.includes('Sign in') && t.includes('Create account') && /Home Screen/.test(t) && /never have to leave the app/.test(t), 'cloud config: email + password sign-in/sign-up + in-app code hint shown');
    check(!/Safari|magic link/i.test(t), 'cloud config: no "open the link in Safari" / magic-link copy');
    check(!(await evaluate(`!!document.querySelector('.code-input')`)), 'cloud config: code box only appears after a code is sent');
    check(t.includes('Continue with Google') === GOOGLE_ON, GOOGLE_ON ? 'cloud config: Google button shown (google: true)' : 'cloud config: Google button hidden (google not true)');
    if (DUMMY) {
      await evaluate(`(() => { const i = document.querySelector('input[type=email]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'test@example.com'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await click('Email me a code');
      await waitFor(`document.body.innerText.includes('Could not send the code')`, 15000);
      check(!(await evaluate(`!!document.querySelector('.code-input')`)), 'dummy config: failed code request shows an error and stays on the form, no crash');
    }
    await snap('settings-account');
    // PKCE callback: ?code= is consumed and stripped; failure is reported, hash routing intact.
    if (!DUMMY) { await go('#/settings'); await sleep(300); } else {
    await send('Page.navigate', { url: BASE + '?code=not-a-real-code#/settings' });
    await waitFor(`document.body.innerText.includes('Sign-in failed')`, 15000);
    check(await evaluate(`location.search === '' && location.hash === '#/settings'`), 'auth callback ?code= stripped from the URL, route kept');
    }
  }
  await snap('settings');

  // Switch to Spanish (no script gating).
  await go('#/pick');
  await click('🇪🇸');
  await waitFor(`document.body.innerText.includes('Start session')`);
  check(true, 'Spanish has no script gate');
  t = await text();
  check(t.includes('Tip') && t.includes('All tips'), 'dashboard shows a daily tip');
  await snap('dashboard-es');
  await click('All tips');
  await waitFor(`document.body.innerText.includes('Spanish tips')`);
  check((await text()).includes('Step 1 · Frequency maxxing'), 'all tips grouped by step');

  await go('#/words');
  await waitFor(`document.querySelectorAll('.word-list li').length > 300`);
  check(await evaluate(`document.querySelectorAll('.word-list button[aria-label="Listen"]').length > 300`), 'word list has a Listen button per word');
  await snap('words-es');

  await go('#/credits');
  await waitFor(`document.body.innerText.includes('Native recordings')`);
  t = await text();
  check(t.includes('Lingua Libre') && t.includes('Precision27') && t.includes('Japanese') && t.includes('Turkish'), 'credits screen lists every pack with native recordings');
  await snap('credits');

  // Japanese: kana ruby + pitch accent on the new-word card.
  await go('#/pick');
  await click('🇯🇵');
  await waitFor(`document.body.innerText.includes('Frequency maxxing')`);
  await evaluate(`window.confirm = () => true`); // the page may have reloaded since the first override
  await go('#/scripts');
  await click('Skip');
  await waitFor(`document.body.innerText.includes('Start session')`);
  await click('Start session');
  await waitFor(`document.body.innerText.includes('Got it')`);
  check(await evaluate(`!!document.querySelector('.flash ruby rt') && !!document.querySelector('.flash .pitch .mora.h')`), 'Japanese card shows kana ruby + pitch accent');
  await snap('study-ja');
  await go('#/pick');
  await click('🇪🇸');
  await waitFor(`document.body.innerText.includes('Start session')`);

  // Deep link reload under subpath.
  await send('Page.navigate', { url: BASE + '#/grammar' });
  await waitFor(`document.body.innerText.includes('Gender and articles')`);
  check(true, 'deep link #/grammar works after reload under /lingo/');

  const swOk = await evaluate(`navigator.serviceWorker.getRegistration().then(r => !!r && r.scope)`);
  check(typeof swOk === 'string' && swOk.endsWith('/lingo/'), `service worker registered with scope ${swOk}`);

  // Offline: wait for the SW to be active, go offline, reload, study still works.
  await waitFor(`navigator.serviceWorker.ready.then(r => !!r.active && r.active.state === 'activated')`, 15000);
  await waitFor(`!!navigator.serviceWorker.controller`, 10000);

  // Audio is not precached; a ranged request goes to the network, the full file is cached in the background,
  // and the next ranged request is answered with a 206 sliced from the cache.
  const audioSrc = await evaluate(`fetch('packs/es/words.json').then(r => r.json()).then(w => w.find(x => x.audio).audio.src)`);
  const audioUrl = `packs/es/${audioSrc}`;
  check(!(await evaluate(`caches.keys().then(ks => Promise.all(ks.filter(k => k !== 'lingo-audio-v1').map(k => caches.open(k).then(c => c.keys())))).then(l => l.flat().some(r => r.url.includes('/audio/')))`)), 'no audio in the precache');
  await evaluate(`fetch(${JSON.stringify(audioUrl)}, { headers: { Range: 'bytes=0-' } }).then(r => r.status)`);
  await waitFor(`caches.open('lingo-audio-v1').then(c => c.match(new URL(${JSON.stringify(audioUrl)}, document.baseURI).href)).then(Boolean)`, 5000);
  const ranged = await evaluate(`fetch(${JSON.stringify(audioUrl)}, { headers: { Range: 'bytes=0-' } }).then(r => r.status + ' ' + r.headers.get('content-range'))`);
  check(/^206 bytes 0-\d+\/\d+$/.test(ranged), `cached audio answers Range requests with 206 (${ranged})`);

  // Settings → Offline audio: download all Spanish audio.
  await go('#/settings');
  await waitFor(`document.body.innerText.includes('Download audio for offline')`);
  check(/Download audio for offline \(705 files/.test(await text()), 'offline audio download offered with file count');
  const esRow = `[...document.querySelectorAll('.offline-row')].find(r => r.innerText.includes('Spanish'))`;
  await evaluate(`[...${esRow}.querySelectorAll('button')].find(b => b.innerText.includes('Download audio')).click()`);
  await waitFor(`${esRow}.innerText.includes('705 of 705 cached')`, 20000);
  check(await evaluate(`${esRow}.innerText.includes('Remove offline audio')`), 'offline audio downloaded (705 of 705 cached)');
  await snap('settings-offline-audio');
  await send('Network.enable');
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  server.close(); server.closeAllConnections?.(); // really gone, not just emulated
  await send('Page.navigate', { url: BASE + '#/' });
  await waitFor(`document.body.innerText.includes('Frequency maxxing')`, 8000);
  await go('#/pick');
  await click('🇰🇷');
  await waitFor(`document.body.innerText.includes('15') && document.body.innerText.includes('words learned')`, 8000);
  await go('#/grammar');
  await waitFor(`document.body.innerText.includes('Word order')`, 8000);
  check(true, 'app + both packs work offline from the service worker cache');
  const offlineAudio = await evaluate(`fetch(${JSON.stringify(audioUrl)}, { headers: { Range: 'bytes=0-' } }).then(r => r.status).catch(e => String(e))`);
  check(offlineAudio === 206, `downloaded audio plays offline (status ${offlineAudio})`);
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
} catch (e) {
  problems.push('fatal: ' + e.message);
} finally {
  ws.close();
  chrome.kill();
  server.close();
}

// Failed network requests while deliberately offline are expected noise.
const real = problems.filter((p) => !/favicon|ERR_INTERNET_DISCONNECTED/.test(p) && !(DUMMY && /example\.supabase\.co|ERR_NAME_NOT_RESOLVED|Failed to fetch|cloud sync/i.test(p)));
if (real.length) { console.error('✖ smoke test problems:\n' + real.map((p) => '  - ' + p).join('\n')); process.exit(1); }
console.log('✔ smoke test passed with no console errors');
