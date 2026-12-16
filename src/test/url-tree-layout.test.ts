import { afterEach, describe, expect, it, vi } from "vitest";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { createMockPlatform } from "#app/platform/mock";
import { fetchRemoteFavicon } from "#app/platform/remote-favicon";
import type { BookmarkNode } from "#app/platform/types";
import { gridMaxWidth, tileMetrics } from "#app/shared/layout";
import {
  currentPathTo,
  getRootFolders,
  indexTree,
  pathToFolder,
  sanitizePath,
} from "#app/shared/tree";
import { getDomainStem, getFaviconHostKey, getHostKey, getPublicHost } from "#app/shared/url";

describe("url helpers", () => {
  it.each([
    ["https://www.github.com/foo", "github"],
    ["https://news.bbc.co.uk/news", "bbc"],
    ["https://wiki.internal", "wiki"],
    ["http://localhost:5173", "localhost"],
    ["http://192.168.1.1", "192.168.1.1"],
    ["chrome://extensions", "extensions"],
  ])("stem of %s is %s", (url, stem) => {
    expect(getDomainStem(url)).toBe(stem);
  });

  it("keys hosts without www and falls back to scheme", () => {
    expect(getHostKey("https://www.example.org/a")).toBe("example.org");
    expect(getHostKey("http://localhost:5173/a")).toBe("localhost");
    expect(getHostKey("file:///Users/me/notes.html")).toBe("file");
  });

  it("gives local services on different ports distinct favicon keys", () => {
    const a = getFaviconHostKey("http://localhost:3000/");
    const b = getFaviconHostKey("http://localhost:5173/");
    expect(a).toBe("localhost:3000");
    expect(b).toBe("localhost:5173");
    expect(a).not.toBe(b);
    expect(getFaviconHostKey("http://127.0.0.1:3000/secret?q=1")).toBe("127.0.0.1:3000");
    expect(getFaviconHostKey("http://[::1]:3000/")).toBe("[::1]:3000");
    expect(getFaviconHostKey("http://printer.local:8080/status")).toBe("printer.local:8080");
  });

  it("ignores default ports in favicon keys", () => {
    expect(getFaviconHostKey("http://localhost:80/")).toBe(getFaviconHostKey("http://localhost/"));
    expect(getFaviconHostKey("https://localhost:443/")).toBe(
      getFaviconHostKey("https://localhost/"),
    );
    expect(getFaviconHostKey("http://localhost:80/")).toBe("localhost");
    expect(getFaviconHostKey("https://localhost:443/")).toBe("localhost");
  });

  it("keeps public-host favicon keys unchanged and never stores paths", () => {
    expect(getFaviconHostKey("https://www.example.org/a/b?c=1")).toBe("example.org");
    expect(getFaviconHostKey("https://example.org:8443/deep/path")).toBe("example.org");
    expect(getFaviconHostKey("https://www.example.org/a")).toBe(
      getHostKey("https://www.example.org/a"),
    );
    expect(getFaviconHostKey("file:///Users/me/notes.html")).toBe("file");
    expect(getFaviconHostKey("chrome://extensions")).toBe("extensions");
  });
});

describe("getPublicHost", () => {
  it.each([
    ["https://www.github.com/foo", "www.github.com"],
    ["http://news.bbc.co.uk/", "news.bbc.co.uk"],
    ["https://x.com", "x.com"],
    ["https://example.com", "example.com"],
    ["https://www.example.org/foo", "www.example.org"],
    ["https://mytest.com", "mytest.com"],
    ["https://test.example.com", "test.example.com"],
  ])("allows public host %s", (url, host) => {
    expect(getPublicHost(url)).toBe(host);
  });

  it.each([
    "http://localhost:5173",
    "http://app.localhost",
    "http://printer.local",
    "https://wiki.internal",
    "http://127.0.0.1:8080",
    "http://10.0.0.5",
    "http://192.168.1.1",
    "http://172.16.0.1",
    "http://172.31.255.254",
    "http://[::1]:3000",
    "http://router",
    "chrome://extensions",
    "file:///Users/me/notes.html",
    "about:blank",
    "https://user:secret@example.com",
    "not a url",
    "https://hidden.onion",
    "https://sub.hidden.i2p/",
    "http://sharp.test",
    "https://nested.sub.small.test/",
    "https://site.invalid",
    "https://www.example",
    "https://sub.example/",
  ])("never exposes %s", (url) => {
    expect(getPublicHost(url)).toBeNull();
  });

  it.each([
    "https://SHARP.TEST/",
    "https://Hidden.Onion/",
    "https://wiki.invalid./",
    "https://a.b.example.test./",
    "https://www.example./",
  ])("blocks reserved host %s case-insensitively and despite a trailing dot", (url) => {
    expect(getPublicHost(url)).toBeNull();
  });
});

