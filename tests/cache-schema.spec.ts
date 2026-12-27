import { expect, type Page, test } from "@playwright/test";
import { CACHE_SCHEMA_VERSION, KV_KEYS } from "../src/shared/kv";
import { isKvBlob, launchExtension, MOCK_DB_NAME, readKv, seedKv, waitForTiles } from "./helpers";

const OLD_VERSION = CACHE_SCHEMA_VERSION - 1;
const STALE_KEY = `${KV_KEYS.faviconPrefix}stale.example`;
const FRESH_KEY = `${KV_KEYS.faviconPrefix}github.com`;
const WALLPAPER_TEXT =
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="green"/></svg>';
const ICON_TEXT =
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="blue"/></svg>';

type StoreSnapshot = Record<string, unknown>;

async function seedOldSchema(page: Page) {
  await seedKv(
    page,
    [
      { key: KV_KEYS.cacheSchemaVersion, value: OLD_VERSION },
      { key: STALE_KEY, value: { v: OLD_VERSION, color: "#111111" } },
      { key: KV_KEYS.wallpaper, text: WALLPAPER_TEXT, type: "image/svg+xml" },
      { key: `${KV_KEYS.iconPrefix}1-2`, text: ICON_TEXT, type: "image/svg+xml" },
    ],
    { dbName: MOCK_DB_NAME, clear: true },
  );
}

async function readStore(page: Page): Promise<StoreSnapshot> {
  const stored = await readKv(page, { dbName: MOCK_DB_NAME });
  const snapshot: StoreSnapshot = {};
  for (const [key, value] of Object.entries(stored)) {
    snapshot[key] = isKvBlob(value)
      ? { blobType: value.type, text: Buffer.from(value.bytes).toString("utf8") }
      : value;
  }
  return snapshot;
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
