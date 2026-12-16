import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { launchExtension, tileByLabel, waitForTiles } from "./helpers";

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
