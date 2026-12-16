import { readFileSync } from "node:fs";
import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  test,
  type Worker,
} from "@playwright/test";
import {
  launchExtension,
  MOCK_DB_NAME,
  REAL_DB_NAME,
  seedWallpaper,
  setMockConfig,
  tileByLabel,
  waitForTiles,
} from "./helpers";

let context: BrowserContext;
let page: Page;
let extensionId: string;
let serviceWorker: Worker;

test.beforeEach(async () => {
  const launched = await launchExtension();
  ({ context, extensionId, serviceWorker } = launched);
  page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/newtab.html?mock=1`);
  await waitForTiles(page);
});

test.afterEach(async () => {
  settingsPage = null;
  await context.close();
});

/** The separate settings window (a popup page sharing storage with the New Tab page). */
let settingsPage: Page | null = null;
const win = () => {
  if (!settingsPage) throw new Error("settings window is not open");
  return settingsPage;
};
const settings = () => win().getByTestId("settings");
const main = () => page.getByTestId("main");
const tile = (name: string) => tileByLabel(page, name);

async function openSettings(section?: string) {
  if (!settingsPage || settingsPage.isClosed()) {
    await main().click({ button: "right", position: { x: 700, y: 600 } });
    [settingsPage] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("menuitem", { name: "Settings" }).click(),
    ]);
  }
  await expect(settings()).toBeVisible();
  if (section) await settings().locator(`[data-section="${section}"]`).click();
}

const gridStyle = () =>
  page.getByTestId("bookmark-grid").evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      columns: cs.gridTemplateColumns.split(" ").length,
      columnGap: cs.columnGap,
      rowGap: cs.rowGap,
    };
  });

const rootVar = (name: string) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

/** Picks an option of a shadcn `Select` (the popup lives in a portal outside the section). */
async function choose(trigger: Locator, option: string | RegExp) {
  await trigger.click();
  await trigger.page().getByRole("option", { name: option }).click();
}

/** Moves a shadcn `Slider` to `value` with the keyboard (Home, then ArrowRight steps). */
async function slide(testId: string, value: number) {
  const thumb = win().getByTestId(testId).getByRole("slider");
  await thumb.focus();
  await thumb.press("Home");
  const min = Number(await thumb.getAttribute("min"));
  for (let v = min; v < value; v++) await thumb.press("ArrowRight");
  await expect(thumb).toHaveAttribute("aria-valuenow", String(value));
}

type KvSeed = { key: string; bytes?: number[]; type?: string; value?: unknown };

/** Writes blobs or plain values into the extension's IndexedDB `kv` store. */
async function seedKv(target: Page, entries: KvSeed[]) {
  await target.evaluate(
    async ({ dbName, items }) => {
      await new Promise<void>((done, fail) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => request.result.createObjectStore("kv");
        request.onerror = () => fail(request.error);
        request.onsuccess = () => {
          const tx = request.result.transaction("kv", "readwrite");
          const store = tx.objectStore("kv");
          for (const item of items) {
            const value =
              item.bytes !== undefined
                ? new Blob([new Uint8Array(item.bytes)], { type: item.type ?? "image/svg+xml" })
                : item.value;
            store.put(value, item.key);
          }
          tx.oncomplete = () => done();
          tx.onerror = () => fail(tx.error);
        };
      });
    },
    { dbName: MOCK_DB_NAME, items: entries },
  );
}

/** Reads the wanted keys from IndexedDB; blobs become `{ type, bytes }`. */
async function kvSnapshot(target: Page, wanted: string[]) {
  return target.evaluate(
    async ({ dbName, keys }) => {
      const entries = await new Promise<{ key: string; value: unknown }[]>((done, fail) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => request.result.createObjectStore("kv");
        request.onerror = () => fail(request.error);
        request.onsuccess = () => {
          const tx = request.result.transaction("kv", "readonly");
          const store = tx.objectStore("kv");
          const allKeys = store.getAllKeys();
          const allValues = store.getAll();
          tx.oncomplete = () => {
            const names = allKeys.result.map(String);
            done(names.map((key, i) => ({ key, value: allValues.result[i] })));
          };
          tx.onerror = () => fail(tx.error);
        };
      });
      const out: Record<string, unknown> = {};
      for (const { key, value } of entries) {
        if (!keys.includes(key)) continue;
        out[key] =
          value instanceof Blob
            ? { type: value.type, bytes: [...new Uint8Array(await value.arrayBuffer())] }
            : value;
      }
      return out;
    },
    { dbName: MOCK_DB_NAME, keys: wanted },
  );
}

const LIGHT_SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#fafafa"/></svg>',
);

const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#4caf50"/></svg>',
);

const BLUE_SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#2196f3"/></svg>',
);

/** Reads the wallpaper Blob stored in IndexedDB as a byte array. */
async function wallpaperBytes(target: Page): Promise<number[]> {
  return target.evaluate(
    (dbName) =>
      new Promise<number[]>((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const store = request.result.transaction("kv", "readonly").objectStore("kv");
          const get = store.get("wallpaper");
          get.onerror = () => reject(get.error);
          get.onsuccess = () => {
            const value: unknown = get.result;
            if (!(value instanceof Blob)) {
              resolve([]);
              return;
            }
            value.arrayBuffer().then((buffer) => resolve([...new Uint8Array(buffer)]), reject);
          };
        };
      }),
    MOCK_DB_NAME,
  );
}

test("settings open in a separate window that switches sections and closes with Escape", async () => {
  await openSettings();
  for (const section of [
    "layout",
    "icons",
    "dock",
    "theme",
    "background",
    "search",
    "language",
    "backup",
  ]) {
    await settings().locator(`[data-section="${section}"]`).click();
    await expect(win().getByTestId(`settings-${section}`)).toBeVisible();
    await expect(settings().locator("[data-section][aria-current]")).toHaveAttribute(
      "data-section",
      section,
    );
  }
  // The New Tab page underneath stays fully usable.
  await tile("Notion").click({ modifiers: ["Shift"] });
  await expect(tile("Notion")).toHaveAttribute("data-selected", "true");

  // Escape inside an open select closes only the select.
  await settings().locator('[data-section="dock"]').click();
  await win().getByTestId("dock-folder").click();
  await expect(win().getByRole("listbox")).toBeVisible();
  await win().keyboard.press("Escape");
  await expect(win().getByRole("listbox")).toHaveCount(0);
  expect(win().isClosed()).toBe(false);

  // The window closes while the key is still being delivered, so the press itself may reject.
  const closed = win().waitForEvent("close");
  await win()
    .keyboard.press("Escape")
    .catch(() => undefined);
  await closed;
});

test("Layout sliders update the grid live and persist", async () => {
  await openSettings("layout");
  await slide("slider-maxColumns", 5);
  await slide("slider-columnGap", 20);
  await slide("slider-rowGap", 40);
  await expect(settings().getByText("20 px")).toBeVisible();
  await expect.poll(gridStyle).toEqual({ columns: 5, columnGap: "20px", rowGap: "40px" });

  await page.reload();
  await waitForTiles(page);
  await expect.poll(gridStyle).toEqual({ columns: 5, columnGap: "20px", rowGap: "40px" });
});

test("A failed settings save rolls back and shows a localized error", async () => {
  await context.addInitScript(() => {
    const scope = window as unknown as { __unhandledRejections?: string[] };
    scope.__unhandledRejections = [];
    window.addEventListener("unhandledrejection", (event) => {
      scope.__unhandledRejections?.push(String(event.reason));
    });
  });
  await page.reload();
  await waitForTiles(page);
  const unhandled = (target: Page) =>
    target.evaluate(
      () =>
        (window as unknown as { __unhandledRejections?: string[] }).__unhandledRejections?.length ??
        0,
    );
  const savedColumns = () =>
    page.evaluate(() => {
      const raw = localStorage.getItem("tessera:config");
      return raw ? (JSON.parse(raw) as { layout: { maxColumns: number } }).layout.maxColumns : null;
    });

  await openSettings("layout");
  await slide("slider-maxColumns", 5);
  await expect.poll(async () => (await gridStyle()).columns).toBe(5);
  await expect.poll(savedColumns).toBe(5);

  // Make every later config write reject inside the settings window.
  await win().evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (key === "tessera:config") throw new DOMException("Quota exceeded", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  const thumb = win().getByTestId("slider-maxColumns").getByRole("slider");
  await thumb.focus();
  await thumb.press("ArrowRight");

  // The control rolls back, the error banner is localized, and nothing was persisted.
  await expect(win().getByTestId("settings-save-error")).toBeVisible();
  await expect(win().getByTestId("settings-save-error")).toHaveText(
    "Couldn't save settings. Your last change was undone.",
  );
  await expect(thumb).toHaveAttribute("aria-valuenow", "5");
  await expect.poll(async () => (await gridStyle()).columns).toBe(5);
  await expect.poll(savedColumns).toBe(5);

  // The saved value survives a New Tab reload as well.
  await page.reload();
  await waitForTiles(page);
  await expect.poll(async () => (await gridStyle()).columns).toBe(5);
  expect(await unhandled(win())).toBe(0);
  expect(await unhandled(page)).toBe(0);
});

test("Icons size, folder preview mode, and clear cache", async () => {
  await openSettings("icons");
  await settings().getByRole("tab", { name: "Large", exact: true }).click();
  await expect(settings().getByRole("tab", { name: "Large", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect
    .poll(async () => (await tile("GitHub").locator(".tile-icon").boundingBox())?.width)
    .toBe(96);
  await settings().getByRole("tab", { name: "Grid 2x2" }).click();
  await expect(tile("Development").locator(".folder-preview--2x2 .mini-cell")).toHaveCount(4);
  await settings().getByRole("switch", { name: "Preview folder contents" }).click();
  await expect(settings().getByRole("switch", { name: "Preview folder contents" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await expect(tile("Development").locator(".folder-plain")).toBeVisible();
  await expect(settings().getByRole("tab", { name: "Grid 3x3" })).toBeDisabled();
  // A cache entry no page will recreate: it must be gone after "Clear cache". (Open New Tab
  // pages are told to re-resolve their tiles, so real hosts are written again right away.)
  const sentinel = (action: "put" | "get") =>
    page.evaluate(
      ({ mode, dbName }) =>
        new Promise<unknown>((done) => {
          const req = indexedDB.open(dbName, 1);
          req.onsuccess = () => {
            const store = req.result.transaction("kv", "readwrite").objectStore("kv");
            const op =
              mode === "put"
                ? store.put({ v: 0 }, "favicon:sentinel.test")
                : store.get("favicon:sentinel.test");
            op.onsuccess = () => done(op.result ?? null);
          };
        }),
      { mode: action, dbName: MOCK_DB_NAME },
    );
  await sentinel("put");
  await settings().getByRole("button", { name: "Clear cache" }).click();
  await expect(settings().getByText("Cache cleared")).toBeVisible();
  expect(await sentinel("get")).toBeNull();
  await expect(tile("GitHub").locator(".tile-icon img")).toBeVisible();
});

test("Dock settings: hide, change folder, alignment, custom background", async () => {
  const dock = page.getByTestId("dock");
  await openSettings("dock");
  await settings().getByRole("switch", { name: "Show dock" }).click();
  await expect(dock).toHaveCount(0);
  await settings().getByRole("switch", { name: "Show dock" }).click();
  await choose(settings().getByTestId("dock-folder"), "News");
  await expect(dock.locator(".tile-label")).toHaveText([
    "BBC News",
    "The Verge",
    "Ars Technica",
    "Reuters",
  ]);
  const firstX = async (locator: Locator) =>
    Math.round((await locator.locator(".tile").first().boundingBox())?.x ?? 0);
  const gridX = await firstX(page.getByTestId("bookmark-grid"));
  expect(await firstX(dock)).toBeGreaterThan(gridX);
  await settings().getByRole("tab", { name: "Left" }).click();
  await expect(dock).toHaveAttribute("data-align", "left");
  // Left-aligned dock icons sit under the grid's columns, not at the window edge.
  await expect.poll(() => firstX(dock)).toBe(gridX);
  const secondX = async (locator: Locator) =>
    Math.round((await locator.locator(".tile").nth(1).boundingBox())?.x ?? 0);
  expect(await secondX(dock)).toBe(await secondX(page.getByTestId("bookmark-grid")));
  // The dock shows at most as many icons as the grid has columns, without scrolling.
  await settings().locator('[data-section="layout"]').click();
  await slide("slider-maxColumns", 3);
  await expect(dock.locator(".tile")).toHaveCount(3);
  await expect(dock).toHaveJSProperty("scrollWidth", await dock.evaluate((el) => el.clientWidth));
  await settings().locator('[data-section="dock"]').click();
  await settings().getByRole("tab", { name: "Color" }).click();
  await expect(dock).toHaveCSS("background-color", "rgba(34, 44, 63, 0.25)");
  await settings().getByRole("switch", { name: "Double-click on dock opens folder" }).click();
  // The hint title disappears once the New Tab page received the change.
  await expect(dock).not.toHaveAttribute("title");
  const box = await dock.boundingBox();
  await page.mouse.dblclick((box?.x ?? 0) + 8, (box?.y ?? 0) + 20);
  await expect(main()).toHaveAttribute("data-folder-id", "1");
});

test("Theme gallery, background sources, and filter apply live", async () => {
  await openSettings("theme");
  await settings().locator('.theme-card[data-theme-id="ocean"]').click();
  await expect(settings().locator('.theme-card[data-theme-id="ocean"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => rootVar("--theme-background-color")).toBe("#1e5f8c");

  await settings().locator('[data-section="background"]').click();
  await settings()
    .getByTestId("wallpaper-input")
    .setInputFiles({ name: "green.svg", mimeType: "image/svg+xml", buffer: SVG });
  await expect(settings().getByTestId("wallpaper-name")).toHaveText("green.svg");
  await expect(settings().getByRole("tab", { name: "From file" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator(".background-image")).toHaveCSS("background-image", /^url\("blob:/);

  await settings().getByRole("switch", { name: "Filter active" }).click();
  await choose(settings().getByRole("combobox", { name: "Blend mode" }), "Multiply");
  await expect(page.getByTestId("background-filter")).toHaveCSS("mix-blend-mode", "multiply");

  await settings().getByTestId("background-source").getByRole("tab", { name: "Color" }).click();
  await expect(page.locator(".background-image")).toHaveCSS("background-color", "rgb(95, 99, 104)");

  await settings().locator('[data-section="theme"]').click();
  await settings().getByRole("button", { name: "Reset background" }).click();
  await expect(page.getByTestId("background-filter")).toHaveCount(0);
  await expect(page.locator(".background-image")).toHaveAttribute("data-source", "theme");
});

test("Icon shape: tile shape, corner radius, and folder icon shape override the theme", async () => {
  await openSettings("theme");
  const icon = tile("GitHub").locator(".tile-icon");
  const glyph = tile("Development").locator(".mini-folder-disc").first();
  await expect(glyph).toHaveCSS("border-radius", "50%");
  const themeRadius = await icon.evaluate((el) => getComputedStyle(el).borderRadius);
  await expect(settings().getByTestId("slider-tileRadius").getByRole("slider")).toBeDisabled();

  await settings().getByTestId("tile-shape").getByRole("tab", { name: "Circle" }).click();
  await expect(icon).toHaveCSS("border-radius", "50%");
  // Folder previews stay rounded squares under circle tiles so the grid is not clipped.
  await expect(tile("Development").locator(".tile-icon")).toHaveCSS("border-radius", "28%");

  await settings().getByTestId("tile-shape").getByRole("tab", { name: "Rounded" }).click();
  await slide("slider-tileRadius", 10);
  await expect(icon).toHaveCSS("border-radius", "10%");

  await settings().getByTestId("folder-glyph-shape").getByRole("tab", { name: "Square" }).click();
  await expect(glyph).toHaveCSS("border-radius", "8%");

  await settings().getByTestId("tile-shape").getByRole("tab", { name: "From theme" }).click();
  await expect(icon).toHaveCSS("border-radius", themeRadius);
});

test("Text color is Auto by default: dark on a light wallpaper, and can be forced light or dark", async () => {
  await openSettings("background");
  // On the theme's own background Auto keeps the theme's white text.
  await expect(
    settings().getByTestId("text-color-mode").getByRole("tab", { name: "Auto" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => rootVar("--theme-text-color")).toBe("#ffffff");

  await settings()
    .getByTestId("wallpaper-input")
    .setInputFiles({ name: "light.svg", mimeType: "image/svg+xml", buffer: LIGHT_SVG });
  await expect(page.locator(".background-image")).toHaveCSS("background-image", /^url\("blob:/);
  // A near-white wallpaper under Default Dark: Auto measures it and switches to dark text.
  await expect.poll(() => rootVar("--theme-text-color")).toBe("#202124");
  await expect(tile("GitHub").locator(".tile-label")).toHaveCSS("color", "rgb(32, 33, 36)");
  await expect(page.locator("html")).not.toHaveClass(/dark/);

  const mode = (name: string) =>
    settings().getByTestId("text-color-mode").getByRole("tab", { name });
  await mode("Light").click();
  await expect.poll(() => rootVar("--theme-text-color")).toBe("#ffffff");
  // Forced light text brings the dark surfaces with it.
  await expect(page.locator("html")).toHaveClass(/dark/);

  // The choice persists: forced light text (unlike what Auto picks here) is back after a reload.
  await page.reload();
  await waitForTiles(page);
  await expect.poll(() => rootVar("--theme-text-color")).toBe("#ffffff");
  await expect(tile("GitHub").locator(".tile-label")).toHaveCSS("color", "rgb(255, 255, 255)");

  await mode("Dark").click();
  await expect.poll(() => rootVar("--theme-text-color")).toBe("#202124");
  await mode("Auto").click();
  await expect.poll(() => rootVar("--theme-text-color")).toBe("#202124");
});

test("A corrupted wallpaper upload keeps the current background and a same-name SVG retry succeeds", async () => {
  await openSettings("background");
  const input = () => settings().getByTestId("wallpaper-input");
  const name = settings().getByTestId("wallpaper-name");
  const background = page.locator(".background-image");
  const backgroundImage = () => background.evaluate((el) => getComputedStyle(el).backgroundImage);

  await input().setInputFiles({ name: "green.svg", mimeType: "image/svg+xml", buffer: SVG });
  await expect(name).toHaveText("green.svg");
  await expect(background).toHaveCSS("background-image", /^url\("blob:/);
  const oldBytes = await wallpaperBytes(page);
  expect(oldBytes).toEqual([...SVG]);
  const oldImage = await backgroundImage();

  await input().setInputFiles({
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from("not a png"),
  });
  await expect(settings().getByRole("alert")).toHaveText(
    "This image could not be read. Choose another file.",
  );
  await expect(name).toHaveText("green.svg");
  expect(await wallpaperBytes(page)).toEqual(oldBytes);
  expect(await backgroundImage()).toBe(oldImage);

  // The failed file did not claim its name: retrying with a valid SVG of that name succeeds.
  await input().setInputFiles({
    name: "broken.png",
    mimeType: "image/svg+xml",
    buffer: LIGHT_SVG,
  });
  await expect(settings().getByRole("alert")).toHaveCount(0);
  await expect(name).toHaveText("broken.png");
  expect(await wallpaperBytes(page)).toEqual([...LIGHT_SVG]);
  await expect.poll(backgroundImage).not.toBe(oldImage);
  await expect(background).toHaveCSS("background-image", /^url\("blob:/);
});

test("A wallpaper write failure keeps the current background and shows an error", async () => {
  await openSettings("background");
  const input = settings().getByTestId("wallpaper-input");
  const name = settings().getByTestId("wallpaper-name");
  const background = page.locator(".background-image");
  const backgroundImage = () => background.evaluate((el) => getComputedStyle(el).backgroundImage);

  await input.setInputFiles({ name: "green.svg", mimeType: "image/svg+xml", buffer: SVG });
  await expect(name).toHaveText("green.svg");
  const oldBytes = await wallpaperBytes(page);
  const oldImage = await backgroundImage();

  await win().evaluate(() => {
    const proto = IDBObjectStore.prototype;
    const original = proto.put;
    const w = window as Window & { __originalPut?: typeof proto.put };
    w.__originalPut = original;
    proto.put = function (value: unknown, key?: IDBValidKey) {
      if (key === "wallpaper") throw new DOMException("Quota exceeded", "QuotaExceededError");
      return original.call(this, value, key);
    };
  });
  await input.setInputFiles({ name: "blue.svg", mimeType: "image/svg+xml", buffer: BLUE_SVG });
  await expect(settings().getByRole("alert")).toHaveText(
    "Could not save the image. Please try again.",
  );
  await expect(name).toHaveText("green.svg");
  expect(await wallpaperBytes(page)).toEqual(oldBytes);
  expect(await backgroundImage()).toBe(oldImage);

  await win().evaluate(() => {
    const w = window as Window & { __originalPut?: typeof IDBObjectStore.prototype.put };
    if (w.__originalPut) IDBObjectStore.prototype.put = w.__originalPut;
    delete w.__originalPut;
  });
  await input.setInputFiles({ name: "blue.svg", mimeType: "image/svg+xml", buffer: BLUE_SVG });
  await expect(settings().getByRole("alert")).toHaveCount(0);
  await expect(name).toHaveText("blue.svg");
  expect(await wallpaperBytes(page)).toEqual([...BLUE_SVG]);
});

test("A wallpaper read failure leaves the page usable with no unhandled rejections", async () => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await openSettings("background");
  const input = settings().getByTestId("wallpaper-input");
  const name = settings().getByTestId("wallpaper-name");
  const background = page.locator(".background-image");

  await input.setInputFiles({ name: "green.svg", mimeType: "image/svg+xml", buffer: SVG });
  await expect(name).toHaveText("green.svg");
  await expect(background).toHaveCSS("background-image", /^url\("blob:/);

  await page.evaluate(() => {
    const w = window as Window & {
      __unhandledRejections?: string[];
      __originalGet?: typeof IDBObjectStore.prototype.get;
      __failedReads?: number;
    };
    w.__unhandledRejections = [];
    window.addEventListener("unhandledrejection", (event) => {
      w.__unhandledRejections?.push(String(event.reason));
    });
    const proto = IDBObjectStore.prototype;
    const original = proto.get;
    w.__originalGet = original;
    w.__failedReads = 0;
    proto.get = function (this: IDBObjectStore, key: IDBValidKey | IDBKeyRange) {
      if (key === "wallpaper") {
        w.__failedReads = (w.__failedReads ?? 0) + 1;
        throw new DOMException("Read failed", "UnknownError");
      }
      return original.call(this, key);
    };
  });

  await input.setInputFiles({ name: "blue.svg", mimeType: "image/svg+xml", buffer: BLUE_SVG });
  await expect(name).toHaveText("blue.svg");
  // The background and the backdrop-tone measurement both re-read the wallpaper.
  const failedReads = () =>
    page.evaluate(() => (window as Window & { __failedReads?: number }).__failedReads ?? 0);
  await expect.poll(failedReads).toBeGreaterThanOrEqual(2);
  await expect(background).toHaveCSS("background-image", "none");
  await page.waitForTimeout(100);
  const unhandledRejections = () =>
    page.evaluate(
      () => (window as Window & { __unhandledRejections?: string[] }).__unhandledRejections ?? [],
    );
  expect(await unhandledRejections()).toEqual([]);
  expect(pageErrors).toEqual([]);

  // The page still works, and recovery succeeds once reads are available again.
  await tile("Notion").click({ modifiers: ["Shift"] });
  await expect(tile("Notion")).toHaveAttribute("data-selected", "true");
  await page.evaluate(() => {
    const w = window as Window & { __originalGet?: typeof IDBObjectStore.prototype.get };
    if (w.__originalGet) IDBObjectStore.prototype.get = w.__originalGet;
    delete w.__originalGet;
  });
  await input.setInputFiles({
    name: "recovered.svg",
    mimeType: "image/svg+xml",
    buffer: LIGHT_SVG,
  });
  await expect(name).toHaveText("recovered.svg");
  await expect(background).toHaveCSS("background-image", /^url\("blob:/);
  expect(await unhandledRejections()).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("Search toggles hide the search entry points", async () => {
  await openSettings("search");
  await settings().getByRole("switch", { name: "Enable bookmark search" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("search-button")).toHaveCount(0);
  await main().click({ button: "right", position: { x: 700, y: 600 } });
  await expect(page.getByRole("menuitem", { name: "Search" })).toHaveCount(0);
});

test("Language switch localizes menus, dialogs, and settings", async () => {
  await openSettings("language");
  await settings().getByRole("tab", { name: "Русский" }).click();
  await expect(settings().locator(".settings-title")).toHaveText("Настройки");
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await page.keyboard.press("Escape");
  await tile("GitHub").click({ button: "right" });
  await expect(page.getByTestId("context-menu").getByRole("menuitem").first()).toHaveText(
    "Открыть в новой вкладке",
  );
  await page.getByRole("menuitem", { name: "Удалить…" }).click();
  await expect(page.getByTestId("delete-dialog")).toContainText("Удалить «GitHub»?");
  await page.getByRole("button", { name: "Отмена" }).click();

  await main().click({ button: "right", position: { x: 700, y: 600 } });
  await page.getByRole("menuitem", { name: "Настройки" }).click();
  await settings().locator('[data-section="language"]').click();
  await settings().getByRole("tab", { name: "Автоматически (English)" }).click();
  await expect(settings().locator(".settings-title")).toHaveText("Settings");
});

test("New Tab title follows the interface language while Settings keeps its own", async () => {
  await expect.poll(() => page.title()).toBe("New Tab");

  await openSettings("language");
  await settings().getByRole("tab", { name: "Русский" }).click();
  await expect.poll(() => page.title()).toBe("Новая вкладка");
  await expect(win()).toHaveTitle("Tessera — Настройки");

  await settings().getByRole("tab", { name: "English", exact: true }).click();
  await expect.poll(() => page.title()).toBe("New Tab");
  await expect(win()).toHaveTitle("Tessera — Settings");

  await settings().getByRole("tab", { name: "Automatic (English)" }).click();
  await expect.poll(() => page.title()).toBe("New Tab");
  await expect(win()).toHaveTitle("Tessera — Settings");
});

test("Backup downloads config, wallpaper, and icons; Restore brings them back", async () => {
  // Custom icon + wallpaper + layout change to capture.
  await tile("GitHub").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Icon…" }).click();
  await page
    .getByTestId("icon-file-input")
    .setInputFiles({ name: "i.svg", mimeType: "image/svg+xml", buffer: SVG });
  await expect(page.getByTestId("icon-dialog").getByText("Using a custom image.")).toBeVisible();
  await page.keyboard.press("Escape");
  await openSettings("background");
  await settings()
    .getByTestId("wallpaper-input")
    .setInputFiles({ name: "wall.svg", mimeType: "image/svg+xml", buffer: SVG });
  await settings().locator('[data-section="layout"]').click();
  await slide("slider-maxColumns", 5);

  await settings().locator('[data-section="backup"]').click();
  const [download] = await Promise.all([
    win().waitForEvent("download"),
    settings().getByRole("button", { name: "Backup", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^tessera-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const backupPath = await download.path();
  const payload = JSON.parse(readFileSync(backupPath, "utf8"));
  expect(payload.app).toBe("tessera");
  expect(payload.config.layout.maxColumns).toBe(5);
  expect(payload.config.theme.backgroundFileName).toBe("wall.svg");
  expect(payload.backgroundDataUrl).toMatch(/^data:image\/svg\+xml;base64,/);
  expect(Object.keys(payload.customIcons)).toEqual(["1-1"]);

  // Diverge, then restore.
  await settings().locator('[data-section="layout"]').click();
  await slide("slider-maxColumns", 8);
  await settings().locator('[data-section="theme"]').click();
  await settings().getByRole("button", { name: "Reset background" }).click();
  await page.evaluate(
    (dbName) =>
      new Promise<void>((done) => {
        const req = indexedDB.open(dbName, 1);
        req.onsuccess = () => {
          const tx = req.result.transaction("kv", "readwrite");
          tx.objectStore("kv").clear();
          tx.oncomplete = () => done();
        };
      }),
    MOCK_DB_NAME,
  );

  await settings().locator('[data-section="backup"]').click();
  await settings().getByTestId("restore-input").setInputFiles(backupPath);
  await expect(settings().getByTestId("backup-status")).toHaveText("Backup restored");
  expect((await gridStyle()).columns).toBe(5);
  await expect(page.locator(".background-image")).toHaveCSS("background-image", /^url\("blob:/);
  await expect(tile("GitHub").locator(".tile-icon--custom")).toBeVisible();
});

/** Generates a real 4×4 PNG in the page and returns its bytes. */
async function realPng(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 4;
    canvas.height = 4;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 4, 4);
    return canvas.toDataURL("image/png").split(",")[1] as string;
  });
  return Buffer.from(base64, "base64");
}

async function seedAssets(page: Page, assets: Record<string, { type: string; base64: string }>) {
  await page.evaluate(
    async ({ dbName, items }) =>
      new Promise<void>((done, fail) => {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => req.result.createObjectStore("kv");
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction("kv", "readwrite");
          for (const [key, { type, base64 }] of Object.entries(items)) {
            const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            tx.objectStore("kv").put(new Blob([bytes], { type }), key);
          }
          tx.oncomplete = () => done();
          tx.onerror = () => fail(tx.error);
        };
      }),
    { dbName: MOCK_DB_NAME, items: assets },
  );
}

async function readAssets(page: Page, keys: string[]) {
  return page.evaluate(
    async ({ dbName, wanted }) => {
      const db = await new Promise<IDBDatabase>((done, fail) => {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => req.result.createObjectStore("kv");
        req.onerror = () => fail(req.error);
        req.onsuccess = () => done(req.result);
      });
      const tx = db.transaction("kv", "readonly");
      const store = tx.objectStore("kv");
      const values = await Promise.all(
        wanted.map(
          (key) =>
            new Promise<unknown>((done, fail) => {
              const get = store.get(key);
              get.onsuccess = () => done(get.result);
              get.onerror = () => fail(get.error);
            }),
        ),
      );
      const result: Record<string, { type: string; base64: string } | null> = {};
      for (const [i, value] of values.entries()) {
        const key = wanted[i] as string;
        if (!(value instanceof Blob)) {
          result[key] = null;
          continue;
        }
        const bytes = new Uint8Array(await value.arrayBuffer());
        let binary = "";
        for (const b of bytes) binary += String.fromCharCode(b);
        result[key] = { type: value.type, base64: btoa(binary) };
      }
      return result;
    },
    { dbName: MOCK_DB_NAME, wanted: keys },
  );
}

test("Restore rejects truncated PNG wallpaper and icon without touching current assets", async () => {
  const png = await realPng(page);
  const pngBase64 = png.toString("base64");
  const truncated = png.subarray(0, 24).toString("base64");
  const existing = {
    wallpaper: { type: "image/png", base64: pngBase64 },
    "icon:1-1": { type: "image/svg+xml", base64: SVG.toString("base64") },
  };
  await seedAssets(page, existing);
  await page.reload();
  await waitForTiles(page);
  await openSettings("backup");
  const input = settings().getByTestId("restore-input");
  const status = settings().getByTestId("backup-status");

  const truncatedWallpaper = Buffer.from(
    JSON.stringify({
      app: "tessera",
      exportedAt: "x",
      config: { layout: { maxColumns: 5 } },
      backgroundDataUrl: `data:image/png;base64,${truncated}`,
      customIcons: { "1-1": `data:image/png;base64,${pngBase64}` },
      customIconUrls: { "1-1": "https://github.com" },
    }),
  );
  await input.setInputFiles({
    name: "truncated-wallpaper.json",
    mimeType: "application/json",
    buffer: truncatedWallpaper,
  });
  await expect(status).toHaveText(
    "This file is not a Tessera backup (wallpaper: image data could not be decoded).",
  );
  expect((await gridStyle()).columns).toBe(8);
  expect(await readAssets(page, Object.keys(existing))).toEqual(existing);

  const truncatedIcon = Buffer.from(
    JSON.stringify({
      app: "tessera",
      exportedAt: "x",
      config: { layout: { maxColumns: 5 } },
      backgroundDataUrl: `data:image/png;base64,${pngBase64}`,
      customIcons: { "1-1": `data:image/png;base64,${truncated}` },
      customIconUrls: { "1-1": "https://github.com" },
    }),
  );
  await input.setInputFiles({
    name: "truncated-icon.json",
    mimeType: "application/json",
    buffer: truncatedIcon,
  });
  await expect(status).toHaveText(
    "This file is not a Tessera backup (customIcons.1-1: image data could not be decoded).",
  );
  expect((await gridStyle()).columns).toBe(8);
  expect(await readAssets(page, Object.keys(existing))).toEqual(existing);
});

test("Backup round-trips PNG icons and SVGs with MIME parameters", async () => {
  const png = await realPng(page);
  const pngBase64 = png.toString("base64");
  await tile("GitHub").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Icon…" }).click();
  await page
    .getByTestId("icon-file-input")
    .setInputFiles({ name: "icon.png", mimeType: "image/png", buffer: png });
  await expect(page.getByTestId("icon-dialog").getByText("Using a custom image.")).toBeVisible();
  await page.keyboard.press("Escape");

  await openSettings("background");
  await settings().getByTestId("wallpaper-input").setInputFiles({
    name: "charset.svg",
    mimeType: "image/svg+xml;charset=utf-8",
    buffer: SVG,
  });
  await expect(settings().getByTestId("wallpaper-name")).toHaveText("charset.svg");

  await settings().locator('[data-section="backup"]').click();
  const [download] = await Promise.all([
    win().waitForEvent("download"),
    settings().getByRole("button", { name: "Backup", exact: true }).click(),
  ]);
  const backupPath = await download.path();
  const payload = JSON.parse(readFileSync(backupPath, "utf8"));
  expect(payload.backgroundDataUrl).toMatch(/^data:image\/svg\+xml;base64,/);
  expect(payload.backgroundDataUrl).not.toContain("charset");
  expect(payload.customIcons["1-1"]).toMatch(/^data:image\/png;base64,/);
  expect(payload.customIcons["1-1"].split(",")[1]).toBe(pngBase64);

  await settings().locator('[data-section="theme"]').click();
  await settings().getByRole("button", { name: "Reset background" }).click();
  await page.evaluate(
    (dbName) =>
      new Promise<void>((done) => {
        const req = indexedDB.open(dbName, 1);
        req.onsuccess = () => {
          const tx = req.result.transaction("kv", "readwrite");
          tx.objectStore("kv").clear();
          tx.oncomplete = () => done();
        };
      }),
    MOCK_DB_NAME,
  );

  await settings().locator('[data-section="backup"]').click();
  await settings().getByTestId("restore-input").setInputFiles(backupPath);
  await expect(settings().getByTestId("backup-status")).toHaveText("Backup restored");
  await expect(page.locator(".background-image")).toHaveCSS("background-image", /^url\("blob:/);
  await expect(tile("GitHub").locator(".tile-icon--custom")).toBeVisible();
  expect(await readAssets(page, ["wallpaper", "icon:1-1"])).toEqual({
    wallpaper: { type: "image/svg+xml", base64: SVG.toString("base64") },
    "icon:1-1": { type: "image/png", base64: pngBase64 },
  });
});

test("Backup and Restore share a busy lock and ignore overlapping actions", async () => {
  await openSettings("background");
  await settings()
    .getByTestId("wallpaper-input")
    .setInputFiles({ name: "wall.svg", mimeType: "image/svg+xml", buffer: SVG });
  await settings().locator('[data-section="backup"]').click();
  const backupButton = settings().getByRole("button", { name: "Backup", exact: true });
  const restoreButton = settings().getByRole("button", { name: "Restore", exact: true });

  await win().evaluate(() => {
    const original = Blob.prototype.arrayBuffer;
    const state = window as Window & {
      __backupEncodeCalls?: number;
      __backupRelease?: () => void;
    };
    state.__backupEncodeCalls = 0;
    Blob.prototype.arrayBuffer = function (this: Blob) {
      state.__backupEncodeCalls = (state.__backupEncodeCalls ?? 0) + 1;
      return new Promise<ArrayBuffer>((resolve, reject) => {
        state.__backupRelease = () => {
          void original.call(this).then(resolve, reject);
        };
      });
    };
  });

  // Rapid double-click synchronously enters the busy guard before the first export finishes.
  await backupButton.evaluate((el) => {
    (el as HTMLButtonElement).click();
    (el as HTMLButtonElement).click();
  });
  await expect
    .poll(() =>
      win().evaluate(
        () => (window as Window & { __backupRelease?: () => void }).__backupRelease !== undefined,
      ),
    )
    .toBe(true);
  await expect(backupButton).toBeDisabled();
  await expect(restoreButton).toBeDisabled();

  // Extra clicks and a restore file while busy must be ignored.
  await backupButton.dispatchEvent("click");
  await restoreButton.dispatchEvent("click");
  await settings()
    .getByTestId("restore-input")
    .setInputFiles({
      name: "broken.json",
      mimeType: "application/json",
      buffer: Buffer.from("{ nope"),
    });
  expect(
    await win().evaluate(
      () => (window as Window & { __backupEncodeCalls?: number }).__backupEncodeCalls,
    ),
  ).toBe(1);
  await expect(settings().getByTestId("backup-status")).toHaveCount(0);

  let downloads = 0;
  win().on("download", () => downloads++);
  const downloadPromise = win().waitForEvent("download");
  await win().evaluate(() => {
    (window as Window & { __backupRelease?: () => void }).__backupRelease?.();
  });
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^tessera-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(settings().getByTestId("backup-status")).toHaveText("Backup downloaded");
  expect(
    await win().evaluate(
      () => (window as Window & { __backupEncodeCalls?: number }).__backupEncodeCalls,
    ),
  ).toBe(1);
  expect(downloads).toBe(1);
  await expect(backupButton).toBeEnabled();
  await expect(restoreButton).toBeEnabled();
});

test("Backup export failure shows a localized error, downloads nothing, and retry succeeds", async () => {
  await openSettings("background");
  await settings()
    .getByTestId("wallpaper-input")
    .setInputFiles({ name: "wall.svg", mimeType: "image/svg+xml", buffer: SVG });
  await settings().locator('[data-section="backup"]').click();
  const backupButton = settings().getByRole("button", { name: "Backup", exact: true });
  const restoreButton = settings().getByRole("button", { name: "Restore", exact: true });

  let downloads = 0;
  win().on("download", () => downloads++);
  await win().evaluate(() => {
    const original = Blob.prototype.arrayBuffer;
    const state = window as Window & { __backupOriginalArrayBuffer?: typeof original };
    state.__backupOriginalArrayBuffer = original;
    Blob.prototype.arrayBuffer = () => Promise.reject(new Error("disk read failed"));
  });

  await backupButton.click();
  const status = settings().getByTestId("backup-status");
  await expect(status).toHaveAttribute("role", "alert");
  await expect(status).toHaveText("Could not create the backup (disk read failed).");
  expect(downloads).toBe(0);
  await expect(backupButton).toBeEnabled();
  await expect(restoreButton).toBeEnabled();

  await win().evaluate(() => {
    const state = window as Window & {
      __backupOriginalArrayBuffer?: typeof Blob.prototype.arrayBuffer;
    };
    if (state.__backupOriginalArrayBuffer) {
      Blob.prototype.arrayBuffer = state.__backupOriginalArrayBuffer;
    }
  });
  const downloadPromise = win().waitForEvent("download");
  await backupButton.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^tessera-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const payload = JSON.parse(readFileSync(await download.path(), "utf8"));
  expect(payload.app).toBe("tessera");
  expect(payload.backgroundDataUrl).toMatch(/^data:image\/svg\+xml;base64,/);
  await expect(status).toHaveAttribute("role", "status");
  await expect(status).toHaveText("Backup downloaded");
  expect(downloads).toBe(1);
});

test("Restore rejects broken files with a readable error", async () => {
  await openSettings("backup");
  const input = settings().getByTestId("restore-input");
  await input.setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{ nope"),
  });
  await expect(settings().getByTestId("backup-status")).toHaveText("This file is not valid JSON.");
  await input.setInputFiles({
    name: "other.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ app: "tessera", exportedAt: "x", config: { layout: { maxColumns: 99 } } }),
    ),
  });
  await expect(settings().getByTestId("backup-status")).toContainText(
    "This file is not a Tessera backup (config.layout.maxColumns:",
  );
  expect((await gridStyle()).columns).toBe(8);
});

const OLD_WALLPAPER = [...LIGHT_SVG];
const OLD_GITHUB_ICON = [...SVG];
const OLD_STALE_ICON = [...BLUE_SVG];
const NEW_WALLPAPER = [...BLUE_SVG];
const NEW_GITHUB_ICON = [...LIGHT_SVG];
const NEW_WIKI_ICON = [...SVG];
const FAVICON_SENTINEL = { v: 1, color: "#123456", hasFavicon: true };
const KV_TEST_KEYS = ["wallpaper", "icon:1-1", "icon:1-2", "icon:old", "favicon:sentinel.test"];
const backupPayload = {
  app: "tessera",
  exportedAt: "2026-12-15T00:00:00.000Z",
  config: { layout: { maxColumns: 4 } },
  backgroundDataUrl: `data:image/svg+xml;base64,${Buffer.from(NEW_WALLPAPER).toString("base64")}`,
  customIcons: {
    "1-1": `data:image/svg+xml;base64,${Buffer.from(NEW_GITHUB_ICON).toString("base64")}`,
    "1-2": `data:image/svg+xml;base64,${Buffer.from(NEW_WIKI_ICON).toString("base64")}`,
  },
  customIconUrls: {
    "1-1": "https://github.com",
    "1-2": "https://www.wikipedia.org",
  },
};
const oldKvSnapshot = {
  wallpaper: { type: "image/svg+xml", bytes: OLD_WALLPAPER },
  "icon:1-1": { type: "image/svg+xml", bytes: OLD_GITHUB_ICON },
  "icon:old": { type: "image/svg+xml", bytes: OLD_STALE_ICON },
  "favicon:sentinel.test": FAVICON_SENTINEL,
};
const newKvSnapshot = {
  wallpaper: { type: "image/svg+xml", bytes: NEW_WALLPAPER },
  "icon:1-1": { type: "image/svg+xml", bytes: NEW_GITHUB_ICON },
  "icon:1-2": { type: "image/svg+xml", bytes: NEW_WIKI_ICON },
  "favicon:sentinel.test": FAVICON_SENTINEL,
};

/** Sets maxColumns to 6, seeds old assets, and opens Settings → Backup. */
async function prepareRestoreTest() {
  await openSettings("layout");
  await slide("slider-maxColumns", 6);
  await expect.poll(async () => (await gridStyle()).columns).toBe(6);
  await seedKv(page, [
    { key: "wallpaper", bytes: OLD_WALLPAPER },
    { key: "icon:1-1", bytes: OLD_GITHUB_ICON },
    { key: "icon:old", bytes: OLD_STALE_ICON },
    { key: "favicon:sentinel.test", value: FAVICON_SENTINEL },
  ]);
  await settings().locator('[data-section="backup"]').click();
}

function uploadRestoreFile() {
  return settings()
    .getByTestId("restore-input")
    .setInputFiles({
      name: "backup.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(backupPayload)),
    });
}

test("Restore aborts atomically when writing the second icon fails", async () => {
  await prepareRestoreTest();
  await win().evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    let iconWrites = 0;
    IDBObjectStore.prototype.put = function (...args) {
      if (typeof args[1] === "string" && args[1].startsWith("icon:")) {
        iconWrites += 1;
        if (iconWrites === 2) throw new Error("second icon write failed");
      }
      return originalPut.apply(this, args);
    };
  });
  await uploadRestoreFile();
  const status = settings().getByTestId("backup-status");
  await expect(status).toHaveAttribute("role", "alert");
  await expect(status).toContainText("second icon write failed");
  expect(await kvSnapshot(page, KV_TEST_KEYS)).toEqual(oldKvSnapshot);
  expect((await gridStyle()).columns).toBe(6);

  await page.reload();
  await waitForTiles(page);
  await expect.poll(async () => (await gridStyle()).columns).toBe(6);
  await win().reload();
  await expect(settings()).toBeVisible();
  await settings().locator('[data-section="layout"]').click();
  await expect(win().getByTestId("slider-maxColumns").getByRole("slider")).toHaveAttribute(
    "aria-valuenow",
    "6",
  );
});

test("Restore keeps old images when config save fails, reports rollback failure, then succeeds later", async () => {
  await prepareRestoreTest();
  const status = settings().getByTestId("backup-status");

  // Config save rejects, image rollback succeeds.
  await win().evaluate(() => {
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "tessera:config") throw new Error("config storage failed");
      return originalSetItem.call(this, key, value);
    };
  });
  await uploadRestoreFile();
  await expect(status).toHaveAttribute("role", "alert");
  await expect(status).toContainText("config storage failed");
  await expect(status).toContainText("previous wallpaper and icons were kept");
  await expect(status).not.toContainText("could not be recovered");
  expect(await kvSnapshot(page, KV_TEST_KEYS)).toEqual(oldKvSnapshot);
  expect((await gridStyle()).columns).toBe(6);
  await settings().locator('[data-section="layout"]').click();
  await expect(win().getByTestId("slider-maxColumns").getByRole("slider")).toHaveAttribute(
    "aria-valuenow",
    "6",
  );
  await page.reload();
  await waitForTiles(page);
  await expect.poll(async () => (await gridStyle()).columns).toBe(6);
  await win().reload();
  await expect(settings()).toBeVisible();
  await expect(win().getByTestId("slider-maxColumns").getByRole("slider")).toHaveAttribute(
    "aria-valuenow",
    "6",
  );

  // Config save rejects and the snapshot rollback write fails too.
  await settings().locator('[data-section="backup"]').click();
  await win().evaluate(() => {
    const flags = window as typeof window & { __failNextIdbPut?: boolean };
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "tessera:config") {
        flags.__failNextIdbPut = true;
        throw new Error("config storage failed");
      }
      return originalSetItem.call(this, key, value);
    };
    const originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (flags.__failNextIdbPut) throw new Error("rollback write failed");
      return originalPut.apply(this, args);
    };
  });
  await uploadRestoreFile();
  await expect(status).toContainText("could not be recovered");
  await expect(status).toContainText("config storage failed");
  await expect(status).toContainText("rollback write failed");
  expect(await kvSnapshot(page, KV_TEST_KEYS)).toEqual(newKvSnapshot);
  expect((await gridStyle()).columns).toBe(6);

  // After clearing the injected failures, a valid restore updates both pages.
  await win().reload();
  await expect(settings()).toBeVisible();
  await settings().locator('[data-section="backup"]').click();
  await uploadRestoreFile();
  await expect(status).toHaveText("Backup restored");
  await expect.poll(async () => (await gridStyle()).columns).toBe(4);
  await expect(tile("GitHub").locator(".tile-icon--custom")).toBeVisible();
  await expect(tile("Wikipedia").locator(".tile-icon--custom")).toBeVisible();
  await settings().locator('[data-section="layout"]').click();
  await expect(win().getByTestId("slider-maxColumns").getByRole("slider")).toHaveAttribute(
    "aria-valuenow",
    "4",
  );
  expect(await kvSnapshot(page, KV_TEST_KEYS)).toEqual(newKvSnapshot);
  await page.reload();
  await waitForTiles(page);
  await expect.poll(async () => (await gridStyle()).columns).toBe(4);
});

test("toolbar popup bookmarks the active tab into the chosen folder and opens settings", async () => {
  await context.route("https://tessera.test/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Tessera test article</title><h1>Article</h1>",
    }),
  );
  for (const p of context.pages()) if (p !== page) await p.close();
  await page.goto("https://tessera.test/article");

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
  await expect(popup.getByRole("button", { name: "Bookmark current tab" })).toBeVisible();
  // A setting changed elsewhere while the popup is open must survive its save.
  await serviceWorker.evaluate(() =>
    chrome.storage.local.set({ config: { layout: { maxColumns: 5 } } }),
  );
  await popup.getByRole("button", { name: "Bookmark current tab" }).click();
  const form = popup.getByTestId("popup-form");
  await expect(form.getByLabel("Name")).toHaveValue("Tessera test article");
  // "2" is Chrome's "Other bookmarks" root; its title depends on the browser build.
  await form.getByTestId("popup-folder").click();
  const otherOption = popup.locator('[role="option"][data-folder-id="2"]');
  const otherTitle = (await otherOption.textContent())?.trim();
  await otherOption.click();
  await expect(form.getByTestId("popup-folder")).toContainText(otherTitle ?? "");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(popup.getByRole("status")).toHaveText(`Saved to “${otherTitle}”`);

  const saved = await serviceWorker.evaluate(async () => {
    const [node] = await chrome.bookmarks.search({ url: "https://tessera.test/article" });
    const parent = node?.parentId ? (await chrome.bookmarks.get(node.parentId))[0] : undefined;
    const { config } = await chrome.storage.local.get("config");
    return {
      title: node?.title,
      parent: parent?.title,
      popupFolder: (config as { popup: { folderId: string } }).popup.folderId,
      maxColumns: (config as { layout: { maxColumns: number } }).layout.maxColumns,
    };
  });
  expect(saved.title).toBe("Tessera test article");
  expect(saved.parent).toBe(otherTitle);
  expect(saved.popupFolder).toBe("2");
  expect(saved.maxColumns).toBe(5);

  // Settings open in their own window (the real chrome.windows path), only once even when
  // two requests are fired in the same task before the first lookup can finish.
  const opened = context.waitForEvent("page");
  await popup.getByRole("button", { name: "Settings" }).evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  const settingsWindow = await opened;
  await settingsWindow.waitForURL(/settings\.html/);
  await expect(settingsWindow.getByTestId("settings")).toBeVisible();
  const settingsWindows = () =>
    serviceWorker.evaluate(async () => {
      const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"] });
      return contexts.filter((c) => c.documentUrl?.includes("/settings.html")).length;
    });
  expect(await settingsWindows()).toBe(1);
  // Asking again focuses the open window and switches its section instead of opening another.
  await serviceWorker.evaluate(() =>
    chrome.windows.create({ url: chrome.runtime.getURL("newtab.html"), type: "normal" }),
  );
  const newtab =
    context.pages().find((p) => p.url().includes("newtab.html")) ??
    (await context.waitForEvent("page"));
  await waitForTiles(newtab);
  await newtab.getByTestId("main").click({ button: "right", position: { x: 700, y: 600 } });
  await newtab.getByRole("menuitem", { name: "Settings" }).click();
  await expect(settingsWindow.getByTestId("settings-layout")).toBeVisible();
  expect(await settingsWindows()).toBe(1);
});

async function putKvBlob(page: Page, dbName: string, key: string, bytes: number[]) {
  await page.evaluate(
    ({ dbName, key, bytes }) =>
      new Promise<void>((done, fail) => {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => req.result.createObjectStore("kv");
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("kv", "readwrite");
          tx.objectStore("kv").put(
            new Blob([new Uint8Array(bytes)], { type: "image/svg+xml" }),
            key,
          );
          tx.oncomplete = () => {
            db.close();
            done();
          };
          tx.onerror = () => fail(tx.error);
        };
      }),
    { dbName, key, bytes },
  );
}

async function readKvBytes(page: Page, dbName: string, key: string): Promise<number[] | null> {
  return page.evaluate(
    ({ dbName, key }) =>
      new Promise<number[] | null>((done, fail) => {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => req.result.createObjectStore("kv");
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction("kv", "readonly").objectStore("kv").get(key);
          get.onerror = () => fail(get.error);
          get.onsuccess = () => {
            const value: unknown = get.result;
            db.close();
            if (!(value instanceof Blob)) {
              done(null);
              return;
            }
            void value.arrayBuffer().then(
              (buffer) => done([...new Uint8Array(buffer)]),
              (error) => fail(error),
            );
          };
        };
      }),
    { dbName, key },
  );
}

async function recordBroadcasts(page: Page, channels: string[]) {
  await page.evaluate((names) => {
    const log: { channel: string; type: string }[] = [];
    const target = window as typeof window & { __tesseraBroadcasts?: typeof log };
    target.__tesseraBroadcasts = log;
    for (const name of names) {
      const channel = new BroadcastChannel(name);
      channel.onmessage = (event: MessageEvent<{ type?: string }>) => {
        log.push({ channel: name, type: event.data?.type ?? "" });
      };
    }
  }, channels);
}

async function broadcastTypes(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const target = window as typeof window & {
      __tesseraBroadcasts?: { channel: string; type: string }[];
    };
    return (target.__tesseraBroadcasts ?? []).map((entry) => entry.type);
  });
}

test("mock mode isolates IndexedDB, broadcasts, and backdrop tone cache from real data", async () => {
  const origin = `chrome-extension://${extensionId}`;
  const mockPage2 = await context.newPage();
  await mockPage2.goto(`${origin}/newtab.html?mock=1`);
  await waitForTiles(mockPage2);

  const MOCK_ICON = [...SVG];
  const REAL_ICON = [...BLUE_SVG];

  // Distinct mock images: generated wallpaper and a custom icon in the mock namespace.
  await seedWallpaper(page);
  await putKvBlob(page, MOCK_DB_NAME, "icon:1-1", MOCK_ICON);
  await setMockConfig(page, {
    theme: { backgroundSource: "file", backgroundFileName: "mock-wallpaper.png" },
  });
  await mockPage2.reload();
  await waitForTiles(mockPage2);
  for (const mockPage of [page, mockPage2]) {
    await expect(mockPage.locator(".background-image")).toHaveCSS(
      "background-image",
      /^url\("blob:/,
    );
  }
  const mockWallpaperBefore = await readKvBytes(page, MOCK_DB_NAME, "wallpaper");
  expect(mockWallpaperBefore).not.toBeNull();

  // Distinct real image uploaded through the real settings page, plus a same-key real icon.
  const realPage = await context.newPage();
  await realPage.goto(`${origin}/newtab.html`);
  await realPage.waitForSelector('[data-testid="main"]');
  await recordBroadcasts(realPage, ["tessera"]);
  await recordBroadcasts(page, ["tessera:mock"]);
  await recordBroadcasts(mockPage2, ["tessera:mock"]);

  const realSettings = await context.newPage();
  await realSettings.goto(`${origin}/settings.html`);
  await realSettings.waitForSelector('[data-testid="settings-layout"]');
  await realSettings.locator('[data-section="background"]').click();
  const realSvg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#ff5533"/></svg>',
  );
  await realSettings.getByTestId("wallpaper-input").setInputFiles({
    name: "real-wallpaper.svg",
    mimeType: "image/svg+xml",
    buffer: realSvg,
  });
  await expect(realPage.locator(".background-image")).toHaveCSS("background-image", /^url\("blob:/);
  const realWallpaper = await readKvBytes(realPage, REAL_DB_NAME, "wallpaper");
  expect(realWallpaper).toEqual([...realSvg]);
  expect(realWallpaper).not.toEqual(mockWallpaperBefore);
  await putKvBlob(realPage, REAL_DB_NAME, "icon:1-1", REAL_ICON);
  expect(await readKvBytes(realPage, REAL_DB_NAME, "icon:1-1")).toEqual(REAL_ICON);
  expect(await readKvBytes(page, MOCK_DB_NAME, "icon:1-1")).toEqual(MOCK_ICON);

  // Real-mode broadcast stays on the real channel; mock pages listen to the mock channel.
  await expect.poll(() => broadcastTypes(realPage)).toEqual(["wallpaper-changed"]);
  expect(await broadcastTypes(page)).toEqual([]);
  expect(await broadcastTypes(mockPage2)).toEqual([]);
  expect(await readKvBytes(page, MOCK_DB_NAME, "wallpaper")).toEqual(mockWallpaperBefore);

  // Backdrop tone caches stay separate in localStorage.
  await expect
    .poll(() => realPage.evaluate(() => localStorage.getItem("tessera:backdrop-tone")))
    .not.toBeNull();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("tessera:backdrop-tone:mock")))
    .not.toBeNull();
  const realBackdropTone = await realPage.evaluate(() =>
    localStorage.getItem("tessera:backdrop-tone"),
  );
  await realSettings.close();

  // Restoring an empty backup in mock mode must only clear mock assets.
  const mockSettings = await context.newPage();
  await mockSettings.goto(`${origin}/settings.html?mock=1`);
  await mockSettings.waitForSelector('[data-testid="settings-layout"]');
  await mockSettings.locator('[data-section="backup"]').click();
  await mockSettings.getByTestId("restore-input").setInputFiles({
    name: "empty.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ app: "tessera", exportedAt: "2026-12-15T00:00:00.000Z", config: {} }),
    ),
  });
  await expect(mockSettings.getByTestId("backup-status")).toHaveText("Backup restored");

  expect(await readKvBytes(page, MOCK_DB_NAME, "wallpaper")).toBeNull();
  expect(await readKvBytes(page, MOCK_DB_NAME, "icon:1-1")).toBeNull();
  expect(await readKvBytes(realPage, REAL_DB_NAME, "wallpaper")).toEqual(realWallpaper);
  expect(await readKvBytes(realPage, REAL_DB_NAME, "icon:1-1")).toEqual(REAL_ICON);

  // Mock broadcasts reach both mock pages and never the real page.
  for (const mockPage of [page, mockPage2]) {
    await expect
      .poll(async () => (await broadcastTypes(mockPage)).sort())
      .toEqual(["custom-icons-changed", "wallpaper-changed"]);
    await expect(mockPage.locator(".background-image")).toHaveAttribute("data-source", "theme");
  }
  expect(await broadcastTypes(realPage)).toEqual(["wallpaper-changed"]);

  // A new mock wallpaper updates both mock pages live and leaves real data alone.
  await mockSettings.locator('[data-section="background"]').click();
  const mockSvg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#33cc55"/></svg>',
  );
  await mockSettings.getByTestId("wallpaper-input").setInputFiles({
    name: "mock-new.svg",
    mimeType: "image/svg+xml",
    buffer: mockSvg,
  });
  await expect(mockSettings.getByTestId("wallpaper-name")).toHaveText("mock-new.svg");
  for (const mockPage of [page, mockPage2]) {
    await expect(mockPage.locator(".background-image")).toHaveCSS(
      "background-image",
      /^url\("blob:/,
    );
  }
  for (const mockPage of [page, mockPage2]) {
    await expect
      .poll(async () => (await broadcastTypes(mockPage)).length)
      .toBeGreaterThanOrEqual(3);
  }
  expect(await broadcastTypes(realPage)).toEqual(["wallpaper-changed"]);
  expect(await readKvBytes(page, MOCK_DB_NAME, "wallpaper")).toEqual([...mockSvg]);
  expect(await readKvBytes(realPage, REAL_DB_NAME, "wallpaper")).toEqual(realWallpaper);
  expect(await readKvBytes(realPage, REAL_DB_NAME, "icon:1-1")).toEqual(REAL_ICON);
  expect(await realPage.evaluate(() => localStorage.getItem("tessera:backdrop-tone"))).toBe(
    realBackdropTone,
  );

  // After reloads, real assets are still untouched and both mock pages keep the mock wallpaper.
  await realPage.reload();
  await realPage.waitForSelector('[data-testid="main"]');
  expect(await readKvBytes(realPage, REAL_DB_NAME, "wallpaper")).toEqual(realWallpaper);
  expect(await readKvBytes(realPage, REAL_DB_NAME, "icon:1-1")).toEqual(REAL_ICON);
  for (const mockPage of [page, mockPage2]) {
    await mockPage.reload();
    await waitForTiles(mockPage);
    await expect(mockPage.locator(".background-image")).toHaveCSS(
      "background-image",
      /^url\("blob:/,
    );
  }
  expect(await readKvBytes(page, MOCK_DB_NAME, "wallpaper")).toEqual([...mockSvg]);
  expect(await readKvBytes(realPage, REAL_DB_NAME, "wallpaper")).toEqual(realWallpaper);
  await mockSettings.close();
});

