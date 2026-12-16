// Thin Supabase adapter: auth + the single-row `public.user_progress` store.
// @supabase/supabase-js is imported dynamically, so local-only users never
// download or run it.

import type { SupabaseClient, Session } from '@supabase/supabase-js';
import type { CloudConfig } from './cloudConfig';
import type { RemoteRow, RemoteStore } from './syncEngine';
import type { SyncData } from './sync';

export type { Session };
export const TABLE = 'user_progress';

export async function createSupabase(cfg: CloudConfig): Promise<SupabaseClient> {
  const { createClient } = await import('@supabase/supabase-js');
  return createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: {
      flowType: 'pkce',
      persistSession: true, // localStorage
      autoRefreshToken: true,
      detectSessionInUrl: false, // we exchange ?code= ourselves (see authUrl.ts) and clean the URL first
      storageKey: 'lingo-auth',
    },
  });
}

export function supabaseStore(client: SupabaseClient, userId: string): RemoteStore {
  return {
    async pull(): Promise<RemoteRow | null> {
      const { data, error } = await client.from(TABLE).select('data, updated_at').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      return data ? { data: data.data, updatedAt: String(data.updated_at) } : null;
    },
    async push(data: SyncData, expected: string | null): Promise<boolean> {
      if (expected === null) {
        const { error } = await client.from(TABLE).insert({ user_id: userId, data });
        if (error) {
          if (error.code === '23505') return false; // row appeared meanwhile (other device)
          throw error;
        }
        return true;
      }
      // Optimistic concurrency: only update the row we merged against.
      const { data: rows, error } = await client.from(TABLE).update({ data }).eq('user_id', userId).eq('updated_at', expected).select('user_id');
      if (error) throw error;
      return (rows?.length ?? 0) > 0;
    },
    async forcePush(data: SyncData) {
      const { error } = await client.from(TABLE).upsert({ user_id: userId, data }, { onConflict: 'user_id' });
      if (error) throw error;
    },
  };
}
