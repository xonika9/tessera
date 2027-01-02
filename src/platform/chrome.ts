import { isMockDocumentUrl } from "#app/platform/mode";
import { fetchRemoteFavicon } from "#app/platform/remote-favicon";
import {
  type BookmarkNode,
  centerWithin,
  type PlatformAdapters,
  SETTINGS_WINDOW,
  type WindowBounds,
} from "#app/platform/types";
import { broadcast } from "#app/shared/broadcast";
import type { SettingsSection } from "#app/shared/settings-sections";
import { isBookmarklet } from "#app/shared/url";

function mapChromeNode(node: chrome.bookmarks.BookmarkTreeNode): BookmarkNode {
  return {
    id: node.id,
    parentId: node.parentId,
    index: node.index,
    title: node.title,
    url: node.url,
    children: node.children?.map(mapChromeNode),
  };
}

function screenBounds(): WindowBounds | null {
  if (typeof window === "undefined" || !window.screen) return null;
  const screen = window.screen as Screen & { availLeft?: number; availTop?: number };
  if (screen.availWidth <= 0 || screen.availHeight <= 0) return null;
  return {
    left: screen.availLeft ?? 0,
    top: screen.availTop ?? 0,
    width: screen.availWidth,
    height: screen.availHeight,
  };
}

/**
 * Settings centered over `host`. A host narrower than Settings at a screen edge would push it
 * partly off-screen, so it is kept inside this page's screen; `window.screen` says nothing
 * about other displays, so a host centered on one of them is left alone.
 */
function settingsPositionOver(host: WindowBounds): { left: number; top: number } {
  const { width, height } = SETTINGS_WINDOW;
  const position = centerWithin(host, width, height);
  const screen = screenBounds();
  if (!screen) return position;
  const centerX = host.left + host.width / 2;
  const centerY = host.top + host.height / 2;
  const onThisScreen =
    centerX >= screen.left &&
    centerX < screen.left + screen.width &&
    centerY >= screen.top &&
    centerY < screen.top + screen.height;
  if (!onThisScreen) return position;
  const clamp = (value: number, start: number, room: number) =>
    Math.min(Math.max(value, start), start + Math.max(0, room));
  return {
    left: clamp(position.left, screen.left, screen.width - width),
    top: clamp(position.top, screen.top, screen.height - height),
  };
}

async function centeredSettingsPosition(): Promise<{ left: number; top: number } | null> {
  if (typeof chrome.windows.getLastFocused === "function") {
    try {
      const host = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
      if (
        host.left !== undefined &&
        host.top !== undefined &&
        host.width !== undefined &&
        host.height !== undefined &&
        host.width > 0 &&
        host.height > 0
      ) {
        return settingsPositionOver({
          left: host.left,
          top: host.top,
          width: host.width,
          height: host.height,
        });
      }
    } catch {
      // No focused normal window (e.g. only popup/app windows open); fall back to the screen.
    }
  }
  const screen = screenBounds();
  return screen ? centerWithin(screen, SETTINGS_WINDOW.width, SETTINGS_WINDOW.height) : null;
}

