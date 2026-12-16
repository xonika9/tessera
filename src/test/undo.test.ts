import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  collectUrls,
  cutOrCopy,
  deleteNodes,
  dropNodes,
  moveNodes,
  OPEN_CONFIRM_THRESHOLD,
  openUrlsConfirmed,
  paste,
  recordEdit,
  undoLast,
} from "#app/newtab/actions";
import {
  changedPositions,
  restoreDeleted,
  restorePositions,
  snapshotDeleted,
  snapshotPositions,
} from "#app/newtab/state/bookmark-history";
import { startBookmarksSync, useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { dismissToast, useToastStore } from "#app/newtab/state/toast-store";
import { type MenuState, useUiStore } from "#app/newtab/state/ui-store";
import { clearUndo, pushUndo, undoDepth } from "#app/newtab/state/undo-stack";
import { getPlatform } from "#app/platform/index";
import { createMockPlatform } from "#app/platform/mock";
import { DEFAULT_CONFIG } from "#app/shared/config";
import { describeSaveError } from "#app/shared/errors";
import { createTranslator } from "#app/shared/i18n";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { indexTree, type NodeIndex } from "#app/shared/tree";

const en = createTranslator("en");

const byTitle = (index: NodeIndex, title: string) => {
  const node = [...index.values()].find((n) => n.title === title);
  if (!node) throw new Error(`no node ${title}`);
  return node;
};
const titles = (index: NodeIndex, id: string) =>
  (index.get(id)?.children ?? []).map((c) => c.title);

describe("bookmark history (delete / move snapshots)", () => {
  async function setup() {
    const { bookmarks } = createMockPlatform();
    const snapshot = async () => indexTree(await bookmarks.getTree());
    return { bookmarks, snapshot };
  }

  it("restores a deleted folder with its whole subtree at the old position", async () => {
    const { bookmarks, snapshot } = await setup();
    let index = await snapshot();
    const dev = byTitle(index, "Development");
    const barBefore = titles(index, "1");
    const items = snapshotDeleted(index, [dev.id]);
    await bookmarks.removeTree(dev.id);
    index = await snapshot();
    expect(titles(index, "1")).not.toContain("Development");

    const created = new Map<string, string>();
    await restoreDeleted(bookmarks, items, (oldId, newId) => created.set(oldId, newId));
    index = await snapshot();
    expect(titles(index, "1")).toEqual(barBefore);
    const restored = byTitle(index, "Development");
    expect(restored.id).not.toBe(dev.id);
    expect(created.get(dev.id)).toBe(restored.id);
    const css = byTitle(index, "CSS");
    expect(titles(index, css.id)).toEqual(["CSS Tricks", "Modern CSS"]);
    expect(index.get(byTitle(index, "Vite").id)?.url).toBe("https://vite.dev");
  });

  it("restores several deleted siblings in their original order", async () => {
    const { bookmarks, snapshot } = await setup();
    let index = await snapshot();
    const before = titles(index, "1");
    const ids = ["GitHub", "MDN Web Docs", "Figma", "Notion"].map((t) => byTitle(index, t).id);
    const items = snapshotDeleted(index, ids);
    for (const id of ids) await bookmarks.removeTree(id);
    await restoreDeleted(bookmarks, items);
    index = await snapshot();
    expect(titles(index, "1")).toEqual(before);
  });

  it("ignores nodes that are inside another deleted node", async () => {
    const { snapshot } = await setup();
    const index = await snapshot();
    const items = snapshotDeleted(index, [
      byTitle(index, "Development").id,
      byTitle(index, "Vite").id,
    ]);
    expect(items.map((i) => i.node.title)).toEqual(["Development"]);
  });

  it("snapshots a folder, its descendant, and duplicates once in selection order", async () => {
    const { snapshot } = await setup();
    const index = await snapshot();
    const notion = byTitle(index, "Notion").id;
    const dev = byTitle(index, "Development").id;
    const vite = byTitle(index, "Vite").id;
    const positions = snapshotPositions(index, [notion, dev, vite, dev, notion]);
    expect(positions.map((item) => item.id)).toEqual([notion, dev]);
    const deleted = snapshotDeleted(index, [notion, dev, vite, dev, notion]);
    expect(deleted.map((item) => item.node.id)).toEqual([notion, dev]);
  });

  it("falls back to the first top-level folder when the old parent is gone", async () => {
    const { bookmarks, snapshot } = await setup();
    let index = await snapshot();
    const items = snapshotDeleted(index, [byTitle(index, "Bank").id]);
    await bookmarks.removeTree(byTitle(index, "Personal").id);
    await restoreDeleted(bookmarks, items);
    index = await snapshot();
    expect(titles(index, "1")).toContain("Bank");
  });

  it("moves nodes back after a drop into a folder", async () => {
    const { bookmarks, snapshot } = await setup();
    let index = await snapshot();
    const before = titles(index, "1");
    const ids = ["Wikipedia", "Hacker News", "Linear"].map((t) => byTitle(index, t).id);
    const reading = byTitle(index, "Reading list").id;
    const positions = snapshotPositions(index, ids);
    for (const id of ids) await bookmarks.move(id, { parentId: reading });
    index = await snapshot();
    expect(changedPositions(index, positions)).toHaveLength(3);

    await restorePositions(bookmarks, positions);
    index = await snapshot();
    expect(titles(index, "1")).toEqual(before);
    expect(titles(index, reading)).toEqual(["Smashing Magazine", "A List Apart", "Lobsters"]);
  });

  it("restores the exact order after a reorder inside one folder", async () => {
    const { bookmarks, snapshot } = await setup();
    let index = await snapshot();
    const before = titles(index, "1");
    // Neighbouring and separated nodes moved together to the very front.
    const ids = ["MDN Web Docs", "Development", "Figma"].map((t) => byTitle(index, t).id);
    const positions = snapshotPositions(index, ids);
    for (const [at, id] of ids.entries()) await bookmarks.move(id, { parentId: "1", index: at });
    index = await snapshot();
    expect(titles(index, "1").slice(0, 3)).toEqual(["MDN Web Docs", "Development", "Figma"]);

    await restorePositions(bookmarks, positions);
    expect(titles(await snapshot(), "1")).toEqual(before);
  });

  it("restores order when moved nodes end up before their old neighbours", async () => {
    const { bookmarks, snapshot } = await setup();
    let index = await snapshot();
    const before = titles(index, "1");
    const ids = ["Hacker News", "Reading list"].map((t) => byTitle(index, t).id);
    const positions = snapshotPositions(index, ids);
    await bookmarks.move(ids[1] as string, { parentId: "1", index: 0 });
    await bookmarks.move(ids[0] as string, { parentId: "1", index: 0 });
    await restorePositions(bookmarks, positions);
    index = await snapshot();
    expect(titles(index, "1")).toEqual(before);
  });
});

describe("undo stack", () => {
  it("is last-in first-out and keeps only the most recent entries", () => {
    clearUndo();
    for (let i = 0; i < 25; i++) pushUndo({ run: async () => undefined });
    expect(undoDepth()).toBe(20);
    clearUndo();
    expect(undoDepth()).toBe(0);
  });
});

describe("actions with undo and toast", () => {
  const bookmarks = () => getPlatform().bookmarks;
  const fresh = async () => indexTree(await bookmarks().getTree());
  const toast = () => useToastStore.getState().toast;
  const iconBytes = async (id: string) => {
    const blob = await getKeyValueStore().get<Blob>(`${KV_KEYS.iconPrefix}${id}`);
    return blob
      ? { type: blob.type, bytes: [...new Uint8Array(await blob.arrayBuffer())] }
      : undefined;
  };
  let stopSync: () => void;

  /** Waits until the page store has caught up with the (mock) bookmark tree. */
  const synced = async () => {
    const signature = (index: NodeIndex) =>
      [...index.values()].map((n) => `${n.id}:${n.parentId}:${n.index}:${n.title}`).join("|");
    const expected = signature(await fresh());
    await vi.waitFor(() => expect(signature(useBookmarksStore.getState().index)).toBe(expected));
  };

  const memoryStorage = () => {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
    };
  };

  const setFolders = (dockFolderId: string, popupFolderId: string = dockFolderId) =>
    useConfigStore.getState().patchConfig((config) => ({
      ...config,
      dock: { ...config.dock, folderId: dockFolderId },
      popup: { folderId: popupFolderId },
    }));

  beforeAll(async () => {
    stopSync = startBookmarksSync();
    await vi.waitFor(() => expect(useBookmarksStore.getState().loaded).toBe(true));
    return () => stopSync();
  });

  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    useConfigStore.setState({ config: DEFAULT_CONFIG });
  });

  afterEach(async () => {
    clearUndo();
    dismissToast();
    useUiStore.setState({ dialog: null, clipboard: null });
    vi.restoreAllMocks();
    useConfigStore.setState({ config: DEFAULT_CONFIG });
    vi.unstubAllGlobals();
    await getKeyValueStore().deleteByPrefix(KV_KEYS.iconPrefix);
  });

  const quietWarnings = () => vi.spyOn(console, "warn").mockImplementation(() => undefined);

  /** Rejects the nth `move` call; earlier moves run against the mock tree as usual. */
  const failMoveAt = (n: number) => {
    const adapter = bookmarks();
    const original = adapter.move;
    let calls = 0;
    return vi.spyOn(adapter, "move").mockImplementation(async (id, destination) => {
      calls += 1;
      if (calls === n) throw new Error("move rejected");
      return original.call(adapter, id, destination);
    });
  };

  /** Runs an action and fails if it leaves an unhandled promise rejection behind. */
  const noUnhandled = async (run: () => Promise<unknown>) => {
    const rejected: unknown[] = [];
    const onRejection = (reason: unknown) => rejected.push(reason);
    process.on("unhandledRejection", onRejection);
    try {
      await run();
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      process.off("unhandledRejection", onRejection);
    }
    expect(rejected).toEqual([]);
  };

  it("delete shows an Undo toast and undo recreates the folder with its custom icon", async () => {
    await synced();
    const index = await fresh();
    const dev = byTitle(index, "Development");
    const react = byTitle(index, "React");
    const barBefore = titles(index, "1");
    await getKeyValueStore().set(`${KV_KEYS.iconPrefix}${react.id}`, new Blob(["icon"]));

    await deleteNodes([dev.id]);
    expect(toast()?.message).toBe("Deleted: Development");
    expect(toast()?.action?.label).toBe("Undo");
    expect(undoDepth()).toBe(1);
    await vi.waitFor(async () =>
      expect(await getKeyValueStore().get(`${KV_KEYS.iconPrefix}${react.id}`)).toBeUndefined(),
    );
    expect(titles(await fresh(), "1")).not.toContain("Development");

    expect(await undoLast()).toBe(true);
    const after = await fresh();
    expect(titles(after, "1")).toEqual(barBefore);
    const newReact = byTitle(after, "React");
    expect(newReact.id).not.toBe(react.id);
    expect(await getKeyValueStore().get(`${KV_KEYS.iconPrefix}${newReact.id}`)).toBeInstanceOf(
      Blob,
    );
    expect(toast()?.message).toBe("Undone");
    expect(toast()?.action).toBeUndefined();
    expect(await undoLast()).toBe(false);
  });

  it("undo of a folder delete rebinds dock, popup, and pending edits to restored ids", async () => {
    await synced();
    const index = await fresh();
    const dev = byTitle(index, "Development");
    const react = byTitle(index, "React");
    const siblingTitles = titles(index, dev.id);
    const viteUrl = byTitle(index, "Vite").url;
    const cssUrl = byTitle(index, "CSS Tricks").url;
    await bookmarks().update(react.id, { title: "React 19", url: "https://react.dev/v19" });
    recordEdit(react.id, { title: react.title, url: react.url }, "React 19");
    await synced();
    await setFolders(dev.id);

    await deleteNodes([dev.id]);
    expect(await undoLast()).toBe(true);
    await synced();
    const restoredIndex = await fresh();
    const newDev = byTitle(restoredIndex, "Development");
    expect(newDev.id).not.toBe(dev.id);
    expect(useConfigStore.getState().config.dock.folderId).toBe(newDev.id);
    expect(useConfigStore.getState().config.popup.folderId).toBe(newDev.id);
    const restoredReact = byTitle(restoredIndex, "React 19");
    expect(restoredReact.id).not.toBe(react.id);
    expect(restoredReact.title).toBe("React 19");
    expect(restoredReact.url).toBe("https://react.dev/v19");

    expect(await undoLast()).toBe(true);
    const after = await fresh();
    const editedReact = byTitle(after, "React");
    expect(editedReact.id).toBe(restoredReact.id);
    expect(editedReact.title).toBe("React");
    expect(editedReact.url).toBe("https://react.dev");
    expect(titles(after, newDev.id)).toEqual(siblingTitles);
    expect(byTitle(after, "Vite").url).toBe(viteUrl);
    expect(byTitle(after, "CSS Tricks").url).toBe(cssUrl);
    expect(useConfigStore.getState().config.dock.folderId).toBe(newDev.id);
    expect(useConfigStore.getState().config.popup.folderId).toBe(newDev.id);
  });

  it("undo keeps a dock folder the user switched to before undoing", async () => {
    await synced();
    const index = await fresh();
    const dev = byTitle(index, "Development");
    const react = byTitle(index, "React");
    const news = byTitle(index, "News");
    const newsTitles = titles(index, news.id);
    await bookmarks().update(react.id, { title: "React 19", url: "https://react.dev/v19" });
    recordEdit(react.id, { title: react.title, url: react.url }, "React 19");
    await synced();
    await setFolders(dev.id);

    await deleteNodes([dev.id]);
    await setFolders(news.id, dev.id);
    expect(await undoLast()).toBe(true);
    await synced();
    const newDev = byTitle(await fresh(), "Development");
    expect(useConfigStore.getState().config.dock.folderId).toBe(news.id);
    expect(useConfigStore.getState().config.popup.folderId).toBe(newDev.id);

    expect(await undoLast()).toBe(true);
    const after = await fresh();
    const restoredReact = byTitle(after, "React");
    expect(restoredReact.title).toBe("React");
    expect(restoredReact.url).toBe("https://react.dev");
    expect(titles(after, news.id)).toEqual(newsTitles);
    expect(useConfigStore.getState().config.dock.folderId).toBe(news.id);
  });

  it("rebinds dock, popup, and pending edits across two delete/undo cycles", async () => {
    await synced();
    const index = await fresh();
    const dev = byTitle(index, "Development");
    const react = byTitle(index, "React");
    const siblingTitles = titles(index, dev.id);
    await bookmarks().update(react.id, { title: "React 19", url: "https://react.dev/v19" });
    recordEdit(react.id, { title: react.title, url: react.url }, "React 19");
    await synced();
    await setFolders(dev.id);

    await deleteNodes([dev.id]);
    expect(await undoLast()).toBe(true);
    await synced();
    const firstDev = byTitle(await fresh(), "Development");
    expect(firstDev.id).not.toBe(dev.id);
    expect(useConfigStore.getState().config.dock.folderId).toBe(firstDev.id);
    expect(useConfigStore.getState().config.popup.folderId).toBe(firstDev.id);

    await deleteNodes([firstDev.id]);
    expect(await undoLast()).toBe(true);
    await synced();
    const secondIndex = await fresh();
    const secondDev = byTitle(secondIndex, "Development");
    expect(secondDev.id).not.toBe(dev.id);
    expect(secondDev.id).not.toBe(firstDev.id);
    expect(useConfigStore.getState().config.dock.folderId).toBe(secondDev.id);
    expect(useConfigStore.getState().config.popup.folderId).toBe(secondDev.id);
    const restoredReact = byTitle(secondIndex, "React 19");
    expect(restoredReact.title).toBe("React 19");
    expect(restoredReact.url).toBe("https://react.dev/v19");

    expect(await undoLast()).toBe(true);
    const after = await fresh();
    const editedReact = byTitle(after, "React");
    expect(editedReact.id).toBe(restoredReact.id);
    expect(editedReact.title).toBe("React");
    expect(editedReact.url).toBe("https://react.dev");
    expect(titles(after, secondDev.id)).toEqual(siblingTitles);
  });

  it("the toast's Undo button reverts a multi-delete", async () => {
    await synced();
    const index = await fresh();
    const before = titles(index, "1");
    await deleteNodes(["Spotify", "Kaggle"].map((t) => byTitle(index, t).id));
    expect(toast()?.message).toBe("Deleted 2 items");
    toast()?.action?.run();
    await vi.waitFor(async () => expect(titles(await fresh(), "1")).toEqual(before));
  });

  it("deletes only unique roots, even with nested or duplicate ids in either order", async () => {
    await synced();
    const strictDelete = async (ids: string[]) => {
      const original = bookmarks().removeTree.bind(bookmarks());
      const calls: string[] = [];
      const spy = vi.spyOn(bookmarks(), "removeTree").mockImplementation(async (id) => {
        calls.push(id);
        if (!(await fresh()).has(id)) throw new Error("Can't find bookmark for id.");
        return original(id);
      });
      try {
        await deleteNodes(ids);
      } finally {
        spy.mockRestore();
      }
      return calls;
    };

    let index = await fresh();
    const before = titles(index, "1");
    const dev = byTitle(index, "Development").id;
    const react = byTitle(index, "React").id;
    expect(await strictDelete([dev, react, dev])).toEqual([dev]);
    expect(toast()?.message).toBe("Deleted: Development");
    expect(undoDepth()).toBe(1);
    expect(await undoLast()).toBe(true);
    expect(titles(await fresh(), "1")).toEqual(before);

    await synced();
    index = await fresh();
    const devAgain = byTitle(index, "Development").id;
    const reactAgain = byTitle(index, "React").id;
    expect(await strictDelete([reactAgain, devAgain, reactAgain])).toEqual([devAgain]);
    expect(toast()?.message).toBe("Deleted: Development");
    expect(undoDepth()).toBe(1);
    expect(await undoLast()).toBe(true);
    expect(titles(await fresh(), "1")).toEqual(before);
  });

  it("stops on failure, keeps Undo for the deleted root, and leaves the rest intact", async () => {
    await synced();
    const index = await fresh();
    const before = titles(index, "1");
    const dev = byTitle(index, "Development");
    const react = byTitle(index, "React");
    const figma = byTitle(index, "Figma");
    const notion = byTitle(index, "Notion");
    const ids = [dev.id, figma.id, notion.id];
    const kv = getKeyValueStore();
    await kv.set(`${KV_KEYS.iconPrefix}${react.id}`, new Blob(["react-icon"]));
    await kv.set(`${KV_KEYS.iconPrefix}${figma.id}`, new Blob(["figma-icon"]));
    useUiStore.getState().setClipboard({ mode: "cut", ids: [react.id, figma.id] });

    const original = bookmarks().removeTree.bind(bookmarks());
    const calls: string[] = [];
    const spy = vi.spyOn(bookmarks(), "removeTree").mockImplementation(async (id) => {
      calls.push(id);
      if (id === figma.id) throw new Error("delete denied");
      return original(id);
    });
    try {
      await deleteNodes(ids);
    } finally {
      spy.mockRestore();
    }

    expect(calls).toEqual([dev.id, figma.id]);
    expect(undoDepth()).toBe(1);
    expect(toast()?.message).toBe("Deleted 1 item; the rest couldn't be deleted");
    expect(toast()?.action?.label).toBe("Undo");
    const afterFailure = await fresh();
    expect(titles(afterFailure, "1")).not.toContain("Development");
    expect(titles(afterFailure, "1")).toContain("Figma");
    expect(titles(afterFailure, "1")).toContain("Notion");
    expect(useUiStore.getState().clipboard).toEqual({ mode: "cut", ids: [figma.id] });
    await vi.waitFor(async () =>
      expect(await kv.get(`${KV_KEYS.iconPrefix}${react.id}`)).toBeUndefined(),
    );
    expect(await kv.get(`${KV_KEYS.iconPrefix}${figma.id}`)).toBeInstanceOf(Blob);

    expect(await undoLast()).toBe(true);
    expect(undoDepth()).toBe(0);
    const afterUndo = await fresh();
    expect(titles(afterUndo, "1")).toEqual(before);
    const restoredReact = byTitle(afterUndo, "React");
    expect(await kv.get(`${KV_KEYS.iconPrefix}${restoredReact.id}`)).toBeInstanceOf(Blob);
    expect(await undoLast()).toBe(false);
  });

  it("does not add undo history when the first root fails to delete", async () => {
    await synced();
    const index = await fresh();
    const before = titles(index, "1");
    const ids = ["Figma", "Notion"].map((t) => byTitle(index, t).id);
    const spy = vi.spyOn(bookmarks(), "removeTree").mockRejectedValue(new Error("delete denied"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await deleteNodes(ids);
    } finally {
      spy.mockRestore();
      warn.mockRestore();
    }
    expect(undoDepth()).toBe(0);
    expect(toast()?.message).toBe("Couldn't delete. Please try again.");
    expect(toast()?.action).toBeUndefined();
    expect(titles(await fresh(), "1")).toEqual(before);
  });

  it("a drop into a folder is undoable", async () => {
    await synced();
    const index = await fresh();
    const before = titles(index, "1");
    const ids = ["Wikipedia", "Linear"].map((t) => byTitle(index, t).id);
    await dropNodes(ids, { kind: "into", folderId: byTitle(index, "News").id });
    expect(toast()?.message).toBe("Moved 2 items");
    await undoLast();
    expect(titles(await fresh(), "1")).toEqual(before);
  });

  it("a reorder that changes nothing records no undo", async () => {
    await synced();
    const index = await fresh();
    const github = byTitle(index, "GitHub").id;
    const wikipedia = byTitle(index, "Wikipedia").id;
    await dropNodes([github], {
      kind: "reorder",
      parentId: "1",
      overId: wikipedia,
      side: "before",
    });
    expect(undoDepth()).toBe(0);
    expect(toast()).toBeNull();
  });

  it("Move to… appends into the folder, clears the selection, and can be undone", async () => {
    await synced();
    const index = await fresh();
    const before = titles(index, "1");
    const figma = byTitle(index, "Figma").id;
    useUiStore.getState().select([figma]);
    await moveNodes([figma], byTitle(index, "Personal").id);
    expect(useUiStore.getState().selection.ids).toEqual([]);
    expect(titles(await fresh(), byTitle(index, "Personal").id).at(-1)).toBe("Figma");
    await undoLast();
    expect(titles(await fresh(), "1")).toEqual(before);
  });

  it("cut + paste can be undone; copy + paste undo removes the copies", async () => {
    await synced();
    let index = await fresh();
    const before = titles(index, "1");
    const reading = byTitle(index, "Reading list").id;
    const x = byTitle(index, "X").id;
    useUiStore.getState().setClipboard({ mode: "cut", ids: [x] });
    await paste(reading);
    expect(toast()?.message).toBe("Moved: X");
    expect(useUiStore.getState().clipboard).toBeNull();
    await undoLast();
    expect(titles(await fresh(), "1")).toEqual(before);

    await synced();
    index = await fresh();
    const vk = byTitle(index, "VK").id;
    useUiStore.getState().setClipboard({ mode: "copy", ids: [vk] });
    await paste(reading);
    expect(toast()?.message).toBe("Pasted: VK");
    expect(titles(await fresh(), reading)).toContain("VK");
    await undoLast();
    index = await fresh();
    expect(titles(index, reading)).not.toContain("VK");
    expect(titles(index, "1")).toContain("VK");
  });

  it("moving a folder with its descendant and a duplicate keeps the descendant inside and undo restores order", async () => {
    await synced();
    const before = titles(await fresh(), "1");
    const index = await fresh();
    const notion = byTitle(index, "Notion").id;
    const frontend = byTitle(index, "Frontend").id;
    const css = byTitle(index, "CSS").id;
    const figma = byTitle(index, "Figma").id;
    const personal = byTitle(index, "Personal").id;
    const dev = byTitle(index, "Development").id;

    for (const [ids, expected] of [
      [
        [notion, frontend, css, notion, figma],
        ["Notion", "Frontend", "Figma"],
      ],
      [
        [css, frontend, notion, css, figma],
        ["Frontend", "Notion", "Figma"],
      ],
    ] as const) {
      await synced();
      await dropNodes([...ids], { kind: "into", folderId: personal });
      const moved = await fresh();
      expect(titles(moved, personal).slice(-3)).toEqual(expected);
      expect(titles(moved, personal)).not.toContain("CSS");
      expect(titles(moved, dev)).not.toContain("Frontend");
      const movedFrontend = moved.get(frontend);
      const movedCss = moved.get(css);
      expect(movedFrontend?.parentId).toBe(personal);
      expect(movedCss?.parentId).toBe(frontend);
      expect(titles(moved, css)).toEqual(["CSS Tricks", "Modern CSS"]);

      await undoLast();
      const restored = await fresh();
      expect(titles(restored, "1")).toEqual(before);
      expect(restored.get(css)?.parentId).toBe(frontend);
      expect(titles(restored, css)).toEqual(["CSS Tricks", "Modern CSS"]);
    }
  });

  it("cut + paste of a folder with its descendant and a duplicate moves each once and undo restores order", async () => {
    await synced();
    const before = titles(await fresh(), "1");
    const index = await fresh();
    const notion = byTitle(index, "Notion").id;
    const frontend = byTitle(index, "Frontend").id;
    const css = byTitle(index, "CSS").id;
    const figma = byTitle(index, "Figma").id;
    const reading = byTitle(index, "Reading list").id;
    const dev = byTitle(index, "Development").id;

    for (const [ids, expected] of [
      [
        [notion, frontend, css, notion, figma],
        ["Notion", "Frontend", "Figma"],
      ],
      [
        [css, frontend, notion, css, figma],
        ["Frontend", "Notion", "Figma"],
      ],
    ] as const) {
      await synced();
      useUiStore.getState().setClipboard({ mode: "cut", ids: [...ids] });
      await paste(reading);
      const moved = await fresh();
      expect(titles(moved, reading).slice(-3)).toEqual(expected);
      expect(titles(moved, reading)).not.toContain("CSS");
      expect(titles(moved, dev)).not.toContain("Frontend");
      expect(moved.get(frontend)?.parentId).toBe(reading);
      expect(moved.get(css)?.parentId).toBe(frontend);

      await undoLast();
      const restored = await fresh();
      expect(titles(restored, "1")).toEqual(before);
      expect(restored.get(css)?.parentId).toBe(frontend);
    }
  });

  it("keeps undo and the unmoved cut items after a partial cut-paste failure", async () => {
    quietWarnings();
    await synced();
    const index = await fresh();
    const beforeRoot = titles(index, "1");
    const reading = byTitle(index, "Reading list").id;
    const beforeReading = titles(index, reading);
    const ids = ["Spotify", "Kaggle", "X"].map((t) => byTitle(index, t).id);
    useUiStore.getState().setClipboard({ mode: "cut", ids });
    failMoveAt(2);
    await noUnhandled(() => paste(reading));

    const after = await fresh();
    expect(titles(after, reading)).toEqual([...beforeReading, "Spotify"]);
    expect(titles(after, "1")).not.toContain("Spotify");
    expect(titles(after, "1")).toContain("Kaggle");
    expect(titles(after, "1")).toContain("X");
    expect(useUiStore.getState().clipboard).toEqual({ mode: "cut", ids: ids.slice(1) });
    expect(undoDepth()).toBe(1);
    expect(toast()?.message).toBe("Moved: Spotify");
    expect(toast()?.action?.label).toBe("Undo");

    expect(await undoLast()).toBe(true);
    const undone = await fresh();
    expect(titles(undone, "1")).toEqual(beforeRoot);
    expect(titles(undone, reading)).toEqual(beforeReading);
    expect(useUiStore.getState().clipboard).toEqual({ mode: "cut", ids: ids.slice(1) });
  });

  it("keeps undo after a partial drop-into failure", async () => {
    quietWarnings();
    await synced();
    const index = await fresh();
    const beforeRoot = titles(index, "1");
    const news = byTitle(index, "News").id;
    const beforeNews = titles(index, news);
    const ids = ["Wikipedia", "Linear"].map((t) => byTitle(index, t).id);
    failMoveAt(2);
    await noUnhandled(() => dropNodes(ids, { kind: "into", folderId: news }));

    const after = await fresh();
    expect(titles(after, news)).toEqual([...beforeNews, "Wikipedia"]);
    expect(titles(after, "1")).toContain("Linear");
    expect(titles(after, "1")).not.toContain("Wikipedia");
    expect(undoDepth()).toBe(1);
    expect(toast()?.message).toBe("Moved: Wikipedia");
    expect(toast()?.action?.label).toBe("Undo");

    expect(await undoLast()).toBe(true);
    const undone = await fresh();
    expect(titles(undone, "1")).toEqual(beforeRoot);
    expect(titles(undone, news)).toEqual(beforeNews);
  });

  it("restores the exact order when a reorder fails after moving the first item", async () => {
    quietWarnings();
    await synced();
    const index = await fresh();
    const beforeRoot = titles(index, "1");
    const ids = ["Wikipedia", "MDN Web Docs"].map((t) => byTitle(index, t).id);
    const github = byTitle(index, "GitHub").id;
    failMoveAt(2);
    await noUnhandled(() =>
      dropNodes(ids, { kind: "reorder", parentId: "1", overId: github, side: "before" }),
    );

    const after = await fresh();
    expect(titles(after, "1").slice(0, 2)).toEqual(["Wikipedia", "GitHub"]);
    expect(undoDepth()).toBe(1);
    expect(toast()?.message).toBe("Moved: Wikipedia");

    expect(await undoLast()).toBe(true);
    expect(titles(await fresh(), "1")).toEqual(beforeRoot);
  });

  it("Move to… keeps undo and only moves completed items after a partial failure", async () => {
    quietWarnings();
    await synced();
    const index = await fresh();
    const beforeRoot = titles(index, "1");
    const personal = byTitle(index, "Personal").id;
    const beforePersonal = titles(index, personal);
    const ids = ["Figma", "Notion"].map((t) => byTitle(index, t).id);
    useUiStore.getState().select(ids);
    failMoveAt(2);
    await noUnhandled(() => moveNodes(ids, personal));

    const after = await fresh();
    expect(titles(after, personal)).toEqual([...beforePersonal, "Figma"]);
    expect(titles(after, "1")).toContain("Notion");
    expect(titles(after, "1")).not.toContain("Figma");
    expect(useUiStore.getState().selection.ids).toEqual([]);
    expect(undoDepth()).toBe(1);
    expect(toast()?.message).toBe("Moved: Figma");
    expect(toast()?.action?.label).toBe("Undo");

    expect(await undoLast()).toBe(true);
    const undone = await fresh();
    expect(titles(undone, "1")).toEqual(beforeRoot);
    expect(titles(undone, personal)).toEqual(beforePersonal);
  });

  it("does not record undo when a move fails before anything moves", async () => {
    quietWarnings();
    await synced();
    const index = await fresh();
    const beforeRoot = titles(index, "1");
    const reading = byTitle(index, "Reading list").id;
    const beforeReading = titles(index, reading);
    const spotify = byTitle(index, "Spotify").id;
    useUiStore.getState().setClipboard({ mode: "cut", ids: [spotify] });
    failMoveAt(1);
    await noUnhandled(() => paste(reading));
    expect(undoDepth()).toBe(0);
    expect(toast()).toBeNull();
    expect(useUiStore.getState().clipboard).toEqual({ mode: "cut", ids: [spotify] });
    let after = await fresh();
    expect(titles(after, "1")).toEqual(beforeRoot);
    expect(titles(after, reading)).toEqual(beforeReading);

    vi.restoreAllMocks();
    quietWarnings();
    failMoveAt(1);
    await noUnhandled(() =>
      dropNodes([byTitle(index, "Linear").id], { kind: "into", folderId: reading }),
    );
    expect(undoDepth()).toBe(0);
    expect(toast()).toBeNull();
    after = await fresh();
    expect(titles(after, reading)).toEqual(beforeReading);
  });

  it("keeps undo when the tree reload after a successful move fails", async () => {
    const warn = quietWarnings();
    await synced();
    const index = await fresh();
    const beforeRoot = titles(index, "1");
    const personal = byTitle(index, "Personal").id;
    const beforePersonal = titles(index, personal);
    const figma = byTitle(index, "Figma").id;
    const adapter = bookmarks();
    const realGetTree = adapter.getTree;
    const realMove = adapter.move;
    let failReload = false;
    vi.spyOn(adapter, "move").mockImplementation(async (id, destination) => {
      const moved = await realMove.call(adapter, id, destination);
      failReload = true;
      return moved;
    });
    vi.spyOn(adapter, "getTree").mockImplementation(async () => {
      if (failReload) throw new Error("reload rejected");
      return realGetTree.call(adapter);
    });
    await noUnhandled(() => dropNodes([figma], { kind: "into", folderId: personal }));
    expect(warn).toHaveBeenCalledWith("[tessera] post-move reload failed:", expect.any(Error));
    vi.restoreAllMocks();

    const after = await fresh();
    expect(titles(after, personal)).toEqual([...beforePersonal, "Figma"]);
    expect(undoDepth()).toBe(1);
    expect(toast()?.message).toBe("Moved: Figma");
    expect(toast()?.action?.label).toBe("Undo");

    expect(await undoLast()).toBe(true);
    const undone = await fresh();
    expect(titles(undone, "1")).toEqual(beforeRoot);
    expect(titles(undone, personal)).toEqual(beforePersonal);
  });

  it("undo removes a partial folder copy and keeps the clipboard for retrying", async () => {
    await synced();
    const index = await fresh();
    const reading = byTitle(index, "Reading list").id;
    const news = byTitle(index, "News").id;
    const original = await bookmarks().getTree();
    useUiStore.getState().setClipboard({ mode: "copy", ids: [reading] });

    const realCreate = bookmarks().create.bind(bookmarks());
    let failed = false;
    const createSpy = vi.spyOn(bookmarks(), "create").mockImplementation(async (input) => {
      if (!failed && input.title === "A List Apart") {
        failed = true;
        throw new Error("create rejected");
      }
      return realCreate(input);
    });
    await paste(news);
    createSpy.mockRestore();

    expect(failed).toBe(true);
    expect(toast()?.message).toBe("Pasted: Reading list");
    expect(toast()?.action?.label).toBe("Undo");
    expect(useUiStore.getState().clipboard).toEqual({ mode: "copy", ids: [reading] });
    const partial = [...(await fresh()).values()].filter(
      (n) => n.parentId === news && n.title === "Reading list",
    );
    expect(partial).toHaveLength(1);
    expect(titles(await fresh(), partial[0]?.id ?? "")).toEqual(["Smashing Magazine"]);

    expect(await undoLast()).toBe(true);
    expect(await bookmarks().getTree()).toEqual(original);
    expect(toast()?.message).toBe("Undone");
    expect(useUiStore.getState().clipboard).toEqual({ mode: "copy", ids: [reading] });

    await synced();
    await paste(news);
    const retried = [...(await fresh()).values()].filter(
      (n) => n.parentId === news && n.title === "Reading list",
    );
    expect(retried).toHaveLength(1);
    expect(titles(await fresh(), retried[0]?.id ?? "")).toEqual([
      "Smashing Magazine",
      "A List Apart",
      "Lobsters",
    ]);
    await undoLast();
    expect(await bookmarks().getTree()).toEqual(original);
  });

  it("undo reports failure only when a pasted copy remains, after removing the rest", async () => {
    await synced();
    const index = await fresh();
    const target = byTitle(index, "Empty folder").id;
    const ids = ["GitHub", "Wikipedia", "MDN Web Docs"].map((t) => byTitle(index, t).id);
    const beforeIds = new Set((await fresh()).keys());
    useUiStore.getState().setClipboard({ mode: "copy", ids });
    await paste(target);
    const copies = [...(await fresh()).keys()].filter((id) => !beforeIds.has(id));
    expect(copies).toHaveLength(3);
    const [missing, refused, removed] = copies as [string, string, string];

    const realRemove = bookmarks().removeTree.bind(bookmarks());
    await realRemove(missing);
    const removeSpy = vi.spyOn(bookmarks(), "removeTree").mockImplementation(async (id) => {
      if (id === missing) throw new Error("Can't find bookmark for id.");
      if (id === refused) throw new Error("delete refused");
      return realRemove(id);
    });
    expect(await undoLast()).toBe(true);
    removeSpy.mockRestore();

    expect(toast()?.message).toContain("Couldn't undo");
    const left = await fresh();
    expect(left.has(missing)).toBe(false);
    expect(left.has(refused)).toBe(true);
    expect(left.has(removed)).toBe(false);

    await realRemove(refused);
  });

  it("undo skips an already-missing copy and succeeds when none remain", async () => {
    await synced();
    const index = await fresh();
    const target = byTitle(index, "Empty folder").id;
    const original = await bookmarks().getTree();
    useUiStore.getState().setClipboard({
      mode: "copy",
      ids: [byTitle(index, "GitHub").id, byTitle(index, "Wikipedia").id],
    });
    await paste(target);
    const copy = [...(await fresh()).values()].find((n) => n.parentId === target);
    if (!copy) throw new Error("no copy");
    await bookmarks().removeTree(copy.id);
    const removeSpy = vi.spyOn(bookmarks(), "removeTree");
    expect(await undoLast()).toBe(true);
    removeSpy.mockRestore();

    expect(toast()?.message).toBe("Undone");
    expect(removeSpy.mock.calls.map(([id]) => id)).not.toContain(copy.id);
    expect(await bookmarks().getTree()).toEqual(original);
  });

  it("copy + paste transfers raw custom icons to copied bookmarks and folders without spurious keys", async () => {
    await synced();
    const kv = getKeyValueStore();
    const single = await bookmarks().create({
      parentId: "1",
      title: "Icon single source",
      url: "https://icon-single.example",
    });
    const folder = await bookmarks().create({ parentId: "1", title: "Icon folder source" });
    const childWithIcon = await bookmarks().create({
      parentId: folder.id,
      title: "Icon child source",
      url: "https://icon-child.example",
    });
    const plainChild = await bookmarks().create({
      parentId: folder.id,
      title: "Plain child source",
      url: "https://plain-child.example",
    });
    await synced();

    const singleBytes = [137, 80, 78, 71, 1, 2, 3];
    const folderBytes = [9, 8, 7, 6];
    const childBytes = [5, 4, 3, 2, 1];
    await kv.set(
      `${KV_KEYS.iconPrefix}${single.id}`,
      new Blob([new Uint8Array(singleBytes)], { type: "image/png" }),
    );
    await kv.set(
      `${KV_KEYS.iconPrefix}${folder.id}`,
      new Blob([new Uint8Array(folderBytes)], { type: "image/webp" }),
    );
    await kv.set(
      `${KV_KEYS.iconPrefix}${childWithIcon.id}`,
      new Blob([new Uint8Array(childBytes)], { type: "image/png" }),
    );

    useUiStore.getState().setClipboard({ mode: "copy", ids: [single.id] });
    await paste("1");
    let index = await fresh();
    const singleCopy = [...index.values()].find(
      (n) => n.title === single.title && n.id !== single.id,
    );
    expect(singleCopy).toBeDefined();
    const singleCopyId = singleCopy?.id ?? "";
    expect(await iconBytes(singleCopyId)).toEqual({
      type: "image/png",
      bytes: singleBytes,
    });

    useUiStore.getState().setClipboard({ mode: "copy", ids: [folder.id] });
    await paste("1");
    index = await fresh();
    const folderCopy = [...index.values()].find(
      (n) => n.title === folder.title && n.id !== folder.id,
    );
    expect(folderCopy).toBeDefined();
    const folderCopyId = folderCopy?.id ?? "";
    expect(await iconBytes(folderCopyId)).toEqual({ type: "image/webp", bytes: folderBytes });
    const copiedChildren = index.get(folderCopyId)?.children ?? [];
    const childCopy = copiedChildren.find((n) => n.title === childWithIcon.title);
    const plainCopy = copiedChildren.find((n) => n.title === plainChild.title);
    expect(childCopy?.id).not.toBe(childWithIcon.id);
    expect(plainCopy?.id).not.toBe(plainChild.id);
    expect(await iconBytes(childCopy?.id ?? "")).toEqual({ type: "image/png", bytes: childBytes });
    expect(await iconBytes(plainCopy?.id ?? "")).toBeUndefined();
    const iconKeys = (await kv.entries<Blob>(KV_KEYS.iconPrefix)).map(([key]) => key).sort();
    expect(iconKeys).toEqual(
      [single.id, singleCopyId, folder.id, folderCopyId, childWithIcon.id, childCopy?.id ?? ""]
        .map((id) => `${KV_KEYS.iconPrefix}${id}`)
        .sort(),
    );

    expect(await iconBytes(single.id)).toEqual({ type: "image/png", bytes: singleBytes });
    expect(await iconBytes(folder.id)).toEqual({ type: "image/webp", bytes: folderBytes });
    expect(await iconBytes(childWithIcon.id)).toEqual({
      type: "image/png",
      bytes: childBytes,
    });
    expect(await iconBytes(plainChild.id)).toBeUndefined();
  });

  it("undoing a pasted folder deletes only the copied icons and keeps the originals", async () => {
    await synced();
    const kv = getKeyValueStore();
    const folder = await bookmarks().create({ parentId: "1", title: "Undo icon folder" });
    const child = await bookmarks().create({
      parentId: folder.id,
      title: "Undo icon child",
      url: "https://undo-icon-child.example",
    });
    await synced();
    const folderBytes = [1, 1, 2, 3];
    const childBytes = [4, 5, 6];
    await kv.set(
      `${KV_KEYS.iconPrefix}${folder.id}`,
      new Blob([new Uint8Array(folderBytes)], { type: "image/png" }),
    );
    await kv.set(
      `${KV_KEYS.iconPrefix}${child.id}`,
      new Blob([new Uint8Array(childBytes)], { type: "image/webp" }),
    );

    useUiStore.getState().setClipboard({ mode: "copy", ids: [folder.id] });
    await paste("1");
    let index = await fresh();
    const folderCopy = [...index.values()].find(
      (n) => n.title === folder.title && n.id !== folder.id,
    );
    const folderCopyId = folderCopy?.id ?? "";
    const childCopy = (index.get(folderCopyId)?.children ?? []).find(
      (n) => n.title === child.title,
    );
    const childCopyId = childCopy?.id ?? "";
    expect(await iconBytes(folderCopyId)).toEqual({ type: "image/png", bytes: folderBytes });
    expect(await iconBytes(childCopyId)).toEqual({ type: "image/webp", bytes: childBytes });

    await undoLast();
    index = await fresh();
    expect(index.has(folderCopyId)).toBe(false);
    expect(await iconBytes(folderCopyId)).toBeUndefined();
    expect(await iconBytes(childCopyId)).toBeUndefined();
    expect(index.has(folder.id)).toBe(true);
    expect(await iconBytes(folder.id)).toEqual({ type: "image/png", bytes: folderBytes });
    expect(await iconBytes(child.id)).toEqual({ type: "image/webp", bytes: childBytes });
  });

  it("undoing a paste preserves a copy's icon when removing that copy fails", async () => {
    await synced();
    const kv = getKeyValueStore();
    const first = await bookmarks().create({
      parentId: "1",
      title: "Undo fail first",
      url: "https://undo-fail-first.example",
    });
    const second = await bookmarks().create({
      parentId: "1",
      title: "Undo fail second",
      url: "https://undo-fail-second.example",
    });
    await synced();
    const firstBytes = [10, 20, 30];
    const secondBytes = [40, 50, 60];
    await kv.set(
      `${KV_KEYS.iconPrefix}${first.id}`,
      new Blob([new Uint8Array(firstBytes)], { type: "image/png" }),
    );
    await kv.set(
      `${KV_KEYS.iconPrefix}${second.id}`,
      new Blob([new Uint8Array(secondBytes)], { type: "image/webp" }),
    );

    useUiStore.getState().setClipboard({ mode: "copy", ids: [first.id, second.id] });
    await paste("1");
    let index = await fresh();
    const firstCopy = [...index.values()].find((n) => n.title === first.title && n.id !== first.id);
    const secondCopy = [...index.values()].find(
      (n) => n.title === second.title && n.id !== second.id,
    );
    const firstCopyId = firstCopy?.id ?? "";
    const secondCopyId = secondCopy?.id ?? "";
    expect(await iconBytes(firstCopyId)).toEqual({ type: "image/png", bytes: firstBytes });
    expect(await iconBytes(secondCopyId)).toEqual({ type: "image/webp", bytes: secondBytes });

    const bookmarksApi = bookmarks();
    const realRemoveTree = bookmarksApi.removeTree.bind(bookmarksApi);
    const removeTree = vi.spyOn(bookmarksApi, "removeTree").mockImplementation(async (id) => {
      if (id === firstCopyId) throw new Error("remove failed");
      return realRemoveTree(id);
    });

    await undoLast();
    removeTree.mockRestore();
    index = await fresh();
    expect(index.has(firstCopyId)).toBe(true);
    expect(await iconBytes(firstCopyId)).toEqual({ type: "image/png", bytes: firstBytes });
    expect(index.has(secondCopyId)).toBe(false);
    expect(await iconBytes(secondCopyId)).toBeUndefined();
    expect(await iconBytes(first.id)).toEqual({ type: "image/png", bytes: firstBytes });
    expect(await iconBytes(second.id)).toEqual({ type: "image/webp", bytes: secondBytes });
  });

  it("an edit can be undone", async () => {
    const index = await fresh();
    const kick = byTitle(index, "Kick");
    await bookmarks().update(kick.id, { title: "Kick 2", url: "https://kick.example" });
    recordEdit(kick.id, { title: kick.title, url: kick.url }, "Kick 2");
    expect(toast()?.message).toBe("Edited: Kick 2");
    await undoLast();
    const after = (await fresh()).get(kick.id);
    expect(after?.title).toBe("Kick");
    expect(after?.url).toBe("https://kick.com");
  });

  it("undo failure shows a plain message instead of throwing", async () => {
    pushUndo({
      run: async () => {
        throw new Error("boom");
      },
    });
    expect(await undoLast()).toBe(true);
    expect(toast()?.message).toContain("Couldn't undo");
  });

  it("serializes rapid undos so each bookmark write finishes before the next undo runs", async () => {
    await synced();
    const index = await fresh();
    const kick = byTitle(index, "Kick");
    await bookmarks().update(kick.id, { title: "Kick 2", url: kick.url });
    recordEdit(kick.id, { title: kick.title, url: kick.url }, "Kick 2");
    await bookmarks().update(kick.id, { title: "Kick 3", url: kick.url });
    recordEdit(kick.id, { title: "Kick 2", url: kick.url }, "Kick 3");

    const mock = bookmarks();
    const realUpdate = mock.update.bind(mock);
    let calls = 0;
    let inFlight = 0;
    let maxInFlight = 0;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const updateSpy = vi.spyOn(mock, "update").mockImplementation(async (id, changes) => {
      calls += 1;
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (calls === 1) await firstGate;
        return await realUpdate(id, changes);
      } finally {
        inFlight -= 1;
      }
    });

    const first = undoLast();
    const second = undoLast();
    await vi.waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(maxInFlight).toBe(1);
    releaseFirst();
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(maxInFlight).toBe(1);
    expect((await fresh()).get(kick.id)?.title).toBe("Kick");
    updateSpy.mockRestore();
  });

  it("a failed undo releases the queue for later undos and empty-stack calls return false", async () => {
    await synced();
    const index = await fresh();
    const kick = byTitle(index, "Kick");
    await bookmarks().update(kick.id, { title: "Kick 2", url: kick.url });
    recordEdit(kick.id, { title: kick.title, url: kick.url }, "Kick 2");
    await bookmarks().update(kick.id, { title: "Kick 3", url: kick.url });
    recordEdit(kick.id, { title: "Kick 2", url: kick.url }, "Kick 3");

    const mock = bookmarks();
    const realUpdate = mock.update.bind(mock);
    let calls = 0;
    let inFlight = 0;
    let maxInFlight = 0;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const updateSpy = vi.spyOn(mock, "update").mockImplementation(async (id, changes) => {
      calls += 1;
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (calls === 1) {
          await firstGate;
          throw new Error("boom");
        }
        return await realUpdate(id, changes);
      } finally {
        inFlight -= 1;
      }
    });

    const first = undoLast();
    const second = undoLast();
    const empty = undoLast();
    await vi.waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(maxInFlight).toBe(1);
    releaseFirst();
    expect(await Promise.all([first, second, empty])).toEqual([true, true, false]);
    expect(calls).toBe(2);
    expect(maxInFlight).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect((await fresh()).get(kick.id)?.title).toBe("Kick");
    expect(toast()?.message).toBe("Undone");
    expect(undoDepth()).toBe(0);
    warn.mockRestore();
    updateSpy.mockRestore();
  });

  it("Copy writes the links of bookmarks and nested folders to the system clipboard", async () => {
    await synced();
    const index = await fresh();
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal("navigator", { language: "en-US", clipboard: { writeText } });
    const reading = byTitle(index, "Reading list").id;
    const github = byTitle(index, "GitHub").id;
    cutOrCopy("copy", [github, reading]);
    expect(writeText).toHaveBeenCalledWith(
      "https://github.com\nhttps://www.smashingmagazine.com\nhttps://alistapart.com\nhttps://lobste.rs",
    );
    expect(useUiStore.getState().clipboard).toEqual({ mode: "copy", ids: [github, reading] });
    await vi.waitFor(() => expect(toast()?.message).toBe("Copied 4 links"));
  });

  it("Copy keeps the in-page clipboard and reports when the system clipboard refuses", async () => {
    await synced();
    const index = await fresh();
    vi.stubGlobal("navigator", {
      language: "en-US",
      clipboard: {
        writeText: async () => {
          throw new Error("denied");
        },
      },
    });
    const github = byTitle(index, "GitHub").id;
    cutOrCopy("copy", [github]);
    expect(useUiStore.getState().clipboard?.ids).toEqual([github]);
    await vi.waitFor(() => expect(toast()?.message).toBe("Couldn't copy to the clipboard"));
  });

  it("Cut does not touch the system clipboard", async () => {
    await synced();
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { language: "en-US", clipboard: { writeText } });
    cutOrCopy("cut", [byTitle(await fresh(), "GitHub").id]);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("open-all collects nested bookmarks and asks before opening more than the limit", async () => {
    await synced();
    const index = await fresh();
    const dev = byTitle(index, "Development").id;
    const urls = collectUrls([dev]);
    // Direct bookmarks plus those inside Frontend, CSS and Backend.
    expect(urls).toContain("https://moderncss.dev");
    expect(urls).toContain("https://hono.dev");
    expect(urls).toHaveLength(17);
    expect(collectUrls([byTitle(index, "Empty folder").id])).toEqual([]);

    const opened = vi.spyOn(getPlatform().tabs, "openMany").mockResolvedValue(0);
    openUrlsConfirmed(urls.slice(0, OPEN_CONFIRM_THRESHOLD), "tab");
    expect(opened).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().dialog).toBeNull();

    openUrlsConfirmed(urls.slice(0, OPEN_CONFIRM_THRESHOLD + 1), "window");
    expect(opened).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().dialog).toMatchObject({ kind: "open-many", target: "window" });
    opened.mockRestore();
  });
});

