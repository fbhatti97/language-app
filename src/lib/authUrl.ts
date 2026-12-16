// Auth-callback URL handling for a hash-routed app.
//
// We use the PKCE flow, so Supabase redirects back to the app ROOT with
// `?code=...` (or `?error=...&error_description=...`) in the query string,
// never in the hash, so the hash router is unaffected. Still, an implicit-flow
// or error redirect can put `#access_token=` / `#error=` in the hash; we strip
// those BEFORE the router first reads location.hash.

export interface AuthCallback {
  code: string | null;
  error: string | null;
  /** search string to keep (auth params removed), incl. leading "?" or "" */
  cleanSearch: string;
  /** hash to keep ("" if the hash was auth params) */
  cleanHash: string;
  /** true if anything was removed */
  changed: boolean;
}

const AUTH_PARAMS = ['code', 'error', 'error_code', 'error_description', 'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type', 'provider_token', 'provider_refresh_token', 'type', 'state'];

export function parseAuthCallback(search: string, hash: string): AuthCallback {
  const q = new URLSearchParams(search.replace(/^\?/, ''));
  const code = q.get('code');
  let error = q.get('error_description') ?? q.get('error');
  let changed = false;
  if (code || error) {
    for (const k of AUTH_PARAMS) if (q.has(k)) { q.delete(k); changed = true; }
  }
  let cleanHash = hash;
  const h = hash.replace(/^#\/?/, '');
  if (/(^|&)(access_token|error|error_description|error_code)=/.test(h)) {
    const hp = new URLSearchParams(h);
    error = error ?? hp.get('error_description') ?? hp.get('error') ?? (hp.has('access_token') ? 'Unexpected sign-in response; please try again.' : null);
    cleanHash = '';
    changed = true;
  }
  const rest = q.toString();
  return { code, error, cleanSearch: rest ? `?${rest}` : '', cleanHash, changed };
}

let captured: AuthCallback | null = null;

/** Call once, before rendering: remembers + strips auth params from the URL. */
export function captureAuthCallback(): AuthCallback {
  const cb = parseAuthCallback(window.location.search, window.location.hash);
  if (cb.changed) {
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${cb.cleanSearch}${cb.cleanHash}`);
  }
  captured = cb;
  return cb;
}

/** The callback captured at boot (consumed once). */
export function takeAuthCallback(): AuthCallback | null {
  const c = captured;
  captured = null;
  return c;
}

/**
 * The app root URL to use as emailRedirectTo / redirectTo: origin + pathname of
 * the app root (no query, no hash, no trailing index.html), e.g.
 * https://fbhatti97.github.io/language-app/ or http://localhost:4173/.
 */
export function appBaseUrl(loc: { origin: string; pathname: string }): string {
  const path = loc.pathname.replace(/index\.html$/, '');
  return `${loc.origin}${path.endsWith('/') ? path : `${path}/`}`;
}
