import { type BrowserContext, expect, type Locator, type Page } from "@playwright/test";
import {
  createBarBookmarks,
  nextFrames,
  setMockConfig,
  mockTest as test,
  tileByLabel,
  waitForTiles,
} from "./helpers";

let context: BrowserContext;
let page: Page;

const main = () => page.getByTestId("main");
const tile = (name: string) => tileByLabel(page, name);
const menu = () => page.getByTestId("context-menu");
const menuItems = () => menu().getByRole("menuitem").locator("[data-menu-label]");
const tileTitles = () => main().locator(".tile-label").allInnerTexts();
const opened = () => page.evaluate(() => window.__tesseraOpenedTabs ?? []);
const selectedIds = () =>
  main()
    .locator("[data-node-id][data-selected]")
    .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.nodeId as string));

async function marqueeHits(anchor: { x: number; y: number }, end: { x: number; y: number }) {
  return main().evaluate(
    (el, points) => {
      const node = el as HTMLElement;
      const origin = node.getBoundingClientRect();
      const endPoint = {
        x: points.end.x - origin.left + node.scrollLeft,
        y: points.end.y - origin.top + node.scrollTop,
      };
      const rect = {
        left: Math.min(points.anchor.x, endPoint.x),
        top: Math.min(points.anchor.y, endPoint.y),
        width: Math.abs(endPoint.x - points.anchor.x),
        height: Math.abs(endPoint.y - points.anchor.y),
      };
      const hits: string[] = [];
      for (const item of node.querySelectorAll<HTMLElement>("[data-node-id]")) {
        const box = item.getBoundingClientRect();
        const left = box.left - origin.left + node.scrollLeft;
        const top = box.top - origin.top + node.scrollTop;
        const intersects =
          left < rect.left + rect.width &&
          left + box.width > rect.left &&
          top < rect.top + rect.height &&
          top + box.height > rect.top;
        if (intersects && item.dataset.nodeId) hits.push(item.dataset.nodeId);
      }
      return hits;
    },
    { anchor, end },
  );
}

const waitForCompactDock = () => page.locator('[data-testid="dock"][data-compact]').waitFor();

async function openFrontendFolder() {
  await tile("Development").click();
  await tile("Frontend").click();
  await expect(page.getByTestId("breadcrumbs").locator('[aria-current="location"]')).toHaveText(
    "Frontend",
  );
  const folderId = await main().getAttribute("data-folder-id");
  if (!folderId) throw new Error("open folder has no id");
  return folderId;
}

async function rightClickEmpty() {
  await main().click({ button: "right", position: { x: 700, y: 600 } });
}

async function center(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not visible");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

async function drag(from: Locator, to: { x: number; y: number }) {
  const start = await center(from.locator(".tile-icon"));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 20, start.y + 10, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 10 });
}

/**
 * Starts a drag with synthetic pointer events so tests of aborted gestures do not leave the
 * Playwright mouse physically pressed without a matching pointerup.
 */
async function syntheticDrag(from: Locator, to: { x: number; y: number }) {
  const start = await center(from.locator(".tile-icon"));
  await from.evaluate(
    (el, point) => {
      el.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          isPrimary: true,
          button: 0,
          buttons: 1,
          clientX: point.x,
          clientY: point.y,
        }),
      );
    },
    { x: start.x, y: start.y },
  );
  await page.evaluate(
    (points) => {
      for (const point of points) {
        window.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            isPrimary: true,
            buttons: 1,
            clientX: point.x,
            clientY: point.y,
          }),
        );
      }
    },
    [{ x: start.x + 20, y: start.y + 10 }, to],
  );
}

