import {
  type BookmarkNode,
  centerWithin,
  type OpenTarget,
  type PlatformAdapters,
  SETTINGS_WINDOW,
} from "#app/platform/types";
import { indexTree } from "#app/shared/tree";
import { getHostKey, isBookmarklet } from "#app/shared/url";

type FixtureNode = { title: string; url?: string; children?: FixtureNode[] };

const link = (title: string, url: string): FixtureNode => ({ title, url });
const folder = (title: string, children: FixtureNode[]): FixtureNode => ({ title, children });

/**
 * Deterministic fixture tree used by `?mock=1`, `bun run dev`, and visual tests.
 * Covers: >9 children for 3x3 preview truncation, nested folders inside previews,
 * a few-item folder (partial grid), an empty folder, long labels, and domains
 * without favicons (text fallback tiles). `Other Bookmarks` feeds the dock.
 */
const FIXTURE: FixtureNode[] = [
  folder("Bookmarks Bar", [
    link("GitHub", "https://github.com"),
    link("Wikipedia", "https://www.wikipedia.org"),
    link("MDN Web Docs", "https://developer.mozilla.org"),
    folder("Development", [
      link("TypeScript Handbook", "https://www.typescriptlang.org/docs"),
      link("React", "https://react.dev"),
      folder("Frontend", [
        link("Vite", "https://vite.dev"),
        link("Can I use", "https://caniuse.com"),
        folder("CSS", [
          link("CSS Tricks", "https://css-tricks.com"),
          link("Modern CSS", "https://moderncss.dev"),
        ]),
        link("web.dev", "https://web.dev"),
        link("Tailwind CSS", "https://tailwindcss.com"),
      ]),
      link("Bun", "https://bun.sh"),
      link("Playwright", "https://playwright.dev"),
      folder("Backend", [
        link("PostgreSQL", "https://www.postgresql.org"),
        link("Hono", "https://hono.dev"),
      ]),
      link("npm", "https://www.npmjs.com"),
      link("Rust", "https://www.rust-lang.org"),
      link("Go", "https://go.dev"),
      link("Stack Overflow", "https://stackoverflow.com"),
      link("Local dev server", "http://localhost:5173"),
    ]),
    link("Hacker News", "https://news.ycombinator.com"),
    link("Figma", "https://www.figma.com"),
    folder("Reading list", [
      link("Smashing Magazine", "https://www.smashingmagazine.com"),
      link("A List Apart", "https://alistapart.com"),
      link("Lobsters", "https://lobste.rs"),
    ]),
    link("Notion", "https://www.notion.so"),
    link(
      "A remarkably long bookmark title that must be clamped to two lines with an ellipsis",
      "https://example.org/articles/long-title",
    ),
    link("Linear", "https://linear.app"),
    folder("Empty folder", []),
    link("Internal wiki", "https://wiki.internal"),
    link("Excalidraw", "https://excalidraw.com"),
    folder("News", [
      link("BBC News", "https://www.bbc.co.uk/news"),
      link("The Verge", "https://www.theverge.com"),
      link("Ars Technica", "https://arstechnica.com"),
      link("Reuters", "https://www.reuters.com"),
    ]),
    link("Router admin", "http://192.168.1.1"),
    link("Spotify", "https://open.spotify.com"),
    link("Kaggle", "https://www.kaggle.com"),
    link("Dev server", "http://localhost:3000"),
    link("Hugging Face", "https://huggingface.co"),
    link("Team docs", "https://docs.example.dev"),
    link("X", "https://x.com"),
    link("VK", "https://vk.com"),
    link("Kick", "https://kick.com"),
    link("ChatGPT", "https://chatgpt.com"),
    link("Подписки - YouTube", "https://www.youtube.com/feed/subscriptions"),
  ]),
  folder("Other Bookmarks", [
    link("Mail", "https://mail.example.com"),
    link("Calendar", "https://calendar.google.com"),
    link("Maps", "https://maps.google.com"),
    link("Drive", "https://drive.google.com"),
    link("Translate", "https://translate.google.com"),
    link("Weather", "https://weather.com"),
    folder("Personal", [
      link("Bank", "https://bank.example.com"),
      link("Photos", "https://photos.google.com"),
      link("Recipes", "https://cooking.nytimes.com"),
    ]),
  ]),
  folder("Mobile Bookmarks", [
    link("Podcasts", "https://podcasts.apple.com"),
    link("Duolingo", "https://www.duolingo.com"),
  ]),
];

