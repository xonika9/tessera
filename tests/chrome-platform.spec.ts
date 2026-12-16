import { expect, type Page, test } from "@playwright/test";
import { launchExtension, solidPng, tileByLabel, waitForTiles } from "./helpers";

/** Original test icon: a black square with a small red dot. */
const REMOTE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#000000"/><circle cx="50" cy="14" r="6" fill="#e0245e"/></svg>`;

const FAVICON_SERVICE_RE =
  /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/;

function faviconRequestHost(url: string): string | null {
  if (url.includes("/_favicon/")) {
    const pageUrl = new URL(url).searchParams.get("pageUrl");
    return pageUrl ? new URL(pageUrl).hostname : null;
  }
  if (url.includes("google.com/s2/favicons")) {
    const domain = new URL(url).searchParams.get("domain_url");
    return domain ? new URL(domain).hostname : null;
  }
  const duckDuckGo = /\/ip3\/([^/]+)\.ico/.exec(url);
  return duckDuckGo?.[1] ? decodeURIComponent(duckDuckGo[1]) : null;
}

/** Records every host whose favicon the browser or online fallback was asked about. */
function recordFaviconHosts(page: Page, extensionId: string): Set<string> {
  const hosts = new Set<string>();
  page.on("request", (request) => {
    const url = request.url();
    if (
      !url.startsWith(`chrome-extension://${extensionId}/_favicon/`) &&
      !FAVICON_SERVICE_RE.test(url)
    ) {
      return;
    }
    const host = faviconRequestHost(url);
    if (host) hosts.add(host);
  });
  return hosts;
}

async function seedCustomIcons(page: Page, ids: string[]) {
  await page.evaluate(async (ids) => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    ctx.fillStyle = "#e11d48";
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(16, 16, 32, 32);
    const blob = await new Promise<Blob>((done, fail) =>
      canvas.toBlob((b) => (b ? done(b) : fail(new Error("toBlob failed"))), "image/png"),
    );
    await new Promise<void>((done, fail) => {
      const request = indexedDB.open("tessera", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("kv");
      request.onerror = () => fail(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction("kv", "readwrite");
        for (const id of ids) tx.objectStore("kv").put(blob, `icon:${id}`);
        tx.oncomplete = () => done();
        tx.onerror = () => fail(tx.error);
      };
    });
  }, ids);
}

test("real chrome.* adapter: placeholder favicons use the online fallback, private hosts stay local", async () => {
  const { context, extensionId } = await launchExtension();
  const requested: string[] = [];
  // Serve the favicon services locally: example.com has an icon, nothing else does.
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      const url = route.request().url();
      requested.push(url);
      if (
        url.includes("google.com/s2/favicons") &&
        url.includes(`domain_url=${encodeURIComponent("https://example.com/")}`)
      ) {
        await route.fulfill({ status: 200, contentType: "image/svg+xml", body: REMOTE_ICON });
      } else {
        await route.fulfill({ status: 404, contentType: "image/png", body: "" });
      }
    },
  );
  try {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Example",
        url: "https://example.com",
      });
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Dev",
        url: "http://localhost:5173",
      });
      const folder = await chrome.bookmarks.create({ parentId: bar.id, title: "Stuff" });
      await chrome.bookmarks.create({
        parentId: folder.id,
        title: "Org",
        url: "https://example.org",
      });
    });
    await waitForTiles(page);
    const main = page.getByTestId("main");
    await expect(main.getByTestId("bookmark-tile")).toHaveCount(3);
    // A fresh profile has no favicon for example.com → Chrome's placeholder is detected and
    // the online fallback supplies a black icon → graphite tile with the downloaded image.
    const example = main.getByRole("link", { name: "Example" }).locator(".tile-icon");
    await expect(example).toHaveAttribute("data-tone", "dark");
    await expect(example.locator("img")).toHaveAttribute("src", /^data:image\/svg\+xml/);
    // No icon anywhere → domain text; localhost is never sent to the services.
    await expect(main.locator(".tile-stem", { hasText: "localhost" })).toBeVisible();
    await expect(main.locator(".mini-letter")).toHaveText("e");
    expect(requested.some((url) => url.includes("example.org"))).toBe(true);
    expect(requested.filter((url) => url.includes("localhost"))).toEqual([]);
  } finally {
    await context.close();
  }
});

