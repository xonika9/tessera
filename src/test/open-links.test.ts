import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openUrl, openUrls } from "#app/newtab/actions";
import { BookmarkTile } from "#app/newtab/components/BookmarkTile";
import { dismissToast, useToastStore } from "#app/newtab/state/toast-store";
import { createChromePlatform } from "#app/platform/chrome";
import { getPlatform } from "#app/platform/index";
import { createTranslator } from "#app/shared/i18n";
import { isBookmarklet } from "#app/shared/url";

const toast = () => useToastStore.getState().toast;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dismissToast();
});

describe("chrome platform tabs adapter", () => {
  it("keeps opening tabs after one fails and returns the failure count", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const create = vi.fn(async ({ url }: { url: string }) => {
      if (url === "https://two.test") throw new Error("blocked URL");
      return {};
    });
    const windowsCreate = vi.fn();
    vi.stubGlobal("chrome", { tabs: { create }, windows: { create: windowsCreate } });

    const platform = createChromePlatform();
    const failed = await platform.tabs.openMany(
      ["https://one.test", "https://two.test", "https://three.test"],
      "tab",
    );

    expect(failed).toBe(1);
    expect(create.mock.calls.map(([options]) => options)).toEqual([
      { url: "https://one.test", active: false },
      { url: "https://two.test", active: false },
      { url: "https://three.test", active: false },
    ]);
    expect(windowsCreate).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });

  it("counts bookmarklets as unopened without executing them", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const create = vi.fn(async (_options: { url: string }) => ({}));
    const windowsCreate = vi.fn();
    vi.stubGlobal("chrome", { tabs: { create }, windows: { create: windowsCreate } });

    const platform = createChromePlatform();
    const failed = await platform.tabs.openMany(
      ["https://one.test", "javascript:alert(1)", "https://three.test"],
      "tab",
    );

    expect(failed).toBe(1);
    expect(create.mock.calls.map(([options]) => options.url)).toEqual([
      "https://one.test",
      "https://three.test",
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("skips bookmarklets and opens the remaining URLs in a new or incognito window", async () => {
    const windowsCreate = vi.fn(async () => ({}));
    vi.stubGlobal("chrome", { windows: { create: windowsCreate } });

    const platform = createChromePlatform();
    const windowFailed = await platform.tabs.openMany(
      ["https://one.test", "javascript:alert(1)", "https://three.test"],
      "window",
    );
    const incognitoFailed = await platform.tabs.openMany(
      ["javascript:void(0)", "https://two.test"],
      "incognito",
    );

    expect(windowFailed).toBe(1);
    expect(incognitoFailed).toBe(1);
    expect(windowsCreate.mock.calls).toEqual([
      [{ url: ["https://one.test", "https://three.test"], incognito: false }],
      [{ url: ["https://two.test"], incognito: true }],
    ]);
  });

  it("opens no window when every URL in the batch is a bookmarklet", async () => {
    const windowsCreate = vi.fn();
    vi.stubGlobal("chrome", { windows: { create: windowsCreate } });

    const failed = await createChromePlatform().tabs.openMany(
      ["javascript:alert(1)", "javascript:void(0)"],
      "window",
    );

    expect(failed).toBe(2);
    expect(windowsCreate).not.toHaveBeenCalled();
  });

  it("reports the full batch count when opening a mixed window batch fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const windowsCreate = vi.fn(async () => {
      throw new Error("window blocked");
    });
    vi.stubGlobal("chrome", { windows: { create: windowsCreate } });

    const failed = await createChromePlatform().tabs.openMany(
      ["https://one.test", "javascript:alert(1)"],
      "incognito",
    );

    expect(failed).toBe(2);
    expect(windowsCreate).toHaveBeenCalledWith({
      url: ["https://one.test"],
      incognito: true,
    });
  });

  it("reports an incognito window failure without retrying as a normal window", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const windowsCreate = vi.fn(async () => {
      throw new Error("incognito not allowed");
    });
    const tabsCreate = vi.fn();
    vi.stubGlobal("chrome", {
      tabs: { create: tabsCreate },
      windows: { create: windowsCreate },
    });

    const platform = createChromePlatform();
    const urls = ["https://one.test", "https://two.test"];
    const failed = await platform.tabs.openMany(urls, "incognito");

    expect(failed).toBe(2);
    expect(windowsCreate).toHaveBeenCalledTimes(1);
    expect(windowsCreate).toHaveBeenCalledWith({ url: urls, incognito: true });
    expect(tabsCreate).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });

  it("reports a normal window failure with the whole batch count", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const windowsCreate = vi.fn(async () => {
      throw new Error("window blocked");
    });
    const tabsCreate = vi.fn();
    vi.stubGlobal("chrome", {
      tabs: { create: tabsCreate },
      windows: { create: windowsCreate },
    });

    const platform = createChromePlatform();
    const failed = await platform.tabs.openMany(["https://one.test", "https://two.test"], "window");

    expect(failed).toBe(2);
    expect(windowsCreate).toHaveBeenCalledWith({
      url: ["https://one.test", "https://two.test"],
      incognito: false,
    });
    expect(tabsCreate).not.toHaveBeenCalled();
  });

  it("rejects a single link failure from the browser", async () => {
    const create = vi.fn(async () => {
      throw new Error("blocked URL");
    });
    vi.stubGlobal("chrome", { tabs: { create } });

    const platform = createChromePlatform();
    await expect(platform.tabs.open("https://blocked.test", "background")).rejects.toThrow(
      "blocked URL",
    );
    expect(create).toHaveBeenCalledWith({ url: "https://blocked.test", active: false });
  });

  it("rejects bookmarklets on single open without navigating or executing them", async () => {
    const tabsCreate = vi.fn();
    const tabsUpdate = vi.fn(async () => {
      throw new Error("simulated javascript: rejection");
    });
    const getCurrent = vi.fn(async () => ({ id: 7 }));
    vi.stubGlobal("chrome", {
      tabs: { create: tabsCreate, update: tabsUpdate, getCurrent },
    });

    const platform = createChromePlatform();
    await expect(platform.tabs.open("javascript:alert(1)", "current")).rejects.toThrow();
    expect(tabsUpdate).not.toHaveBeenCalled();
    expect(tabsCreate).not.toHaveBeenCalled();
  });

  it("opens an extension page at the runtime URL and propagates failures", async () => {
    const create = vi.fn(async (_options: { url: string }) => ({}));
    const getURL = vi.fn((path: string) => `chrome-extension://ext/${path}`);
    vi.stubGlobal("chrome", { runtime: { getURL }, tabs: { create } });

    const platform = createChromePlatform();
    await platform.tabs.openExtensionPage("newtab.html");
    expect(getURL).toHaveBeenCalledWith("newtab.html");
    expect(create).toHaveBeenCalledWith({ url: "chrome-extension://ext/newtab.html" });

    create.mockRejectedValueOnce(new Error("tabs unavailable"));
    await expect(platform.tabs.openExtensionPage("newtab.html")).rejects.toThrow(
      "tabs unavailable",
    );
  });

  it("reads the active tab via activeTab currentWindow query and falls back to lastFocusedWindow", async () => {
    const query = vi.fn(
      async (filter: chrome.tabs.QueryInfo): Promise<Partial<chrome.tabs.Tab>[]> => {
        if (filter.currentWindow) {
          return [{ url: "https://example.test/page", title: "Example" }];
        }
        return [];
      },
    );
    vi.stubGlobal("chrome", {
      runtime: { getURL: (path: string) => `chrome-extension://ext/${path}` },
      tabs: { query },
    });

    const platform = createChromePlatform();
    expect(await platform.tabs.getActive()).toEqual({
      title: "Example",
      url: "https://example.test/page",
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith({ active: true, currentWindow: true });

    query.mockReset();
    query.mockImplementation(async (filter: chrome.tabs.QueryInfo) => {
      if (filter.currentWindow) return [{ url: "chrome-extension://ext/popup.html" }];
      if (filter.lastFocusedWindow) return [{ url: "https://fallback.test/", title: "Fallback" }];
      return [];
    });
    expect(await platform.tabs.getActive()).toEqual({
      title: "Fallback",
      url: "https://fallback.test/",
    });

    query.mockReset();
    query.mockResolvedValue([{}]);
    expect(await platform.tabs.getActive()).toBeNull();
  });
});

