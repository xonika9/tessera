import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_WALLPAPER_SIDE } from "#app/newtab/image";
import {
  beginWallpaperUpload,
  supersedePendingWallpaperUploads,
  uploadWallpaper,
} from "#app/newtab/settings/wallpaper-upload";
import { useConfigStore } from "#app/newtab/state/config-store";
import { getPlatform } from "#app/platform/index";
import { DEFAULT_CONFIG } from "#app/shared/config";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { type Deferred, deferred } from "#app/test/helpers";

const mocks = vi.hoisted(() => ({
  decode: vi.fn<(file: Blob) => Promise<unknown>>(),
  broadcast: vi.fn(),
}));
vi.mock("#app/newtab/image", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#app/newtab/image")>();
  return { ...actual, decode: mocks.decode };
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
  mocks.decode.mockReset().mockResolvedValue({});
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
    mocks.decode.mockImplementation((file) => {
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
    mocks.decode.mockRejectedValue(new Error("bad image"));
    expect(await uploadWallpaper(image("bad.png"), () => true)).toBe("unreadable");
    expect(await storedImage()).toBeNull();
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("rejects a wallpaper whose decoded side exceeds the pixel limit", async () => {
    mocks.decode.mockResolvedValue({
      naturalWidth: MAX_WALLPAPER_SIDE + 1,
      naturalHeight: 100,
    });
    expect(await uploadWallpaper(image("huge.png"), () => true)).toBe("too-large");
    expect(await storedImage()).toBeNull();
    expect(theme()).toEqual(DEFAULT_CONFIG.theme);
    expect(mocks.broadcast).not.toHaveBeenCalled();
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
    mocks.decode.mockImplementation((file) => {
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
});