test("real chrome.* adapter: small favicons become sharp online ones or keep their real pixels", async () => {
  const { context, extensionId } = await launchExtension();
  // sharp.example.com has a large online icon; small.example.com only a small one, so its 16 px favicon stays.
  await context.route(/^https:\/\/(sharp|small)\.example\.com\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/favicon.png") {
      await route.fulfill({ contentType: "image/png", body: solidPng(16, [200, 30, 30]) });
    } else {
      await route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><title>t</title><link rel="icon" href="/favicon.png">',
      });
    }
  });
  const requested: string[] = [];
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      const url = route.request().url();
      requested.push(url);
      const size = url.includes("sharp.example.com") ? 128 : 16;
      await route.fulfill({ contentType: "image/png", body: solidPng(size, [30, 30, 200]) });
    },
  );
  try {
    const page = await context.newPage();
    // Visiting the sites stores their 16 px favicons in the browser's favicon database.
    for (const host of ["sharp.example.com", "small.example.com"]) {
      await page.goto(`https://${host}/`);
      await page.waitForTimeout(500);
    }
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Sharp",
        url: "https://sharp.example.com/",
      });
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Small",
        url: "https://small.example.com/",
      });
    });
    await waitForTiles(page);
    const main = page.getByTestId("main");
    const sharp = main.getByRole("link", { name: "Sharp" }).locator(".tile-icon img");
    const small = main.getByRole("link", { name: "Small" }).locator(".tile-icon img");
    await expect(sharp).toHaveAttribute("src", /^data:image\/png/);
    // The 128 px online icon is what is shown, not the browser's 16 px favicon.
    await expect
      .poll(() => sharp.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBe(128);
    // Chrome serves the 16 px favicon as a blocky 32 px upscale: it is shrunk back to its
    // real 16 px so the tile scales it smoothly.
    await expect(small).toHaveAttribute("src", /^data:image\/png/);
    await expect
      .poll(() => small.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBe(16);
    expect(
      requested.some((url) => url.includes("sharp.example.com") && url.includes("sz=128")),
    ).toBe(true);
  } finally {
    await context.close();
  }
});

test("real chrome.* adapter: reserved .test hosts make zero external favicon requests", async () => {
  const { context, extensionId } = await launchExtension();
  await context.route(/^https:\/\/private\.test\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/favicon.png") {
      await route.fulfill({ contentType: "image/png", body: solidPng(16, [200, 30, 30]) });
    } else {
      await route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><title>t</title><link rel="icon" href="/favicon.png">',
      });
    }
  });
  const requested: string[] = [];
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      requested.push(route.request().url());
      await route.fulfill({ status: 404, contentType: "image/png", body: "" });
    },
  );
  try {
    const page = await context.newPage();
    await page.goto("https://private.test/");
    await page.waitForTimeout(500);
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Private",
        url: "https://private.test/",
      });
    });
    await waitForTiles(page);
    const privateTile = page
      .getByTestId("main")
      .getByRole("link", { name: "Private" })
      .locator(".tile-icon img");
    await expect(privateTile).toHaveAttribute("src", /^data:image\/png/);
    expect(requested).toEqual([]);
  } finally {
    await context.close();
  }
});

const STALE_OLD_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#e0245e"/></svg>`;
const STALE_NEW_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#1f6feb"/></svg>`;
const OTHER_HOST_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#1a7f37"/></svg>`;

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

