import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collectUrls } from "#app/newtab/actions";
import { buildMenu, type MenuEntry, type MenuItem, shortcutLabel } from "#app/newtab/menus";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import { getPlatform } from "#app/platform/index";
import type { BookmarkNode } from "#app/platform/types";
import { createTranslator } from "#app/shared/i18n";
import { indexTree } from "#app/shared/tree";

const en = createTranslator("en");

const menuItem = (entries: MenuEntry[], id: string): MenuItem => {
  const found = entries.find(
    (entry): entry is MenuItem => entry.type === "item" && entry.id === id,
  );
  if (!found) throw new Error(`no menu item ${id}`);
  return found;
};

const bookmark = (id: string, parentId: string, index: number, title: string, url: string) =>
  ({ id, parentId, index, title, url }) satisfies BookmarkNode;

function mixedIndex(nestedCount: number) {
  const nested = Array.from({ length: nestedCount }, (_, i) =>
    bookmark(`nested-${i + 1}`, "folder", i, `Nested ${i + 1}`, `https://nested.example/${i + 1}`),
  );
  const folder: BookmarkNode = {
    id: "folder",
    parentId: "root",
    index: 0,
    title: "Nested",
    children: nested,
  };
  const individual = bookmark("individual", "root", 1, "Individual", "https://individual.example");
  return indexTree([{ id: "root", title: "", children: [folder, individual] }]);
}

beforeEach(() => {
  useUiStore.setState({ menu: null, dialog: null, selection: { ids: [] }, clipboard: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("context menu shortcuts", () => {
  it("uses ⌘ glyphs on macOS and Ctrl elsewhere", () => {
    expect(
      ["cut", "copy", "paste", "delete"].map((id) => shortcutLabel(id as "cut", true)),
    ).toEqual(["⌘X", "⌘C", "⌘V", "⌫"]);
    expect(shortcutLabel("copy", false)).toBe("Ctrl+C");
    expect(shortcutLabel("delete", false)).toBe("Del");
  });
});

describe("collecting URLs from a selection", () => {
  it("visits each bookmark node once and keeps distinct bookmarks with the same URL", () => {
    useBookmarksStore.setState({
      index: indexTree([
        {
          id: "root",
          title: "",
          children: [
            {
              id: "folder",
              parentId: "root",
              index: 0,
              title: "Folder",
              children: [
                bookmark("a", "folder", 0, "A", "https://shared.example"),
                {
                  id: "sub",
                  parentId: "folder",
                  index: 1,
                  title: "Sub",
                  children: [bookmark("b", "sub", 0, "B", "https://nested.example")],
                },
              ],
            },
            bookmark("c", "root", 1, "C", "https://shared.example"),
          ],
        },
      ]),
    });

    const expected = ["https://shared.example", "https://nested.example", "https://shared.example"];
    expect(collectUrls(["folder", "a", "c"])).toEqual(expected);
    expect(collectUrls(["a", "folder", "c"])).toEqual(expected);
    expect(collectUrls(["folder", "sub"])).toEqual([
      "https://shared.example",
      "https://nested.example",
    ]);
  });
});

describe("opening a mixed selection from folder and bookmark menus", () => {
  it("asks for confirmation for 15 nested bookmarks plus 1 individual bookmark from both menus", () => {
    useBookmarksStore.setState({ index: mixedIndex(15) });
    const expected = [
      ...Array.from({ length: 15 }, (_, i) => `https://nested.example/${i + 1}`),
      "https://individual.example",
    ];
    const ids = ["folder", "individual"];

    const folderMenu = buildMenu({ kind: "folder", x: 0, y: 0, ids, targetId: "folder" }, en);
    expect(menuItem(folderMenu, "open-all").label).toBe("Open all bookmarks (16)");
    menuItem(folderMenu, "open-all").run();
    const folderDialog = useUiStore.getState().dialog;
    expect(folderDialog).toMatchObject({ kind: "open-many", target: "tab", urls: expected });

    menuItem(folderMenu, "open-all-window").run();
    expect(useUiStore.getState().dialog).toMatchObject({
      kind: "open-many",
      target: "window",
      urls: expected,
    });

    useUiStore.setState({ dialog: null });
    const bookmarkMenu = buildMenu(
      { kind: "bookmark", x: 0, y: 0, ids, targetId: "individual" },
      en,
    );
    menuItem(bookmarkMenu, "open-tab").run();
    const bookmarkDialog = useUiStore.getState().dialog;
    expect(bookmarkDialog).toMatchObject({ kind: "open-many", target: "tab", urls: expected });
    expect((bookmarkDialog as { urls: string[] }).urls).toEqual(
      (folderDialog as { urls: string[] }).urls,
    );
  });

  it("opens 15 pages total from either menu without asking", () => {
    useBookmarksStore.setState({ index: mixedIndex(14) });
    const opened = vi.spyOn(getPlatform().tabs, "openMany").mockResolvedValue(0);
    const expected = [
      ...Array.from({ length: 14 }, (_, i) => `https://nested.example/${i + 1}`),
      "https://individual.example",
    ];
    const ids = ["folder", "individual"];

    const folderMenu = buildMenu({ kind: "folder", x: 0, y: 0, ids, targetId: "folder" }, en);
    expect(menuItem(folderMenu, "open-all").label).toBe("Open all bookmarks (15)");
    menuItem(folderMenu, "open-all").run();
    expect(opened).toHaveBeenLastCalledWith(expected, "tab");
    expect(useUiStore.getState().dialog).toBeNull();

    const bookmarkMenu = buildMenu(
      { kind: "bookmark", x: 0, y: 0, ids, targetId: "individual" },
      en,
    );
    menuItem(bookmarkMenu, "open-tab").run();
    expect(opened).toHaveBeenLastCalledWith(expected, "tab");
    expect(useUiStore.getState().dialog).toBeNull();
  });
});
