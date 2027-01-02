import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookmarkNode } from "#app/platform/types";
import { planFolderPreview } from "#app/shared/folder-preview";
import { MAX_RECENTS, parseRecents, pushRecent } from "#app/shared/recents";
import { highlightParts, resultPath, resultsForIds, searchBookmarks } from "#app/shared/search";
import { initialGrapheme } from "#app/shared/text";
import { indexTree, type NodeIndex, visibleRootFolders } from "#app/shared/tree";
import { displayUrl } from "#app/shared/url";

describe("displayUrl", () => {
  it("drops the scheme and a trailing slash, keeping host, path, and query", () => {
    expect(displayUrl("https://github.com/")).toBe("github.com");
    expect(displayUrl("https://github.com/anthropics/claude-code")).toBe(
      "github.com/anthropics/claude-code",
    );
    expect(displayUrl("http://example.org/a/b/")).toBe("example.org/a/b");
    expect(displayUrl("https://example.com/search?q=1&x=2")).toBe("example.com/search?q=1&x=2");
    expect(displayUrl("HTTPS://Example.com")).toBe("Example.com");
  });

  it("keeps other schemes whole", () => {
    expect(displayUrl("chrome://settings")).toBe("chrome://settings");
    expect(displayUrl("file:///Users/me/a.html")).toBe("file:///Users/me/a.html");
  });
});

describe("highlightParts", () => {
  const joined = (parts: { text: string }[]) => parts.map((p) => p.text).join("");

  it("marks case-insensitive matches and keeps the original text", () => {
    const parts = highlightParts("GitHub Docs", "hub");
    expect(parts).toEqual([
      { text: "Git", match: false },
      { text: "Hub", match: true },
      { text: " Docs", match: false },
    ]);
    expect(joined(parts)).toBe("GitHub Docs");
  });

  it("marks every token, and merges overlapping or touching ranges", () => {
    expect(highlightParts("github.com/docs", "git docs")).toEqual([
      { text: "git", match: true },
      { text: "hub.com/", match: false },
      { text: "docs", match: true },
    ]);
    expect(highlightParts("abcdef", "abc cde")).toEqual([
      { text: "abcde", match: true },
      { text: "f", match: false },
    ]);
  });

  it("marks repeated matches", () => {
    expect(highlightParts("aXa", "a").filter((p) => p.match)).toHaveLength(2);
  });

  it("returns one plain part for an empty query or no match", () => {
    expect(highlightParts("GitHub", "")).toEqual([{ text: "GitHub", match: false }]);
    expect(highlightParts("GitHub", "zzz")).toEqual([{ text: "GitHub", match: false }]);
    expect(highlightParts("", "a")).toEqual([{ text: "", match: false }]);
  });
});

describe("resultPath", () => {
  it("hides the main folder, leaving the real path", () => {
    expect(resultPath(["Bookmarks Bar"], "Bookmarks Bar")).toEqual([]);
    expect(resultPath(["Bookmarks Bar", "Dev", "CSS"], "Bookmarks Bar")).toEqual(["Dev", "CSS"]);
  });

  it("keeps other top-level folders so the place stays unambiguous", () => {
    expect(resultPath(["Other Bookmarks"], "Bookmarks Bar")).toEqual(["Other Bookmarks"]);
    expect(resultPath(["Other Bookmarks", "Reading"], "Bookmarks Bar")).toEqual([
      "Other Bookmarks",
      "Reading",
    ]);
  });
});

