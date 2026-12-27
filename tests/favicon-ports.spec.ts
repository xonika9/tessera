import { createServer } from "node:http";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import {
  createBarBookmarks,
  launchExtension,
  REAL_DB_NAME,
  readKv,
  solidPng,
  tileByLabel,
  waitForStoredFavicon,
  waitForStoredFaviconOnPage,
  waitForTiles,
} from "./helpers";

interface LocalIconServer {
  origin: string;
  port: number;
  setColor(color: [number, number, number]): void;
  close(): Promise<void>;
}

async function startLocalIconServer(initial: [number, number, number]): Promise<LocalIconServer> {
  let color = initial;
  let version = 1;
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    if (pathname.endsWith(".png")) {
      response.writeHead(200, {
        "content-type": "image/png",
        "cache-control": "no-store",
      });
      response.end(solidPng(64, color));
      return;
    }
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(
      `<!doctype html><title>Local service</title><link rel="icon" type="image/png" href="/icon-${version}.png">`,
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("local icon server has no port");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    port: address.port,
    setColor(next) {
      color = next;
      version += 1;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function visitToStoreFavicon(
  context: BrowserContext,
  extensionId: string,
  page: Page,
  origin: string,
  color: readonly [number, number, number],
) {
  await page.goto(`${origin}/`);
  await waitForStoredFavicon(context, extensionId, `${origin}/`, color);
}

async function tileIconColor(page: Page, name: string): Promise<[number, number, number]> {
  return tileByLabel(page, name)
    .locator(".tile-icon img")
    .evaluate((img) => {
      const image = img as HTMLImageElement;
      if (!image.complete || image.naturalWidth === 0) throw new Error("favicon not loaded");
      const canvas = document.createElement("canvas");
      canvas.width = 4;
      canvas.height = 4;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no 2d context");
      context.drawImage(image, 0, 0, 4, 4);
      const data = context.getImageData(1, 1, 1, 1).data;
      return [data[0] ?? 0, data[1] ?? 0, data[2] ?? 0] as [number, number, number];
    });
}

async function faviconCacheKeys(page: Page): Promise<string[]> {
  return Object.keys(await readKv(page, { dbName: REAL_DB_NAME, prefix: "favicon:" }));
}

test("real chrome.* adapter: local services on different ports keep separate cached favicons", async () => {
  const serverA = await startLocalIconServer([220, 40, 40]);
  const serverB = await startLocalIconServer([40, 70, 220]);
  const { context, extensionId } = await launchExtension();
  const localOrigins = [serverA.origin, serverB.origin];
  const externalRequests: string[] = [];
  await context.route(/^https?:\/\//, async (route) => {
    const url = route.request().url();
    if (localOrigins.some((origin) => url === origin || url.startsWith(`${origin}/`))) {
      await route.continue();
      return;
    }
    externalRequests.push(url);
    await route.abort();
  });

  const page = await context.newPage();
  const expectColor = async (
    name: string,
    matches: (r: number, g: number, b: number) => boolean,
  ) => {
    await expect
      .poll(async () => {
        const [r, g, b] = await tileIconColor(page, name);
        return matches(r, g, b);
      })
      .toBe(true);
  };

  try {
    for (const [origin, color] of [
      [serverA.origin, [220, 40, 40]],
      [serverB.origin, [40, 70, 220]],
    ] as const) {
      await visitToStoreFavicon(context, extensionId, page, origin, color);
    }
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await createBarBookmarks(page, [
      { title: "Local A", url: `${serverA.origin}/` },
      { title: "Local B", url: `${serverB.origin}/` },
    ]);
    const main = page.getByTestId("main");
    await expect(main.getByTestId("bookmark-tile")).toHaveCount(2);
    await waitForTiles(page);

    const isRed = (r: number, g: number, b: number) => r > 150 && g < 110 && b < 110;
    const isBlue = (r: number, g: number, b: number) => b > 150 && r < 110 && g < 140;
    const isGreen = (r: number, g: number, b: number) => g > 140 && r < 110 && b < 110;
    const keyA = `favicon:127.0.0.1:${serverA.port}`;
    const keyB = `favicon:127.0.0.1:${serverB.port}`;

    await expectColor("Local A", isRed);
    await expectColor("Local B", isBlue);
    const iconSources = await main
      .locator(".tile-icon img")
      .evaluateAll((images) => images.map((img) => (img as HTMLImageElement).src));
    expect(new Set(iconSources).size).toBe(2);
    const initialKeys = await faviconCacheKeys(page);
    expect(initialKeys).toEqual(expect.arrayContaining([keyA, keyB]));
    expect(initialKeys.every((key) => !key.includes("/"))).toBe(true);

    await page.reload();
    await waitForTiles(page);
    await expectColor("Local A", isRed);
    await expectColor("Local B", isBlue);
    expect(await faviconCacheKeys(page)).toEqual(expect.arrayContaining([keyA, keyB]));

    serverA.setColor([40, 180, 60]);
    const warm = await context.newPage();
    try {
      await warm.goto(`${serverA.origin}/`);
      // Poll from the already-open New Tab page: opening/closing another extension page
      // while it is open would reset its i18n UI language in headless Chromium.
      await waitForStoredFaviconOnPage(page, `${serverA.origin}/`, [40, 180, 60]);
    } finally {
      await warm.close();
    }

    await tileByLabel(page, "Local A").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Icon…" }).click();
    const dialog = page.getByTestId("icon-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Refresh favicon" }).click();
    await expectColor("Local A", isGreen);
    await expectColor("Local B", isBlue);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(await faviconCacheKeys(page)).toEqual(expect.arrayContaining([keyA, keyB]));
    expect(externalRequests).toEqual([]);
  } finally {
    await context.close();
    await serverA.close();
    await serverB.close();
  }
});
