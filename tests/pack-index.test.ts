import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, cpSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { scanPacks, generate, DEFAULT_PACKS_DIR } from '../scripts/gen-pack-index.mjs';
import {
  validateWords, validateResources, validateScripts, validateGrammar, validateSpeaking, validateTips, validateCredits, validateManifest,
  isValidAudioSrc,
} from '../scripts/pack-schema.mjs';

let tmp: string;
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'lingo-packs-')); });
afterEach(() => { rmSync(tmp, { recursive: true, force: true }); });

const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

describe('pack index generation', () => {
  it('all four real packs (ko, es, ja, tr) validate and are indexed (template skipped)', () => {
    const { index, errors } = scanPacks(DEFAULT_PACKS_DIR);
    expect(errors).toEqual({});
    const ids = index.packs.map((p: { id: string }) => p.id);
    expect([...ids].sort()).toEqual(['es', 'ja', 'ko', 'tr']);
    expect(ids).not.toContain('_template');
    const ko = index.packs.find((p: { id: string }) => p.id === 'ko');
    expect(ko).toMatchObject({ name: 'Korean', nativeName: '한국어', flag: '🇰🇷', scriptsFirst: true });
    expect(ko.counts).toMatchObject({ words: 402, grammar: 15, speaking: 22, scripts: 1, scriptLessons: 7 });
    expect(ko.counts.tips).toBeGreaterThan(0);
    expect(ko.files).toContain('scripts.json');
    expect(ko.files).toEqual(expect.arrayContaining(['tips.json', 'credits.json']));
    for (const p of index.packs) {
      // files = JSON only (the service worker precaches exactly these)
      expect(p.files.every((f: string) => f.endsWith('.json'))).toBe(true);
      expect(p.hasAudio).toBe(p.audio.files > 0);
      expect(p.audio.native + p.audio.tts).toBe(p.audio.files);
    }
    expect(ko.hasAudio).toBe(true);
    expect(index.packs.find((p: { id: string }) => p.id === 'tr').hasAudio).toBe(false);
  });

  it('the _template pack itself is valid (so copying it is a good start)', () => {
    cpSync(join(DEFAULT_PACKS_DIR, '_template'), join(tmp, 'xx'), { recursive: true });
    const { index, errors } = scanPacks(tmp);
    expect(errors).toEqual({});
    expect(index.packs[0].id).toBe('xx');
  });

  it('a new pack folder (e.g. ja) is discovered with zero code changes', () => {
    cpSync(join(DEFAULT_PACKS_DIR, 'es'), join(tmp, 'es'), { recursive: true });
    cpSync(join(DEFAULT_PACKS_DIR, '_template'), join(tmp, 'ja'), { recursive: true });
    const manifest = readJson(join(tmp, 'ja', 'pack.json'));
    writeFileSync(join(tmp, 'ja', 'pack.json'), JSON.stringify({ ...manifest, id: 'ja', name: 'Japanese', nativeName: '日本語', flag: '🇯🇵', speechLang: 'ja-JP' }));
    const out = join(tmp, 'out');
    const index = generate({ packsDir: tmp, outDir: out });
    expect(index.packs.map((p: { id: string }) => p.id).sort()).toEqual(['es', 'ja']);
    expect(index.packs.map((p: { name: string }) => p.name)).toEqual(['Japanese', 'Spanish']);
    expect(readJson(join(out, 'index.json')).packs).toHaveLength(2);
    expect(existsSync(join(out, 'ja', 'scripts.json'))).toBe(true);
    expect(existsSync(join(out, 'es', 'words.json'))).toBe(true);
  });

  it('a broken pack fails with a clear message', () => {
    cpSync(join(DEFAULT_PACKS_DIR, 'es'), join(tmp, 'es'), { recursive: true });
    const words = readJson(join(tmp, 'es', 'words.json'));
    delete words[3].gloss;
    words[5].id = words[4].id;
    writeFileSync(join(tmp, 'es', 'words.json'), JSON.stringify(words));
    const speaking = readJson(join(tmp, 'es', 'speaking.json'));
    speaking[0].requires.push('es-doesnotexist');
    writeFileSync(join(tmp, 'es', 'speaking.json'), JSON.stringify(speaking));
    const { errors } = scanPacks(tmp);
    expect(errors.es).toEqual(expect.arrayContaining([
      'words.json [3].gloss: must be a non-empty string',
      expect.stringMatching(/words\.json \[5\]\.id: duplicate "es-/),
      'speaking.json [0].requires: unknown word id "es-doesnotexist"',
    ]));
    expect(() => generate({ packsDir: tmp, outDir: join(tmp, 'out') })).toThrow(/Language pack validation failed:[\s\S]*pack "es"[\s\S]*gloss/);
    expect(existsSync(join(tmp, 'out', 'index.json'))).toBe(false);
  });

  it('fails on missing files, bad JSON and folder/id mismatch', () => {
    mkdirSync(join(tmp, 'aa'));
    mkdirSync(join(tmp, 'bb'));
    writeFileSync(join(tmp, 'bb', 'pack.json'), '{ nope');
    cpSync(join(DEFAULT_PACKS_DIR, 'es'), join(tmp, 'cc'), { recursive: true });
    const { errors } = scanPacks(tmp);
    expect(errors.aa).toEqual(['pack.json: file not found']);
    expect(errors.bb[0]).toMatch(/pack\.json: invalid JSON/);
    expect(errors.cc[0]).toMatch(/"es" must match its folder name "cc"/);
  });

  it('skips folders starting with _ or .', () => {
    cpSync(join(DEFAULT_PACKS_DIR, 'es'), join(tmp, 'es'), { recursive: true });
    mkdirSync(join(tmp, '_draft'));
    mkdirSync(join(tmp, '.git'));
    const { index, errors } = scanPacks(tmp);
    expect(errors).toEqual({});
    expect(index.packs).toHaveLength(1);
  });

  it('field validators catch enum, url and romanisation problems', () => {
    expect(validateResources([{ id: 'r', title: 't', description: 'd', type: 'tiktok', level: 'expert', links: [{ label: 'x', url: 'http://insecure' }] }]))
      .toEqual([
        'resources.json [0].type: must be one of youtube, podcast, course',
        'resources.json [0].level: must be one of superbeginner, beginner, intermediate, advanced',
        'resources.json [0].links[0].url: must be an https:// URL',
      ]);
    const w = { id: 'a', order: 1, word: 'x', gloss: 'y', pos: 'noun', example: { text: 't', translation: 'tr' } };
    expect(validateWords([w])).toEqual([]);
    expect(validateWords([w], { hasRomanization: true }).length).toBe(2); // word.roman + example.roman
    expect(validateWords([{ ...w, freqRank: null }])).toEqual([]);
    expect(validateScripts({ scripts: [{ id: 's', name: 'S', required: true, intro: 'i', lessons: [] }] }))
      .toEqual(['scripts.json .scripts[0].lessons: must be a non-empty array']);
  });

  it('the Turkish scripts.json (roman as pronunciation hint, hasRomanization: false) validates', () => {
    const tr = readJson(join(DEFAULT_PACKS_DIR, 'tr', 'scripts.json'));
    expect(validateScripts(tr)).toEqual([]);
    expect(readJson(join(DEFAULT_PACKS_DIR, 'tr', 'pack.json')).hasRomanization).toBe(false);
    expect(validateScripts({ scripts: [{ id: 's', name: 'S', required: true, intro: 'i', lessons: [{ id: 'l', title: 't', explanation: 'e', items: [{ symbol: 'ş', roman: 'sh' }] }] }] })).toEqual([]);
  });
});

describe('new optional pack fields (audio, readings, pitch, tips, credits)', () => {
  const audio = { src: 'audio/w/ab12cd34ef.mp3', kind: 'native', credit: 'c1', source: 'https://commons.wikimedia.org/wiki/File:x.wav' };
  const word = {
    id: 'ja-私', order: 1, word: '私', reading: 'わたし', gloss: 'I', pos: 'pronoun', roman: 'watashi', audio,
    pitch: { downstep: 0, moras: ['わ', 'た', 'し'], pattern: 'LHHH', label: 'Heiban' },
    example: { text: '私です。', reading: 'わたしです。', translation: "It's me.", roman: 'watashi desu.', audio: { src: 'audio/s/1.ogg', kind: 'tts', credit: 'c2' } },
  };
  const creditIds = new Set(['c1', 'c2']);

  it('accepts reading, audio, pitch and example reading/audio', () => {
    const refs: { src: string; kind: string; at: string }[] = [];
    expect(validateWords([word], { hasRomanization: true, creditIds, audioRefs: refs })).toEqual([]);
    expect(refs).toHaveLength(2);
    expect(validateGrammar([{ id: 'g', order: 1, title: 't', summary: 's', explanation: 'e', pattern: 'p', examples: [{ text: 'x', translation: 'y', reading: 'r', audio }] }], { creditIds })).toEqual([]);
    expect(validateSpeaking([{ id: 's', prompt: 'p', target: 't', reading: 'r', audio, requires: ['ja-私'] }], new Set(['ja-私']), { creditIds })).toEqual([]);
    expect(validateManifest({ ...readJson(join(DEFAULT_PACKS_DIR, 'ja', 'pack.json')) }, 'ja')).toEqual([]);
  });

  it('rejects bad audio paths', () => {
    for (const bad of ['../secret.mp3', '/audio/x.mp3', 'https://x.org/audio/a.mp3', 'audio/../x.mp3', 'audio/x.flac', 'sounds/x.mp3', 'audio/x.mp3?v=1', 'audio\\x.mp3', 'audio/./x.mp3']) {
      expect(isValidAudioSrc(bad), bad).toBe(false);
      const errs = validateWords([{ ...word, audio: { ...audio, src: bad } }], { hasRomanization: true, creditIds });
      expect(errs.some((e: string) => /\[0\]\.audio\.src/.test(e)), bad).toBe(true);
    }
    expect(isValidAudioSrc('audio/w/ab12cd34ef.mp3')).toBe(true);
    expect(isValidAudioSrc('audio/a.m4a')).toBe(true);
  });

  it('rejects unknown credit ids and bad kinds', () => {
    expect(validateWords([{ ...word, audio: { ...audio, credit: 'nope' } }], { hasRomanization: true, creditIds }))
      .toEqual(['words.json [0].audio.credit: unknown credit id "nope" (not in credits.json)']);
    expect(validateWords([{ ...word, audio: { ...audio, kind: 'robot' } }], { hasRomanization: true, creditIds }))
      .toEqual(['words.json [0].audio.kind: must be one of native, tts']);
  });

  it('checks the pitch shape', () => {
    const errs = validateWords([{ ...word, pitch: { downstep: 9, moras: ['わ'], pattern: 'HXL', label: '' } }], { hasRomanization: true, creditIds });
    expect(errs).toEqual(expect.arrayContaining([
      expect.stringMatching(/pitch\.downstep/), expect.stringMatching(/pitch\.pattern/), expect.stringMatching(/pitch\.label/),
    ]));
    expect(validateWords([{ ...word, pitch: { ...word.pitch, pattern: 'LHH' } }], { hasRomanization: true, creditIds })[0]).toMatch(/plus one for the particle/);
  });

  it('checks tips and credits', () => {
    expect(validateTips([{ id: 't', step: 'frequency', title: 'x', body: 'y' }])).toEqual([]);
    expect(validateTips([{ id: 't', step: 'sleep', title: 'x', body: 'y' }, { id: 't', step: 'general', title: 'x' }])).toEqual([
      'tips.json [0].step: must be one of scripts, frequency, context, activate, general',
      'tips.json [1].body: must be a non-empty string',
      'tips.json [1].id: duplicate "t"',
    ]);
    const credit = { id: 'c', kind: 'native', title: 't', author: 'a', license: 'CC BY 4.0', licenseUrl: null, url: 'https://x.org', count: 3 };
    expect(validateCredits([credit])).toEqual([]);
    expect(validateCredits([{ ...credit, kind: 'ai', count: -1, licenseUrl: 'javascript:alert(1)' }])).toEqual([
      'credits.json [0].kind: must be one of native, tts, data',
      'credits.json [0].licenseUrl: must be an http(s) URL or null',
      'credits.json [0].count: must be a non-negative integer',
    ]);
  });

  /** Minimal valid pack with one audio file, built in tmp. */
  function audioPack(dir: string, { withCredits = true, withFile = true } = {}) {
    cpSync(join(DEFAULT_PACKS_DIR, '_template'), dir, { recursive: true });
    const m = readJson(join(dir, 'pack.json'));
    m.id = 'xx';
    if (!withCredits) delete m.files.credits;
    writeFileSync(join(dir, 'pack.json'), JSON.stringify(m));
    const words = readJson(join(dir, 'words.json'));
    words[0].audio = { src: 'audio/w/a1.mp3', kind: 'native', credit: 'll-test' };
    words[0].example.audio = { src: 'audio/s/b2.mp3', kind: 'tts', credit: 'tts-test' };
    words[1].audio = { src: 'audio/w/a1.mp3', kind: 'native', credit: 'll-test' }; // same file twice → counted once
    writeFileSync(join(dir, 'words.json'), JSON.stringify(words));
    if (withCredits) {
      const credits = readJson(join(dir, 'credits.json'));
      credits.push({ id: 'll-test', kind: 'native', title: 'Lingua Libre test', author: 'Someone', license: 'CC BY 4.0', count: 1 });
      credits.push({ id: 'tts-test', kind: 'tts', title: 'Local TTS', author: 'Lingo', license: 'OpenRAIL-M' });
      writeFileSync(join(dir, 'credits.json'), JSON.stringify(credits));
    }
    mkdirSync(join(dir, 'audio', 'w'), { recursive: true });
    mkdirSync(join(dir, 'audio', 's'), { recursive: true });
    if (withFile) writeFileSync(join(dir, 'audio', 'w', 'a1.mp3'), Buffer.alloc(1000, 1));
    writeFileSync(join(dir, 'audio', 's', 'b2.mp3'), Buffer.alloc(500, 2));
    writeFileSync(join(dir, 'audio', 'w', 'unused.mp3'), Buffer.alloc(50, 3)); // not referenced → not copied
  }

  it('gen-pack-index copies referenced audio + tips + credits and computes counts', () => {
    audioPack(join(tmp, 'xx'));
    const out = join(tmp, 'out');
    const index = generate({ packsDir: tmp, outDir: out });
    const p = index.packs[0];
    expect(p.audio).toEqual({ native: 1, tts: 1, files: 2, bytes: 1500 });
    expect(p.hasAudio).toBe(true);
    expect(p.counts.tips).toBe(readJson(join(DEFAULT_PACKS_DIR, '_template', 'tips.json')).length);
    expect(p.files).toEqual(expect.arrayContaining(['pack.json', 'tips.json', 'credits.json']));
    expect(p.files.some((f: string) => f.includes('audio'))).toBe(false);
    expect(existsSync(join(out, 'xx', 'audio', 'w', 'a1.mp3'))).toBe(true);
    expect(existsSync(join(out, 'xx', 'audio', 's', 'b2.mp3'))).toBe(true);
    expect(existsSync(join(out, 'xx', 'audio', 'w', 'unused.mp3'))).toBe(false);
    expect(existsSync(join(out, 'xx', 'credits.json'))).toBe(true);
    expect(existsSync(join(out, 'xx', 'tips.json'))).toBe(true);
  });

  it('fails when an audio file is missing or credits.json is absent', () => {
    audioPack(join(tmp, 'xx'), { withFile: false });
    expect(scanPacks(tmp).errors.xx).toEqual(['words.json [0].audio.src: audio file "audio/w/a1.mp3" not found in the pack folder']);
    rmSync(join(tmp, 'xx'), { recursive: true });
    audioPack(join(tmp, 'xx'), { withCredits: false });
    expect(scanPacks(tmp).errors.xx[0]).toMatch(/files\.credits: is required because the pack has audio/);
  });

  it('a pack without audio has zero audio counts', () => {
    cpSync(join(DEFAULT_PACKS_DIR, '_template'), join(tmp, 'xx'), { recursive: true });
    const p = scanPacks(tmp).index.packs[0];
    expect(p.audio).toEqual({ native: 0, tts: 0, files: 0, bytes: 0 });
    expect(p.hasAudio).toBe(false);
  });
});
