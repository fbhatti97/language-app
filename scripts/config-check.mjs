// Checks for public/config.json (runtime cloud-sync config). Pure (no Node
// APIs) so it is shared by scripts/verify-dist.mjs, the tests and the app.
//
// ONLY the public "anon" key may ever be in config.json: it ships to every
// visitor. A service_role key bypasses Row Level Security, so we refuse it.

/** Decode a JWT payload without verifying it; null if it isn't JWT-shaped. */
export function decodeJwtPayload(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    return payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null;
  } catch {
    return null;
  }
}

/** Every string anywhere inside `value` (so a secret can't hide under another key). */
function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, out));
  return out;
}

/**
 * Returns a list of problems with a parsed config.json (empty = OK).
 * Fails on any JWT whose payload role is service_role, on Supabase secret
 * keys (sb_secret_…), on a non-https URL (localhost excepted) and on a
 * half-filled config.
 */
export function checkCloudConfig(config) {
  const errs = [];
  if (!config || typeof config !== 'object' || Array.isArray(config)) return ['config.json must be a JSON object'];
  for (const s of strings(config)) {
    const payload = decodeJwtPayload(s);
    if (payload && payload.role === 'service_role') errs.push('config.json contains a service_role JWT: only the anon/public key may be published');
    if (/^sb_secret_/.test(s)) errs.push('config.json contains a Supabase secret key (sb_secret_…): only the publishable/anon key may be published');
  }
  const { supabaseUrl = '', supabaseAnonKey = '' } = config;
  if (typeof supabaseUrl !== 'string' || typeof supabaseAnonKey !== 'string') errs.push('supabaseUrl and supabaseAnonKey must be strings');
  else {
    if (!!supabaseUrl !== !!supabaseAnonKey) errs.push('set both supabaseUrl and supabaseAnonKey, or leave both empty');
    if (supabaseUrl && !/^https:\/\/[^/]+/.test(supabaseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(supabaseUrl)) {
      errs.push('supabaseUrl must be an https:// URL');
    }
  }
  return [...new Set(errs)];
}
