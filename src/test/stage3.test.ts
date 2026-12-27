import { afterEach, describe, expect, it, vi } from "vitest";
import { setCustomIcon } from "#app/newtab/favicon/custom-icons";
import type { BookmarkNode } from "#app/platform/types";
import {
  applyBackup,
  BackupError,
  createBackup,
  MAX_ICON_BYTES,
  MAX_WALLPAPER_BYTES,
  readBackup,
  restoreBackupWithRollback,
} from "#app/shared/backup";
import { broadcast, onBroadcast, type TesseraMessage } from "#app/shared/broadcast";
import { DEFAULT_CONFIG, TesseraConfigSchema } from "#app/shared/config";
import { createTranslator, resolveLocale } from "#app/shared/i18n";
import { createMemoryStore, getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { ASSETS_LOCK, withCrossPageLock } from "#app/shared/locks";
import { deferred } from "#app/test/helpers";

const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3, 250, 251]);
const png = () => new Blob([PNG_BYTES], { type: "image/png" });

async function bytes(blob: Blob | undefined) {
  return blob ? [...new Uint8Array(await blob.arrayBuffer())] : null;
}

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

const restoreBackup = async (...args: Parameters<typeof restoreBackupWithRollback>) =>
  (await restoreBackupWithRollback(...args)).config;