describe("selection made by a right-click", () => {
  const menu = (createdSelection: boolean): MenuState => ({
    kind: "bookmark",
    x: 0,
    y: 0,
    ids: ["a"],
    targetId: "a",
    createdSelection,
  });

  it("is dropped when the menu closes without an action", () => {
    useUiStore.setState({ selection: { ids: ["a"] }, menu: menu(true) });
    useUiStore.getState().closeMenu();
    expect(useUiStore.getState().selection.ids).toEqual([]);
  });

  it("stays when an item was chosen, or when the selection existed before", () => {
    useUiStore.setState({ selection: { ids: ["a"] }, menu: menu(true) });
    useUiStore.getState().keepMenuSelection();
    useUiStore.getState().closeMenu();
    expect(useUiStore.getState().selection.ids).toEqual(["a"]);

    useUiStore.setState({ selection: { ids: ["a"] }, menu: menu(false) });
    useUiStore.getState().closeMenu();
    expect(useUiStore.getState().selection.ids).toEqual(["a"]);
  });
});

describe("bookmark tree reconciliation", () => {
  afterEach(() => {
    useUiStore.setState({ selection: { ids: [] }, clipboard: null });
  });

  it("prunes selection to visible ids and clipboard to existing ids", () => {
    useUiStore.setState({
      selection: { ids: ["grid", "hidden", "dock"] },
      clipboard: { mode: "cut", ids: ["grid", "gone"] },
    });
    useUiStore
      .getState()
      .reconcileBookmarks(new Set(["grid", "dock"]), new Set(["grid", "dock", "hidden"]));
    expect(useUiStore.getState().selection.ids).toEqual(["grid", "dock"]);
    expect(useUiStore.getState().clipboard).toEqual({ mode: "cut", ids: ["grid"] });
  });

  it("clears a clipboard with no surviving entries and ignores no-op updates", () => {
    useUiStore.setState({
      selection: { ids: ["grid"] },
      clipboard: { mode: "copy", ids: ["gone"] },
    });
    useUiStore.getState().reconcileBookmarks(new Set(["grid"]), new Set(["grid"]));
    expect(useUiStore.getState().clipboard).toBeNull();
    expect(useUiStore.getState().selection).toEqual({ ids: ["grid"] });

    const state = useUiStore.getState();
    state.reconcileBookmarks(new Set(["grid"]), new Set(["grid"]));
    expect(useUiStore.getState()).toBe(state);
  });
});

describe("save errors", () => {
  it("maps known browser errors to plain language and hides raw detail", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(describeSaveError(new Error("Can't modify the root bookmark folders."), en)).toBe(
      "This folder is managed by the browser and can't be changed.",
    );
    expect(describeSaveError(new Error("Can't find bookmark for id."), en)).toContain(
      "no longer exists",
    );
    const generic = describeSaveError(new Error("Unexpected thing: 0x1234"), en);
    expect(generic).toBe("Couldn't save. Please try again.");
    expect(generic).not.toContain("0x1234");
    expect(describeSaveError("weird", createTranslator("ru"))).toBe(
      "Не удалось сохранить. Попробуйте ещё раз.",
    );
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
