import { describe, expect, it } from "vitest";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { createMockPlatform } from "#app/platform/mock";
import type { BookmarkNode } from "#app/platform/types";
import { gridMaxWidth, tileMetrics } from "#app/shared/layout";
import {
  currentPathTo,
  getRootFolders,
  indexTree,
  pathToFolder,
  sanitizePath,
} from "#app/shared/tree";
import { getDomainStem, getHostKey, getPublicHost } from "#app/shared/url";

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
    expect(getHostKey("file:///Users/me/notes.html")).toBe("file");
  });
});

describe("getPublicHost", () => {
  it.each([
    ["https://www.github.com/foo", "www.github.com"],
    ["http://news.bbc.co.uk/", "news.bbc.co.uk"],
    ["https://x.com", "x.com"],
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
  ])("never exposes %s", (url) => {
    expect(getPublicHost(url)).toBeNull();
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