describe("remote favicon adapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    "hidden.onion",
    "sub.hidden.i2p",
    "sharp.test",
    "nested.sub.small.test",
    "site.invalid",
    "sub.example",
    "SHARP.TEST",
    "wiki.invalid.",
  ])("makes zero fetch calls for reserved host %s", async (host) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchRemoteFavicon(host, { minSize: 128 });
    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("layout", () => {
  it("follows the tile geometry tokens", () => {
    expect(tileMetrics("small")).toEqual({ icon: 64, width: 104, height: 124 });
    expect(tileMetrics("medium")).toEqual({ icon: 80, width: 120, height: 140 });
    expect(tileMetrics("large")).toEqual({ icon: 96, width: 136, height: 156 });
  });

  it("caps grid width at maxColumns", () => {
    expect(gridMaxWidth({ maxColumns: 9, columnGap: 46, rowGap: 16 }, 120)).toBe(9 * 120 + 8 * 46);
  });
});

describe("tree helpers", () => {
  const load = async (): Promise<BookmarkNode[]> => createMockPlatform().bookmarks.getTree();

  it("lists top-level folders and resolves nested paths", async () => {
    const tree = await load();
    const index = indexTree(tree);
    expect(getRootFolders(tree).map((n) => n.title)).toEqual([
      "Bookmarks Bar",
      "Other Bookmarks",
      "Mobile Bookmarks",
    ]);
    const css = [...index.values()].find((n) => n.title === "CSS");
    expect(css).toBeDefined();
    const path = pathToFolder(index, css?.id ?? "");
    expect(path?.map((id) => index.get(id)?.title)).toEqual([
      "Bookmarks Bar",
      "Development",
      "Frontend",
      "CSS",
    ]);
    expect(pathToFolder(index, "2")).toEqual(["2"]);
    expect(pathToFolder(index, "0")).toBeNull();
  });

  it("truncates stale paths", async () => {
    const index = indexTree(await load());
    const dev = [...index.values()].find((n) => n.title === "Development");
    expect(sanitizePath(index, ["1", dev?.id ?? "", "missing"])).toEqual(["1", dev?.id]);
    expect(sanitizePath(index, ["2", dev?.id ?? ""])).toEqual(["2"]);
  });

  it("rejects bookmark ids where a folder is expected", async () => {
    const index = indexTree(await load());
    const bookmark = [...index.values()].find((n) => n.title === "GitHub");
    const bookmarkId = bookmark?.id ?? "";
    expect(bookmark?.url).toBeDefined();
    expect(pathToFolder(index, bookmarkId)).toBeNull();
    expect(currentPathTo(index, [bookmarkId])).toBeNull();
    // A bookmark in a saved trail is skipped like any other non-folder entry.
    expect(currentPathTo(index, ["1", bookmarkId])).toEqual(["1"]);

    useBookmarksStore.setState({ index, path: ["1"] });
    useBookmarksStore.getState().openFolder(bookmarkId);
    expect(useBookmarksStore.getState().path).toEqual(["1"]);
    useBookmarksStore.setState({ index: new Map(), path: [] });
  });

  it("rebuilds a saved path from where its deepest surviving folder lives now", async () => {
    const tree = await load();
    const index = indexTree(tree);
    const byTitle = (title: string) => [...index.values()].find((n) => n.title === title)?.id ?? "";
    const [dev, frontend] = [byTitle("Development"), byTitle("Frontend")];
    // Frontend moved from Bookmarks Bar › Development to Other Bookmarks.
    const node = index.get(frontend);
    if (!node) throw new Error("fixture has no Frontend folder");
    const moved = indexTree(tree);
    moved.set(frontend, { ...node, parentId: "2" });
    expect(currentPathTo(moved, ["1", dev, frontend])).toEqual(["2", frontend]);
    // Deleted folders fall back to the deepest one that still exists.
    expect(currentPathTo(index, ["1", dev, "missing"])).toEqual(["1", dev]);
    expect(currentPathTo(index, ["missing"])).toBeNull();
  });
});
