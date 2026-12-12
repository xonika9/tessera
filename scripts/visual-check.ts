import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { launchExtension, setMockConfig, waitForTiles } from "../tests/helpers";

const outDir = resolve(import.meta.dirname, "../.artifacts");

/** Generates a gradient wallpaper in-page and stores it where the app reads uploaded files. */
async function seedWallpaper(page: Page, stops = ["#f2b36b", "#e0607e", "#4b3f8f"]) {
  await page.evaluate(async (colors) => {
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
    const blob = await new Promise<Blob>((done, fail) =>
      canvas.toBlob((b) => (b ? done(b) : fail(new Error("toBlob failed"))), "image/png"),
    );
    await new Promise<void>((done, fail) => {
      const request = indexedDB.open("tessera", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("kv");
      request.onerror = () => fail(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction("kv", "readwrite");
        tx.objectStore("kv").put(blob, "wallpaper");
        tx.oncomplete = () => done();
        tx.onerror = () => fail(tx.error);
      };
    });
  }, stops);
}

type Shoot = (page: Page, name: string, options?: { parkPointer?: boolean }) => Promise<void>;

const tileByLabel = (page: Page, label: string) =>
  page.getByTestId("main").locator('[data-testid="bookmark-tile"]', {
    has: page.locator(".tile-label", { hasText: new RegExp(`^${label}$`) }),
  });

/** Context menus, dialogs, search, selection, and a drag in progress. */
async function captureInteractions(page: Page, shoot: Shoot) {
  const closeAll = async () => {
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  };

  await tileByLabel(page, "GitHub").click({ button: "right" });
  await shoot(page, "newtab-menu-bookmark.png", { parkPointer: false });
  await closeAll();

  await tileByLabel(page, "Development").click({ button: "right" });
  await shoot(page, "newtab-menu-folder.png", { parkPointer: false });
  await closeAll();

  await tileByLabel(page, "Figma").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Copy" }).click();
  await page.getByTestId("main").click({ button: "right", position: { x: 1000, y: 560 } });
  await shoot(page, "newtab-menu-empty.png", { parkPointer: false });
  await closeAll();

  await tileByLabel(page, "GitHub").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit…" }).click();
  await shoot(page, "newtab-dialog-edit.png");
  await closeAll();

  await tileByLabel(page, "Development").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await shoot(page, "newtab-dialog-delete.png");
  await closeAll();

  await tileByLabel(page, "Hacker News").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Icon…" }).click();
  await shoot(page, "newtab-dialog-icon.png");
  await closeAll();

  await page.getByTestId("search-button").click();
  await shoot(page, "newtab-search-empty.png", { parkPointer: false });
  await page.getByRole("combobox").fill("dev");
  await page.keyboard.press("ArrowDown");
  await waitForTiles(page);
  await shoot(page, "newtab-search.png", { parkPointer: false });
  await closeAll();

  await tileByLabel(page, "GitHub").click({ modifiers: ["Shift"] });
  await tileByLabel(page, "Wikipedia").click({ modifiers: ["Shift"] });
  await tileByLabel(page, "Notion").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Cut" }).click();
  await tileByLabel(page, "Figma").click({ modifiers: ["Shift"] });
  await tileByLabel(page, "Linear").click({ modifiers: ["Shift"] });
  await shoot(page, "newtab-selection.png");

  const from = await tileByLabel(page, "Linear").locator(".tile-icon").boundingBox();
  const into = await tileByLabel(page, "Reading list").locator(".tile-icon").boundingBox();
  const beside = await tileByLabel(page, "Spotify").locator(".tile-icon").boundingBox();
  if (!from || !into || !beside) throw new Error("tiles not visible");
  await page.mouse.move(from.x + 40, from.y + 40);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 50, { steps: 4 });
  await page.mouse.move(into.x + into.width / 2, into.y + into.height / 2, { steps: 10 });
  await shoot(page, "newtab-drag-into.png", { parkPointer: false });
  await page.mouse.move(beside.x - 10, beside.y + beside.height / 2, { steps: 10 });
  await shoot(page, "newtab-drag-reorder.png", { parkPointer: false });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.reload();
  await waitForTiles(page);
}

