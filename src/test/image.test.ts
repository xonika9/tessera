import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_ICON_EDGE, readCustomIcons, setCustomIcon } from "#app/newtab/favicon/custom-icons";
import {
  decode,
  exceedsMaxPixels,
  exceedsWallpaperLimit,
  MAX_ICON_PIXELS,
  MAX_ICON_SIDE,
  MAX_WALLPAPER_PIXELS,
  MAX_WALLPAPER_SIDE,
  probeImage,
} from "#app/newtab/image";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";

describe("wallpaper dimension limits", () => {
  it("rejects a 16384×16384 pixel-area bomb while accepting 8K", () => {
    expect(exceedsMaxPixels(MAX_WALLPAPER_SIDE, MAX_WALLPAPER_SIDE, MAX_WALLPAPER_PIXELS)).toBe(
      true,
    );
    expect(exceedsWallpaperLimit(MAX_WALLPAPER_SIDE, MAX_WALLPAPER_SIDE)).toBe(true);
    expect(exceedsWallpaperLimit(7680, 4320)).toBe(false);
  });
});

describe("probeImage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reads dimensions from onload without forcing a full decode", async () => {
    let decoded = false;
    class FakeImage {
      naturalWidth = 0;
      naturalHeight = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        this.naturalWidth = MAX_WALLPAPER_SIDE;
        this.naturalHeight = MAX_WALLPAPER_SIDE;
        queueMicrotask(() => this.onload?.());
      }
      async decode() {
        decoded = true;
      }
    }
    vi.stubGlobal("Image", FakeImage);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);

    const image = await probeImage(new Blob([]));

    expect(image.naturalWidth).toBe(MAX_WALLPAPER_SIDE);
    expect(image.naturalHeight).toBe(MAX_WALLPAPER_SIDE);
    expect(decoded).toBe(false);
  });
});

describe("custom icon dimension limits", () => {
  let dimensions = { width: 64, height: 64 };
  let drawnCanvas: { width: number; height: number } | null = null;

  class FakeImage {
    static decodeCalls = 0;
    naturalWidth = 0;
    naturalHeight = 0;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_value: string) {
      this.naturalWidth = dimensions.width;
      this.naturalHeight = dimensions.height;
      queueMicrotask(() => this.onload?.());
    }
    async decode() {
      FakeImage.decodeCalls += 1;
    }
  }

  const install = () => {
    drawnCanvas = null;
    vi.stubGlobal("Image", FakeImage);
    vi.stubGlobal("document", {
      createElement: () => {
        const canvas = {
          width: 0,
          height: 0,
          getContext: () => ({
            drawImage: () => {
              drawnCanvas = { width: canvas.width, height: canvas.height };
            },
          }),
          toBlob: (cb: (blob: Blob | null) => void, type?: string) => {
            cb(new Blob([new Uint8Array([1, 2, 3])], { type: type ?? "image/png" }));
          },
        };
        return canvas;
      },
    });
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:icon-test");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    return { createObjectURL, revokeObjectURL };
  };

  afterEach(async () => {
    FakeImage.decodeCalls = 0;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await getKeyValueStore().delete(`${KV_KEYS.iconPrefix}1-1`);
  });

  it("rejects an icon exceeding max side before img.decode() and leaves KV untouched", async () => {
    const { revokeObjectURL } = install();
    const existing = new Blob(["existing"]);
    await getKeyValueStore().set(`${KV_KEYS.iconPrefix}1-1`, existing);
    dimensions = { width: MAX_ICON_SIDE + 1, height: 100 };

    await expect(setCustomIcon("1-1", new Blob(["oversized-side"]))).rejects.toThrow(
      /maximum dimensions/,
    );

    expect(FakeImage.decodeCalls).toBe(0);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:icon-test");
    expect(await getKeyValueStore().get(`${KV_KEYS.iconPrefix}1-1`)).toBe(existing);
  });

  it("rejects a 5000×5000 icon before img.decode() and leaves KV untouched", async () => {
    const { revokeObjectURL } = install();
    dimensions = { width: 5000, height: 5000 };

    await expect(setCustomIcon("1-1", new Blob(["bomb"]))).rejects.toThrow(/maximum dimensions/);

    expect(FakeImage.decodeCalls).toBe(0);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:icon-test");
    expect(await getKeyValueStore().get(`${KV_KEYS.iconPrefix}1-1`)).toBeUndefined();
  });

  it("enforces maxPixels before img.decode() when sides alone are within maxSide", async () => {
    const { revokeObjectURL } = install();
    dimensions = { width: 2000, height: 2000 };

    await expect(
      decode(new Blob(["area-bomb"]), { maxSide: MAX_ICON_SIDE, maxPixels: 1_000_000 }),
    ).rejects.toThrow(/maximum dimensions/);

    expect(FakeImage.decodeCalls).toBe(0);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:icon-test");
  });

  it("accepts an intrinsic-less SVG (0×0) and stores a downscaled PNG", async () => {
    const { revokeObjectURL } = install();
    dimensions = { width: 0, height: 0 };

    await expect(
      setCustomIcon("1-1", new Blob(["<svg/>"], { type: "image/svg+xml" })),
    ).resolves.toBeUndefined();

    expect(FakeImage.decodeCalls).toBe(1);
    expect(drawnCanvas).toEqual({ width: MAX_ICON_EDGE, height: MAX_ICON_EDGE });
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:icon-test");
    expect(await getKeyValueStore().get<Blob>(`${KV_KEYS.iconPrefix}1-1`)).toBeInstanceOf(Blob);
  });

  it("accepts a valid raster icon up to 4096×4096 and stores a downscaled PNG", async () => {
    const { revokeObjectURL } = install();
    expect(MAX_ICON_PIXELS).toBe(MAX_ICON_SIDE ** 2);
    dimensions = { width: MAX_ICON_SIDE, height: MAX_ICON_SIDE };

    await expect(setCustomIcon("1-1", new Blob(["valid"]))).resolves.toBeUndefined();

    expect(FakeImage.decodeCalls).toBe(1);
    expect(drawnCanvas).toEqual({ width: MAX_ICON_EDGE, height: MAX_ICON_EDGE });
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:icon-test");
    expect(await getKeyValueStore().get<Blob>(`${KV_KEYS.iconPrefix}1-1`)).toBeInstanceOf(Blob);
  });
});