test("real chrome.* adapter: refreshing a favicon discards a stale in-flight analysis", async () => {
  const { context, extensionId } = await launchExtension();
  const oldDataUrl = svgDataUrl(STALE_OLD_ICON);
  const newDataUrl = svgDataUrl(STALE_NEW_ICON);
  const otherDataUrl = svgDataUrl(OTHER_HOST_ICON);
  let staleRequestCount = 0;
  let markFirstStarted!: () => void;
  const firstStarted = new Promise<void>((resolve) => {
    markFirstStarted = resolve;
  });
  let releaseFirstResponse!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirstResponse = resolve;
  });
  let markFirstFulfilled!: () => void;
  const firstFulfilled = new Promise<void>((resolve) => {
    markFirstFulfilled = resolve;
  });
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      const url = route.request().url();
      if (url.includes("stale.example.com")) {
        staleRequestCount += 1;
        if (staleRequestCount === 1) {
          markFirstStarted();
          await firstGate;
          await route.fulfill({
            status: 200,
            contentType: "image/svg+xml",
            body: STALE_OLD_ICON,
          });
          markFirstFulfilled();
        } else {
          await route.fulfill({
            status: 200,
            contentType: "image/svg+xml",
            body: STALE_NEW_ICON,
          });
        }
        return;
      }
      if (url.includes("other.example.com")) {
        await route.fulfill({ status: 200, contentType: "image/svg+xml", body: OTHER_HOST_ICON });
        return;
      }
      await route.fulfill({ status: 404, contentType: "image/png", body: "" });
    },
  );
  try {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Stale",
        url: "https://stale.example.com",
      });
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Other",
        url: "https://other.example.com",
      });
    });
    const main = page.getByTestId("main");
    await expect(main.getByTestId("bookmark-tile")).toHaveCount(2);
    const staleImg = main.getByRole("link", { name: "Stale" }).locator(".tile-icon img");
    const otherImg = main.getByRole("link", { name: "Other" }).locator(".tile-icon img");
    await expect(otherImg).toHaveAttribute("src", otherDataUrl);
    await firstStarted;

    const readFavicon = (host: string) =>
      page.evaluate(
        (key) =>
          new Promise<unknown>((resolve, reject) => {
            const request = indexedDB.open("tessera", 1);
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const db = request.result;
              const op = db.transaction("kv", "readonly").objectStore("kv").get(key);
              op.onsuccess = () => {
                db.close();
                resolve(op.result ?? null);
              };
              op.onerror = () => {
                db.close();
                reject(op.error);
              };
            };
          }),
        `favicon:${host}`,
      );
    await expect
      .poll(async () => {
        const cached = (await readFavicon("other.example.com")) as { hasFavicon?: boolean } | null;
        return cached?.hasFavicon;
      })
      .toBe(true);
    const otherBefore = await readFavicon("other.example.com");
    expect(await readFavicon("stale.example.com")).toBeNull();

    // Keep the refresh's IndexedDB delete transaction open until the test releases it.
    await page.evaluate((targetKey) => {
      const state = window as unknown as {
        __faviconDeleteHeld?: boolean;
        __releaseFaviconDelete?: () => void;
      };
      const originalDelete = IDBObjectStore.prototype.delete;
      IDBObjectStore.prototype.delete = function (key: IDBValidKey | IDBKeyRange) {
        if (key === targetKey) {
          state.__faviconDeleteHeld = true;
          let released = false;
          state.__releaseFaviconDelete = () => {
            released = true;
          };
          const hold = () => {
            if (released) {
              originalDelete.call(this, key);
              return;
            }
            const request = this.get("__favicon-delete-hold__");
            request.onsuccess = () => hold();
            request.onerror = () => hold();
          };
          hold();
          return {} as IDBRequest;
        }
        return originalDelete.call(this, key);
      };
    }, "favicon:stale.example.com");

    await main.getByRole("link", { name: "Stale" }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Icon…" }).click();
    await page.getByTestId("icon-dialog").getByRole("button", { name: "Refresh favicon" }).click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          Boolean((window as unknown as { __faviconDeleteHeld?: boolean }).__faviconDeleteHeld),
        ),
      )
      .toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("icon-dialog")).toHaveCount(0);

    // Let the stale first analysis finish while the delete is still in flight.
    releaseFirstResponse();
    await firstFulfilled;
    await page.waitForTimeout(200);
    await expect(staleImg).toHaveCount(0);

    await page.evaluate(() => {
      (window as unknown as { __releaseFaviconDelete?: () => void }).__releaseFaviconDelete?.();
    });

    await expect(staleImg).toHaveAttribute("src", newDataUrl);
    await expect
      .poll(async () => {
        const cached = (await readFavicon("stale.example.com")) as {
          remoteFavicon?: string;
        } | null;
        return cached?.remoteFavicon;
      })
      .toBe(newDataUrl);
    expect(staleRequestCount).toBeGreaterThanOrEqual(2);
    const requestsAfterRefresh = staleRequestCount;
    expect(await readFavicon("other.example.com")).toEqual(otherBefore);
    await expect(otherImg).toHaveAttribute("src", otherDataUrl);

    await page.reload();
    await waitForTiles(page);
    await expect(
      main.getByRole("link", { name: "Stale" }).locator(".tile-icon img"),
    ).toHaveAttribute("src", newDataUrl);
    await expect(
      main.getByRole("link", { name: "Other" }).locator(".tile-icon img"),
    ).toHaveAttribute("src", otherDataUrl);
    const staleAfterReload = (await readFavicon("stale.example.com")) as {
      remoteFavicon?: string;
    } | null;
    expect(staleAfterReload?.remoteFavicon).toBe(newDataUrl);
    expect(staleAfterReload?.remoteFavicon).not.toBe(oldDataUrl);
    expect(await readFavicon("other.example.com")).toEqual(otherBefore);
    expect(staleRequestCount).toBe(requestsAfterRefresh);
  } finally {
    await context.close();
  }
});

