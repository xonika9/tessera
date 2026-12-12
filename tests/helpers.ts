import { resolve } from "node:path";
import { type BrowserContext, chromium, type Page, type Worker } from "@playwright/test";

const distPath = resolve(import.meta.dirname, "../dist");

export async function launchExtension(
  viewport = { width: 1440, height: 900 },
  locale = "en-US",
  deviceScaleFactor = 1,
): Promise<{ context: BrowserContext; extensionId: string; serviceWorker: Worker }> {
  // Pin the UI language so "auto" localization is deterministic on any host.
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    viewport,
    locale,
    deviceScaleFactor,
    args: [
      `--disable-extensions-except=${distPath}`,
      `--load-extension=${distPath}`,
      `--lang=${locale}`,
    ],
  });
  let [serviceWorker] = context.serviceWorkers();
  if (!serviceWorker) serviceWorker = await context.waitForEvent("serviceworker");
  return { context, extensionId: new URL(serviceWorker.url()).host, serviceWorker };
}

/** Waits until the grid rendered and every favicon color has been resolved. */
export async function waitForTiles(page: Page) {
  await page.waitForSelector('[data-testid="bookmark-tile"], [data-testid="empty-folder"]');
  await page.waitForFunction(() => !document.querySelector('[data-state="loading"]'));
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.images].map((img) =>
        img.complete ? null : new Promise((done) => img.addEventListener("load", done)),
      ),
    );
  });
}

/** Persists a partial config for the mock platform (localStorage) and reloads the page. */
export async function setMockConfig(page: Page, config: unknown) {
  await page.evaluate((value) => {
    localStorage.setItem("tessera:config", JSON.stringify(value));
  }, config);
  await page.reload();
  await waitForTiles(page);
}

/** The tile labelled exactly `label` in the main grid. */
export function tileByLabel(page: Page, label: string) {
  return page.getByTestId("main").locator('[data-testid="bookmark-tile"]', {
    has: page.locator(".tile-label", { hasText: new RegExp(`^${label}$`) }),
  });
}
