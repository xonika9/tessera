import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { launchExtension, setMockConfig, tileByLabel, waitForTiles } from "./helpers";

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
const overlay = () => page.getByTestId("search-overlay");
const searchInput = () => overlay().getByRole("combobox");
const searchButton = () => page.getByTestId("search-button");
const opened = () => page.evaluate(() => window.__tesseraOpenedTabs ?? []);
const focusedLabel = async () =>
  page.evaluate(
    () =>
      (document.activeElement as HTMLElement | null)?.querySelector<HTMLElement>(".tile-label")
        ?.textContent ?? null,
  );
const isMac = () => page.evaluate(() => /Mac|iPhone|iPad/i.test(navigator.platform));

test.describe("opening search from the keyboard", () => {
  test("/ and ⌘K / Ctrl+K open search; Escape returns focus to the search button", async () => {
    await page.keyboard.press("/");
    await expect(overlay()).toBeVisible();
    await expect(searchInput()).toBeFocused();
    await expect(searchInput()).toHaveValue("");
    await page.keyboard.press("Escape");
    await expect(overlay()).toHaveCount(0);
    await expect(searchButton()).toBeFocused();

    await page.keyboard.press("ControlOrMeta+k");
    await expect(overlay()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(overlay()).toHaveCount(0);
    await expect(searchButton()).toBeFocused();
  });

  test("a printable character opens search with it typed, on any layout", async () => {
    await page.keyboard.press("g");
    await expect(searchInput()).toHaveValue("g");
    // The caret follows the character, so the next letters extend it instead of replacing it.
    await page.keyboard.type("it");
    await expect(searchInput()).toHaveValue("git");
    await expect(overlay().getByRole("option").first()).toContainText("GitHub");
    await page.keyboard.press("Escape");

    // Playwright cannot press a Cyrillic key; this is the event a Russian layout produces.
    await page.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "п", code: "KeyG", bubbles: true, cancelable: true }),
      ),
    );
    await expect(searchInput()).toHaveValue("п");
    await page.keyboard.press("Escape");
    await expect(overlay()).toHaveCount(0);

    // ⌘K / Ctrl+K on a Russian layout (the key reports "л" but is the physical K).
    await page.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "л",
          code: "KeyK",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    await expect(searchInput()).toHaveValue("");
  });

  test("modifier shortcuts, Space, and typing inside a dialog do not open search", async () => {
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.press("Alt+x");
    await page.keyboard.press(" ");
    await page.keyboard.press("Enter");
    await expect(overlay()).toHaveCount(0);

    await main().click({ button: "right", position: { x: 700, y: 600 } });
    await page.getByRole("menuitem", { name: "Add bookmark" }).click();
    await page.getByTestId("bookmark-dialog").getByLabel("Name").fill("");
    await page.keyboard.type("x/?");
    await expect(page.getByTestId("bookmark-dialog").getByLabel("Name")).toHaveValue("x/?");
    await expect(overlay()).toHaveCount(0);
    await expect(page.getByTestId("shortcuts-dialog")).toHaveCount(0);
  });

  test("the typed character is not dropped when focus is on a tile", async () => {
    await tile("GitHub").focus();
    await page.keyboard.press("w");
    await expect(searchInput()).toHaveValue("w");
    await page.keyboard.press("Escape");
    // Opened from a tile: focus goes back to that tile.
    await expect(tile("GitHub")).toBeFocused();
  });
});