test("real chrome.* adapter: disabling online favicons stops in-flight requests and stale cache writes", async () => {
  const { context, extensionId } = await launchExtension();
  const hosts = Array.from({ length: 8 }, (_, index) => `online-${index + 1}.example.com`);
  const requests: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let delayed = 0;
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      const url = route.request().url();
      requests.push(url);
      if (delayed < 4) {
        const index = delayed;
        delayed += 1;
        await gate;
        // Two delayed answers are icons, two are 404s: after disabling, a 404 must not
        // fall through to the second provider.
        const ok = index % 2 === 0;
        try {
          await route.fulfill({
            status: ok ? 200 : 404,
            contentType: ok ? "image/svg+xml" : "image/png",
            body: ok ? REMOTE_ICON : "",
          });
        } catch {
          // The aborted request is already gone.
        }
        return;
      }
      try {
        await route.fulfill({ status: 200, contentType: "image/svg+xml", body: REMOTE_ICON });
      } catch {
        // The request was aborted before its response was released.
      }
    },
  );
  const readFaviconCache = (page: import("@playwright/test").Page) =>
    page.evaluate(
      () =>
        new Promise<Record<string, unknown>>((resolve, reject) => {
          const request = indexedDB.open("tessera", 1);
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction("kv", "readonly");
            const store = tx.objectStore("kv");
            const keys = store.getAllKeys();
            const values = store.getAll();
            tx.oncomplete = () => {
              const entries: Record<string, unknown> = {};
              keys.result.forEach((key, index) => {
                if (String(key).startsWith("favicon:")) {
                  entries[String(key)] = values.result[index];
                }
              });
              db.close();
              resolve(entries);
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
    );
  try {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.evaluate(
      async (urls) => {
        const [root] = await chrome.bookmarks.getTree();
        const bar = root?.children?.[0];
        if (!bar) throw new Error("no bookmarks bar");
        for (const url of urls) {
          await chrome.bookmarks.create({
            parentId: bar.id,
            title: new URL(url).hostname,
            url,
          });
        }
      },
      hosts.map((host) => `https://${host}/`),
    );
    const main = page.getByTestId("main");
    await expect(main.getByTestId("bookmark-tile")).toHaveCount(8);
    await expect.poll(() => requests.length).toBe(4);
    await page.waitForTimeout(150);
    expect(requests).toHaveLength(4);

    // Turn the online fallback off while four downloads are held and four more are queued.
    await page.evaluate(async () => {
      const stored = await chrome.storage.local.get("config");
      const current = (stored.config ?? {}) as Record<string, unknown>;
      const icons = (current.icons ?? {}) as Record<string, unknown>;
      await chrome.storage.local.set({
        config: { ...current, version: 1, icons: { ...icons, fetchMissingOnline: false } },
      });
    });
    await waitForTiles(page);
    expect(requests).toHaveLength(4);
    const cacheBeforeRelease = await readFaviconCache(page);
    for (const host of hosts) {
      const entry = cacheBeforeRelease[`favicon:${host}`] as
        | { hasFavicon?: boolean; onlineTried?: boolean; remoteFavicon?: string }
        | undefined;
      expect(entry?.hasFavicon ?? false).toBe(false);
      expect(entry?.onlineTried ?? false).toBe(false);
      expect(entry?.remoteFavicon).toBeUndefined();
    }

    release();
    await page.waitForTimeout(500);
    expect(requests).toHaveLength(4);
    expect(await readFaviconCache(page)).toEqual(cacheBeforeRelease);

    // Re-enabling fetches icons again and caches them normally.
    await page.evaluate(async () => {
      const stored = await chrome.storage.local.get("config");
      const current = (stored.config ?? {}) as Record<string, unknown>;
      const icons = (current.icons ?? {}) as Record<string, unknown>;
      await chrome.storage.local.set({
        config: { ...current, version: 1, icons: { ...icons, fetchMissingOnline: true } },
      });
    });
    await expect.poll(() => requests.length).toBeGreaterThan(4);
    await expect
      .poll(async () => {
        const cache = await readFaviconCache(page);
        return hosts.every((host) => {
          const entry = cache[`favicon:${host}`] as { hasFavicon?: boolean } | undefined;
          return entry?.hasFavicon === true;
        });
      })
      .toBe(true);
    await waitForTiles(page);
    const icon = main.getByRole("link", { name: hosts[0] }).locator(".tile-icon");
    await expect(icon).toHaveAttribute("data-tone", "dark");
    await expect(icon.locator("img")).toHaveAttribute("src", /^data:image\/svg\+xml/);
  } finally {
    release();
    await context.close();
  }
});

interface CachedFavicon {
  onlineTried?: boolean;
  remoteFavicon?: string;
  localFavicon?: string;
}

/** Reads the favicon cache entry for `host` from the extension's IndexedDB. */
function cachedFavicon(page: Page, host: string): Promise<CachedFavicon | null> {
  return page.evaluate(
    (key) =>
      new Promise<CachedFavicon | null>((resolve, reject) => {
        const request = indexedDB.open("tessera", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("kv");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const get = db.transaction("kv", "readonly").objectStore("kv").get(key);
          get.onsuccess = () => resolve((get.result as CachedFavicon | undefined) ?? null);
          get.onerror = () => reject(get.error);
          db.close();
        };
      }),
    `favicon:${host}`,
  );
}

/** Turns online favicon fetching on through the same storage change a settings toggle makes. */
async function enableOnlineFavicons(page: Page) {
  await page.evaluate(async () => {
    const stored = await chrome.storage.local.get("config");
    const config = stored.config as { icons?: Record<string, unknown> } | undefined;
    await chrome.storage.local.set({
      config: { ...config, icons: { ...(config?.icons ?? {}), fetchMissingOnline: true } },
    });
  });
}

test("real chrome.* adapter: cached small favicons upgrade once when online lookup is enabled later", async () => {
  const { context, extensionId, serviceWorker } = await launchExtension();
  await context.route(/^https:\/\/upgrade\.example\.com\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/favicon.png") {
      await route.fulfill({ contentType: "image/png", body: solidPng(16, [200, 30, 30]) });
    } else {
      await route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><title>t</title><link rel="icon" href="/favicon.png">',
      });
    }
  });
  const requested: string[] = [];
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      requested.push(route.request().url());
      await route.fulfill({ contentType: "image/png", body: solidPng(64, [30, 30, 200]) });
    },
  );
  try {
    await serviceWorker.evaluate(() =>
      chrome.storage.local.set({ config: { icons: { fetchMissingOnline: false } } }),
    );
    const page = await context.newPage();
    await page.goto("https://upgrade.example.com/");
    await page.waitForTimeout(500);
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Upgrade",
        url: "https://upgrade.example.com/",
      });
    });
    await waitForTiles(page);
    const fetches = () => requested.filter((url) => url.includes("upgrade.example.com")).length;
    const icon = page
      .getByTestId("main")
      .getByRole("link", { name: "Upgrade" })
      .locator(".tile-icon");
    const img = icon.locator("img");
    await expect(img).toHaveAttribute("src", /^data:image\/png/);
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(16);
    await expect(icon).toHaveAttribute("data-layout", "plain");
    expect(fetches()).toBe(0);
    expect((await cachedFavicon(page, "upgrade.example.com"))?.onlineTried).toBe(false);

    // Enabling the setting re-resolves mounted tiles; no cache clearing needed.
    await enableOnlineFavicons(page);
    await expect
      .poll(async () => (await cachedFavicon(page, "upgrade.example.com"))?.onlineTried)
      .toBe(true);
    await expect
      .poll(async () => (await cachedFavicon(page, "upgrade.example.com"))?.remoteFavicon)
      .toMatch(/^data:image\/png/);
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(64);
    await expect(icon).toHaveAttribute("data-layout", "full");
    expect(fetches()).toBe(1);

    // A reload uses the stored upgraded icon and does not ask the service again.
    await page.reload();
    await waitForTiles(page);
    const reloadedImg = page
      .getByTestId("main")
      .getByRole("link", { name: "Upgrade" })
      .locator(".tile-icon img");
    await expect
      .poll(() => reloadedImg.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBe(64);
    expect(fetches()).toBe(1);
  } finally {
    await context.close();
  }
});

