import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_ICON_SIDE, MAX_WALLPAPER_PIXELS, MAX_WALLPAPER_SIDE } from "#app/newtab/image";
import { validateImage } from "#app/newtab/settings/BackupSection";
import type { BookmarkNode } from "#app/platform/types";
import {
  BackupError,
  createBackup,
  readBackup,
  restoreBackupWithRollback,
} from "#app/shared/backup";
import {
  BackupPayloadSchema,
  DEFAULT_CONFIG,
  MAX_BACKUP_CUSTOM_ICONS,
  TesseraConfigSchema,
} from "#app/shared/config";
import { createMemoryStore, KV_KEYS } from "#app/shared/kv";
import { ASSETS_LOCK, withCrossPageLock } from "#app/shared/locks";
import { deferred } from "#app/test/helpers";

const ICON = "data:image/png;base64,AQID";

const backup = (extra: object = {}) => ({
  app: "tessera",
  exportedAt: "x",
  config: {},
  ...extra,
});

const icons = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [String(index), ICON] as const));

const treeWith = (bookmarks: { id: string; url: string }[]): BookmarkNode[] => [
  {
    id: "0",
    title: "",
    children: [
      {
        id: "1",
        parentId: "0",
        title: "Bar",
        children: bookmarks.map((b) => ({ ...b, parentId: "1", title: b.id })),
      },
    ],
  },
];

describe("backup validation limits", () => {
  it("caps custom icon entries", () => {
    const result = BackupPayloadSchema.safeParse(
      backup({ customIcons: icons(MAX_BACKUP_CUSTOM_ICONS + 1) }),
    );
    expect(result.success).toBe(false);
    const error = result.error?.issues[0];
    expect(error?.path).toEqual(["customIcons"]);
    expect(error?.message).toMatch(/too many custom icons/);
  });

  it("caps custom icon URL entries", () => {
    const urls = Object.fromEntries(
      Array.from(
        { length: MAX_BACKUP_CUSTOM_ICONS + 1 },
        (_, index) => [`id-${index}`, "https://example.com/"] as const,
      ),
    );
    expect(BackupPayloadSchema.safeParse(backup({ customIconUrls: urls })).success).toBe(false);
  });

  it("rejects overlong config identifiers in backups", () => {
    for (const config of [
      { theme: { id: "x".repeat(129) } },
      { theme: { backgroundFileName: "x".repeat(1025) } },
      { dock: { folderId: "x".repeat(513) } },
      { popup: { folderId: "x".repeat(513) } },
    ]) {
      expect(BackupPayloadSchema.safeParse(backup({ config })).success).toBe(false);
    }
  });

  it("keeps the existing error path for an invalid icon data URL", () => {
    expect(() =>
      readBackup(JSON.stringify(backup({ customIcons: { a: "javascript:alert(1)" } }))),
    ).toThrow(BackupError);
  });

  it("refuses to export more custom icons than restore accepts", async () => {
    const count = MAX_BACKUP_CUSTOM_ICONS + 1;
    const store = createMemoryStore();
    const bookmarks = Array.from({ length: count }, (_, index) => ({
      id: `b${index}`,
      url: `https://example.com/${index}`,
    }));
    await Promise.all(
      bookmarks.map(({ id }) =>
        store.set(
          `${KV_KEYS.iconPrefix}${id}`,
          new Blob([new Uint8Array([1])], { type: "image/png" }),
        ),
      ),
    );
    await expect(createBackup(DEFAULT_CONFIG, store, treeWith(bookmarks))).rejects.toMatchObject({
      name: "BackupError",
      kind: "format",
      detail: `customIcons: too many custom icons (at most ${MAX_BACKUP_CUSTOM_ICONS})`,
    });
  });
});