describe("readCustomIcons", () => {
  const ids = ["read-1", "read-2", "read-3"];

  afterEach(async () => {
    vi.restoreAllMocks();
    const store = getKeyValueStore();
    await Promise.all(ids.map((id) => store.delete(`${KV_KEYS.iconPrefix}${id}`)));
  });

  it("batches reads with a single getMany call, deduplicates ids, and omits missing entries", async () => {
    const store = getKeyValueStore();
    const blob1 = new Blob(["one"], { type: "image/png" });
    const blob3 = new Blob(["three"], { type: "image/png" });
    await store.set(`${KV_KEYS.iconPrefix}read-1`, blob1);
    await store.set(`${KV_KEYS.iconPrefix}read-3`, blob3);

    const getMany = vi.spyOn(store, "getMany");
    const get = vi.spyOn(store, "get");

    const result = await readCustomIcons(["read-1", "read-2", "read-1", "read-3", "read-2"]);

    expect(getMany).toHaveBeenCalledTimes(1);
    expect(getMany).toHaveBeenCalledWith([
      `${KV_KEYS.iconPrefix}read-1`,
      `${KV_KEYS.iconPrefix}read-2`,
      `${KV_KEYS.iconPrefix}read-3`,
    ]);
    expect(get).not.toHaveBeenCalled();
    expect(result).toEqual(
      new Map([
        ["read-1", blob1],
        ["read-3", blob3],
      ]),
    );
  });

  it("falls back to per-key reads when getMany rejects and ignores failing keys", async () => {
    const store = getKeyValueStore();
    const blob1 = new Blob(["one"], { type: "image/png" });
    const blob3 = new Blob(["three"], { type: "image/png" });
    await store.set(`${KV_KEYS.iconPrefix}read-1`, blob1);
    await store.set(`${KV_KEYS.iconPrefix}read-3`, blob3);

    vi.spyOn(store, "getMany").mockRejectedValueOnce(new Error("batch read failed"));
    const originalGet = store.get.bind(store);
    const get = vi.spyOn(store, "get").mockImplementation(async (key) => {
      if (key === `${KV_KEYS.iconPrefix}read-2`) throw new Error("entry unreadable");
      return originalGet(key);
    });

    const result = await readCustomIcons(["read-1", "read-2", "read-3", "read-1"]);

    expect(get).toHaveBeenCalledTimes(3);
    expect(result).toEqual(
      new Map([
        ["read-1", blob1],
        ["read-3", blob3],
      ]),
    );
  });

  it("returns an empty map for empty ids without reading the store", async () => {
    const store = getKeyValueStore();
    const getMany = vi.spyOn(store, "getMany");
    const get = vi.spyOn(store, "get");

    const result = await readCustomIcons([]);

    expect(result).toEqual(new Map());
    expect(getMany).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});
