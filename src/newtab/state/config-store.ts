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
  /** Validates, applies, and persists a whole config. */
  updateConfig(next: TesseraConfig): Promise<void>;
  /** Applies a change to the current config (settings controls use this for live preview). */
  patchConfig(recipe: (config: TesseraConfig) => TesseraConfig): Promise<void>;
}

/**
 * Own writes still in flight, and a counter of all own writes. While either says this
 * page wrote meanwhile, a storage read is older than the store and must not replace it
 * (a live slider drag would otherwise jump back to an earlier value for a moment).
 */
let writesInFlight = 0;
let writeCount = 0;
/** A storage read skipped for that reason: read again once our writes are done. */
let reloadSkipped = false;
let reload: (() => void) | null = null;

export const useConfigStore = create<ConfigState>((set, get) => ({
  config: DEFAULT_CONFIG,
  loaded: false,
  async updateConfig(next) {
    const config = TesseraConfigSchema.parse(next);
    set({ config });
    writesInFlight += 1;
    writeCount += 1;
    try {
      await getPlatform().storage.set(CONFIG_STORAGE_KEY, config);
    } finally {
      writesInFlight -= 1;
      if (writesInFlight === 0 && reloadSkipped) {
        reloadSkipped = false;
        reload?.();
      }
    }
  },
  async patchConfig(recipe) {
    await get().updateConfig(recipe(get().config));
  },
}));

/** Loads the persisted config and keeps it in sync with other extension pages. */
export function startConfigSync(): () => void {
  const { storage } = getPlatform();
  const load = async () => {
    const writesBefore = writeCount;
    const raw = await storage.get<unknown>(CONFIG_STORAGE_KEY);
    const current = useConfigStore.getState();
    // This page wrote meanwhile, so `raw` may be older than the store: read again once
    // the writes are done instead of briefly applying the older value.
    if (current.loaded && (writesInFlight > 0 || writeCount !== writesBefore)) {
      if (writesInFlight > 0) reloadSkipped = true;
      else void load();
      return;
    }
    const config = parseStoredConfig(raw);
    // Skip echoes of our own writes so live slider drags don't re-render everything.
    if (current.loaded && JSON.stringify(current.config) === JSON.stringify(config)) return;
    useConfigStore.setState({ config, loaded: true });
  };
  reload = () => void load();
  void load();
  const stop = storage.subscribe(CONFIG_STORAGE_KEY, () => void load());
  return () => {
    reload = null;
    stop();
  };
}
