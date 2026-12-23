import { type BrowserContext, expect, type Locator, type Page, test } from "@playwright/test";
import { contrastRatio } from "../src/shared/color";
import {
  colorToSrgb,
  launchMockNewTab,
  seedWallpaper,
  setMockConfig,
  tileByLabel,
  waitForTiles,
} from "./helpers";

let context: BrowserContext;
let page: Page;

test.beforeEach(async () => {
  ({ context, page } = await launchMockNewTab());
});

test.afterEach(async () => {
  await context.close();
});

const main = () => page.getByTestId("main");
const tile = (name: string) => tileByLabel(page, name);
const html = () => page.locator("html");
const rootVar = (name: string) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

const FOCUS_RING_EXTENT = 4;
const background = (locator: Locator) =>
  locator.evaluate((el) => getComputedStyle(el).backgroundColor);
const finishAnimations = (locator: Locator) =>
  locator.evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((animation) => animation.finished));
  });

test.describe("dark surfaces follow the text color", () => {
  test("a dark theme turns on .dark and color-scheme: dark; a light theme does not", async () => {
    await expect(html()).toHaveClass(/dark/);
    await expect(html()).toHaveCSS("color-scheme", "dark");

    await setMockConfig(page, { theme: { id: "default-white" } });
    await expect(html()).not.toHaveClass(/dark/);
    await expect(html()).toHaveCSS("color-scheme", "light");

    await setMockConfig(page, { theme: { id: "ocean" } });
    await expect(html()).toHaveClass(/dark/);
  });

  test("the context menu, search, and drag ghost use dark tokens on a dark theme", async () => {
    const expectDarkSurface = async (surface: Locator) => {
      await expect(surface).toBeVisible();
      const { r, g, b, a } = await colorToSrgb(page, await background(surface));
      expect(Math.max(r, g, b)).toBeLessThan(80);
      expect(a).toBe(255);
    };

    await tile("GitHub").click({ button: "right" });
    await expectDarkSurface(page.getByTestId("context-menu"));
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("context-menu")).toHaveCount(0);

    await page.getByTestId("search-button").click();
    await expectDarkSurface(page.getByTestId("search-overlay"));
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("search-overlay")).toHaveCount(0);

    const from = await tile("Wikipedia").locator(".tile-icon").boundingBox();
    if (!from) throw new Error("tile not visible");
    await page.mouse.move(from.x + 40, from.y + 40);
    await page.mouse.down();
    await page.mouse.move(from.x + 80, from.y + 80, { steps: 6 });
    await expectDarkSurface(page.getByTestId("drag-ghost"));
    await page.keyboard.press("Escape");
    await page.mouse.up();
  });
});

test.describe("automatic text color", () => {
  test("a light wallpaper gets dark text, a dark one light text", async () => {
    await seedWallpaper(page, ["#fdf6e3", "#cfe8ff", "#ffe0ec", "#f4f1c9"]);
    await setMockConfig(page, {
      theme: { id: "default-dark", backgroundSource: "file", backgroundFileName: "light.png" },
    });
    await expect.poll(() => rootVar("--theme-text-color")).toBe("#202124");
    await expect(tile("GitHub").locator(".tile-label")).toHaveCSS("color", "rgb(32, 33, 36)");
    await expect(html()).toHaveCSS("color-scheme", "light");

    await seedWallpaper(page, ["#10131a", "#1b2540", "#0b0e14"]);
    await setMockConfig(page, {
      theme: { id: "default-white", backgroundSource: "file", backgroundFileName: "dark.png" },
    });
    await expect.poll(() => rootVar("--theme-text-color")).toBe("#ffffff");
    await expect(html()).toHaveCSS("color-scheme", "dark");
  });

  test("a solid color is measured too, and a filter on top counts", async () => {
    await setMockConfig(page, {
      theme: { id: "default-dark", backgroundSource: "color", backgroundColor: "#f5f5f5" },
    });
    await expect.poll(() => rootVar("--theme-text-color")).toBe("#202124");
    await setMockConfig(page, {
      theme: {
        id: "default-dark",
        backgroundSource: "color",
        backgroundColor: "#f5f5f5",
        filterActive: true,
        filterColor: "#000000",
        filterOpacity: 0.85,
      },
    });
    await expect.poll(() => rootVar("--theme-text-color")).toBe("#ffffff");
  });
});