describe("BookmarkTile href safety", () => {
  it.each([
    ["javascript:alert(1)"],
    ["  JaVaScRiPt:alert(1)"],
    ["java\tscript:alert(1)"],
    ["java\nscript:alert(1)"],
    ["java\rscript:alert(1)"],
    ["\u0001javascript:alert(1)"],
  ])("recognizes non-canonical bookmarklet %j", (url) => {
    expect(isBookmarklet(url)).toBe(true);
  });

  it.each([
    "https://example.com/?q=javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "mailto:user@example.com",
    "about:blank",
  ])("does not treat %s as a bookmarklet", (url) => {
    expect(isBookmarklet(url)).toBe(false);
  });

  it("omits href for javascript: bookmarklets and keeps href for normal URLs", () => {
    const bookmarkletHtml = renderToStaticMarkup(
      createElement(BookmarkTile, {
        node: { id: "bm-1", title: "Run script", url: "javascript:alert(1)" },
        iconSize: 64,
        tabIndex: 0,
      }),
    );
    expect(bookmarkletHtml).not.toContain("href=");
    expect(bookmarkletHtml).toContain('role="link"');
    expect(bookmarkletHtml).toContain("Run script");

    const normalHtml = renderToStaticMarkup(
      createElement(BookmarkTile, {
        node: { id: "bm-2", title: "Example", url: "https://example.com/" },
        iconSize: 64,
        tabIndex: 0,
      }),
    );
    expect(normalHtml).toContain('href="https://example.com/"');
    expect(normalHtml).not.toContain('role="link"');
  });
});

