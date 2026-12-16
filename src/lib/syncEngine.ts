// Orchestrates pull → merge → push against a RemoteStore (the Supabase
// adapter in production, an in-memory fake in tests). Local-first: the app
// always reads/writes localStorage; this only reconciles it with the cloud.

import { loadAllProgress, loadSettings, loadSettingsUpdatedAt, saveProgress, saveSettings } from './progress';
import { makeSyncData, mergeData, parseSyncData, sameData, type SyncData } from './sync';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface RemoteRow { data: unknown; updatedAt: string }

export interface RemoteStore {
  /** The user's row, or null if none yet. */
  pull(): Promise<RemoteRow | null>;
  /**
   * Write `data`. `expected` = updatedAt of the row we merged against (null =
   * we saw no row). Must return false (not throw) if the row changed since,
   * so the engine can re-pull and re-merge instead of clobbering.
   */
  push(data: SyncData, expected: string | null): Promise<boolean>;
  /** Unconditional overwrite (used by "Replace" import and resets). */
  forcePush(data: SyncData): Promise<void>;
}

export interface LocalIO {
  read(): SyncData;
  write(data: SyncData): void;
}

export interface SyncState {
  status: SyncStatus;
  lastSyncAt: number | null;
  error: string | null;
  /** local changes not yet pushed */
  pending: boolean;
}

export interface EngineOptions {
  isOnline?: () => boolean;
  debounceMs?: number;
  now?: () => number;
  onState?: (s: SyncState) => void;
  initial?: Partial<SyncState>;
}

const MAX_ATTEMPTS = 4;

export class SyncEngine {
  private state: SyncState;
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readonly isOnline: () => boolean;
  private readonly debounceMs: number;
  private readonly now: () => number;

  constructor(private store: RemoteStore, private io: LocalIO, private opts: EngineOptions = {}) {
    this.isOnline = opts.isOnline ?? (() => true);
    this.debounceMs = opts.debounceMs ?? 2500;
    this.now = opts.now ?? Date.now;
    this.state = { status: 'idle', lastSyncAt: null, error: null, pending: false, ...opts.initial };
  }

  getState(): SyncState { return this.state; }

  private set(patch: Partial<SyncState>) {
    this.state = { ...this.state, ...patch };
    this.opts.onState?.(this.state);
  }

  /** Call after every local change: queues a debounced push (or waits for `online`). */
  localChanged() {
    if (this.stopped) return;
    this.set({ pending: true });
    if (!this.isOnline()) { this.set({ status: 'offline' }); return; }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.sync(); }, this.debounceMs);
  }

  /** Pull + merge + push (if needed) + save locally. Concurrent calls coalesce. */
  sync(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.isOnline()) { this.set({ status: 'offline' }); return Promise.resolve(); }
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.runOnce();
        } while (this.again && !this.stopped);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async runOnce() {
    this.set({ status: 'syncing', error: null, pending: false });
    try {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const row = await this.store.pull();
        const { data: remote, problems } = parseSyncData(row?.data);
        const local = this.io.read();
        const merged = mergeData(local, remote);
        if (problems.length) {
          // Keep what we could merge locally, but never overwrite a cloud copy we can't fully read.
          this.applyLocal(local, merged);
          throw new Error(`Cloud data has problems, not overwriting it: ${problems.join(' | ')}`);
        }
        if (!remote || !sameData(merged, remote)) {
          const ok = await this.store.push(merged, row ? row.updatedAt : null);
          if (!ok) continue; // someone else wrote in between: re-pull and re-merge
        }
        this.applyLocal(local, merged);
        this.set({ status: this.state.pending ? 'syncing' : 'synced', lastSyncAt: this.now(), error: null });
        if (this.state.pending) this.again = true;
        return;
      }
      throw new Error('Cloud copy kept changing; try again.');
    } catch (e) {
      const offline = !this.isOnline();
      this.set({ status: offline ? 'offline' : 'error', error: offline ? null : errorMessage(e), pending: true });
    }
  }

  /** Save the merged result locally without losing edits made while we were on the network. */
  private applyLocal(snapshot: SyncData, merged: SyncData) {
    const latest = this.io.read();
    const target = sameData(latest, snapshot) ? merged : mergeData(latest, merged);
    if (!sameData(target, latest)) this.io.write(target);
  }

  /** Overwrite the cloud copy with local data (Replace import / reset). */
  async replaceRemote() {
    if (!this.isOnline()) { this.set({ status: 'offline', pending: true }); return; }
    this.set({ status: 'syncing', error: null });
    try {
      await this.store.forcePush(this.io.read());
      this.set({ status: 'synced', lastSyncAt: this.now(), pending: false });
    } catch (e) {
      this.set({ status: 'error', error: errorMessage(e), pending: true });
    }
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string') return (e as { message: string }).message;
  return String(e);
}

// ---------- localStorage adapter ----------

export function readLocalData(): SyncData {
  return makeSyncData(loadSettings(), loadSettingsUpdatedAt(), loadAllProgress());
}

export function writeLocalData(d: SyncData) {
  saveSettings(d.settings, d.settingsUpdatedAt);
  for (const p of Object.values(d.progress)) saveProgress(p);
}