test.describe("tile hover and focus", () => {
  test("a hovered tile gets the theme's hover overlay; a selected one keeps its tint", async () => {
    const github = tile("GitHub");
    await expect(github).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await github.hover();
    const overlay = await rootVar("--theme-overlay-color-hover");
    const expected = await page.evaluate((value) => {
      const probe = document.createElement("div");
      probe.style.backgroundColor = value;
      document.body.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    }, overlay);
    await expect(github).toHaveCSS("background-color", expected);

    await github.click({ modifiers: ["Shift"] });
    await page.mouse.move(2, 400);
    await finishAnimations(github);
    const selected = await background(github);
    expect(selected).not.toBe(expected);
    await github.hover();
    await finishAnimations(github);
    await expect(github).toHaveCSS("background-color", selected);
  });

  test("the focus ring of a dock tile is drawn inside the tile", async () => {
    await page.getByTestId("search-button").focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const focused = page.getByTestId("dock").locator(".tile:focus-visible");
    await expect(focused).toHaveCSS("outline-style", "solid");
    await expect(focused).toHaveCSS("outline-offset", "-2px");
  });

  test("dock tiles are hoverable too", async () => {
    const dockTile = page.getByTestId("dock").locator(".tile").first();
    await dockTile.hover();
    await expect(dockTile).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  });
});

test.describe("short viewport", () => {
  test("the dock shrinks below 800px of height and keeps the grid's column centers", async () => {
    await setMockConfig(page, { dock: { align: "left" } });
    const dockIcon = () => page.getByTestId("dock").locator(".tile-icon").first();
    await expect(dockIcon()).toHaveCSS("width", "80px");
    const tall = (await page.getByTestId("dock").boundingBox())?.height ?? 0;

    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(dockIcon()).toHaveCSS("width", "64px");
    const short = (await page.getByTestId("dock").boundingBox())?.height ?? 0;
    expect(short).toBeLessThan(tall);

    const center = async (locator: ReturnType<typeof tile>) => {
      const box = await locator.boundingBox();
      if (!box) throw new Error("not visible");
      return box.x + box.width / 2;
    };
    const gridFirst = await center(main().locator(".tile").first());
    const dockFirst = await center(page.getByTestId("dock").locator(".tile").first());
    expect(Math.abs(gridFirst - dockFirst)).toBeLessThanOrEqual(1);
  });

  test("a dock label is no wider than its tile, so the row's clipping cannot cut its first letters", async () => {
    await setMockConfig(page, { dock: { align: "left" } });
    const dockTile = page.getByTestId("dock").locator(".tile").first();
    await dockTile.locator(".tile-label").evaluate((el) => {
      el.textContent = "Shift — a very long bookmark title that cannot fit";
    });
    const [labelBox, tileBox] = await Promise.all([
      dockTile.locator(".tile-label").boundingBox(),
      dockTile.boundingBox(),
    ]);
    if (!labelBox || !tileBox) throw new Error("dock tile not visible");
    expect(labelBox.x).toBeGreaterThanOrEqual(tileBox.x);
    expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(tileBox.x + tileBox.width);
  });

  test("dock and grid columns line up even when the grid has a scrollbar", async () => {
    await setMockConfig(page, { dock: { align: "left" } });
    await page.setViewportSize({ width: 1280, height: 420 });
    const scrolls = await main().evaluate((el) => el.scrollHeight > el.clientHeight);
    expect(scrolls).toBe(true);
    const centers = await page.evaluate(() => {
      const mid = (el: Element | null) => {
        const r = el?.getBoundingClientRect();
        return r ? r.x + r.width / 2 : Number.NaN;
      };
      return [
        mid(document.querySelector('[data-testid="main"] .tile')),
        mid(document.querySelector('[data-testid="dock"] .tile')),
      ];
    });
    expect(Math.abs((centers[0] ?? 0) - (centers[1] ?? 1))).toBeLessThanOrEqual(1);
  });

  test("the grid fades out above the dock and dark themes get dark scrollbars", async () => {
    const mask = await main().evaluate((el) => getComputedStyle(el).maskImage);
    expect(mask).toContain("linear-gradient");
    await expect(html()).toHaveCSS("color-scheme", "dark");
  });
});

