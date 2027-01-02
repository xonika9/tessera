import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromePlatform } from "#app/platform/chrome";
import { SETTINGS_WINDOW } from "#app/platform/types";
import { deferred } from "#app/test/helpers";

const BASE = "chrome-extension://test/settings.html";

const settingsContext = (windowId: number, tabId = windowId + 100) =>
  ({
    documentUrl: `${BASE}#theme`,
    windowId,
    tabId,
  }) as unknown as chrome.runtime.ExtensionContext;

interface ChromeHandlers {
  getContexts: () => Promise<chrome.runtime.ExtensionContext[]>;
  update?: (windowId: number, info: chrome.windows.UpdateInfo) => Promise<unknown>;
  create?: (
    info: chrome.windows.CreateData,
  ) => Promise<{ id?: number; tabs?: Array<{ id?: number }> }>;
  getLastFocused?: (query?: chrome.windows.QueryOptions) => Promise<Partial<chrome.windows.Window>>;
  tabsUpdate?: (tabId: number, info: chrome.tabs.UpdateProperties) => Promise<unknown>;
}

function installChrome(handlers: ChromeHandlers) {
  const broadcasts: unknown[] = [];
  class FakeBroadcastChannel {
    postMessage(message: unknown) {
      broadcasts.push(message);
    }
    close() {}
  }
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
  const getContexts = vi.fn(handlers.getContexts);
  const update = vi.fn(
    handlers.update ?? (async (_windowId: number, _info: chrome.windows.UpdateInfo) => ({})),
  );
  const create = vi.fn(
    handlers.create ?? (async (_info: chrome.windows.CreateData) => ({ id: 42 })),
  );
  const tabsUpdate = vi.fn(handlers.tabsUpdate ?? (async () => ({})));
  const windows: Record<string, unknown> = { update, create };
  if (handlers.getLastFocused) {
    windows.getLastFocused = vi.fn(handlers.getLastFocused);
  }
  vi.stubGlobal("chrome", {
    runtime: {
      ContextType: { TAB: "TAB" },
      getURL: (path: string) => `chrome-extension://test/${path}`,
      getContexts,
    },
    windows,
    tabs: { update: tabsUpdate },
  });
  return { broadcasts, getContexts, update, create, tabsUpdate };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("openSettings", () => {
  it("coalesces concurrent calls into one window with the latest requested section", async () => {
    const gate = deferred<void>();
    const { getContexts, create, update } = installChrome({
      getContexts: async () => {
        await gate.promise;
        return [];
      },
    });
    const platform = createChromePlatform();

    const first = platform.tabs.openSettings("layout");
    const second = platform.tabs.openSettings("theme");
    expect(getContexts).toHaveBeenCalledTimes(1);
    gate.resolve();
    await Promise.all([first, second]);

    expect(getContexts).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      url: `${BASE}#theme`,
      type: "popup",
      width: SETTINGS_WINDOW.width,
      height: SETTINGS_WINDOW.height,
      focused: true,
    });
  });

  it("rechecks contexts and creates one window when the existing window vanished on focus", async () => {
    let calls = 0;
    const { getContexts, create, update, tabsUpdate } = installChrome({
      getContexts: async () => {
        calls += 1;
        return calls === 1 ? [settingsContext(7)] : [];
      },
      update: async () => {
        throw new Error("No window with id: 7.");
      },
    });

    await createChromePlatform().tabs.openSettings("dock");

    expect(getContexts).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(7, { focused: true });
    expect(tabsUpdate).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      url: `${BASE}#dock`,
      type: "popup",
      width: SETTINGS_WINDOW.width,
      height: SETTINGS_WINDOW.height,
      focused: true,
    });
  });

  it("focuses and activates the existing settings tab and broadcasts the section without creating another", async () => {
    const { broadcasts, getContexts, create, update, tabsUpdate } = installChrome({
      getContexts: async () => [settingsContext(7)],
    });

    await createChromePlatform().tabs.openSettings("theme");

    expect(getContexts).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(7, { focused: true });
    expect(tabsUpdate).toHaveBeenCalledWith(107, { active: true });
    expect(create).not.toHaveBeenCalled();
    expect(broadcasts).toEqual([{ type: "settings-section", section: "theme" }]);
  });

  it("skips tab activation when the settings context has no valid tab id", async () => {
    const { update, tabsUpdate } = installChrome({
      getContexts: async () => [settingsContext(7, -1)],
    });

    await createChromePlatform().tabs.openSettings("theme");

    expect(update).toHaveBeenCalledWith(7, { focused: true });
    expect(tabsUpdate).not.toHaveBeenCalled();
  });

  it("focuses another open settings tab when the original tab vanished", async () => {
    const first = settingsContext(7, 107);
    const replacement = settingsContext(8, 108);
    let calls = 0;
    const { update, tabsUpdate, create } = installChrome({
      getContexts: async () => {
        calls += 1;
        return calls === 1 ? [first] : [replacement];
      },
      update: async () => ({}),
      tabsUpdate: async (tabId) => {
        if (tabId === 107) throw new Error("No tab with id: 107.");
        return {};
      },
    });

    await createChromePlatform().tabs.openSettings("theme");

    expect(update).toHaveBeenNthCalledWith(1, 7, { focused: true });
    expect(tabsUpdate).toHaveBeenNthCalledWith(1, 107, { active: true });
    expect(update).toHaveBeenNthCalledWith(2, 8, { focused: true });
    expect(tabsUpdate).toHaveBeenNthCalledWith(2, 108, { active: true });
    expect(create).not.toHaveBeenCalled();
  });

  it("does not mask a focus error while the window still exists", async () => {
    const focusError = new Error("Permission denied");
    const { getContexts, create, update, tabsUpdate } = installChrome({
      getContexts: async () => [settingsContext(7)],
      update: async () => {
        throw focusError;
      },
    });

    await expect(createChromePlatform().tabs.openSettings("theme")).rejects.toBe(focusError);

    expect(getContexts).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(1);
    expect(tabsUpdate).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("releases the in-flight state after a failure so a retry succeeds", async () => {
    let calls = 0;
    const failure = new Error("contexts unavailable");
    const { getContexts, create } = installChrome({
      getContexts: async () => {
        calls += 1;
        if (calls === 1) throw failure;
        return [];
      },
    });
    const platform = createChromePlatform();

    await expect(platform.tabs.openSettings("layout")).rejects.toBe(failure);
    await platform.tabs.openSettings("icons");

    expect(getContexts).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ url: `${BASE}#icons` }));
  });

  it("centers the new window over the last focused browser window", async () => {
    const { create } = installChrome({
      getContexts: async () => [],
      getLastFocused: async () => ({ left: -1440, top: 80, width: 1200, height: 900 }),
    });

    await createChromePlatform().tabs.openSettings("layout");

    expect(create).toHaveBeenCalledWith({
      url: `${BASE}#layout`,
      type: "popup",
      width: SETTINGS_WINDOW.width,
      height: SETTINGS_WINDOW.height,
      left: Math.round(-1440 + (1200 - SETTINGS_WINDOW.width) / 2),
      top: Math.round(80 + (900 - SETTINGS_WINDOW.height) / 2),
      focused: true,
    });
  });

  it("keeps the window's title bar inside a host shorter than Settings", async () => {
    const { create } = installChrome({
      getContexts: async () => [],
      getLastFocused: async () => ({ left: 0, top: 80, width: 1200, height: 400 }),
    });

    await createChromePlatform().tabs.openSettings("layout");

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ top: 80 }));
  });

  it.each([
    ["left half", { left: 0, top: 25, width: 720, height: 875 }, { left: 0, top: 123 }],
    ["right half", { left: 720, top: 25, width: 720, height: 875 }, { left: 560, top: 123 }],
    ["bottom edge", { left: 200, top: 600, width: 1000, height: 300 }, { left: 260, top: 220 }],
    ["another display", { left: 1440, top: 0, width: 720, height: 900 }, { left: 1360, top: 110 }],
  ])("keeps Settings on this screen for a host at the %s", async (_label, host, expected) => {
    vi.stubGlobal("window", {
      screen: { availLeft: 0, availTop: 25, availWidth: 1440, availHeight: 875 },
    });
    const { create } = installChrome({
      getContexts: async () => [],
      getLastFocused: async () => host,
    });

    await createChromePlatform().tabs.openSettings("layout");

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(expect.objectContaining(expected));
  });

  it("falls back to the screen work area when no focused normal window is available", async () => {
    vi.stubGlobal("window", {
      screen: { availLeft: 100, availTop: 24, availWidth: 1600, availHeight: 1000 },
    });
    const { create } = installChrome({
      getContexts: async () => [],
      getLastFocused: async () => {
        throw new Error("No last-focused window");
      },
    });

    await createChromePlatform().tabs.openSettings("theme");

    expect(create).toHaveBeenCalledWith({
      url: `${BASE}#theme`,
      type: "popup",
      width: SETTINGS_WINDOW.width,
      height: SETTINGS_WINDOW.height,
      left: Math.round(100 + (1600 - SETTINGS_WINDOW.width) / 2),
      top: Math.round(24 + (1000 - SETTINGS_WINDOW.height) / 2),
      focused: true,
    });
  });

  it("retries without explicit coordinates when Chrome rejects the computed bounds", async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(
        new Error(
          "Invalid value for bounds. Bounds must be at least 50% within visible screen space.",
        ),
      )
      .mockResolvedValueOnce({ id: 77 });
    installChrome({
      getContexts: async () => [],
      getLastFocused: async () => ({ left: 22, top: 22, width: 1280, height: 807 }),
      create,
    });

    await createChromePlatform().tabs.openSettings("layout");

    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenNthCalledWith(1, {
      url: `${BASE}#layout`,
      type: "popup",
      width: SETTINGS_WINDOW.width,
      height: SETTINGS_WINDOW.height,
      left: 222,
      top: 86,
      focused: true,
    });
    expect(create).toHaveBeenNthCalledWith(2, {
      url: `${BASE}#layout`,
      type: "popup",
      width: SETTINGS_WINDOW.width,
      height: SETTINGS_WINDOW.height,
      focused: true,
    });
  });

  it("updates the created tab URL when a follow-up section arrives while windows.create is in flight", async () => {
    const createStarted = deferred<void>();
    const createGate = deferred<{ id?: number; tabs?: Array<{ id?: number }> }>();
    const { broadcasts, create, update, tabsUpdate } = installChrome({
      getContexts: async () => [],
      create: async () => {
        createStarted.resolve();
        return createGate.promise;
      },
    });
    const platform = createChromePlatform();

    const first = platform.tabs.openSettings("layout");
    await createStarted.promise;
    const second = platform.tabs.openSettings("backup");
    createGate.resolve({ id: 42, tabs: [{ id: 142 }] });
    await Promise.all([first, second]);

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ url: `${BASE}#layout` }));
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(42, { focused: true });
    expect(tabsUpdate).toHaveBeenCalledTimes(1);
    expect(tabsUpdate).toHaveBeenCalledWith(142, { url: `${BASE}#backup` });
    expect(broadcasts).toEqual([{ type: "settings-section", section: "backup" }]);
  });

  it("recreates the settings window when the newly created window closes before follow-up focus", async () => {
    const createStarted = deferred<void>();
    const createGate = deferred<{ id?: number; tabs?: Array<{ id?: number }> }>();
    let createCalls = 0;
    const { getContexts, create, update, tabsUpdate } = installChrome({
      getContexts: async () => [],
      create: async () => {
        createCalls += 1;
        if (createCalls === 1) {
          createStarted.resolve();
          return createGate.promise;
        }
        return { id: 43, tabs: [{ id: 143 }] };
      },
      update: async (windowId) => {
        if (windowId === 42) throw new Error("No window with id: 42.");
        return {};
      },
    });
    const platform = createChromePlatform();

    const first = platform.tabs.openSettings("layout");
    await createStarted.promise;
    const second = platform.tabs.openSettings("backup");
    createGate.resolve({ id: 42, tabs: [{ id: 142 }] });
    await Promise.all([first, second]);

    expect(getContexts).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(42, { focused: true });
    expect(tabsUpdate).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenNthCalledWith(1, expect.objectContaining({ url: `${BASE}#layout` }));
    expect(create).toHaveBeenNthCalledWith(2, expect.objectContaining({ url: `${BASE}#backup` }));
  });

  it("recreates the settings window when the newly created tab vanishes before follow-up navigation", async () => {
    const createStarted = deferred<void>();
    const createGate = deferred<{ id?: number; tabs?: Array<{ id?: number }> }>();
    let createCalls = 0;
    const { getContexts, create, update, tabsUpdate } = installChrome({
      getContexts: async () => [],
      create: async () => {
        createCalls += 1;
        if (createCalls === 1) {
          createStarted.resolve();
          return createGate.promise;
        }
        return { id: 43, tabs: [{ id: 143 }] };
      },
      tabsUpdate: async (tabId) => {
        if (tabId === 142) throw new Error("No tab with id: 142.");
        return {};
      },
    });
    const platform = createChromePlatform();

    const first = platform.tabs.openSettings("layout");
    await createStarted.promise;
    const second = platform.tabs.openSettings("backup");
    createGate.resolve({ id: 42, tabs: [{ id: 142 }] });
    await Promise.all([first, second]);

    expect(getContexts).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(42, { focused: true });
    expect(tabsUpdate).toHaveBeenCalledTimes(1);
    expect(tabsUpdate).toHaveBeenCalledWith(142, { url: `${BASE}#backup` });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenNthCalledWith(1, expect.objectContaining({ url: `${BASE}#layout` }));
    expect(create).toHaveBeenNthCalledWith(2, expect.objectContaining({ url: `${BASE}#backup` }));
  });
});