function buildTree(nodes: FixtureNode[], parentId: string): BookmarkNode[] {
  return nodes.map((node, index) => {
    const id = parentId === "0" ? String(index + 1) : `${parentId}-${index + 1}`;
    const built: BookmarkNode = { id, parentId, index, title: node.title, url: node.url };
    if (node.children) built.children = buildTree(node.children, id);
    return built;
  });
}

/**
 * Original, generated favicon stand-ins (letter marks) so color extraction and
 * badge rendering can be exercised without network access. Hosts missing from
 * this map have "no favicon" and render as text tiles. `online` entries are
 * unknown to the browser and only come from the (mocked) online fallback;
 * `accentDot`/`playBadge` add small accents that must not decide the tile color.
 */
interface MockFavicon {
  bg: string;
  fg: string;
  mark: string;
  shape?: "circle";
  accentDot?: string;
  playBadge?: string;
  online?: boolean;
  hasOnlineHires?: boolean;
}

const MOCK_FAVICONS: Record<string, MockFavicon> = {
  "github.com": {
    bg: "transparent",
    fg: "#1b1f24",
    mark: "G",
    shape: "circle",
    hasOnlineHires: true,
  },
  "wikipedia.org": { bg: "#ffffff", fg: "#202122", mark: "W" },
  "developer.mozilla.org": { bg: "#1b1b1b", fg: "#ffffff", mark: "M" },
  "typescriptlang.org": { bg: "#3178c6", fg: "#ffffff", mark: "TS" },
  "react.dev": { bg: "#23272f", fg: "#58c4dc", mark: "R", shape: "circle" },
  "vite.dev": { bg: "#7b5cff", fg: "#ffd62e", mark: "V" },
  "caniuse.com": { bg: "#c45824", fg: "#ffffff", mark: "C" },
  "bun.sh": { bg: "#fbf0df", fg: "#3b2a1c", mark: "B", shape: "circle" },
  "playwright.dev": { bg: "#2ead33", fg: "#ffffff", mark: "P" },
  "npmjs.com": { bg: "#cb3837", fg: "#ffffff", mark: "n" },
  "rust-lang.org": { bg: "transparent", fg: "#b7410e", mark: "R", shape: "circle" },
  "go.dev": { bg: "#00add8", fg: "#ffffff", mark: "Go" },
  "stackoverflow.com": { bg: "#ffffff", fg: "#f48024", mark: "S" },
  "news.ycombinator.com": { bg: "#ff6600", fg: "#ffffff", mark: "Y" },
  "figma.com": { bg: "#0d0d0d", fg: "#a259ff", mark: "F" },
  "notion.so": { bg: "#ffffff", fg: "#111111", mark: "N" },
  "linear.app": { bg: "#5e6ad2", fg: "#ffffff", mark: "L", shape: "circle" },
  "excalidraw.com": { bg: "#6965db", fg: "#ffffff", mark: "E" },
  "bbc.co.uk": { bg: "#bb1919", fg: "#ffffff", mark: "B" },
  "theverge.com": { bg: "#5200ff", fg: "#ffffff", mark: "V" },
  "arstechnica.com": { bg: "#ff4e00", fg: "#ffffff", mark: "a", shape: "circle" },
  "open.spotify.com": { bg: "#1ed760", fg: "#000000", mark: "S", shape: "circle" },
  "kaggle.com": { bg: "#ffffff", fg: "#20beff", mark: "k" },
  "calendar.google.com": { bg: "#1a73e8", fg: "#ffffff", mark: "31" },
  "maps.google.com": { bg: "#34a853", fg: "#ffffff", mark: "M" },
  "drive.google.com": { bg: "#fbbc04", fg: "#1f1f1f", mark: "D" },
  "translate.google.com": { bg: "#4285f4", fg: "#ffffff", mark: "T" },
  "weather.com": { bg: "#0e5aa7", fg: "#ffffff", mark: "W" },
  "photos.google.com": { bg: "#ea4335", fg: "#ffffff", mark: "P", shape: "circle" },
  "smashingmagazine.com": { bg: "#e85c33", fg: "#ffffff", mark: "S" },
  "lobste.rs": { bg: "#ac130d", fg: "#ffffff", mark: "L" },
  "postgresql.org": { bg: "#336791", fg: "#ffffff", mark: "Pg" },
  "tailwindcss.com": { bg: "#ffffff", fg: "#38bdf8", mark: "T" },
  "duolingo.com": { bg: "#58cc02", fg: "#ffffff", mark: "D", shape: "circle" },
  "x.com": { bg: "#0a0a0a", fg: "#ffffff", mark: "X", accentDot: "#f4212e" },
  "vk.com": { bg: "#0077ff", fg: "#ffffff", mark: "", playBadge: "#ff3347" },
  "kick.com": { bg: "#0b0e0f", fg: "#53fc18", mark: "K", online: true },
  "chatgpt.com": { bg: "transparent", fg: "#0d0d0d", mark: "C", online: true },
  "youtube.com": { bg: "#ff0033", fg: "#ffffff", mark: "Y" },
};