test.describe("context menus", () => {
  test.beforeEach(({ mockNewTab }) => {
    ({ context, page } = mockNewTab);
  });

  test("empty area menu follows the spec and shows Paste only with a clipboard", async () => {
    await rightClickEmpty();
    await expect(menuItems()).toHaveText([
      "Search",
      "Add bookmark",
      "Add folder",
      "Bookmark Manager",
      "Keyboard shortcuts",
      "Settings",
    ]);
    await page.getByRole("menuitem", { name: "Bookmark Manager" }).click();
    await expect(menu()).toHaveCount(0);
    expect(await opened()).toEqual([{ url: "chrome://bookmarks/", target: "current" }]);

    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy" }).click();
    await rightClickEmpty();
    await expect(menuItems()).toHaveText([
      "Search",
      "Add bookmark",
      "Add folder",
      "Bookmark Manager",
      "Paste",
      "Keyboard shortcuts",
      "Settings",
    ]);
  });

  test("bookmark menu items and open targets", async () => {
    await tile("GitHub").click({ button: "right" });
    await expect(
      menu().locator('[data-menu-id="cut"] [data-slot="context-menu-shortcut"]'),
    ).toHaveText(/^(⌘X|Ctrl\+X)$/);
    await expect(menu().locator('[data-menu-id="delete"]')).toHaveAttribute(
      "data-variant",
      "destructive",
    );
    await expect(menu().locator('[data-menu-id="open-tab"] svg')).toHaveCount(1);
    await expect(menuItems()).toHaveText([
      "Open in new tab",
      "Open in new window",
      "Open in incognito window",
      "Find other bookmarks from this site",
      "Cut",
      "Copy",
      "Paste",
      "Move to…",
      "Edit…",
      "Delete…",
      "Icon…",
    ]);
    await expect(page.getByRole("menuitem", { name: /^Paste/ })).toBeDisabled();
    await page.getByRole("menuitem", { name: "Open in incognito window" }).click();
    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open in new window" }).click();
    expect(await opened()).toEqual([
      { url: "https://github.com", target: "incognito" },
      { url: "https://github.com", target: "window" },
    ]);
  });

  test("folder menu items, open all, and open folder in new tab", async () => {
    await tile("Reading list").click({ button: "right" });
    await expect(menuItems()).toHaveText([
      "Open folder in new tab",
      "Open folder in new window",
      "Open all bookmarks (3)",
      "Open all in new window (3)",
      "Open all in incognito window (3)",
      "Cut",
      "Copy",
      "Paste",
      "Move to…",
      "Edit…",
      "Delete…",
    ]);
    await page.getByRole("menuitem", { name: "Open all in new window (3)" }).click();
    await tile("Reading list").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open folder in new tab" }).click();
    const log = await opened();
    expect(log.slice(0, 3).map((e) => e.target)).toEqual(["window", "window", "window"]);
    expect(log[3]?.target).toBe("tab");
    expect(log[3]?.url).toMatch(/newtab\.html\?mock=1#folder=1-7$/);

    await page.goto(log[3]?.url ?? "");
    await page.reload();
    await waitForTiles(page);
    await expect(page.getByTestId("breadcrumbs").locator('[aria-current="location"]')).toHaveText(
      "Reading list",
    );
  });

  test("menu closes on Escape without leaving the folder, and on outside click", async () => {
    const folderId = await openFrontendFolder();
    await rightClickEmpty();
    await expect(menu()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu()).toHaveCount(0);
    await expect(main()).toHaveAttribute("data-folder-id", folderId);
    await tile("Vite").click({ button: "right" });
    await expect(menu()).toBeVisible();
    await page.mouse.click(10, 70);
    await expect(menu()).toHaveCount(0);
  });

  test("wheel scrolls an overflowing menu; wheel outside the menu closes it", async () => {
    await page.setViewportSize({ width: 1440, height: 320 });
    await waitForTiles(page);

    await tile("Reading list").click({ button: "right" });
    const content = menu();
    await expect(content).toBeVisible();
    const overflow = await content.evaluate((el) => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
    }));
    expect(overflow.scrollHeight).toBeGreaterThan(overflow.clientHeight);
    expect(overflow.scrollTop).toBe(0);

    const box = await center(content);
    await page.mouse.move(box.x, box.y);
    await page.mouse.wheel(0, 2000);
    await expect(content).toBeVisible();
    await expect
      .poll(() => content.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
      .toBeLessThanOrEqual(4);

    const last = content.getByRole("menuitem", { name: "Delete…" });
    const lastBox = await last.boundingBox();
    const scrolledBox = await content.boundingBox();
    expect(lastBox).toBeTruthy();
    expect(scrolledBox).toBeTruthy();
    expect(lastBox?.y).toBeGreaterThanOrEqual(scrolledBox?.y ?? 0);
    expect((lastBox?.y ?? 0) + (lastBox?.height ?? 0)).toBeLessThanOrEqual(
      (scrolledBox?.y ?? 0) + (scrolledBox?.height ?? 0) + 1,
    );
    await expect(content).toBeVisible();
    await last.click();
    await expect(menu()).toHaveCount(0);
    await expect(page.getByTestId("delete-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("delete-dialog")).toHaveCount(0);

    await tile("Reading list").click({ button: "right" });
    const reopened = menu();
    await expect(reopened).toBeVisible();
    const menuBox = await reopened.boundingBox();
    expect(menuBox).toBeTruthy();
    const outside = {
      x: (menuBox?.x ?? 0) > 80 ? 10 : 1430,
      y: 10,
    };
    await page.mouse.move(outside.x, outside.y);
    await page.mouse.wheel(0, 100);
    await expect(reopened).toHaveCount(0);
  });
});

test.describe("dialogs", () => {
  test.beforeEach(({ mockNewTab }) => {
    ({ context, page } = mockNewTab);
  });

  test("add, edit, and delete a bookmark", async () => {
    await rightClickEmpty();
    await page.getByRole("menuitem", { name: "Add bookmark" }).click();
    const dialog = page.getByTestId("bookmark-dialog");
    await dialog.getByLabel("Name").fill("Tessera docs");
    await dialog.getByLabel("URL").fill("not a url ::");
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(dialog.getByText("Enter a valid URL")).toBeVisible();
    await dialog.getByLabel("URL").fill("javascript:alert(1)");
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(dialog.getByText("Bookmarklets (javascript:) aren't supported")).toBeVisible();
    await dialog.getByLabel("URL").fill("tessera.example.dev/docs");
    await dialog.getByLabel("URL").press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(tile("Tessera docs")).toHaveAttribute("href", "https://tessera.example.dev/docs");

    await tile("Tessera docs").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Edit…" }).click();
    await expect(dialog.getByLabel("Name")).toHaveValue("Tessera docs");
    await dialog.getByLabel("Name").fill("Renamed docs");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(tile("Renamed docs")).toBeVisible();

    await tile("Renamed docs").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    const confirm = page.getByTestId("delete-dialog");
    await expect(confirm).toContainText("Delete “Renamed docs”?");
    await confirm.getByRole("button", { name: "Delete" }).click();
    await expect(tile("Renamed docs")).toHaveCount(0);
  });

  test("adds a bookmark with a blank name using its URL domain stem", async () => {
    await rightClickEmpty();
    await page.getByRole("menuitem", { name: "Add bookmark" }).click();
    const dialog = page.getByTestId("bookmark-dialog");
    await dialog.getByLabel("Name").fill("   ");
    await dialog.getByLabel("URL").fill("https://docs.python.org/3/");
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(tile("python")).toHaveAttribute("href", "https://docs.python.org/3/");
  });

  test("add and rename a folder; Escape cancels a dialog without navigating", async () => {
    const folderId = await openFrontendFolder();
    const dialog = page.getByTestId("folder-dialog");
    await rightClickEmpty();
    await page.getByRole("menuitem", { name: "Add folder" }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(main()).toHaveAttribute("data-folder-id", folderId);

    await rightClickEmpty();
    await page.getByRole("menuitem", { name: "Add folder" }).click();
    await expect(dialog.getByLabel("Name")).toHaveValue("New folder");
    await dialog.getByLabel("Name").fill("Projects");
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(tile("Projects")).toHaveAttribute("data-kind", "folder");

    await tile("Projects").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Edit…" }).click();
    await dialog.getByLabel("Name").fill("Side projects");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(main()).toHaveAttribute("data-folder-id", folderId);
    await expect(tile("Projects")).toBeVisible();
  });

  test("rejects an empty or whitespace-only folder name without creating a folder", async () => {
    const folders = main().locator('[data-testid="bookmark-tile"][data-kind="folder"]');
    const before = await folders.count();
    await rightClickEmpty();
    await page.getByRole("menuitem", { name: "Add folder" }).click();
    const dialog = page.getByTestId("folder-dialog");
    await dialog.getByLabel("Name").fill("");
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Enter a folder name");
    await expect(dialog).toBeVisible();
    await expect(folders).toHaveCount(before);

    await dialog.getByLabel("Name").fill("   ");
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Enter a folder name");
    await expect(dialog).toBeVisible();
    await expect(folders).toHaveCount(before);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  test("custom icon upload and reset", async () => {
    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Icon…" }).click();
    const dialog = page.getByTestId("icon-dialog");
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#ff9800"/><circle cx="32" cy="32" r="18" fill="#fff"/></svg>',
    );
    await dialog
      .getByTestId("icon-file-input")
      .setInputFiles({ name: "icon.svg", mimeType: "image/svg+xml", buffer: svg });
    await expect(dialog.getByText("Using a custom image.")).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(tile("GitHub").locator(".tile-icon--custom")).toBeVisible();

    await page.reload();
    await waitForTiles(page);
    await expect(tile("GitHub").locator(".tile-icon--custom")).toBeVisible();

    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Icon…" }).click();
    await dialog.getByRole("button", { name: "Reset to favicon" }).click();
    await expect(dialog.getByText("Using the site's favicon.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tile("GitHub").locator(".tile-favicon")).toBeVisible();
  });

  test("custom icon upload rejects non-images, oversized files, and corrupt images", async () => {
    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Icon…" }).click();
    const dialog = page.getByTestId("icon-dialog");
    const input = dialog.getByTestId("icon-file-input");
    const error = dialog.getByRole("alert");
    await expect(dialog.getByText("Using the site's favicon.")).toBeVisible();

    await input.setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("not an image"),
    });
    await expect(error).toHaveText("Choose an image file up to 5 MB");
    await expect(dialog.getByText("Using the site's favicon.")).toBeVisible();

    await input.setInputFiles({
      name: "huge.png",
      mimeType: "image/png",
      buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
    });
    await expect(error).toHaveText("Choose an image file up to 5 MB");
    await expect(dialog.getByText("Using the site's favicon.")).toBeVisible();

    await input.setInputFiles({
      name: "corrupt.png",
      mimeType: "image/png",
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3]),
    });
    await expect(error).toHaveText("This image could not be read");
    await expect(dialog.getByText("Using the site's favicon.")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await page.reload();
    await waitForTiles(page);
    await expect(tile("GitHub").locator(".tile-icon--custom")).toHaveCount(0);
    await expect(tile("GitHub").locator(".tile-favicon")).toBeVisible();
  });

  test("icon dialog chunk loads lazily and reopens cleanly", async () => {
    const requests: string[] = [];
    page.on("request", (request) => {
      if (/\.js(\?|$)/.test(request.url())) requests.push(request.url());
    });
    await page.reload();
    await waitForTiles(page);
    const iconChunkRequests = () =>
      requests.filter((url) => /\/IconDialog-[^/]+\.js$/.test(new URL(url).pathname));
    expect(iconChunkRequests()).toEqual([]);

    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Icon…" }).click();
    const dialog = page.getByTestId("icon-dialog");
    const designer = dialog.getByTestId("icon-designer");
    await expect(dialog).toBeVisible();
    await expect.poll(() => iconChunkRequests().length).toBe(1);

    await designer.locator('[data-glyph="star"]').click();
    await expect(designer.locator('[data-glyph="star"]')).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.getByText("Using a custom image.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Icon…" }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Using a custom image.")).toBeVisible();
    await designer.locator('[data-glyph="heart"]').click();
    await expect(designer.locator('[data-glyph="heart"]')).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(tile("GitHub").locator(".tile-icon--custom")).toBeVisible();
    expect(iconChunkRequests()).toHaveLength(1);
  });

  test("custom tile from a color and a Lucide icon or emoji", async () => {
    const other = await context.newPage();
    await other.goto(page.url());
    await waitForTiles(other);
    const otherIcon = tileByLabel(other, "Router admin").locator(".tile-icon");
    await expect(otherIcon).not.toHaveClass(/tile-icon--custom/);
    await page.bringToFront();
    await tile("Router admin").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Icon…" }).click();
    const dialog = page.getByTestId("icon-dialog");
    const designer = dialog.getByTestId("icon-designer");
    await designer.locator('[data-color="#16a34a"]').click();
    await designer.locator('[data-glyph="router"]').click();
    await expect(designer.locator('[data-glyph="router"]')).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.getByText("Using a custom image.")).toBeVisible();
    const img = tile("Router admin").locator(".tile-icon--custom img");
    await expect(img).toBeVisible();
    const pixels = await img.evaluate(async (el: HTMLImageElement) => {
      await el.decode();
      const canvas = document.createElement("canvas");
      canvas.width = el.naturalWidth;
      canvas.height = el.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx?.drawImage(el, 0, 0);
      const at = (x: number, y: number) => [...(ctx?.getImageData(x, y, 1, 1).data ?? [])];
      return { corner: at(4, 4), size: canvas.width };
    });
    expect(pixels.corner.slice(0, 3)).toEqual([0x16, 0xa3, 0x4a]);
    expect(pixels.size).toBe(192);
    await expect(otherIcon).toHaveClass(/tile-icon--custom/);

    const before = await img.getAttribute("src");
    await designer.getByRole("textbox", { name: "Emoji" }).fill("🏠");
    await designer.getByRole("button", { name: "Use emoji" }).click();
    await expect.poll(() => img.getAttribute("src")).not.toBe(before);
    await page.keyboard.press("Escape");
    await expect(img).toBeVisible();
  });
});

test.describe("clipboard and selection", () => {
  test.beforeEach(({ mockNewTab }) => {
    ({ context, page } = mockNewTab);
  });

  test("Cut on a bookmark, Paste into another folder", async () => {
    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Cut" }).click();
    await expect(tile("GitHub")).toHaveClass(/tile--cut/);

    await tile("Reading list").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Paste" }).click();
    await expect(tile("GitHub")).toHaveCount(0);
    await tile("Reading list").click();
    await expect
      .poll(tileTitles)
      .toEqual(["Smashing Magazine", "A List Apart", "Lobsters", "GitHub"]);
  });

  test("Copy + Paste via keyboard duplicates into the current folder", async () => {
    await tile("Figma").click({ modifiers: ["Shift"] });
    await page.keyboard.press("ControlOrMeta+c");
    await tile("News").click();
    await page.keyboard.press("ControlOrMeta+v");
    await expect(tile("Figma")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tile("Figma")).toHaveCount(1);
  });

  test("Shift+Click toggles a multi-selection that Delete removes", async () => {
    await tile("GitHub").click({ modifiers: ["Shift"] });
    await tile("MDN Web Docs").click({ modifiers: ["Shift"] });
    await tile("Development").click({ modifiers: ["Shift"] });
    await expect(main().locator("[data-selected]")).toHaveCount(3);
    await tile("MDN Web Docs").click({ modifiers: ["Shift"] });
    await expect(main().locator("[data-selected]")).toHaveCount(2);
    expect(await opened()).toEqual([]);

    await page.keyboard.press("Delete");
    const confirm = page.getByTestId("delete-dialog");
    await expect(confirm).toContainText("Delete 2 items?");
    await expect(confirm).toContainText("This also deletes");
    await confirm.getByRole("button", { name: "Delete" }).click();
    await expect
      .poll(async () => (await tileTitles()).slice(0, 3))
      .toEqual(["Wikipedia", "MDN Web Docs", "Hacker News"]);

    await tile("Wikipedia").click({ modifiers: ["Shift"] });
    await tile("Figma").click();
    await expect(main().locator("[data-selected]")).toHaveCount(0);
  });

  test("marquee selects the tiles it touches", async () => {
    const a = await center(tile("GitHub"));
    const b = await center(tile("MDN Web Docs"));
    await page.mouse.move(a.box.x - 20, a.box.y - 20);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await expect(page.getByTestId("marquee")).toBeVisible();
    await page.mouse.up();
    await expect(page.getByTestId("marquee")).toHaveCount(0);
    await expect(main().locator("[data-selected]")).toHaveCount(3);
    await main().click({ position: { x: 700, y: 600 } });
    await expect(main().locator("[data-selected]")).toHaveCount(0);
  });

  async function verifyMarqueeDuringScroll(additive: boolean) {
    await page.setViewportSize({ width: 1440, height: 520 });
    await waitForTiles(page);
    let priorId: string | null = null;
    if (additive) {
      priorId = await tile("Notion").getAttribute("data-node-id");
      await tile("Notion").click({ modifiers: ["Shift"] });
    }
    const box = await main().boundingBox();
    if (!box) throw new Error("main not visible");
    const start = { x: box.x + 50, y: box.y + 20 };
    const end = { x: box.x + 310, y: box.y + box.height - 40 };
    const anchor = await main().evaluate((el, point) => {
      const node = el as HTMLElement;
      const rect = node.getBoundingClientRect();
      return {
        x: point.x - rect.left + node.scrollLeft,
        y: point.y - rect.top + node.scrollTop,
      };
    }, start);
    const rowPitch = await main().evaluate((el) => {
      const rects = [...(el as HTMLElement).querySelectorAll<HTMLElement>("[data-node-id]")].map(
        (item) => item.getBoundingClientRect(),
      );
      const first = rects[0];
      const next = rects.find((rect) => first && rect.top > first.bottom);
      return first && next ? next.top - first.top : 0;
    });
    expect(rowPitch).toBeGreaterThan(0);

    if (additive) await page.keyboard.down("Shift");
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await expect(page.getByTestId("marquee")).toBeVisible();
    const beforeHits = await marqueeHits(anchor, end);
    const beforeExpected =
      additive && priorId ? [...new Set([priorId, ...beforeHits])] : beforeHits;
    await expect
      .poll(async () => (await selectedIds()).slice().sort())
      .toEqual(beforeExpected.slice().sort());

    await main().evaluate((el, delta) => {
      (el as HTMLElement).scrollTop += delta;
    }, rowPitch);
    const afterHits = await marqueeHits(anchor, end);
    const afterExpected = additive && priorId ? [...new Set([priorId, ...afterHits])] : afterHits;
    expect(afterHits.length).toBeGreaterThan(beforeHits.length);
    await expect
      .poll(async () => (await selectedIds()).slice().sort())
      .toEqual(afterExpected.slice().sort());
    await expect(page.getByTestId("marquee")).toBeVisible();

    await page.mouse.up();
    await expect(page.getByTestId("marquee")).toHaveCount(0);
    if (additive) await page.keyboard.up("Shift");
    expect((await selectedIds()).slice().sort()).toEqual(afterExpected.slice().sort());
  }

  test("marquee tracks scrolled content while dragging", async () => {
    await verifyMarqueeDuringScroll(false);
  });

  test("Shift+marquee tracks scrolled content while dragging", async () => {
    await verifyMarqueeDuringScroll(true);
  });

  for (const kind of ["Escape", "blur", "pointercancel"] as const) {
    test(`${kind} cancels a marquee and restores the previous selection`, async () => {
      const priorId = await tile("Notion").getAttribute("data-node-id");
      await tile("Notion").click({ modifiers: ["Shift"] });
      expect(await selectedIds()).toEqual([priorId]);

      const a = await center(tile("GitHub"));
      const b = await center(tile("MDN Web Docs"));
      await page.mouse.move(a.box.x - 20, a.box.y - 20);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 8 });
      await expect(page.getByTestId("marquee")).toBeVisible();
      await expect.poll(async () => (await selectedIds()).length).toBeGreaterThan(1);

      if (kind === "Escape") await page.keyboard.press("Escape");
      else if (kind === "blur") await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      else await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointercancel")));

      await expect(page.getByTestId("marquee")).toHaveCount(0);
      expect(await selectedIds()).toEqual([priorId]);
      await expect(main()).toHaveAttribute("data-folder-id", "1");

      await page.mouse.move(b.x + 120, b.y + 80, { steps: 5 });
      await expect(page.getByTestId("marquee")).toHaveCount(0);
      expect(await selectedIds()).toEqual([priorId]);
      await page.mouse.up();
      expect(await selectedIds()).toEqual([priorId]);
    });
  }

  test("dragging from the empty folder Add button does not start a marquee", async () => {
    await tile("Empty folder").click();
    const empty = page.getByTestId("empty-folder");
    await expect(empty).toBeVisible();
    const add = empty.getByRole("button", { name: "Add bookmark" });
    const start = await center(add);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 120, start.y + 80, { steps: 6 });
    await expect(page.getByTestId("marquee")).toHaveCount(0);
    await page.mouse.up();
    await expect(page.getByTestId("marquee")).toHaveCount(0);
  });
});