test("real chrome.* adapter: cached small favicons stay when an online upgrade is too small or fails", async () => {
  const { context, extensionId, serviceWorker } = await launchExtension();
  const sites: Record<string, [number, number, number]> = {
    "tiny-remote.example.com": [200, 30, 30],
    "failing-remote.example.com": [30, 200, 30],
  };
  await context.route(/^https:\/\/(tiny-remote|failing-remote)\.example\.com\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/favicon.png") {
      const color = sites[url.hostname] ?? [200, 30, 30];
      await route.fulfill({ contentType: "image/png", body: solidPng(16, color) });
    } else {
      await route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><title>t</title><link rel="icon" href="/favicon.png">',
      });
    }
  });
  const requested: string[] = [];
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      const url = route.request().url();
      requested.push(url);
      if (url.includes("tiny-remote.example.com")) {
        // Smaller than the 1.5× threshold for the cached 16 px icon.
        await route.fulfill({ contentType: "image/png", body: solidPng(16, [30, 30, 200]) });
      } else {
        await route.fulfill({ status: 404, contentType: "image/png", body: "" });
      }
    },
  );
  try {
    await serviceWorker.evaluate(() =>
      chrome.storage.local.set({ config: { icons: { fetchMissingOnline: false } } }),
    );
    const page = await context.newPage();
    for (const host of Object.keys(sites)) {
      await page.goto(`https://${host}/`);
      await page.waitForTimeout(500);
    }
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Tiny",
        url: "https://tiny-remote.example.com/",
      });
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Failing",
        url: "https://failing-remote.example.com/",
      });
    });
    await waitForTiles(page);
    const main = page.getByTestId("main");
    const tiny = main.getByRole("link", { name: "Tiny" }).locator(".tile-icon img");
    const failing = main.getByRole("link", { name: "Failing" }).locator(".tile-icon img");
    for (const img of [tiny, failing]) {
      await expect(img).toHaveAttribute("src", /^data:image\/png/);
      await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(16);
    }
    const tinyBefore = await tiny.getAttribute("src");
    const failingBefore = await failing.getAttribute("src");
    const fetches = (host: string) => requested.filter((url) => url.includes(host)).length;
    expect(fetches("tiny-remote.example.com")).toBe(0);
    expect(fetches("failing-remote.example.com")).toBe(0);

    await enableOnlineFavicons(page);
    for (const host of Object.keys(sites)) {
      await expect.poll(async () => (await cachedFavicon(page, host))?.onlineTried).toBe(true);
      await expect
        .poll(async () => (await cachedFavicon(page, host))?.remoteFavicon)
        .toBeUndefined();
      expect(fetches(host)).toBe(1);
    }
    await expect(tiny).toHaveAttribute("src", tinyBefore ?? "");
    await expect(failing).toHaveAttribute("src", failingBefore ?? "");
    await expect.poll(() => tiny.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(16);
    await expect
      .poll(() => failing.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBe(16);

    await page.reload();
    await waitForTiles(page);
    const tinyReloaded = main.getByRole("link", { name: "Tiny" }).locator(".tile-icon img");
    const failingReloaded = main.getByRole("link", { name: "Failing" }).locator(".tile-icon img");
    await expect(tinyReloaded).toHaveAttribute("src", tinyBefore ?? "");
    await expect(failingReloaded).toHaveAttribute("src", failingBefore ?? "");
    await expect
      .poll(() => tinyReloaded.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBe(16);
    expect(fetches("tiny-remote.example.com")).toBe(1);
    expect(fetches("failing-remote.example.com")).toBe(1);
  } finally {
    await context.close();
  }
});