test("popup double-submit creates one bookmark and warns when saving the folder fails", async () => {
  const url = "https://tessera.test/double-submit";
  await context.route(url, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Double submit article</title><h1>Article</h1>",
    }),
  );
  for (const p of context.pages()) if (p !== page) await p.close();
  await page.goto(url);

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
  await popup.getByRole("button", { name: "Bookmark current tab" }).click();
  const form = popup.getByTestId("popup-form");
  await expect(form.getByLabel("Name")).toHaveValue("Double submit article");

  await popup.evaluate(() => {
    const originalCreate = chrome.bookmarks.create.bind(chrome.bookmarks);
    chrome.bookmarks.create = ((input: Parameters<typeof chrome.bookmarks.create>[0]) =>
      new Promise<chrome.bookmarks.BookmarkTreeNode>((resolve, reject) => {
        setTimeout(() => void originalCreate(input).then(resolve, reject), 200);
      })) as typeof chrome.bookmarks.create;
    chrome.storage.local.set = (() =>
      Promise.reject(
        new Error("storage unavailable"),
      )) as unknown as typeof chrome.storage.local.set;
  });
  await form.evaluate((el) => {
    const formEl = el as HTMLFormElement;
    formEl.requestSubmit();
    formEl.requestSubmit();
  });

  await expect(popup.getByRole("status")).toContainText("Saved to");
  await expect(popup.getByRole("alert")).toHaveText(
    "Bookmark saved, but the folder preference could not be stored.",
  );
  const count = await serviceWorker.evaluate(
    async (target) => (await chrome.bookmarks.search({ url: target })).length,
    url,
  );
  expect(count).toBe(1);
});

