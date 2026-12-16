// Pack validator shared by the build script (gen-pack-index.mjs) and the tests.
// The TypeScript mirror of these shapes lives in src/lib/types.ts.
// Every check pushes a human-readable message; an empty array means "valid".

export const RESOURCE_TYPES = ['youtube', 'podcast', 'course'];
export const LEVELS = ['superbeginner', 'beginner', 'intermediate', 'advanced'];
export const PACK_ID_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
export const AUDIO_KINDS = ['native', 'tts'];
export const CREDIT_KINDS = ['native', 'tts', 'data'];
export const TIP_STEPS = ['scripts', 'frequency', 'context', 'activate', 'general'];
export const AUDIO_EXTENSIONS = ['mp3', 'ogg', 'm4a', 'wav'];
// A plain relative path under audio/: no "..", no leading "/", no scheme, no
// backslashes or query strings, and one of the allowed extensions.
const AUDIO_SRC_RE = /^audio\/(?:[A-Za-z0-9_\-][A-Za-z0-9_.\-]*\/)*[A-Za-z0-9_\-][A-Za-z0-9_.\-]*\.(?:mp3|ogg|m4a|wav)$/;

/** True if `src` is a safe audio path relative to the pack folder (e.g. "audio/w/ab12.mp3"). */
export function isValidAudioSrc(src) {
  return typeof src === 'string' && AUDIO_SRC_RE.test(src) && !src.split('/').some((seg) => seg === '..' || seg === '.');
}

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isInt = (v) => Number.isInteger(v);

function checker(errors, file) {
  const at = (path, msg) => errors.push(`${file}${path ? ` ${path}` : ''}: ${msg}`);
  return {
    at,
    file,
    str(obj, key, path, { optional = false } = {}) {
      if (obj[key] === undefined && optional) return;
      if (!isStr(obj[key])) at(`${path}.${key}`, `must be a non-empty string`);
    },
    strOrNull(obj, key, path) {
      if (obj[key] !== null && obj[key] !== undefined && typeof obj[key] !== 'string') at(`${path}.${key}`, 'must be a string or null');
    },
    bool(obj, key, path) {
      if (typeof obj[key] !== 'boolean') at(`${path}.${key}`, 'must be true or false');
    },
    int(obj, key, path, { optional = false, nullable = false } = {}) {
      if (obj[key] === undefined && optional) return;
      if (obj[key] === null && nullable) return;
      if (!isInt(obj[key])) at(`${path}.${key}`, nullable ? 'must be an integer or null' : 'must be an integer');
    },
  };
}

function uniqueIds(list, file, errors, key = 'id') {
  const seen = new Set();
  list.forEach((x, i) => {
    if (!isObj(x)) return;
    const v = x[key];
    if (seen.has(v)) errors.push(`${file} [${i}].${key}: duplicate "${v}"`);
    seen.add(v);
  });
}

/**
 * Optional audio reference: { src, kind, credit, source? }.
 * ctx.creditIds (Set) — when given, `credit` must be one of them.
 * ctx.audioRefs (array) — every valid-looking ref is pushed as { src, kind, at } so the
 * caller (gen-pack-index) can check the files exist and count them.
 */
