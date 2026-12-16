import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkCloudConfig, decodeJwtPayload } from '../scripts/config-check.mjs';
import { parseCloudConfig } from '../src/lib/cloudConfig';
import { appBaseUrl, parseAuthCallback } from '../src/lib/authUrl';

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (payload: object) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.c2lnbmF0dXJl`;
const ANON = jwt({ iss: 'supabase', ref: 'abcdefgh', role: 'anon', iat: 1, exp: 2 });
const SERVICE = jwt({ iss: 'supabase', ref: 'abcdefgh', role: 'service_role', iat: 1, exp: 2 });

describe('config.json checks', () => {
  it('the committed config is valid (empty = local-only, or URL + publishable/anon key)', () => {
    const cfg = JSON.parse(readFileSync('public/config.json', 'utf8'));
    expect(checkCloudConfig(cfg)).toEqual([]);
    const parsed = parseCloudConfig(cfg);
    if (parsed !== null) expect(parsed.supabaseUrl).toMatch(/^https:\/\//);
  });

  it('decodes JWT payloads', () => {
    expect(decodeJwtPayload(ANON)).toMatchObject({ role: 'anon' });
    expect(decodeJwtPayload('not.a.jwt!')).toBeNull();
    expect(decodeJwtPayload('sb_publishable_abc')).toBeNull();
  });

  it('accepts anon/publishable keys', () => {
    expect(checkCloudConfig({ supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: ANON })).toEqual([]);
    expect(checkCloudConfig({ supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'sb_publishable_abc123' })).toEqual([]);
    expect(checkCloudConfig({ supabaseUrl: '', supabaseAnonKey: '' })).toEqual([]);
  });

  it('rejects service_role JWTs and secret keys anywhere in the file', () => {
    expect(checkCloudConfig({ supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: SERVICE }).join()).toMatch(/service_role/);
    expect(checkCloudConfig({ supabaseUrl: '', supabaseAnonKey: '', extra: { key: SERVICE } }).join()).toMatch(/service_role/);
    expect(checkCloudConfig({ supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'sb_secret_abc' }).join()).toMatch(/secret/);
    expect(parseCloudConfig({ supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: SERVICE })).toBeNull();
  });

  it('rejects half-filled configs and plain-http URLs', () => {
    expect(checkCloudConfig({ supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: '' })).not.toEqual([]);
    expect(checkCloudConfig({ supabaseUrl: 'http://x.supabase.co', supabaseAnonKey: ANON })).not.toEqual([]);
    expect(checkCloudConfig({ supabaseUrl: 'http://localhost:54321', supabaseAnonKey: ANON })).toEqual([]);
  });

  it('parseCloudConfig enables sync only for a complete, safe config', () => {
    expect(parseCloudConfig({ supabaseUrl: 'https://example.supabase.co/', supabaseAnonKey: ANON })).toEqual({ google: false, supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: ANON });
    expect(parseCloudConfig(null)).toBeNull();
    expect(parseCloudConfig({})).toBeNull();
    expect(parseCloudConfig([])).toBeNull();
  });

  it('google sign-in is opt-in via "google": true', () => {
    const base = { supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: ANON };
    expect(parseCloudConfig(base)?.google).toBe(false);
    expect(parseCloudConfig({ ...base, google: false })?.google).toBe(false);
    expect(parseCloudConfig({ ...base, google: 'true' })?.google).toBe(false);
    expect(parseCloudConfig({ ...base, google: true })?.google).toBe(true);
  });
});

describe('auth callback URLs', () => {
  it('redirect target is the app root, never a hash route', () => {
    expect(appBaseUrl({ origin: 'https://fbhatti97.github.io', pathname: '/language-app/' })).toBe('https://fbhatti97.github.io/language-app/');
    expect(appBaseUrl({ origin: 'https://fbhatti97.github.io', pathname: '/language-app/index.html' })).toBe('https://fbhatti97.github.io/language-app/');
    expect(appBaseUrl({ origin: 'https://fbhatti97.github.io', pathname: '/language-app' })).toBe('https://fbhatti97.github.io/language-app/');
    expect(appBaseUrl({ origin: 'http://localhost:4173', pathname: '/' })).toBe('http://localhost:4173/');
  });

  it('extracts the PKCE code and cleans the query, keeping the hash route', () => {
    const cb = parseAuthCallback('?code=abc123&keep=1', '#/settings');
    expect(cb).toMatchObject({ code: 'abc123', error: null, cleanSearch: '?keep=1', cleanHash: '#/settings', changed: true });
  });

  it('surfaces errors from query or hash and strips token hashes before routing', () => {
    expect(parseAuthCallback('?error=access_denied&error_description=Email+link+is+invalid', '')).toMatchObject({ error: 'Email link is invalid', cleanSearch: '', changed: true });
    const h = parseAuthCallback('', '#error=access_denied&error_code=otp_expired&error_description=Link+expired');
    expect(h).toMatchObject({ error: 'Link expired', cleanHash: '', changed: true });
    const t = parseAuthCallback('', '#access_token=xyz&refresh_token=r&type=magiclink');
    expect(t.cleanHash).toBe('');
    expect(t.changed).toBe(true);
  });

  it('leaves normal URLs alone', () => {
    expect(parseAuthCallback('', '#/grammar/ko-g01')).toMatchObject({ code: null, error: null, changed: false, cleanHash: '#/grammar/ko-g01' });
    expect(parseAuthCallback('?type=foo', '#/')).toMatchObject({ changed: false, cleanSearch: '?type=foo' });
  });
});
