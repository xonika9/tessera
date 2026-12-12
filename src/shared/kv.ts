/**
 * Tiny IndexedDB key-value store for binary/large assets (favicon color cache,
 * uploaded wallpaper, custom icons). Falls back to memory when IndexedDB
 * is unavailable (unit tests, privacy modes).
 */
const DB_NAME = "tessera";
const STORE = "kv";

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  deleteByPrefix(prefix: string): Promise<void>;
  /** All `[key, value]` pairs whose key starts with `prefix`. */
  entries<T>(prefix: string): Promise<[string, T][]>;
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
  };
}

function createIdbStore(): KeyValueStore {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const open = () => {
    dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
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
  const write = async (fn: (store: IDBObjectStore) => IDBRequest) => {
    const tx = (await open()).transaction(STORE, "readwrite");
    fn(tx.objectStore(STORE));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new DOMException("Transaction aborted", "AbortError"));
    });
  };
  return {
    async get<T>(key: string) {
      return (await read((s) => s.get(key))) as T | undefined;
    },
    async set(key, value) {
      await write((s) => s.put(value, key));
    },
    async delete(key) {
      await write((s) => s.delete(key));
    },
    async deleteByPrefix(prefix) {
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
      await write((s) => s.delete(range));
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
  const stored = await kv.get<number>(KV_KEYS.cacheSchemaVersion);
  if (stored === version) return false;
  await kv.deleteByPrefix(KV_KEYS.faviconPrefix);
  await kv.set(KV_KEYS.cacheSchemaVersion, version);
  return true;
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
  const changed = new Set<string>();
  return {
    async get(key: string): Promise<T | undefined> {
      const kv = getKeyValueStore();
      if (!changed.has(key)) {
        snapshot ??= kv.entries<T>(prefix).then((entries) => new Map(entries));
        const all = await snapshot.catch(() => null);
        if (all?.has(key)) return all.get(key);
        if (all && options.missingMeansAbsent) return undefined;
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
      changed.clear();
    },
  };
}
