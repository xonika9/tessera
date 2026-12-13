import { describe, expect, it } from "vitest";
import type { BookmarkNode } from "#app/platform/types";
import { planFolderPreview } from "#app/shared/folder-preview";
import { MAX_RECENTS, parseRecents, pushRecent } from "#app/shared/recents";
import { highlightParts, resultPath, resultsForIds } from "#app/shared/search";
import { indexTree, visibleRootFolders } from "#app/shared/tree";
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
