import { type BrowserContext, expect, type Page } from "@playwright/test";
import {
  deleteKvPrefix,
  MOCK_DB_NAME,
  setMockConfig,
  mockTest as test,
  waitForTiles,
} from "./helpers";

let context: BrowserContext;
let page: Page;
let extensionId: string;

const grid = () => page.getByTestId("main");
const dock = () => page.getByTestId("dock");

test("renders the root grid, favicons, text fallbacks, and the dock", async ({ mockNewTab }) => {
  ({ context, page, extensionId } = mockNewTab);
  await expect(grid().getByTestId("bookmark-tile")).toHaveCount(25);
  await expect(grid().locator(".tile-favicon").first()).toBeVisible();
  await expect(grid().locator(".tile-stem", { hasText: "localhost" })).toBeVisible();
  await expect(grid().locator(".tile-stem", { hasText: "wiki" })).toBeVisible();
  await expect(grid().locator('[data-kind="folder"] .mini-cell').first()).toBeVisible();
  await expect(dock().getByTestId("bookmark-tile")).toHaveCount(7);
});

test("folder navigation with breadcrumbs and Escape", async ({ mockNewTab }) => {
  ({ context, page, extensionId } = mockNewTab);
  await grid().getByRole("button", { name: "Development" }).click();
  await grid().getByRole("button", { name: "Frontend" }).click();
  const crumbs = page.getByTestId("breadcrumbs");
  await expect(crumbs).toContainText("Bookmarks Bar");
  await expect(crumbs).toContainText("Development");
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("Frontend");
  await expect(page.locator(".topbar-root")).toHaveCount(0);

  await crumbs.getByRole("button", { name: "Development" }).click();
  await expect(crumbs.locator('[aria-current="location"]')).toHaveText("Development");

  await page.keyboard.press("Escape");
  await expect(crumbs).toHaveCount(0);
  await expect(page.locator(".topbar-root")).toHaveCount(3);
  await expect(grid().getByTestId("bookmark-tile")).toHaveCount(25);
});

test("browser Back/Forward (and the trackpad swipe) move between folders, not away from the page", async ({
  mockNewTab,
}) => {
  ({ context, page, extensionId } = mockNewTab);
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

  await page.keyboard.press("Escape");
  await expect(grid()).toHaveAttribute("data-folder-id", "1");
  await page.goForward();
  await expect(grid()).toHaveAttribute("data-folder-id", development ?? "");
});

