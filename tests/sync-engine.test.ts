import { describe, it, expect } from 'vitest';
import { emptyProgress, migrateProgress, DEFAULT_SETTINGS, type LanguageProgress } from '../src/lib/progress';
import { newCard } from '../src/lib/srs';
import { makeSyncData, sameData, type SyncData } from '../src/lib/sync';
import { SyncEngine, type RemoteRow, type RemoteStore } from '../src/lib/syncEngine';

const withCards = (ids: string[], at: number): LanguageProgress =>
  migrateProgress({ ...emptyProgress('ko'), cards: Object.fromEntries(ids.map((id) => [id, { ...newCard(id, '2026-12-16'), updatedAt: at }])) });

class FakeStore implements RemoteStore {
  row: RemoteRow | null = null;
  version = 0;
  pushes = 0;
  failNext = false;
  beforePush?: () => void;
  async pull() { if (this.failNext) { this.failNext = false; throw new Error('network down'); } return this.row && { ...this.row, data: JSON.parse(JSON.stringify(this.row.data)) }; }
  async push(data: SyncData, expected: string | null) {
    this.beforePush?.();
    this.beforePush = undefined;
    if ((this.row?.updatedAt ?? null) !== expected) return false;
    this.pushes++;
    this.row = { data: JSON.parse(JSON.stringify(data)), updatedAt: `v${++this.version}` };
    return true;
  }
  async forcePush(data: SyncData) { this.row = { data: JSON.parse(JSON.stringify(data)), updatedAt: `v${++this.version}` }; }
}

function localIO(initial: SyncData) {
  const box = { data: initial, writes: 0 };
  return { box, io: { read: () => box.data, write: (d: SyncData) => { box.data = d; box.writes++; } } };
}

describe('SyncEngine', () => {
  it('first sign-in: pulls, merges, saves locally and pushes the merged result', async () => {
    const store = new FakeStore();
    store.row = { data: makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['remote'], 10) }), updatedAt: 'v0' };
    const { box, io } = localIO(makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['local'], 20) }));
    const e = new SyncEngine(store, io);
    await e.sync();
    expect(Object.keys(box.data.progress.ko.cards).sort()).toEqual(['local', 'remote']);
    expect(sameData(store.row!.data, box.data)).toBe(true);
    expect(e.getState().status).toBe('synced');
    expect(e.getState().lastSyncAt).not.toBeNull();
  });

  it('does not push when nothing changed', async () => {
    const store = new FakeStore();
    const { io } = localIO(makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['a'], 1) }));
    const e = new SyncEngine(store, io);
    await e.sync();
    await e.sync();
    expect(store.pushes).toBe(1);
  });

  it('re-pulls and re-merges when another device wrote in between (no clobbering)', async () => {
    const store = new FakeStore();
    store.row = { data: makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['x'], 1) }), updatedAt: 'v0' };
    const { box, io } = localIO(makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['mine'], 2) }));
    store.beforePush = () => { // the phone pushes first
      store.row = { data: makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['x', 'phone'], 3) }), updatedAt: 'phone' };
    };
    await new SyncEngine(store, io).sync();
    const cloud = (store.row!.data as SyncData).progress.ko.cards;
    expect(Object.keys(cloud).sort()).toEqual(['mine', 'phone', 'x']);
    expect(Object.keys(box.data.progress.ko.cards).sort()).toEqual(['mine', 'phone', 'x']);
  });

  it('keeps local edits made while a sync was on the network', async () => {
    const store = new FakeStore();
    const { box, io } = localIO(makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['a'], 1) }));
    store.beforePush = () => { box.data = makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['a', 'during'], 5) }); };
    await new SyncEngine(store, io).sync();
    expect(Object.keys(box.data.progress.ko.cards).sort()).toEqual(['a', 'during']);
  });

  it('queues while offline and reports errors without losing local data', async () => {
    let online = false;
    const store = new FakeStore();
    const { box, io } = localIO(makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['a'], 1) }));
    const e = new SyncEngine(store, io, { isOnline: () => online, debounceMs: 5 });
    e.localChanged();
    expect(e.getState()).toMatchObject({ status: 'offline', pending: true });
    await e.sync();
    expect(store.pushes).toBe(0);
    online = true;
    store.failNext = true;
    await e.sync();
    expect(e.getState()).toMatchObject({ status: 'error', pending: true, error: 'network down' });
    await e.sync();
    expect(e.getState()).toMatchObject({ status: 'synced', pending: false });
    expect(Object.keys(box.data.progress.ko.cards)).toEqual(['a']);
    e.stop();
  });

  it('debounces pushes after local changes', async () => {
    const store = new FakeStore();
    const { io } = localIO(makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['a'], 1) }));
    const e = new SyncEngine(store, io, { debounceMs: 20 });
    e.localChanged(); e.localChanged(); e.localChanged();
    await new Promise((r) => setTimeout(r, 60));
    expect(store.pushes).toBe(1);
  });

  it('never overwrites a cloud copy it cannot fully read', async () => {
    const store = new FakeStore();
    store.row = { data: { format: 'lingo-sync', version: 1, settings: {}, settingsUpdatedAt: 0, progress: { ko: { junk: 1 } } }, updatedAt: 'v0' };
    const { io } = localIO(makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['a'], 1) }));
    const e = new SyncEngine(store, io);
    await e.sync();
    expect(store.pushes).toBe(0);
    expect(e.getState().status).toBe('error');
  });

  it('replaceRemote overwrites the cloud copy', async () => {
    const store = new FakeStore();
    store.row = { data: makeSyncData(DEFAULT_SETTINGS, 0, { ko: withCards(['old'], 1) }), updatedAt: 'v0' };
    const { io } = localIO(makeSyncData(DEFAULT_SETTINGS, 0, {}));
    await new SyncEngine(store, io).replaceRemote();
    expect((store.row!.data as SyncData).progress).toEqual({});
  });
});