async function main() {
  mkdirSync(resolve(outDir, "store"), { recursive: true });
  const { context, extensionId } = await launchExtension();
  const saved: string[] = [];
  const shoot: Shoot = async (page, name, options) => {
    const path = resolve(outDir, name);
    // Park the pointer on an empty area so no tile keeps its hover background.
    if (options?.parkPointer !== false) {
      await page.mouse.move((page.viewportSize()?.width ?? 16) - 8, 64);
    }
    await page.screenshot({ path, animations: "disabled" });
    saved.push(path);
  };

  try {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html?mock=1`);
    await waitForTiles(page);

    // 1. Default config: Default Dark theme, medium icons, 3x3 previews, dock bound to Other Bookmarks.
    await shoot(page, "newtab.png");

    // Stage 2 overlays on the default view.
    await captureInteractions(page, shoot);

    // 2. Nested subfolder with breadcrumbs (Bookmarks Bar › Development › Frontend).
    const main = page.getByTestId("main");
    await main.getByRole("button", { name: "Development" }).click();
    await waitForTiles(page);
    await shoot(page, "newtab-subfolder-development.png");
    await main.getByRole("button", { name: "Frontend" }).click();
    await waitForTiles(page);
    await shoot(page, "newtab-subfolder.png");

    // 3. Dock focus: light theme, small icons, 2x2 previews, custom dock color, dock folder = News.
    await setMockConfig(page, {
      icons: { size: "small", folderGrid: "2x2", folderBackgroundColor: "#e8eaed" },
      dock: {
        folderId: "1-14",
        backgroundSource: "color",
        backgroundColor: "#3367d6",
        backgroundOpacity: 0.14,
      },
      theme: { id: "default-white" },
    });
    await shoot(page, "newtab-dock.png");

    // 4. Large icons, plain folder icons, uploaded wallpaper + multiply filter, 6 columns.
    await seedWallpaper(page);
    await setMockConfig(page, {
      layout: { maxColumns: 6, columnGap: 40, rowGap: 20 },
      icons: { size: "large", previewFolderContents: false },
      theme: {
        id: "sunset",
        backgroundSource: "file",
        backgroundFileName: "visual-check.png",
        filterActive: true,
        filterColor: "#1a1030",
        filterOpacity: 0.35,
        filterBlendMode: "multiply",
      },
    });
    await shoot(page, "newtab-wallpaper.png");

    // 4b. Mid-brightness wallpaper under the default theme: text stays white (from the theme).
    await seedWallpaper(page, ["#8a9bb0", "#b39a86", "#7f8f78"]);
    await setMockConfig(page, {
      theme: { id: "default-dark", backgroundSource: "file", backgroundFileName: "mid.png" },
    });
    await shoot(page, "newtab-wallpaper-mid.png");

    // 4c. Light, busy wallpaper: theme text by default, then forced dark text.
    await seedWallpaper(page, ["#fdf6e3", "#cfe8ff", "#ffe0ec", "#f4f1c9"]);
    await setMockConfig(page, {
      theme: { id: "default-dark", backgroundSource: "file", backgroundFileName: "light.png" },
    });
    await shoot(page, "newtab-wallpaper-light.png");
    await setMockConfig(page, {
      theme: {
        id: "default-dark",
        backgroundSource: "file",
        backgroundFileName: "light.png",
        textColorMode: "dark",
      },
    });
    await shoot(page, "newtab-wallpaper-light-dark-text.png");

    // 5. Colorful built-in theme with rounded radius and translucent dark previews.
    await setMockConfig(page, {
      icons: { folderBackgroundColor: "#0b1a2a", folderBackgroundOpacity: 0.35 },
      theme: { id: "midnight" },
    });
    await shoot(page, "newtab-midnight.png");

    // 5b. The other built-in themes (shape, folders, top bar, and dock differ per theme).
    for (const id of [
      "default-white",
      "graphite",
      "ocean",
      "forest",
      "sunset",
      "lavender",
      "mint",
    ]) {
      await setMockConfig(page, { theme: { id } });
      await shoot(page, `theme-${id}.png`);
    }

    // 6. Settings window sections (its own window, sharing the mock config via localStorage).
    await page.evaluate(() => localStorage.clear());
    // Back to the root: a plain reload would keep the `#folder=` route from step 2.
    await page.goto(page.url().replace(/#.*$/, ""));
    await waitForTiles(page);
    const settings = await context.newPage();
    await settings.setViewportSize({ width: 880, height: 640 });
    await settings.goto(`chrome-extension://${extensionId}/settings.html?mock=1`);
    await settings.waitForSelector('[data-testid="settings-layout"]');
    for (const section of ["layout", "icons", "dock", "theme", "background", "search", "backup"]) {
      await settings.locator(`[data-section="${section}"]`).click();
      await shoot(settings, `settings-${section}.png`);
    }

    // 7. Russian locale: settings and a context menu.
    await settings.locator('[data-section="language"]').click();
    await settings.getByRole("tab", { name: "Русский" }).click();
    await shoot(settings, "settings-language-ru.png");
    await settings.locator('[data-section="background"]').click();
    await shoot(settings, "settings-background-ru.png");
    await settings.locator('[data-section="layout"]').click();
    await shoot(settings, "settings-layout-ru.png");
    await settings.close();
    await page.bringToFront();
    await tileByLabel(page, "GitHub").click({ button: "right" });
    await shoot(page, "newtab-menu-bookmark-ru.png", { parkPointer: false });
    await page.keyboard.press("Escape");

    // 9. Chrome Web Store screenshots: clean 1280×800 frames (no pointer, no selection).
    const store = await context.newPage();
    await store.setViewportSize({ width: 1280, height: 800 });
    await store.goto(`chrome-extension://${extensionId}/newtab.html?mock=1`);
    await store.evaluate(() => localStorage.clear());
    await seedWallpaper(store, ["#1e3a5f", "#3b6f9e", "#9cc3d5"]);
    await setMockConfig(store, {
      theme: { id: "ocean", backgroundSource: "file", backgroundFileName: "store.png" },
      icons: { size: "large" },
      layout: { maxColumns: 7, columnGap: 40, rowGap: 18 },
      dock: { align: "left" },
    });
    await shoot(store, "store/screenshot-1-grid.png");
    await tileByLabel(store, "Development").click();
    await waitForTiles(store);
    await shoot(store, "store/screenshot-2-folder.png");
    await store.keyboard.press("Escape");
    await store.getByTestId("search-button").click();
    await store.getByRole("combobox").fill("dev");
    await waitForTiles(store);
    await shoot(store, "store/screenshot-3-search.png", { parkPointer: false });
    await store.keyboard.press("Escape");
    await setMockConfig(store, { theme: { id: "default-white" }, icons: { size: "large" } });
    await shoot(store, "store/screenshot-4-light.png");
    await store.close();

    // 8. Toolbar popup (real chrome.* adapter): menu and the "bookmark current tab" form.
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 280, height: 170 });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.waitForSelector(".popup-item");
    await popup.mouse.move(1, 168);
    await shoot(popup, "popup.png", { parkPointer: false });
    await popup.setViewportSize({ width: 280, height: 230 });
    await popup.evaluate(() => localStorage.clear());
    await popup.goto(`chrome-extension://${extensionId}/popup.html?mock=1`);
    await popup.getByRole("button", { name: "Bookmark current tab" }).click();
    await popup.waitForSelector('[data-testid="popup-form"]');
    await popup.mouse.move(1, 228);
    await shoot(popup, "popup-bookmark.png", { parkPointer: false });

    console.log(`Saved screenshots:\n${saved.map((p) => `  ${p}`).join("\n")}`);
  } finally {
    await context.close();
  }
}

await main();
