import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import {
  launchMockNewTab,
  nextFrames,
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
const overlay = () => page.getByTestId("search-overlay");
const searchInput = () => overlay().getByRole("combobox");
const opened = () => page.evaluate(() => window.__tesseraOpenedTabs ?? []);

test("Escape after reloading in a subfolder steps back instead of duplicating history", async () => {
  await tile("Development").click();
  await tile("Frontend").click();
  const crumbs = page.getByTestId("breadcrumbs");
  await expect(crumbs).toContainText("Frontend");

  await page.reload();
  await waitForTiles(page);
  await expect(crumbs).toContainText("Frontend");

  await page.keyboard.press("Escape");
  await expect(crumbs).toContainText("Development");
  await expect(crumbs).not.toContainText("Frontend");

  await page.goBack();
  await expect(crumbs).toHaveCount(0);
  await expect(main()).toHaveAttribute("data-folder-id", "1");
});

test("a partially failed Move to… keeps the failed item selected", async () => {
  await tile("GitHub").click({ modifiers: ["Shift"] });
  await tile("Wikipedia").click({ modifiers: ["Shift"] });
  await expect(main().locator("[data-selected]")).toHaveCount(2);
  await page.evaluate(() => {
    window.__tesseraMockMoveFailure = { remaining: 1 };
  });

  await tile("GitHub").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to…" }).click();
  const dialog = page.getByTestId("move-dialog");
  await dialog.getByPlaceholder("Find a folder").fill("personal");
  await expect(dialog.getByRole("option").first()).toContainText("Personal");
  await page.keyboard.press("Enter");

  await expect(dialog).toHaveCount(0);
  await expect(tile("GitHub")).toHaveCount(0);
  await expect(tile("Wikipedia")).toBeVisible();
  await expect(main().locator("[data-selected]")).toHaveCount(1);
  await expect(tile("Wikipedia")).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("toast")).toContainText("Moved: GitHub");
});

test("entering an empty folder focuses its container so Tab reaches Add bookmark", async () => {
  await tile("Empty folder").focus();
  await page.keyboard.press("Enter");
  const empty = page.getByTestId("empty-folder");
  await expect(empty).toBeVisible();
  await expect(empty).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page.getByTestId("bookmark-dialog")).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(empty.getByRole("button", { name: "Add bookmark" })).toBeFocused();
});

test("deleting the last tiles in a folder focuses its empty state", async () => {
  await tile("Reading list").click();
  await expect(page.getByTestId("breadcrumbs")).toContainText("Reading list");
  await tile("Smashing Magazine").focus();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(main().locator("[data-selected]")).toHaveCount(3);
  await page.keyboard.press("Delete");
  await page.getByTestId("delete-dialog").getByRole("button", { name: "Delete" }).click();

  const empty = page.getByTestId("empty-folder");
  await expect(empty).toBeVisible();
  await expect(empty).toBeFocused();
});

test("adding the first bookmark to an empty folder focuses the new tile", async () => {
  await tile("Empty folder").click();
  const empty = page.getByTestId("empty-folder");
  await empty.getByRole("button", { name: "Add bookmark" }).click();
  const dialog = page.getByTestId("bookmark-dialog");
  await dialog.getByLabel("Name").fill("Fresh");
  await dialog.getByLabel("URL").fill("https://fresh.example");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();

  await expect(dialog).toHaveCount(0);
  await expect(tile("Fresh")).toBeVisible();
  await expect(tile("Fresh")).toBeFocused();
});

test("Cmd/Ctrl+Enter on a folder result opens it in the background and keeps search open", async () => {
  await page.keyboard.press("/");
  await searchInput().fill("Reading list");
  const result = overlay().getByRole("option").filter({ hasText: "Reading list" });
  await expect(result).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+Enter");

  await expect.poll(opened).toHaveLength(1);
  const [first] = await opened();
  expect(first?.target).toBe("background");
  expect(first?.url).toMatch(/#folder=1-7$/);
  await expect(overlay()).toBeVisible();
  await expect(main()).toHaveAttribute("data-folder-id", "1");
});

test("Cmd/Ctrl+Click on a folder result opens it in the background and keeps search open", async () => {
  await page.keyboard.press("/");
  await searchInput().fill("Development");
  const result = overlay().getByRole("option").filter({ hasText: "Development" }).first();
  await result.click({ modifiers: ["ControlOrMeta"] });

  await expect.poll(opened).toHaveLength(1);
  const [first] = await opened();
  expect(first?.target).toBe("background");
  expect(first?.url).toMatch(/#folder=1-4$/);
  await expect(overlay()).toBeVisible();
  await expect(main()).toHaveAttribute("data-folder-id", "1");
});

test("switching background file -> color -> file never renders the old revoked blob URL", async () => {
  await seedWallpaper(page);
  await setMockConfig(page, {
    theme: { backgroundSource: "file", backgroundFileName: "wall.png" },
  });
  const background = page.locator(".background-image");
  await expect
    .poll(() => background.evaluate((el) => el.style.backgroundImage))
    .toMatch(/^url\("blob:/);
  const firstImage = await background.evaluate((el) => el.style.backgroundImage);
  const firstBlob = firstImage.match(/blob:[^")']+/)?.[0];
  expect(firstBlob).toBeTruthy();

  await page.evaluate(() => {
    const target = document.querySelector<HTMLElement>(".background-image");
    if (!target) throw new Error("no background");
    const log: { source: string | null; image: string }[] = [];
    const state = window as Window & { __backgroundLog?: typeof log };
    state.__backgroundLog = log;
    new MutationObserver(() => {
      log.push({ source: target.getAttribute("data-source"), image: target.style.backgroundImage });
    }).observe(target, { attributes: true, attributeFilter: ["style", "data-source"] });
  });

  const updateTheme = (patch: Record<string, unknown>) =>
    page.evaluate((themePatch) => {
      const raw = localStorage.getItem("tessera:config");
      const current = raw ? (JSON.parse(raw) as { theme?: Record<string, unknown> }) : {};
      const next = { ...current, theme: { ...(current.theme ?? {}), ...themePatch } };
      localStorage.setItem("tessera:config", JSON.stringify(next));
      window.dispatchEvent(new StorageEvent("storage", { key: "tessera:config" }));
    }, patch);

  await updateTheme({ backgroundSource: "color", backgroundColor: "#123456" });
  await expect(background).toHaveAttribute("data-source", "color");
  await nextFrames(page);

  await page.evaluate(() => {
    const log = (window as Window & { __backgroundLog?: unknown[] }).__backgroundLog;
    if (log) log.length = 0;
  });
  await updateTheme({ backgroundSource: "file" });
  await expect(background).toHaveAttribute("data-source", "file");
  await expect
    .poll(() => background.evaluate((el) => el.style.backgroundImage))
    .toMatch(/^url\("blob:/);
  const secondImage = await background.evaluate((el) => el.style.backgroundImage);
  expect(secondImage).not.toBe(firstImage);

  const log = await page.evaluate(
    () => (window as Window & { __backgroundLog?: { image: string }[] }).__backgroundLog ?? [],
  );
  expect(log.length).toBeGreaterThan(0);
  for (const entry of log) expect(entry.image).not.toContain(firstBlob);
});

test("dialog inputs keep the native context menu", async () => {
  await tile("GitHub").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit…" }).click();
  const dialog = page.getByTestId("bookmark-dialog");
  const input = dialog.getByLabel("URL");
  await expect(input).toBeVisible();
  const prevented = await input.evaluate((element) => {
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
});