test.describe("tile focus and arrow navigation", () => {
  test("the grid and the dock are one Tab stop each", async () => {
    await expect(main().locator('[data-node-id][tabindex="0"]')).toHaveCount(1);
    await expect(page.getByTestId("dock").locator('[data-node-id][tabindex="0"]')).toHaveCount(1);
    await searchButton().focus();
    await page.keyboard.press("Tab");
    await expect(main().locator("[data-node-id]:focus")).toHaveCount(1);
    expect(await focusedLabel()).toBe("GitHub");
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("dock").locator("[data-node-id]:focus")).toHaveCount(1);
    expect(await focusedLabel()).toBe("Mail");
  });

  test("the Tab stop follows the last focused tile", async () => {
    await tile("MDN Web Docs").focus();
    await searchButton().focus();
    await page.keyboard.press("Tab");
    expect(await focusedLabel()).toBe("MDN Web Docs");
  });

  test("arrows move by the real columns; Home/End go to row ends; Enter opens", async () => {
    const columns = await page.evaluate(() => {
      const tops = [
        ...document.querySelectorAll('[data-testid="bookmark-grid"] [data-node-id]'),
      ].map((el) => Math.round(el.getBoundingClientRect().top));
      return tops.filter((top) => top === tops[0]).length;
    });
    expect(columns).toBeGreaterThan(3);
    const labels = await main().locator(".tile-label").allTextContents();

    await tile("GitHub").focus();
    await page.keyboard.press("ArrowRight");
    expect(await focusedLabel()).toBe(labels[1]);
    await page.keyboard.press("ArrowDown");
    expect(await focusedLabel()).toBe(labels[1 + columns]);
    await page.keyboard.press("ArrowLeft");
    expect(await focusedLabel()).toBe(labels[columns]);
    await page.keyboard.press("ArrowUp");
    expect(await focusedLabel()).toBe(labels[0]);
    await page.keyboard.press("ArrowUp");
    expect(await focusedLabel()).toBe(labels[0]);
    await page.keyboard.press("ArrowLeft");
    expect(await focusedLabel()).toBe(labels[0]);
    await page.keyboard.press("End");
    expect(await focusedLabel()).toBe(labels[columns - 1]);
    await page.keyboard.press("Home");
    expect(await focusedLabel()).toBe(labels[0]);
    await page.keyboard.press("ControlOrMeta+End");
    expect(await focusedLabel()).toBe(labels[labels.length - 1]);
    await page.keyboard.press("ControlOrMeta+Home");
    expect(await focusedLabel()).toBe(labels[0]);

    // Arrows stay inside the group: the dock is a separate stop.
    await page.keyboard.press("Enter");
    expect(await opened()).toEqual([{ url: "https://github.com", target: "current" }]);
    await page.keyboard.press("ControlOrMeta+Enter");
    expect(await opened()).toEqual([
      { url: "https://github.com", target: "current" },
      { url: "https://github.com", target: "background" },
    ]);
  });

  test("⌘Enter on a folder opens it in a background tab, Enter enters it", async () => {
    await tile("Reading list").focus();
    await page.keyboard.press("ControlOrMeta+Enter");
    const [first] = await opened();
    expect(first?.target).toBe("background");
    expect(first?.url).toContain("#folder=");
    await expect(page.getByTestId("breadcrumbs")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("breadcrumbs")).toContainText("Reading list");
  });

  test("the dock moves left and right only", async () => {
    await tile("GitHub").focus();
    await page.keyboard.press("Tab");
    const dock = page.getByTestId("dock");
    await expect(dock.locator("[data-node-id]:focus")).toHaveCount(1);
    await page.keyboard.press("ArrowRight");
    expect(await focusedLabel()).toBe("Calendar");
    await page.keyboard.press("ArrowDown");
    expect(await focusedLabel()).toBe("Calendar");
    await page.keyboard.press("End");
    await expect(dock.locator("[data-node-id]:focus")).toHaveCount(1);
    await page.keyboard.press("Home");
    expect(await focusedLabel()).toBe("Mail");
  });

  test("the context-menu keys open the menu at the focused tile", async () => {
    await tile("Wikipedia").focus();
    await page.keyboard.press("Shift+F10");
    await expect(menu()).toBeVisible();
    await expect(menu().getByRole("menuitem", { name: "Open in new tab" })).toBeVisible();
    const tileBox = await tile("Wikipedia").boundingBox();
    const menuBox = await menu().boundingBox();
    if (!tileBox || !menuBox) throw new Error("not visible");
    expect(Math.abs(menuBox.x - (tileBox.x + tileBox.width / 2))).toBeLessThan(24);
    expect(menuBox.y).toBeGreaterThanOrEqual(tileBox.y);
    expect(menuBox.y).toBeLessThan(tileBox.y + tileBox.height);
    await page.keyboard.press("Escape");
    await expect(menu()).toHaveCount(0);
    await expect(tile("Wikipedia")).toBeFocused();
    await expect(main().locator("[data-selected]")).toHaveCount(0);

    await page.keyboard.press("ContextMenu");
    await expect(menu()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tile("Wikipedia")).toBeFocused();
  });
});