function mockFaviconSvg(spec: MockFavicon): string {
  const shape =
    spec.shape === "circle"
      ? `<circle cx="32" cy="32" r="30" fill="${spec.bg === "transparent" ? spec.fg : spec.bg}"/>`
      : spec.bg === "transparent"
        ? ""
        : `<rect x="2" y="2" width="60" height="60" rx="12" fill="${spec.bg}"/>`;
  const fg = spec.shape === "circle" && spec.bg === "transparent" ? "#ffffff" : spec.fg;
  const fontSize = spec.mark.length > 1 ? 26 : spec.bg === "transparent" ? 52 : 36;
  const mark = spec.mark
    ? `<text x="32" y="33" fill="${fg}" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${fontSize}" text-anchor="middle" dominant-baseline="central">${spec.mark}</text>`
    : "";
  const accentDot = spec.accentDot
    ? `<circle cx="51" cy="13" r="6" fill="${spec.accentDot}"/>`
    : "";
  const playBadge = spec.playBadge
    ? `<circle cx="32" cy="32" r="14" fill="${spec.playBadge}"/><path d="M27 24 L41 32 L27 40 Z" fill="#ffffff"/>`
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">${shape}${mark}${accentDot}${playBadge}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function mockFaviconDataUrl(pageUrl: string): string {
  const spec = MOCK_FAVICONS[getHostKey(pageUrl)];
  return spec && !spec.online ? mockFaviconSvg(spec) : "";
}

function logOpened(url: string, target: OpenTarget) {
  window.__tesseraOpenedTabs ??= [];
  window.__tesseraOpenedTabs.push({ url, target });
  console.info(`[mock] open (${target}): ${url}`);
}

declare global {
  interface Window {
    /** Tabs "opened" by the mock platform, inspected by Playwright tests. */
    __tesseraOpenedTabs?: { url: string; target: OpenTarget }[];
    /** Hosts the mock online favicon fallback was asked for, inspected by Playwright tests. */
    __tesseraRemoteFaviconHosts?: string[];
    /**
     * Test hook: allow this many moves, then reject the next one once. Lets tests
     * reproduce a move failing mid-way without touching a real browser profile.
     */
    __tesseraMockMoveFailure?: { remaining: number };
    /** Test hook: fail bookmark creation once this many creates have succeeded. */
    __tesseraFailCreateAfter?: number;
    /** One-shot failures injected by Playwright error-path tests. */
    __tesseraFailNext?: { getTree?: number; getActive?: number };
    /** Bookmarks created through the mock platform, inspected by Playwright tests. */
    __tesseraCreatedBookmarks?: { parentId?: string; title?: string; url?: string }[];
    /** URLs the mock platform refuses to open, configured by Playwright tests. */
    __tesseraRejectedUrls?: string[];
  }
}

