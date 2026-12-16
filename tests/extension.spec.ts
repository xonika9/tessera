import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { launchExtension, MOCK_DB_NAME, setMockConfig, waitForTiles } from "./helpers";

let context: BrowserContext;
let page: Page;
let extensionId: string;

test.beforeEach(async () => {
  const launched = await launchExtension();
  context = launched.context;
  extensionId = launched.extensionId;
  page = await context.newPage();
  await page.goto(`chrome-extension://${launched.extensionId}/newtab.html?mock=1`);
  await waitForTiles(page);
});

test.afterEach(async () => {
  await context.close();
});

const grid = () => page.getByTestId("main");
const dock = () => page.getByTestId("dock");

test("renders the root grid, favicons, text fallbacks, and the dock", async () => {
  await expect(grid().getByTestId("bookmark-tile")).toHaveCount(25);
  await expect(grid().locator(".tile-favicon").first()).toBeVisible();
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
  // Inside a folder only the trail is shown, not the root tabs.
  await expect(page.locator(".topbar-root")).toHaveCount(0);

  await crumbs.getByRole("button", { name: "Development" }).click();
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("Development");

  await page.keyboard.press("Escape");
  await expect(crumbs).toHaveCount(0);
  await expect(page.locator(".topbar-root")).toHaveCount(3);
  await expect(grid().getByTestId("bookmark-tile")).toHaveCount(25);
});

test("browser Back/Forward (and the trackpad swipe) move between folders, not away from the page", async () => {
  const folderId = () => grid().getAttribute("data-folder-id");
  await grid().getByRole("button", { name: "Development" }).click();
  const development = await folderId();
  await grid().getByRole("button", { name: "Frontend" }).click();
  const frontend = await folderId();
  expect(page.url()).toMatch(new RegExp(`newtab\\.html\\?mock=1#folder=${frontend}$`));

  await page.goBack();
  await expect(grid()).toHaveAttribute("data-folder-id", development ?? "");
  await page.goBack();
  await expect(grid()).toHaveAttribute("data-folder-id", "1");
  expect(page.url()).toMatch(/newtab\.html\?mock=1$/);
  await page.goForward();
  await expect(grid()).toHaveAttribute("data-folder-id", development ?? "");

  // Escape to the previous folder steps back in history instead of adding an entry,
  // so Forward re-enters the folder and one more Back still stays on the New Tab page.
  await page.keyboard.press("Escape");
  await expect(grid()).toHaveAttribute("data-folder-id", "1");
  await page.goForward();
  await expect(grid()).toHaveAttribute("data-folder-id", development ?? "");
});

