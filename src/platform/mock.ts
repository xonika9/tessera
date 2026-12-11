import type { BookmarkNode, PlatformAdapters } from "#app/platform/types";

const INITIAL_TREE: BookmarkNode[] = [
  {
    id: "0",
    title: "",
    children: [
      {
        id: "1",
        parentId: "0",
        index: 0,
        title: "Bookmarks Bar",
        children: [
          {
            id: "101",
            parentId: "1",
            index: 0,
            title: "GitHub",
            url: "https://github.com",
          },
          {
            id: "102",
            parentId: "1",
            index: 1,
            title: "YouTube",
            url: "https://youtube.com",
          },
          {
            id: "103",
            parentId: "1",
            index: 2,
            title: "Wikipedia",
            url: "https://wikipedia.org",
          },
          {
            id: "104",
            parentId: "1",
            index: 3,
            title: "Reading",
            children: [
              {
                id: "1041",
                parentId: "104",
                index: 0,
                title: "MDN Web Docs",
                url: "https://developer.mozilla.org",
              },
              {
                id: "1042",
                parentId: "104",
                index: 1,
                title: "Hacker News",
                url: "https://news.ycombinator.com",
              },
            ],
          },
          {
            id: "105",
            parentId: "1",
            index: 4,
            title: "Tools",
            children: [
              {
                id: "1051",
                parentId: "105",
                index: 0,
                title: "Excalidraw",
                url: "https://excalidraw.com",
              },
            ],
          },
        ],
      },
      {
        id: "2",
        parentId: "0",
        index: 1,
        title: "Other Bookmarks",
        children: [
          {
            id: "201",
            parentId: "2",
            index: 0,
            title: "Calendar",
            url: "https://calendar.google.com",
          },
          {
            id: "202",
            parentId: "2",
            index: 1,
            title: "Maps",
            url: "https://maps.google.com",
          },
        ],
      },
    ],
  },
];

function cloneTree(nodes: BookmarkNode[]): BookmarkNode[] {
  return structuredClone(nodes);
}

export function createMockPlatform(): PlatformAdapters {
  const tree = cloneTree(INITIAL_TREE);
  const listeners = new Set<() => void>();
  let nextId = 1000;

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const findNode = (nodes: BookmarkNode[], id: string): BookmarkNode | null => {
    for (const node of nodes) {
      if (node.id === id) return node;
      if (node.children) {
        const found = findNode(node.children, id);
        if (found) return found;
      }
    }
    return null;
  };

  return {
    isExtension: false,
    bookmarks: {
      async getTree() {
        return cloneTree(tree);
      },
      async create(input) {
        const parent = findNode(tree, input.parentId ?? "1");
        const created: BookmarkNode = {
          id: String(nextId++),
          parentId: parent?.id ?? "1",
          title: input.title,
          url: input.url,
          children: input.url ? undefined : [],
        };
        if (parent?.children) {
          const idx = input.index ?? parent.children.length;
          parent.children.splice(idx, 0, created);
        }
        notify();
        return structuredClone(created);
      },
      async update(id, changes) {
        const node = findNode(tree, id);
        if (!node) throw new Error(`Bookmark ${id} not found`);
        if (changes.title !== undefined) node.title = changes.title;
        if (changes.url !== undefined) node.url = changes.url;
        notify();
        return structuredClone(node);
      },
      async move(id, destination) {
        const node = findNode(tree, id);
        if (!node?.parentId) throw new Error(`Bookmark ${id} not found`);
        const oldParent = findNode(tree, node.parentId);
        const newParent = findNode(tree, destination.parentId ?? node.parentId);
        if (oldParent?.children && newParent?.children) {
          oldParent.children = oldParent.children.filter((c) => c.id !== id);
          node.parentId = newParent.id;
          const idx = destination.index ?? newParent.children.length;
          newParent.children.splice(idx, 0, node);
        }
        notify();
        return structuredClone(node);
      },
      async removeTree(id) {
        const node = findNode(tree, id);
        if (!node?.parentId) return;
        const parent = findNode(tree, node.parentId);
        if (parent?.children) {
          parent.children = parent.children.filter((c) => c.id !== id);
        }
        notify();
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    storage: {
      async get<T>(key: string) {
        const raw = localStorage.getItem(`tessera:${key}`);
        return raw ? (JSON.parse(raw) as T) : null;
      },
      async set<T>(key: string, value: T) {
        localStorage.setItem(`tessera:${key}`, JSON.stringify(value));
      },
      async remove(key: string) {
        localStorage.removeItem(`tessera:${key}`);
      },
    },
    favicon: {
      getFaviconUrl() {
        return "";
      },
    },
  };
}
