import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { launchExtension, setMockConfig, tileByLabel, waitForTiles } from "./helpers";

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

const main = () => page.getByTestId("main");
const tile = (name: string) => tileByLabel(page, name);
const dockTile = (name: string) =>
  page.getByTestId("dock").locator('[data-testid="bookmark-tile"]', {
    has: page.locator(".tile-label", { hasText: new RegExp(`^${name}$`) }),
  });
const menu = () => page.getByTestId("context-menu");
const toast = () => page.getByTestId("toast");
const tileTitles = () => main().locator(".tile-label").allInnerTexts();
const opened = () => page.evaluate(() => window.__tesseraOpenedTabs ?? []);

test.describe("delete confirmation and undo", () => {
  test("the delete dialog starts on Cancel, so Enter does not delete", async () => {
    await tile("Development").click({ modifiers: ["Shift"] });
    await page.keyboard.press("Backspace");
    const confirm = page.getByTestId("delete-dialog");
    await expect(confirm).toBeVisible();
    await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(confirm).toHaveCount(0);
    await expect(tile("Development")).toBeVisible();
    await expect(toast()).toHaveCount(0);
  });

  test("Delete shows a toast with Undo that restores the folder and its contents", async () => {
    const before = await tileTitles();
    await tile("Development").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    await page.getByTestId("delete-dialog").getByRole("button", { name: "Delete" }).click();
    await expect(tile("Development")).toHaveCount(0);
    await expect(toast()).toContainText("Deleted: Development");
    await expect(page.getByRole("status")).toContainText("Deleted: Development");

    await toast().getByRole("button", { name: "Undo" }).click();
    await expect(tile("Development")).toBeVisible();
    expect(await tileTitles()).toEqual(before);
    await expect(toast()).toContainText("Undone");
    await tile("Development").click();
    await expect(page.getByTestId("breadcrumbs")).toContainText("Development");
    await expect(tile("TypeScript Handbook")).toBeVisible();
    await expect(tile("Frontend")).toHaveAttribute("data-kind", "folder");
  });

  test("deleting several items reports the count and Undo restores all of them", async () => {
    const before = await tileTitles();
    await tile("Spotify").click({ modifiers: ["Shift"] });
    await tile("Kaggle").click({ modifiers: ["Shift"] });
    await page.keyboard.press("Delete");
    const confirm = page.getByTestId("delete-dialog");
    await expect(confirm).toContainText("Delete 2 items?");
    await confirm.getByRole("button", { name: "Delete" }).click();
    await expect(tile("Spotify")).toHaveCount(0);
    await expect(tile("Kaggle")).toHaveCount(0);
    await expect(toast()).toContainText("Deleted 2 items");
    await toast().getByRole("button", { name: "Undo" }).click();
    await expect(tile("Spotify")).toBeVisible();
    await expect(tile("Kaggle")).toBeVisible();
    expect(await tileTitles()).toEqual(before);
    await expect(toast()).toContainText("Undone");
  });

  test("⌘Z / Ctrl+Z undoes a delete and a drag-move", async () => {
    const before = await tileTitles();
    await tile("GitHub").click({ modifiers: ["Shift"] });
    await page.keyboard.press("Delete");
    await page.getByTestId("delete-dialog").getByRole("button", { name: "Delete" }).click();
    await expect(tile("GitHub")).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(tile("GitHub")).toBeVisible();
    expect(await tileTitles()).toEqual(before);

    // Drag Wikipedia into the "News" folder, then undo.
    const from = await tile("Wikipedia").locator(".tile-icon").boundingBox();
    const to = await tile("News").locator(".tile-icon").boundingBox();
    if (!from || !to) throw new Error("tiles not visible");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + 10, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await page.mouse.up();
    await expect(tile("Wikipedia")).toHaveCount(0);
    await expect(toast()).toContainText("Moved: Wikipedia");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(tile("Wikipedia")).toBeVisible();
    expect(await tileTitles()).toEqual(before);
  });

  test("renaming a bookmark can be undone", async () => {
    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Edit…" }).click();
    const dialog = page.getByTestId("bookmark-dialog");
    await dialog.getByLabel("Name").fill("Code hosting");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(tile("Code hosting")).toBeVisible();
    await toast().getByRole("button", { name: "Undo" }).click();
    await expect(tile("GitHub")).toBeVisible();
  });
});