test("popup keeps the form usable after bookmark creation fails", async () => {
  const url = "https://tessera.test/retry";
  await context.route(url, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Retry article</title><h1>Article</h1>",
    }),
  );
  for (const p of context.pages()) if (p !== page) await p.close();
  await page.goto(url);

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
  await popup.getByRole("button", { name: "Bookmark current tab" }).click();
  const form = popup.getByTestId("popup-form");
  await expect(form.getByLabel("Name")).toHaveValue("Retry article");

  await popup.evaluate(() => {
    const originalCreate = chrome.bookmarks.create.bind(chrome.bookmarks);
    let failed = false;
    chrome.bookmarks.create = ((input: Parameters<typeof chrome.bookmarks.create>[0]) => {
      if (!failed) {
        failed = true;
        return Promise.reject(new Error("Can't modify the root bookmark folder"));
      }
      return originalCreate(input);
    }) as typeof chrome.bookmarks.create;
  });

  await form.getByRole("button", { name: "Save" }).click();
  await expect(popup.getByRole("alert")).toHaveText(
    "This folder is managed by the browser and can't be changed.",
  );
  await expect(form).toBeVisible();
  await expect(form.getByLabel("Name")).toHaveValue("Retry article");
  await expect(form.getByRole("button", { name: "Save" })).toBeEnabled();
  const count = () =>
    serviceWorker.evaluate(async (u) => (await chrome.bookmarks.search({ url: u })).length, url);
  expect(await count()).toBe(0);

  await form.getByRole("button", { name: "Save" }).click();
  await expect(popup.getByRole("status")).toContainText("Saved to");
  await expect(popup.getByRole("alert")).toHaveCount(0);
  expect(await count()).toBe(1);
});