function checkAudio(c, a, path, ctx = {}) {
  if (a === undefined) return;
  if (!isObj(a)) return c.at(path, 'must be an object { src, kind, credit, source? }');
  if (!isValidAudioSrc(a.src))
    c.at(`${path}.src`, `${JSON.stringify(a.src)} must be a plain relative path under "audio/" ending in .${AUDIO_EXTENSIONS.join('/.')}`);
  if (!AUDIO_KINDS.includes(a.kind)) c.at(`${path}.kind`, `must be one of ${AUDIO_KINDS.join(', ')}`);
  if (!isStr(a.credit)) c.at(`${path}.credit`, 'must be a non-empty string (an id in credits.json)');
  else if (ctx.creditIds && !ctx.creditIds.has(a.credit)) c.at(`${path}.credit`, `unknown credit id "${a.credit}" (not in credits.json)`);
  if (a.source !== undefined && (!isStr(a.source) || !/^https?:\/\//.test(a.source))) c.at(`${path}.source`, 'must be an http(s) URL');
  if (ctx.audioRefs && isValidAudioSrc(a.src)) ctx.audioRefs.push({ src: a.src, kind: a.kind, at: `${c.file} ${path}` });
}

function checkPitch(c, p, path) {
  if (p === undefined) return;
  if (!isObj(p)) return c.at(path, 'must be an object { downstep, moras, pattern, label }');
  if (!Array.isArray(p.moras) || p.moras.length === 0 || !p.moras.every(isStr)) c.at(`${path}.moras`, 'must be a non-empty array of strings');
  const n = Array.isArray(p.moras) ? p.moras.length : 0;
  if (!isInt(p.downstep) || p.downstep < 0 || (n && p.downstep > n)) c.at(`${path}.downstep`, `must be an integer from 0 to the number of moras (${n})`);
  if (typeof p.pattern !== 'string' || !/^[HL]+$/.test(p.pattern)) c.at(`${path}.pattern`, 'must be a string of H/L');
  else if (n && p.pattern.length !== n + 1) c.at(`${path}.pattern`, `must have one H/L per mora plus one for the particle (${n + 1}), got ${p.pattern.length}`);
  c.str(p, 'label', path);
}

function checkExample(c, ex, path, { roman = false, gloss = false, ctx } = {}) {
  if (!isObj(ex)) return c.at(path, 'must be an object');
  c.str(ex, 'text', path);
  if (gloss) c.str(ex, 'gloss', path, { optional: true });
  else c.str(ex, 'translation', path);
  c.str(ex, 'roman', path, { optional: !roman });
  c.str(ex, 'reading', path, { optional: true });
  checkAudio(c, ex.audio, `${path}.audio`, ctx);
}

/** pack.json */
export function validateManifest(m, folderName) {
  const errors = [];
  const c = checker(errors, 'pack.json');
  if (!isObj(m)) return ['pack.json: must be a JSON object'];
  c.str(m, 'id', '');
  if (isStr(m.id) && !PACK_ID_RE.test(m.id)) c.at('.id', `"${m.id}" is not a valid language id (use e.g. "ja", "pt-BR")`);
  if (folderName !== undefined && m.id !== folderName) c.at('.id', `"${m.id}" must match its folder name "${folderName}"`);
  for (const k of ['name', 'nativeName', 'flag', 'speechLang', 'version', 'updated']) c.str(m, k, '');
  if (m.altSpeechLangs !== undefined && (!Array.isArray(m.altSpeechLangs) || !m.altSpeechLangs.every(isStr)))
    c.at('.altSpeechLangs', 'must be an array of BCP-47 strings');
  if (!['ltr', 'rtl'].includes(m.direction)) c.at('.direction', 'must be "ltr" or "rtl"');
  c.bool(m, 'hasRomanization', '');
  if (m.hasRomanization === true) c.str(m, 'romanizationName', '');
  c.str(m, 'readingName', '', { optional: true });
  c.bool(m, 'scriptsFirst', '');
  if (!isObj(m.files)) c.at('.files', 'must be an object');
  else {
    for (const k of ['words', 'grammar', 'resources', 'speaking']) c.str(m.files, k, '.files');
    for (const k of ['scripts', 'tips', 'credits']) c.str(m.files, k, '.files', { optional: true });
    if (m.scriptsFirst === true && !m.files.scripts) c.at('.files.scripts', 'is required when scriptsFirst is true');
    for (const [k, v] of Object.entries(m.files)) {
      if (typeof v === 'string' && (v.includes('..') || v.startsWith('/') || /^[a-z]+:/i.test(v)))
        c.at(`.files.${k}`, `"${v}" must be a plain relative file name inside the pack folder`);
    }
  }
  if (!Array.isArray(m.sources)) c.at('.sources', 'must be an array');
  else m.sources.forEach((s, i) => {
    if (!isObj(s)) return c.at(`.sources[${i}]`, 'must be an object');
    c.str(s, 'name', `.sources[${i}]`); c.strOrNull(s, 'url', `.sources[${i}]`);
    c.str(s, 'license', `.sources[${i}]`); c.str(s, 'usedFor', `.sources[${i}]`);
  });
  if (m.notes !== undefined && typeof m.notes !== 'string') c.at('.notes', 'must be a string');
  return errors;
}

/**
 * @typedef {{ creditIds?: Set<string>, audioRefs?: { src: string, kind: string, at: string }[] }} AudioCtx
 */

/** words.json
 * @param {any} words
 * @param {{ hasRomanization?: boolean, file?: string } & AudioCtx} [opts]
 */
export function validateWords(words, { hasRomanization = false, file = 'words.json', creditIds, audioRefs } = {}) {
  const ctx = { creditIds, audioRefs };
  const errors = [];
  const c = checker(errors, file);
  if (!Array.isArray(words)) return [`${file}: must be an array`];
  if (words.length === 0) c.at('', 'must contain at least one word');
  words.forEach((w, i) => {
    const p = `[${i}]`;
    if (!isObj(w)) return c.at(p, 'must be an object');
    c.str(w, 'id', p); c.int(w, 'order', p); c.str(w, 'word', p); c.str(w, 'gloss', p); c.str(w, 'pos', p);
    c.int(w, 'freqRank', p, { optional: true, nullable: true }); // null = curated word not in the source list
    c.str(w, 'roman', p, { optional: !hasRomanization });
    c.str(w, 'reading', p, { optional: true });
    checkAudio(c, w.audio, `${p}.audio`, ctx);
    checkPitch(c, w.pitch, `${p}.pitch`);
    checkExample(c, w.example, `${p}.example`, { roman: hasRomanization, ctx });
  });
  uniqueIds(words, file, errors);
  uniqueIds(words, file, errors, 'order');
  return errors;
}

/** grammar.json
 * @param {any} list
 * @param {{ hasRomanization?: boolean, file?: string } & AudioCtx} [opts]
 */
export function validateGrammar(list, { hasRomanization = false, file = 'grammar.json', creditIds, audioRefs } = {}) {
  const ctx = { creditIds, audioRefs };
  const errors = [];
  const c = checker(errors, file);
  if (!Array.isArray(list)) return [`${file}: must be an array`];
  list.forEach((g, i) => {
    const p = `[${i}]`;
    if (!isObj(g)) return c.at(p, 'must be an object');
    c.str(g, 'id', p); c.int(g, 'order', p);
    for (const k of ['title', 'summary', 'explanation', 'pattern']) c.str(g, k, p);
    if (!Array.isArray(g.examples)) c.at(`${p}.examples`, 'must be an array');
    else g.examples.forEach((ex, j) => checkExample(c, ex, `${p}.examples[${j}]`, { roman: hasRomanization, ctx }));
  });
  uniqueIds(list, file, errors);
  return errors;
}

/** resources.json */
export function validateResources(list, { file = 'resources.json' } = {}) {
  const errors = [];
  const c = checker(errors, file);
  if (!Array.isArray(list)) return [`${file}: must be an array`];
  list.forEach((r, i) => {
    const p = `[${i}]`;
    if (!isObj(r)) return c.at(p, 'must be an object');
    c.str(r, 'id', p); c.str(r, 'title', p); c.str(r, 'description', p);
    if (!RESOURCE_TYPES.includes(r.type)) c.at(`${p}.type`, `must be one of ${RESOURCE_TYPES.join(', ')}`);
    if (!LEVELS.includes(r.level)) c.at(`${p}.level`, `must be one of ${LEVELS.join(', ')}`);
    if (!Array.isArray(r.links) || r.links.length === 0) c.at(`${p}.links`, 'must be a non-empty array');
    else r.links.forEach((l, j) => {
      if (!isObj(l)) return c.at(`${p}.links[${j}]`, 'must be an object');
      c.str(l, 'label', `${p}.links[${j}]`);
      if (!isStr(l.url) || !/^https:\/\//.test(l.url)) c.at(`${p}.links[${j}].url`, 'must be an https:// URL');
    });
    if (r.verified !== undefined && typeof r.verified !== 'string' && typeof r.verified !== 'boolean')
      c.at(`${p}.verified`, 'must be a date string or boolean');
  });
  uniqueIds(list, file, errors);
  return errors;
}

/** speaking.json — `requires` must reference ids in words.json
 * @param {any} list
 * @param {Set<string>} wordIds
 * @param {{ file?: string } & AudioCtx} [opts]
 */
export function validateSpeaking(list, wordIds, { file = 'speaking.json', creditIds, audioRefs } = {}) {
  const ctx = { creditIds, audioRefs };
  const errors = [];
  const c = checker(errors, file);
  if (!Array.isArray(list)) return [`${file}: must be an array`];
  list.forEach((s, i) => {
    const p = `[${i}]`;
    if (!isObj(s)) return c.at(p, 'must be an object');
    c.str(s, 'id', p); c.str(s, 'prompt', p); c.str(s, 'target', p);
    c.str(s, 'roman', p, { optional: true });
    c.str(s, 'reading', p, { optional: true });
    checkAudio(c, s.audio, `${p}.audio`, ctx);
    if (!Array.isArray(s.requires)) c.at(`${p}.requires`, 'must be an array of word ids');
    else s.requires.forEach((r) => {
      if (!wordIds.has(r)) c.at(`${p}.requires`, `unknown word id "${r}"`);
    });
  });
  uniqueIds(list, file, errors);
  return errors;
}

/** scripts.json (optional, generic writing-system lessons)
 * @param {any} data
 * @param {{ file?: string } & AudioCtx} [opts]
 */
export function validateScripts(data, { file = 'scripts.json', creditIds, audioRefs } = {}) {
  const ctx = { creditIds, audioRefs };
  const errors = [];
  const c = checker(errors, file);
  if (!isObj(data) || !Array.isArray(data.scripts)) return [`${file}: must be an object with a "scripts" array`];
  const lessonIds = new Set();
  data.scripts.forEach((s, i) => {
    const p = `.scripts[${i}]`;
    if (!isObj(s)) return c.at(p, 'must be an object');
    c.str(s, 'id', p); c.str(s, 'name', p); c.bool(s, 'required', p); c.str(s, 'intro', p);
    if (!Array.isArray(s.lessons) || s.lessons.length === 0) return c.at(`${p}.lessons`, 'must be a non-empty array');
    s.lessons.forEach((l, j) => {
      const lp = `${p}.lessons[${j}]`;
      if (!isObj(l)) return c.at(lp, 'must be an object');
      c.str(l, 'id', lp); c.str(l, 'title', lp); c.str(l, 'explanation', lp);
      if (lessonIds.has(l.id)) c.at(`${lp}.id`, `duplicate lesson id "${l.id}"`);
      lessonIds.add(l.id);
      if (!Array.isArray(l.items) || l.items.length === 0) return c.at(`${lp}.items`, 'must be a non-empty array');
      l.items.forEach((it, k) => {
        const ip = `${lp}.items[${k}]`;
        if (!isObj(it)) return c.at(ip, 'must be an object');
        // `roman` is a pronunciation hint here, required even when the pack has
        // hasRomanization: false (e.g. Turkish letters). Example `roman` stays optional.
        c.str(it, 'symbol', ip); c.str(it, 'roman', ip); c.str(it, 'hint', ip, { optional: true });
        checkAudio(c, it.audio, `${ip}.audio`, ctx);
        if (it.example !== undefined) checkExample(c, it.example, `${ip}.example`, { gloss: true, ctx });
      });
    });
  });
  uniqueIds(data.scripts, file, errors);
  return errors;
}

/** tips.json (optional): [{ id, step, title, body }] */
export function validateTips(list, { file = 'tips.json' } = {}) {
  const errors = [];
  const c = checker(errors, file);
  if (!Array.isArray(list)) return [`${file}: must be an array`];
  list.forEach((t, i) => {
    const p = `[${i}]`;
    if (!isObj(t)) return c.at(p, 'must be an object');
    c.str(t, 'id', p); c.str(t, 'title', p); c.str(t, 'body', p);
    if (!TIP_STEPS.includes(t.step)) c.at(`${p}.step`, `must be one of ${TIP_STEPS.join(', ')}`);
  });
  uniqueIds(list, file, errors);
  return errors;
}

/** credits.json (optional; required when any audio exists): [{ id, kind, title, author, license, licenseUrl?, url?, note?, count? }] */
export function validateCredits(list, { file = 'credits.json' } = {}) {
  const errors = [];
  const c = checker(errors, file);
  if (!Array.isArray(list)) return [`${file}: must be an array`];
  list.forEach((e, i) => {
    const p = `[${i}]`;
    if (!isObj(e)) return c.at(p, 'must be an object');
    for (const k of ['id', 'title', 'author', 'license']) c.str(e, k, p);
    if (!CREDIT_KINDS.includes(e.kind)) c.at(`${p}.kind`, `must be one of ${CREDIT_KINDS.join(', ')}`);
    for (const k of ['licenseUrl', 'url']) {
      const v = e[k];
      if (v === undefined || v === null) continue;
      if (!isStr(v) || !/^https?:\/\//.test(v)) c.at(`${p}.${k}`, 'must be an http(s) URL or null');
    }
    if (e.note !== undefined && typeof e.note !== 'string') c.at(`${p}.note`, 'must be a string');
    if (e.count !== undefined && (!isInt(e.count) || e.count < 0)) c.at(`${p}.count`, 'must be a non-negative integer');
  });
  uniqueIds(list, file, errors);
  return errors;
}