test.describe("shortcuts act on the focused tile", () => {
  test("Shift+Space selects, then ⌫ opens the delete dialog on Cancel", async () => {
    await tile("GitHub").focus();
    await page.keyboard.press("Shift+Space");
    await expect(tile("GitHub")).toHaveAttribute("data-selected", "true");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await expect(main().locator("[data-selected]")).toHaveCount(2);
    await page.keyboard.press("Space");
    await expect(main().locator("[data-selected]")).toHaveCount(1);
    await page.keyboard.press("Backspace");
    const dialog = page.getByTestId("delete-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Delete “GitHub”?");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    // The dialog gives focus back to the tile it was opened from.
    expect(await focusedLabel()).toBe("Wikipedia");
  });

  test("without a selection ⌫ deletes the focused tile and focus stays in the grid", async () => {
    await tile("Wikipedia").focus();
    await page.keyboard.press("Backspace");
    const dialog = page.getByTestId("delete-dialog");
    await expect(dialog).toContainText("Delete “Wikipedia”?");
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(tile("Wikipedia")).toHaveCount(0);
    expect(await focusedLabel()).toBe("MDN Web Docs");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(tile("Wikipedia")).toBeVisible();
  });

  test("⌘X / ⌘C act on the focused tile and Space on a folder selects it without opening it", async () => {
    await tile("GitHub").focus();
    await page.keyboard.press("ControlOrMeta+x");
    await expect(page.getByTestId("cut-indicator")).toContainText("Cut: 1");
    await tile("Development").focus();
    await page.keyboard.press("Space");
    await expect(tile("Development")).toHaveAttribute("data-selected", "true");
    await expect(page.getByTestId("breadcrumbs")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+c");
    await expect(page.getByTestId("toast")).toContainText("Copied 17 links");
  });
});

test.describe("focus restoration", () => {
  test("entering a folder focuses its first tile; going up focuses the folder left", async () => {
    await tile("Development").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("breadcrumbs")).toContainText("Development");
    expect(await focusedLabel()).toBe("TypeScript Handbook");

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("breadcrumbs")).toHaveCount(0);
    await expect(tile("Development")).toBeFocused();

    // Several levels up through the breadcrumb: the child of the target that we came through.
    await page.keyboard.press("Enter");
    await tile("Frontend").focus();
    await page.keyboard.press("Enter");
    expect(await focusedLabel()).toBe("Vite");
    await page.getByTestId("breadcrumbs").getByRole("button").first().click();
    await expect(page.getByTestId("breadcrumbs")).toHaveCount(0);
    await expect(tile("Development")).toBeFocused();
  });

  test("browser Back returns focus to the folder it left", async () => {
    await tile("Reading list").click();
    expect(await focusedLabel()).toBe("Smashing Magazine");
    await page.goBack();
    await expect(page.getByTestId("breadcrumbs")).toHaveCount(0);
    await expect(tile("Reading list")).toBeFocused();
  });

  test("choosing a folder in search focuses its first tile", async () => {
    await page.keyboard.press("/");
    await searchInput().fill("frontend");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("breadcrumbs")).toContainText("Frontend");
    expect(await focusedLabel()).toBe("Vite");
  });

  test("closing search after clicking the search button focuses the button", async () => {
    await searchButton().click();
    await page.keyboard.press("Escape");
    await expect(searchButton()).toBeFocused();
  });
});

