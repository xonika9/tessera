import { type BrowserContext, expect, type Page, test, type Worker } from "@playwright/test";
import { launchExtension, waitForTiles } from "./helpers";

type Fault = "storage" | "bookmarks";
type TestWindow = Window & { __tesseraConfigChanges?: string[] };

let context: BrowserContext;
let extensionId: string;
let serviceWorker: Worker;
const remoteRequests: string[] = [];

/** Config that turns off remote favicon lookups, plus public/local bookmarks to load. */
async function seedExtension() {
  await serviceWorker.evaluate(async () => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set({ config: { icons: { fetchMissingOnline: false } } });
    const [root] = await chrome.bookmarks.getTree();
    const bar = root?.children?.[0];
    if (!bar) throw new Error("no bookmarks bar");
    await chrome.bookmarks.create({
      parentId: bar.id,
      title: "Kick",
      url: "https://kick.com/",
    });
    await chrome.bookmarks.create({
      parentId: bar.id,
      title: "Local",
      url: "http://localhost:5173/",
    });
  });
}

/** Opens an extension page whose first startup read of `fault` rejects. */
async function openWithStartupFailure(path: string, fault: Fault): Promise<Page> {
  const page = await context.newPage();
  await page.addInitScript((kind: Fault) => {
    const testWindow = window as TestWindow;
    testWindow.__tesseraConfigChanges = [];
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && "config" in changes) {
        testWindow.__tesseraConfigChanges?.push("config");
      }
    });
    if (kind === "storage") {
      const originalGet = chrome.storage.local.get.bind(chrome.storage.local);
      let failed = false;
      chrome.storage.local.get = ((...args: Parameters<typeof originalGet>) => {
        if (!failed) {
          failed = true;
          return Promise.reject(new Error("simulated startup storage failure"));
        }
        return originalGet(...args);
      }) as typeof chrome.storage.local.get;
    } else {
      const originalGetTree = chrome.bookmarks.getTree.bind(chrome.bookmarks);
      let failed = false;
      chrome.bookmarks.getTree = ((...args: Parameters<typeof originalGetTree>) => {
        if (!failed) {
          failed = true;
          return Promise.reject(new Error("simulated startup bookmarks failure"));
        }
        return originalGetTree(...args);
      }) as typeof chrome.bookmarks.getTree;
    }
  }, fault);
  await page.goto(`chrome-extension://${extensionId}/${path}`);
  return page;
}

async function expectNoConfigWrites(page: Page) {
  await expect
    .poll(() => page.evaluate(() => (window as TestWindow).__tesseraConfigChanges ?? []))
    .toEqual([]);
}

test.beforeEach(async () => {
  remoteRequests.length = 0;
  const launched = await launchExtension();
  context = launched.context;
  extensionId = launched.extensionId;
  serviceWorker = launched.serviceWorker;
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      remoteRequests.push(route.request().url());
      await route.fulfill({ status: 404, contentType: "image/png", body: "" });
    },
  );
  await seedExtension();
});

test.afterEach(async () => {
  await context.close();
});

test("newtab recovers from a config read failure without shortcut bypass, writes, or remote requests", async () => {
  const page = await openWithStartupFailure("newtab.html", "storage");
  const error = page.getByTestId("load-error");
  await expect(error).toBeVisible();
  await expect(error.getByRole("alert")).toHaveText(
    "Couldn't load Tessera data. Please try again.",
  );

  // Search shortcuts must not act on the default config while config is unloaded.
  await page.keyboard.press("/");
  await expect(page.getByTestId("search-overlay")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("search-overlay")).toHaveCount(0);

  await expectNoConfigWrites(page);
  expect(remoteRequests).toEqual([]);

  await error.getByRole("button", { name: "Retry" }).click();
  await waitForTiles(page);
  await expect(error).toHaveCount(0);
  await expect(page.getByTestId("main").getByRole("link", { name: "Kick" })).toBeVisible();

  await expectNoConfigWrites(page);
  await page.waitForTimeout(150);
  expect(remoteRequests).toEqual([]);
  await page.close();
});

test("newtab recovers from a bookmarks read failure and keeps global shortcuts disabled", async () => {
  const page = await openWithStartupFailure("newtab.html", "bookmarks");
  const error = page.getByTestId("load-error");
  await expect(error).toBeVisible();
  await expect(error.getByRole("alert")).toHaveText(
    "Couldn't load Tessera data. Please try again.",
  );

  await page.keyboard.press("/");
  await expect(page.getByTestId("search-overlay")).toHaveCount(0);
  await expectNoConfigWrites(page);
  expect(remoteRequests).toEqual([]);

  await error.getByRole("button", { name: "Retry" }).click();
  await waitForTiles(page);
  await expect(error).toHaveCount(0);
  await expect(page.getByTestId("main").getByRole("link", { name: "Kick" })).toBeVisible();

  await expectNoConfigWrites(page);
  await page.waitForTimeout(150);
  expect(remoteRequests).toEqual([]);
  await page.close();
});

test("settings recovers from a config read failure and retries without writing config", async () => {
  const page = await openWithStartupFailure("settings.html", "storage");
  const error = page.getByTestId("load-error");
  await expect(error).toBeVisible();
  await expect(error.getByRole("alert")).toHaveText(
    "Couldn't load Tessera data. Please try again.",
  );

  await expectNoConfigWrites(page);
  expect(remoteRequests).toEqual([]);

  await error.getByRole("button", { name: "Retry" }).click();
  await page.waitForSelector('[data-testid="settings-layout"]');
  await expect(error).toHaveCount(0);

  await expectNoConfigWrites(page);
  await page.waitForTimeout(150);
  expect(remoteRequests).toEqual([]);
  await page.close();
});

test("popup recovers from a config read failure and retries without writing config", async () => {
  const page = await openWithStartupFailure("popup.html", "storage");
  const error = page.getByTestId("load-error");
  await expect(error).toBeVisible();
  await expect(error.getByRole("alert")).toHaveText(
    "Couldn't load Tessera data. Please try again.",
  );

  await expectNoConfigWrites(page);
  expect(remoteRequests).toEqual([]);

  await error.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("button", { name: "Open New Tab" })).toBeVisible();
  await expect(error).toHaveCount(0);

  await expectNoConfigWrites(page);
  await page.waitForTimeout(150);
  expect(remoteRequests).toEqual([]);
  await page.close();
});
