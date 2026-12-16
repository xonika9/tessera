import { expect, type Page, test } from "@playwright/test";
import { launchExtension, waitForTiles } from "./helpers";

interface BookmarkEvents {
  created: string[];
  changed: string[];
  moved: string[];
  removed: string[];
}

/** Reads id/title pairs so a test can assert the raw Chrome bookmarks were never rewritten. */
async function readNodeTitle(page: Page, id: string): Promise<string | undefined> {
  return page.evaluate(async (nodeId) => {
    const [node] = await chrome.bookmarks.get(nodeId);
    return node?.title;
  }, id);
}

test("untitled folders use localized fallbacks across the New Tab page without changing Chrome bookmarks", async () => {
  test.setTimeout(60_000);
  const { context, extensionId, serviceWorker } = await launchExtension();
  try {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await waitForTiles(page);

    const ids = await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      for (const child of bar.children ?? []) await chrome.bookmarks.removeTree(child.id);
      const whitespace = await chrome.bookmarks.create({ parentId: bar.id, title: "   " });
      await chrome.bookmarks.create({
        parentId: whitespace.id,
        title: "Example",
        url: "https://example.com/",
      });
      const empty = await chrome.bookmarks.create({ parentId: bar.id, title: "" });
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Loose link",
        url: "https://example.org/",
      });
      return { whitespace: whitespace.id, empty: empty.id };
    });

    const main = page.getByTestId("main");
    await expect(main.getByTestId("bookmark-tile")).toHaveCount(3);
    await waitForTiles(page);

    await serviceWorker.evaluate(() => {
      const events: BookmarkEvents = { created: [], changed: [], moved: [], removed: [] };
      (
        globalThis as unknown as { __tesseraBookmarkEvents?: BookmarkEvents }
      ).__tesseraBookmarkEvents = events;
      chrome.bookmarks.onCreated.addListener((id) => events.created.push(id));
      chrome.bookmarks.onChanged.addListener((id) => events.changed.push(id));
      chrome.bookmarks.onMoved.addListener((id) => events.moved.push(id));
      chrome.bookmarks.onRemoved.addListener((id) => events.removed.push(id));
    });

    const whitespaceTile = main.locator(`[data-node-id="${ids.whitespace}"]`);
    const emptyTile = main.locator(`[data-node-id="${ids.empty}"]`);

    // English: visible tile labels, accessible names with link counts, breadcrumb, raw edit input.
    await expect(whitespaceTile.locator(".tile-label")).toHaveText("Untitled folder");
    await expect(whitespaceTile).toHaveAccessibleName("Untitled folder, folder, 1 bookmark");
    await expect(emptyTile.locator(".tile-label")).toHaveText("Untitled folder");
    await expect(emptyTile).toHaveAccessibleName("Untitled folder, folder, empty");

    await whitespaceTile.click();
    await expect(main).toHaveAttribute("data-folder-id", ids.whitespace);
    await expect(page.getByTestId("breadcrumbs").locator('[aria-current="location"]')).toHaveText(
      "Untitled folder",
    );
    await page.keyboard.press("Escape");
    await expect(main.getByTestId("bookmark-tile")).toHaveCount(3);

    await whitespaceTile.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Edit…" }).click();
    const folderDialog = page.getByTestId("folder-dialog");
    await expect(folderDialog.getByLabel("Name")).toHaveValue("   ");
    await page.keyboard.press("Escape");
    await expect(folderDialog).toHaveCount(0);

    // English search: untitled folders are findable by their fallback and show it in result paths.
    await page.getByTestId("search-button").click();
    const overlay = page.getByTestId("search-overlay");
    await page.getByRole("combobox").fill("untitled");
    const untitledRows = overlay.getByRole("option").filter({ hasText: "Untitled folder" });
    await expect(untitledRows).toHaveCount(2);
    await expect(untitledRows.first()).toContainText("Folder");
    await page.getByRole("combobox").fill("example.com");
    const exampleRow = overlay.getByRole("option").filter({ hasText: "Example" }).first();
    await expect(exampleRow).toContainText("Untitled folder");
    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);

    // English folder picker.
    await main.getByRole("link", { name: "Loose link" }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to…" }).click();
    const moveDialog = page.getByTestId("move-dialog");
    await expect(
      moveDialog.getByRole("option").filter({ hasText: /^Untitled folder$/ }),
    ).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(moveDialog).toHaveCount(0);

    // Russian: the same fallback updates live across all surfaces.
    await serviceWorker.evaluate(() => chrome.storage.local.set({ config: { language: "ru" } }));
    await expect(whitespaceTile.locator(".tile-label")).toHaveText("Папка без названия");
    await expect(whitespaceTile).toHaveAccessibleName("Папка без названия, папка, 1 закладка");
    await expect(emptyTile.locator(".tile-label")).toHaveText("Папка без названия");
    await expect(emptyTile).toHaveAccessibleName("Папка без названия, папка, пусто");

    await whitespaceTile.click();
    await expect(main).toHaveAttribute("data-folder-id", ids.whitespace);
    await expect(page.getByTestId("breadcrumbs").locator('[aria-current="location"]')).toHaveText(
      "Папка без названия",
    );
    await page.keyboard.press("Escape");
    await expect(main.getByTestId("bookmark-tile")).toHaveCount(3);

    await whitespaceTile.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Изменить…" }).click();
    await expect(page.getByTestId("folder-dialog").getByLabel("Название")).toHaveValue("   ");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("folder-dialog")).toHaveCount(0);

    await page.getByTestId("search-button").click();
    await page.getByRole("combobox").fill("папка");
    const russianRows = overlay.getByRole("option").filter({ hasText: "Папка без названия" });
    await expect(russianRows).toHaveCount(2);
    await expect(russianRows.first()).toContainText("Папка");
    await page.getByRole("combobox").fill("example.com");
    const russianExample = overlay.getByRole("option").filter({ hasText: "Example" }).first();
    await expect(russianExample).toContainText("Папка без названия");
    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);

    await main.getByRole("link", { name: "Loose link" }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Переместить в…" }).click();
    await expect(
      page
        .getByTestId("move-dialog")
        .getByRole("option")
        .filter({ hasText: /^Папка без названия$/ }),
    ).toHaveCount(2);
    await page.keyboard.press("Escape");

    // The raw browser bookmark tree still holds the original whitespace/empty titles, with no writes.
    expect(await readNodeTitle(page, ids.whitespace)).toBe("   ");
    expect(await readNodeTitle(page, ids.empty)).toBe("");
    const events = await serviceWorker.evaluate(
      () =>
        (globalThis as unknown as { __tesseraBookmarkEvents?: BookmarkEvents })
          .__tesseraBookmarkEvents,
    );
    expect(events).toEqual({ created: [], changed: [], moved: [], removed: [] });
  } finally {
    await context.close();
  }
});

