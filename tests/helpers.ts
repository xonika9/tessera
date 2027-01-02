import { resolve } from "node:path";
import { deflateSync } from "node:zlib";
import {
  type BrowserContext,
  test as base,
  chromium,
  expect,
  type Page,
  type Worker,
} from "@playwright/test";

const distPath = resolve(import.meta.dirname, "../dist");

export const REAL_DB_NAME = "tessera";
export const MOCK_DB_NAME = "tessera:mock";
export const FAVICON_SERVICE_RE =
  /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/;

export async function launchExtension(
  viewport = { width: 1440, height: 900 },
  locale = "en-US",
  deviceScaleFactor = 1,
): Promise<{ context: BrowserContext; extensionId: string; serviceWorker: Worker }> {
  // Pin the UI language so "auto" localization is deterministic on any host.
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    viewport,
    locale,
    deviceScaleFactor,
    args: [
      `--disable-extensions-except=${distPath}`,
      `--load-extension=${distPath}`,
      `--lang=${locale}`,
    ],
  });
  let [serviceWorker] = context.serviceWorkers();
  if (!serviceWorker) serviceWorker = await context.waitForEvent("serviceworker");
  return { context, extensionId: new URL(serviceWorker.url()).host, serviceWorker };
}

export async function launchMockNewTab() {
  const launched = await launchExtension();
  const page = await launched.context.newPage();
  await page.goto(`chrome-extension://${launched.extensionId}/newtab.html?mock=1`);
  await waitForTiles(page);
  return { ...launched, page };
}

export interface MockNewTabFixture {
  context: BrowserContext;
  extensionId: string;
  serviceWorker: Worker;
  page: Page;
}

interface MockWorkerState {
  context: BrowserContext;
  extensionId: string;
  serviceWorker: Worker;
  resetPage: Page;
  resetUrl: string;
}

const DEFAULT_VIEWPORT = { width: 1440, height: 900 };
const DEFAULT_LOCALE = "en-US";
const DEFAULT_DEVICE_SCALE_FACTOR = 1;

async function resetMockContext(state: MockWorkerState): Promise<void> {
  const { context, resetUrl } = state;

  // Close every page/popup opened by the previous test before clearing storage so no
  // renderer holds an open IndexedDB connection, timer, listener, or BroadcastChannel.
  const openPages = context.pages();
  await Promise.all(
    openPages
      .filter((p) => p !== state.resetPage && !p.isClosed())
      .map(async (p) => {
        await p.unrouteAll({ behavior: "ignoreErrors" }).catch(() => undefined);
        await p.close().catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          if (
            p.isClosed() ||
            /target (?:page, context or browser has been )?closed/i.test(message)
          ) {
            return;
          }
          throw error;
        });
      }),
  );

  await context.unrouteAll({ behavior: "ignoreErrors" });
  await context.clearPermissions();
  await context.clearCookies();

  if (state.resetPage.isClosed()) {
    state.resetPage = await context.newPage();
    await state.resetPage.goto(resetUrl);
  } else if (state.resetPage.url() !== resetUrl) {
    await state.resetPage.goto(resetUrl);
  }

  await state.resetPage.evaluate(async (dbName) => {
    localStorage.clear();
    sessionStorage.clear();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(dbName);
      let blocked = false;
      const timer = setTimeout(() => {
        reject(
          new Error(
            blocked
              ? `Deleting IndexedDB "${dbName}" was blocked`
              : `Timed out deleting IndexedDB "${dbName}"`,
          ),
        );
      }, 5_000);
      request.onblocked = () => {
        blocked = true;
      };
      request.onerror = () => {
        clearTimeout(timer);
        reject(request.error ?? new Error(`Failed to delete IndexedDB "${dbName}"`));
      };
      request.onsuccess = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }, MOCK_DB_NAME);
}

/**
 * Playwright test fixture that shares one persistent Chromium extension context per worker
 * for `?mock=1` tests while isolating each test with a fresh page and reset mock storage.
 * Use `isolatedMockNewTab` inside mixed specs for tests that touch real `chrome.*` APIs,
 * browser-profile state, `context.addInitScript`, or `page.clock` (Playwright's clock is
 * context-scoped and installs an init script with no uninstall).
 */
export const mockTest = base.extend<
  { mockNewTab: MockNewTabFixture; isolatedMockNewTab: MockNewTabFixture },
  { mockWorker: MockWorkerState }
