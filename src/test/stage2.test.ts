import { describe, expect, it } from "vitest";
import { anchorFor, canMoveInto, planMoves } from "#app/newtab/dnd/plan";
import { pasteClipboard } from "#app/newtab/state/clipboard";
import { createMockPlatform } from "#app/platform/mock";
import type { BookmarkNode, BookmarksAdapter } from "#app/platform/types";
import { searchBookmarks } from "#app/shared/search";
import { folderTrail, indexTree, type NodeIndex } from "#app/shared/tree";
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

/** Straightforward sort-and-slice search used as the ordering reference. */
function referenceSearch(index: NodeIndex, rawQuery: string, limit = 50) {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const tokens = query.split(/\s+/);
  const rank = (node: BookmarkNode) => {
    const title = node.title.toLowerCase();
    if (title.startsWith(query)) return 0;
    if (title.split(/[\s\-_./]+/).some((word) => word.startsWith(query))) return 1;
    if (title.includes(query)) return 2;
    return 3;
  };
  const matches: { node: BookmarkNode; score: number }[] = [];
  for (const node of index.values()) {
    if (node.parentId === undefined || !index.get(node.parentId)?.parentId) continue;
    const haystack = `${node.title}\n${node.url ?? ""}`.toLowerCase();
    if (tokens.every((token) => haystack.includes(token))) {
      matches.push({ node, score: rank(node) });
    }
  }
  matches.sort(
    (a, b) =>
      a.score - b.score ||
      a.node.title.length - b.node.title.length ||
      a.node.title.localeCompare(b.node.title),
  );
  return matches.slice(0, limit).map(({ node }) => ({
    id: node.id,
    trail: folderTrail(index, node),
  }));
}

