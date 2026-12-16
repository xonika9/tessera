import { create } from "zustand";
import { getPlatform } from "#app/platform/index";
import {
  CONFIG_STORAGE_KEY,
  DEFAULT_CONFIG,
  parseStoredConfig,
  type TesseraConfig,
  TesseraConfigSchema,
} from "#app/shared/config";

interface ConfigState {
  config: TesseraConfig;
  loaded: boolean;
  /** The last storage read failed; a loaded config still keeps its last good snapshot. */
  error: boolean;
  /** True when the most recent save failed; cleared by the next successful save. */
  saveError: boolean;
  /** Validates, applies, and persists a whole config. */
  updateConfig(next: TesseraConfig): Promise<void>;
  /** Applies a change to the current config (settings controls use this for live preview). */
  patchConfig(recipe: (config: TesseraConfig) => TesseraConfig): Promise<void>;
}

/**
 * Own writes still in flight (by sequence), and a counter of all own writes. While
 * either says this page wrote meanwhile, a storage read is older than the store and
 * must not replace it (a live slider drag would otherwise jump back to an earlier
 * value for a moment). `confirmedConfig` is the last value storage accepted.
 */
const pendingWrites = new Set<number>();
let writeCount = 0;
let writeSeq = 0;
let latestWriteSeq = 0;
let confirmedSeq = 0;
let confirmedConfig: TesseraConfig = DEFAULT_CONFIG;
/** Active syncs whose storage read was skipped; each is retried once our writes finish. */
const deferredReloads = new Set<() => void>();

export const useConfigStore = create<ConfigState>((set, get) => ({
  config: DEFAULT_CONFIG,
  loaded: false,
  error: false,
  saveError: false,
  async updateConfig(next) {
    const config = TesseraConfigSchema.parse(next);
    const seq = ++writeSeq;
    latestWriteSeq = seq;
    pendingWrites.add(seq);
    writeCount += 1;
    set({ config });
    let failed = false;
    try {
      await getPlatform().storage.set(CONFIG_STORAGE_KEY, config);
      if (seq > confirmedSeq) {
        confirmedSeq = seq;
        confirmedConfig = config;
      }
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      pendingWrites.delete(seq);
      // Roll the live preview back only when no newer write can still supersede it;
      // an older failure must not overwrite a newer in-flight or confirmed value.
      if (![...pendingWrites].some((pending) => pending > seq)) {
        const target = confirmedConfig;
        if (get().config !== target) set({ config: target });
      }
      if (seq === latestWriteSeq && get().saveError !== failed) set({ saveError: failed });
      if (pendingWrites.size === 0 && deferredReloads.size > 0) {
        const pendingReloads = [...deferredReloads];
        deferredReloads.clear();
        for (const runReload of pendingReloads) runReload();
      }
    }
  },
  async patchConfig(recipe) {
    await get().updateConfig(recipe(get().config));
  },
}));

let retryConfig: (() => void) | null = null;

/** Retries the active config sync after a failed read (never writes defaults). */
export function retryConfigSync(): void {
  retryConfig?.();
}

/** Loads the persisted config and keeps it in sync with other extension pages. */
export function startConfigSync(): () => void {
  const { storage } = getPlatform();
  let active = true;
  let requestId = 0;
  const load = async () => {
    const id = ++requestId;
    const writesBefore = writeCount;
    let raw: unknown;
    try {
      raw = await storage.get<unknown>(CONFIG_STORAGE_KEY);
    } catch {
      if (active && id === requestId) useConfigStore.setState({ error: true });
      return;
    }
    // Drop stale responses: a newer read was requested, or this sync was stopped.
    if (!active || id !== requestId) return;
    const current = useConfigStore.getState();
    // This page wrote meanwhile, so `raw` may be older than the store: read again once
    // the writes are done instead of briefly applying the older value.
    if (current.loaded && (pendingWrites.size > 0 || writeCount !== writesBefore)) {
      if (pendingWrites.size > 0) deferredReloads.add(load);
      else void load();
      return;
    }
    const config = parseStoredConfig(raw);
    // Skip echoes of our own writes so live slider drags don't re-render everything.
    if (current.loaded && JSON.stringify(current.config) === JSON.stringify(config)) {
      if (current.error) useConfigStore.setState({ error: false });
      return;
    }
    confirmedConfig = config;
    confirmedSeq = writeSeq;
    useConfigStore.setState({ config, loaded: true, error: false });
  };
  const reloadOnce = () => void load();
  retryConfig = reloadOnce;
  void load();
  const stop = storage.subscribe(CONFIG_STORAGE_KEY, () => void load());
  return () => {
    active = false;
    deferredReloads.delete(load);
    if (retryConfig === reloadOnce) retryConfig = null;
    stop();
  };
}
