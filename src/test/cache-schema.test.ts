import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CACHE_SCHEMA_VERSION,
  createMemoryStore,
  createOnDemandCache,
  createPrefixSnapshot,
  ensureCacheSchema,
  getKeyValueStore,
  KV_KEYS,
} from "#app/shared/kv";
import { deferred } from "#app/test/helpers";

afterEach(async () => {
  vi.restoreAllMocks();
  await getKeyValueStore().deleteByPrefix(KV_KEYS.iconPrefix);
});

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

  it("migrates once when concurrent callers race on an old version", async () => {
    const kv = createMemoryStore();
    await kv.set(KV_KEYS.cacheSchemaVersion, CACHE_SCHEMA_VERSION - 1);
    await kv.set(`${KV_KEYS.faviconPrefix}stale.dev`, { v: CACHE_SCHEMA_VERSION - 1 });
    await kv.set(`${KV_KEYS.iconPrefix}1-1`, "custom");
    await kv.set(KV_KEYS.wallpaper, "wallpaper");

    const results = await Promise.all([
      ensureCacheSchema(kv),
      ensureCacheSchema(kv),
      ensureCacheSchema(kv),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await kv.entries(KV_KEYS.faviconPrefix)).toEqual([]);
    expect(await kv.get(`${KV_KEYS.iconPrefix}1-1`)).toBe("custom");
    expect(await kv.get(KV_KEYS.wallpaper)).toBe("wallpaper");
    expect(await kv.get(KV_KEYS.cacheSchemaVersion)).toBe(CACHE_SCHEMA_VERSION);
  });

  it("keeps fresh entries written after the migration when another caller checks the schema", async () => {
    const kv = createMemoryStore();
    await kv.set(KV_KEYS.cacheSchemaVersion, CACHE_SCHEMA_VERSION - 1);
    await kv.set(`${KV_KEYS.faviconPrefix}stale.dev`, { v: CACHE_SCHEMA_VERSION - 1 });
    expect(await ensureCacheSchema(kv)).toBe(true);

    const fresh = { v: CACHE_SCHEMA_VERSION, color: "#ff0000" };
    await kv.set(`${KV_KEYS.faviconPrefix}fresh.dev`, fresh);
    const results = await Promise.all([ensureCacheSchema(kv), ensureCacheSchema(kv)]);
    expect(results).toEqual([false, false]);
    expect(await kv.get(`${KV_KEYS.faviconPrefix}fresh.dev`)).toEqual(fresh);
    expect(await kv.entries(KV_KEYS.faviconPrefix)).toHaveLength(1);
  });
});

