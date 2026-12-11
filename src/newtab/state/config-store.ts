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
  /** Extension point for the Stage 3 settings window: validates, applies, and persists. */
  updateConfig(next: TesseraConfig): Promise<void>;
  /** Applies a change to the current config (settings controls use this for live preview). */
  patchConfig(recipe: (config: TesseraConfig) => TesseraConfig): Promise<void>;
}

export const useConfigStore = create<ConfigState>((set, get) => ({
  config: DEFAULT_CONFIG,
  loaded: false,
  async updateConfig(next) {
    const config = TesseraConfigSchema.parse(next);
    set({ config });
    await getPlatform().storage.set(CONFIG_STORAGE_KEY, config);
  },
  async patchConfig(recipe) {
    await get().updateConfig(recipe(get().config));
  },
}));

/** Loads the persisted config and keeps it in sync with other extension pages. */
export function startConfigSync(): () => void {
  const { storage } = getPlatform();
  const load = async () => {
    const raw = await storage.get<unknown>(CONFIG_STORAGE_KEY);
    const config = parseStoredConfig(raw);
    const current = useConfigStore.getState();
    // Skip echoes of our own writes so live slider drags don't re-render everything.
    if (current.loaded && JSON.stringify(current.config) === JSON.stringify(config)) return;
    useConfigStore.setState({ config, loaded: true });
  };
  void load();
  return storage.subscribe(CONFIG_STORAGE_KEY, () => void load());
}
