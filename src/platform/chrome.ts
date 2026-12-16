import { isMockDocumentUrl } from "#app/platform/mode";
import { fetchRemoteFavicon } from "#app/platform/remote-favicon";
import { type BookmarkNode, type PlatformAdapters, SETTINGS_WINDOW } from "#app/platform/types";
import { broadcast } from "#app/shared/broadcast";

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

export function createChromePlatform(): PlatformAdapters {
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
        if (urls.length === 0) return;
        if (target === "tab") {
          for (const url of urls) await chrome.tabs.create({ url, active: false });
          return;
        }
        await chrome.windows.create({ url: urls, incognito: target === "incognito" });
      },
      async openExtensionPage(path) {
        await chrome.tabs.create({ url: chrome.runtime.getURL(path) });
      },
      async openSettings(section) {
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
        const contexts = await chrome.runtime.getContexts({
          contextTypes: [chrome.runtime.ContextType.TAB],
        });
        const open = contexts.find((context) => isRealSettingsDocument(context.documentUrl));
        if (open) {
          await chrome.windows.update(open.windowId, { focused: true });
          if (section) broadcast({ type: "settings-section", section });
          return;
        }
        await chrome.windows.create({
          url: section ? `${base}#${section}` : base,
          type: "popup",
          width: SETTINGS_WINDOW.width,
          height: SETTINGS_WINDOW.height,
          focused: true,
        });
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
