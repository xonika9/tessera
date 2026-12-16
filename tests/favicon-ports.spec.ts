import { createServer } from "node:http";
import { expect, type Page, test } from "@playwright/test";
import { launchExtension, solidPng, tileByLabel, waitForTiles } from "./helpers";

interface LocalIconServer {
  origin: string;
  port: number;
  setColor(color: [number, number, number]): void;
  close(): Promise<void>;
}

/** Minimal local web service with a solid-color PNG icon and a cache-busting icon URL. */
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
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open("tessera", 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const store = open.result.transaction("kv", "readonly").objectStore("kv");
          const keys = store.getAllKeys(IDBKeyRange.bound("favicon:", "favicon:\uffff"));
          keys.onsuccess = () => resolve(keys.result.map(String));
          keys.onerror = () => reject(keys.error);
        };
      }),
  );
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
    // Visit both services so Chromium's favicon database stores each page URL's icon.
    for (const origin of localOrigins) {
      await page.goto(`${origin}/`);
      await page.waitForTimeout(500);
    }
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.evaluate(async (urls) => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      await chrome.bookmarks.create({ parentId: bar.id, title: "Local A", url: `${urls[0]}/` });
      await chrome.bookmarks.create({ parentId: bar.id, title: "Local B", url: `${urls[1]}/` });
    }, localOrigins);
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

    // Both icons survive a reload from the per-port cache entries.
    await page.reload();
    await waitForTiles(page);
    await expectColor("Local A", isRed);
    await expectColor("Local B", isBlue);
    expect(await faviconCacheKeys(page)).toEqual(expect.arrayContaining([keyA, keyB]));

    // Change only service A's icon and refresh Chromium's favicon for its page.
    serverA.setColor([40, 180, 60]);
    const warm = await context.newPage();
    await warm.goto(`${serverA.origin}/`);
    await warm.waitForTimeout(600);
    await warm.close();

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
