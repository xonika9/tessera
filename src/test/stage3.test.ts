import { describe, expect, it } from "vitest";
import {
  BackupError,
  blobToDataUrl,
  createBackup,
  dataUrlToBlob,
  readBackup,
  restoreBackup,
} from "#app/shared/backup";
import { DEFAULT_CONFIG, TesseraConfigSchema } from "#app/shared/config";
import { createTranslator, en, resolveLocale, ru } from "#app/shared/i18n";
import { createMemoryStore, KV_KEYS } from "#app/shared/kv";

const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3, 250, 251]);
const png = () => new Blob([PNG_BYTES], { type: "image/png" });

async function bytes(blob: Blob | undefined) {
  return blob ? [...new Uint8Array(await blob.arrayBuffer())] : null;
}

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

    const payload = await createBackup(config, source, new Date("2026-12-11T10:00:00Z"));
    expect(payload.exportedAt).toBe("2026-12-11T10:00:00.000Z");
    expect(payload.backgroundDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(Object.keys(payload.customIcons ?? {})).toEqual(["1-1"]);

    const target = createMemoryStore();
    await target.set(`${KV_KEYS.iconPrefix}stale`, png());
    const restored = await restoreBackup(readBackup(JSON.stringify(payload)), target);

    expect(restored).toEqual(config);
    expect(await bytes(await target.get<Blob>(KV_KEYS.wallpaper))).toEqual([...PNG_BYTES]);
    expect(await bytes(await target.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))).toEqual([1, 2, 3]);
    expect((await target.get<Blob>(`${KV_KEYS.iconPrefix}1-1`))?.type).toBe("image/webp");
    expect(await target.get(`${KV_KEYS.iconPrefix}stale`)).toBeUndefined();
  });

  it("restores a backup without assets and clears existing ones", async () => {
    const target = createMemoryStore();
    await target.set(KV_KEYS.wallpaper, png());
    const raw = JSON.stringify({ app: "tessera", exportedAt: "x", config: {} });
    const restored = await restoreBackup(readBackup(raw), target);
    expect(restored).toEqual(DEFAULT_CONFIG);
    expect(await target.get(KV_KEYS.wallpaper)).toBeUndefined();
  });

  it("converts blobs and data URLs both ways", async () => {
    const url = await blobToDataUrl(png());
    expect(await bytes(dataUrlToBlob(url))).toEqual([...PNG_BYTES]);
    expect(await blobToDataUrl(new Blob(["x"]))).toMatch(/^data:image\/png;base64,/);
  });

  it("reports invalid JSON and invalid payloads with readable errors", () => {
    const fail = (raw: string) => {
      try {
        readBackup(raw);
      } catch (error) {
        return error;
      }
      throw new Error("expected failure");
    };
    const json = fail("{ not json");
    expect(json).toBeInstanceOf(BackupError);
    expect((json as BackupError).kind).toBe("json");

    const wrongApp = fail(JSON.stringify({ app: "other", exportedAt: "x", config: {} }));
    expect((wrongApp as BackupError).kind).toBe("format");
    expect((wrongApp as BackupError).detail).toMatch(/^app: /);

    const badColumns = fail(
      JSON.stringify({ app: "tessera", exportedAt: "x", config: { layout: { maxColumns: 99 } } }),
    );
    expect((badColumns as BackupError).detail).toMatch(/^config\.layout\.maxColumns: /);

    const badImage = fail(
      JSON.stringify({
        app: "tessera",
        exportedAt: "x",
        config: {},
        customIcons: { a: "javascript:alert(1)" },
      }),
    );
    expect((badImage as BackupError).detail).toMatch(/customIcons\.a/);
  });
});

describe("i18n", () => {
  it("has a Russian string for every English key and no extras", () => {
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
  });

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
