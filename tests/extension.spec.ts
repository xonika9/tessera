import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { launchExtension, setMockConfig, waitForTiles } from "./helpers";

let context: BrowserContext;
let page: Page;

test.beforeEach(async () => {
  const launched = await launchExtension();
  context = launched.context;
  page = await context.newPage();
  await page.goto(`chrome-extension://${launched.extensionId}/newtab.html?mock=1`);
  await waitForTiles(page);
});

test.afterEach(async () => {
  await context.close();
});

const grid = () => page.getByTestId("main");
const dock = () => page.getByTestId("dock");

test("renders the root grid, favicon badges, text fallbacks, and the dock", async () => {
  await expect(grid().getByTestId("bookmark-tile")).toHaveCount(20);
  await expect(grid().locator(".tile-badge").first()).toBeVisible();
  await expect(grid().locator(".tile-stem", { hasText: "localhost" })).toBeVisible();
  await expect(grid().locator(".tile-stem", { hasText: "wiki" })).toBeVisible();
  await expect(grid().locator('[data-kind="folder"] .mini-cell').first()).toBeVisible();
  await expect(dock().getByTestId("bookmark-tile")).toHaveCount(7);
});

test("folder navigation with breadcrumbs and Escape", async () => {
  await grid().getByRole("button", { name: "Development" }).click();
  await grid().getByRole("button", { name: "Frontend" }).click();
  const crumbs = page.getByTestId("breadcrumbs");
  await expect(crumbs).toContainText("Bookmarks Bar");
  await expect(crumbs).toContainText("Development");
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("Frontend");

  await crumbs.getByRole("button", { name: "Development" }).click();
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("Development");

  await page.keyboard.press("Escape");
  await expect(crumbs).toHaveCount(0);
  await expect(grid().getByTestId("bookmark-tile")).toHaveCount(20);
});

test("opens bookmarks in place, and in background on Ctrl/Cmd+click or middle click", async () => {
  const github = grid().getByRole("link", { name: "GitHub" });
  await github.click();
  await github.click({ modifiers: ["ControlOrMeta"] });
  await github.click({ button: "middle" });
  const opened = await page.evaluate(() => window.__tesseraOpenedTabs);
  expect(opened).toEqual([
    { url: "https://github.com", background: false },
    { url: "https://github.com", background: true },
    { url: "https://github.com", background: true },
  ]);
});

test("double-click on dock background opens the dock folder", async () => {
  const box = await dock().boundingBox();
  if (!box) throw new Error("dock not visible");
  await page.mouse.dblclick(box.x + 8, box.y + box.height / 2);
  await expect(grid()).toHaveAttribute("data-folder-id", "2");
  await expect(page.locator(".topbar-root[aria-current]")).toHaveText("Other Bookmarks");
});

test("applies layout, icon size, preview mode, and theme from config", async () => {
  await setMockConfig(page, {
    layout: { maxColumns: 4, columnGap: 20, rowGap: 30 },
    icons: { size: "large", previewFolderContents: false },
    dock: { enabled: false },
    theme: { id: "ocean" },
  });
  const style = await page.getByTestId("bookmark-grid").evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      columns: cs.gridTemplateColumns.split(" ").length,
      columnGap: cs.columnGap,
      rowGap: cs.rowGap,
    };
  });
  expect(style).toEqual({ columns: 4, columnGap: "20px", rowGap: "30px" });
  const icon = await grid().locator(".tile-icon").first().boundingBox();
  expect(icon?.width).toBe(96);
  await expect(grid().locator(".folder-plain").first()).toBeVisible();
  await expect(dock()).toHaveCount(0);
  const bg = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--theme-background-color"),
  );
  expect(bg.trim()).toBe("#1e5f8c");
});
