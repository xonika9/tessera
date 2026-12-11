import { describe, expect, it } from "vitest";
import { anchorFor, canMoveInto, planMoves } from "#app/newtab/dnd/plan";
import { pasteClipboard } from "#app/newtab/state/clipboard";
import { EMPTY_SELECTION, rangeSelection, toggleSelection } from "#app/newtab/state/selection";
import { createMockPlatform } from "#app/platform/mock";
import type { BookmarksAdapter } from "#app/platform/types";
import { searchBookmarks } from "#app/shared/search";
import { indexTree, type NodeIndex } from "#app/shared/tree";
import { normalizeUrl } from "#app/shared/url";

async function setup() {
  const { bookmarks } = createMockPlatform();
  const snapshot = async () => indexTree(await bookmarks.getTree());
  return { bookmarks, snapshot };
}

const byTitle = (index: NodeIndex, title: string) => {
  const node = [...index.values()].find((n) => n.title === title);
  if (!node) throw new Error(`no node ${title}`);
  return node;
};
const titles = (index: NodeIndex, id: string) =>
  (index.get(id)?.children ?? []).map((c) => c.title);

/** Applies planned moves and returns the resulting child titles. */
async function applyMoves(
  bookmarks: BookmarksAdapter,
  parentId: string,
  ids: string[],
  anchor: string | null,
) {
  const before = indexTree(await bookmarks.getTree());
  const children = (before.get(parentId)?.children ?? []).map((c) => c.id);
  for (const move of planMoves(children, ids, anchor)) {
    await bookmarks.move(move.id, { parentId, index: move.index });
  }
  return titles(indexTree(await bookmarks.getTree()), parentId);
}

describe("search", () => {
  it("matches every token in title or URL across the whole tree", async () => {
    const { snapshot } = await setup();
    const index = await snapshot();
    expect(searchBookmarks(index, "css").map((r) => r.node.title)).toEqual([
      "CSS",
      "CSS Tricks",
      "Modern CSS",
      "Tailwind CSS",
    ]);
    const [hit] = searchBookmarks(index, "moderncss.dev");
    expect(hit?.node.title).toBe("Modern CSS");
    expect(hit?.trail).toEqual(["Bookmarks Bar", "Development", "Frontend", "CSS"]);
    expect(searchBookmarks(index, "google maps").map((r) => r.node.title)).toEqual(["Maps"]);
  });

  it("ignores blank queries, top-level folders, and respects the limit", async () => {
    const index = await (await setup()).snapshot();
    expect(searchBookmarks(index, "   ")).toEqual([]);
    expect(searchBookmarks(index, "bookmarks bar")).toEqual([]);
    expect(searchBookmarks(index, "e", 5)).toHaveLength(5);
  });
});

describe("drag-and-drop planning", () => {
  it("finds the first non-moving anchor after the drop slot", () => {
    const list = ["a", "b", "c", "d"];
    expect(anchorFor(list, ["a"], "c", "after")).toBe("d");
    expect(anchorFor(list, ["a"], "c", "before")).toBe("c");
    expect(anchorFor(list, ["c", "d"], "b", "after")).toBeNull();
    expect(anchorFor(list, ["b"], "b", "before")).toBe("c");
  });

  it("skips no-op drops", () => {
    expect(planMoves(["a", "b", "c"], ["b"], "c")).toEqual([]);
    expect(planMoves(["a", "b", "c"], ["c"], null)).toEqual([]);
  });

  it("reorders forward, backward, and in groups with chrome.bookmarks.move semantics", async () => {
    const { bookmarks, snapshot } = await setup();
    const index = await snapshot();
    const github = byTitle(index, "GitHub").id;
    const mdn = byTitle(index, "MDN Web Docs").id;
    const hn = byTitle(index, "Hacker News").id;
    const dev = byTitle(index, "Development").id;

    let order = await applyMoves(bookmarks, "1", [github], hn);
    expect(order.slice(0, 5)).toEqual([
      "Wikipedia",
      "MDN Web Docs",
      "Development",
      "GitHub",
      "Hacker News",
    ]);

    order = await applyMoves(bookmarks, "1", [github], mdn);
    expect(order.slice(0, 4)).toEqual(["Wikipedia", "GitHub", "MDN Web Docs", "Development"]);

    order = await applyMoves(bookmarks, "1", [dev, github], null);
    expect(order.slice(-2)).toEqual(["Development", "GitHub"]);
  });

  it("moves across parents before the anchor", async () => {
    const { bookmarks, snapshot } = await setup();
    const index = await snapshot();
    const reading = byTitle(index, "Reading list").id;
    const lobsters = byTitle(index, "Lobsters").id;
    const github = byTitle(index, "GitHub").id;
    expect(await applyMoves(bookmarks, reading, [github], lobsters)).toEqual([
      "Smashing Magazine",
      "A List Apart",
      "GitHub",
      "Lobsters",
    ]);
  });

  it("rejects dropping a folder into itself or a descendant", async () => {
    const index = await (await setup()).snapshot();
    const dev = byTitle(index, "Development").id;
    const css = byTitle(index, "CSS").id;
    const reading = byTitle(index, "Reading list").id;
    expect(canMoveInto(index, [dev], css)).toBe(false);
    expect(canMoveInto(index, [dev], dev)).toBe(false);
    expect(canMoveInto(index, [dev], reading)).toBe(true);
    expect(canMoveInto(index, [dev], byTitle(index, "GitHub").id)).toBe(false);
  });
});

