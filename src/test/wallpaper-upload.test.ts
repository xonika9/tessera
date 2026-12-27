import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_WALLPAPER_SIDE } from "#app/newtab/image";
import { restoreBackupFile } from "#app/newtab/settings/BackupSection";
import { resetThemeBackground } from "#app/newtab/settings/sections";
import {
  beginWallpaperUpload,
  supersedePendingWallpaperUploads,
  uploadWallpaper,
} from "#app/newtab/settings/wallpaper-upload";
import { useConfigStore } from "#app/newtab/state/config-store";
import { getPlatform } from "#app/platform/index";
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG, type TesseraConfig } from "#app/shared/config";
import { createMemoryStore, getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { type Deferred, deferred } from "#app/test/helpers";

const mocks = vi.hoisted(() => ({
  probeImage: vi.fn<(file: Blob) => Promise<unknown>>(),
  decode: vi.fn<(file: Blob) => Promise<unknown>>(),
  broadcast: vi.fn(),
}));
vi.mock("#app/newtab/image", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#app/newtab/image")>();
  return { ...actual, probeImage: mocks.probeImage, decode: mocks.decode };
});
vi.mock("#app/shared/broadcast", () => ({ broadcast: mocks.broadcast }));

const image = (name: string) => new File([name], name, { type: "image/png" });
const storedImage = async () =>
  (await getKeyValueStore().get<Blob>(KV_KEYS.wallpaper))?.text() ?? null;
const theme = () => useConfigStore.getState().config.theme;

let saved: unknown;