const failBackup = (raw: string) => {
  try {
    readBackup(raw);
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
};

describe("backup", () => {
  it("round-trips config, wallpaper, and custom icons", async () => {
    const source = createMemoryStore();
    await source.set(KV_KEYS.wallpaper, png());
    await source.set(
      `${KV_KEYS.iconPrefix}1-1`,
      new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" }),
    );
    await source.set(`${KV_KEYS.faviconPrefix}github.com`, {
      v: 1,
      color: "#000",
      hasFavicon: true,
    });
    const config = TesseraConfigSchema.parse({
      layout: { maxColumns: 6, columnGap: 30, rowGap: 12 },
      theme: { id: "ocean", backgroundSource: "file", backgroundFileName: "beach.png" },
      language: "ru",
    });

    const tree = treeWith([{ id: "1-1", url: "https://github.com/" }]);
    const payload = await createBackup(config, source, tree, new Date("2026-12-11T10:00:00Z"));
    expect(payload.exportedAt).toBe("2026-12-11T10:00:00.000Z");
    expect(payload.backgroundDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(Object.keys(payload.customIcons ?? {})).toEqual(["1-1"]);
    expect(payload.customIconUrls).toEqual({ "1-1": "https://github.com/" });

    const target = createMemoryStore();
    await target.set(`${KV_KEYS.iconPrefix}stale`, png());
    const restored = await restoreBackup(readBackup(JSON.stringify(payload)), target, tree);

    expect(restored).toEqual(config);
    expect(await bytes(await target.get<Blob>(KV_KEYS.wallpaper))).toEqual([...PNG_BYTES]);
    expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))).toEqual([1, 2, 3]);
    expect((await target.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))?.type).toBe("image/webp");
    expect(await target.get(`${KV_KEYS.iconPrefix}stale`)).toBeUndefined();
  });

  it("matches custom icons by bookmark URL when ids differ in another browser", async () => {
    const source = createMemoryStore();
    const icon = new Blob([new Uint8Array([7, 7])], { type: "image/png" });
    await source.set(`${KV_KEYS.iconPrefix}10`, icon);
    await source.set(`${KV_KEYS.iconPrefix}11`, icon);
    await source.set(`${KV_KEYS.iconPrefix}gone`, icon);
    const payload = await createBackup(
      DEFAULT_CONFIG,
      source,
      treeWith([
        { id: "10", url: "https://www.GitHub.com/" },
        { id: "11", url: "http://192.168.1.1/admin/" },
      ]),
    );
    expect(Object.keys(payload.customIcons ?? {}).sort()).toEqual(["10", "11"]);

    const target = createMemoryStore();
    const restoredTree = treeWith([
      { id: "10", url: "https://example.org/" },
      { id: "500", url: "https://github.com" },
      { id: "501", url: "http://192.168.1.1/admin#status" },
    ]);
    await restoreBackup(readBackup(JSON.stringify(payload)), target, restoredTree);
    expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}500`))).toEqual([7, 7]);
    expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}501`))).toEqual([7, 7]);
    expect(await target.get(`${KV_KEYS.iconPrefix}10`)).toBeUndefined();
  });

  it("restores a backup without assets and clears existing ones", async () => {
    const target = createMemoryStore();
    await target.set(KV_KEYS.wallpaper, png());
    const raw = JSON.stringify({ app: "tessera", exportedAt: "x", config: {} });
    const restored = await restoreBackup(readBackup(raw), target, []);
    expect(restored).toEqual(DEFAULT_CONFIG);
    expect(await target.get(KV_KEYS.wallpaper)).toBeUndefined();
  });

  it("reports invalid JSON and invalid payloads with readable errors", () => {
    const json = failBackup("{ not json");
    expect(json).toBeInstanceOf(BackupError);
    expect((json as BackupError).kind).toBe("json");

    const wrongApp = failBackup(JSON.stringify({ app: "other", exportedAt: "x", config: {} }));
    expect((wrongApp as BackupError).kind).toBe("format");
    expect((wrongApp as BackupError).detail).toMatch(/^app: /);

    const badColumns = failBackup(
      JSON.stringify({ app: "tessera", exportedAt: "x", config: { layout: { maxColumns: 99 } } }),
    );
    expect((badColumns as BackupError).detail).toMatch(/^config\.layout\.maxColumns: /);

    const badImage = failBackup(
      JSON.stringify({
        app: "tessera",
        exportedAt: "x",
        config: {},
        customIcons: { a: "javascript:alert(1)" },
      }),
    );
    expect((badImage as BackupError).detail).toMatch(/customIcons\.a/);
  });

  it("rejects invalid backup colors and names the offending field", () => {
    const fields = [
      ["icons", "folderBackgroundColor"],
      ["dock", "backgroundColor"],
      ["theme", "backgroundColor"],
      ["theme", "filterColor"],
    ] as const;
    for (const [section, key] of fields) {
      const error = failBackup(
        JSON.stringify({
          app: "tessera",
          exportedAt: "x",
          config: { [section]: { [key]: "garbage" } },
        }),
      );
      expect(error, `${section}.${key}`).toBeInstanceOf(BackupError);
      expect((error as BackupError).kind, `${section}.${key}`).toBe("format");
      expect((error as BackupError).detail, `${section}.${key}`).toMatch(
        new RegExp(`^config\\.${section}\\.${key}: `),
      );
    }

    const payload = readBackup(
      JSON.stringify({
        app: "tessera",
        exportedAt: "x",
        config: { theme: { filterColor: "#AbC" } },
      }),
    );
    expect(payload.config.theme.filterColor).toBe("#aabbcc");
  });

  it("round-trips distinct custom icons for bookmarks sharing a URL in both key orders", async () => {
    const tree = treeWith([
      { id: "1-1", url: "https://example.com/same" },
      { id: "1-2", url: "http://www.example.com/same/#fragment" },
    ]);
    const orders = [
      ["1-1", "1-2"],
      ["1-2", "1-1"],
    ] as const;
    for (const order of orders) {
      const source = createMemoryStore();
      for (const id of order) {
        const data = id === "1-1" ? [1, 1, 1] : [2, 2, 2];
        await source.set(
          `${KV_KEYS.iconPrefix}${id}`,
          new Blob([new Uint8Array(data)], { type: "image/png" }),
        );
      }
      const payload = await createBackup(DEFAULT_CONFIG, source, tree);
      expect(Object.keys(payload.customIcons ?? {})).toEqual([...order]);

      const target = createMemoryStore();
      await restoreBackup(readBackup(JSON.stringify(payload)), target, tree);
      expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))).toEqual([1, 1, 1]);
      expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}1-2`))).toEqual([2, 2, 2]);
    }
  });

  it("round-trips two distinct icons among three bookmarks sharing a URL", async () => {
    const url = "https://example.com/same";
    const tree = treeWith(["1-1", "1-2", "1-3"].map((id) => ({ id, url })));
    const icon = (byte: number) => new Blob([new Uint8Array([byte])], { type: "image/png" });
    const source = createMemoryStore();
    await source.set(`${KV_KEYS.iconPrefix}1-1`, icon(1));
    await source.set(`${KV_KEYS.iconPrefix}1-3`, icon(3));
    const payload = await createBackup(DEFAULT_CONFIG, source, tree);

    const target = createMemoryStore();
    await restoreBackup(readBackup(JSON.stringify(payload)), target, tree);
    expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))).toEqual([1]);
    expect(await target.get(`${KV_KEYS.iconPrefix}1-2`)).toBeUndefined();
    expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}1-3`))).toEqual([3]);

    // One of the icon owners is gone: whose icon the others should get is ambiguous again.
    const withoutOwner = treeWith(["1-1", "1-2"].map((id) => ({ id, url })));
    await expect(restoreBackup(payload, createMemoryStore(), withoutOwner)).rejects.toThrow(
      /conflicting custom icons/,
    );
  });

  it("rejects an oversized wallpaper or icon before writing and accepts one at the limit", async () => {
    const tree = treeWith([{ id: "1-1", url: "https://a.b/" }]);
    const image = (size: number) =>
      `data:image/png;base64,${Buffer.alloc(size).toString("base64")}`;
    const payload = (assets: object) =>
      readBackup(JSON.stringify({ app: "tessera", exportedAt: "x", config: {}, ...assets }));
    const target = createMemoryStore();
    const existing = png();
    await target.set(KV_KEYS.wallpaper, existing);

    await expect(
      restoreBackup(payload({ backgroundDataUrl: image(MAX_WALLPAPER_BYTES + 1) }), target, tree),
    ).rejects.toMatchObject({
      name: "BackupError",
      detail: "wallpaper: image is larger than 20 MB",
    });
    await expect(
      restoreBackup(payload({ customIcons: { "1-1": image(MAX_ICON_BYTES + 1) } }), target, tree),
    ).rejects.toMatchObject({
      name: "BackupError",
      detail: "customIcons.1-1: image is larger than 2 MB",
    });
    expect(await target.get(KV_KEYS.wallpaper)).toBe(existing);

    await restoreBackup(
      payload({
        backgroundDataUrl: image(MAX_WALLPAPER_BYTES),
        customIcons: { "1-1": image(MAX_ICON_BYTES) },
      }),
      target,
      tree,
    );
    expect((await target.get<Blob>(KV_KEYS.wallpaper))?.size).toBe(MAX_WALLPAPER_BYTES);
    expect((await target.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))?.size).toBe(MAX_ICON_BYTES);
  });

  it("assigns a single icon entry to every bookmark with the same normalized URL", async () => {
    const source = createMemoryStore();
    await source.set(
      `${KV_KEYS.iconPrefix}10`,
      new Blob([new Uint8Array([5, 6])], { type: "image/png" }),
    );
    const payload = await createBackup(
      DEFAULT_CONFIG,
      source,
      treeWith([{ id: "10", url: "https://example.com/page" }]),
    );

    const target = createMemoryStore();
    await restoreBackup(
      readBackup(JSON.stringify(payload)),
      target,
      treeWith([
        { id: "70", url: "https://www.example.com/page/" },
        { id: "71", url: "http://example.com/page#top" },
      ]),
    );
    expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}70`))).toEqual([5, 6]);
    expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}71`))).toEqual([5, 6]);
  });

  it("rejects conflicting icons for the same URL without an exact id match before writing", async () => {
    const source = createMemoryStore();
    await source.set(
      `${KV_KEYS.iconPrefix}10`,
      new Blob([new Uint8Array([1])], { type: "image/png" }),
    );
    await source.set(
      `${KV_KEYS.iconPrefix}11`,
      new Blob([new Uint8Array([2])], { type: "image/png" }),
    );
    const payload = await createBackup(
      DEFAULT_CONFIG,
      source,
      treeWith([
        { id: "10", url: "https://example.com/same" },
        { id: "11", url: "https://example.com/same" },
      ]),
    );

    const target = createMemoryStore();
    await target.set(KV_KEYS.wallpaper, png());
    await target.set(
      `${KV_KEYS.iconPrefix}existing`,
      new Blob([new Uint8Array([9, 9])], { type: "image/png" }),
    );
    const error = await restoreBackup(
      readBackup(JSON.stringify(payload)),
      target,
      treeWith([
        { id: "500", url: "https://example.com/same" },
        { id: "501", url: "http://www.example.com/same/" },
      ]),
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BackupError);
    expect((error as BackupError).kind).toBe("format");
    expect((error as BackupError).detail).toMatch(/conflicting custom icons/);
    expect(await bytes(await target.get<Blob>(KV_KEYS.wallpaper))).toEqual([...PNG_BYTES]);
    expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}existing`))).toEqual([9, 9]);
    expect(await target.get(`${KV_KEYS.iconPrefix}500`)).toBeUndefined();
    expect(await target.get(`${KV_KEYS.iconPrefix}501`)).toBeUndefined();
  });

  it("restores legacy icons by id for bookmarks only, skipping folders and missing ids", async () => {
    const target = createMemoryStore();
    const raw = JSON.stringify({
      app: "tessera",
      exportedAt: "x",
      config: {},
      customIcons: {
        folder: "data:image/png;base64,AQ==",
        bookmark: "data:image/png;base64,Ag==",
        missing: "data:image/png;base64,Aw==",
      },
    });
    const tree: BookmarkNode[] = [
      {
        id: "0",
        title: "",
        children: [
          {
            id: "1",
            parentId: "0",
            title: "Bar",
            children: [
              { id: "folder", parentId: "1", title: "Folder", children: [] },
              { id: "bookmark", parentId: "1", title: "Bookmark", url: "https://a.b/" },
            ],
          },
        ],
      },
    ];

    await restoreBackup(readBackup(raw), target, tree);
    expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}bookmark`))).toEqual([2]);
    expect(await target.get(`${KV_KEYS.iconPrefix}folder`)).toBeUndefined();
    expect(await target.get(`${KV_KEYS.iconPrefix}missing`)).toBeUndefined();
    expect((await target.entries(KV_KEYS.iconPrefix)).map(([key]) => key)).toEqual([
      `${KV_KEYS.iconPrefix}bookmark`,
    ]);
  });

  it("keeps the current assets when the backup's image data is broken", async () => {
    const target = createMemoryStore();
    const wallpaper = png();
    await target.set(KV_KEYS.wallpaper, wallpaper);
    await target.set(`${KV_KEYS.iconPrefix}1-1`, png());
    const payload = readBackup(
      JSON.stringify({
        app: "tessera",
        exportedAt: "x",
        config: {},
        backgroundDataUrl: "data:image/png;base64,AAAA",
        customIcons: { "1-1": "data:image/png;base64,%%%not-base64%%%" },
      }),
    );

    const error = await restoreBackup(
      payload,
      target,
      treeWith([{ id: "1-1", url: "https://a.b/" }]),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BackupError);
    expect(await target.get(KV_KEYS.wallpaper)).toBe(wallpaper);
    expect(await target.get(`${KV_KEYS.iconPrefix}1-1`)).toBeInstanceOf(Blob);
  });

  it("stops validating images at the first one that cannot be decoded", async () => {
    const payload = readBackup(
      JSON.stringify({
        app: "tessera",
        exportedAt: "x",
        config: {},
        backgroundDataUrl: "data:image/png;base64,AQID",
        customIcons: { "1-1": "data:image/png;base64,BAUG" },
      }),
    );
    const validateImage = vi.fn(async () => {
      throw new Error("broken image");
    });
    const tree = treeWith([{ id: "1-1", url: "https://a.b/" }]);

    await expect(
      restoreBackup(payload, createMemoryStore(), tree, validateImage),
    ).rejects.toMatchObject({ detail: "wallpaper: image data could not be decoded" });
    expect(validateImage).toHaveBeenCalledTimes(1);
  });

  it("returns a rollback that restores the previous image snapshot", async () => {
    const store = createMemoryStore();
    await store.set(KV_KEYS.wallpaper, new Blob([new Uint8Array([1, 2, 3])]));
    await store.set(`${KV_KEYS.iconPrefix}1-1`, new Blob([new Uint8Array([9, 9])]));
    await store.set(`${KV_KEYS.iconPrefix}stale`, new Blob([new Uint8Array([8])]));
    await store.set(`${KV_KEYS.faviconPrefix}github.com`, { v: 1 });
    const raw = JSON.stringify({
      app: "tessera",
      exportedAt: "x",
      config: {},
      backgroundDataUrl: "data:image/png;base64,BAUG",
      customIcons: { "1-1": "data:image/png;base64,BwgJ" },
    });
    const sameTargetTree = treeWith([{ id: "1-1", url: "https://a.b/" }]);
    const restored = await restoreBackupWithRollback(readBackup(raw), store, sameTargetTree);
    expect(await bytes(await store.get<Blob>(KV_KEYS.wallpaper))).toEqual([4, 5, 6]);
    expect(await bytes(await store.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))).toEqual([7, 8, 9]);
    expect(await store.get(`${KV_KEYS.iconPrefix}stale`)).toBeUndefined();

    await restored.rollback();
    expect(await bytes(await store.get<Blob>(KV_KEYS.wallpaper))).toEqual([1, 2, 3]);
    expect(await bytes(await store.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))).toEqual([9, 9]);
    expect(await bytes(await store.get<Blob>(`${KV_KEYS.iconPrefix}stale`))).toEqual([8]);
    expect(await store.get(`${KV_KEYS.faviconPrefix}github.com`)).toEqual({ v: 1 });
  });

  it("rejects the rollback when writing the previous snapshot fails", async () => {
    const store = createMemoryStore();
    await store.set(KV_KEYS.wallpaper, png());
    let calls = 0;
    const flaky = {
      ...store,
      async replace(change: Parameters<typeof store.replace>[0]) {
        calls += 1;
        if (calls === 2) throw new Error("rollback write failed");
        await store.replace(change);
      },
    };
    const raw = JSON.stringify({
      app: "tessera",
      exportedAt: "x",
      config: {},
      backgroundDataUrl: "data:image/png;base64,BAUG",
    });
    const restored = await restoreBackupWithRollback(readBackup(raw), flaky, []);
    await expect(restored.rollback()).rejects.toThrow("rollback write failed");
  });
});

