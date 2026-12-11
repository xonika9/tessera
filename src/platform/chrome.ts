import type { BookmarkNode, PlatformAdapters } from "#app/platform/types";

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
        chrome.bookmarks.onCreated.addListener(listener);
        chrome.bookmarks.onRemoved.addListener(listener);
        chrome.bookmarks.onChanged.addListener(listener);
        chrome.bookmarks.onMoved.addListener(listener);
        chrome.bookmarks.onChildrenReordered.addListener(listener);
        return () => {
          chrome.bookmarks.onCreated.removeListener(listener);
          chrome.bookmarks.onRemoved.removeListener(listener);
          chrome.bookmarks.onChanged.removeListener(listener);
          chrome.bookmarks.onMoved.removeListener(listener);
          chrome.bookmarks.onChildrenReordered.removeListener(listener);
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
    },
    favicon: {
      getFaviconUrl(pageUrl: string, size = 64) {
        const url = new URL(chrome.runtime.getURL("/_favicon/"));
        url.searchParams.set("pageUrl", pageUrl);
        url.searchParams.set("size", String(size));
        return url.toString();
      },
    },
  };
}