async function openMockPopup(
  options: { config?: unknown; fail?: { getTree?: number; getActive?: number } } = {},
) {
  const popup = await context.newPage();
  await popup.addInitScript((initial) => {
    if (location.protocol !== "chrome-extension:") return;
    if (initial.config !== undefined) {
      localStorage.setItem("tessera:config", JSON.stringify(initial.config));
    }
    if (initial.fail) window.__tesseraFailNext = initial.fail;
  }, options);
  await popup.goto(`chrome-extension://${extensionId}/popup.html?mock=1`);
  await expect(popup.getByRole("button", { name: "Bookmark current tab" })).toBeVisible();
  return popup;
}

test("popup retries folder loading without losing a typed title and falls back to a valid folder", async () => {
  const popup = await openMockPopup({
    config: { popup: { folderId: "missing-folder" } },
    fail: { getTree: 1 },
  });
  const foldersError = "Couldn't load folders. Please try again.";
  await expect(popup.getByRole("alert")).toHaveText(foldersError);

  await popup.getByRole("button", { name: "Bookmark current tab" }).click();
  const form = popup.getByTestId("popup-form");
  await expect(form.getByLabel("Name")).toHaveValue("Example Domain");
  await expect(popup.getByRole("alert")).toHaveText(foldersError);
  await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();

  await form.getByLabel("Name").fill("My saved page");
  await popup.getByRole("button", { name: "Retry" }).click();
  await expect(popup.getByRole("alert")).toHaveCount(0);
  await expect(form.getByTestId("popup-folder")).toContainText("Bookmarks Bar");
  await expect(form.getByLabel("Name")).toHaveValue("My saved page");

  await form.getByRole("button", { name: "Save" }).click();
  await expect(popup.getByRole("status")).toHaveText("Saved to “Bookmarks Bar”");
  const created = await popup.evaluate(() => window.__tesseraCreatedBookmarks ?? []);
  expect(created).toHaveLength(1);
  expect(created[0]).toMatchObject({
    parentId: "1",
    title: "My saved page",
    url: "https://example.com/",
  });
});

test("popup handles a failed active-tab lookup and keeps menu actions usable", async () => {
  const popup = await openMockPopup({ fail: { getActive: 1 } });
  const pageErrors: string[] = [];
  popup.on("pageerror", (error) => pageErrors.push(error.message));

  await popup.getByRole("button", { name: "Bookmark current tab" }).click();
  await expect(popup.getByRole("alert")).toHaveText(
    "Couldn't read the current tab. Please try again.",
  );
  await expect(popup.getByTestId("popup-form")).toHaveCount(0);

  await popup.getByRole("button", { name: "Open New Tab" }).click();
  await expect
    .poll(() => popup.evaluate(() => window.__tesseraOpenedTabs ?? []))
    .toEqual([{ url: "newtab.html", target: "extension" }]);

  await popup.getByRole("button", { name: "Bookmark current tab" }).click();
  await expect(popup.getByTestId("popup-form").getByLabel("Name")).toHaveValue("Example Domain");
  expect(pageErrors).toEqual([]);
});