beforeEach(async () => {
  saved = structuredClone(DEFAULT_CONFIG);
  const { storage } = getPlatform();
  vi.spyOn(storage, "get").mockImplementation(async () => saved as never);
  vi.spyOn(storage, "set").mockImplementation(async (_key, value) => {
    saved = structuredClone(value);
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  mocks.probeImage.mockReset().mockResolvedValue({});
  mocks.decode.mockReset();
  mocks.broadcast.mockReset();
  await useConfigStore.getState().updateConfig(DEFAULT_CONFIG);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await getKeyValueStore().delete(KV_KEYS.wallpaper);
});

describe("uploadWallpaper", () => {
  it("stores the image and its name, then tells other pages", async () => {
    expect(await uploadWallpaper(image("a.png"), () => true)).toBe("saved");
    expect(await storedImage()).toBe("a.png");
    expect(theme()).toMatchObject({ backgroundSource: "file", backgroundFileName: "a.png" });
    expect(mocks.broadcast).toHaveBeenCalledExactlyOnceWith({ type: "wallpaper-changed" });
  });

  it("keeps the newest pick when an older image finishes decoding last", async () => {
    const gates = new Map<Blob, Deferred<unknown>>();
    mocks.probeImage.mockImplementation((file) => {
      const gate = deferred<unknown>();
      gates.set(file, gate);
      return gate.promise;
    });
    let seq = 0;
    const pick = (file: File) => {
      const own = ++seq;
      return uploadWallpaper(file, () => own === seq);
    };
    const older = image("older.png");
    const newer = image("newer.png");
    const first = pick(older);
    const second = pick(newer);
    gates.get(newer)?.resolve({});
    expect(await second).toBe("saved");
    gates.get(older)?.resolve({});
    expect(await first).toBe("superseded");

    expect(await storedImage()).toBe("newer.png");
    expect(theme().backgroundFileName).toBe("newer.png");
    expect(mocks.broadcast).toHaveBeenCalledOnce();
  });

  it.each([
    { previous: "old.png", expected: "old.png" },
    { previous: null, expected: null },
  ])("puts back the previous image ($previous) when settings cannot be saved", async (row) => {
    if (row.previous) await getKeyValueStore().set(KV_KEYS.wallpaper, image(row.previous));
    vi.spyOn(getPlatform().storage, "set").mockRejectedValue(new Error("quota"));
    expect(await uploadWallpaper(image("new.png"), () => true)).toBe("failed");
    expect(await storedImage()).toBe(row.expected);
    expect(theme()).toEqual(DEFAULT_CONFIG.theme);
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("writes nothing when the image cannot be decoded", async () => {
    mocks.probeImage.mockRejectedValue(new Error("bad image"));
    expect(await uploadWallpaper(image("bad.png"), () => true)).toBe("unreadable");
    expect(await storedImage()).toBeNull();
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("rejects a wallpaper whose decoded side exceeds the pixel limit", async () => {
    mocks.probeImage.mockResolvedValue({
      naturalWidth: MAX_WALLPAPER_SIDE + 1,
      naturalHeight: 100,
    });
    expect(await uploadWallpaper(image("huge.png"), () => true)).toBe("too-large");
    expect(mocks.decode).not.toHaveBeenCalled();
    expect(await storedImage()).toBeNull();
    expect(theme()).toEqual(DEFAULT_CONFIG.theme);
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("rejects a wallpaper above the total pixel-area limit before any decode", async () => {
    mocks.probeImage.mockResolvedValue({
      naturalWidth: MAX_WALLPAPER_SIDE,
      naturalHeight: MAX_WALLPAPER_SIDE,
    });
    expect(await uploadWallpaper(image("bomb.png"), () => true)).toBe("too-large");
    expect(mocks.probeImage).toHaveBeenCalledOnce();
    expect(mocks.decode).not.toHaveBeenCalled();
    expect(await storedImage()).toBeNull();
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("accepts an 8K wallpaper within both limits", async () => {
    mocks.probeImage.mockResolvedValue({ naturalWidth: 7680, naturalHeight: 4320 });
    expect(await uploadWallpaper(image("8k.png"), () => true)).toBe("saved");
    expect(await storedImage()).toBe("8k.png");
  });

  it("stops after writing the image when a newer choice arrives before the config save", async () => {
    const kv = getKeyValueStore();
    const originalSet = kv.set.bind(kv);
    const set = vi.spyOn(kv, "set").mockImplementation(async (key, value) => {
      await originalSet(key, value);
      if (key === KV_KEYS.wallpaper) supersedePendingWallpaperUploads();
    });
    const isCurrent = beginWallpaperUpload();
    try {
      expect(await uploadWallpaper(image("old.png"), isCurrent)).toBe("superseded");
    } finally {
      set.mockRestore();
    }
    expect(await storedImage()).toBeNull();
    expect(theme()).toEqual(DEFAULT_CONFIG.theme);
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("keeps an older upload superseded across a section remount", async () => {
    const gates = new Map<Blob, Deferred<unknown>>();
    mocks.probeImage.mockImplementation((file) => {
      const gate = deferred<unknown>();
      gates.set(file, gate);
      return gate.promise;
    });
    const older = image("older.png");
    const newer = image("newer.png");
    const firstCurrent = beginWallpaperUpload();
    const first = uploadWallpaper(older, firstCurrent);
    // Leaving the Background section and picking another background replaces the guard.
    supersedePendingWallpaperUploads();
    const secondCurrent = beginWallpaperUpload();
    const second = uploadWallpaper(newer, secondCurrent);
    gates.get(newer)?.resolve({});
    expect(await second).toBe("saved");
    gates.get(older)?.resolve({});
    expect(await first).toBe("superseded");
    expect(await storedImage()).toBe("newer.png");
    expect(theme().backgroundFileName).toBe("newer.png");
    expect(mocks.broadcast).toHaveBeenCalledOnce();
  });

  it.each([{ previous: "old.png" }, { previous: null }])(
    "restores the previous backgroundFileName ($previous) when superseded during the config save",
    async (row) => {
      if (row.previous) await getKeyValueStore().set(KV_KEYS.wallpaper, image(row.previous));
      await useConfigStore.getState().updateConfig({
        ...DEFAULT_CONFIG,
        theme: { ...DEFAULT_CONFIG.theme, backgroundFileName: row.previous },
      });
      let triggered = false;
      let newer: Promise<void> | undefined;
      vi.spyOn(getPlatform().storage, "set").mockImplementation(async (key, value) => {
        saved = structuredClone(value);
        if (
          key === CONFIG_STORAGE_KEY &&
          (value as TesseraConfig).theme.backgroundFileName === "new.png" &&
          !triggered
        ) {
          triggered = true;
          supersedePendingWallpaperUploads();
          newer = useConfigStore.getState().patchConfig((config) => ({
            ...config,
            theme: { ...config.theme, backgroundSource: "color", backgroundColor: "#102030" },
          }));
        }
      });
      const isCurrent = beginWallpaperUpload();
      expect(await uploadWallpaper(image("new.png"), isCurrent)).toBe("superseded");
      expect(newer).toBeDefined();
      await newer;
      expect(await storedImage()).toBe(row.previous);
      expect(theme()).toMatchObject({
        backgroundSource: "color",
        backgroundColor: "#102030",
        backgroundFileName: row.previous,
      });
      expect((saved as TesseraConfig).theme).toMatchObject({
        backgroundSource: "color",
        backgroundFileName: row.previous,
      });
      expect(mocks.broadcast).not.toHaveBeenCalled();
    },
  );

  it("restores the previous background source when superseded during the config save", async () => {
    const initial: TesseraConfig = {
      ...DEFAULT_CONFIG,
      theme: {
        ...DEFAULT_CONFIG.theme,
        backgroundSource: "color",
        backgroundColor: "#123456",
        backgroundFileName: null,
      },
    };
    await useConfigStore.getState().updateConfig(initial);
    let triggered = false;
    let second: Promise<string> | undefined;
    vi.spyOn(getPlatform().storage, "set").mockImplementation(async (key, value) => {
      saved = structuredClone(value);
      if (
        key === CONFIG_STORAGE_KEY &&
        (value as TesseraConfig).theme.backgroundFileName === "first.png" &&
        !triggered
      ) {
        triggered = true;
        second = uploadWallpaper(image("huge.png"), beginWallpaperUpload());
      }
    });
    mocks.probeImage.mockImplementation(async (file: Blob) =>
      (file as File).name === "huge.png"
        ? { naturalWidth: MAX_WALLPAPER_SIDE + 1, naturalHeight: 100 }
        : {},
    );
    expect(await uploadWallpaper(image("first.png"), beginWallpaperUpload())).toBe("superseded");
    expect(second).toBeDefined();
    expect(await second).toBe("too-large");
    expect(await storedImage()).toBeNull();
    expect(theme()).toMatchObject({
      backgroundSource: "color",
      backgroundColor: "#123456",
      backgroundFileName: null,
    });
    expect((saved as TesseraConfig).theme).toMatchObject({
      backgroundSource: "color",
      backgroundColor: "#123456",
      backgroundFileName: null,
    });
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("ThemeSection reset supersedes a pending upload", () => {
    const isCurrent = beginWallpaperUpload();
    let recipe: ((config: TesseraConfig) => TesseraConfig) | undefined;
    resetThemeBackground((next) => {
      recipe = next;
    });
    expect(isCurrent()).toBe(false);
    expect(recipe?.(DEFAULT_CONFIG).theme).toMatchObject({
      backgroundSource: "theme",
      filterActive: false,
    });
  });

  it("BackupSection restore supersedes a pending upload before applying the backup", async () => {
    const isCurrent = beginWallpaperUpload();
    const raw = JSON.stringify({ app: "tessera", exportedAt: "x", config: {} });
    const file = new File([raw], "backup.json", { type: "application/json" });
    const saveConfig = vi.fn(async () => {
      expect(isCurrent()).toBe(false);
    });
    const outcome = await restoreBackupFile(file, {
      kv: createMemoryStore(),
      tree: [],
      saveConfig,
    });
    expect(outcome).toEqual({ status: "restored" });
    expect(saveConfig).toHaveBeenCalledOnce();
    expect(isCurrent()).toBe(false);
  });
});
