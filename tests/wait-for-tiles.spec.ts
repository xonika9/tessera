import { expect, type Page, test } from "@playwright/test";
import { waitForTiles } from "./helpers";

const VALID_IMAGE =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

async function showFixture(
  page: Page,
  body: string,
  waitUntil: "load" | "domcontentloaded" = "load",
) {
  await page.setContent(
    `<!doctype html><html><body><div data-testid="bookmark-tile">${body}</div></body></html>`,
    { waitUntil },
  );
}

async function captureError(run: () => Promise<void>): Promise<string> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    return (error as Error).message;
  }
  throw new Error("Expected waitForTiles to reject");
}

test("waitForTiles resolves when every image loaded", async ({ page }) => {
  await showFixture(page, `<img alt="Valid icon" src="${VALID_IMAGE}">`);
  await waitForTiles(page);
});

test("waitForTiles fails fast on an already-broken image without leaking its URL", async ({
  page,
}) => {
  await showFixture(page, '<img alt="Broken tile" src="data:image/png;base64,AAAA">');
  await page.waitForFunction(() => {
    const img = document.querySelector("img");
    return Boolean(img?.complete && img.naturalWidth === 0);
  });

  const started = Date.now();
  const message = await captureError(() => waitForTiles(page));
  expect(Date.now() - started).toBeLessThan(5_000);
  expect(message).toMatch(/Broken image/);
  expect(message).toContain('alt="Broken tile"');
  expect(message).toMatch(/already broken/);
  expect(message).not.toContain("data:");
  expect(message).not.toContain("base64");
});

test("waitForTiles fails fast when a pending image errors", async ({ page }) => {
  let requestSeen!: () => void;
  const requested = new Promise<void>((resolve) => {
    requestSeen = resolve;
  });
  await page.route("https://wait-for-tiles.test/slow.png", async (route) => {
    requestSeen();
    await new Promise((done) => setTimeout(done, 200));
    await route.abort();
  });

  await showFixture(
    page,
    '<img alt="Delayed broken" src="https://wait-for-tiles.test/slow.png">',
    "domcontentloaded",
  );
  await requested;
  expect(await page.evaluate(() => document.querySelector("img")?.complete)).toBe(false);

  const started = Date.now();
  const message = await captureError(() => waitForTiles(page));
  expect(Date.now() - started).toBeLessThan(5_000);
  expect(message).toMatch(/Broken image/);
  expect(message).toContain('alt="Delayed broken"');
  expect(message).toMatch(/error event/);
  expect(message).not.toContain("wait-for-tiles.test");
  expect(message).not.toContain("slow.png");
});

test("waitForTiles tracks a replacement image when the pending element is swapped", async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requestSeen!: () => void;
  const requested = new Promise<void>((resolve) => {
    requestSeen = resolve;
  });
  let routeDone!: () => void;
  const routeFinished = new Promise<void>((resolve) => {
    routeDone = resolve;
  });
  await page.route("https://wait-for-tiles.test/first.png", async (route) => {
    try {
      requestSeen();
      await held;
      await route.abort();
    } catch {
      // The page may already be closing.
    } finally {
      routeDone();
    }
  });

  await showFixture(
    page,
    '<img alt="Original pending" src="https://wait-for-tiles.test/first.png">',
    "domcontentloaded",
  );
  await requested;

  const waiting = captureError(() => waitForTiles(page));
  await page.waitForFunction(
    () =>
      (window as unknown as { __tesseraWaitForTilesArmed?: boolean }).__tesseraWaitForTilesArmed,
  );
  await page.evaluate(() => {
    const old = document.querySelector("img");
    const replacement = document.createElement("img");
    replacement.alt = "Replacement broken";
    replacement.src = "data:image/png;base64,AAAA";
    old?.replaceWith(replacement);
  });

  const message = await waiting;
  release();
  await routeFinished;
  expect(message).toMatch(/Broken image/);
  expect(message).toContain('alt="Replacement broken"');
});

test("waitForTiles stops waiting when a pending image is removed from the DOM", async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requestSeen!: () => void;
  const requested = new Promise<void>((resolve) => {
    requestSeen = resolve;
  });
  let routeDone!: () => void;
  const routeFinished = new Promise<void>((resolve) => {
    routeDone = resolve;
  });
  await page.route("https://wait-for-tiles.test/pending.png", async (route) => {
    try {
      requestSeen();
      await held;
      await route.abort();
    } catch {
      // The page may already be closing.
    } finally {
      routeDone();
    }
  });

  await showFixture(
    page,
    '<img alt="Pending tile" src="https://wait-for-tiles.test/pending.png">',
    "domcontentloaded",
  );
  await requested;
  expect(await page.evaluate(() => document.querySelector("img")?.complete)).toBe(false);

  const waiting = waitForTiles(page);
  await page.waitForFunction(
    () =>
      (window as unknown as { __tesseraWaitForTilesArmed?: boolean }).__tesseraWaitForTilesArmed,
  );
  await page.evaluate(() => document.querySelector("img")?.remove());

  const outcome = await Promise.race([
    waiting.then(() => "resolved"),
    new Promise<string>((resolve) => setTimeout(() => resolve("timed out"), 5_000)),
  ]);
  release();
  await routeFinished;
  expect(outcome).toBe("resolved");
});
