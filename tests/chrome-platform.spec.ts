import { expect, test } from "@playwright/test";
import { launchExtension, waitForTiles } from "./helpers";

/** Original test icon: a black square with a small red dot. */
const REMOTE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#000000"/><circle cx="50" cy="14" r="6" fill="#e0245e"/></svg>`;

test("real chrome.* adapter: placeholder favicons use the online fallback, private hosts stay local", async () => {
  const { context, extensionId } = await launchExtension();
  const requested: string[] = [];
  // Serve the favicon services locally: example.com has an icon, nothing else does.
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      const url = route.request().url();
      requested.push(url);
      if (url.includes("google.com/s2/favicons") && url.includes("domain=example.com")) {
        await route.fulfill({ status: 200, contentType: "image/svg+xml", body: REMOTE_ICON });
      } else {
        await route.fulfill({ status: 404, contentType: "image/png", body: "" });
      }
    },
  );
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
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Dev",
        url: "http://localhost:5173",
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
    await expect(main.getByTestId("bookmark-tile")).toHaveCount(3);
    // A fresh profile has no favicon for example.com → Chrome's placeholder is detected and
    // the online fallback supplies a black icon → graphite tile with the downloaded image.
    const example = main.getByRole("link", { name: "Example" }).locator(".tile-icon");
    await expect(example).toHaveAttribute("data-tone", "dark");
    await expect(example.locator("img")).toHaveAttribute("src", /^data:image\/svg\+xml/);
    // No icon anywhere → domain text; localhost is never sent to the services.
    await expect(main.locator(".tile-stem", { hasText: "localhost" })).toBeVisible();
    await expect(main.locator(".mini-letter")).toHaveText("e");
    expect(requested.some((url) => url.includes("example.org"))).toBe(true);
    expect(requested.filter((url) => url.includes("localhost"))).toEqual([]);
  } finally {
    await context.close();
  }
});
