import { afterEach, describe, expect, it, vi } from "vitest";
import { openUrl, openUrls } from "#app/newtab/actions";
import { dismissToast, useToastStore } from "#app/newtab/state/toast-store";
import { createChromePlatform } from "#app/platform/chrome";
import { getPlatform } from "#app/platform/index";
import { createTranslator } from "#app/shared/i18n";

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

  it("opens no window for a batch that contains a bookmarklet", async () => {
    const windowsCreate = vi.fn();
    vi.stubGlobal("chrome", { windows: { create: windowsCreate } });

    const failed = await createChromePlatform().tabs.openMany(
      ["https://one.test", "javascript:alert(1)"],
      "window",
    );

    expect(failed).toBe(2);
    expect(windowsCreate).not.toHaveBeenCalled();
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
  });
});
