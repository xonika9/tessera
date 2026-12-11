/**
 * Tiny IndexedDB key-value store for binary/large assets (favicon color cache,
 * uploaded wallpaper, later custom icons). Falls back to memory when IndexedDB
 * is unavailable (unit tests, privacy modes).
 */
const DB_NAME = "tessera";
const STORE = "kv";

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  deleteByPrefix(prefix: string): Promise<void>;
}

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function createMemoryStore(): KeyValueStore {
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
  };
}

function createIdbStore(): KeyValueStore {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const open = () => {
    dbPromise ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return dbPromise;
  };
  const withStore = async <T>(
    mode: IDBTransactionMode,
    fn: (store: IDBObjectStore) => IDBRequest<T>,
  ) => {
    const db = await open();
    return promisify(fn(db.transaction(STORE, mode).objectStore(STORE)));
  };
  return {
    async get<T>(key: string) {
      return (await withStore("readonly", (s) => s.get(key))) as T | undefined;
    },
    async set(key, value) {
      await withStore("readwrite", (s) => s.put(value, key));
    },
    async delete(key) {
      await withStore("readwrite", (s) => s.delete(key));
    },
    async deleteByPrefix(prefix) {
      const range = IDBKeyRange.bound(prefix, `${prefix}￿`);
      await withStore("readwrite", (s) => s.delete(range));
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
} as const;