test("real chrome.* adapter: custom icons skip favicon requests across grid, preview, and search until cleared", async () => {
  const { context, extensionId } = await launchExtension();
  await context.route(FAVICON_SERVICE_RE, async (route) => {
    await route.fulfill({ status: 200, contentType: "image/svg+xml", body: REMOTE_ICON });
  });
  try {
    const page = await context.newPage();
    // Create the bookmarks and seed their custom icons before the New Tab page renders them,
    // so the favicon cache starts empty and the first measured render is the real one.
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    const ids = await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      const grid = await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Custom Grid",
        url: "https://custom-grid.example.com/",
      });
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Normal Site",
        url: "https://normal-site.example.com/",
      });
      const folder = await chrome.bookmarks.create({ parentId: bar.id, title: "Preview Folder" });
      const preview = await chrome.bookmarks.create({
        parentId: folder.id,
        title: "Custom Preview",
        url: "https://custom-preview.example.com/",
      });
      const outer = await chrome.bookmarks.create({ parentId: bar.id, title: "Outer Folder" });
      const inner = await chrome.bookmarks.create({ parentId: outer.id, title: "Inner Folder" });
      const search = await chrome.bookmarks.create({
        parentId: inner.id,
        title: "Zebra Custom",
        url: "https://custom-search.example.com/",
      });
      return { grid: grid.id, preview: preview.id, search: search.id };
    });
    await seedCustomIcons(page, [ids.grid, ids.preview, ids.search]);
    const requested = recordFaviconHosts(page, extensionId);

    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await waitForTiles(page);
    const customGrid = tileByLabel(page, "Custom Grid");
    await expect(customGrid.locator(".tile-icon--custom img")).toBeVisible();
    await expect(tileByLabel(page, "Preview Folder").locator(".mini-custom img")).toBeVisible();
    const normalIcon = tileByLabel(page, "Normal Site").locator(".tile-icon");
    await expect(normalIcon.locator(".tile-favicon")).toBeVisible();
    await expect(normalIcon).toHaveAttribute("data-tone", "dark");
    expect(requested.has("normal-site.example.com")).toBe(true);

    // Search results use the same custom-icon state, including bookmarks in nested folders.
    await page.getByTestId("search-button").click();
    await page.getByRole("combobox").fill("zebra");
    const result = page.getByTestId("search-overlay").getByRole("option", { name: /Zebra Custom/ });
    await expect(result).toBeVisible();
    await expect(result.locator('img[src^="blob:"]')).toBeVisible();
    await page.waitForTimeout(300);
    expect([...requested].filter((host) => host.startsWith("custom-"))).toEqual([]);

    // Resetting the grid tile to its favicon loads the normal favicon and leaves the other
    // custom-icon bookmarks untouched.
    await page.keyboard.press("Escape");
    await customGrid.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Icon…" }).click();
    const dialog = page.getByTestId("icon-dialog");
    await expect(dialog.getByText("Using a custom image.")).toBeVisible();
    await dialog.getByRole("button", { name: "Reset to favicon" }).click();
    await expect(dialog.getByText("Using the site's favicon.")).toBeVisible();
    await page.keyboard.press("Escape");
    const clearedIcon = customGrid.locator(".tile-icon");
    await expect(clearedIcon.locator(".tile-favicon")).toBeVisible();
    await expect(clearedIcon).toHaveAttribute("data-tone", "dark");
    await expect.poll(() => requested.has("custom-grid.example.com")).toBe(true);
    expect(requested.has("custom-preview.example.com")).toBe(false);
    expect(requested.has("custom-search.example.com")).toBe(false);
  } finally {
    await context.close();
  }
});