export function createChromePlatform(): PlatformAdapters {
  // Calls made through this adapter while a settings window is being opened share one
  // in-flight run and use the latest requested section. This is not a cross-page lock.
  let settingsRun: Promise<void> | null = null;
  let settingsRequested = 0;
  let settingsApplied = 0;
  let latestSettingsSection: SettingsSection | undefined;

  const applyLatestSettingsSection = () => {
    const section = latestSettingsSection;
    const applied = settingsRequested;
    if (section) broadcast({ type: "settings-section", section });
    settingsApplied = applied;
  };

  const runOpenSettings = async () => {
    const base = chrome.runtime.getURL("settings.html");
    const baseUrl = new URL(base);
    const isRealSettingsDocument = (documentUrl?: string) => {
      if (!documentUrl || isMockDocumentUrl(documentUrl)) return false;
      try {
        const url = new URL(documentUrl);
        return url.origin === baseUrl.origin && url.pathname === baseUrl.pathname;
      } catch {
        return false;
      }
    };
    const findOpen = async () => {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: [chrome.runtime.ContextType.TAB],
      });
      return contexts.find((context) => isRealSettingsDocument(context.documentUrl));
    };
    const focusOpenContext = async (context: chrome.runtime.ExtensionContext) => {
      await chrome.windows.update(context.windowId, { focused: true });
      if (context.tabId !== undefined && context.tabId !== -1) {
        await chrome.tabs.update(context.tabId, { active: true });
      }
    };
    let createdWindowId: number | undefined;
    let createdTabId: number | undefined;

    const openNewWindow = async () => {
      const section = latestSettingsSection;
      const applied = settingsRequested;
      const baseOptions: chrome.windows.CreateData = {
        url: section ? `${base}#${section}` : base,
        type: "popup",
        width: SETTINGS_WINDOW.width,
        height: SETTINGS_WINDOW.height,
        focused: true,
      };
      const position = await centeredSettingsPosition();
      let created: chrome.windows.Window | undefined;
      if (position) {
        try {
          created = await chrome.windows.create({ ...baseOptions, ...position });
        } catch {
          // Chrome rejects bounds that sit <50% inside visible screen space (e.g. a host window
          // dragged mostly off-screen or a headless display smaller than the host); let Chrome
          // choose the position instead of failing to open Settings.
          created = await chrome.windows.create(baseOptions);
        }
      } else {
        created = await chrome.windows.create(baseOptions);
      }
      settingsApplied = applied;
      createdWindowId = created?.id;
      createdTabId = created?.tabs?.[0]?.id;
      if (createdWindowId === undefined && settingsApplied < settingsRequested) {
        applyLatestSettingsSection();
      }
    };

    while (settingsApplied < settingsRequested) {
      if (createdWindowId !== undefined) {
        const windowId = createdWindowId;
        const tabId = createdTabId;
        try {
          await chrome.windows.update(windowId, { focused: true });
          const section = latestSettingsSection;
          const applied = settingsRequested;
          if (section && tabId !== undefined && tabId !== -1) {
            await chrome.tabs.update(tabId, { url: `${base}#${section}` });
          }
          if (section) broadcast({ type: "settings-section", section });
          settingsApplied = applied;
          continue;
        } catch (error) {
          let current: Awaited<ReturnType<typeof findOpen>>;
          try {
            current = await findOpen();
          } catch {
            throw error;
          }
          const sameWindow =
            current &&
            current.windowId === windowId &&
            (tabId === undefined || tabId === -1 || current.tabId === tabId);
          if (sameWindow) {
            throw error;
          }
          createdWindowId = undefined;
          createdTabId = undefined;
          if (!current) {
            // The newly created window closed before follow-up focus/navigation; create a fresh one.
            await openNewWindow();
            continue;
          }
          await focusOpenContext(current);
          applyLatestSettingsSection();
          continue;
        }
      }
      const open = await findOpen();
      if (open) {
        try {
          await focusOpenContext(open);
        } catch (error) {
          let current: Awaited<ReturnType<typeof findOpen>>;
          try {
            current = await findOpen();
          } catch {
            throw error;
          }
          // Still the same tab: the focus failure is not a vanished window.
          if (current && current.windowId === open.windowId && current.tabId === open.tabId) {
            throw error;
          }
          if (!current) {
            // The settings window closed between lookup and focus; create one below.
            await openNewWindow();
            continue;
          }
          await focusOpenContext(current);
        }
        applyLatestSettingsSection();
        continue;
      }
      await openNewWindow();
    }
  };

  return {
    isExtension: true,
    bookmarks: {
      async getTree() {
        const tree = await chrome.bookmarks.getTree();
        return tree.map(mapChromeNode);
      },
      async create(input) {
        const created = await chrome.bookmarks.create(input);
        return mapChromeNode(created);
      },
      async update(id, changes) {
        const updated = await chrome.bookmarks.update(id, changes);
        return mapChromeNode(updated);
      },
      async move(id, destination) {
        const moved = await chrome.bookmarks.move(id, destination);
        return mapChromeNode(moved);
      },
      async removeTree(id) {
        await chrome.bookmarks.removeTree(id);
      },
      subscribe(listener) {
        // An import fires one event per bookmark: stay quiet until it ends, then report once.
        let importing = false;
        const onChange = () => {
          if (!importing) listener();
        };
        const onImportBegan = () => {
          importing = true;
        };
        const onImportEnded = () => {
          importing = false;
          listener();
        };
        const events = [
          chrome.bookmarks.onCreated,
          chrome.bookmarks.onRemoved,
          chrome.bookmarks.onChanged,
          chrome.bookmarks.onMoved,
          chrome.bookmarks.onChildrenReordered,
        ] as const;
        for (const event of events) event.addListener(onChange);
        chrome.bookmarks.onImportBegan.addListener(onImportBegan);
        chrome.bookmarks.onImportEnded.addListener(onImportEnded);
        return () => {
          for (const event of events) event.removeListener(onChange);
          chrome.bookmarks.onImportBegan.removeListener(onImportBegan);
          chrome.bookmarks.onImportEnded.removeListener(onImportEnded);
        };
      },
    },
    storage: {
      async get<T>(key: string) {
        const result = await chrome.storage.local.get(key);
        return (result[key] as T | undefined) ?? null;
      },
      async set<T>(key: string, value: T) {
        await chrome.storage.local.set({ [key]: value });
      },
      async remove(key: string) {
        await chrome.storage.local.remove(key);
      },
      subscribe(key, listener) {
        const handler = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
          if (area === "local" && key in changes) listener();
        };
        chrome.storage.onChanged.addListener(handler);
        return () => chrome.storage.onChanged.removeListener(handler);
      },
    },
    favicon: {
      getFaviconUrl(pageUrl: string, size = 64) {
        const url = new URL(chrome.runtime.getURL("/_favicon/"));
        url.searchParams.set("pageUrl", pageUrl);
        url.searchParams.set("size", String(size));
        return url.toString();
      },
      fetchRemoteFavicon,
    },
    tabs: {
      async open(url, placement = "current") {
        if (isBookmarklet(url)) throw new Error("Bookmarklets are not supported");
        if (placement !== "current") {
          await chrome.tabs.create({ url, active: placement === "foreground" });
          return;
        }
        // `chrome://` and `file://` URLs cannot be opened via plain navigation.
        const current = await chrome.tabs.getCurrent();
        if (current?.id !== undefined) {
          await chrome.tabs.update(current.id, { url });
        } else {
          window.location.assign(url);
        }
      },
      async openMany(urls, target) {
        if (urls.length === 0) return 0;
        if (target === "tab") {
          let failed = 0;
          for (const url of urls) {
            if (isBookmarklet(url)) {
              failed += 1;
              continue;
            }
            try {
              await chrome.tabs.create({ url, active: false });
            } catch (failure) {
              failed += 1;
              console.warn("[tessera] couldn't open tab:", failure);
            }
          }
          return failed;
        }
        const openable = urls.filter((url) => !isBookmarklet(url));
        const skipped = urls.length - openable.length;
        if (openable.length === 0) return skipped;
        try {
          await chrome.windows.create({ url: openable, incognito: target === "incognito" });
          return skipped;
        } catch (failure) {
          console.warn(`[tessera] couldn't open ${target} window:`, failure);
          return urls.length;
        }
      },
      async openExtensionPage(path) {
        await chrome.tabs.create({ url: chrome.runtime.getURL(path) });
      },
      async openSettings(section) {
        latestSettingsSection = section;
        settingsRequested += 1;
        if (!settingsRun) {
          settingsRun = (async () => {
            try {
              await runOpenSettings();
            } finally {
              settingsRun = null;
            }
          })();
        }
        return settingsRun;
      },
      async getActive() {
        const isOwnPopup = (tab: chrome.tabs.Tab) =>
          tab.url?.startsWith(chrome.runtime.getURL("popup.html")) ?? false;
        let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.url || isOwnPopup(tab)) {
          [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        }
        if (!tab?.url || isOwnPopup(tab)) return null;
        return { title: tab.title ?? tab.url, url: tab.url };
      },
    },
    i18n: {
      getUILanguage: () => chrome.i18n.getUILanguage(),
    },
  };
}
