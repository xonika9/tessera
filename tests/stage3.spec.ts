import { readFileSync } from "node:fs";
import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  test,
  type Worker,
} from "@playwright/test";
import { launchExtension, tileByLabel, waitForTiles } from "./helpers";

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

const LIGHT_SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#fafafa"/></svg>',
);

const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#4caf50"/></svg>',
);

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
      (mode) =>
        new Promise<unknown>((done) => {
          const req = indexedDB.open("tessera", 1);
          req.onsuccess = () => {
            const store = req.result.transaction("kv", "readwrite").objectStore("kv");
            const op =
              mode === "put"
                ? store.put({ v: 0 }, "favicon:sentinel.test")
                : store.get("favicon:sentinel.test");
            op.onsuccess = () => done(op.result ?? null);
          };
        }),
      action,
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
    () =>
      new Promise<void>((done) => {
        const req = indexedDB.open("tessera", 1);
        req.onsuccess = () => {
          const tx = req.result.transaction("kv", "readwrite");
          tx.objectStore("kv").clear();
          tx.oncomplete = () => done();
        };
      }),
  );

  await settings().locator('[data-section="backup"]').click();
  await settings().getByTestId("restore-input").setInputFiles(backupPath);
  await expect(settings().getByTestId("backup-status")).toHaveText("Backup restored");
  expect((await gridStyle()).columns).toBe(5);
  await expect(page.locator(".background-image")).toHaveCSS("background-image", /^url\("blob:/);
  await expect(tile("GitHub").locator(".tile-icon--custom")).toBeVisible();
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

  // Settings open in their own window (the real chrome.windows path), only once.
  const opened = context.waitForEvent("page");
  await popup.getByRole("button", { name: "Settings" }).click();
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