test.describe("clipboard and selection (real profile)", () => {
  test.beforeEach(({ isolatedMockNewTab }) => {
    ({ context, page } = isolatedMockNewTab);
  });

  test("external deletion prunes cut entries that leave the tree", async () => {
    const extensionId = new URL(page.url()).host;
    const [alphaId, betaId] = await createBarBookmarks(page, [
      { title: "External Alpha", url: "https://alpha.example/" },
      { title: "External Beta", url: "https://beta.example/" },
    ]);
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await waitForTiles(page);
    await tile("External Alpha").click({ modifiers: ["Shift"] });
    await tile("External Beta").click({ modifiers: ["Shift"] });
    await page.keyboard.press("ControlOrMeta+x");
    const chip = page.getByTestId("cut-indicator");
    await expect(chip).toContainText("Cut: 2");

    await page.evaluate(async (id) => {
      await chrome.bookmarks.removeTree(id);
    }, alphaId);
    await expect(tile("External Alpha")).toHaveCount(0);
    await expect(chip).toContainText("Cut: 1");

    await page.evaluate(async (id) => {
      await chrome.bookmarks.removeTree(id);
    }, betaId);
    await expect(tile("External Beta")).toHaveCount(0);
    await expect(chip).toHaveCount(0);
  });
});

test.describe("drag and drop", () => {
  test.beforeEach(({ mockNewTab }) => {
    ({ context, page } = mockNewTab);
  });

  async function openThreeRowFolder() {
    await setMockConfig(page, { layout: { maxColumns: 4, columnGap: 46, rowGap: 120 } });
    await tile("Development").click();
    await waitForTiles(page);
    const rowTops = await main()
      .locator(".tile")
      .evaluateAll((tiles) =>
        [...new Set(tiles.map((el) => Math.round(el.getBoundingClientRect().top)))].sort(
          (a, b) => a - b,
        ),
      );
    expect(rowTops).toHaveLength(3);
  }

  test("reorders tiles with an insertion indicator", async () => {
    const target = await center(tile("Hacker News").locator(".tile-icon"));
    await drag(tile("GitHub"), { x: target.box.x + target.box.width + 20, y: target.y });
    await expect(tile("Hacker News")).toHaveClass(/tile--drop-after/);
    await expect(page.getByTestId("drag-ghost")).toContainText("GitHub");
    await page.mouse.up();
    await expect
      .poll(async () => (await tileTitles()).slice(0, 5))
      .toEqual(["Wikipedia", "MDN Web Docs", "Development", "Hacker News", "GitHub"]);
    expect(await opened()).toEqual([]);
  });

  test("drops a multi-selection into a folder", async () => {
    await tile("GitHub").click({ modifiers: ["Shift"] });
    await tile("Wikipedia").click({ modifiers: ["Shift"] });
    const folder = await center(tile("Reading list").locator(".tile-icon"));
    await drag(tile("Wikipedia"), folder);
    await expect(tile("Reading list")).toHaveClass(/tile--drop-into/);
    await expect(page.getByTestId("drag-ghost")).toContainText("2");
    await page.mouse.up();
    await expect(tile("GitHub")).toHaveCount(0);
    await expect(tile("Wikipedia")).toHaveCount(0);
    await tile("Reading list").click();
    await expect
      .poll(tileTitles)
      .toEqual(["Smashing Magazine", "A List Apart", "Lobsters", "GitHub", "Wikipedia"]);
  });

  test("moving a selection into a folder prunes it so Delete targets the focused neighbor", async () => {
    await tile("GitHub").click({ modifiers: ["Shift"] });
    await tile("Wikipedia").click({ modifiers: ["Shift"] });
    const folder = await center(tile("Reading list").locator(".tile-icon"));
    await drag(tile("Wikipedia"), folder);
    await expect(tile("Reading list")).toHaveClass(/tile--drop-into/);
    await page.mouse.up();
    await expect(tile("GitHub")).toHaveCount(0);
    await expect(tile("Wikipedia")).toHaveCount(0);

    await tile("MDN Web Docs").focus();
    await page.keyboard.press("Delete");
    const confirm = page.getByTestId("delete-dialog");
    await expect(confirm).toContainText("Delete “MDN Web Docs”?");
    await expect(confirm).not.toContainText("GitHub");
    await expect(confirm).not.toContainText("Wikipedia");
  });

  test("reordering a selection within the folder preserves it", async () => {
    await tile("GitHub").click({ modifiers: ["Shift"] });
    await tile("Wikipedia").click({ modifiers: ["Shift"] });
    const target = await center(tile("Hacker News").locator(".tile-icon"));
    await drag(tile("GitHub"), { x: target.box.x + target.box.width + 20, y: target.y });
    await page.mouse.up();
    await expect
      .poll(async () => (await tileTitles()).slice(0, 5))
      .toEqual(["MDN Web Docs", "Development", "Hacker News", "GitHub", "Wikipedia"]);
    await expect(main().locator("[data-selected]")).toHaveCount(2);
  });

  test("dock selection survives a dock reorder and Delete acts on it", async () => {
    const dock = page.getByTestId("dock");
    const mail = dock.getByRole("link", { name: "Mail", exact: true });
    await mail.click({ modifiers: ["Shift"] });
    await expect(dock.locator("[data-selected]")).toHaveCount(1);

    const calendar = await center(
      dock.getByRole("link", { name: "Calendar", exact: true }).locator(".tile-icon"),
    );
    await drag(mail, { x: calendar.box.x + calendar.box.width + 20, y: calendar.y });
    await page.mouse.up();
    await expect
      .poll(async () => (await dock.locator(".tile-label").allInnerTexts()).slice(0, 2))
      .toEqual(["Calendar", "Mail"]);
    await expect(dock.locator("[data-selected]")).toHaveCount(1);
    await expect(mail).toHaveAttribute("data-selected", "true");

    await page.keyboard.press("Delete");
    await expect(page.getByTestId("delete-dialog")).toContainText("Delete “Mail”?");
  });

  test("drops onto a breadcrumb to move up a level; Escape cancels a drag", async () => {
    await tile("Development").click();
    await tile("Frontend").click();
    const crumb = await center(
      page.getByTestId("breadcrumbs").getByRole("button", { name: "Bookmarks Bar" }),
    );
    await drag(tile("Vite"), crumb);
    await page.mouse.up();
    await expect(tile("Vite")).toHaveCount(0);

    await drag(tile("web.dev"), crumb);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(tile("web.dev")).toBeVisible();
    await expect(page.getByTestId("breadcrumbs")).toContainText("Frontend");
    await tile("web.dev").click();
    await expect.poll(async () => (await opened()).length).toBe(1);
  });

  test("snaps a drop in a row gap to the nearest row and insertion slot", async () => {
    await openThreeRowFolder();
    const backend = await center(tile("Backend"));
    await drag(tile("TypeScript Handbook"), {
      x: backend.box.x + 12,
      y: backend.box.y - 20,
    });
    await expect(tile("Backend")).toHaveClass(/tile--drop-before/);
    await page.mouse.up();
    await expect
      .poll(tileTitles)
      .toEqual([
        "React",
        "Frontend",
        "Bun",
        "Playwright",
        "TypeScript Handbook",
        "Backend",
        "npm",
        "Rust",
        "Go",
        "Stack Overflow",
        "Local dev server",
      ]);
  });

  test("appends a tile dropped below the last row", async () => {
    await openThreeRowFolder();
    const last = await center(tile("Local dev server"));
    const mainBox = await main().boundingBox();
    if (!mainBox) throw new Error("main not visible");
    const belowY = last.box.y + last.box.height + 8;
    expect(belowY).toBeLessThan(mainBox.y + mainBox.height);
    await drag(tile("React"), { x: last.x, y: belowY });
    await expect(
      main().locator(".tile--drop-before, .tile--drop-after, .tile--drop-into"),
    ).toHaveCount(0);
    await page.mouse.up();
    await expect
      .poll(tileTitles)
      .toEqual([
        "TypeScript Handbook",
        "Frontend",
        "Bun",
        "Playwright",
        "Backend",
        "npm",
        "Rust",
        "Go",
        "Stack Overflow",
        "Local dev server",
        "React",
      ]);
  });

  test("recomputes the drop target on release after scrolling without moving the mouse", async () => {
    await openThreeRowFolder();
    await page.setViewportSize({ width: 1440, height: 560 });
    const react = await center(tile("React"));
    await drag(tile("TypeScript Handbook"), { x: react.x + 20, y: react.y });
    await expect(tile("React")).toHaveClass(/tile--drop-after/);
    await main().evaluate((el) => {
      el.scrollTop = 280;
    });
    expect(await main().evaluate((el) => el.scrollTop)).toBeGreaterThan(200);
    await page.mouse.up();
    await expect
      .poll(tileTitles)
      .toEqual([
        "React",
        "Frontend",
        "Bun",
        "Playwright",
        "Backend",
        "TypeScript Handbook",
        "npm",
        "Rust",
        "Go",
        "Stack Overflow",
        "Local dev server",
      ]);
  });

  test("releasing outside the grid and dock cancels the drag", async () => {
    await openThreeRowFolder();
    const before = await tileTitles();
    const react = await center(tile("React"));
    await drag(tile("TypeScript Handbook"), { x: react.x + 20, y: react.y });
    await expect(tile("React")).toHaveClass(/tile--drop-after/);
    await page.mouse.move(10, 28, { steps: 4 });
    await expect(
      main().locator(".tile--drop-before, .tile--drop-after, .tile--drop-into"),
    ).toHaveCount(0);
    await page.mouse.up();
    await expect(page.getByTestId("drag-ghost")).toHaveCount(0);
    expect(await tileTitles()).toEqual(before);
  });

  test("Escape-cancelled drag clears click suppression after pointerup", async () => {
    const target = await center(tile("Hacker News").locator(".tile-icon"));
    await drag(tile("GitHub"), {
      x: target.box.x + target.box.width + 20,
      y: target.y,
    });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(await opened()).toEqual([]);

    await tile("GitHub").click();
    await expect.poll(async () => (await opened()).length).toBe(1);
    expect(await opened()).toEqual([{ url: "https://github.com", target: "current" }]);

    await drag(tile("GitHub"), {
      x: target.box.x + target.box.width + 20,
      y: target.y,
    });
    await expect(page.getByTestId("drag-ghost")).toContainText("GitHub");
    await page.mouse.up();
    await expect
      .poll(async () => (await tileTitles()).slice(0, 5))
      .toEqual(["Wikipedia", "MDN Web Docs", "Development", "Hacker News", "GitHub"]);
    expect(await opened()).toHaveLength(1);
  });

  for (const release of [
    {
      name: "window blur",
      emit: () => page.evaluate(() => window.dispatchEvent(new Event("blur"))),
    },
    {
      name: "pointercancel",
      emit: () =>
        page.evaluate(() =>
          window.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true })),
        ),
    },
  ]) {
    test(`Escape-cancelled drag clears click suppression after ${release.name}`, async () => {
      const target = await center(tile("Hacker News").locator(".tile-icon"));
      await syntheticDrag(tile("GitHub"), {
        x: target.box.x + target.box.width + 20,
        y: target.y,
      });
      await expect(page.getByTestId("drag-ghost")).toContainText("GitHub");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("drag-ghost")).toHaveCount(0);
      await release.emit();
      expect(await opened()).toEqual([]);

      await tile("GitHub").click();
      await expect.poll(async () => (await opened()).length).toBe(1);
      expect(await opened()).toEqual([{ url: "https://github.com", target: "current" }]);

      await drag(tile("GitHub"), {
        x: target.box.x + target.box.width + 20,
        y: target.y,
      });
      await expect(page.getByTestId("drag-ghost")).toContainText("GitHub");
      await page.mouse.up();
      await expect
        .poll(async () => (await tileTitles()).slice(0, 5))
        .toEqual(["Wikipedia", "MDN Web Docs", "Development", "Hacker News", "GitHub"]);
      expect(await opened()).toHaveLength(1);
    });
  }

  test("dragging near a vertical edge auto-scrolls a long folder", async () => {
    await page.setViewportSize({ width: 1440, height: 420 });
    await waitForCompactDock();
    await waitForTiles(page);
    const box = await main().boundingBox();
    if (!box) throw new Error("main not visible");
    const scrollTop = () => main().evaluate((el) => el.scrollTop);
    const maxScroll = await main().evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(maxScroll).toBeGreaterThan(0);

    const topTile = await center(tile("GitHub").locator(".tile-icon"));
    await page.mouse.move(topTile.x, topTile.y);
    await page.mouse.down();
    await page.mouse.move(topTile.x + 20, topTile.y + 10, { steps: 4 });
    await page.mouse.move(topTile.x + 10, box.y + box.height - 40, { steps: 10 });
    await expect.poll(scrollTop).toBeGreaterThan(0);
    await expect.poll(scrollTop).toBe(maxScroll);
    await expect(tile("Подписки - YouTube")).toHaveClass(/tile--drop-after/);
    await page.mouse.up();
    await expect
      .poll(async () => (await tileTitles()).slice(-2))
      .toEqual(["Подписки - YouTube", "GitHub"]);

    await main().evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect.poll(scrollTop).toBe(maxScroll);
    const bottomTile = await center(tile("GitHub").locator(".tile-icon"));
    await page.mouse.move(bottomTile.x, bottomTile.y);
    await page.mouse.down();
    await page.mouse.move(bottomTile.x + 20, bottomTile.y + 10, { steps: 4 });
    await page.mouse.move(bottomTile.x + 10, box.y + 44, { steps: 10 });
    await expect.poll(scrollTop).toBe(0);
    await expect(tile("Wikipedia")).toHaveClass(/tile--drop-after/);
    await page.mouse.up();
    await expect
      .poll(async () => {
        const titles = await tileTitles();
        return titles.indexOf("GitHub") - titles.indexOf("Wikipedia");
      })
      .toBe(1);
  });

  test("auto-scroll stops on Escape, pointerup, and moving over the dock", async () => {
    await page.setViewportSize({ width: 1440, height: 420 });
    await waitForCompactDock();
    await waitForTiles(page);
    const box = await main().boundingBox();
    if (!box) throw new Error("main not visible");
    const scrollTop = () => main().evaluate((el) => el.scrollTop);
    const resetScroll = () =>
      main().evaluate((el) => {
        el.scrollTop = 0;
      });
    const dragToBottomEdge = async (name: string) => {
      const start = await center(tile(name).locator(".tile-icon"));
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + 20, start.y + 10, { steps: 4 });
      await page.mouse.move(start.x, box.y + box.height - 40, { steps: 10 });
      await expect.poll(scrollTop).toBeGreaterThan(10);
    };

    await dragToBottomEdge("GitHub");
    await page.keyboard.press("Escape");
    const afterEscape = await scrollTop();
    await nextFrames(page);
    expect(await scrollTop()).toBe(afterEscape);
    await expect(page.getByTestId("drag-ghost")).toHaveCount(0);
    await page.mouse.up();

    await resetScroll();
    await dragToBottomEdge("Wikipedia");
    await page.mouse.up();
    const afterUp = await scrollTop();
    await nextFrames(page);
    expect(await scrollTop()).toBe(afterUp);
    await expect(page.getByTestId("drag-ghost")).toHaveCount(0);

    await resetScroll();
    await dragToBottomEdge("GitHub");
    const dock = await page.getByTestId("dock").boundingBox();
    if (!dock) throw new Error("dock not visible");
    await page.mouse.move(dock.x + dock.width / 2, dock.y + dock.height / 2, { steps: 6 });
    const afterDock = await scrollTop();
    await nextFrames(page);
    expect(await scrollTop()).toBe(afterDock);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(page.getByTestId("drag-ghost")).toHaveCount(0);
  });

  test("a fast flick drops at its final position even before the next frame runs", async () => {
    const from = await center(tile("GitHub").locator(".tile-icon"));
    const to = await center(tile("Hacker News").locator(".tile-icon"));
    const end = { x: to.box.x + to.box.width + 20, y: to.y };
    await page.evaluate(
      ({ from, end }) => {
        const source = [...document.querySelectorAll<HTMLElement>("[data-node-id]")].find(
          (el) => el.querySelector(".tile-label")?.textContent === "GitHub",
        );
        if (!source) throw new Error("GitHub tile not found");
        source.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientX: from.x,
            clientY: from.y,
            pointerId: 1,
          }),
        );
        const move = (x: number, y: number) =>
          window.dispatchEvent(
            new PointerEvent("pointermove", {
              bubbles: true,
              clientX: x,
              clientY: y,
              pointerId: 1,
            }),
          );
        move(from.x + 20, from.y + 10);
        for (let i = 1; i <= 12; i++) {
          const t = i / 12;
          move(from.x + 20 + (end.x - from.x - 20) * t, from.y + 10 + (end.y - from.y - 10) * t);
        }
        window.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            button: 0,
            clientX: end.x,
            clientY: end.y,
            pointerId: 1,
          }),
        );
      },
      { from: { x: from.x, y: from.y }, end },
    );
    await expect
      .poll(async () => (await tileTitles()).slice(0, 5))
      .toEqual(["Wikipedia", "MDN Web Docs", "Development", "Hacker News", "GitHub"]);
    await expect(page.getByTestId("drag-ghost")).toHaveCount(0);
    await expect(
      main().locator(".tile--drop-before, .tile--drop-after, .tile--drop-into"),
    ).toHaveCount(0);
  });

  test("Escape cancels a pending hit-test so no late drop indicator appears", async () => {
    const from = await center(tile("GitHub").locator(".tile-icon"));
    const to = await center(tile("Hacker News").locator(".tile-icon"));
    const end = { x: to.box.x + to.box.width + 20, y: to.y };
    await page.evaluate(
      ({ from, end }) => {
        const source = [...document.querySelectorAll<HTMLElement>("[data-node-id]")].find(
          (el) => el.querySelector(".tile-label")?.textContent === "GitHub",
        );
        if (!source) throw new Error("GitHub tile not found");
        source.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientX: from.x,
            clientY: from.y,
            pointerId: 1,
          }),
        );
        const move = (x: number, y: number) =>
          window.dispatchEvent(
            new PointerEvent("pointermove", {
              bubbles: true,
              clientX: x,
              clientY: y,
              pointerId: 1,
            }),
          );
        move(from.x + 20, from.y + 10);
        for (let i = 1; i <= 12; i++) {
          const t = i / 12;
          move(from.x + 20 + (end.x - from.x - 20) * t, from.y + 10 + (end.y - from.y - 10) * t);
        }
        window.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        );
        window.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            button: 0,
            clientX: end.x,
            clientY: end.y,
            pointerId: 1,
          }),
        );
      },
      { from: { x: from.x, y: from.y }, end },
    );
    await page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    await expect(page.getByTestId("drag-ghost")).toHaveCount(0);
    await expect(
      main().locator(".tile--drop-before, .tile--drop-after, .tile--drop-into"),
    ).toHaveCount(0);
    expect((await tileTitles()).slice(0, 5)).toEqual([
      "GitHub",
      "Wikipedia",
      "MDN Web Docs",
      "Development",
      "Hacker News",
    ]);
  });
});