test.describe("search", () => {
  test("shows a hint on an empty query, then recently opened bookmarks", async () => {
    await page.getByTestId("search-button").click();
    const overlay = page.getByTestId("search-overlay");
    await expect(overlay).toContainText("Bookmarks you open will show up here");
    await page.keyboard.press("Escape");

    await tile("GitHub").click();
    await tile("Wikipedia").click({ modifiers: ["ControlOrMeta"] });
    await page.getByTestId("search-button").click();
    await expect(overlay).toContainText("Recently opened");
    const rows = overlay.getByRole("option");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Wikipedia");
    await expect(rows.nth(1)).toContainText("GitHub");
    await page.reload();
    await waitForTiles(page);
    await page.getByTestId("search-button").click();
    await expect(page.getByTestId("search-overlay").getByRole("option")).toHaveCount(2);
  });

  test("middle-click on a grid or dock bookmark records it in recents, but folders stay out", async () => {
    const dockTile = tileByLabel(page, "Mail", "dock");
    await tile("GitHub").click({ button: "middle" });
    await dockTile.click({ button: "middle" });

    const opened = await page.evaluate(() => window.__tesseraOpenedTabs ?? []);
    expect(opened).toEqual([
      { url: "https://github.com", target: "background" },
      { url: "https://mail.example.com", target: "background" },
    ]);

    await tile("Reading list").click({ button: "middle" });
    const withFolder = await page.evaluate(() => window.__tesseraOpenedTabs ?? []);
    expect(withFolder).toHaveLength(3);
    expect(withFolder[2]?.target).toBe("background");
    expect(withFolder[2]?.url).toMatch(/#folder=1-7$/);

    await page.getByTestId("search-button").click();
    const overlay = page.getByTestId("search-overlay");
    const rows = overlay.getByRole("option");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Mail");
    await expect(rows.nth(1)).toContainText("GitHub");

    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);
    await tile("GitHub").click({ button: "middle" });
    await page.getByTestId("search-button").click();
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("GitHub");
    await expect(rows.nth(1)).toContainText("Mail");
  });

  test("results show host/path without https://, hide the main folder, and highlight matches", async () => {
    await page.getByTestId("search-button").click();
    await page.getByRole("combobox").fill("dev");
    const overlay = page.getByTestId("search-overlay");
    const rows = overlay.getByRole("option");
    await expect(rows.first()).toBeVisible();
    await expect(overlay).not.toContainText("https://");
    await expect(overlay).not.toContainText("Bookmarks Bar");

    const development = rows.filter({ hasText: "Development" }).first();
    await expect(development.locator("mark").first()).toHaveText("Dev");

    await page.getByRole("combobox").fill("modern");
    const modern = overlay.getByRole("option").filter({ hasText: "Modern CSS" });
    await expect(modern).toContainText("moderncss.dev");
    await expect(modern).toContainText("Development › Frontend › CSS");
    await expect(modern.locator("mark").first()).toHaveText("Modern");
    await page.getByRole("combobox").fill("moderncss");
    await expect(overlay.getByRole("option").first().locator("mark")).toHaveText(["moderncss"]);
  });

  test("the backdrop dims the grid without blurring it", async () => {
    await page.getByTestId("search-button").click();
    await expect(page.getByTestId("search-overlay")).toBeVisible();
    const backdrop = page.locator('[data-slot="dialog-overlay"]');
    await expect(backdrop).toHaveCSS("backdrop-filter", "none");
    await expect(backdrop).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  });

  for (const themeId of ["default-white", "default-dark"]) {
    test(`${themeId}: secondary text on the highlighted row has 4.5:1 contrast`, async () => {
      await setMockConfig(page, { theme: { id: themeId } });
      await page.getByTestId("search-button").click();
      await page.getByRole("combobox").fill("dev");
      const overlay = page.getByTestId("search-overlay");
      const row = overlay.getByRole("option").first();
      await expect(row).toHaveAttribute("data-selected", "true");
      const colors = await row.evaluate((el) => {
        const secondary = el.querySelector("span.text-xs");
        if (!secondary) throw new Error("row has no secondary text");
        return [getComputedStyle(secondary).color, getComputedStyle(el).backgroundColor] as const;
      });
      const ratio = contrastRatio(
        await colorToSrgb(page, colors[0]),
        await colorToSrgb(page, colors[1]),
      );
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    });
  }
});

