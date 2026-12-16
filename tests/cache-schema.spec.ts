import { expect, type Page, test } from "@playwright/test";
import { CACHE_SCHEMA_VERSION, KV_KEYS } from "../src/shared/kv";
import { launchExtension, MOCK_DB_NAME, waitForTiles } from "./helpers";

const OLD_VERSION = CACHE_SCHEMA_VERSION - 1;
const STALE_KEY = `${KV_KEYS.faviconPrefix}stale.example`;
const FRESH_KEY = `${KV_KEYS.faviconPrefix}github.com`;
const WALLPAPER_TEXT =
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="green"/></svg>';
const ICON_TEXT =
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="blue"/></svg>';

type StoreSnapshot = Record<string, unknown>;

async function seedOldSchema(page: Page) {
  await page.evaluate(
    async ({
      dbName,
      oldVersion,
      versionKey,
      staleKey,
      wallpaperKey,
      iconKey,
      wallpaper,
      icon,
    }) => {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => request.result.createObjectStore("kv");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("kv", "readwrite");
          const store = tx.objectStore("kv");
          store.clear();
          store.put(oldVersion, versionKey);
          store.put({ v: oldVersion, color: "#111111" }, staleKey);
          store.put(new Blob([wallpaper], { type: "image/svg+xml" }), wallpaperKey);
          store.put(new Blob([icon], { type: "image/svg+xml" }), iconKey);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        };
      });
    },
    {
      dbName: MOCK_DB_NAME,
      oldVersion: OLD_VERSION,
      wallpaper: WALLPAPER_TEXT,
      icon: ICON_TEXT,
      versionKey: KV_KEYS.cacheSchemaVersion,
      staleKey: STALE_KEY,
      wallpaperKey: KV_KEYS.wallpaper,
      iconKey: `${KV_KEYS.iconPrefix}1-2`,
    },
  );
}

async function readStore(page: Page): Promise<StoreSnapshot> {
  return page.evaluate(async (dbName) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    try {
      const store = db.transaction("kv", "readonly").objectStore("kv");
      const [keys, values] = await Promise.all([
        new Promise<IDBValidKey[]>((resolve, reject) => {
          const request = store.getAllKeys();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        }),
        new Promise<unknown[]>((resolve, reject) => {
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        }),
      ]);
      const snapshot: Record<string, unknown> = {};
      for (let i = 0; i < keys.length; i += 1) {
        const key = String(keys[i]);
        const value = values[i];
        snapshot[key] =
          value instanceof Blob ? { blobType: value.type, text: await value.text() } : value;
      }
      return snapshot;
    } finally {
      db.close();
    }
  }, MOCK_DB_NAME);
}

async function launchWithSeededOldSchema() {
  const launched = await launchExtension();
  const seedPage = await launched.context.newPage();
  await seedPage.goto(`chrome-extension://${launched.extensionId}/newtab.html?mock=1`);
  await waitForTiles(seedPage);
  await seedOldSchema(seedPage);
  await seedPage.close();
  return launched;
}

const userDataSnapshot = {
  [KV_KEYS.wallpaper]: { blobType: "image/svg+xml", text: WALLPAPER_TEXT },
  [`${KV_KEYS.iconPrefix}1-2`]: { blobType: "image/svg+xml", text: ICON_TEXT },
};

test("a fresh favicon written by the first tab survives a second tab's startup", async () => {
  const { context, extensionId } = await launchWithSeededOldSchema();
  try {
    const url = `chrome-extension://${extensionId}/newtab.html?mock=1`;
    const tab1 = await context.newPage();
    await tab1.goto(url);
    await waitForTiles(tab1);
    await expect
      .poll(async () => (await readStore(tab1))[FRESH_KEY])
      .toMatchObject({ v: CACHE_SCHEMA_VERSION });
    const afterTab1 = await readStore(tab1);
    expect(afterTab1[KV_KEYS.cacheSchemaVersion]).toBe(CACHE_SCHEMA_VERSION);
    expect(afterTab1[STALE_KEY]).toBeUndefined();
    expect(afterTab1).toMatchObject(userDataSnapshot);
    const freshEntry = afterTab1[FRESH_KEY];
    expect(freshEntry).toBeDefined();

    const tab2 = await context.newPage();
    await tab2.goto(url);
    await waitForTiles(tab2);
    const afterTab2 = await readStore(tab2);
    expect(afterTab2[FRESH_KEY]).toEqual(freshEntry);
    expect(afterTab2[STALE_KEY]).toBeUndefined();
    expect(afterTab2[KV_KEYS.cacheSchemaVersion]).toBe(CACHE_SCHEMA_VERSION);
    expect(afterTab2).toMatchObject(userDataSnapshot);
  } finally {
    await context.close();
  }
});

test("two tabs starting concurrently on an old schema migrate once cleanly", async () => {
  const { context, extensionId } = await launchWithSeededOldSchema();
  try {
    const url = `chrome-extension://${extensionId}/newtab.html?mock=1`;
    const tab1 = await context.newPage();
    const tab2 = await context.newPage();
    await Promise.all([tab1.goto(url), tab2.goto(url)]);
    await Promise.all([waitForTiles(tab1), waitForTiles(tab2)]);
    await expect
      .poll(async () => (await readStore(tab1))[FRESH_KEY])
      .toMatchObject({ v: CACHE_SCHEMA_VERSION });
    const snapshot = await readStore(tab1);
    expect(snapshot[KV_KEYS.cacheSchemaVersion]).toBe(CACHE_SCHEMA_VERSION);
    expect(snapshot[STALE_KEY]).toBeUndefined();
    expect(snapshot).toMatchObject(userDataSnapshot);
    for (const [key, value] of Object.entries(snapshot)) {
      if (key.startsWith(KV_KEYS.faviconPrefix)) {
        expect(value).toMatchObject({ v: CACHE_SCHEMA_VERSION });
      }
    }
  } finally {
    await context.close();
  }
});

test("aborting the schema upgrade transaction leaves the old version and cache intact", async () => {
  const { context, extensionId } = await launchWithSeededOldSchema();
  try {
    const tab = await context.newPage();
    await tab.addInitScript(
      ({ versionKey }) => {
        const originalPut = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (
          this: IDBObjectStore,
          value: unknown,
          key?: IDBValidKey,
        ) {
          if (key === versionKey) throw new Error("simulated abort");
          return originalPut.call(this, value, key);
        } as typeof IDBObjectStore.prototype.put;
      },
      { versionKey: KV_KEYS.cacheSchemaVersion },
    );
    await tab.goto(`chrome-extension://${extensionId}/newtab.html?mock=1`);
    await waitForTiles(tab);
    // The page kept working after the failed migration and wrote a fresh entry.
    await expect
      .poll(async () => (await readStore(tab))[FRESH_KEY])
      .toMatchObject({ v: CACHE_SCHEMA_VERSION });

    const snapshot = await readStore(tab);
    expect(snapshot[KV_KEYS.cacheSchemaVersion]).toBe(OLD_VERSION);
    expect(snapshot[STALE_KEY]).toEqual({ v: OLD_VERSION, color: "#111111" });
    expect(snapshot).toMatchObject(userDataSnapshot);
  } finally {
    await context.close();
  }
});