describe("createPrefixSnapshot", () => {
  const key = (id: string) => `${KV_KEYS.iconPrefix}${id}`;

  it("reads fresh bytes or absence when a key changes during a delayed load", async () => {
    const kv = getKeyValueStore();
    const updateLoad = deferred<[string, unknown][]>();
    const deleteLoad = deferred<[string, unknown][]>();
    vi.spyOn(kv, "entries")
      .mockReturnValueOnce(updateLoad.promise)
      .mockReturnValueOnce(deleteLoad.promise);

    await kv.set(key("a"), "old-a");
    const updating = createPrefixSnapshot<string>(KV_KEYS.iconPrefix, { missingMeansAbsent: true });
    const pendingUpdate = updating.get(key("a"));
    await kv.set(key("a"), "new-a");
    updating.invalidate(key("a"));
    updateLoad.resolve([[key("a"), "old-a"]]);
    await expect(pendingUpdate).resolves.toBe("new-a");

    await kv.set(key("b"), "old-b");
    const deleting = createPrefixSnapshot<string>(KV_KEYS.iconPrefix, { missingMeansAbsent: true });
    const pendingDelete = deleting.get(key("b"));
    await kv.delete(key("b"));
    deleting.invalidate(key("b"));
    deleteLoad.resolve([[key("b"), "old-b"]]);
    await expect(pendingDelete).resolves.toBeUndefined();
  });

  it("does not let an old rejected load poison a newer load started after reset", async () => {
    const kv = getKeyValueStore();
    const oldLoad = deferred<[string, unknown][]>();
    const newLoad = deferred<[string, unknown][]>();
    const entries = vi
      .spyOn(kv, "entries")
      .mockReturnValueOnce(oldLoad.promise)
      .mockReturnValueOnce(newLoad.promise);
    await kv.set(key("a"), "direct-a");
    const snapshot = createPrefixSnapshot<string>(KV_KEYS.iconPrefix, { missingMeansAbsent: true });

    const oldRead = snapshot.get(key("a"));
    snapshot.reset();
    const newRead = snapshot.get(key("a"));
    oldLoad.reject(new Error("old load failed"));
    await expect(oldRead).resolves.toBe("direct-a");

    newLoad.resolve([
      [key("a"), "new-a"],
      [key("b"), "new-b"],
    ]);
    await expect(newRead).resolves.toBe("new-a");
    await expect(snapshot.get(key("b"))).resolves.toBe("new-b");
    expect(entries).toHaveBeenCalledTimes(2);
  });

  it("retries the batch load on a later read after a failure", async () => {
    const kv = getKeyValueStore();
    await kv.set(key("a"), "stored-a");
    const originalEntries = kv.entries.bind(kv);
    const entries = vi
      .spyOn(kv, "entries")
      .mockRejectedValueOnce(new Error("batch read failed"))
      .mockImplementation((prefix) => originalEntries(prefix));
    const snapshot = createPrefixSnapshot<string>(KV_KEYS.iconPrefix, { missingMeansAbsent: true });

    await expect(snapshot.get(key("a"))).resolves.toBe("stored-a");
    expect(entries).toHaveBeenCalledTimes(1);

    await expect(snapshot.get(key("a"))).resolves.toBe("stored-a");
    expect(entries).toHaveBeenCalledTimes(2);

    await expect(snapshot.get(key("a"))).resolves.toBe("stored-a");
    expect(entries).toHaveBeenCalledTimes(2);
  });

  it("loads 100 unchanged keys with one batch call and no direct reads", async () => {
    const kv = getKeyValueStore();
    for (let i = 0; i < 100; i++) await kv.set(key(String(i)), `value-${i}`);
    const originalEntries = kv.entries.bind(kv);
    const entries = vi.spyOn(kv, "entries").mockImplementation((prefix) => originalEntries(prefix));
    const directGet = vi.spyOn(kv, "get");
    const snapshot = createPrefixSnapshot<string>(KV_KEYS.iconPrefix, { missingMeansAbsent: true });

    const values = await Promise.all(
      Array.from({ length: 100 }, (_, i) => snapshot.get(key(String(i)))),
    );
    expect(values).toEqual(Array.from({ length: 100 }, (_, i) => `value-${i}`));
    expect(entries).toHaveBeenCalledTimes(1);
    expect(directGet).not.toHaveBeenCalled();
  });

  it("applies both missingMeansAbsent policies to keys missing from the snapshot", async () => {
    const kv = getKeyValueStore();
    await kv.set(key("present"), "present-value");
    const trusting = createPrefixSnapshot<string>(KV_KEYS.iconPrefix, {
      missingMeansAbsent: true,
    });
    const fallback = createPrefixSnapshot<string>(KV_KEYS.iconPrefix, {
      missingMeansAbsent: false,
    });
    await expect(trusting.get(key("present"))).resolves.toBe("present-value");
    await expect(fallback.get(key("present"))).resolves.toBe("present-value");

    await kv.set(key("late"), "late-value");
    const directGet = vi.spyOn(kv, "get");
    await expect(trusting.get(key("late"))).resolves.toBeUndefined();
    expect(directGet).not.toHaveBeenCalled();

    await expect(fallback.get(key("late"))).resolves.toBe("late-value");
    expect(directGet).toHaveBeenCalledWith(key("late"));

    trusting.invalidate(key("late"));
    await expect(trusting.get(key("late"))).resolves.toBe("late-value");
  });
});

