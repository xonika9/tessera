import { describe, expect, it } from "vitest";
import type { BookmarkNode } from "#app/platform/types";
import {
  BackupError,
  createBackup,
  readBackup,
  restoreBackup,
  restoreBackupWithRollback,
} from "#app/shared/backup";
import { DEFAULT_CONFIG, TesseraConfigSchema } from "#app/shared/config";
import { createTranslator, resolveLocale } from "#app/shared/i18n";
import { createMemoryStore, KV_KEYS } from "#app/shared/kv";

const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3, 250, 251]);
const png = () => new Blob([PNG_BYTES], { type: "image/png" });

async function bytes(blob: Blob | undefined) {
  return blob ? [...new Uint8Array(await blob.arrayBuffer())] : null;
}

/** Minimal bookmark tree: root → bar (`1`) with the given bookmarks. */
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
    // An icon whose bookmark no longer exists is not exported.
    expect(Object.keys(payload.customIcons ?? {}).sort()).toEqual(["10", "11"]);

    const target = createMemoryStore();
    // New ids, slightly different spelling of the same URLs, and id `10` now means another site.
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

  it("restores old backups without URLs by bookmark id", async () => {
    const target = createMemoryStore();
    const raw = JSON.stringify({
      app: "tessera",
      exportedAt: "x",
      config: {},
      customIcons: { "1-1": "data:image/png;base64,AQID", missing: "data:image/png;base64,AQID" },
    });
    await restoreBackup(readBackup(raw), target, treeWith([{ id: "1-1", url: "https://a.b/" }]));
    expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))).toEqual([1, 2, 3]);
    expect(await target.get(`${KV_KEYS.iconPrefix}missing`)).toBeUndefined();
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

  it("replaces wallpaper and icons in one change and leaves favicon entries alone", async () => {
    const store = createMemoryStore();
    const favicon = { v: 1, color: "#000", hasFavicon: true };
    await store.set(KV_KEYS.wallpaper, png());
    await store.set(`${KV_KEYS.iconPrefix}old`, png());
    await store.set(`${KV_KEYS.faviconPrefix}github.com`, favicon);
    await store.replace({
      prefixes: [KV_KEYS.iconPrefix],
      keys: [KV_KEYS.wallpaper],
      puts: [
        [KV_KEYS.wallpaper, new Blob([new Uint8Array([4, 5, 6])])],
        [`${KV_KEYS.iconPrefix}1-1`, new Blob([new Uint8Array([7, 8])])],
      ],
    });
    expect(await bytes(await store.get<Blob>(KV_KEYS.wallpaper))).toEqual([4, 5, 6]);
    expect(await bytes(await store.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))).toEqual([7, 8]);
    expect(await store.get(`${KV_KEYS.iconPrefix}old`)).toBeUndefined();
    expect(await store.get(`${KV_KEYS.faviconPrefix}github.com`)).toEqual(favicon);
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
