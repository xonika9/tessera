import { resolve } from "node:path";
import { chromium, expect, test } from "@playwright/test";

const distPath = resolve(import.meta.dirname, "../dist");

test("loads MV3 extension and renders newtab grid with mock fixture", async () => {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${distPath}`, `--load-extension=${distPath}`],
  });

  try {
    let [serviceWorker] = context.serviceWorkers();
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent("serviceworker");
    }
    const extensionId = new URL(serviceWorker.url()).host;

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/newtab.html?mock=1`);

    const tiles = page.getByTestId("bookmark-tile");
    await expect(tiles).toHaveCount(5);
  } finally {
    await context.close();
  }
});