test.describe("partial move failure", () => {
  test("a cut-paste failing mid-way keeps one working Undo toast and the rest cut", async () => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));
    const before = await tileTitles();

    await tile("GitHub").click({ modifiers: ["Shift"] });
    await tile("Wikipedia").click({ modifiers: ["Shift"] });
    await tile("Wikipedia").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Cut" }).click();
    await tile("Reading list").click();
    await expect(page.getByTestId("breadcrumbs")).toContainText("Reading list");

    await page.evaluate(() => {
      window.__tesseraMockMoveFailure = { remaining: 1 };
    });
    await page.getByTestId("cut-paste").click();

    await expect(toast()).toHaveCount(1);
    await expect(toast()).toContainText("Moved: GitHub");
    await expect(toast().getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(page.getByTestId("cut-indicator")).toContainText("Cut: 1");
    await expect(tile("GitHub")).toBeVisible();
    await expect(tile("Wikipedia")).toHaveCount(0);

    await toast().getByRole("button", { name: "Undo" }).click();
    await expect(toast()).toContainText("Undone");
    await expect(tile("GitHub")).toHaveCount(0);
    await page.getByTestId("breadcrumbs").getByRole("button").first().click();
    await expect(tile("GitHub")).toBeVisible();
    expect(await tileTitles()).toEqual(before);
    await expect(page.getByTestId("cut-indicator")).toContainText("Cut: 1");
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(pageErrors).toEqual([]);
  });
});

test.describe("toast placement and dismissal", () => {
  const copyToast = async () => {
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async () => {} },
      });
    });
    await tile("Reading list").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy" }).click();
    await expect(toast()).toContainText("Copied 3 links");
  };

  const boxOf = async (locator: ReturnType<typeof toast>) => {
    const box = await locator.boundingBox();
    if (!box) throw new Error("element not visible");
    return box;
  };

  test("hover and focus pause independently, whichever ends first", async () => {
    const start = new Date("2026-01-01T00:00:00Z");
    await page.clock.install({ time: start });
    await page.clock.pauseAt(start);
    const dismissButton = toast().getByRole("button", { name: "Dismiss" });

    // hover + focus: leaving with the mouse keeps it paused while focus remains.
    await copyToast();
    await toast().hover();
    await dismissButton.focus();
    await page.mouse.move(2, 2);
    await page.clock.fastForward(5000);
    await expect(toast()).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.clock.fastForward(1000);
    await expect(toast()).toBeVisible();
    await page.clock.fastForward(2000);
    await expect(toast()).toHaveCount(0);

    // focus + hover: blurring keeps it paused while the pointer remains on it.
    await copyToast();
    await dismissButton.focus();
    await toast().hover();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.clock.fastForward(5000);
    await expect(toast()).toBeVisible();
    await page.mouse.move(2, 2);
    await page.clock.fastForward(1000);
    await expect(toast()).toBeVisible();
    await page.clock.fastForward(2000);
    await expect(toast()).toHaveCount(0);
  });

  test("toast stays above large dock icons", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setMockConfig(page, { icons: { size: "large" } });
    await copyToast();
    const dock = page.getByTestId("dock");
    await expect(dock.locator(".tile-icon").first()).toHaveCSS("width", "96px");
    const dockBox = await boxOf(dock);
    const toastBox = await boxOf(toast());
    const gap = dockBox.y - (toastBox.y + toastBox.height);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(24);
  });

  test("toast stays above a compact dock", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 720 });
    await copyToast();
    const dock = page.getByTestId("dock");
    await expect(dock.locator(".tile-icon").first()).toHaveCSS("width", "64px");
    const dockBox = await boxOf(dock);
    const toastBox = await boxOf(toast());
    const gap = dockBox.y - (toastBox.y + toastBox.height);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(24);
  });

  test("toast sits near the bottom edge when the dock is hidden", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setMockConfig(page, { dock: { enabled: false } });
    await expect(page.getByTestId("dock")).toHaveCount(0);
    await copyToast();
    const toastBox = await boxOf(toast());
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("no viewport");
    const gap = viewport.height - (toastBox.y + toastBox.height);
    expect(gap).toBeGreaterThanOrEqual(8);
    expect(gap).toBeLessThanOrEqual(24);
  });
});