test("real chrome.* adapter: custom-icon read failure falls back to the normal favicon without hanging", async () => {
  const { context, extensionId } = await launchExtension();
  await context.route(FAVICON_SERVICE_RE, async (route) => {
    await route.fulfill({ status: 200, contentType: "image/svg+xml", body: REMOTE_ICON });
  });
  try {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    const id = await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      const created = await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Broken Icon",
        url: "https://broken-icon.example.com/",
      });
      return created.id;
    });
    await seedCustomIcons(page, [id]);
    // Make IndexedDB reads under `icon:` fail, simulating an unreadable custom icon.
    await page.addInitScript(() => {
      const failingRequest = () => {
        let onError: ((event: Event) => void) | null = null;
        return {
          result: undefined,
          error: new DOMException("simulated icon read failure", "UnknownError"),
          set onsuccess(_handler: ((event: Event) => void) | null) {},
          set onerror(handler: ((event: Event) => void) | null) {
            onError = handler;
            queueMicrotask(() => onError?.(new Event("error")));
          },
        } as unknown as IDBRequest;
      };
      const rangeIsIcons = (range: unknown) => {
        if (typeof range !== "object" || range === null) return false;
        const lower = (range as { lower?: unknown }).lower;
        return typeof lower === "string" && lower.startsWith("icon:");
      };
      const storePrototype = IDBObjectStore.prototype as unknown as {
        getAll(this: IDBObjectStore, ...args: unknown[]): IDBRequest;
        getAllKeys(this: IDBObjectStore, ...args: unknown[]): IDBRequest;
        get(this: IDBObjectStore, ...args: unknown[]): IDBRequest;
      };
      const getAll = storePrototype.getAll;
      const getAllKeys = storePrototype.getAllKeys;
      const get = storePrototype.get;
      storePrototype.getAll = function (this: IDBObjectStore, ...args: unknown[]) {
        return rangeIsIcons(args[0]) ? failingRequest() : getAll.apply(this, args);
      };
      storePrototype.getAllKeys = function (this: IDBObjectStore, ...args: unknown[]) {
        return rangeIsIcons(args[0]) ? failingRequest() : getAllKeys.apply(this, args);
      };
      storePrototype.get = function (this: IDBObjectStore, ...args: unknown[]) {
        return typeof args[0] === "string" && args[0].startsWith("icon:")
          ? failingRequest()
          : get.apply(this, args);
      };
    });
    const requested = recordFaviconHosts(page, extensionId);
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await waitForTiles(page);
    const tile = tileByLabel(page, "Broken Icon");
    await expect(tile.locator(".tile-icon--custom")).toHaveCount(0);
    const icon = tile.locator(".tile-icon");
    await expect(icon).toHaveAttribute("data-state", "ready");
    await expect(icon).toHaveAttribute("data-tone", "dark");
    await expect(icon.locator(".tile-favicon")).toBeVisible();
    expect(requested.has("broken-icon.example.com")).toBe(true);
  } finally {
    await context.close();
  }
});

/** Time (ms since navigation start) until `count` tile icons show their 16 px local favicon. */
async function waitForLocalIcons(page: Page, count: number, timeoutMs = 1500): Promise<number> {
  return page.evaluate(
    ({ count, timeoutMs }) =>
      new Promise<number>((resolve, reject) => {
        const deadline = performance.now() + timeoutMs;
        const poll = () => {
          const tiles = [
            ...document.querySelectorAll('[data-testid="main"] [data-testid="bookmark-tile"]'),
          ];
          const images = tiles.map((tile) =>
            tile.querySelector<HTMLImageElement>(".tile-icon img"),
          );
          if (
            tiles.length >= count &&
            images.every((img) => img?.complete && img.naturalWidth === 16)
          ) {
            resolve(performance.now());
            return;
          }
          if (performance.now() > deadline) {
            reject(new Error("Local favicon did not render before the online response"));
            return;
          }
          requestAnimationFrame(poll);
        };
        poll();
      }),
    { count, timeoutMs },
  );
}

/** Serves `host`'s page with a 16 px favicon and stores it in Chrome's favicon database. */
async function seedLocalFavicon(
  context: import("@playwright/test").BrowserContext,
  host: string,
  localIcon: Buffer,
  paths: string[],
): Promise<void> {
  await context.route(new RegExp(`^https://${host}/`), async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/favicon.png") {
      await route.fulfill({ contentType: "image/png", body: localIcon });
    } else {
      await route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><title>t</title><link rel="icon" href="/favicon.png">',
      });
    }
  });
  const page = await context.newPage();
  for (const path of paths) {
    await page.goto(`https://${host}${path}`);
    await page.waitForTimeout(500);
  }
  await page.close();
}

test("real chrome.* adapter: local favicon appears immediately, then upgrades once per host", async () => {
  const { context, extensionId } = await launchExtension();
  const localIcon = solidPng(16, [200, 30, 30]);
  const remoteIcon = solidPng(128, [30, 30, 200]);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let remoteRequests = 0;
  await seedLocalFavicon(context, "slow.example.com", localIcon, ["/", "/other"]);
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      remoteRequests += 1;
      await gate;
      await route.fulfill({ contentType: "image/png", body: remoteIcon });
    },
  );
  try {
    const setup = await context.newPage();
    await setup.goto(`chrome-extension://${extensionId}/popup.html`);
    await setup.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Slow A",
        url: "https://slow.example.com/",
      });
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Slow B",
        url: "https://slow.example.com/other",
      });
    });
    await setup.close();

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    // Do not use waitForTiles: it waits for the final ready state, which is still pending.
    const localVisibleMs = await waitForLocalIcons(page, 2);
    expect(localVisibleMs).toBeLessThan(1500);
    await expect.poll(() => remoteRequests).toBe(1);
    const main = page.getByTestId("main");
    const slowA = main.getByRole("link", { name: "Slow A" }).locator(".tile-icon img");
    const slowB = main.getByRole("link", { name: "Slow B" }).locator(".tile-icon img");
    for (const img of [slowA, slowB]) {
      await expect(img).toHaveAttribute("src", /^data:image\/png/);
      await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(16);
    }

    release();
    for (const img of [slowA, slowB]) {
      await expect
        .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth))
        .toBe(128);
    }
    await waitForTiles(page);
    expect(remoteRequests).toBe(1);
  } finally {
    release();
    await context.close();
  }
});

