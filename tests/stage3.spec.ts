import { readFileSync } from "node:fs";
import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  test,
  type Worker,
} from "@playwright/test";
import { launchExtension, waitForTiles } from "./helpers";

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
  await context.close();
});

const settings = () => page.getByTestId("settings");
const main = () => page.getByTestId("main");
const tile = (name: string) =>
  main().locator('[data-testid="bookmark-tile"]', {
    has: page.locator(".tile-label", { hasText: new RegExp(`^${name}$`) }),
  });

async function openSettings(section?: string) {
  await main().click({ button: "right", position: { x: 700, y: 600 } });
  await page.getByRole("menuitem", { name: "Settings" }).click();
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

/** Picks an option of a shadcn `Select` (the popup lives in a portal outside the dialog). */
async function choose(trigger: Locator, option: string | RegExp) {
  await trigger.click();
  await page.getByRole("option", { name: option }).click();
}

/** Moves a shadcn `Slider` to `value` with the keyboard (Home, then ArrowRight steps). */
async function slide(testId: string, value: number) {
  const thumb = page.getByTestId(testId).getByRole("slider");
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

test("opens every settings section and closes with Escape, the close button, and the backdrop", async () => {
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
    await expect(page.getByTestId(`settings-${section}`)).toBeVisible();
    await expect(settings().locator("[data-section][aria-current]")).toHaveAttribute(
      "data-section",
      section,
    );
  }
  await page.keyboard.press("Escape");
  await expect(settings()).toHaveCount(0);
  await expect(main()).toHaveAttribute("data-folder-id", "1");

  await openSettings();
  await settings().getByRole("button", { name: "Close settings" }).click();
  await expect(settings()).toHaveCount(0);

  await page.evaluate(() => {
    window.location.hash = "settings=backup";
  });
  await expect(page.getByTestId("settings-backup")).toBeVisible();
  await page.mouse.click(5, 450);
  await expect(settings()).toHaveCount(0);
});

test("Layout sliders update the grid live and persist", async () => {
  await openSettings("layout");
  await slide("slider-maxColumns", 5);
  await slide("slider-columnGap", 20);
  await slide("slider-rowGap", 40);
  await expect(settings().getByText("20 px")).toBeVisible();
  expect(await gridStyle()).toEqual({ columns: 5, columnGap: "20px", rowGap: "40px" });

  await page.reload();
  await waitForTiles(page);
  expect(await gridStyle()).toEqual({ columns: 5, columnGap: "20px", rowGap: "40px" });
});

test("Icons size, folder preview mode, and clear cache", async () => {
  await openSettings("icons");
  await settings().getByRole("tab", { name: "Large" }).click();
  await expect(settings().getByRole("tab", { name: "Large" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect((await tile("GitHub").locator(".tile-icon").boundingBox())?.width).toBe(96);
  await settings().getByRole("tab", { name: "Grid 2x2" }).click();
  await expect(tile("Development").locator(".folder-preview--2x2 .mini-cell")).toHaveCount(4);
  await settings().getByRole("switch", { name: "Preview folder contents" }).click();
  await expect(settings().getByRole("switch", { name: "Preview folder contents" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await expect(tile("Development").locator(".folder-plain")).toBeVisible();
  await expect(settings().getByRole("tab", { name: "Grid 3x3" })).toBeDisabled();
  await settings().getByRole("button", { name: "Clear cache" }).click();
  await expect(settings().getByText("Cache cleared")).toBeVisible();
  const cached = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        const req = indexedDB.open("tessera", 1);
        req.onsuccess = () => {
          const range = IDBKeyRange.bound("favicon:", "favicon:￿");
          const count = req.result.transaction("kv").objectStore("kv").count(range);
          count.onsuccess = () => done(count.result);
        };
      }),
  );
  expect(cached).toBe(0);
});

test("Dock settings: hide, change folder, custom background", async () => {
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
  await settings().getByRole("tab", { name: "Color" }).click();
  await expect(dock).toHaveCSS("background-color", "rgba(34, 44, 63, 0.25)");
  await settings().getByRole("switch", { name: "Double-click on dock opens folder" }).click();
  await page.keyboard.press("Escape");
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
  expect(await rootVar("--theme-background-color")).toBe("#1e5f8c");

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

test("Text color comes from the theme on any wallpaper and can be forced light or dark", async () => {
  await openSettings("background");
  await settings()
    .getByTestId("wallpaper-input")
    .setInputFiles({ name: "light.svg", mimeType: "image/svg+xml", buffer: LIGHT_SVG });
  await expect(page.locator(".background-image")).toHaveCSS("background-image", /^url\("blob:/);
  // Default Dark keeps white text even on a near-white wallpaper.
  await expect(
    settings().getByTestId("text-color-mode").getByRole("tab", { name: "From theme" }),
  ).toHaveAttribute("aria-selected", "true");
  expect(await rootVar("--theme-text-color")).toBe("#ffffff");
  await expect(tile("GitHub").locator(".tile-label")).toHaveCSS("color", "rgb(255, 255, 255)");

  await settings().getByTestId("text-color-mode").getByRole("tab", { name: "Dark" }).click();
  expect(await rootVar("--theme-text-color")).toBe("#202124");
  await settings().getByTestId("text-color-mode").getByRole("tab", { name: "Light" }).click();
  expect(await rootVar("--theme-text-color")).toBe("#ffffff");

  await page.reload();
  await waitForTiles(page);
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("tessera:config") ?? "{}"),
  );
  expect(stored.theme.textColorMode).toBe("light");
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
    page.waitForEvent("download"),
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
    };
  });
  expect(saved.title).toBe("Tessera test article");
  expect(saved.parent).toBe(otherTitle);
  expect(saved.popupFolder).toBe("2");

  const settingsPage = context.waitForEvent("page");
  await popup.getByRole("button", { name: "Settings" }).click();
  const newtab = await settingsPage;
  await newtab.waitForURL(/newtab\.html/);
  await expect(newtab.getByTestId("settings")).toBeVisible();
});
