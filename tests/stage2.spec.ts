import { type BrowserContext, expect, type Locator, type Page, test } from "@playwright/test";
import { launchExtension, tileByLabel, waitForTiles } from "./helpers";

let context: BrowserContext;
let page: Page;

test.beforeEach(async () => {
  const launched = await launchExtension();
  context = launched.context;
  page = await context.newPage();
  await page.goto(`chrome-extension://${launched.extensionId}/newtab.html?mock=1`);
  await waitForTiles(page);
});

test.afterEach(async () => {
  await context.close();
});

const main = () => page.getByTestId("main");
const tile = (name: string) => tileByLabel(page, name);
const menu = () => page.getByTestId("context-menu");
const menuItems = () => menu().getByRole("menuitem").locator("[data-menu-label]");
const tileTitles = () => main().locator(".tile-label").allInnerTexts();
const opened = () => page.evaluate(() => window.__tesseraOpenedTabs ?? []);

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

test.describe("context menus", () => {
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
    // Icons on the left, shortcuts on the right, Delete… styled as destructive.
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

    // The folder page URL opens straight into that folder.
    await page.goto(log[3]?.url ?? "");
    await page.reload();
    await waitForTiles(page);
    await expect(page.getByTestId("breadcrumbs").locator('[aria-current="location"]')).toHaveText(
      "Reading list",
    );
  });

  test("menu closes on Escape and outside click", async () => {
    await tile("GitHub").click({ button: "right" });
    await page.keyboard.press("Escape");
    await expect(menu()).toHaveCount(0);
    await expect(main()).toHaveAttribute("data-folder-id", "1");
    await rightClickEmpty();
    await page.mouse.click(10, 70);
    await expect(menu()).toHaveCount(0);
  });
});

test.describe("dialogs", () => {
  test("add, edit, and delete a bookmark", async () => {
    await rightClickEmpty();
    await page.getByRole("menuitem", { name: "Add bookmark" }).click();
    const dialog = page.getByTestId("bookmark-dialog");
    await dialog.getByLabel("Name").fill("Tessera docs");
    await dialog.getByLabel("URL").fill("not a url ::");
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(dialog.getByText("Enter a valid URL")).toBeVisible();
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

  test("add and rename a folder; Escape cancels a dialog without navigating", async () => {
    await rightClickEmpty();
    await page.getByRole("menuitem", { name: "Add folder" }).click();
    const dialog = page.getByTestId("folder-dialog");
    await expect(dialog.getByLabel("Name")).toHaveValue("New folder");
    await dialog.getByLabel("Name").fill("Projects");
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(tile("Projects")).toHaveAttribute("data-kind", "folder");

    await tile("Projects").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Edit…" }).click();
    await dialog.getByLabel("Name").fill("Side projects");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(tile("Projects")).toBeVisible();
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
    // A second open New Tab page picks the change up without a reload.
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
    // Two clicks: a color, then a symbol.
    await designer.locator('[data-color="#16a34a"]').click();
    await designer.locator('[data-glyph="router"]').click();
    await expect(designer.locator('[data-glyph="router"]')).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.getByText("Using a custom image.")).toBeVisible();
    const img = tile("Router admin").locator(".tile-icon--custom img");
    await expect(img).toBeVisible();
    // The generated image is the green tile color with a light symbol in the middle.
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
  test("Cut on a bookmark, Paste into another folder", async () => {
    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Cut" }).click();
    await expect(tile("GitHub")).toHaveClass(/tile--cut/);

    await tile("Reading list").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Paste" }).click();
    await expect(tile("GitHub")).toHaveCount(0);
    await tile("Reading list").click();
    expect(await tileTitles()).toEqual(["Smashing Magazine", "A List Apart", "Lobsters", "GitHub"]);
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
    expect((await tileTitles()).slice(0, 3)).toEqual(["Wikipedia", "MDN Web Docs", "Hacker News"]);

    await tile("Wikipedia").click({ modifiers: ["Shift"] });
    await tile("Figma").click();
    await expect(main().locator("[data-selected]")).toHaveCount(0);
  });

  test("Shift+marquee extends the selection", async () => {
    await tile("Notion").click({ modifiers: ["Shift"] });
    const a = await center(tile("GitHub"));
    await page.keyboard.down("Shift");
    await page.mouse.move(a.box.x - 20, a.box.y - 20);
    await page.mouse.down();
    await page.mouse.move(a.x, a.y, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up("Shift");
    await expect(main().locator("[data-selected]")).toHaveCount(2);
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

  test("cut clipboard survives folder navigation", async () => {
    await tile("GitHub").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Cut" }).click();
    const chip = page.getByTestId("cut-indicator");
    await expect(chip).toContainText("Cut: 1");
    await tile("Reading list").click();
    await expect(page.getByTestId("breadcrumbs")).toContainText("Reading list");
    await expect(chip).toContainText("Cut: 1");
  });

  test("external deletion prunes cut entries that leave the tree", async () => {
    const extensionId = new URL(page.url()).host;
    const ids = await page.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const bar = root?.children?.[0];
      if (!bar) throw new Error("no bookmarks bar");
      const alpha = await chrome.bookmarks.create({
        parentId: bar.id,
        title: "External Alpha",
        url: "https://alpha.example/",
      });
      const beta = await chrome.bookmarks.create({
        parentId: bar.id,
        title: "External Beta",
        url: "https://beta.example/",
      });
      return { alpha: alpha.id, beta: beta.id };
    });
    await page.goto(`chrome-extension://${extensionId}/newtab.html`);
    await waitForTiles(page);
    await tile("External Alpha").click({ modifiers: ["Shift"] });
    await tile("External Beta").click({ modifiers: ["Shift"] });
    await page.keyboard.press("ControlOrMeta+x");
    const chip = page.getByTestId("cut-indicator");
    await expect(chip).toContainText("Cut: 2");

    await page.evaluate(async (id) => {
      await chrome.bookmarks.removeTree(id);
    }, ids.alpha);
    await expect(tile("External Alpha")).toHaveCount(0);
    await expect(chip).toContainText("Cut: 1");

    await page.evaluate(async (id) => {
      await chrome.bookmarks.removeTree(id);
    }, ids.beta);
    await expect(tile("External Beta")).toHaveCount(0);
    await expect(chip).toHaveCount(0);
  });
});

test.describe("drag and drop", () => {
  test("reorders tiles with an insertion indicator", async () => {
    const target = await center(tile("Hacker News").locator(".tile-icon"));
    await drag(tile("GitHub"), { x: target.box.x + target.box.width + 20, y: target.y });
    await expect(tile("Hacker News")).toHaveClass(/tile--drop-after/);
    await expect(page.getByTestId("drag-ghost")).toContainText("GitHub");
    await page.mouse.up();
    expect((await tileTitles()).slice(0, 5)).toEqual([
      "Wikipedia",
      "MDN Web Docs",
      "Development",
      "Hacker News",
      "GitHub",
    ]);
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
    expect(await tileTitles()).toEqual([
      "Smashing Magazine",
      "A List Apart",
      "Lobsters",
      "GitHub",
      "Wikipedia",
    ]);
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
    // The cancelled drag must not swallow the next real click.
    await tile("web.dev").click();
    await expect.poll(async () => (await opened()).length).toBe(1);
  });
});

test.describe("search", () => {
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