describe("asset lock", () => {
  const payload = readBackup(
    JSON.stringify({
      app: "tessera",
      exportedAt: "x",
      config: {},
      backgroundDataUrl: "data:image/png;base64,BAUG",
      customIcons: { "1-1": "data:image/png;base64,BwgJ" },
    }),
  );
  const tree = treeWith([{ id: "1-1", url: "https://a.b/" }]);
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  const barrierType = "test:barrier";
  const recordMessages = async (run: () => Promise<unknown>) => {
    const messages: TesseraMessage["type"][] = [];
    let markBarrier!: () => void;
    const barrierSeen = new Promise<void>((resolve) => {
      markBarrier = resolve;
    });
    const stop = onBroadcast((message) => {
      if ((message as { type: string }).type === barrierType) {
        markBarrier();
        return;
      }
      messages.push(message.type);
    });
    try {
      await run();
      // BroadcastChannel messages arrive asynchronously but in post order; this barrier
      // proves every message posted by `run` has been delivered without a fixed sleep.
      broadcast({ type: barrierType } as unknown as TesseraMessage);
      await barrierSeen;
    } finally {
      stop();
    }
    return messages;
  };

  afterEach(async () => {
    vi.unstubAllGlobals();
    await getKeyValueStore().deleteByPrefix(KV_KEYS.iconPrefix);
    await getKeyValueStore().delete(KV_KEYS.wallpaper);
  });

  it("without Web Locks runs tasks one at a time and survives a failed one", async () => {
    vi.stubGlobal("navigator", {});
    const gate = deferred<void>();
    const log: string[] = [];
    const first = withCrossPageLock(ASSETS_LOCK, async () => {
      log.push("first");
      await gate.promise;
      throw new Error("first failed");
    });
    const failed = expect(first).rejects.toThrow("first failed");
    const second = withCrossPageLock(ASSETS_LOCK, async () => {
      log.push("second");
      return 2;
    });
    await withCrossPageLock("tessera:other", async () => log.push("other"));
    await tick();
    expect(log).toEqual(["first", "other"]);
    gate.resolve();
    await failed;
    await expect(second).resolves.toBe(2);
  });

  it("uses Web Locks when the browser has them", async () => {
    const request = vi.fn(async (_name: string, fn: () => Promise<unknown>) => fn());
    vi.stubGlobal("navigator", { locks: { request } });
    await expect(withCrossPageLock(ASSETS_LOCK, async () => 1)).resolves.toBe(1);
    expect(request).toHaveBeenCalledWith("tessera:assets:mock", expect.any(Function));
  });

  it("reads wallpaper and icons for a backup under the assets lock", async () => {
    vi.stubGlobal("navigator", {});
    const store = createMemoryStore();
    await store.set(KV_KEYS.wallpaper, png());
    const gate = deferred<void>();
    const holding = withCrossPageLock(ASSETS_LOCK, async () => {
      await gate.promise;
    });
    let settled = false;
    const backup = createBackup(DEFAULT_CONFIG, store, []).then((payload) => {
      settled = true;
      return payload;
    });
    await tick();
    expect(settled).toBe(false);

    gate.resolve();
    await holding;
    const payload = await backup;
    expect(payload.backgroundDataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it("a rollback does not erase an icon saved while the restore was running", async () => {
    vi.stubGlobal("navigator", {});
    const kv = getKeyValueStore();
    const saving = deferred<void>();
    const saveConfig = vi.fn(() => saving.promise);
    const restore = applyBackup(payload, { kv, tree, saveConfig });
    await vi.waitFor(() => expect(saveConfig).toHaveBeenCalled());

    const upload = setCustomIcon("1-1", new Blob([new Uint8Array([42])]), { prepared: true });
    await tick();
    expect(await bytes(await kv.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))).toEqual([7, 8, 9]);

    saving.reject(new Error("quota"));
    expect((await restore).status).toBe("rolled-back");
    await upload;
    expect(await bytes(await kv.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))).toEqual([42]);
    expect(await kv.get(KV_KEYS.wallpaper)).toBeUndefined();
  });

  it("tells other pages to re-read images unless the rollback put the old ones back", async () => {
    const failSave = async () => {
      throw new Error("quota");
    };
    const all = ["wallpaper-changed", "custom-icons-changed"];

    const restored = await recordMessages(() =>
      applyBackup(payload, { kv: createMemoryStore(), tree, saveConfig: async () => undefined }),
    );
    expect(restored).toEqual(all);

    const rolledBack = await recordMessages(() =>
      applyBackup(payload, { kv: createMemoryStore(), tree, saveConfig: failSave }),
    );
    expect(rolledBack).toEqual([]);

    const store = createMemoryStore();
    const replace = vi
      .fn(store.replace)
      .mockImplementationOnce(store.replace)
      .mockRejectedValueOnce(new Error("rollback write failed"));
    const rollbackFailed = await recordMessages(async () => {
      const outcome = await applyBackup(payload, {
        kv: { ...store, replace },
        tree,
        saveConfig: failSave,
      });
      expect(outcome).toMatchObject({
        status: "rollback-failed",
        error: { message: "quota" },
        rollbackError: { message: "rollback write failed" },
      });
    });
    expect(rollbackFailed).toEqual(all);
    expect(await bytes(await store.get<Blob>(KV_KEYS.wallpaper))).toEqual([4, 5, 6]);
  });
});

describe("i18n", () => {
  it("resolves the locale from preference or browser language", () => {
    expect(resolveLocale("auto", "ru-RU")).toBe("ru");
    expect(resolveLocale("auto", "de")).toBe("en");
    expect(resolveLocale("en", "ru")).toBe("en");
  });

  it("interpolates params and picks plural forms", () => {
    const t = createTranslator("ru");
    expect(t("delete.titleOne", { title: "GitHub" })).toBe("Удалить «GitHub»?");
    expect(t("delete.titleMany", { count: 2 })).toBe("Удалить 2 элемента?");
    expect(t("delete.titleMany", { count: 5 })).toBe("Удалить 5 элементов?");
    expect(t("delete.titleMany", { count: 21 })).toBe("Удалить 21 элемент?");
    expect(createTranslator("en")("delete.nested", { count: 1, folders: 1 })).toBe(
      "This also deletes 1 bookmark inside the folder. ",
    );
  });
});