test("opens bookmarks in place, and in a background tab on Cmd/Ctrl+click or middle click", async ({
  mockNewTab,
}) => {
  ({ context, page, extensionId } = mockNewTab);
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

test("moving the open folder updates breadcrumbs and keeps the history step", async ({
  isolatedMockNewTab,
}) => {
  ({ context, page, extensionId } = isolatedMockNewTab);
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

test("forward history to a deleted folder lands on its surviving ancestor without a new step", async ({
  isolatedMockNewTab,
}) => {
  ({ context, page, extensionId } = isolatedMockNewTab);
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

test("double-click on dock background opens the dock folder", async ({ mockNewTab }) => {
  ({ context, page, extensionId } = mockNewTab);
  const box = await dock().boundingBox();
  if (!box) throw new Error("dock not visible");
  await page.mouse.dblclick(box.x + 8, box.y + box.height / 2);
  await expect(grid()).toHaveAttribute("data-folder-id", "2");
  await expect(page.locator(".topbar-root[aria-current]")).toHaveText("Other Bookmarks");
});

test("tile looks: large icons on their own plate fill the tile, the rest sit on white", async ({
  mockNewTab,
}) => {
  ({ context, page, extensionId } = mockNewTab);
  const look = (label: string) =>
    grid()
      .getByRole("link", { name: label, exact: true })
      .locator(".tile-icon")
      .evaluate((el) => ({
        layout: el.getAttribute("data-layout"),
        tone: el.getAttribute("data-tone"),
        background: getComputedStyle(el).backgroundColor,
      }));
  expect(await look("X")).toMatchObject({
    layout: "full",
    tone: "dark",
    background: "rgb(10, 10, 10)",
  });
  const vk = await look("VK");
  expect(vk.layout).toBe("full");
  const [r, , b] = (vk.background.match(/\d+/g) ?? []).map(Number);
  expect(b).toBeGreaterThan(r ?? 255);
  expect(await look("GitHub")).toMatchObject({
    layout: "plain",
    background: "rgb(255, 255, 255)",
  });

  await setMockConfig(page, { icons: { tileStyle: "plain" } });
  expect(await look("X")).toMatchObject({ layout: "plain", background: "rgb(255, 255, 255)" });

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

test("online favicon fallback fills missing icons for public hosts only", async ({
  mockNewTab,
}) => {
  ({ context, page, extensionId } = mockNewTab);
  await expect(grid().getByRole("link", { name: "Kick" }).locator(".tile-icon")).toHaveAttribute(
    "data-tone",
    "dark",
  );
  await expect(grid().getByRole("link", { name: "ChatGPT" }).locator(".tile-icon")).toHaveAttribute(
    "data-tone",
    "light",
  );
  const asked = await page.evaluate(() => window.__tesseraRemoteFaviconHosts ?? []);
  expect(asked).toEqual(expect.arrayContaining(["kick.com", "chatgpt.com", "github.com"]));
  for (const host of asked) {
    expect(host).not.toMatch(/localhost|^192\.168\.|\.internal$|^127\.|^10\./);
  }

  await setMockConfig(page, { icons: { fetchMissingOnline: false } });
  await deleteKvPrefix(page, "favicon:", MOCK_DB_NAME);
  await page.reload();
  await waitForTiles(page);
  await expect(grid().locator(".tile-stem", { hasText: "kick" })).toBeVisible();
  expect(await page.evaluate(() => window.__tesseraRemoteFaviconHosts ?? [])).toEqual([]);
});

test("extension pages load with zero MV3 CSP violations", async ({ isolatedMockNewTab }) => {
  ({ context, page, extensionId } = isolatedMockNewTab);
  type CspViolation = { directive: string; blockedURI: string };
  const checkPage = async (path: string, ready: (p: Page) => Promise<void>) => {
    const p = await context.newPage();
    await p.addInitScript(() => {
      const log: { directive: string; blockedURI: string }[] = [];
      (window as unknown as { __cspViolations?: typeof log }).__cspViolations = log;
      document.addEventListener(
        "securitypolicyviolation",
        (event) => {
          log.push({
            directive: event.violatedDirective || event.effectiveDirective,
            blockedURI: event.blockedURI,
          });
        },
        true,
      );
    });
    await p.goto(`chrome-extension://${extensionId}/${path}`);
    await ready(p);
    const violations = await p.evaluate(
      () => (window as unknown as { __cspViolations?: CspViolation[] }).__cspViolations ?? [],
    );
    await p.close();
    expect(violations, `${path} fired CSP violations`).toEqual([]);
  };

  await checkPage("newtab.html", (p) => waitForTiles(p));
  await checkPage("popup.html", (p) => expect(p.locator(".popup-item").first()).toBeVisible());
  await checkPage("settings.html", (p) => expect(p.getByTestId("settings")).toBeVisible());
});

test("existing javascript: bookmarklets have no href, activate on Enter, and can be renamed", async ({
  isolatedMockNewTab,
}) => {
  ({ context, page, extensionId } = isolatedMockNewTab);
  await page.goto(`chrome-extension://${extensionId}/newtab.html`);
  await waitForTiles(page);
  await page.evaluate(async () => {
    const [root] = await chrome.bookmarks.getTree();
    const bar = root?.children?.[0];
    if (!bar) throw new Error("missing bookmarks bar");
    await chrome.bookmarks.create({
      parentId: bar.id,
      title: "Saved Bookmarklet",
      url: "javascript:void(0)",
    });
  });

  const bookmarkletTile = grid().locator('[data-testid="bookmark-tile"]', {
    has: page.locator(".tile-label", { hasText: /^Saved Bookmarklet$/ }),
  });
  await expect(bookmarkletTile).toBeVisible();
  expect(await bookmarkletTile.getAttribute("href")).toBeNull();
  await expect(grid().getByRole("link", { name: "Saved Bookmarklet" })).toBeVisible();
  await bookmarkletTile.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Couldn't open the link");

  await bookmarkletTile.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit…" }).click();
  const dialog = page.getByTestId("bookmark-dialog");
  await dialog.getByLabel("URL").fill("javascript:void(1)");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Bookmarklets (javascript:) aren't supported")).toBeVisible();
  await dialog.getByLabel("URL").fill("javascript:void(0)");
  await dialog.getByLabel("Name").fill("Renamed Bookmarklet");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(grid().locator(".tile-label", { hasText: /^Renamed Bookmarklet$/ })).toBeVisible();
  const saved = await page.evaluate(async () =>
    (await chrome.bookmarks.search({ title: "Renamed Bookmarklet" })).map((node) => node.url),
  );
  expect(saved).toEqual(["javascript:void(0)"]);
});
