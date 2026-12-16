import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { packPath, resolvePackUrl, loadIndex, loadPack } from '../src/lib/packs';

describe('relative pack URLs', () => {
  it('is always relative (never /packs/...)', () => {
    expect(packPath('index.json')).toBe('packs/index.json');
    expect(packPath('/ko/words.json')).toBe('packs/ko/words.json');
    expect(packPath('./es/pack.json')).toBe('packs/es/pack.json');
  });

  it('resolves under a GitHub Pages subpath', () => {
    expect(resolvePackUrl('index.json', 'https://fbhatti97.github.io/lingo/')).toBe('https://fbhatti97.github.io/lingo/packs/index.json');
    expect(resolvePackUrl('ko/pack.json', 'https://fbhatti97.github.io/lingo/index.html')).toBe('https://fbhatti97.github.io/lingo/packs/ko/pack.json');
    // hash routes don't affect resolution
    expect(resolvePackUrl('es/words.json', 'https://fbhatti97.github.io/lingo/#/grammar/es-g01')).toBe('https://fbhatti97.github.io/lingo/packs/es/words.json');
  });

  it('resolves at the site root', () => {
    expect(resolvePackUrl('index.json', 'http://localhost:5173/')).toBe('http://localhost:5173/packs/index.json');
    expect(resolvePackUrl('index.json', 'http://localhost:5173/#/settings')).toBe('http://localhost:5173/packs/index.json');
  });
});

describe('pack loading helpers', () => {
  const root = join(__dirname, '..', 'public');
  const requested: string[] = [];
  const fsFetch = async (url: string) => {
    requested.push(url);
    const path = new URL(url).pathname.replace(/^\/lingo\//, '');
    try {
      const body = readFileSync(join(root, path), 'utf8');
      return { ok: true, status: 200, json: async () => JSON.parse(body) };
    } catch {
      return { ok: false, status: 404, json: async () => null };
    }
  };
  const BASE = 'https://fbhatti97.github.io/lingo/#/';

  it('loads the generated index and full packs via relative URLs', async () => {
    const idx = await loadIndex(fsFetch, BASE);
    expect(idx.packs.map((p) => p.id).sort()).toEqual(['es', 'ja', 'ko', 'tr']);
    const ko = await loadPack({ id: 'ko' }, fsFetch, BASE);
    expect(ko.manifest.speechLang).toBe('ko-KR');
    expect(ko.words[0].order).toBe(1);
    expect(ko.words.every((w, i, a) => i === 0 || a[i - 1].order < w.order)).toBe(true);
    expect(ko.scripts[0].required).toBe(true);
    const es = await loadPack({ id: 'es' }, fsFetch, BASE);
    expect(es.scripts).toEqual([]);
    expect(es.tips.length).toBeGreaterThan(0);
    expect(es.credits.some((c) => c.kind === 'native')).toBe(true);
    const ja = await loadPack({ id: 'ja' }, fsFetch, BASE);
    expect(ja.manifest.readingName).toBe('Kana reading');
    expect(ja.words[0].reading).toBeTruthy();
    expect(requested.every((u) => u.startsWith('https://fbhatti97.github.io/lingo/packs/'))).toBe(true);
  });

  it('reports a missing pack clearly', async () => {
    await expect(loadPack({ id: 'zz' }, fsFetch, BASE)).rejects.toThrow(/zz\/pack\.json.*404/);
  });
});
