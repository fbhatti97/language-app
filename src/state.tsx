import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadIndex, loadPack } from './lib/packs';
import type { Pack, PackIndex } from './lib/types';
import { toDayKey, type DayKey } from './lib/dates';
import {
  bumpLog, loadAllProgress, loadCurrent, loadProgress, loadSettings, markStudied, saveCurrent, saveProgress,
  saveSettings, emptyProgress, type DayLog, type LanguageProgress, type Settings,
} from './lib/progress';
import { speak as tts } from './lib/speech';
import { touch } from './lib/sync';
import { emitLocalChange } from './lib/changes';

interface AppState {
  index: PackIndex | null;
  indexError: string | null;
  currentId: string | null;
  pack: Pack | null;
  packError: string | null;
  progress: LanguageProgress | null;
  allProgress: Record<string, LanguageProgress>;
  settings: Settings;
  today: DayKey;
  setCurrent(id: string | null): void;
  /** Update the current language's progress. `studied` marks today as a study day. */
  update(fn: (p: LanguageProgress) => LanguageProgress, opts?: { studied?: boolean; log?: Partial<DayLog> }): void;
  setSettings(patch: Partial<Settings>): void;
  reloadFromStorage(): void;
  speak(text: string): boolean;
  /** Load (cached) any installed pack, e.g. to list its audio for offline download. */
  loadPackById(id: string): Promise<Pack>;
}

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

/** Like useApp but asserts a language pack is loaded. */
export function usePack() {
  const app = useApp();
  if (!app.pack || !app.progress) throw new Error('no pack loaded');
  return { ...app, pack: app.pack, progress: app.progress };
}

const packCache = new Map<string, Promise<Pack>>();
function getPack(id: string) {
  if (!packCache.has(id)) {
    const p = loadPack({ id });
    p.catch(() => packCache.delete(id));
    packCache.set(id, p);
  }
  return packCache.get(id)!;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [index, setIndex] = useState<PackIndex | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(() => loadCurrent());
  const [pack, setPack] = useState<Pack | null>(null);
  const [packError, setPackError] = useState<string | null>(null);
  const [allProgress, setAllProgress] = useState<Record<string, LanguageProgress>>(() => loadAllProgress());
  const [settings, setSettingsState] = useState<Settings>(() => loadSettings());
  const [today, setToday] = useState<DayKey>(() => toDayKey());

  // Keep "today" fresh (app left open past midnight / resumed from background).
  useEffect(() => {
    const tick = () => setToday(toDayKey());
    const id = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, []);

  useEffect(() => {
    loadIndex().then(setIndex).catch((e: Error) => setIndexError(e.message));
  }, []);

  // Drop a stored language that's no longer in the index.
  useEffect(() => {
    if (index && currentId && !index.packs.some((p) => p.id === currentId)) {
      setCurrentId(null);
      saveCurrent(null);
    }
  }, [index, currentId]);

  useEffect(() => {
    setPack(null);
    setPackError(null);
    if (!currentId || !index || !index.packs.some((p) => p.id === currentId)) return;
    let alive = true;
    getPack(currentId)
      .then((p) => { if (alive) setPack(p); })
      .catch((e: Error) => { if (alive) setPackError(e.message); });
    return () => { alive = false; };
  }, [currentId, index]);

  const progress = currentId ? allProgress[currentId] ?? emptyProgress(currentId) : null;

  const setCurrent = useCallback((id: string | null) => {
    setCurrentId(id);
    saveCurrent(id);
  }, []);

  const update = useCallback<AppState['update']>((fn, opts = {}) => {
    if (!currentId) return;
    setAllProgress((all) => {
      const day = toDayKey();
      const prev = all[currentId] ?? loadProgress(currentId);
      let next = fn(prev);
      if (opts.log) next = bumpLog(next, day, opts.log);
      if (opts.studied) next = markStudied(next, day);
      if (next === prev) return all;
      next = touch(prev, next, Date.now()); // timestamps for the sync merge
      saveProgress(next);
      return { ...all, [currentId]: next };
    });
    emitLocalChange();
  }, [currentId]);

  const setSettings = useCallback((patch: Partial<Settings>) => {
    setSettingsState((s) => { const n = { ...s, ...patch }; saveSettings(n, Date.now()); return n; });
    emitLocalChange();
  }, []);

  const reloadFromStorage = useCallback(() => {
    setAllProgress(loadAllProgress());
    setSettingsState(loadSettings());
    setCurrentId(loadCurrent());
  }, []);

  const speak = useCallback((text: string) => {
    if (!pack) return false;
    return tts(text, { lang: pack.manifest.speechLang, alts: pack.manifest.altSpeechLangs, rate: settings.speechRate });
  }, [pack, settings.speechRate]);

  const value = useMemo<AppState>(() => ({
    index, indexError, currentId, pack, packError, progress, allProgress, settings, today,
    setCurrent, update, setSettings, reloadFromStorage, speak, loadPackById: getPack,
  }), [index, indexError, currentId, pack, packError, progress, allProgress, settings, today, setCurrent, update, setSettings, reloadFromStorage, speak]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
