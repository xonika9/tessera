import { resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { type BrowserContext, chromium, type Page, type Worker } from "@playwright/test";

const distPath = resolve(import.meta.dirname, "../dist");

export const REAL_DB_NAME = "tessera";
export const MOCK_DB_NAME = "tessera:mock";
export const FAVICON_SERVICE_RE =
  /^https:\/\/(www\.google\.com\/s2\/favicons|[\w-]+\.gstatic\.com\/faviconV2|icons\.duckduckgo\.com\/ip3\/)/;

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

export async function launchMockNewTab() {
  const launched = await launchExtension();
  const page = await launched.context.newPage();
  await page.goto(`chrome-extension://${launched.extensionId}/newtab.html?mock=1`);
  await waitForTiles(page);
  return { ...launched, page };
}

export async function waitForTiles(page: Page) {
  await page.waitForSelector('[data-testid="bookmark-tile"], [data-testid="empty-folder"]');
  await page.waitForFunction(() => !document.querySelector('[data-state="loading"]'));
  await page.evaluate(async () => {
    await document.fonts.ready;

    // Keep diagnostics free of src/alt URLs (bookmarks and uploaded icons use data URLs).
    const describe = (img: HTMLImageElement) => {
      const alt = (img.getAttribute("alt") ?? "")
        .replace(/\b(?:https?|data|blob|chrome-extension):\S*/gi, "[url]")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80);
      return alt ? `alt="${alt}"` : "without alt";
    };

    await new Promise<void>((resolve, reject) => {
      const pending = new Map<HTMLImageElement, () => void>();
      let observer: MutationObserver | undefined;
      let settled = false;

      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        observer?.disconnect();
        for (const cleanup of pending.values()) cleanup();
        pending.clear();
        if (error) reject(error);
        else resolve();
      };

      const fail = (img: HTMLImageElement, reason: string) => {
        finish(new Error(`Broken image (${describe(img)}): ${reason}`));
      };

      const settle = (img: HTMLImageElement, event: "load" | "error") => {
        const cleanup = pending.get(img);
        if (!cleanup || settled) return;
        cleanup();
        pending.delete(img);
        if (event === "error" || img.naturalWidth === 0) {
          fail(
            img,
            event === "error" ? "failed to load (error event)" : "empty image (naturalWidth=0)",
          );
          return;
        }
        if (pending.size === 0) finish();
      };

      const track = (img: HTMLImageElement) => {
        const onLoad = () => settle(img, "load");
        const onError = () => settle(img, "error");
        img.addEventListener("load", onLoad);
        img.addEventListener("error", onError);
        pending.set(img, () => {
          img.removeEventListener("load", onLoad);
          img.removeEventListener("error", onError);
        });
      };

      const scan = () => {
        if (settled) return;
        const images = new Set(document.images);
        for (const [img, cleanup] of [...pending]) {
          if (!img.isConnected || !images.has(img)) {
            cleanup();
            pending.delete(img);
          }
        }
        for (const img of images) {
          if (pending.has(img)) continue;
          if (img.complete) {
            if (img.naturalWidth === 0) {
              fail(img, "already broken (complete with naturalWidth=0)");
              return;
            }
            continue;
          }
          track(img);
        }
        if (pending.size === 0) finish();
      };

      observer = new MutationObserver(scan);
      observer.observe(document.documentElement, { childList: true, subtree: true });
      scan();
    });
  });
}

export async function setMockConfig(page: Page, config: unknown) {
  await page.evaluate((value) => {
    localStorage.setItem("tessera:config", JSON.stringify(value));
  }, config);
  await page.reload();
  await waitForTiles(page);
}

export function tileByLabel(page: Page, label: string, containerTestId = "main") {
  return page.getByTestId(containerTestId).locator('[data-testid="bookmark-tile"]', {
    has: page.locator(".tile-label", { hasText: new RegExp(`^${label}$`) }),
  });
}

export function createBarBookmarks<const T extends readonly { title: string; url: string }[]>(
  page: Page,
  items: T,
) {
  return page.evaluate(
    async (bookmarks) => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      const ids: string[] = [];
      for (const { title, url } of bookmarks) {
        ids.push((await chrome.bookmarks.create({ parentId: bar.id, title, url })).id);
      }
      return ids;
    },
    items as readonly { title: string; url: string }[],
  ) as Promise<{ [K in keyof T]: string }>;
}

export function colorToSrgb(page: Page, color: string) {
  return page.evaluate((css) => {
    // Computed colors can be `oklch(...)`: a 1x1 canvas turns any of them into sRGB bytes.
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a };
  }, color);
}

export function solidPng(size: number, [r, g, b]: [number, number, number]): Buffer {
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

export async function seedWallpaper(page: Page, stops = ["#f2b36b", "#e0607e", "#4b3f8f"]) {
  const dbName = new URL(page.url()).searchParams.get("mock") === "1" ? MOCK_DB_NAME : REAL_DB_NAME;
  await page.evaluate(
    async ({ colors, dbName }) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1440;
      canvas.height = 900;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no 2d context");
      const gradient = ctx.createLinearGradient(0, 0, 1440, 900);
      colors.forEach((color, i) => {
        gradient.addColorStop(i / (colors.length - 1), color);
      });
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1440, 900);
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = `rgba(255, 255, 255, ${0.04 + (i % 4) * 0.02})`;
        ctx.beginPath();
        ctx.arc((i * 211) % 1440, (i * 137) % 900, 60 + ((i * 47) % 180), 0, Math.PI * 2);
        ctx.fill();
      }
      const blob = await new Promise<Blob>((done, fail) =>
        canvas.toBlob((b) => (b ? done(b) : fail(new Error("toBlob failed"))), "image/png"),
      );
      await new Promise<void>((done, fail) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => request.result.createObjectStore("kv");
        request.onerror = () => fail(request.error);
        request.onsuccess = () => {
          const tx = request.result.transaction("kv", "readwrite");
          tx.objectStore("kv").put(blob, "wallpaper");
          tx.oncomplete = () => {
            request.result.close();
            done();
          };
          tx.onerror = () => fail(tx.error);
        };
      });
    },
    { colors: stops, dbName },
  );
}