test.describe("search", () => {
  test.beforeEach(({ mockNewTab }) => {
    ({ context, page } = mockNewTab);
  });

  test("filters the whole tree, navigates with arrows, opens with Enter", async () => {
    await page.getByTestId("search-button").click();
    const overlay = page.getByTestId("search-overlay");
    const input = overlay.getByRole("combobox");
    await expect(input).toBeFocused();
    await input.fill("css");
    await expect(overlay.getByRole("option")).toHaveCount(4);
    await expect(overlay.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await input.press("ArrowDown");
    await expect(overlay.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
    await input.press("Enter");
    await expect(overlay).toHaveCount(0);
    expect(await opened()).toEqual([{ url: "https://css-tricks.com", target: "current" }]);
  });

  test("Enter on a folder result navigates; Escape closes; the bookmark menu search prefills the host", async () => {
    await page.getByTestId("search-button").click();
    const overlay = page.getByTestId("search-overlay");
    await overlay.getByRole("combobox").fill("frontend");
    await overlay.getByRole("combobox").press("Enter");
    await expect(page.getByTestId("breadcrumbs").locator('[aria-current="location"]')).toHaveText(
      "Frontend",
    );

    await page.getByTestId("search-button").click();
    await overlay.getByRole("combobox").fill("zzz-nothing");
    await expect(overlay.getByText("No bookmarks found")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);
    await expect(page.getByTestId("breadcrumbs")).toContainText("Frontend");

    await tile("Vite").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Find other bookmarks from this site" }).click();
    await expect(overlay.getByRole("combobox")).toHaveValue("vite.dev");
    await expect(overlay.getByRole("option")).toHaveCount(1);
  });
});
