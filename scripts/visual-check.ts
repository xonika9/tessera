import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import {
  launchExtension,
  seedWallpaper,
  setMockConfig,
  tileByLabel,
  waitForTiles,
} from "../tests/helpers";

const outDir = resolve(import.meta.dirname, "../.artifacts");

type Shoot = (page: Page, name: string, options?: { parkPointer?: boolean }) => Promise<void>;

/** A plain reload would keep the `#folder=` route, so navigate to the URL without its hash. */
async function openRootFolder(page: Page) {
  await page.goto(page.url().replace(/#.*$/, ""));
  await waitForTiles(page);
}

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
  await page.getByTestId("icon-dialog").waitFor();
  await shoot(page, "newtab-dialog-icon.png");
  await closeAll();

  await page.getByTestId("search-button").click();
  await shoot(page, "newtab-search-empty.png", { parkPointer: false });
  await closeAll();

  // Opened bookmarks fill the empty search panel.
  await tileByLabel(page, "GitHub").click();
  await tileByLabel(page, "Notion").click();
  await page.getByTestId("search-button").click();
  await shoot(page, "newtab-search-recent.png", { parkPointer: false });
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

    // 1b. Pointer and keyboard states on the default view.
    const hovered = await tileByLabel(page, "GitHub").locator(".tile-icon").boundingBox();
    if (!hovered) throw new Error("GitHub tile not visible");
    await page.mouse.move(hovered.x + hovered.width / 2, hovered.y + hovered.height / 2);
    await shoot(page, "newtab-hover.png", { parkPointer: false });
    await page.keyboard.press("Tab");
    await tileByLabel(page, "Wikipedia").focus();
    await shoot(page, "newtab-focus.png");
    await page.keyboard.press("Escape");

    // 1c. Smaller laptop viewport: top bar and dock against the grid's height.
    await page.setViewportSize({ width: 1280, height: 720 });
    await shoot(page, "newtab-1280.png");
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1d. An empty folder.
    await tileByLabel(page, "Empty folder").click();
    await page.waitForFunction(() => location.hash.startsWith("#folder="));
    await shoot(page, "newtab-empty-folder.png");
    await page.goBack();
    await waitForTiles(page);

    // Overlays (menus, dialogs, search) on the default view.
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

    // 4b. Mid-brightness wallpaper under the default theme: Auto text picks whichever reads better.
    await seedWallpaper(page, ["#8a9bb0", "#b39a86", "#7f8f78"]);
    await setMockConfig(page, {
      theme: { id: "default-dark", backgroundSource: "file", backgroundFileName: "mid.png" },
    });
    await shoot(page, "newtab-wallpaper-mid.png");

    // 4c. Light, busy wallpaper: Auto text turns dark by itself; then forced light text for contrast.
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
        textColorMode: "light",
      },
    });
    await shoot(page, "newtab-wallpaper-light-light-text.png");

    // 4d. Dark wallpaper under a light theme, and a solid color: Auto goes light / follows the color.
    await seedWallpaper(page, ["#10131a", "#1b2540", "#0b0e14"]);
    await setMockConfig(page, {
      theme: { id: "default-white", backgroundSource: "file", backgroundFileName: "dark.png" },
    });
    await shoot(page, "newtab-wallpaper-dark.png");
    await setMockConfig(page, {
      theme: { id: "default-dark", backgroundSource: "color", backgroundColor: "#e8e2d4" },
    });
    await shoot(page, "newtab-color-light.png");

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
      if (id === "default-white") {
        // Light surfaces for menus and search on a light theme.
        await page.getByTestId("main").locator(".tile").first().click({ button: "right" });
        await shoot(page, "theme-default-white-menu.png", { parkPointer: false });
        await page.keyboard.press("Escape");
        await page.getByTestId("search-button").click();
        await page.getByRole("combobox").fill("dev");
        await waitForTiles(page);
        await shoot(page, "theme-default-white-search.png", { parkPointer: false });
        await page.keyboard.press("Escape");
      }
    }

    // 6. Settings window sections (its own window, sharing the mock config via localStorage).
    await page.evaluate(() => localStorage.clear());
    await openRootFolder(page);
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
