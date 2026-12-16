// Optional cloud sync (Supabase). Everything here is inert unless
// public/config.json has a Supabase URL + anon key: then `enabled` is true
// and the Account UI / header badge appear.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useApp } from './state';
import { loadCloudConfig } from './lib/cloudConfig';
import { appBaseUrl, takeAuthCallback } from './lib/authUrl';
import { onLocalChange } from './lib/changes';
import { errorMessage, readLocalData, SyncEngine, writeLocalData, type SyncState } from './lib/syncEngine';
import { mergeData, type SyncData } from './lib/sync';
import { friendlyAuthError, isEmailNotConfirmed, isExistingUserSignup, normalizeCode, retryAfterSeconds } from './lib/authCode';

/** 'signup' = confirm a new email/password account; 'email' = one-time sign-in code. */
export type CodeKind = 'signup' | 'email';

const KEY_LAST_SYNC = 'lingo:sync:lastSyncAt';
const KEY_PENDING = 'lingo:sync:pending';
const FOCUS_THROTTLE_MS = 15_000;

export interface SyncCtx {
  /** null while config.json is loading; false = local-only */
  enabled: boolean | null;
  googleEnabled: boolean;
  ready: boolean;
  email: string | null;
  state: SyncState;
  authMessage: { ok: boolean; text: string } | null;
  clearAuthMessage(): void;
  /** Email a one-time sign-in code (the email also has a link, but the code can be typed in the app). */
  sendEmailCode(email: string): Promise<boolean>;
  verifyCode(email: string, code: string, kind: CodeKind): Promise<boolean>;
  /** Send a fresh code. `wait` = seconds the server asked us to wait, if rate-limited. */
  resendCode(email: string, kind: CodeKind): Promise<{ ok: boolean; wait?: number }>;
  signInWithGoogle(): Promise<void>;
  signInWithPassword(email: string, password: string): Promise<'ok' | 'unconfirmed' | 'error'>;
  /** 'confirm' = account created (or still unconfirmed): enter the emailed code. */
  signUpWithPassword(email: string, password: string): Promise<'signed-in' | 'confirm' | 'exists' | 'error'>;
  signOut(): Promise<void>;
  syncNow(): Promise<void>;
  /** After a local "replace" (import/reset): overwrite the cloud copy too. */
  replaceRemote(): Promise<void>;
  /** Merge an external document (e.g. imported backup) into local data. */
  mergeIn(data: SyncData): void;
}

const Ctx = createContext<SyncCtx | null>(null);

export function useSync(): SyncCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSync outside provider');
  return v;
}

function readStored(): Partial<SyncState> {
  try {
    const at = Number(localStorage.getItem(KEY_LAST_SYNC));
    return { lastSyncAt: Number.isFinite(at) && at > 0 ? at : null, pending: localStorage.getItem(KEY_PENDING) === '1' };
  } catch { return {}; }
}

const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