test("opens bookmarks in place, and in a background tab on Cmd/Ctrl+click or middle click", async () => {
  const github = grid().getByRole("link", { name: "GitHub" });
  await github.click();
  await github.click({ modifiers: ["ControlOrMeta"] });
  await github.click({ button: "middle" });
  await grid()
    .getByRole("button", { name: "Reading list" })
    .click({ modifiers: ["ControlOrMeta"] });
  const opened = await page.evaluate(() => window.__tesseraOpenedTabs ?? []);
  expect(opened.slice(0, 3)).toEqual([
    { url: "https://github.com", target: "current" },
    { url: "https://github.com", target: "background" },
    { url: "https://github.com", target: "background" },
  ]);
  expect(opened[3]?.target).toBe("background");
  expect(opened[3]?.url).toMatch(/#folder=1-7$/);
  await expect(grid().locator("[data-selected]")).toHaveCount(0);
  await expect(grid()).toHaveAttribute("data-folder-id", "1");
});

test("moving the open folder updates breadcrumbs and keeps the history step", async () => {
  await page.goto(`chrome-extension://${extensionId}/newtab.html`);
  await waitForTiles(page);
  const { barId, otherId, folderId, archiveId } = await page.evaluate(async () => {
    const [root] = await chrome.bookmarks.getTree();
    const [bar, other] = root?.children ?? [];
    if (!bar || !other) throw new Error("missing root folders");
    const archive = await chrome.bookmarks.create({ parentId: other.id, title: "Archive" });
    const folder = await chrome.bookmarks.create({ parentId: bar.id, title: "Move me" });
    return { barId: bar.id, otherId: other.id, folderId: folder.id, archiveId: archive.id };
  });
  await grid().getByRole("button", { name: "Move me" }).click();
  const crumbs = page.getByTestId("breadcrumbs");
  await expect(crumbs.locator(`[data-drop-folder="${barId}"]`)).toBeVisible();
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("Move me");
  await expect(page).toHaveURL(new RegExp(`#folder=${folderId}$`));
  const historyLength = await page.evaluate(() => history.length);

  await page.evaluate(
    async ({ folderId, archiveId }) => {
      await chrome.bookmarks.move(folderId, { parentId: archiveId });
    },
    { folderId, archiveId },
  );
  await expect(crumbs.locator(`[data-drop-folder="${otherId}"]`)).toBeVisible();
  await expect(crumbs.locator(`[data-drop-folder="${archiveId}"]`)).toBeVisible();
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("Move me");
  await expect(page).toHaveURL(new RegExp(`#folder=${folderId}$`));
  expect(await page.evaluate(() => history.length)).toBe(historyLength);

  await page.reload();
  await waitForTiles(page);
  await expect(crumbs.locator(`[data-drop-folder="${otherId}"]`)).toBeVisible();
  await expect(crumbs.locator(`[data-drop-folder="${archiveId}"]`)).toBeVisible();
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("Move me");
  await expect(page).toHaveURL(new RegExp(`#folder=${folderId}$`));
});

test("forward history to a deleted folder lands on its surviving ancestor without a new step", async () => {
  await page.goto(`chrome-extension://${extensionId}/newtab.html`);
  await waitForTiles(page);
  const { aId, bId } = await page.evaluate(async () => {
    const [root] = await chrome.bookmarks.getTree();
    const bar = root?.children?.[0];
    const a = await chrome.bookmarks.create({ parentId: bar?.id, title: "A" });
    const b = await chrome.bookmarks.create({ parentId: a.id, title: "B" });
    return { aId: a.id, bId: b.id };
  });
  const crumbs = page.getByTestId("breadcrumbs");
  await grid().getByRole("button", { name: "A" }).click();
  await grid().getByRole("button", { name: "B" }).click();
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("B");
  await expect(page).toHaveURL(new RegExp(`#folder=${bId}$`));

  await page.goBack();
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("A");
  await expect(page).toHaveURL(new RegExp(`#folder=${aId}$`));
  await page.evaluate(async (id) => {
    await chrome.bookmarks.removeTree(id);
  }, bId);
  await expect(grid().getByRole("button", { name: "B", exact: true })).toHaveCount(0);
  const historyLength = await page.evaluate(() => history.length);

  await page.goForward();
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("A");
  await expect(crumbs.getByText("B", { exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#folder=${aId}$`));
  expect(await page.evaluate(() => history.length)).toBe(historyLength);

  await page.reload();
  await waitForTiles(page);
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("A");
  await expect(page).toHaveURL(new RegExp(`#folder=${aId}$`));
});

test("double-click on dock background opens the dock folder", async () => {
  const box = await dock().boundingBox();
  if (!box) throw new Error("dock not visible");
  await page.mouse.dblclick(box.x + 8, box.y + box.height / 2);
  await expect(grid()).toHaveAttribute("data-folder-id", "2");
  await expect(page.locator(".topbar-root[aria-current]")).toHaveText("Other Bookmarks");
});

test("tile looks: large icons on their own plate fill the tile, the rest sit on white", async () => {
  const look = (label: string) =>
    grid()
      .getByRole("link", { name: label, exact: true })
      .locator(".tile-icon")
      .evaluate((el) => ({
        layout: el.getAttribute("data-layout"),
        tone: el.getAttribute("data-tone"),
        background: getComputedStyle(el).backgroundColor,
      }));
  // Black square icon with a small red dot → fills the tile; the tile shows the plate color.
  expect(await look("X")).toMatchObject({
    layout: "full",
    tone: "dark",
    background: "rgb(10, 10, 10)",
  });
  // Blue plate with a red center → fills the tile in its blue, accents never win.
  const vk = await look("VK");
  expect(vk.layout).toBe("full");
  const [r, , b] = (vk.background.match(/\d+/g) ?? []).map(Number);
  expect(b).toBeGreaterThan(r ?? 255);
  // A round logo has no square plate → favicon on a white tile.
  expect(await look("GitHub")).toMatchObject({
    layout: "plain",
    background: "rgb(255, 255, 255)",
  });

  // "On white" puts every favicon on a white tile.
  await setMockConfig(page, { icons: { tileStyle: "plain" } });
  expect(await look("X")).toMatchObject({ layout: "plain", background: "rgb(255, 255, 255)" });

  // Folder previews: "Always fill" covers every cell, "On white" none.
  const cells = grid().getByRole("button", { name: "Development" }).locator(".mini-bookmark");
  await setMockConfig(page, { icons: { miniStyle: "full" } });
  await expect(cells.first()).toHaveAttribute("data-layout", "full");
  expect(await cells.evaluateAll((els) => els.every((el) => el.dataset.layout === "full"))).toBe(
    true,
  );
  await setMockConfig(page, { icons: { miniStyle: "plain" } });
  expect(await cells.evaluateAll((els) => els.every((el) => el.dataset.layout === "plain"))).toBe(
    true,
  );
});

test("online favicon fallback fills missing icons for public hosts only", async () => {
  // Kick and ChatGPT are unknown to the (mock) browser and come from the online fallback.
  await expect(grid().getByRole("link", { name: "Kick" }).locator(".tile-icon")).toHaveAttribute(
    "data-tone",
    "dark",
  );
  await expect(grid().getByRole("link", { name: "ChatGPT" }).locator(".tile-icon")).toHaveAttribute(
    "data-tone",
    "light",
  );
  const asked = await page.evaluate(() => window.__tesseraRemoteFaviconHosts ?? []);
  // GitHub has a browser favicon too, but a sharp online version is still requested.
  expect(asked).toEqual(expect.arrayContaining(["kick.com", "chatgpt.com", "github.com"]));
  for (const host of asked) {
    expect(host).not.toMatch(/localhost|^192\.168\.|\.internal$|^127\.|^10\./);
  }

  await setMockConfig(page, { icons: { fetchMissingOnline: false } });
  // Drop cached colors so every tile is analyzed again with the fallback off.
  await page.evaluate(
    (dbName) =>
      new Promise<void>((done, fail) => {
        const request = indexedDB.open(dbName, 1);
        request.onerror = () => fail(request.error);
        request.onsuccess = () => {
          const tx = request.result.transaction("kv", "readwrite");
          tx.objectStore("kv").delete(IDBKeyRange.bound("favicon:", "favicon:\uffff"));
          tx.oncomplete = () => done();
          tx.onerror = () => fail(tx.error);
        };
      }),
    MOCK_DB_NAME,
  );
  await page.reload();
  await waitForTiles(page);
  await expect(grid().locator(".tile-stem", { hasText: "kick" })).toBeVisible();
  expect(await page.evaluate(() => window.__tesseraRemoteFaviconHosts ?? [])).toEqual([]);
});
