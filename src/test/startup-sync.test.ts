import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  retryBookmarksSync,
  startBookmarksSync,
  useBookmarksStore,
} from "#app/newtab/state/bookmarks-store";
import { retryConfigSync, startConfigSync, useConfigStore } from "#app/newtab/state/config-store";
import { getPlatform } from "#app/platform/index";
import type { BookmarkNode } from "#app/platform/types";
import { DEFAULT_CONFIG, TesseraConfigSchema } from "#app/shared/config";

const TREE_A: BookmarkNode[] = [
  {
    id: "0",
    title: "",
    children: [{ id: "1", parentId: "0", title: "Bar A", children: [] }],
  },
];

const TREE_B: BookmarkNode[] = [
  {
    id: "0",
    title: "",
    children: [{ id: "2", parentId: "0", title: "Bar B", children: [] }],
  },
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

beforeAll(() => {
  const target = new EventTarget();
  vi.stubGlobal("window", {
    location: { search: "?mock=1", hash: "" },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.restoreAllMocks();
  useConfigStore.setState({ config: DEFAULT_CONFIG, loaded: false, error: false });
  useBookmarksStore.setState({
    tree: [],
    index: new Map(),
    loaded: false,
    error: false,
    path: [],
  });
});

describe("config startup sync failures", () => {
  it("ignores a read failure that arrives after unsubscribe", async () => {
    const { storage } = getPlatform();
    const read = deferred<unknown>();
    const get = vi.spyOn(storage, "get").mockReturnValue(read.promise);
    const stop = startConfigSync();
    expect(get).toHaveBeenCalledTimes(1);

    stop();
    read.reject(new Error("storage read failed"));
    await flush();

    expect(useConfigStore.getState()).toMatchObject({ loaded: false, error: false });
  });

  it("surfaces a startup failure without writing defaults, then retries the read", async () => {
    const { storage } = getPlatform();
    const stored = TesseraConfigSchema.parse({ icons: { fetchMissingOnline: false } });
    vi.spyOn(storage, "get")
      .mockRejectedValueOnce(new Error("storage read failed"))
      .mockResolvedValueOnce(stored);
    const set = vi.spyOn(storage, "set").mockResolvedValue(undefined);
    const stop = startConfigSync();

    await vi.waitFor(() => expect(useConfigStore.getState().error).toBe(true));
    expect(useConfigStore.getState().loaded).toBe(false);
    expect(set).not.toHaveBeenCalled();

    retryConfigSync();
    await vi.waitFor(() => expect(useConfigStore.getState().loaded).toBe(true));
    expect(useConfigStore.getState()).toMatchObject({
      error: false,
      config: stored,
    });
    expect(useConfigStore.getState().config.icons.fetchMissingOnline).toBe(false);
    expect(set).not.toHaveBeenCalled();
    stop();
  });

  it("preserves the last good snapshot when a later read fails", async () => {
    const { storage } = getPlatform();
    const first = TesseraConfigSchema.parse({ layout: { maxColumns: 5 } });
    const second = TesseraConfigSchema.parse({ layout: { maxColumns: 7 } });
    vi.spyOn(storage, "get")
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(new Error("storage read failed"))
      .mockResolvedValueOnce(second);
    const stop = startConfigSync();
    await vi.waitFor(() => expect(useConfigStore.getState().loaded).toBe(true));

    retryConfigSync();
    await vi.waitFor(() => expect(useConfigStore.getState().error).toBe(true));
    expect(useConfigStore.getState().loaded).toBe(true);
    expect(useConfigStore.getState().config).toEqual(first);

    retryConfigSync();
    await vi.waitFor(() => expect(useConfigStore.getState().config).toEqual(second));
    expect(useConfigStore.getState()).toMatchObject({ loaded: true, error: false });
    stop();
  });
});

describe("bookmarks startup sync failures", () => {
  it("ignores a tree read failure that arrives after unsubscribe", async () => {
    const { bookmarks } = getPlatform();
    const read = deferred<BookmarkNode[]>();
    const getTree = vi.spyOn(bookmarks, "getTree").mockReturnValue(read.promise);
    const stop = startBookmarksSync();
    expect(getTree).toHaveBeenCalledTimes(1);

    stop();
    read.reject(new Error("bookmarks read failed"));
    await flush();

    expect(useBookmarksStore.getState()).toMatchObject({ loaded: false, error: false });
  });

  it("coalesces bookmark events during a failed getTree into one sequential retry", async () => {
    const { bookmarks } = getPlatform();
    let notify = () => {};
    const originalSubscribe = bookmarks.subscribe.bind(bookmarks);
    vi.spyOn(bookmarks, "subscribe").mockImplementation((listener) => {
      notify = listener;
      return originalSubscribe(listener);
    });

    const first = deferred<BookmarkNode[]>();
    const second = deferred<BookmarkNode[]>();
    let calls = 0;
    let active = 0;
    let maxActive = 0;
    const getTree = vi.spyOn(bookmarks, "getTree").mockImplementation(() => {
      const current = ++calls;
      active += 1;
      maxActive = Math.max(maxActive, active);
      const result = current === 1 ? first.promise : second.promise;
      return result.then(
        (tree) => {
          active -= 1;
          return tree;
        },
        (error) => {
          active -= 1;
          throw error;
        },
      );
    });

    const stop = startBookmarksSync();
    expect(getTree).toHaveBeenCalledTimes(1);

    // Three bookmark events arrive while the first (failing) read is in flight.
    notify();
    notify();
    notify();
    expect(getTree).toHaveBeenCalledTimes(1);

    first.reject(new Error("bookmarks read failed"));
    await vi.waitFor(() => expect(calls).toBe(2));
    expect(useBookmarksStore.getState().error).toBe(true);
    expect(maxActive).toBe(1);

    second.resolve(TREE_A);
    await vi.waitFor(() => expect(useBookmarksStore.getState().loaded).toBe(true));
    expect(useBookmarksStore.getState()).toMatchObject({ error: false, tree: TREE_A });
    expect(getTree).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);
    stop();
  });

  it("keeps the last good tree on a later failure and reloads on retry", async () => {
    const { bookmarks } = getPlatform();
    let notify = () => {};
    const originalSubscribe = bookmarks.subscribe.bind(bookmarks);
    vi.spyOn(bookmarks, "subscribe").mockImplementation((listener) => {
      notify = listener;
      return originalSubscribe(listener);
    });
    vi.spyOn(bookmarks, "getTree")
      .mockResolvedValueOnce(TREE_A)
      .mockRejectedValueOnce(new Error("bookmarks read failed"))
      .mockResolvedValueOnce(TREE_B);

    const stop = startBookmarksSync();
    await vi.waitFor(() => expect(useBookmarksStore.getState().loaded).toBe(true));
    expect(useBookmarksStore.getState().tree).toEqual(TREE_A);

    notify();
    await vi.waitFor(() => expect(useBookmarksStore.getState().error).toBe(true));
    expect(useBookmarksStore.getState().loaded).toBe(true);
    expect(useBookmarksStore.getState().tree).toEqual(TREE_A);

    retryBookmarksSync();
    await vi.waitFor(() => expect(useBookmarksStore.getState().tree).toEqual(TREE_B));
    expect(useBookmarksStore.getState()).toMatchObject({ loaded: true, error: false });
    stop();
  });
});