export function SyncProvider({ children }: { children: ReactNode }) {
  const { reloadFromStorage } = useApp();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [state, setState] = useState<SyncState>(() => ({ status: 'idle', error: null, lastSyncAt: null, pending: false, ...readStored() }));
  const [authMessage, setAuthMessage] = useState<SyncCtx['authMessage']>(null);
  const engineRef = useRef<SyncEngine | null>(null);
  const reloadRef = useRef(reloadFromStorage);
  reloadRef.current = reloadFromStorage;

  // 1. Config → client → session (incl. the ?code= PKCE callback).
  useEffect(() => {
    let alive = true;
    let unsub: (() => void) | null = null;
    (async () => {
      const cfg = await loadCloudConfig();
      if (!alive) return;
      if (!cfg) { setEnabled(false); return; }
      setEnabled(true);
      setGoogleEnabled(cfg.google);
      try {
        const { createSupabase } = await import('./lib/supabase');
        const c = await createSupabase(cfg);
        if (!alive) return;
        const cb = takeAuthCallback();
        if (cb?.error) setAuthMessage({ ok: false, text: `Sign-in failed: ${cb.error}` });
        if (cb?.code) {
          const { error } = await c.auth.exchangeCodeForSession(cb.code);
          if (error) {
            const why = /verifier/i.test(error.message)
              ? 'this link was opened in a different browser or app than the one that requested it.'
              : error.message;
            setAuthMessage({ ok: false, text: `Sign-in failed: ${why} If you just confirmed a new account, you're confirmed: sign in with your email and password. Otherwise tap Email me a code.` });
          }
          else setAuthMessage({ ok: true, text: 'Signed in.' });
        }
        const { data } = c.auth.onAuthStateChange((_event, session) => {
          // Don't call Supabase from inside this callback (auth lock); defer.
          setTimeout(() => {
            if (!alive) return;
            setEmail(session?.user.email ?? null);
            setUserId(session?.user.id ?? null);
          }, 0);
        });
        unsub = () => data.subscription.unsubscribe();
        const { data: s } = await c.auth.getSession();
        if (!alive) return;
        setEmail(s.session?.user.email ?? null);
        setUserId(s.session?.user.id ?? null);
        setClient(c);
      } catch (e) {
        setAuthMessage({ ok: false, text: `Cloud sync unavailable: ${errorMessage(e)}` });
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => { alive = false; unsub?.(); };
  }, []);

  // 2. One engine per signed-in user. Sync on sign-in / app open.
  useEffect(() => {
    if (!client || !userId) return;
    let engine: SyncEngine | null = null;
    let alive = true;
    void import('./lib/supabase').then(({ supabaseStore }) => {
      if (!alive) return;
      engine = new SyncEngine(
        supabaseStore(client, userId),
        { read: readLocalData, write: (d) => { writeLocalData(d); reloadRef.current(); } },
        {
          isOnline,
          initial: readStored(),
          onState: (s) => {
            setState(s);
            try {
              if (s.lastSyncAt) localStorage.setItem(KEY_LAST_SYNC, String(s.lastSyncAt));
              localStorage.setItem(KEY_PENDING, s.pending ? '1' : '0');
            } catch { /* storage full/blocked: non-fatal */ }
          },
        },
      );
      engineRef.current = engine;
      void engine.sync();
    });
    return () => {
      alive = false;
      engine?.stop();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [client, userId]);

  // 3. Triggers: local changes (debounced push), focus/visibility, back online.
  useEffect(() => {
    if (!userId) return;
    let lastFocusSync = 0;
    const onFocus = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastFocusSync < FOCUS_THROTTLE_MS) return;
      lastFocusSync = Date.now();
      void engineRef.current?.sync();
    };
    const onOnline = () => { void engineRef.current?.sync(); };
    const onOffline = () => setState((s) => ({ ...s, status: 'offline' }));
    const off = onLocalChange(() => engineRef.current?.localChanged());
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      off();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [userId]);

  const redirect = () => appBaseUrl(window.location);

  const clearAuthMessage = useCallback(() => setAuthMessage(null), []);

  const sendEmailCode = useCallback(async (addr: string) => {
    if (!client) return false;
    setAuthMessage(null);
    const { error } = await client.auth.signInWithOtp({ email: addr.trim(), options: { emailRedirectTo: redirect(), shouldCreateUser: true } });
    if (error) { setAuthMessage({ ok: false, text: `Could not send the code: ${friendlyAuthError(error.message)}` }); return false; }
    return true;
  }, [client]);

  const verifyCode = useCallback(async (addr: string, code: string, kind: CodeKind) => {
    if (!client) return false;
    setAuthMessage(null);
    const { error } = await client.auth.verifyOtp({ email: addr.trim(), token: normalizeCode(code), type: kind });
    if (error) { setAuthMessage({ ok: false, text: friendlyAuthError(error.message) }); return false; }
    // The auth-state listener picks up the new session and starts syncing.
    setAuthMessage({ ok: true, text: kind === 'signup' ? 'Email confirmed. You are signed in.' : 'Signed in.' });
    return true;
  }, [client]);

  const resendCode = useCallback(async (addr: string, kind: CodeKind) => {
    if (!client) return { ok: false };
    setAuthMessage(null);
    const email = addr.trim();
    const { error } = kind === 'signup'
      ? await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: redirect() } })
      : await client.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect(), shouldCreateUser: true } });
    if (error) {
      setAuthMessage({ ok: false, text: `Could not resend the code: ${friendlyAuthError(error.message)}` });
      return { ok: false, wait: retryAfterSeconds(error.message) ?? undefined };
    }
    setAuthMessage({ ok: true, text: `New code sent to ${email}. Use the code in the newest email.` });
    return { ok: true };
  }, [client]);

  const signInWithPassword = useCallback(async (addr: string, password: string) => {
    if (!client) return 'error' as const;
    setAuthMessage(null);
    const { error } = await client.auth.signInWithPassword({ email: addr.trim(), password });
    if (error) {
      if (isEmailNotConfirmed(error.message)) return 'unconfirmed' as const;
      setAuthMessage({ ok: false, text: 'Could not sign in: ' + friendlyAuthError(error.message) });
      return 'error' as const;
    }
    setAuthMessage({ ok: true, text: 'Signed in.' });
    return 'ok' as const;
  }, [client]);

  const signUpWithPassword = useCallback(async (addr: string, password: string) => {
    if (!client) return 'error' as const;
    setAuthMessage(null);
    const { data, error } = await client.auth.signUp({ email: addr.trim(), password, options: { emailRedirectTo: redirect() } });
    if (error) { setAuthMessage({ ok: false, text: 'Could not create the account: ' + friendlyAuthError(error.message) }); return 'error' as const; }
    if (data.session) { setAuthMessage({ ok: true, text: 'Account created and signed in.' }); return 'signed-in' as const; }
    if (isExistingUserSignup(data.user)) {
      setAuthMessage({ ok: false, text: 'This email already has an account. Tap Sign in instead (or Email me a code if you forgot the password).' });
      return 'exists' as const;
    }
    // Confirmation needed (a new account, or an unconfirmed one that Supabase re-sent a code for).
    return 'confirm' as const;
  }, [client]);

  const signInWithGoogle = useCallback(async () => {
    if (!client) return;
    setAuthMessage(null);
    const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect() } });
    if (error) setAuthMessage({ ok: false, text: `Google sign-in failed: ${error.message}` });
  }, [client]);

  const signOut = useCallback(async () => {
    engineRef.current?.stop();
    engineRef.current = null;
    if (client) {
      try { await client.auth.signOut({ scope: 'local' }); } catch { /* local session is removed regardless */ }
    }
    setEmail(null);
    setUserId(null);
    setState((s) => ({ ...s, status: 'idle', error: null }));
    setAuthMessage({ ok: true, text: 'Signed out. Your progress stays on this device.' });
  }, [client]);

  const syncNow = useCallback(async () => { await engineRef.current?.sync(); }, []);
  const replaceRemote = useCallback(async () => { await engineRef.current?.replaceRemote(); }, []);

  const mergeIn = useCallback((data: SyncData) => {
    writeLocalData(mergeData(readLocalData(), data));
    reloadRef.current();
    engineRef.current?.localChanged();
  }, []);

  const value = useMemo<SyncCtx>(() => ({
    enabled, googleEnabled, ready, email, state, authMessage, clearAuthMessage, sendEmailCode, verifyCode, resendCode, signInWithGoogle, signInWithPassword, signUpWithPassword, signOut, syncNow, replaceRemote, mergeIn,
  }), [enabled, googleEnabled, ready, email, state, authMessage, clearAuthMessage, sendEmailCode, verifyCode, resendCode, signInWithGoogle, signInWithPassword, signUpWithPassword, signOut, syncNow, replaceRemote, mergeIn]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
