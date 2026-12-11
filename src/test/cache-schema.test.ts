import { describe, expect, it } from "vitest";
import { shortcutLabel } from "#app/newtab/menus";
import {
  CACHE_SCHEMA_VERSION,
  createMemoryStore,
  ensureCacheSchema,
  KV_KEYS,
} from "#app/shared/kv";

describe("ensureCacheSchema", () => {
  it("drops tile-color/favicon caches written by another schema version, keeps user data", async () => {
    const kv = createMemoryStore();
    await kv.set(KV_KEYS.cacheSchemaVersion, CACHE_SCHEMA_VERSION - 1);
    await kv.set(`${KV_KEYS.faviconPrefix}github.com`, { v: 2, color: "#000000" });
    await kv.set(`${KV_KEYS.iconPrefix}1-1`, "custom");
    await kv.set(KV_KEYS.wallpaper, "wallpaper");

    expect(await ensureCacheSchema(kv)).toBe(true);
    expect(await kv.entries(KV_KEYS.faviconPrefix)).toEqual([]);
    expect(await kv.get(`${KV_KEYS.iconPrefix}1-1`)).toBe("custom");
    expect(await kv.get(KV_KEYS.wallpaper)).toBe("wallpaper");
    expect(await kv.get(KV_KEYS.cacheSchemaVersion)).toBe(CACHE_SCHEMA_VERSION);
  });

  it("clears a cache that predates versioning and is a no-op once current", async () => {
    const kv = createMemoryStore();
    await kv.set(`${KV_KEYS.faviconPrefix}a.dev`, { v: 2 });
    expect(await ensureCacheSchema(kv)).toBe(true);
    expect(await kv.entries(KV_KEYS.faviconPrefix)).toEqual([]);

    await kv.set(`${KV_KEYS.faviconPrefix}b.dev`, { v: CACHE_SCHEMA_VERSION });
    expect(await ensureCacheSchema(kv)).toBe(false);
    expect(await kv.entries(KV_KEYS.faviconPrefix)).toHaveLength(1);
  });
});

describe("context menu shortcuts", () => {
  it("uses ⌘ glyphs on macOS and Ctrl elsewhere", () => {
    expect(
      ["cut", "copy", "paste", "delete"].map((id) => shortcutLabel(id as "cut", true)),
    ).toEqual(["⌘X", "⌘C", "⌘V", "⌫"]);
    expect(shortcutLabel("copy", false)).toBe("Ctrl+C");
    expect(shortcutLabel("delete", false)).toBe("Del");
  });
});
