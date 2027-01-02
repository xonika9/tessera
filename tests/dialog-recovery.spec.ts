import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import {
  createBarBookmarks,
  launchExtension,
  nextFrames,
  tileByLabel,
  waitForTiles,
} from "./helpers";

let context: BrowserContext;
let page: Page;

async function seedTwoBookmarks() {
  const launched = await launchExtension();
  context = launched.context;
  page = await context.newPage();
  await page.goto(`chrome-extension://${launched.extensionId}/newtab.html`);
  const [targetId] = await createBarBookmarks(page, [
    { title: "Vanishing target", url: "https://example.com/vanishing" },
    { title: "Keep target", url: "https://example.com/keep" },
  ]);
  await expect(tileByLabel(page, "Vanishing target")).toBeVisible();
  await expect(tileByLabel(page, "Keep target")).toBeVisible();
  await waitForTiles(page);
  const other = await context.newPage();
  await other.goto(`chrome-extension://${launched.extensionId}/newtab.html`);
  await waitForTiles(other);
  return { targetId, other };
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
  const { targetId, other } = await seedTwoBookmarks();
  const dialog = await openIconDialog(page, "Vanishing target");

  await other.evaluate((id) => chrome.bookmarks.remove(id), targetId);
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

test("deleting the bookmark behind BookmarkDialog clears it and restores focus", async () => {
  const { targetId, other } = await seedTwoBookmarks();
  await tileByLabel(page, "Vanishing target").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit…" }).click();
  const dialog = page.getByTestId("bookmark-dialog");
  await expect(dialog).toBeVisible();

  await other.evaluate((id) => chrome.bookmarks.remove(id), targetId);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("search-button")).toBeFocused();
});

test("deleting the folder behind FolderDialog clears it and restores focus", async () => {
  const { other } = await seedTwoBookmarks();
  const folderId = await page.evaluate(async () => {
    const [root] = await chrome.bookmarks.getTree();
    const bar = root?.children?.[0];
    if (!bar) throw new Error("missing bookmarks bar");
    return (await chrome.bookmarks.create({ parentId: bar.id, title: "Vanishing folder" })).id;
  });
  const folder = tileByLabel(page, "Vanishing folder");
  await expect(folder).toBeVisible();
  await folder.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit…" }).click();
  const dialog = page.getByTestId("folder-dialog");
  await expect(dialog).toBeVisible();

  await other.evaluate((id) => chrome.bookmarks.remove(id), folderId);
  await expect(dialog).toHaveCount(0);
  await expect(folder).toHaveCount(0);
  await expect(page.getByTestId("search-button")).toBeFocused();
});

test("deleting the bookmark behind MoveDialog clears it and restores focus", async () => {
  const { targetId, other } = await seedTwoBookmarks();
  await tileByLabel(page, "Vanishing target").focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Move to…" }).click();
  const dialog = page.getByTestId("move-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Move “Vanishing target” to…");

  await other.evaluate((id) => chrome.bookmarks.remove(id), targetId);
  await expect(dialog).toHaveCount(0);
  await expect(tileByLabel(page, "Vanishing target")).toHaveCount(0);
  await expect(page.getByTestId("search-button")).toBeFocused();
});

test("deleting the bookmark behind DeleteDialog clears it and restores focus", async () => {
  const { targetId, other } = await seedTwoBookmarks();
  await tileByLabel(page, "Vanishing target").focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  const dialog = page.getByTestId("delete-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Delete “Vanishing target”?");

  await other.evaluate((id) => chrome.bookmarks.remove(id), targetId);
  await expect(dialog).toHaveCount(0);
  await expect(tileByLabel(page, "Vanishing target")).toHaveCount(0);
  await expect(page.getByTestId("search-button")).toBeFocused();
});

test("deleting one of two targets behind MoveDialog updates title and keeps parent excluded", async () => {
  const { targetId, other } = await seedTwoBookmarks();
  const barTitle = await page.evaluate(async () => {
    const [root] = await chrome.bookmarks.getTree();
    return root?.children?.[0]?.title ?? "";
  });
  expect(barTitle).not.toBe("");

  await tileByLabel(page, "Vanishing target").click({ modifiers: ["Shift"] });
  await tileByLabel(page, "Keep target").click({ modifiers: ["Shift"] });
  await expect(page.getByTestId("main").locator("[data-selected]")).toHaveCount(2);

  await tileByLabel(page, "Vanishing target").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to…" }).click();
  const dialog = page.getByTestId("move-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Move 2 items to…");
  await expect(dialog.getByRole("option").first()).toBeVisible();
  await expect(dialog.getByRole("option", { name: barTitle, exact: true })).toHaveCount(0);

  await other.evaluate((id) => chrome.bookmarks.remove(id), targetId);
  await expect(tileByLabel(page, "Vanishing target")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Move “Keep target” to…");
  await expect(dialog.getByRole("option").first()).toBeVisible();
  await expect(dialog.getByRole("option", { name: barTitle, exact: true })).toHaveCount(0);
});

test("switching rapidly to another dialog keeps the new dialog open", async () => {
  const { targetId, other } = await seedTwoBookmarks();
  const dialog = await openIconDialog(page, "Vanishing target");

  const removal = other.evaluate((id) => chrome.bookmarks.remove(id), targetId);
  await expect(dialog).toHaveCount(0);

  const nextDialog = await openIconDialog(page, "Keep target");
  await removal;
  await nextFrames(page);
  await expect(nextDialog).toBeVisible();
  await expect(nextDialog).toContainText("Keep target");

  await page.keyboard.press("Escape");
  await expect(nextDialog).toHaveCount(0);
});

for (const { item, dialogId, field } of [
  { item: "Add bookmark", dialogId: "bookmark-dialog", field: "url" },
  { item: "Add folder", dialogId: "folder-dialog", field: "title" },
]) {
  test(`a late save from a cancelled "${item}" dialog leaves the newer dialog open`, async () => {
    await seedTwoBookmarks();
    await page.bringToFront();
    await page.evaluate(() => {
      const create = chrome.bookmarks.create.bind(chrome.bookmarks);
      const w = window as Window & { __releaseCreate?: () => void };
      const gate = new Promise<void>((resolve) => {
        w.__releaseCreate = resolve;
      });
      chrome.bookmarks.create = ((input: Parameters<typeof chrome.bookmarks.create>[0]) =>
        gate.then(() => create(input))) as typeof chrome.bookmarks.create;
    });
    await page.getByTestId("main").click({ button: "right", position: { x: 700, y: 500 } });
    await page.getByRole("menuitem", { name: item }).click();
    const dialog = page.getByTestId(dialogId);
    await dialog.locator(`input[name="${field}"]`).fill("late.example");
    await page.keyboard.press("Enter");
    await expect(dialog.locator("button[type=submit]")).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    const newer = await openIconDialog(page, "Keep target");
    await page.evaluate(() =>
      (window as Window & { __releaseCreate?: () => void }).__releaseCreate?.(),
    );
    await expect(page.getByTestId("main").locator(".tile")).toHaveCount(3);
    await expect(newer).toBeVisible();
  });
}