test.describe("accessible names", () => {
  test("bookmark tiles are named by their title, not by the icon's text", async () => {
    const dock = page.getByTestId("dock");
    await expect(dock.getByRole("link", { name: "Mail", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Hacker News", exact: true })).toBeVisible();
    // The stem text drawn in the icon is decoration.
    await expect(main().locator(".tile-icon:not([aria-hidden])")).toHaveCount(0);
  });

  test("folders are announced with their bookmark count (English)", async () => {
    await expect(
      main().getByRole("button", { name: "Development, folder, 17 bookmarks", exact: true }),
    ).toBeVisible();
    await expect(
      main().getByRole("button", { name: "Reading list, folder, 3 bookmarks", exact: true }),
    ).toBeVisible();
    await expect(
      main().getByRole("button", { name: "Empty folder, folder, empty", exact: true }),
    ).toBeVisible();
  });

  test("folders are announced with proper Russian plural forms", async () => {
    await setMockConfig(page, { language: "ru" });
    await expect(
      main().getByRole("button", { name: "Development, папка, 17 закладок", exact: true }),
    ).toBeVisible();
    await expect(
      main().getByRole("button", { name: "Reading list, папка, 3 закладки", exact: true }),
    ).toBeVisible();
    await expect(
      main().getByRole("button", { name: "News, папка, 4 закладки", exact: true }),
    ).toBeVisible();
    await expect(
      main().getByRole("button", { name: "Empty folder, папка, пусто", exact: true }),
    ).toBeVisible();
  });
});

test.describe("keyboard shortcuts sheet", () => {
  test("? opens it, Escape closes it, and / still opens search", async () => {
    await page.keyboard.press("?");
    const sheet = page.getByTestId("shortcuts-dialog");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Keyboard shortcuts" })).toBeVisible();
    await expect(overlay()).toHaveCount(0);

    const mac = await isMac();
    await expect(sheet).toContainText(mac ? "⌘K" : "Ctrl+K");
    await expect(sheet).toContainText(mac ? "⌘Z" : "Ctrl+Z");
    await expect(sheet).toContainText(mac ? "⌫" : "Del");
    await expect(sheet).toContainText("Shift+F10");
    await expect(sheet.getByText("Search bookmarks")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Done" })).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);

    await page.keyboard.press("/");
    await expect(overlay()).toBeVisible();
    await expect(page.getByTestId("shortcuts-dialog")).toHaveCount(0);
  });

  test("the empty-area menu has a Keyboard shortcuts item", async () => {
    await main().click({ button: "right", position: { x: 700, y: 600 } });
    await menu().getByRole("menuitem", { name: "Keyboard shortcuts" }).click();
    await expect(page.getByTestId("shortcuts-dialog")).toBeVisible();
  });

  test("it is translated", async () => {
    await setMockConfig(page, { language: "ru" });
    await page.keyboard.press("?");
    const sheet = page.getByTestId("shortcuts-dialog");
    await expect(sheet.getByRole("heading", { name: "Сочетания клавиш" })).toBeVisible();
    await expect(sheet).toContainText("Пробел");
  });
});

test.describe("reduced motion", () => {
  const durations = () =>
    page.evaluate(() => {
      const tab = document.querySelector(".topbar-item") as HTMLElement;
      return getComputedStyle(tab).transitionDuration;
    });

  test("transitions and dialog animations are switched off", async () => {
    expect(await durations()).toBe("0.12s");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await durations()).toBe("1e-05s");

    await page.keyboard.press("?");
    const animation = await page
      .getByTestId("shortcuts-dialog")
      .evaluate((el) => getComputedStyle(el).animationDuration);
    expect(animation).toBe("1e-05s");
  });
});