test.describe("folders", () => {
  test("sparse previews use a 2x2 grid; full ones keep 3x3", async () => {
    const preview = (name: string) => tile(name).locator(".folder-preview");
    await expect(preview("Reading list")).toHaveClass(/folder-preview--2x2/);
    await expect(preview("Reading list")).toHaveAttribute("data-count", "3");
    await expect(preview("News")).toHaveClass(/folder-preview--2x2/);
    await expect(preview("Development")).toHaveClass(/folder-preview--3x3/);
    await expect(preview("Development").locator(".mini-cell")).toHaveCount(9);
  });

  test("an empty folder offers Add bookmark and stays a drop target", async () => {
    await tile("Empty folder").click();
    const empty = page.getByTestId("empty-folder");
    await expect(empty).toContainText("This folder is empty");
    await expect(empty).toContainText("Drag bookmarks here");
    const folderId = await main().getAttribute("data-folder-id");
    await expect(main()).toHaveAttribute("data-drop-container", folderId ?? "");

    await empty.getByRole("button", { name: "Add bookmark" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Name").fill("Fresh");
    await dialog.getByLabel("URL").fill("https://fresh.example.com");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByTestId("empty-folder")).toHaveCount(0);
    await expect(tile("Fresh")).toBeVisible();
  });

  test("an empty folder in Russian", async () => {
    await setMockConfig(page, { language: "ru" });
    await tile("Empty folder").click();
    const empty = page.getByTestId("empty-folder");
    await expect(empty).toContainText("Перетащите закладки сюда");
    await expect(empty.getByRole("button", { name: "Добавить закладку" })).toBeVisible();
  });

  test("a bookmark can be dropped into an empty folder's page", async () => {
    const mail = tileByLabel(page, "Mail", "dock");
    await tile("Empty folder").click();
    const empty = page.getByTestId("empty-folder");
    const from = await mail.locator(".tile-icon").boundingBox();
    const to = await empty.boundingBox();
    if (!from || !to) throw new Error("dock tile or empty folder not visible");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + 10, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await page.mouse.up();
    await expect(tile("Mail")).toBeVisible();
    await expect(empty).toHaveCount(0);
    await expect(mail).toHaveCount(0);
  });
});

test.describe("narrow top bar", () => {
  const topbar = () => page.getByTestId("topbar");
  const rootsStrip = () => page.locator(".topbar-roots");
  const rootTabs = () => page.locator(".topbar-root");
  const boxOf = async (locator: Locator) => {
    const box = await locator.boundingBox();
    if (!box) throw new Error("element is not visible");
    return box;
  };
  const cutTile = async () => {
    await tile("GitHub").click({ modifiers: ["Shift"] });
    await page.keyboard.press("ControlOrMeta+x");
    await expect(page.getByTestId("cut-indicator")).toBeVisible();
  };

  for (const width of [480, 640]) {
    for (const locale of ["en", "ru"] as const) {
      test(`${locale} at ${width}px: clipboard controls stay visible and root tabs scroll with focus`, async () => {
        if (locale === "ru") await setMockConfig(page, { language: "ru" });
        await page.setViewportSize({ width, height: 900 });
        await cutTile();
        const chip = page.getByTestId("cut-indicator");
        await expect(chip).toContainText(
          locale === "ru" ? "Вырезано: 1 · Вставить сюда" : "Cut: 1 · Paste here",
        );
        await expect(rootTabs()).toHaveCount(3);

        expect((await boxOf(topbar())).height).toBe(56);

        const strip = await boxOf(rootsStrip());
        expect(strip.x).toBeGreaterThanOrEqual(0);
        expect(strip.x + strip.width).toBeLessThanOrEqual(width);

        const controls = [
          page.getByTestId("cut-paste"),
          page.getByTestId("cut-clear"),
          page.getByTestId("search-button"),
        ];
        for (const control of controls) {
          const box = await boxOf(control);
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.y + box.height).toBeLessThanOrEqual(56);
          await control.click({ trial: true });
        }
        const pasteBox = await boxOf(page.getByTestId("cut-paste"));
        expect(strip.x + strip.width).toBeLessThanOrEqual(pasteBox.x);

        const checkFocusedRoot = async (root: Locator) => {
          await expect(root).toBeFocused();
          await expect
            .poll(async () => {
              const box = await root.boundingBox();
              return box
                ? box.x - FOCUS_RING_EXTENT >= strip.x - 0.5 &&
                    box.x + box.width + FOCUS_RING_EXTENT <= strip.x + strip.width + 0.5
                : false;
            })
            .toBe(true);
          const box = await boxOf(root);
          expect(box.y - FOCUS_RING_EXTENT).toBeGreaterThanOrEqual(strip.y - 0.5);
          expect(box.y + box.height + FOCUS_RING_EXTENT).toBeLessThanOrEqual(
            strip.y + strip.height + 0.5,
          );
          await expect(root).toHaveCSS("outline-style", "solid");
          await expect(root).toHaveCSS("outline-width", "2px");
          await root.click({ trial: true });
        };
        const activeRoot = () =>
          page.evaluate(() => {
            const roots = [...document.querySelectorAll(".topbar-root")];
            return roots.indexOf(document.activeElement as Element);
          });
        for (let presses = 0; presses < 20 && (await activeRoot()) !== 0; presses++) {
          await page.keyboard.press("Tab");
        }
        expect(await activeRoot()).toBe(0);
        await checkFocusedRoot(rootTabs().first());
        await page.keyboard.press("Tab");
        await page.keyboard.press("Tab");
        await checkFocusedRoot(rootTabs().last());

        await rootTabs().last().click();
        await expect(rootTabs().last()).toHaveAttribute("aria-current", "page");
        await waitForTiles(page);
        await rootTabs().first().click();
        await expect(rootTabs().first()).toHaveAttribute("aria-current", "page");
        await waitForTiles(page);
      });
    }
  }

  test("wide screens keep the original centered geometry", async () => {
    await cutTile();
    expect((await boxOf(topbar())).height).toBe(56);

    const strip = rootsStrip();
    const roots = rootTabs();
    await expect(roots).toHaveCount(3);
    const controls = [
      roots.nth(0),
      roots.nth(1),
      roots.nth(2),
      page.getByTestId("cut-indicator"),
      page.getByTestId("cut-paste"),
      page.getByTestId("cut-clear"),
      page.getByTestId("search-button"),
    ];
    const boxes = await Promise.all(controls.map((control) => boxOf(control)));
    for (const box of boxes) {
      expect(box.y).toBe(18);
      expect(box.height).toBe(20);
    }
    const [first, second, third, clipboard, , , search] = boxes;
    if (!first || !second || !third || !clipboard || !search) {
      throw new Error("top bar controls not visible");
    }
    expect(second.x - (first.x + first.width)).toBeCloseTo(20, 1);
    expect(third.x - (second.x + second.width)).toBeCloseTo(20, 1);
    expect(clipboard.x - (third.x + third.width)).toBeCloseTo(24, 1);
    expect(search.x - (clipboard.x + clipboard.width)).toBeCloseTo(24, 1);
    expect((first.x + search.x + search.width) / 2).toBeCloseTo(1440 / 2, 1);
    expect(first.x).toBeGreaterThanOrEqual(25);
    expect(search.x + search.width).toBeLessThanOrEqual(1440 - 25);

    const overflow = await strip.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      scrollLeft: el.scrollLeft,
    }));
    expect(overflow.scrollWidth).toBe(overflow.clientWidth);
    expect(overflow.scrollLeft).toBe(0);
  });
});

test.describe("root tabs", () => {
  test("switching the active tab does not change any tab's width", async () => {
    const tabs = page.locator(".topbar-root");
    const widths = () =>
      tabs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
    await expect(tabs.nth(0)).toHaveCSS("font-weight", "600");
    await expect(tabs.nth(1)).toHaveCSS("font-weight", "500");
    const before = await widths();
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveCSS("font-weight", "600");
    await expect(tabs.nth(0)).toHaveCSS("font-weight", "500");
    expect(await widths()).toEqual(before);
  });

  test("an empty root folder disappears from the tabs once you leave it", async () => {
    const tab = (name: string) => page.getByTestId("topbar").getByRole("button", { name });
    await expect(tab("Mobile Bookmarks")).toBeVisible();

    await tab("Mobile Bookmarks").click();
    await waitForTiles(page);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Delete");
    await page.getByTestId("delete-dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByTestId("empty-folder")).toBeVisible();
    await expect(tab("Mobile Bookmarks")).toBeVisible();

    await tab("Bookmarks Bar").click();
    await expect(tab("Mobile Bookmarks")).toHaveCount(0);
    await expect(tab("Other Bookmarks")).toBeVisible();
  });
});