describe("clipboard", () => {
  it("cut + paste moves nodes after the target", async () => {
    const { bookmarks, snapshot } = await setup();
    let index = await snapshot();
    const github = byTitle(index, "GitHub").id;
    const reading = byTitle(index, "Reading list").id;
    const smashing = byTitle(index, "Smashing Magazine").id;
    const ok = await pasteClipboard(
      bookmarks,
      index,
      { mode: "cut", ids: [github] },
      { parentId: reading, afterId: smashing },
    );
    expect(ok).toBe(true);
    index = await snapshot();
    expect(titles(index, reading)).toEqual([
      "Smashing Magazine",
      "GitHub",
      "A List Apart",
      "Lobsters",
    ]);
    expect(titles(index, "1")).not.toContain("GitHub");
  });

  it("copy + paste duplicates folders recursively", async () => {
    const { bookmarks, snapshot } = await setup();
    let index = await snapshot();
    const frontend = byTitle(index, "Frontend").id;
    await pasteClipboard(bookmarks, index, { mode: "copy", ids: [frontend] }, { parentId: "2" });
    index = await snapshot();
    const copies = [...index.values()].filter((n) => n.title === "Frontend");
    expect(copies).toHaveLength(2);
    const copy = copies.find((n) => n.parentId === "2");
    expect(titles(index, copy?.id ?? "")).toEqual(titles(index, frontend));
    const nestedCss = copy?.children?.find((c) => c.title === "CSS");
    expect(nestedCss?.children?.map((c) => c.title)).toEqual(["CSS Tricks", "Modern CSS"]);
  });

  it("refuses to cut a folder into its own descendant", async () => {
    const { bookmarks, snapshot } = await setup();
    const index = await snapshot();
    const dev = byTitle(index, "Development").id;
    const css = byTitle(index, "CSS").id;
    expect(
      await pasteClipboard(bookmarks, index, { mode: "cut", ids: [dev] }, { parentId: css }),
    ).toBe(false);
  });
});

describe("selection", () => {
  const ordered = ["a", "b", "c", "d", "e"];

  it("toggles and ranges like a file manager", () => {
    let sel = toggleSelection(EMPTY_SELECTION, "b");
    sel = toggleSelection(sel, "d");
    expect(sel.ids).toEqual(["b", "d"]);
    expect(toggleSelection(sel, "b").ids).toEqual(["d"]);
    expect(rangeSelection(sel, ordered, "b", false).ids).toEqual(["b", "c", "d"]);
    expect(rangeSelection({ ids: ["a"], anchor: "a" }, ordered, "c", true).ids).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(rangeSelection(EMPTY_SELECTION, ordered, "c", false).ids).toEqual(["c"]);
  });
});

describe("normalizeUrl", () => {
  it.each([
    ["example.com", "https://example.com/"],
    ["  https://a.dev/x ", "https://a.dev/x"],
    ["chrome://bookmarks", "chrome://bookmarks"],
    ["localhost:3000", "https://localhost:3000/"],
    ["", null],
    ["http://", null],
  ])("%s → %s", (raw, expected) => {
    expect(normalizeUrl(raw)).toBe(expected);
  });
});