describe("recent bookmarks", () => {
  it("moves a reopened bookmark to the front without duplicating it", () => {
    expect(pushRecent(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(pushRecent([], "x")).toEqual(["x"]);
  });

  it("keeps at most MAX_RECENTS entries", () => {
    let list: string[] = [];
    for (let i = 0; i < MAX_RECENTS + 5; i++) list = pushRecent(list, `id${i}`);
    expect(list).toHaveLength(MAX_RECENTS);
    expect(list[0]).toBe(`id${MAX_RECENTS + 4}`);
  });

  it("validates what comes from storage", () => {
    expect(parseRecents(["a", "b"])).toEqual(["a", "b"]);
    expect(parseRecents(null)).toEqual([]);
    expect(parseRecents("nope")).toEqual([]);
    expect(parseRecents([1, 2])).toEqual([]);
    expect(parseRecents(Array.from({ length: MAX_RECENTS + 1 }, (_, i) => `id${i}`))).toEqual([]);
  });

  it("resolves ids to bookmarks, skipping deleted ones and folders", () => {
    const tree: BookmarkNode[] = [
      {
        id: "0",
        title: "",
        children: [
          {
            id: "1",
            parentId: "0",
            title: "Bar",
            children: [
              { id: "10", parentId: "1", title: "A", url: "https://a.test/" },
              { id: "11", parentId: "1", title: "Folder", children: [] },
            ],
          },
        ],
      },
    ];
    const results = resultsForIds(indexTree(tree), ["11", "gone", "10"]);
    expect(results.map((r) => r.node.id)).toEqual(["10"]);
    expect(results[0]?.trail).toEqual(["Bar"]);
  });

  it("finds untitled folders by their localized fallback and uses it in paths", () => {
    const tree: BookmarkNode[] = [
      {
        id: "0",
        title: "",
        children: [
          {
            id: "1",
            parentId: "0",
            title: "Bar",
            index: 0,
            children: [
              {
                id: "10",
                parentId: "1",
                title: "  ",
                index: 0,
                children: [
                  {
                    id: "100",
                    parentId: "10",
                    title: "Link",
                    url: "https://example.com/",
                    index: 0,
                  },
                ],
              },
            ],
          },
        ],
      },
    ];
    const index = indexTree(tree);
    const folders = searchBookmarks(index, "untitled", 50, "Untitled folder");
    expect(folders.map((r) => r.node.id)).toEqual(["10"]);
    expect(folders[0]?.trail).toEqual(["Bar"]);
    const links = searchBookmarks(index, "example.com", 50, "Untitled folder");
    expect(links[0]?.trail).toEqual(["Bar", "Untitled folder"]);
    const recent = resultsForIds(index, ["100"], "Untitled folder");
    expect(recent[0]?.trail).toEqual(["Bar", "Untitled folder"]);
  });
});

describe("searchBookmarks limits and caching", () => {
  const idsAndTrails = (index: NodeIndex, query: string, limit?: number) =>
    searchBookmarks(index, query, limit).map(({ node, trail }) => ({ id: node.id, trail }));

  const tree = (prefix: string, renamed = false): BookmarkNode[] => {
    const link = (id: string, parentId: string, title: string, url: string): BookmarkNode => ({
      id: `${prefix}${id}`,
      parentId,
      title,
      url,
    });
    return [
      {
        id: `${prefix}0`,
        title: "",
        children: [
          {
            id: `${prefix}1`,
            parentId: `${prefix}0`,
            title: "Bookmarks Bar",
            children: [
              {
                id: `${prefix}10`,
                parentId: `${prefix}1`,
                title: "Работа",
                children: [
                  link("100", `${prefix}10`, renamed ? "Alpha" : "Docs", "https://one.example/"),
                  link(
                    "101",
                    `${prefix}10`,
                    renamed ? "Alpha Beta" : "Docs",
                    "https://two.example/",
                  ),
                  link("102", `${prefix}10`, "Docs/API", "https://api.example/"),
                  link("103", `${prefix}10`, "dev-docs", "https://dev.example/"),
                  link("104", `${prefix}10`, "Plain", "https://url-only.example/docs"),
                  link("105", `${prefix}10`, "Café Guide", "https://cafe.example/"),
                  link("106", `${prefix}10`, "Überblick", "https://uber.example/"),
                  link("107", `${prefix}10`, "Документация", "https://docs.example/ru"),
                  link("108", `${prefix}10`, "İstanbul Docs", "https://istanbul.example/"),
                ],
              },
              {
                id: `${prefix}11`,
                parentId: `${prefix}1`,
                title: "Café",
                children: [
                  link("110", `${prefix}11`, "Docs", "https://three.example/"),
                  link("111", `${prefix}11`, "Docs", "https://three.example/docs"),
                ],
              },
            ],
          },
        ],
      },
    ];
  };

  it("keeps the head of the full ranking across duplicates, languages, and limits", () => {
    const index = indexTree(tree("a"));
    const queries = ["docs", "DOCS", "café", "über", "докум", "stanbul", "docs api", " "];
    const limits = [undefined, 0, 1, 2, 3, 5, 7, 20, 300, -2, 3.9, Infinity, NaN];
    for (const query of queries) {
      for (const limit of limits) {
        const expected = idsAndTrails(index, query, Infinity).slice(0, limit ?? 50);
        expect(idsAndTrails(index, query, limit), `${query} / ${limit}`).toEqual(expected);
      }
    }
  });

  it("does not reuse cached strings after index replacement or in-place edits", () => {
    const ids = (index: NodeIndex, query: string) =>
      searchBookmarks(index, query, 5).map(({ node }) => node.id);

    expect(ids(indexTree(tree("a")), "docs")).toEqual(["a100", "a101", "a110", "a111", "a102"]);

    const replaced = indexTree(tree("b", true));
    expect(ids(replaced, "docs")).toEqual(["b110", "b111", "b102", "b103", "b108"]);
    expect(ids(replaced, "alpha")).toEqual(["b100", "b101"]);
    expect(ids(replaced, "café")).toEqual(["b11", "b105"]);

    const node = replaced.get("b100");
    if (!node) throw new Error("missing b100");
    node.title = "Alpha Beta Gamma";
    node.url = "https://changed.example/";
    expect(ids(replaced, "gamma")).toEqual(["b100"]);
    expect(ids(replaced, "alpha")).toEqual(["b101", "b100"]);
    expect(ids(replaced, "changed")).toEqual(["b100"]);
    expect(ids(replaced, "one.example")).toEqual([]);
  });
});

describe("planFolderPreview", () => {
  it("keeps the configured grid for folders that fill it", () => {
    expect(planFolderPreview(9, "3x3")).toEqual({ grid: "3x3", visible: 9 });
    expect(planFolderPreview(20, "3x3")).toEqual({ grid: "3x3", visible: 9 });
    expect(planFolderPreview(5, "3x3")).toEqual({ grid: "3x3", visible: 5 });
    expect(planFolderPreview(30, "2x2")).toEqual({ grid: "2x2", visible: 4 });
  });

  it("uses 2x2 for up to four children, whatever the setting", () => {
    for (const count of [2, 3, 4]) {
      expect(planFolderPreview(count, "3x3")).toEqual({ grid: "2x2", visible: count });
      expect(planFolderPreview(count, "2x2")).toEqual({ grid: "2x2", visible: count });
    }
  });

  it("shows a lone child on its own and an empty folder with its placeholder", () => {
    expect(planFolderPreview(1, "3x3")).toEqual({ grid: "1x1", visible: 1 });
    expect(planFolderPreview(1, "2x2")).toEqual({ grid: "1x1", visible: 1 });
    expect(planFolderPreview(0, "3x3").visible).toBe(0);
  });
});

describe("visibleRootFolders", () => {
  const folder = (id: string, count: number): BookmarkNode => ({
    id,
    title: id,
    children: Array.from({ length: count }, (_, i) => ({ id: `${id}-${i}`, title: "x", url: "u" })),
  });
  const roots = [folder("bar", 3), folder("other", 0), folder("mobile", 0)];

  it("hides empty root folders", () => {
    expect(visibleRootFolders(roots, "bar").map((r) => r.id)).toEqual(["bar"]);
  });

  it("keeps the empty root being viewed", () => {
    expect(visibleRootFolders(roots, "mobile").map((r) => r.id)).toEqual(["bar", "mobile"]);
  });

  it("keeps every folder that has content", () => {
    const filled = [folder("a", 1), folder("b", 2)];
    expect(visibleRootFolders(filled, undefined)).toHaveLength(2);
  });
});

describe("initialGrapheme", () => {
  const cases: [string, string][] = [
    ["\u{1F680} Launch", "\u{1F680}"],
    ["  github", "g"],
    ["\u042F\u043D\u0434\u0435\u043A\u0441", "\u042F"],
    ["   ", ""],
  ];

  it("keeps emoji whole and skips leading spaces", () => {
    for (const [text, initial] of cases) expect(initialGrapheme(text)).toBe(initial);
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    expect(initialGrapheme(`${family} Family`)).toBe(family);
  });

  it("still keeps an emoji whole without Intl.Segmenter", () => {
    vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });
    try {
      for (const [text, initial] of cases) expect(initialGrapheme(text)).toBe(initial);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("recents sync", () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  async function setup(
    stored: string[],
    hooks?: {
      onGet?: (defaultGet: () => Promise<unknown>) => Promise<unknown>;
      onSet?: (value: unknown, defaultSet: () => Promise<void>) => Promise<void>;
    },
  ) {
    vi.resetModules();
    const state = { stored: stored as unknown, failReads: false, writes: 0 };
    const listeners = new Set<() => void>();
    const defaultGet = async () => {
      if (state.failReads) throw new Error("storage read failed");
      return state.stored;
    };
    const defaultSet = async (value: unknown) => {
      state.writes += 1;
      state.stored = value;
    };
    vi.doMock("#app/platform/index", () => ({
      getPlatform: () => ({
        storage: {
          async get() {
            return hooks?.onGet ? hooks.onGet(defaultGet) : defaultGet();
          },
          async set(_key: string, value: unknown) {
            return hooks?.onSet ? hooks.onSet(value, () => defaultSet(value)) : defaultSet(value);
          },
          subscribe(_key: string, listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
      }),
    }));
    const recents = await import("#app/newtab/state/recents");
    const notify = () => {
      for (const listener of listeners) listener();
    };
    return { ...recents, state, notify };
  }

  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.doUnmock("#app/platform/index");
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it("adds bookmarks opened before the list loads on top of the stored ones", async () => {
    const { recordOpened, useRecentsStore, state } = await setup(["a", "b"]);
    recordOpened("x");
    recordOpened("y");
    expect(useRecentsStore.getState().ids).toEqual(["y", "x"]);
    await vi.waitFor(() => expect(state.stored).toEqual(["y", "x", "a", "b"]));
    expect(useRecentsStore.getState().ids).toEqual(["y", "x", "a", "b"]);
  });

  it("never overwrites a list it could not read, then saves once reading works", async () => {
    const { recordOpened, startRecentsSync, useRecentsStore, state } = await setup(["a", "b"]);
    state.failReads = true;
    const stop = startRecentsSync();
    recordOpened("x");
    await vi.waitFor(() => expect(console.warn).toHaveBeenCalledTimes(2));
    expect(state.writes).toBe(0);
    expect(state.stored).toEqual(["a", "b"]);
    expect(useRecentsStore.getState().ids).toEqual(["x"]);

    state.failReads = false;
    recordOpened("y");
    await vi.waitFor(() => expect(state.stored).toEqual(["y", "x", "a", "b"]));
    stop();
  });

  it("keeps the shown list when a later read fails", async () => {
    const { startRecentsSync, useRecentsStore, state, notify } = await setup(["a", "b"]);
    const stop = startRecentsSync();
    await vi.waitFor(() => expect(useRecentsStore.getState().ids).toEqual(["a", "b"]));
    state.failReads = true;
    notify();
    await vi.waitFor(() => expect(console.warn).toHaveBeenCalledOnce());
    expect(useRecentsStore.getState().ids).toEqual(["a", "b"]);
    stop();
  });

  it("ignores out-of-order storage reads in startRecentsSync", async () => {
    const read1 = deferred<string[]>();
    const read2 = deferred<string[]>();
    let reads = 0;
    const { startRecentsSync, useRecentsStore, notify } = await setup(["a"], {
      onGet() {
        reads += 1;
        return reads === 1 ? read1.promise : read2.promise;
      },
    });
    const stop = startRecentsSync();
    notify();
    expect(reads).toBe(2);

    read2.resolve(["b", "a"]);
    await vi.waitFor(() => expect(useRecentsStore.getState().ids).toEqual(["b", "a"]));

    read1.resolve(["a"]);
    await Promise.resolve();
    await Promise.resolve();
    expect(useRecentsStore.getState().ids).toEqual(["b", "a"]);
    stop();
  });

  it("re-reads latest storage under lock instead of losing another page's write", async () => {
    const { startRecentsSync, recordOpened, useRecentsStore, state } = await setup(["a"]);
    const stop = startRecentsSync();
    await vi.waitFor(() => expect(useRecentsStore.getState().loaded).toBe(true));
    expect(useRecentsStore.getState().ids).toEqual(["a"]);

    // Another New Tab page wrote to storage after this page loaded.
    state.stored = ["other", "a"];

    recordOpened("mine");
    await vi.waitFor(() => expect(state.writes).toBe(1));
    expect(state.stored).toEqual(["mine", "other", "a"]);
    expect(useRecentsStore.getState().ids).toEqual(["mine", "other", "a"]);
    stop();
  });

  it("flushes bookmarks opened while a previous write is still in flight", async () => {
    const firstWriteStarted = deferred<void>();
    const releaseFirstWrite = deferred<void>();
    let setCalls = 0;
    const { recordOpened, startRecentsSync, useRecentsStore, state, notify } = await setup(
      ["old"],
      {
        async onSet(_value, defaultSet) {
          setCalls += 1;
          if (setCalls === 1) {
            firstWriteStarted.resolve();
            await releaseFirstWrite.promise;
          }
          await defaultSet();
        },
      },
    );
    const stop = startRecentsSync();
    await vi.waitFor(() => expect(useRecentsStore.getState().loaded).toBe(true));

    recordOpened("a");
    await firstWriteStarted.promise;

    // Recorded while the first write is still in flight.
    recordOpened("b");
    expect(useRecentsStore.getState().ids).toEqual(["b", "a", "old"]);

    releaseFirstWrite.resolve();
    await vi.waitFor(() => expect(state.writes).toBe(2));
    expect(state.stored).toEqual(["b", "a", "old"]);
    expect(useRecentsStore.getState().ids).toEqual(["b", "a", "old"]);

    // Verify unsaved buffer is fully drained after the second write.
    state.stored = ["external"];
    notify();
    await vi.waitFor(() => expect(useRecentsStore.getState().ids).toEqual(["external"]));
    stop();
  });
});
