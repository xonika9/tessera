import { afterEach, describe, expect, it, vi } from "vitest";
import {
  exceedsMaxPixels,
  exceedsWallpaperLimit,
  MAX_WALLPAPER_PIXELS,
  MAX_WALLPAPER_SIDE,
  probeImage,
} from "#app/newtab/image";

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
