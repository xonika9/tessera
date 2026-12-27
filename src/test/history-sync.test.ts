import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { startHistorySync } from "#app/newtab/state/history-sync";
import type { BookmarkNode } from "#app/platform/types";
import { indexTree } from "#app/shared/tree";

const folder = (id: string, parentId: string, children: BookmarkNode[] = []): BookmarkNode => ({
  id,
  parentId,
  title: id,
  children,
});
const TREE: BookmarkNode[] = [
  {
    id: "0",
    title: "",
    children: [folder("bar", "0", [folder("a", "bar", [folder("b", "a")])]), folder("other", "0")],
  },
];

/** One tab's session history: entries survive "reloads", like in a browser. */
function createTab() {
  const target = new EventTarget();
  const entries: { state: unknown; url: string }[] = [{ state: null, url: "/newtab.html" }];
  let at = 0;
  const location = {
    pathname: "/newtab.html",
    search: "",
    get hash() {
      return new URL(entries[at]?.url ?? "", "https://tab.test").hash;
    },
  };
  const history = {
    get state() {
      return entries[at]?.state ?? null;
    },
    pushState(state: unknown, _title: string, url: string) {
      entries.splice(at + 1);
      entries.push({ state: structuredClone(state), url });
      at += 1;
    },
    replaceState(state: unknown, _title: string, url: string) {
      entries[at] = { state: structuredClone(state), url };
    },
    back() {
      if (at === 0) return;
      at -= 1;
      target.dispatchEvent(Object.assign(new Event("popstate"), { state: this.state }));
    },
  };
  vi.stubGlobal("window", {
    location,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  });
  vi.stubGlobal("history", history);
  return { history, position: () => at, length: () => entries.length };
}

let stop = () => {};
const path = () => useBookmarksStore.getState().path;
const open = (id: string) => useBookmarksStore.getState().openFolder(id);

/** Loads the page the way `startBookmarksSync` does: hash folder first, else the first root. */
function loadPage(hashPath?: string[]) {
  stop();
  useBookmarksStore.setState({ loaded: false, path: [], index: new Map(), tree: [] });
  stop = startHistorySync();
  useBookmarksStore.setState({
    loaded: true,
    tree: TREE,
    index: indexTree(TREE),
    path: hashPath ?? ["bar"],
  });
}

let tab: ReturnType<typeof createTab>;

beforeEach(() => {
  tab = createTab();
});

afterEach(() => {
  stop();
  stop = () => {};
  useBookmarksStore.setState({ loaded: false, path: [], index: new Map(), tree: [] });
  vi.unstubAllGlobals();
});

describe("history sync across page loads", () => {
  it("opens the clicked folder after a reload and Back", () => {
    loadPage();
    open("a");
    open("b");
    expect(tab.position()).toBe(2);

    loadPage(["bar", "a", "b"]);
    tab.history.back();
    expect(path()).toEqual(["bar", "a"]);
    open("b");
    expect(path()).toEqual(["bar", "a", "b"]);
    expect(tab.position()).toBe(2);
    expect(tab.length()).toBe(3);

    useBookmarksStore.getState().goUp();
    expect(path()).toEqual(["bar", "a"]);
    expect(tab.position()).toBe(1);
  });

  it("steps back cleanly when going up right after reloading in a subfolder", () => {
    loadPage();
    open("a");
    open("b");
    expect(tab.position()).toBe(2);
    expect(tab.length()).toBe(3);

    loadPage(["bar", "a", "b"]);
    useBookmarksStore.getState().goUp();
    expect(path()).toEqual(["bar", "a"]);
    expect(tab.position()).toBe(1);
    expect(tab.length()).toBe(3);

    useBookmarksStore.getState().goUp();
    expect(path()).toEqual(["bar"]);
    expect(tab.position()).toBe(0);
    expect(tab.length()).toBe(3);
  });

  it("restores a root folder other than the first, without a new history step", () => {
    loadPage();
    useBookmarksStore.getState().openRoot("other");
    expect(tab.position()).toBe(1);

    loadPage();
    expect(path()).toEqual(["other"]);
    expect(tab.length()).toBe(2);
    tab.history.back();
    expect(path()).toEqual(["bar"]);
  });

  it("ignores a saved entry it cannot use", () => {
    for (const state of [
      { tesseraPath: ["gone"], tesseraIndex: -1 },
      { tesseraPath: [1], tesseraIndex: "2" },
      "text",
    ]) {
      tab.history.replaceState(state, "", "/newtab.html");
      loadPage();
      expect(path()).toEqual(["bar"]);
      expect(tab.history.state).toEqual({
        tesseraPath: ["bar"],
        tesseraIndex: 0,
        tesseraTrail: [["bar"]],
      });
    }
  });
});
