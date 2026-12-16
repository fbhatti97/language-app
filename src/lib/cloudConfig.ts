// Runtime cloud-sync config: public/config.json, fetched with a RELATIVE URL
// so the key can change without rebuilding. Empty/missing/invalid config =>
// local-only app (all sign-in UI hidden).

import { checkCloudConfig } from '../../scripts/config-check.mjs';

export interface CloudConfig { supabaseUrl: string; supabaseAnonKey: string; google: boolean }

/** A usable config, or null for local-only mode. */
export function parseCloudConfig(raw: unknown): CloudConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const supabaseUrl = typeof o.supabaseUrl === 'string' ? o.supabaseUrl.trim() : '';
  const supabaseAnonKey = typeof o.supabaseAnonKey === 'string' ? o.supabaseAnonKey.trim() : '';
  if (!supabaseUrl || !supabaseAnonKey) return null;
  const problems = checkCloudConfig({ supabaseUrl, supabaseAnonKey });
  if (problems.length) {
    console.warn(`[lingo] cloud sync disabled: ${problems.join('; ')}`);
    return null;
  }
  // "google": true in config.json shows the Google sign-in button (only once Google is enabled in Supabase).
  return { supabaseUrl: supabaseUrl.replace(/\/+$/, ''), supabaseAnonKey, google: o.google === true };
}

type FetchLike = (url: string, init?: RequestInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export async function loadCloudConfig(fetchFn: FetchLike = fetch, baseHref = document.baseURI): Promise<CloudConfig | null> {
  try {
    const res = await fetchFn(new URL('config.json', baseHref).href, { cache: 'no-cache' });
    if (!res.ok) return null;
    return parseCloudConfig(await res.json());
  } catch {
    return null; // offline with nothing cached, or missing file: local-only
  }
}