function parityFixture(prefix: string, titleSuffix = ""): BookmarkNode[] {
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
              title: `Docs ${titleSuffix}`.trim(),
              children: [
                link("100", `${prefix}10`, "Docs", "https://docs.example/a"),
                link("101", `${prefix}10`, "Docs", "https://mirror.example/docs"),
                link("102", `${prefix}10`, "Docs", "https://docs.example/b"),
                link("103", `${prefix}10`, "Dev Docs", "https://dev.example/"),
                link("104", `${prefix}10`, "TurboDocs", "https://turbo.example/"),
                link("105", `${prefix}10`, "Docs - Guide", "https://guide.example/"),
                link("106", `${prefix}10`, "Документация", "https://docs.example/ru"),
              ],
            },
            {
              id: `${prefix}11`,
              parentId: `${prefix}1`,
              title: "Разное",
              children: [
                link("110", `${prefix}11`, "Docs", "https://docs.example/c"),
                link("111", `${prefix}11`, "Café Docs", "https://cafe.example/"),
              ],
            },
          ],
        },
        {
          id: `${prefix}2`,
          parentId: `${prefix}0`,
          title: "Other Bookmarks",
          children: [link("200", `${prefix}2`, "Docs", "https://other.example/docs")],
        },
      ],
    },
  ];
}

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

  it("ranks all query words in the title above URL-only matches", () => {
    const index = indexTree([
      {
        id: "0",
        title: "",
        children: [
          {
            id: "1",
            parentId: "0",
            title: "Bar",
            children: [
              { id: "10", parentId: "1", title: "Modern CSS", url: "https://example.com/1" },
              {
                id: "11",
                parentId: "1",
                title: "Docs",
                url: "https://example.com/css/modern",
              },
            ],
          },
        ],
      },
    ]);
    // Shorter URL-only title would win a tie on title length without the extra tier.
    expect(searchBookmarks(index, "css modern").map((r) => r.node.title)).toEqual([
      "Modern CSS",
      "Docs",
    ]);
  });

  it("ranks separated and Russian title words above URL-only matches", () => {
    const index = indexTree([
      {
        id: "0",
        title: "",
        children: [
          {
            id: "1",
            parentId: "0",
            title: "Bar",
            children: [
              {
                id: "10",
                parentId: "1",
                title: "Modern guide to CSS",
                url: "https://example.com/1",
              },
              { id: "11", parentId: "1", title: "Docs", url: "https://example.com/css/modern" },
              {
                id: "12",
                parentId: "1",
                title: "Книги: быстрый поиск",
                url: "https://example.com/1",
              },
              { id: "13", parentId: "1", title: "X", url: "https://example.com/поиск/книги" },
            ],
          },
        ],
      },
    ]);
    expect(searchBookmarks(index, "css modern").map((r) => r.node.title)).toEqual([
      "Modern guide to CSS",
      "Docs",
    ]);
    expect(searchBookmarks(index, "книги поиск").map((r) => r.node.title)).toEqual([
      "Книги: быстрый поиск",
      "X",
    ]);
  });

  it("keeps exact-phrase hits above all-words title hits and preserves single-word ranking", () => {
    const index = indexTree([
      {
        id: "0",
        title: "",
        children: [
          {
            id: "1",
            parentId: "0",
            title: "Bar",
            children: [
              { id: "10", parentId: "1", title: "Modern CSS", url: "https://example.com/1" },
              { id: "11", parentId: "1", title: "CSS Modern", url: "https://example.com/2" },
              {
                id: "12",
                parentId: "1",
                title: "Old CSS Modern guide",
                url: "https://example.com/3",
              },
              { id: "13", parentId: "1", title: "Docs", url: "https://example.com/css/modern" },
            ],
          },
        ],
      },
    ]);
    expect(searchBookmarks(index, "css modern").map((r) => r.node.title)).toEqual([
      "CSS Modern",
      "Old CSS Modern guide",
      "Modern CSS",
      "Docs",
    ]);
    expect(searchBookmarks(index, "css").map((r) => r.node.title)).toEqual([
      "CSS Modern",
      "Modern CSS",
      "Old CSS Modern guide",
      "Docs",
    ]);
  });

  it("keeps title-length then alphabetical tie-breaking within a tier", () => {
    const index = indexTree([
      {
        id: "0",
        title: "",
        children: [
          {
            id: "1",
            parentId: "0",
            title: "Bar",
            children: [
              { id: "10", parentId: "1", title: "Modern CSS Again", url: "https://example.com/1" },
              { id: "11", parentId: "1", title: "Modern CSS", url: "https://example.com/2" },
              { id: "12", parentId: "1", title: "Zeta", url: "https://example.com/css/modern" },
              { id: "13", parentId: "1", title: "Kilo", url: "https://example.com/css/modern" },
            ],
          },
        ],
      },
    ]);
    expect(searchBookmarks(index, "css modern").map((r) => r.node.title)).toEqual([
      "Modern CSS",
      "Modern CSS Again",
      "Kilo",
      "Zeta",
    ]);
  });

  it("ignores blank queries, top-level folders, and respects the limit", async () => {
    const index = await (await setup()).snapshot();
    expect(searchBookmarks(index, "   ")).toEqual([]);
    expect(searchBookmarks(index, "bookmarks bar")).toEqual([]);
    expect(searchBookmarks(index, "e", 5)).toHaveLength(5);
  });

  it("keeps exact reference ids, order, and trails across duplicates, limits, and index replacement", () => {
    const index = indexTree(parityFixture("a"));
    const queries = ["docs", "dev docs", "докум", "café"];
    const limits = [undefined, 0, 1, 2, 3, 5, 20, 300, -1, 2.9];
    for (const query of queries) {
      for (const limit of limits) {
        const actual = searchBookmarks(index, query, limit).map(({ node, trail }) => ({
          id: node.id,
          trail,
        }));
        expect(actual).toEqual(referenceSearch(index, query, limit === undefined ? 50 : limit));
      }
    }

    // Replacing the index (new tree, reused ids) must not reuse old normalized strings.
    const replaced = indexTree(parityFixture("b", "Renamed"));
    const replacedNode = replaced.get("b100");
    if (!replacedNode) throw new Error("missing b100");
    replacedNode.title = "Fresh Docs";
    for (const query of ["docs", "renamed", "fresh", "докум"]) {
      const actual = searchBookmarks(replaced, query, 4).map(({ node, trail }) => ({
        id: node.id,
        trail,
      }));
      expect(actual).toEqual(referenceSearch(replaced, query, 4));
    }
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

  it.each([
    ["folder first", ["Frontend", "CSS", "Frontend"]],
    ["descendant first", ["CSS", "Frontend", "CSS"]],
  ])(
    "copy + paste copies a selected folder and its descendant once (%s)",
    async (_label, names) => {
      const { bookmarks, snapshot } = await setup();
      let index = await snapshot();
      const frontend = byTitle(index, "Frontend").id;
      const ids = names.map((title) => byTitle(index, title).id);
      await pasteClipboard(bookmarks, index, { mode: "copy", ids }, { parentId: "2" });
      index = await snapshot();
      const frontends = [...index.values()].filter((n) => n.title === "Frontend");
      const cssNodes = [...index.values()].filter((n) => n.title === "CSS");
      expect(frontends).toHaveLength(2);
      expect(cssNodes).toHaveLength(2);
      const copy = frontends.find((n) => n.parentId === "2");
      expect(titles(index, "2").filter((title) => title === "Frontend")).toHaveLength(1);
      expect(titles(index, "2")).not.toContain("CSS");
      expect(titles(index, copy?.id ?? "")).toEqual(titles(index, frontend));
      const nestedCss = copy?.children?.find((c) => c.title === "CSS");
      expect(titles(index, nestedCss?.id ?? "")).toEqual(["CSS Tricks", "Modern CSS"]);
    },
  );

  it.each([
    [
      "folder first",
      ["Notion", "Frontend", "CSS", "Figma", "Notion"],
      ["Notion", "Frontend", "Figma"],
    ],
    [
      "descendant first",
      ["CSS", "Frontend", "Notion", "CSS", "Figma"],
      ["Frontend", "Notion", "Figma"],
    ],
  ])(
    "cut + paste moves a selected folder and its descendant once in selection order (%s)",
    async (_label, names, expected) => {
      const { bookmarks, snapshot } = await setup();
      let index = await snapshot();
      const dev = byTitle(index, "Development").id;
      const ids = names.map((title) => byTitle(index, title).id);
      const ok = await pasteClipboard(bookmarks, index, { mode: "cut", ids }, { parentId: "2" });
      expect(ok).toBe(true);
      index = await snapshot();
      expect(titles(index, "2").slice(-3)).toEqual(expected);
      expect(titles(index, "2")).not.toContain("CSS");
      expect([...index.values()].filter((n) => n.title === "Frontend")).toHaveLength(1);
      expect([...index.values()].filter((n) => n.title === "CSS")).toHaveLength(1);
      const frontend = byTitle(index, "Frontend");
      expect(frontend.parentId).toBe("2");
      const css = byTitle(index, "CSS");
      expect(css.parentId).toBe(frontend.id);
      expect(titles(index, css.id)).toEqual(["CSS Tricks", "Modern CSS"]);
      expect(titles(index, dev)).not.toContain("Frontend");
    },
  );

  it.each([
    ["folder first", ["Frontend", "CSS", "Frontend"]],
    ["descendant first", ["CSS", "Frontend", "CSS"]],
  ])("refuses cyclic moves with a folder and its descendant (%s)", async (_label, names) => {
    const { bookmarks, snapshot } = await setup();
    const index = await snapshot();
    const ids = names.map((title) => byTitle(index, title).id);
    const css = byTitle(index, "CSS").id;
    expect(canMoveInto(index, ids, css)).toBe(false);
    expect(await pasteClipboard(bookmarks, index, { mode: "cut", ids }, { parentId: css })).toBe(
      false,
    );
    expect(titles(await snapshot(), "1")).toEqual(titles(index, "1"));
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
