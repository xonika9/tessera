import { deflateSync } from "node:zlib";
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
      if (
        url.includes("google.com/s2/favicons") &&
        url.includes(`domain_url=${encodeURIComponent("https://example.com/")}`)
      ) {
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

/** Solid-color PNG of `size`×`size` px, built by hand so tests need no image fixtures. */
function solidPng(size: number, [r, g, b]: [number, number, number]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.alloc(size * 3).fill(Buffer.from([r, g, b])),
  ]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: size }, () => row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", pixels),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test("real chrome.* adapter: small favicons become sharp online ones or keep their real pixels", async () => {
  const { context, extensionId } = await launchExtension();
  // sharp.test has a large online icon; small.test only a small one, so its 16 px favicon stays.
  await context.route(/^https:\/\/(sharp|small)\.test\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/favicon.png") {
      await route.fulfill({ contentType: "image/png", body: solidPng(16, [200, 30, 30]) });
    } else {
      await route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><title>t</title><link rel="icon" href="/favicon.png">',
      });
    }
  });
  const requested: string[] = [];
  await context.route(
    /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/,
    async (route) => {
      const url = route.request().url();
      requested.push(url);
      const size = url.includes("sharp.test") ? 128 : 16;
      await route.fulfill({ contentType: "image/png", body: solidPng(size, [30, 30, 200]) });
    },
  );
  try {
    const page = await context.newPage();
    // Visiting the sites stores their 16 px favicons in the browser's favicon database.
    for (const host of ["sharp.test", "small.test"]) {
      await page.goto(`https://${host}/`);
      await page.waitForTimeout(500);
    }
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Sharp",
        url: "https://sharp.test/",
      });
      await chrome.bookmarks.create({
        parentId: bar.id,
        title: "Small",
        url: "https://small.test/",
      });
    });
    await waitForTiles(page);
    const main = page.getByTestId("main");
    const sharp = main.getByRole("link", { name: "Sharp" }).locator(".tile-icon img");
    const small = main.getByRole("link", { name: "Small" }).locator(".tile-icon img");
    await expect(sharp).toHaveAttribute("src", /^data:image\/png/);
    // The 128 px online icon is what is shown, not the browser's 16 px favicon.
    await expect
      .poll(() => sharp.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBe(128);
    // Chrome serves the 16 px favicon as a blocky 32 px upscale: it is shrunk back to its
    // real 16 px so the tile scales it smoothly.
    await expect(small).toHaveAttribute("src", /^data:image\/png/);
    await expect
      .poll(() => small.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBe(16);
    expect(requested.some((url) => url.includes("sharp.test") && url.includes("sz=128"))).toBe(
      true,
    );
  } finally {
    await context.close();
  }
});
