import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, cpSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { scanPacks, generate, DEFAULT_PACKS_DIR } from '../scripts/gen-pack-index.mjs';
import { validateWords, validateResources, validateScripts } from '../scripts/pack-schema.mjs';

let tmp: string;
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'lingo-packs-')); });
afterEach(() => { rmSync(tmp, { recursive: true, force: true }); });

const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

describe('pack index generation', () => {
  it('the real packs validate and the index lists ko and es (template skipped)', () => {
    const { index, errors } = scanPacks(DEFAULT_PACKS_DIR);
    expect(errors).toEqual({});
    const ids = index.packs.map((p: { id: string }) => p.id);
    expect(ids.sort()).toEqual(['es', 'ko']);
    expect(ids).not.toContain('_template');
    const ko = index.packs.find((p: { id: string }) => p.id === 'ko');
    expect(ko).toMatchObject({ name: 'Korean', nativeName: '한국어', flag: '🇰🇷', scriptsFirst: true });
    expect(ko.counts).toMatchObject({ words: 402, grammar: 15, speaking: 22, scripts: 1, scriptLessons: 7 });
    expect(ko.files).toContain('scripts.json');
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
});