test.describe("copy and clipboard", () => {
  test("Copy writes the links to the system clipboard and says so", async () => {
    await page.evaluate(() => {
      const written: string[] = [];
      Object.defineProperty(window, "__written", { value: written });
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            written.push(text);
          },
        },
      });
    });
    await tile("Reading list").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy" }).click();
    await expect(toast()).toContainText("Copied 3 links");
    expect(
      await page.evaluate(() => (window as unknown as { __written: string[] }).__written),
    ).toEqual(["https://www.smashingmagazine.com\nhttps://alistapart.com\nhttps://lobste.rs"]);

    await page.keyboard.press("Escape");
    await tile("GitHub").click({ modifiers: ["Shift"] });
    await page.keyboard.press("ControlOrMeta+c");
    await expect(toast()).toContainText("Copied 1 link");
    // The in-page clipboard still pastes copies.
    await tile("News").click();
    await page.keyboard.press("ControlOrMeta+v");
    await expect(tile("GitHub")).toBeVisible();
  });

  test("a partial paste failure still offers Undo and keeps the clipboard for retrying", async () => {
    await tile("Development").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy" }).click();
    await tile("Empty folder").click();
    await expect(page.getByTestId("empty-folder")).toBeVisible();

    // Let the folder copy itself be created, then reject its first child.
    await page.evaluate(() => {
      window.__tesseraFailCreateAfter = 1;
    });
    await page.keyboard.press("ControlOrMeta+v");
    await expect(toast()).toContainText("Pasted: Development");
    await expect(toast().getByRole("button", { name: "Undo" })).toBeVisible();

    await toast().getByRole("button", { name: "Undo" }).click();
    await expect(toast()).toContainText("Undone");
    await expect(page.getByTestId("empty-folder")).toBeVisible();

    await page.evaluate(() => {
      delete window.__tesseraFailCreateAfter;
    });
    await page.keyboard.press("ControlOrMeta+v");
    await expect(tile("Development")).toBeVisible();
    await tile("Development").click();
    await expect(tile("TypeScript Handbook")).toBeVisible();
  });

  test("a pending Cut is shown in the top bar; paste there or forget it", async () => {
    await expect(page.getByTestId("cut-indicator")).toHaveCount(0);
    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Cut" }).click();
    const chip = page.getByTestId("cut-indicator");
    await expect(chip).toContainText("Cut: 1 · Paste here");

    await tile("Reading list").click();
    await page.getByTestId("cut-paste").click();
    await expect(tile("GitHub")).toBeVisible();
    await expect(chip).toHaveCount(0);

    await page.getByTestId("breadcrumbs").getByRole("button").first().click();
    await tile("Wikipedia").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Cut" }).click();
    await expect(chip).toBeVisible();
    await page.getByTestId("cut-clear").click();
    await expect(chip).toHaveCount(0);

    await tile("Wikipedia").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Cut" }).click();
    await page.getByTestId("cut-paste").focus();
    await page.keyboard.press("Escape");
    await expect(chip).toHaveCount(0);
  });
});

