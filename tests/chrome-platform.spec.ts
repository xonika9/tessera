import { expect, test } from "@playwright/test";
import { launchExtension, waitForTiles } from "./helpers";

test("real chrome.* adapter: uncached favicons fall back to domain text tiles", async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Example",
        url: "https://example.com",
      });
      const folder = await chrome.bookmarks.create({ parentId: bar.id, title: "Stuff" });
      await chrome.bookmarks.create({
        parentId: folder.id,
        title: "Org",
        url: "https://example.org",
      });
    });
    await waitForTiles(page);
    const main = page.getByTestId("main");
    await expect(main.getByTestId("bookmark-tile")).toHaveCount(2);
    // A fresh profile has no favicon for example.com → Chrome's placeholder is detected.
    await expect(main.locator(".tile-stem", { hasText: "example" })).toBeVisible();
    await expect(main.locator(".tile-badge")).toHaveCount(0);
    await expect(main.locator(".mini-letter")).toHaveText("e");
  } finally {
    await context.close();
  }
});