describe("opening links reports failures with localized notices", () => {
  it("shows a notice when a single link fails, including a simulated javascript: rejection", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const open = vi
      .spyOn(getPlatform().tabs, "open")
      .mockRejectedValue(new Error("simulated javascript: rejection"));

    await openUrl("javascript:alert(1)", "current");

    expect(open).toHaveBeenCalledWith("javascript:alert(1)", "current");
    expect(toast()?.message).toBe("Couldn't open the link");
  });

  it("reports how many links a group open skipped", async () => {
    vi.spyOn(getPlatform().tabs, "openMany").mockResolvedValue(1);

    await openUrls(["https://one.test", "https://two.test", "https://three.test"], "tab");

    expect(toast()?.message).toBe("Couldn't open 1 link");
  });

  it("falls back to the whole batch count when openMany rejects", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(getPlatform().tabs, "openMany").mockRejectedValue(new Error("window failed"));

    await openUrls(["https://one.test", "https://two.test"], "incognito");

    expect(toast()?.message).toBe("Couldn't open 2 links");
  });

  it("has English and Russian notices for open failures", () => {
    expect(createTranslator("en")("toast.openFailed")).toBe("Couldn't open the link");
    expect(createTranslator("ru")("toast.openFailed")).toBe("Не удалось открыть ссылку");
    expect(createTranslator("en")("toast.openManyFailed", { count: 1 })).toBe(
      "Couldn't open 1 link",
    );
    expect(createTranslator("en")("toast.openManyFailed", { count: 2 })).toBe(
      "Couldn't open 2 links",
    );
    expect(createTranslator("ru")("toast.openManyFailed", { count: 1 })).toBe(
      "Не удалось открыть 1 ссылку",
    );
    expect(createTranslator("ru")("toast.openManyFailed", { count: 2 })).toBe(
      "Не удалось открыть 2 ссылки",
    );
    expect(createTranslator("ru")("toast.openManyFailed", { count: 5 })).toBe(
      "Не удалось открыть 5 ссылок",
    );
    expect(createTranslator("en")("bookmark.bookmarkletUnsupported")).toBe(
      "Bookmarklets (javascript:) aren't supported",
    );
    expect(createTranslator("ru")("bookmark.bookmarkletUnsupported")).toBe(
      "Букмарклеты (javascript:) не поддерживаются",
    );
  });
});
