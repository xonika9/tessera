import { expect, test } from "@playwright/test";
import { CACHE_SCHEMA_VERSION } from "../src/shared/kv";
import { launchMockNewTab, seedKv, tileByLabel, waitForTiles } from "./helpers";

const CACHED_ICON =
  "data:image/svg+xml;base64," +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#123456"/></svg>',
  ).toString("base64");

/** Hosts that only appear inside collapsed folder previews on the root page. */
const FOLDER_ONLY_HOSTS = [
  "typescriptlang.org",
  "react.dev",
  "vite.dev",
  "caniuse.com",
  "css-tricks.com",
  "moderncss.dev",
  "web.dev",
  "tailwindcss.com",
  "bun.sh",
  "playwright.dev",
  "postgresql.org",
  "hono.dev",
  "npmjs.com",
  "rust-lang.org",
  "go.dev",
  "stackoverflow.com",
  "smashingmagazine.com",
  "alistapart.com",
  "lobste.rs",
  "bbc.co.uk",
  "theverge.com",
  "arstechnica.com",
  "reuters.com",
  "bank.example.com",
  "cooking.nytimes.com",
];

test("folder previews use cached/local icons without online favicon requests", async () => {
  const { context, page } = await launchMockNewTab();
  try {
    await seedKv(page, [
      {
        key: "favicon:reuters.com",
        value: {
          v: CACHE_SCHEMA_VERSION,
          color: "#123456",
          tone: "color",
          hasFavicon: true,
          onlineTried: true,
          fullBleed: false,
          remoteFavicon: CACHED_ICON,
        },
      },
    ]);
    await page.reload();
    await waitForTiles(page);

    const askedHosts = () =>
      page.evaluate(() => {
        const testWindow = window as unknown as { __tesseraRemoteFaviconHosts?: string[] };
        return (testWindow.__tesseraRemoteFaviconHosts ?? []).map((host) =>
          host.replace(/^www\./, ""),
        );
      });

    const initial = await askedHosts();
    for (const host of FOLDER_ONLY_HOSTS) expect(initial).not.toContain(host);

    const development = tileByLabel(page, "Development");
    await expect(development.locator(".mini-bookmark img").first()).toBeVisible();
    const news = tileByLabel(page, "News");
    await expect(news.locator(".mini-bookmark img").last()).toHaveAttribute("src", CACHED_ICON);

    const states = await page
      .locator(".mini-bookmark")
      .evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-state")));
    expect(states.length).toBeGreaterThan(0);
    expect(states.every((state) => state === "ready")).toBe(true);

    await development.click();
    await waitForTiles(page);
    await expect.poll(async () => (await askedHosts()).includes("typescriptlang.org")).toBe(true);
    const afterOpen = await askedHosts();
    // Nested folder previews still stay offline even while the parent folder is open.
    expect(afterOpen).not.toContain("vite.dev");
    expect(afterOpen).not.toContain("caniuse.com");
  } finally {
    await context.close();
  }
});