test.describe("menus", () => {
  test("Open all counts nested bookmarks and asks before opening more than 15", async () => {
    await tile("Development").click({ button: "right" });
    await expect(menu().getByRole("menuitem", { name: "Open all bookmarks (17)" })).toBeVisible();
    await menu().getByRole("menuitem", { name: "Open all bookmarks (17)" }).click();
    const confirm = page.getByTestId("open-many-dialog");
    await expect(confirm).toContainText("Open 17 pages at once?");
    await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(confirm).toHaveCount(0);
    expect(await opened()).toEqual([]);

    await tile("Development").click({ button: "right" });
    await menu().getByRole("menuitem", { name: "Open all bookmarks (17)" }).click();
    await page.getByTestId("open-many-dialog").getByRole("button", { name: "Open" }).click();
    expect(await opened()).toHaveLength(17);

    // Small folders open straight away.
    await tile("Reading list").click({ button: "right" });
    await menu().getByRole("menuitem", { name: "Open all bookmarks (3)" }).click();
    await expect(page.getByTestId("open-many-dialog")).toHaveCount(0);
    expect(await opened()).toHaveLength(20);
  });

  test("a skipped link shows a localized toast while the other tabs still open", async () => {
    // The mock platform refuses the middle link of the folder.
    await page.evaluate(() => {
      window.__tesseraRejectedUrls = ["https://alistapart.com"];
    });
    await tile("Reading list").click({ button: "right" });
    await menu().getByRole("menuitem", { name: "Open all bookmarks (3)" }).click();

    await expect(page.getByTestId("open-many-dialog")).toHaveCount(0);
    await expect(toast()).toContainText("Couldn't open 1 link");
    await expect(page.getByRole("status")).toContainText("Couldn't open 1 link");
    expect(await opened()).toEqual([
      { url: "https://www.smashingmagazine.com", target: "tab" },
      { url: "https://lobste.rs", target: "tab" },
    ]);

    // Cancelling a large-group dialog opens nothing.
    await page.evaluate(() => {
      window.__tesseraRejectedUrls = [];
    });
    await tile("Development").click({ button: "right" });
    await menu().getByRole("menuitem", { name: "Open all bookmarks (17)" }).click();
    const confirm = page.getByTestId("open-many-dialog");
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toHaveCount(0);
    expect(await opened()).toHaveLength(2);
  });

  test("Move to… filters folders, excludes invalid targets, and can be undone", async () => {
    const before = await tileTitles();
    await tile("Development").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to…" }).click();
    const dialog = page.getByTestId("move-dialog");
    await expect(dialog).toBeVisible();
    const options = dialog.getByRole("option");
    // The folder itself and everything inside it are not offered, nor the folder it already is in.
    await expect(options.filter({ hasText: /^Development$/ })).toHaveCount(0);
    await expect(options.filter({ hasText: /^Frontend$/ })).toHaveCount(0);
    await expect(options.filter({ hasText: /^CSS$/ })).toHaveCount(0);
    await expect(options.filter({ hasText: /^Bookmarks Bar$/ })).toHaveCount(0);
    await expect(options.filter({ hasText: /^Reading list$/ })).toHaveCount(1);

    await dialog.getByPlaceholder("Find a folder").fill("pers");
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText("Personal");
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(tile("Development")).toHaveCount(0);
    await expect(toast()).toContainText("Moved: Development");

    await page.keyboard.press("ControlOrMeta+z");
    await expect(tile("Development")).toBeVisible();
    expect(await tileTitles()).toEqual(before);
  });

  test("opening a mixed selection from a folder or bookmark menu uses the same pages", async () => {
    await tile("Development").click();
    await expect(page.getByTestId("breadcrumbs")).toContainText("Development");
    for (const name of ["Go", "Rust"]) {
      await tile(name).click({ button: "right" });
      await page.getByRole("menuitem", { name: "Delete…" }).click();
      await page.getByTestId("delete-dialog").getByRole("button", { name: "Delete" }).click();
      await expect(tile(name)).toHaveCount(0);
    }
    await page.getByTestId("breadcrumbs").getByRole("button", { name: "Bookmarks Bar" }).click();
    await expect(tile("Development")).toBeVisible();

    // 15 nested bookmarks left in Development + 1 individual bookmark.
    await tile("Development").click({ modifiers: ["Shift"] });
    await tile("GitHub").click({ modifiers: ["Shift"] });
    await expect(main().locator("[data-selected]")).toHaveCount(2);

    await tile("Development").click({ button: "right" });
    const folderOpen = menu().getByRole("menuitem", { name: "Open all bookmarks (16)" });
    await expect(folderOpen).toBeVisible();
    await folderOpen.click();
    const folderConfirm = page.getByTestId("open-many-dialog");
    await expect(folderConfirm).toContainText("Open 16 pages at once?");
    await folderConfirm.getByRole("button", { name: "Cancel" }).click();
    await expect(folderConfirm).toHaveCount(0);
    expect(await opened()).toEqual([]);

    await tile("Development").click({ button: "right" });
    await menu().getByRole("menuitem", { name: "Open all bookmarks (16)" }).click();
    await page.getByTestId("open-many-dialog").getByRole("button", { name: "Open" }).click();
    const folderUrls = (await opened()).map((entry) => entry.url);
    expect(folderUrls).toHaveLength(16);
    expect(new Set(folderUrls).size).toBe(16);
    expect(folderUrls).toContain("https://github.com");

    await page.evaluate(() => {
      window.__tesseraOpenedTabs = [];
    });
    await tile("GitHub").click({ button: "right" });
    await menu().getByRole("menuitem", { name: "Open in new tab" }).click();
    const bookmarkConfirm = page.getByTestId("open-many-dialog");
    await expect(bookmarkConfirm).toContainText("Open 16 pages at once?");
    await bookmarkConfirm.getByRole("button", { name: "Cancel" }).click();
    await expect(bookmarkConfirm).toHaveCount(0);
    expect(await opened()).toEqual([]);

    await tile("GitHub").click({ button: "right" });
    await menu().getByRole("menuitem", { name: "Open in new tab" }).click();
    await page.getByTestId("open-many-dialog").getByRole("button", { name: "Open" }).click();
    const bookmarkUrls = (await opened()).map((entry) => entry.url);
    expect(bookmarkUrls).toEqual(folderUrls);
  });

  test("15 pages in a mixed selection open without a confirmation dialog", async () => {
    await tile("Development").click();
    await expect(page.getByTestId("breadcrumbs")).toContainText("Development");
    for (const name of ["Go", "Rust", "npm"]) {
      await tile(name).click({ button: "right" });
      await page.getByRole("menuitem", { name: "Delete…" }).click();
      await page.getByTestId("delete-dialog").getByRole("button", { name: "Delete" }).click();
      await expect(tile(name)).toHaveCount(0);
    }
    await page.getByTestId("breadcrumbs").getByRole("button", { name: "Bookmarks Bar" }).click();
    await expect(tile("Development")).toBeVisible();

    // 14 nested bookmarks left in Development + 1 individual bookmark = 15.
    await tile("Development").click({ modifiers: ["Shift"] });
    await tile("GitHub").click({ modifiers: ["Shift"] });
    await expect(main().locator("[data-selected]")).toHaveCount(2);

    await tile("Development").click({ button: "right" });
    await menu().getByRole("menuitem", { name: "Open all bookmarks (15)" }).click();
    await expect(page.getByTestId("open-many-dialog")).toHaveCount(0);
    const folderUrls = (await opened()).map((entry) => entry.url);
    expect(folderUrls).toHaveLength(15);
    expect(folderUrls).toContain("https://github.com");

    await page.evaluate(() => {
      window.__tesseraOpenedTabs = [];
    });
    await tile("GitHub").click({ button: "right" });
    await menu().getByRole("menuitem", { name: "Open in new tab" }).click();
    await expect(page.getByTestId("open-many-dialog")).toHaveCount(0);
    expect((await opened()).map((entry) => entry.url)).toEqual(folderUrls);
  });

  test("a selected descendant inside a selected folder is not duplicated", async () => {
    await tile("Development").click();
    await expect(page.getByTestId("breadcrumbs")).toContainText("Development");
    const frontendId = await tile("Frontend").getAttribute("data-node-id");
    if (!frontendId) throw new Error("Frontend tile has no id");

    // Keep Development open in the grid while the dock shows Frontend's own children.
    await setMockConfig(page, { dock: { enabled: true, folderId: frontendId } });
    await expect(page.getByTestId("breadcrumbs")).toContainText("Development");
    await expect(dockTile("Vite")).toBeVisible();

    await tile("Frontend").click({ modifiers: ["Shift"] });
    await dockTile("Vite").click({ modifiers: ["Shift"] });
    await expect(main().locator("[data-selected]")).toHaveCount(1);
    await expect(page.getByTestId("dock").locator("[data-selected]")).toHaveCount(1);

    await tile("Frontend").click({ button: "right" });
    await expect(menu().getByRole("menuitem", { name: "Open all bookmarks (6)" })).toBeVisible();
    await menu().getByRole("menuitem", { name: "Open all bookmarks (6)" }).click();
    const folderUrls = (await opened()).map((entry) => entry.url);
    expect(folderUrls).toHaveLength(6);
    expect(folderUrls.filter((url) => url === "https://vite.dev")).toHaveLength(1);

    await page.evaluate(() => {
      window.__tesseraOpenedTabs = [];
    });
    await dockTile("Vite").click({ button: "right" });
    await menu().getByRole("menuitem", { name: "Open in new tab" }).click();
    await expect(page.getByTestId("open-many-dialog")).toHaveCount(0);
    const bookmarkUrls = (await opened()).map((entry) => entry.url);
    expect(bookmarkUrls).toEqual(folderUrls);
    expect(bookmarkUrls.filter((url) => url === "https://vite.dev")).toHaveLength(1);
  });

  test("a selection made by a right-click does not outlive the menu", async () => {
    await tile("GitHub").click({ button: "right" });
    await expect(main().locator("[data-selected]")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(menu()).toHaveCount(0);
    await expect(main().locator("[data-selected]")).toHaveCount(0);
    await page.keyboard.press("Backspace");
    // Focus is back on the tile, so Delete acts on it alone; no selection was left behind.
    await expect(page.getByTestId("delete-dialog")).toContainText("Delete “GitHub”?");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("delete-dialog")).toHaveCount(0);

    // A selection that existed before stays, and so does one whose menu item was used.
    await tile("GitHub").click({ modifiers: ["Shift"] });
    await tile("GitHub").click({ button: "right" });
    await page.keyboard.press("Escape");
    await expect(main().locator("[data-selected]")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await tile("Wikipedia").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy" }).click();
    await expect(main().locator("[data-selected]")).toHaveCount(1);
  });
});