>({
  mockWorker: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright requires destructuring the first fixture arg
    async ({}, use) => {
      const launched = await launchExtension(
        DEFAULT_VIEWPORT,
        DEFAULT_LOCALE,
        DEFAULT_DEVICE_SCALE_FACTOR,
      );
      try {
        const resetUrl = `chrome-extension://${launched.extensionId}/manifest.json`;
        const resetPage = launched.context.pages()[0] ?? (await launched.context.newPage());
        await resetPage.goto(resetUrl);
        const state: MockWorkerState = { ...launched, resetPage, resetUrl };
        await use(state);
      } finally {
        await launched.context.close();
      }
    },
    { scope: "worker" },
  ],
  mockNewTab: async ({ mockWorker }, use) => {
    const page = await mockWorker.context.newPage();
    try {
      await page.goto(`chrome-extension://${mockWorker.extensionId}/newtab.html?mock=1`);
      await waitForTiles(page);
      await use({
        context: mockWorker.context,
        extensionId: mockWorker.extensionId,
        serviceWorker: mockWorker.serviceWorker,
        page,
      });
    } finally {
      await resetMockContext(mockWorker);
    }
  },
  isolatedMockNewTab: async (
    // biome-ignore lint/correctness/noEmptyPattern: Playwright requires destructuring the first fixture arg
    {},
    use,
  ) => {
    const launched = await launchMockNewTab();
    try {
      await use(launched);
    } finally {
      await launched.context.close();
    }
  },
});

export async function waitForTiles(page: Page) {
  await page.waitForSelector('[data-testid="bookmark-tile"], [data-testid="empty-folder"]');
  await page.waitForFunction(() => !document.querySelector('[data-state="loading"]'));
  await page.evaluate(async () => {
    await document.fonts.ready;

    // Keep diagnostics free of src/alt URLs (bookmarks and uploaded icons use data URLs).
    const describe = (img: HTMLImageElement) => {
      const alt = (img.getAttribute("alt") ?? "")
        .replace(/\b(?:https?|data|blob|chrome-extension):\S*/gi, "[url]")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80);
      return alt ? `alt="${alt}"` : "without alt";
    };

    await new Promise<void>((resolve, reject) => {
      const pending = new Map<HTMLImageElement, () => void>();
      let observer: MutationObserver | undefined;
      let settled = false;

      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        observer?.disconnect();
        for (const cleanup of pending.values()) cleanup();
        pending.clear();
        if (error) reject(error);
        else resolve();
      };

      const fail = (img: HTMLImageElement, reason: string) => {
        finish(new Error(`Broken image (${describe(img)}): ${reason}`));
      };

      const settle = (img: HTMLImageElement, event: "load" | "error") => {
        const cleanup = pending.get(img);
        if (!cleanup || settled) return;
        cleanup();
        pending.delete(img);
        if (event === "error" || img.naturalWidth === 0) {
          fail(
            img,
            event === "error" ? "failed to load (error event)" : "empty image (naturalWidth=0)",
          );
          return;
        }
        if (pending.size === 0) finish();
      };

      const track = (img: HTMLImageElement) => {
        const onLoad = () => settle(img, "load");
        const onError = () => settle(img, "error");
        img.addEventListener("load", onLoad);
        img.addEventListener("error", onError);
        pending.set(img, () => {
          img.removeEventListener("load", onLoad);
          img.removeEventListener("error", onError);
        });
      };

      const scan = () => {
        if (settled) return;
        const images = new Set(document.images);
        for (const [img, cleanup] of [...pending]) {
          if (!img.isConnected || !images.has(img)) {
            cleanup();
            pending.delete(img);
          }
        }
        for (const img of images) {
          if (pending.has(img)) continue;
          if (img.complete) {
            if (img.naturalWidth === 0) {
              fail(img, "already broken (complete with naturalWidth=0)");
              return;
            }
            continue;
          }
          track(img);
        }
        if (pending.size === 0) finish();
      };

      observer = new MutationObserver(scan);
      observer.observe(document.documentElement, { childList: true, subtree: true });
      scan();
      // Synchronizes fixture tests that mutate the DOM while waitForTiles is watching.
      (window as unknown as { __tesseraWaitForTilesArmed?: boolean }).__tesseraWaitForTilesArmed =
        true;
    });
  });
}

export async function setMockConfig(page: Page, config: unknown) {
  await page.evaluate((value) => {
    localStorage.setItem("tessera:config", JSON.stringify(value));
  }, config);
  await page.reload();
  await waitForTiles(page);
}

export function tileByLabel(page: Page, label: string, containerTestId = "main") {
  return page.getByTestId(containerTestId).locator('[data-testid="bookmark-tile"]', {
    has: page.locator(".tile-label", { hasText: new RegExp(`^${label}$`) }),
  });
}

