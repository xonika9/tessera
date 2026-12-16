import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { launchExtension, tileByLabel, waitForTiles } from "./helpers";

let context: BrowserContext;
let page: Page;

async function seedTwoBookmarks() {
  const launched = await launchExtension();
  context = launched.context;
  page = await context.newPage();
  await page.goto(`chrome-extension://${launched.extensionId}/newtab.html`);
  const ids = await page.evaluate(async () => {
    const [root] = await chrome.bookmarks.getTree();
    const bar = root?.children?.[0];
    if (!bar) throw new Error("no bookmarks bar");
    const target = await chrome.bookmarks.create({
      parentId: bar.id,
      title: "Vanishing target",
      url: "https://example.com/vanishing",
    });
    const keep = await chrome.bookmarks.create({
      parentId: bar.id,
      title: "Keep target",
      url: "https://example.com/keep",
    });
    return { target: target.id, keep: keep.id };
  });
  await expect(tileByLabel(page, "Vanishing target")).toBeVisible();
  await expect(tileByLabel(page, "Keep target")).toBeVisible();
  await waitForTiles(page);
  const other = await context.newPage();
  await other.goto(`chrome-extension://${launched.extensionId}/newtab.html`);
  await waitForTiles(other);
  return { ids, other };
}

async function openIconDialog(target: Page, title: string) {
  await tileByLabel(target, title).focus();
  await target.keyboard.press("Shift+F10");
  await target.getByRole("menuitem", { name: "Icon…" }).click();
  const dialog = target.getByTestId("icon-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(title);
  return dialog;
}

test.afterEach(async () => {
  await context.close();
});

test("deleting the bookmark behind IconDialog clears it, restores focus, and unblocks keys", async () => {
  const { ids, other } = await seedTwoBookmarks();
  const dialog = await openIconDialog(page, "Vanishing target");

  await other.evaluate((id) => chrome.bookmarks.remove(id), ids.target);
  await expect(dialog).toHaveCount(0);
  await expect(tileByLabel(page, "Vanishing target")).toHaveCount(0);
  await expect(page.getByTestId("search-button")).toBeFocused();

  await page.keyboard.press("/");
  const overlay = page.getByTestId("search-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
  await expect(page.getByTestId("search-button")).toBeFocused();

  await page.keyboard.press("Tab");
  const focused = page.getByTestId("main").locator("[data-node-id]:focus");
  await expect(focused).toHaveCount(1);
  expect(await focused.locator(".tile-label").textContent()).toBe("Keep target");
});

test("switching rapidly to another dialog keeps the new dialog open", async () => {
  const { ids, other } = await seedTwoBookmarks();
  const dialog = await openIconDialog(page, "Vanishing target");

  const removal = other.evaluate((id) => chrome.bookmarks.remove(id), ids.target);
  await expect(dialog).toHaveCount(0);

  const nextDialog = await openIconDialog(page, "Keep target");
  await removal;
  await page.waitForTimeout(150);
  await expect(nextDialog).toBeVisible();
  await expect(nextDialog).toContainText("Keep target");

  await page.keyboard.press("Escape");
  await expect(nextDialog).toHaveCount(0);
});
