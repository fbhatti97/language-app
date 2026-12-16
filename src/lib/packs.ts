// Pack discovery + loading. Every URL is RELATIVE ("packs/index.json"),
// resolved against the document base, so the app works from "/" and from a
// GitHub Pages subpath. Never fetch "/packs/...".

import type { Credit, Pack, PackIndex, PackIndexEntry, PackManifest, ScriptsFile, Tip } from './types';

export const PACKS_DIR = 'packs';

/**
 * Relative URL for a file under packs/ — always relative (never "/packs/..."),
 * so it resolves against the document base wherever the app is hosted.
 */
export function packPath(path: string): string {
  return `${PACKS_DIR}/${path.replace(/^(\.?\/)+/, '')}`;
}

/** Absolute URL of a pack file given the page's base href (document.baseURI). Hash/query are ignored. */
export function resolvePackUrl(path: string, baseHref: string): string {
  return new URL(packPath(path), baseHref).href;
}

type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

function defaultBaseHref(): string {
  return typeof document !== 'undefined' ? document.baseURI : 'http://localhost/';
}

async function getJson<T>(path: string, fetchFn: FetchLike, baseHref: string): Promise<T> {
  const url = resolvePackUrl(path, baseHref);
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`Could not load ${path} (HTTP ${res.status})`);
  return (await res.json()) as T;
}

export async function loadIndex(fetchFn: FetchLike = fetch, baseHref = defaultBaseHref()): Promise<PackIndex> {
  const idx = await getJson<PackIndex>('index.json', fetchFn, baseHref);
  if (!idx || !Array.isArray(idx.packs)) throw new Error('packs/index.json is malformed');
  return idx;
}

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

export async function loadPack(entry: Pick<PackIndexEntry, 'id'>, fetchFn: FetchLike = fetch, baseHref = defaultBaseHref()): Promise<Pack> {
  const id = encodeURIComponent(entry.id);
  const manifest = await getJson<PackManifest>(`${id}/pack.json`, fetchFn, baseHref);
  const f = manifest.files;
  const [words, grammar, resources, speaking, scripts, tips, credits] = await Promise.all([
    getJson<Pack['words']>(`${id}/${f.words}`, fetchFn, baseHref),
    getJson<Pack['grammar']>(`${id}/${f.grammar}`, fetchFn, baseHref),
    getJson<Pack['resources']>(`${id}/${f.resources}`, fetchFn, baseHref),
    getJson<Pack['speaking']>(`${id}/${f.speaking}`, fetchFn, baseHref),
    f.scripts ? getJson<ScriptsFile>(`${id}/${f.scripts}`, fetchFn, baseHref) : Promise.resolve({ scripts: [] }),
    f.tips ? getJson<Tip[]>(`${id}/${f.tips}`, fetchFn, baseHref) : Promise.resolve([] as Tip[]),
    f.credits ? getJson<Credit[]>(`${id}/${f.credits}`, fetchFn, baseHref) : Promise.resolve([] as Credit[]),
  ]);
  return {
    manifest,
    words: [...words].sort(byOrder),
    grammar: [...grammar].sort(byOrder),
    resources,
    speaking,
    scripts: scripts.scripts,
    tips,
    credits,
  };
}

/** Just pack.json + credits.json (for the Credits screen, without loading every word list). */
export async function loadPackCredits(entry: Pick<PackIndexEntry, 'id'>, fetchFn: FetchLike = fetch, baseHref = defaultBaseHref()): Promise<{ manifest: PackManifest; credits: Credit[] }> {
  const id = encodeURIComponent(entry.id);
  const manifest = await getJson<PackManifest>(`${id}/pack.json`, fetchFn, baseHref);
  const credits = manifest.files.credits ? await getJson<Credit[]>(`${id}/${manifest.files.credits}`, fetchFn, baseHref) : [];
  return { manifest, credits };
}
