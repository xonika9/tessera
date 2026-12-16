import { isMockDocumentUrl } from "#app/platform/mode";
import { fetchRemoteFavicon } from "#app/platform/remote-favicon";
import { type BookmarkNode, type PlatformAdapters, SETTINGS_WINDOW } from "#app/platform/types";
import { broadcast } from "#app/shared/broadcast";
import type { SettingsSection } from "#app/shared/settings-sections";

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

function isBookmarklet(url: string): boolean {
  return /^\s*javascript:/i.test(url);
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
    let createdWindowId: number | undefined;

    const openNewWindow = async () => {
      const section = latestSettingsSection;
      const applied = settingsRequested;
      const created = await chrome.windows.create({
        url: section ? `${base}#${section}` : base,
        type: "popup",
        width: SETTINGS_WINDOW.width,
        height: SETTINGS_WINDOW.height,
        focused: true,
      });
      settingsApplied = applied;
      createdWindowId = created?.id;
      if (createdWindowId === undefined && settingsApplied < settingsRequested) {
        applyLatestSettingsSection();
      }
    };

    while (settingsApplied < settingsRequested) {
      if (createdWindowId !== undefined) {
        await chrome.windows.update(createdWindowId, { focused: true });
        applyLatestSettingsSection();
        continue;
      }
      const open = await findOpen();
      if (open) {
        try {
          await chrome.windows.update(open.windowId, { focused: true });
        } catch (error) {
          let current: Awaited<ReturnType<typeof findOpen>>;
          try {
            current = await findOpen();
          } catch {
            throw error;
          }
          // Still the same window: the focus failure is not a vanished window.
          if (current?.windowId === open.windowId) throw error;
          if (!current) {
            // The settings window closed between lookup and focus; create one below.
            await openNewWindow();
            continue;
          }
          await chrome.windows.update(current.windowId, { focused: true });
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
        // Never pass a bookmarklet to the browser, and never retry an incognito failure
        // as a normal window.
        if (urls.some(isBookmarklet)) return urls.length;
        try {
          await chrome.windows.create({ url: urls, incognito: target === "incognito" });
          return 0;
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
        let [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!tab || isOwnPopup(tab)) {
          // Popup opened as its own window/tab (e.g. in tests): use the active normal tab.
          const candidates = await chrome.tabs.query({ active: true, windowType: "normal" });
          tab = candidates.find((t) => !isOwnPopup(t));
        }
        if (!tab?.url) return null;
        return { title: tab.title ?? tab.url, url: tab.url };
      },
    },
    i18n: {
      getUILanguage: () => chrome.i18n.getUILanguage(),
    },
  };
}