export function createBarBookmarks<const T extends readonly { title: string; url: string }[]>(
  page: Page,
  items: T,
) {
  return page.evaluate(
    async (bookmarks) => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      const ids: string[] = [];
      for (const { title, url } of bookmarks) {
        ids.push((await chrome.bookmarks.create({ parentId: bar.id, title, url })).id);
      }
      return ids;
    },
    items as readonly { title: string; url: string }[],
  ) as Promise<{ [K in keyof T]: string }>;
}

export function colorToSrgb(page: Page, color: string) {
  return page.evaluate((css) => {
    // Computed colors can be `oklch(...)`: a 1x1 canvas turns any of them into sRGB bytes.
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a };
  }, color);
}

export function solidPng(size: number, [r, g, b]: [number, number, number]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.alloc(size * 3).fill(Buffer.from([r, g, b])),
  ]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: size }, () => row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", pixels),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export async function seedWallpaper(page: Page, stops = ["#f2b36b", "#e0607e", "#4b3f8f"]) {
  const dbName = new URL(page.url()).searchParams.get("mock") === "1" ? MOCK_DB_NAME : REAL_DB_NAME;
  const dataUrl = await page.evaluate((colors) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1440;
    canvas.height = 900;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    const gradient = ctx.createLinearGradient(0, 0, 1440, 900);
    colors.forEach((color, i) => {
      gradient.addColorStop(i / (colors.length - 1), color);
    });
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1440, 900);
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = `rgba(255, 255, 255, ${0.04 + (i % 4) * 0.02})`;
      ctx.beginPath();
      ctx.arc((i * 211) % 1440, (i * 137) % 900, 60 + ((i * 47) % 180), 0, Math.PI * 2);
      ctx.fill();
    }
    return canvas.toDataURL("image/png");
  }, stops);
  const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  await seedKv(page, [{ key: "wallpaper", bytes, type: "image/png" }], { dbName });
}

export interface KvSeedEntry {
  key: string;
  value?: unknown;
  bytes?: ArrayLike<number>;
  text?: string;
  type?: string;
}

export interface KvBlobRecord {
  type: string;
  bytes: number[];
}

export function isKvBlob(value: unknown): value is KvBlobRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof (value as KvBlobRecord).type === "string" &&
    "bytes" in value &&
    Array.isArray((value as KvBlobRecord).bytes)
  );
}

interface NormalizedKvSeed {
  key: string;
  value?: unknown;
  bytes?: number[];
  text?: string;
  type?: string;
}

type KvOperation =
  | { kind: "seed"; entries: NormalizedKvSeed[]; clear: boolean }
  | { kind: "read"; keys?: string[]; prefix?: string }
  | { kind: "clear" }
  | { kind: "deletePrefix"; prefix: string };

async function runKv<T>(page: Page, dbName: string, operation: KvOperation): Promise<T> {
  return page.evaluate(
    async ({ dbName, operation }): Promise<unknown> => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains("kv")) {
            request.result.createObjectStore("kv");
          }
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
      const toPromise = <V>(idbRequest: IDBRequest<V>) =>
        new Promise<V>((resolve, reject) => {
          idbRequest.onsuccess = () => resolve(idbRequest.result);
          idbRequest.onerror = () => reject(idbRequest.error);
        });
      const write = (fn: (store: IDBObjectStore) => void) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction("kv", "readwrite");
          fn(tx.objectStore("kv"));
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
      try {
        switch (operation.kind) {
          case "seed":
            await write((store) => {
              if (operation.clear) store.clear();
              for (const entry of operation.entries) {
                const value =
                  entry.bytes !== undefined
                    ? new Blob([new Uint8Array(entry.bytes)], {
                        type: entry.type ?? "image/svg+xml",
                      })
                    : entry.text !== undefined
                      ? new Blob([entry.text], { type: entry.type ?? "image/svg+xml" })
                      : entry.value;
                store.put(value, entry.key);
              }
            });
            return undefined;
          case "read": {
            const store = db.transaction("kv", "readonly").objectStore("kv");
            const [allKeys, allValues] = await Promise.all([
              toPromise(store.getAllKeys()),
              toPromise(store.getAll()),
            ]);
            const wanted = operation.keys ? new Set(operation.keys) : null;
            const snapshot: Record<string, unknown> = {};
            for (let i = 0; i < allKeys.length; i++) {
              const key = String(allKeys[i]);
              if (wanted && !wanted.has(key)) continue;
              if (operation.prefix !== undefined && !key.startsWith(operation.prefix)) continue;
              const value = allValues[i];
              snapshot[key] =
                value instanceof Blob
                  ? { type: value.type, bytes: [...new Uint8Array(await value.arrayBuffer())] }
                  : value;
            }
            return snapshot;
          }
          case "clear":
            await write((store) => {
              store.clear();
            });
            return undefined;
          case "deletePrefix":
            await write((store) => {
              store.delete(IDBKeyRange.bound(operation.prefix, `${operation.prefix}\uffff`));
            });
            return undefined;
        }
      } finally {
        db.close();
      }
    },
    { dbName, operation },
  ) as Promise<T>;
}

