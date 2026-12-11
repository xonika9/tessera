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
}

export const useConfigStore = create<ConfigState>((set) => ({
  config: DEFAULT_CONFIG,
  loaded: false,
  async updateConfig(next) {
    const config = TesseraConfigSchema.parse(next);
    set({ config });
    await getPlatform().storage.set(CONFIG_STORAGE_KEY, config);
  },
}));

/** Loads the persisted config and keeps it in sync with other extension pages. */
export function startConfigSync(): () => void {
  const { storage } = getPlatform();
  const load = async () => {
    const raw = await storage.get<unknown>(CONFIG_STORAGE_KEY);
    useConfigStore.setState({ config: parseStoredConfig(raw), loaded: true });
  };
  void load();
  return storage.subscribe(CONFIG_STORAGE_KEY, () => void load());
}
