import { afterEach, describe, expect, it, vi } from "vitest";
import { createChromePlatform } from "#app/platform/chrome";
import { SETTINGS_WINDOW } from "#app/platform/types";

const BASE = "chrome-extension://test/settings.html";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const settingsContext = (windowId: number) =>
  ({ documentUrl: `${BASE}#theme`, windowId }) as unknown as chrome.runtime.ExtensionContext;

interface ChromeHandlers {
  getContexts: () => Promise<chrome.runtime.ExtensionContext[]>;
  update?: (windowId: number, info: chrome.windows.UpdateInfo) => Promise<unknown>;
  create?: (info: chrome.windows.CreateData) => Promise<{ id?: number }>;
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
  vi.stubGlobal("chrome", {
    runtime: {
      ContextType: { TAB: "TAB" },
      getURL: (path: string) => `chrome-extension://test/${path}`,
      getContexts,
    },
    windows: { update, create },
  });
  return { broadcasts, getContexts, update, create };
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
    const { getContexts, create, update } = installChrome({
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
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      url: `${BASE}#dock`,
      type: "popup",
      width: SETTINGS_WINDOW.width,
      height: SETTINGS_WINDOW.height,
      focused: true,
    });
  });

  it("focuses the existing window and broadcasts the section without creating another", async () => {
    const { broadcasts, getContexts, create, update } = installChrome({
      getContexts: async () => [settingsContext(7)],
    });

    await createChromePlatform().tabs.openSettings("theme");

    expect(getContexts).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(7, { focused: true });
    expect(create).not.toHaveBeenCalled();
    expect(broadcasts).toEqual([{ type: "settings-section", section: "theme" }]);
  });

  it("does not mask a focus error while the window still exists", async () => {
    const focusError = new Error("Permission denied");
    const { getContexts, create, update } = installChrome({
      getContexts: async () => [settingsContext(7)],
      update: async () => {
        throw focusError;
      },
    });

    await expect(createChromePlatform().tabs.openSettings("theme")).rejects.toBe(focusError);

    expect(getContexts).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(1);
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
});