export async function seedKv(
  page: Page,
  entries: KvSeedEntry[],
  options: { dbName?: string; clear?: boolean } = {},
) {
  const { dbName = MOCK_DB_NAME, clear = false } = options;
  await runKv<void>(page, dbName, {
    kind: "seed",
    clear,
    entries: entries.map(({ key, value, bytes, text, type }) => ({
      key,
      value,
      bytes: bytes === undefined ? undefined : Array.from(bytes),
      text,
      type,
    })),
  });
}

export async function readKv(
  page: Page,
  options: { dbName?: string; keys?: readonly string[]; prefix?: string } = {},
): Promise<Record<string, unknown>> {
  const { dbName = MOCK_DB_NAME, keys, prefix } = options;
  return runKv<Record<string, unknown>>(page, dbName, {
    kind: "read",
    keys: keys ? [...keys] : undefined,
    prefix,
  });
}

export async function clearKv(page: Page, dbName = MOCK_DB_NAME) {
  await runKv<void>(page, dbName, { kind: "clear" });
}

export async function deleteKvPrefix(page: Page, prefix: string, dbName = MOCK_DB_NAME) {
  await runKv<void>(page, dbName, { kind: "deletePrefix", prefix });
}

export async function nextFrames(page: Page, count = 2) {
  await page.evaluate(
    (frames) =>
      new Promise<void>((resolve) => {
        const step = (left: number) =>
          left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1));
        step(frames);
      }),
    count,
  );
}

export async function waitForStoredFaviconOnPage(
  extensionPage: Page,
  pageUrl: string,
  color: readonly [number, number, number],
) {
  await expect
    .poll(
      () =>
        extensionPage.evaluate(
          async ({ pageUrl, color }) => {
            const url = new URL(chrome.runtime.getURL("/_favicon/"));
            url.searchParams.set("pageUrl", pageUrl);
            url.searchParams.set("size", "32");
            // A unique query bypasses the renderer's memory cache of an earlier icon.
            url.searchParams.set("probe", String(Math.random()));
            const image = new Image();
            image.src = url.toString();
            try {
              await image.decode();
            } catch {
              return false;
            }
            if (!image.naturalWidth) return false;
            const canvas = document.createElement("canvas");
            canvas.width = 4;
            canvas.height = 4;
            const ctx = canvas.getContext("2d");
            if (!ctx) return false;
            ctx.drawImage(image, 0, 0, 4, 4);
            const [r, g, b] = ctx.getImageData(1, 1, 1, 1).data;
            return (
              Math.abs((r ?? 0) - color[0]) <= 30 &&
              Math.abs((g ?? 0) - color[1]) <= 30 &&
              Math.abs((b ?? 0) - color[2]) <= 30
            );
          },
          { pageUrl, color },
        ),
      { timeout: 10_000 },
    )
    .toBe(true);
}

export async function waitForStoredFavicon(
  context: BrowserContext,
  extensionId: string,
  pageUrl: string,
  color: readonly [number, number, number],
) {
  const probe = await context.newPage();
  try {
    await probe.goto(`chrome-extension://${extensionId}/popup.html?mock=1`, {
      waitUntil: "domcontentloaded",
    });
    await waitForStoredFaviconOnPage(probe, pageUrl, color);
  } finally {
    await probe.close();
  }
}

/**
 * Opens `popup.html` as a real extension page and stubs `chrome.tabs.query` to simulate the
 * `activeTab` grant Chrome provides when the user clicks the browser toolbar action.
 */
export async function openRealPopupForTab(
  context: BrowserContext,
  serviceWorker: Worker,
  tab: { title: string; url: string } | null,
) {
  const popupPromise = context.waitForEvent("page");
  await serviceWorker.evaluate(() =>
    chrome.windows.create({
      url: chrome.runtime.getURL("popup.html"),
      type: "popup",
      width: 300,
      height: 260,
    }),
  );
  const popup = await popupPromise;
  await popup.waitForURL(/popup\.html/);
  await popup.evaluate((active) => {
    chrome.tabs.query = (async () =>
      active
        ? [{ active: true, title: active.title, url: active.url }]
        : []) as unknown as typeof chrome.tabs.query;
  }, tab);
  return popup;
}

export async function routeTestArticle(context: BrowserContext, title = "Tessera test article") {
  await context.route("https://tessera.test/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<title>${title}</title><h1>Article</h1>`,
    }),
  );
}