describe("createOnDemandCache", () => {
  const key = (id: string) => `${KV_KEYS.iconPrefix}${id}`;

  it("reads only requested keys in one batch and never scans the prefix", async () => {
    const kv = getKeyValueStore();
    const puts = Array.from(
      { length: 1000 },
      (_, i) => [key(String(i)), `value-${i}`] as [string, string],
    );
    await kv.replace({ deletePrefixes: [KV_KEYS.iconPrefix], puts });
    const getMany = vi.spyOn(kv, "getMany");
    const entries = vi.spyOn(kv, "entries");
    const cache = createOnDemandCache<string>({ maxEntries: 100 });

    const values = await Promise.all([cache.get(key("7")), cache.get(key("42"))]);
    expect(values).toEqual(["value-7", "value-42"]);
    expect(entries).not.toHaveBeenCalled();
    expect(getMany).toHaveBeenCalledTimes(1);
    expect(getMany).toHaveBeenCalledWith([key("7"), key("42")]);
  });

  it("keeps at most maxEntries loaded values and evicts the least recently used", async () => {
    const kv = getKeyValueStore();
    await kv.replace({
      deletePrefixes: [KV_KEYS.iconPrefix],
      puts: [
        [key("a"), "a-value"],
        [key("b"), "b-value"],
        [key("c"), "c-value"],
      ],
    });
    const getMany = vi.spyOn(kv, "getMany");
    const cache = createOnDemandCache<string>({ maxEntries: 2 });

    await cache.get(key("a"));
    await cache.get(key("b"));
    await cache.get(key("a")); // touch "a", so "b" becomes the oldest entry
    await cache.get(key("c")); // evicts "b"
    const callsAfterLoad = getMany.mock.calls.length;

    await cache.get(key("a"));
    await cache.get(key("c"));
    expect(getMany).toHaveBeenCalledTimes(callsAfterLoad);

    await cache.get(key("b"));
    expect(getMany).toHaveBeenCalledTimes(callsAfterLoad + 1);
  });

  it("re-reads after invalidate and reset, and returns fresh values after in-flight invalidation", async () => {
    const kv = getKeyValueStore();
    await kv.set(key("a"), "old");
    const cache = createOnDemandCache<string>({ maxEntries: 10 });

    expect(await cache.get(key("a"))).toBe("old");
    await kv.set(key("a"), "new");
    expect(await cache.get(key("a"))).toBe("old");
    cache.invalidate(key("a"));
    expect(await cache.get(key("a"))).toBe("new");

    await kv.set(key("a"), "newer");
    cache.reset();
    expect(await cache.get(key("a"))).toBe("newer");
    cache.invalidate(key("a"));

    const delayed = deferred<(string | undefined)[]>();
    vi.spyOn(kv, "getMany").mockReturnValueOnce(delayed.promise);
    await kv.set(key("a"), "fresh");
    const pending = cache.get(key("a"));
    await kv.set(key("a"), "fresher");
    cache.invalidate(key("a"));
    delayed.resolve(["fresh"]);
    await expect(pending).resolves.toBe("fresher");
  });

  it("falls back to direct reads when a batched read fails", async () => {
    const kv = getKeyValueStore();
    await kv.set(key("a"), "stored-a");
    vi.spyOn(kv, "getMany").mockRejectedValueOnce(new Error("batch read failed"));
    const cache = createOnDemandCache<string>({ maxEntries: 10 });

    await expect(cache.get(key("a"))).resolves.toBe("stored-a");
  });
});

describe("IndexedDB request failures", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("reject writes and the schema check with the request's error, not null", async () => {
    const failure = new DOMException("disk full", "QuotaExceededError");
    /** Follows the spec's order: `tx.error` is null during `error` and set before `abort`. */
    const failingTransaction = () => {
      const tx = {
        error: null as DOMException | null,
        onerror: null as ((event: unknown) => void) | null,
        onabort: null as (() => void) | null,
        objectStore: () => ({ put: fail, get: fail }),
      };
      function fail() {
        const request = { error: failure };
        queueMicrotask(() => {
          tx.onerror?.({ target: request });
          tx.error = failure;
          tx.onabort?.();
        });
        return request;
      }
      return tx;
    };
    vi.stubGlobal("indexedDB", {
      open: () => {
        const request = {
          result: { transaction: failingTransaction },
          onsuccess: null as (() => void) | null,
        };
        queueMicrotask(() => request.onsuccess?.());
        return request;
      },
    });
    vi.resetModules();
    const kv = (await import("#app/shared/kv")).getKeyValueStore();

    await expect(kv.set("wallpaper", "x")).rejects.toBe(failure);
    await expect(kv.ensurePrefixVersion("version", "favicon:", 1)).rejects.toBe(failure);
  });
});
