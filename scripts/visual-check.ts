import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

const distPath = resolve(import.meta.dirname, "../dist");
const outDir = resolve(import.meta.dirname, "../.artifacts");

async function main() {
  mkdirSync(outDir, { recursive: true });

  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    viewport: { width: 1440, height: 900 },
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
    await page.waitForSelector('[data-testid="bookmark-tile"]');
    const newtabShot = resolve(outDir, "newtab.png");
    await page.screenshot({ path: newtabShot });

    const popup = await context.newPage();
    await popup.setViewportSize({ width: 260, height: 220 });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const popupShot = resolve(outDir, "popup.png");
    await popup.screenshot({ path: popupShot });

    console.log("Saved screenshots:", { newtabShot, popupShot });
  } finally {
    await context.close();
  }
}

await main();
