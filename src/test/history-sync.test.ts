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

interface TabOptions {
  asyncPopstate?: boolean;
  priorEntries?: number;
}

/** One tab's session history: entries survive "reloads", like in a browser. */
function createTab(options: TabOptions = {}) {
  const target = new EventTarget();
  const prior = options.priorEntries ?? 0;
  const entries: { state: unknown; url: string }[] = [
    ...Array.from({ length: prior }, (_, i) => ({
      state: null,
      url: `https://prior-${i}.example/`,
    })),
    { state: null, url: "/newtab.html" },
  ];
  let at = prior;
  let backCalls = 0;
  const pendingBack: (() => void)[] = [];
  const location = {
    pathname: "/newtab.html",
    search: "",
    get hash() {
      return new URL(entries[at]?.url ?? "", "https://tab.test").hash;
    },
  };
  const stepBack = () => {
    if (at === 0) return;
    at -= 1;
    target.dispatchEvent(
      Object.assign(new Event("popstate"), { state: entries[at]?.state ?? null }),
    );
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
      backCalls += 1;
      if (options.asyncPopstate) {
        pendingBack.push(stepBack);
        return;
      }
      stepBack();
    },
  };
  vi.stubGlobal("window", {
    location,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  });
  vi.stubGlobal("history", history);
  return {
    history,
    position: () => at,
    length: () => entries.length,
    backCalls: () => backCalls,
    pendingCount: () => pendingBack.length,
    flushAll: () => {
      while (pendingBack.length > 0) pendingBack.shift()?.();
    },
    dropPending: () => {
      pendingBack.length = 0;
    },
    dispatchPopState: (state: unknown) => {
      target.dispatchEvent(Object.assign(new Event("popstate"), { state }));
    },
  };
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

describe("async popstate and invalid popstate guards", () => {
  it("guards rapid repeated goUp() at depth 1 so history.back() runs once and never exits New Tab", () => {
    tab = createTab({ asyncPopstate: true, priorEntries: 1 });
    loadPage();
    open("a");
    expect(tab.position()).toBe(2);

    useBookmarksStore.getState().goUp();
    useBookmarksStore.getState().goUp();
    expect(tab.backCalls()).toBe(1);
    expect(tab.pendingCount()).toBe(1);

    tab.flushAll();
    expect(path()).toEqual(["bar"]);
    expect(tab.position()).toBe(1);
    expect(tab.history.state).toEqual({
      tesseraPath: ["bar"],
      tesseraIndex: 0,
      tesseraTrail: [["bar"]],
    });
  });

  it("handles multi-level rapid goUp() and breadcrumb clicks cleanly without stepping past 0 or wedging", () => {
    tab = createTab({ asyncPopstate: true, priorEntries: 1 });
    loadPage();
    open("a");
    open("b");
    expect(tab.position()).toBe(3);

    // Rapid goUp + breadcrumb click for the same parent while back is in flight.
    useBookmarksStore.getState().goUp();
    useBookmarksStore.getState().goTo("a");
    expect(tab.backCalls()).toBe(1);
    tab.flushAll();
    expect(path()).toEqual(["bar", "a"]);
    expect(tab.position()).toBe(2);

    // Rapid double breadcrumb click / goUp from depth 1 to root.
    useBookmarksStore.getState().goTo("bar");
    useBookmarksStore.getState().goUp();
    expect(tab.backCalls()).toBe(2);
    tab.flushAll();
    expect(path()).toEqual(["bar"]);
    expect(tab.position()).toBe(1);

    // Already at root: goUp() is a no-op and never steps into prior browser history.
    expect(useBookmarksStore.getState().goUp()).toBe(false);
    expect(tab.backCalls()).toBe(2);
    expect(tab.position()).toBe(1);

    // Subsequent forward + back navigation still works.
    open("a");
    expect(path()).toEqual(["bar", "a"]);
    expect(tab.position()).toBe(2);
    useBookmarksStore.getState().goUp();
    expect(tab.backCalls()).toBe(3);
    tab.flushAll();
    expect(path()).toEqual(["bar"]);
    expect(tab.position()).toBe(1);
  });

  it("does not wedge permanently if history.back() never produces a matching popstate", () => {
    tab = createTab({ asyncPopstate: true, priorEntries: 1 });
    loadPage();
    open("a");

    // 1. Cleared by a forward navigation when the pending back never fires.
    useBookmarksStore.getState().goUp();
    expect(tab.backCalls()).toBe(1);
    tab.dropPending();
    // Guard is active while waiting, so a duplicate goUp() is suppressed.
    useBookmarksStore.getState().goUp();
    expect(tab.backCalls()).toBe(1);

    open("b");
    expect(path()).toEqual(["bar", "a", "b"]);
    expect(tab.position()).toBe(3);
    useBookmarksStore.getState().goUp();
    expect(tab.backCalls()).toBe(2);
    tab.flushAll();
    expect(path()).toEqual(["bar", "a"]);
    expect(tab.position()).toBe(2);

    // 2. Cleared by a non-Tessera popstate when the pending back never matches.
    useBookmarksStore.getState().goUp();
    expect(tab.backCalls()).toBe(3);
    tab.dropPending();
    useBookmarksStore.getState().goUp();
    expect(tab.backCalls()).toBe(3);

    tab.dispatchPopState(null);
    useBookmarksStore.getState().goUp();
    expect(tab.backCalls()).toBe(4);
    tab.flushAll();
    expect(path()).toEqual(["bar"]);
    expect(tab.position()).toBe(1);

    // 3. Cleared across detach/re-attach.
    open("a");
    useBookmarksStore.getState().goUp();
    expect(tab.backCalls()).toBe(5);
    tab.dropPending();
    stop();
    stop = startHistorySync();
    useBookmarksStore.getState().goUp();
    expect(tab.backCalls()).toBe(6);
    tab.flushAll();
    expect(path()).toEqual(["bar"]);
    expect(tab.position()).toBe(1);
  });

  it("ignores popstate while loaded is false without mutating path or history", () => {
    stop();
    useBookmarksStore.setState({
      loaded: false,
      tree: TREE,
      index: indexTree(TREE),
      path: [],
    });
    stop = startHistorySync();

    tab.dispatchPopState({
      tesseraPath: ["bar", "a"],
      tesseraIndex: 2,
      tesseraTrail: [["bar"], ["bar", "a"], ["bar", "a", "b"]],
    });

    expect(path()).toEqual([]);
    expect(tab.history.state).toBeNull();
  });

  it("leaves position and stack untouched when popstate has a non-existent folder path", () => {
    loadPage();
    open("a");
    expect(tab.position()).toBe(1);

    tab.dispatchPopState({
      tesseraPath: ["gone"],
      tesseraIndex: 4,
      tesseraTrail: [["gone"], ["gone"], ["gone"], ["gone"], ["gone"]],
    });

    // Store path stays intact, and both forward push and goUp still use position 1 / stack[0].
    expect(path()).toEqual(["bar", "a"]);
    open("b");
    expect(tab.history.state).toEqual({
      tesseraPath: ["bar", "a", "b"],
      tesseraIndex: 2,
      tesseraTrail: [["bar"], ["bar", "a"], ["bar", "a", "b"]],
    });

    useBookmarksStore.getState().goUp();
    expect(path()).toEqual(["bar", "a"]);
    useBookmarksStore.getState().goUp();
    expect(path()).toEqual(["bar"]);
    expect(tab.position()).toBe(0);
  });
});