describe("backup snapshot consistency", () => {
  it("reads the config inside the assets lock together with the exported assets", async () => {
    vi.stubGlobal("navigator", {});
    const store = createMemoryStore();
    let latest = DEFAULT_CONFIG;
    const gate = deferred<void>();
    const holding = withCrossPageLock(ASSETS_LOCK, async () => {
      await gate.promise;
      await store.set(
        KV_KEYS.wallpaper,
        new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
      );
      latest = TesseraConfigSchema.parse({
        theme: { backgroundSource: "file", backgroundFileName: "new.png" },
      });
    });
    let resolved = false;
    const readConfig = vi.fn(() => latest);
    const pending = createBackup(readConfig, store, []).then((payload) => {
      resolved = true;
      return payload;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The reader waits for the lock holder to finish writing its asset + config pair.
    expect(resolved).toBe(false);
    expect(readConfig).not.toHaveBeenCalled();

    gate.resolve();
    await holding;
    const payload = await pending;
    expect(readConfig).toHaveBeenCalledOnce();
    expect(payload.config.theme.backgroundFileName).toBe("new.png");
    expect(payload.backgroundDataUrl).toMatch(/^data:image\/png;base64,/);
    vi.unstubAllGlobals();
  });
});

describe("backup icon deduplication", () => {
  it("restores many identical icons for bookmarks sharing one URL", async () => {
    const url = "https://example.com/same";
    const ids = Array.from({ length: 40 }, (_, index) => `b${index}`);
    const payload = readBackup(
      JSON.stringify(
        backup({
          customIcons: Object.fromEntries(ids.map((id) => [id, ICON])),
          customIconUrls: Object.fromEntries(ids.map((id) => [id, url])),
        }),
      ),
    );
    const target = createMemoryStore();

    await restoreBackupWithRollback(payload, target, treeWith(ids.map((id) => ({ id, url }))));

    const entries = await target.entries<Blob>(KV_KEYS.iconPrefix);
    expect(entries.map(([key]) => key).sort()).toEqual(
      ids.map((id) => `${KV_KEYS.iconPrefix}${id}`).sort(),
    );
    for (const [, blob] of entries) {
      expect(blob.size).toBe(3);
    }
  });

  it("still rejects distinct conflicting icons for the same URL without an exact match", async () => {
    const url = "https://example.com/same";
    const payload = readBackup(
      JSON.stringify(
        backup({
          customIcons: {
            a: "data:image/png;base64,AQ==",
            b: "data:image/png;base64,Ag==",
          },
          customIconUrls: { a: url, b: url },
        }),
      ),
    );
    await expect(
      restoreBackupWithRollback(
        payload,
        createMemoryStore(),
        treeWith([
          { id: "x", url },
          { id: "y", url },
        ]),
      ),
    ).rejects.toMatchObject({ name: "BackupError", kind: "format" });
  });
});

describe("restored image dimensions", () => {
  let dimensions = { width: 64, height: 64 };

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

  afterEach(() => {
    FakeImage.decodeCalls = 0;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const install = () => {
    vi.stubGlobal("Image", FakeImage);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  };

  it("rejects a wallpaper above the wallpaper pixel limit", async () => {
    install();
    dimensions = { width: MAX_WALLPAPER_SIDE + 1, height: 100 };
    await expect(validateImage(new Blob([]), "wallpaper")).rejects.toMatchObject({
      name: "BackupError",
      kind: "format",
      detail: `wallpaper: image is larger than ${MAX_WALLPAPER_SIDE} px`,
    });
  });

  it("rejects a wallpaper above the pixel-area cap without a full decode", async () => {
    install();
    dimensions = { width: MAX_WALLPAPER_SIDE, height: MAX_WALLPAPER_SIDE };
    await expect(validateImage(new Blob([]), "wallpaper")).rejects.toMatchObject({
      name: "BackupError",
      kind: "format",
      detail: `wallpaper: image is larger than ${MAX_WALLPAPER_PIXELS} pixels`,
    });
    expect(FakeImage.decodeCalls).toBe(0);
  });

  it("accepts a wallpaper within the pixel limit", async () => {
    install();
    dimensions = { width: 7680, height: 4320 };
    await expect(validateImage(new Blob([]), "wallpaper")).resolves.toBeUndefined();
    expect(FakeImage.decodeCalls).toBe(0);
  });

  it("keeps the 4096 px limit for custom icons without a full decode", async () => {
    install();
    dimensions = { width: MAX_ICON_SIDE + 1, height: 100 };
    await expect(validateImage(new Blob([]), "customIcons.1-1")).rejects.toMatchObject({
      name: "BackupError",
      kind: "format",
      detail: `customIcons.1-1: image is larger than ${MAX_ICON_SIDE} px`,
    });
    expect(FakeImage.decodeCalls).toBe(0);
  });

  it("accepts valid custom icons and intrinsic-less SVGs without a full decode", async () => {
    install();
    dimensions = { width: MAX_ICON_SIDE, height: MAX_ICON_SIDE };
    await expect(validateImage(new Blob([]), "customIcons.1-1")).resolves.toBeUndefined();
    dimensions = { width: 0, height: 0 };
    await expect(validateImage(new Blob([]), "customIcons.1-2")).resolves.toBeUndefined();
    expect(FakeImage.decodeCalls).toBe(0);
  });
});