test("toolbar popup folder picker shows the fallback for an untitled folder in both locales", async () => {
  test.setTimeout(60_000);
  const { context, serviceWorker } = await launchExtension();
  try {
    const folderId = await serviceWorker.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      const folder = await chrome.bookmarks.create({ parentId: bar.id, title: "  " });
      return folder.id;
    });
    await context.route("https://tessera.test/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>Tessera test</title>" }),
    );
    const page = await context.newPage();
    await page.goto("https://tessera.test/article");

    const openPopup = async () => {
      const opened = context.waitForEvent("page");
      await serviceWorker.evaluate(() =>
        chrome.windows.create({
          url: chrome.runtime.getURL("popup.html"),
          type: "popup",
          width: 300,
          height: 260,
        }),
      );
      const popup = await opened;
      await popup.waitForURL(/popup\.html/);
      return popup;
    };

    let popup = await openPopup();
    await popup.getByRole("button", { name: "Bookmark current tab" }).click();
    await popup.getByTestId("popup-folder").click();
    await expect(popup.locator(`[role="option"][data-folder-id="${folderId}"]`)).toHaveText(
      "Untitled folder",
    );
    await popup.close();

    await serviceWorker.evaluate(() => chrome.storage.local.set({ config: { language: "ru" } }));
    popup = await openPopup();
    await popup.getByRole("button", { name: "Добавить вкладку в закладки" }).click();
    await popup.getByTestId("popup-folder").click();
    await expect(popup.locator(`[role="option"][data-folder-id="${folderId}"]`)).toHaveText(
      "Папка без названия",
    );
    await popup.close();
    await expect(page).toHaveURL("https://tessera.test/article");
  } finally {
    await context.close();
  }
});
