import { scopedName } from "#app/platform/mode";

/**
 * Tiny IndexedDB key-value store for binary/large assets (favicon color cache,
 * uploaded wallpaper, custom icons). Falls back to memory when IndexedDB
 * is unavailable (unit tests, privacy modes).
 */
const DB_NAME = "tessera";
const STORE = "kv";

export interface ReplaceChange {
  /** Delete every existing key that starts with one of these prefixes. */
  prefixes?: readonly string[];
  /** Delete these exact keys. */
  keys?: readonly string[];
  /** Write these `[key, value]` pairs after deleting. */
  puts?: readonly [key: string, value: unknown][];
}

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  deleteByPrefix(prefix: string): Promise<void>;
  /** All `[key, value]` pairs whose key starts with `prefix`. */
  entries<T>(prefix: string): Promise<[string, T][]>;
  /**
   * Atomically compares `versionKey` with `version`: when equal, does nothing and resolves
   * `false`; otherwise clears every key under `prefix`, writes `version` to `versionKey`,
   * and resolves `true` — all in one transaction, so concurrent callers cannot wipe entries
   * another caller wrote after its upgrade.
   */
  ensurePrefixVersion(versionKey: string, prefix: string, version: number): Promise<boolean>;
  /**
   * Applies all deletions and writes as one unit: on failure nothing changes,
   * and keys outside the listed prefixes/keys are left untouched.
   */
  replace(change: ReplaceChange): Promise<void>;
}

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function createMemoryStore(): KeyValueStore {
  const map = new Map<string, unknown>();
  return {
    async get<T>(key: string) {
      return map.get(key) as T | undefined;
    },
    async set(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
    async deleteByPrefix(prefix) {
      for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
    },
    async entries<T>(prefix: string) {
      return [...map.entries()].filter(([key]) => key.startsWith(prefix)) as [string, T][];
    },
    async ensurePrefixVersion(versionKey, prefix, version) {
      if (map.get(versionKey) === version) return false;
      for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
      map.set(versionKey, version);
      return true;
    },
    async replace({ prefixes = [], keys = [], puts = [] }) {
      // No awaits inside, so the whole change is applied atomically in JS.
      for (const prefix of prefixes) {
        for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
      }
      for (const key of keys) map.delete(key);
      for (const [key, value] of puts) map.set(key, value);
    },
  };
}

function createIdbStore(): KeyValueStore {
  const dbName = scopedName(DB_NAME);
  let dbPromise: Promise<IDBDatabase> | null = null;
  const open = () => {
    dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => {
        const db = request.result;
        // A closed connection (or a failed open below) is not cached: the next call reopens.
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });
    return dbPromise;
  };
  const read = async <T>(fn: (store: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open();
    return promisify(fn(db.transaction(STORE, "readonly").objectStore(STORE)));
  };
  /** Resolves once the transaction commits, not on the request's success (it may still abort). */
  const write = async (fn: (store: IDBObjectStore) => void) => {
    const tx = (await open()).transaction(STORE, "readwrite");
    const completed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new DOMException("Transaction aborted", "AbortError"));
    });
    try {
      fn(tx.objectStore(STORE));
    } catch (error) {
      // A synchronous throw leaves the transaction open, so abort it explicitly
      // and wait until it can no longer commit anything.
      try {
        tx.abort();
      } catch {
        // The transaction already finished.
      }
      await completed.catch(() => undefined);
      throw error;
    }
    await completed;
  };
  return {
    async get<T>(key: string) {
      return (await read((s) => s.get(key))) as T | undefined;
    },
    async set(key, value) {
      await write((s) => {
        s.put(value, key);
      });
    },
    async delete(key) {
      await write((s) => {
        s.delete(key);
      });
    },
    async deleteByPrefix(prefix) {
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
      await write((s) => {
        s.delete(range);
      });
    },
    async entries<T>(prefix: string) {
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
      // One transaction, so keys and values come from the same snapshot.
      const s = (await open()).transaction(STORE, "readonly").objectStore(STORE);
      const [keys, values] = await Promise.all([
        promisify(s.getAllKeys(range)),
        promisify(s.getAll(range)),
      ]);
      return keys.map((key, i) => [String(key), values[i] as T] as [string, T]);
    },
    async ensurePrefixVersion(versionKey, prefix, version) {
      const tx = (await open()).transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      let upgraded = false;
      let failure: unknown;
      const completed = new Promise<boolean>((resolve, reject) => {
        tx.oncomplete = () => resolve(upgraded);
        tx.onerror = () => reject(failure ?? tx.error);
        tx.onabort = () =>
          reject(failure ?? tx.error ?? new DOMException("Transaction aborted", "AbortError"));
      });
      const check = store.get(versionKey);
      check.onsuccess = () => {
        if (check.result === version) return;
        try {
          store.delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
          store.put(version, versionKey);
          upgraded = true;
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      return completed;
    },
    async replace({ prefixes = [], keys = [], puts = [] }) {
      await write((s) => {
        for (const prefix of prefixes) {
          s.delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
        }
        for (const key of keys) s.delete(key);
        for (const [key, value] of puts) s.put(value, key);
      });
    },
  };
}

let store: KeyValueStore | null = null;

export function getKeyValueStore(): KeyValueStore {
  store ??= typeof indexedDB === "undefined" ? createMemoryStore() : createIdbStore();
  return store;
}

export const KV_KEYS = {
  wallpaper: "wallpaper",
  faviconPrefix: "favicon:",
  iconPrefix: "icon:",
  cacheSchemaVersion: "cache-schema-version",
} as const;

/**
 * Version of the derived caches (tile colors and favicons under `favicon:`).
 * Bump it whenever the tile-color or favicon algorithm changes: on the next start
 * `ensureCacheSchema` drops the stale entries, so users never need "Clear cache".
 * User data (wallpaper, custom icons) is never touched.
 */
export const CACHE_SCHEMA_VERSION = 6;

/** Clears the derived caches when they were written by another cache schema version. */
export async function ensureCacheSchema(
  kv: KeyValueStore,
  version: number = CACHE_SCHEMA_VERSION,
): Promise<boolean> {
  return kv.ensurePrefixVersion(KV_KEYS.cacheSchemaVersion, KV_KEYS.faviconPrefix, version);
}

/**
 * Reads the keys under `prefix` from one bulk snapshot, so a page full of tiles costs
 * one IndexedDB transaction instead of one per tile. Keys changed since the snapshot
 * (`invalidate`) are read directly. A key missing from the snapshot is read directly too,
 * unless `missingMeansAbsent`: then the snapshot is trusted, which is only safe when every
 * write from another page is announced (and `invalidate`d) here.
 */
export function createPrefixSnapshot<T>(prefix: string, options: { missingMeansAbsent: boolean }) {
  let snapshot: Promise<Map<string, T>> | null = null;
  let generation = 0;
  const changed = new Set<string>();
  const startLoad = (kv: KeyValueStore): Promise<Map<string, T>> => {
    const load = kv.entries<T>(prefix).then((entries) => new Map(entries));
    snapshot = load;
    // Clear only this failed load: a reset or newer load may own the slot by now.
    void load.catch(() => {
      if (snapshot === load) snapshot = null;
    });
    return load;
  };
  return {
    async get(key: string): Promise<T | undefined> {
      const kv = getKeyValueStore();
      if (!changed.has(key)) {
        const atGeneration = generation;
        const current = snapshot ?? startLoad(kv);
        let all: Map<string, T> | null = null;
        try {
          all = await current;
        } catch {
          // A failed batch read falls back to a direct read; the next call retries the batch.
        }
        if (all && snapshot === current && generation === atGeneration && !changed.has(key)) {
          if (all.has(key)) return all.get(key);
          if (options.missingMeansAbsent) return undefined;
        }
      }
      return kv.get<T>(key);
    },
    /** `key` was written or deleted since the snapshot: read it directly from now on. */
    invalidate(key: string) {
      changed.add(key);
    },
    /** Everything under `prefix` may have changed: take a new snapshot on the next read. */
    reset() {
      snapshot = null;
      generation += 1;
      changed.clear();
    },
  };
}
