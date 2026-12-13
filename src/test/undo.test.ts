import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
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
import { dismissToast, useToastStore } from "#app/newtab/state/toast-store";
import { type MenuState, useUiStore } from "#app/newtab/state/ui-store";
import { clearUndo, pushUndo, undoDepth } from "#app/newtab/state/undo-stack";
import { getPlatform } from "#app/platform/index";
import { createMockPlatform } from "#app/platform/mock";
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
  let stopSync: () => void;

  /** Waits until the page store has caught up with the (mock) bookmark tree. */
  const synced = async () => {
    const signature = (index: NodeIndex) =>
      [...index.values()].map((n) => `${n.id}:${n.parentId}:${n.index}:${n.title}`).join("|");
    const expected = signature(await fresh());
    await vi.waitFor(() => expect(signature(useBookmarksStore.getState().index)).toBe(expected));
  };

  beforeAll(async () => {
    stopSync = startBookmarksSync();
    await vi.waitFor(() => expect(useBookmarksStore.getState().loaded).toBe(true));
    return () => stopSync();
  });

  afterEach(() => {
    clearUndo();
    dismissToast();
    useUiStore.setState({ dialog: null, clipboard: null });
    vi.unstubAllGlobals();
  });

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

  it("the toast's Undo button reverts a multi-delete", async () => {
    await synced();
    const index = await fresh();
    const before = titles(index, "1");
    await deleteNodes(["Spotify", "Kaggle"].map((t) => byTitle(index, t).id));
    expect(toast()?.message).toBe("Deleted 2 items");
    toast()?.action?.run();
    await vi.waitFor(async () => expect(titles(await fresh(), "1")).toEqual(before));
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

    const opened = vi.spyOn(getPlatform().tabs, "openMany").mockResolvedValue();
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