const isRejected = (url: string) =>
  isBookmarklet(url) ||
  (typeof window !== "undefined" && (window.__tesseraRejectedUrls?.includes(url) ?? false));

/** Chrome rejects positions outside the folder instead of clamping them. */
function assertIndexInBounds(index: number, length: number): void {
  if (index < 0 || index > length) throw new Error("Index out of bounds.");
}

export function createMockPlatform(): PlatformAdapters {
  const tree: BookmarkNode[] = [{ id: "0", title: "", children: buildTree(FIXTURE, "0") }];
  const listeners = new Set<() => void>();
  let nextId = 1000;

  const storageListeners = new Map<string, Set<() => void>>();
  const notifyStorage = (key: string) => {
    for (const listener of storageListeners.get(key) ?? []) listener();
  };

  const notify = () => {
    for (const listener of listeners) listener();
  };

  // Indexed per call: the tree is mutated in place.
  const findNode = (id: string) => indexTree(tree).get(id);

  return {
    isExtension: false,
    bookmarks: {
      async getTree() {
        const failures = typeof window === "undefined" ? undefined : window.__tesseraFailNext;
        if (failures?.getTree && failures.getTree > 0) {
          failures.getTree -= 1;
          throw new Error("Mocked bookmarks.getTree failure");
        }
        const renumber = (nodes: BookmarkNode[]) => {
          nodes.forEach((node, i) => {
            node.index = i;
            if (node.children) renumber(node.children);
          });
        };
        const copy = structuredClone(tree);
        renumber(copy);
        return copy;
      },
      async create(input) {
        const parent = findNode(input.parentId ?? "1");
        if (!parent) throw new Error("Can't find parent bookmark for id.");
        if (!parent.children) throw new Error("Parameter 'parentId' does not specify a folder.");
        const at = input.index ?? parent.children.length;
        assertIndexInBounds(at, parent.children.length);
        const failAfter =
          typeof window === "undefined" ? undefined : window.__tesseraFailCreateAfter;
        if (failAfter !== undefined) {
          if (failAfter <= 0) throw new Error("Simulated bookmark creation failure");
          window.__tesseraFailCreateAfter = failAfter - 1;
        }
        if (typeof window !== "undefined") {
          window.__tesseraCreatedBookmarks ??= [];
          window.__tesseraCreatedBookmarks.push({
            parentId: input.parentId,
            title: input.title,
            url: input.url,
          });
        }
        const created: BookmarkNode = {
          id: String(nextId++),
          parentId: parent.id,
          title: input.title,
          url: input.url,
          children: input.url ? undefined : [],
        };
        parent.children.splice(at, 0, created);
        notify();
        return structuredClone(created);
      },
      async update(id, changes) {
        const node = findNode(id);
        if (!node) throw new Error(`Bookmark ${id} not found`);
        if (changes.title !== undefined) node.title = changes.title;
        if (changes.url !== undefined) node.url = changes.url;
        notify();
        return structuredClone(node);
      },
      async move(id, destination) {
        const failure = typeof window === "undefined" ? undefined : window.__tesseraMockMoveFailure;
        if (failure) {
          if (failure.remaining <= 0) {
            window.__tesseraMockMoveFailure = undefined;
            throw new Error("Mock move rejected");
          }
          failure.remaining -= 1;
        }
        const node = findNode(id);
        if (!node?.parentId) throw new Error(`Bookmark ${id} not found`);
        const oldParent = findNode(node.parentId);
        const newParent = findNode(destination.parentId ?? node.parentId);
        if (!newParent?.children) throw new Error("Invalid destination");
        if (indexTree([node]).has(newParent.id)) throw new Error("Can't move a folder into itself");
        // Chrome checks the length before removing the node, also within one folder.
        const requested = destination.index ?? newParent.children.length;
        assertIndexInBounds(requested, newParent.children.length);
        if (oldParent?.children) {
          // Same semantics as chrome.bookmarks.move: `index` counts positions
          // in the destination list *before* the node is removed from it.
          const oldIndex = oldParent.children.findIndex((c) => c.id === id);
          let idx = requested;
          if (oldParent === newParent && oldIndex < idx) idx -= 1;
          oldParent.children.splice(oldIndex, 1);
          node.parentId = newParent.id;
          newParent.children.splice(idx, 0, node);
        }
        notify();
        return structuredClone(node);
      },
      async removeTree(id) {
        const node = findNode(id);
        if (!node) throw new Error("Can't find bookmark for id.");
        if (!node.parentId) throw new Error("Can't modify the root bookmark folders.");
        const parent = findNode(node.parentId);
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
        notifyStorage(key);
      },
      async remove(key: string) {
        localStorage.removeItem(`tessera:${key}`);
        notifyStorage(key);
      },
      subscribe(key, listener) {
        const set = storageListeners.get(key) ?? new Set();
        set.add(listener);
        storageListeners.set(key, set);
        // Writes from other windows (e.g. the settings window) arrive as `storage` events.
        const onStorage = (event: StorageEvent) => {
          if (event.key === `tessera:${key}`) listener();
        };
        window.addEventListener("storage", onStorage);
        return () => {
          set.delete(listener);
          window.removeEventListener("storage", onStorage);
        };
      },
    },
    favicon: {
      getFaviconUrl(pageUrl: string) {
        return mockFaviconDataUrl(pageUrl);
      },
      async fetchRemoteFavicon(host, options) {
        if (options?.signal?.aborted) return null;
        window.__tesseraRemoteFaviconHosts ??= [];
        window.__tesseraRemoteFaviconHosts.push(host);
        const spec = MOCK_FAVICONS[host.replace(/^www\./, "")];
        if (options?.minSize) return spec?.hasOnlineHires ? mockFaviconSvg(spec) : null;
        return spec?.online ? mockFaviconSvg(spec) : null;
      },
    },
    tabs: {
      // The mock never navigates away so dev sessions and tests keep their state.
      async open(url, placement = "current") {
        if (isRejected(url)) throw new Error(`Mock platform refused to open ${url}`);
        logOpened(url, placement);
      },
      async openMany(urls, target) {
        if (urls.length === 0) return 0;
        if (target === "tab") {
          let failed = 0;
          for (const url of urls) {
            if (isRejected(url)) {
              failed += 1;
              continue;
            }
            logOpened(url, target);
          }
          return failed;
        }
        const openable = urls.filter((url) => !isBookmarklet(url));
        const skipped = urls.length - openable.length;
        if (openable.length === 0) return skipped;
        if (openable.some(isRejected)) return urls.length;
        for (const url of openable) logOpened(url, target);
        return skipped;
      },
      async openExtensionPage(path) {
        logOpened(path, "extension");
      },
      async openSettings(section) {
        // Same-origin popup window: it shares the mock localStorage and IndexedDB namespaces.
        const hash = section ? `#${section}` : "";
        const { left, top } = centerWithin(
          {
            left: window.screenX,
            top: window.screenY,
            width: window.outerWidth,
            height: window.outerHeight,
          },
          SETTINGS_WINDOW.width,
          SETTINGS_WINDOW.height,
        );
        const features = `popup,width=${SETTINGS_WINDOW.width},height=${SETTINGS_WINDOW.height},left=${left},top=${top}`;
        window.open(`settings.html?mock=1${hash}`, "tessera-settings-mock", features)?.focus();
      },
      async getActive() {
        const failures = typeof window === "undefined" ? undefined : window.__tesseraFailNext;
        if (failures?.getActive && failures.getActive > 0) {
          failures.getActive -= 1;
          throw new Error("Mocked tabs.getActive failure");
        }
        return { title: "Example Domain", url: "https://example.com/" };
      },
    },
    i18n: {
      getUILanguage: () => (typeof navigator === "undefined" ? "en" : navigator.language),
    },
  };
}