test("real chrome.* adapter: local favicon stays when the online request fails", async () => {
  const { context, extensionId } = await launchExtension();
  const localIcon = solidPng(16, [200, 30, 30]);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let remoteRequests = 0;
  await seedLocalFavicon(context, "offline.example.com", localIcon, ["/"]);
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      remoteRequests += 1;
      await gate;
      await route.abort("failed");
    },
  );
  try {
    const setup = await context.newPage();
    await setup.goto(`chrome-extension://${extensionId}/popup.html`);
    await setup.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Offline",
        url: "https://offline.example.com/",
      });
    });
    await setup.close();

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    const localVisibleMs = await waitForLocalIcons(page, 1);
    expect(localVisibleMs).toBeLessThan(1500);
    await expect.poll(() => remoteRequests).toBe(1);
    const tile = page.getByTestId("main").getByRole("link", { name: "Offline" });
    const img = tile.locator(".tile-icon img");
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(16);

    release();
    await waitForTiles(page);
    await expect(img).toHaveAttribute("src", /^data:image\/png/);
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(16);
    await expect(tile.locator(".tile-icon")).toHaveAttribute("data-state", "ready");
    await expect(tile.locator(".tile-stem")).toHaveCount(0);
    expect(remoteRequests).toBe(1);
  } finally {
    release();
    await context.close();
  }
});

test("real chrome.* adapter: multi-select reorder and Undo preserve native bookmark order and IDs", async () => {
  const { context, extensionId, serviceWorker } = await launchExtension();
  try {
    // Keep the run offline and deterministic: no public favicon lookups.
    await serviceWorker.evaluate(async () => {
      await chrome.storage.local.set({ config: { icons: { fetchMissingOnline: false } } });
    });
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    const created = await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      const ids: Record<string, string> = {};
      for (const letter of ["A", "B", "C", "D", "E"]) {
        const node = await chrome.bookmarks.create({
          parentId: bar.id,
          title: letter,
          url: `https://${letter.toLowerCase()}.test/`,
        });
        ids[letter] = node.id;
      }
      return ids;
    });
    await waitForTiles(page);

    const main = page.getByTestId("main");
    const tile = (letter: string) => tileByLabel(page, letter);
    const uiOrder = (target: Page) =>
      target.getByTestId("main").locator(".tile-label").allInnerTexts();
    const nativeOrder = (target: Page) =>
      target.evaluate(async () => {
        const [root] = await chrome.bookmarks.getTree();
        const bar = root?.children?.[0];
        return (bar?.children ?? []).map((node) => ({ id: node.id, title: node.title }));
      });

    const expected = {
      A: created.A ?? "",
      B: created.B ?? "",
      C: created.C ?? "",
      D: created.D ?? "",
      E: created.E ?? "",
    };
    expect((await nativeOrder(page)).map((node) => node.title)).toEqual(["A", "B", "C", "D", "E"]);
    expect(await uiOrder(page)).toEqual(["A", "B", "C", "D", "E"]);

    await tile("B").click({ modifiers: ["Shift"] });
    await tile("D").click({ modifiers: ["Shift"] });
    await expect(main.locator("[data-selected]")).toHaveCount(2);

    const from = await tile("B").locator(".tile-icon").boundingBox();
    const target = await tile("E").boundingBox();
    if (!from || !target) throw new Error("tiles not visible");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 20, from.y + from.height / 2 + 10, {
      steps: 4,
    });
    await page.mouse.move(target.x + target.width * 0.75, target.y + target.height / 2, {
      steps: 10,
    });
    await expect(tile("E")).toHaveClass(/tile--drop-after/);
    await expect(page.getByTestId("drag-ghost")).toContainText("2");
    await page.mouse.up();

    const moved = ["A", "C", "E", "B", "D"];
    const movedIds = [expected.A, expected.C, expected.E, expected.B, expected.D];
    await expect
      .poll(async () => (await nativeOrder(page)).map((node) => node.title))
      .toEqual(moved);
    expect((await nativeOrder(page)).map((node) => node.id)).toEqual(movedIds);
    await expect.poll(async () => uiOrder(page)).toEqual(moved);
    await expect(page.getByTestId("toast")).toContainText("Moved 2 items");

    const second = await context.newPage();
    await second.goto(`chrome-extension://${extensionId}/newtab.html`);
    await waitForTiles(second);
    expect(await uiOrder(second)).toEqual(moved);
    expect((await nativeOrder(second)).map((node) => node.title)).toEqual(moved);

    await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
    const original = ["A", "B", "C", "D", "E"];
    const originalIds = [expected.A, expected.B, expected.C, expected.D, expected.E];
    await expect
      .poll(async () => (await nativeOrder(page)).map((node) => node.title))
      .toEqual(original);
    expect((await nativeOrder(page)).map((node) => node.id)).toEqual(originalIds);
    await expect.poll(async () => uiOrder(page)).toEqual(original);
    await expect.poll(async () => uiOrder(second)).toEqual(original);
    expect((await nativeOrder(second)).map((node) => node.title)).toEqual(original);
  } finally {
    await context.close();
  }
});
