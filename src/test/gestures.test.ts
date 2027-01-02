import type { PointerEvent as ReactPointerEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { dropNodesMock, undoLastMock } = vi.hoisted(() => ({
  dropNodesMock: vi.fn(async () => {}),
  undoLastMock: vi.fn(async () => true),
}));

vi.mock("#app/newtab/actions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#app/newtab/actions")>();
  return {
    ...actual,
    dropNodes: dropNodesMock,
    undoLast: undoLastMock,
  };
});

import { handleKeyDown } from "#app/newtab/App";
import {
  beginTilePointer,
  consumeSuppressedClick,
  useDragStore,
} from "#app/newtab/dnd/drag-controller";
import { beginMarquee, useMarqueeStore } from "#app/newtab/marquee";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import type { BookmarkNode } from "#app/platform/types";
import { DEFAULT_CONFIG } from "#app/shared/config";
import { indexTree } from "#app/shared/tree";

class FakeElement {
  dataset: Record<string, string>;
  tagName: string;
  isContentEditable = false;
  scrollLeft = 0;
  scrollTop = 0;
  clientWidth = 800;
  clientHeight = 600;
  parentElement: FakeElement | null = null;
  private rect: DOMRect;
  private events = new EventTarget();
  private tiles: FakeElement[];
  scrollListeners = 0;

  constructor(
    opts: {
      tagName?: string;
      dataset?: Record<string, string>;
      rect?: Partial<DOMRect>;
      tiles?: FakeElement[];
    } = {},
  ) {
    this.tagName = opts.tagName ?? "DIV";
    this.dataset = opts.dataset ?? {};
    const r = opts.rect ?? {};
    this.rect = {
      left: r.left ?? 0,
      top: r.top ?? 0,
      width: r.width ?? 800,
      height: r.height ?? 600,
      right: (r.left ?? 0) + (r.width ?? 800),
      bottom: (r.top ?? 0) + (r.height ?? 600),
      x: r.left ?? 0,
      y: r.top ?? 0,
      toJSON: () => ({}),
    };
    this.tiles = opts.tiles ?? [];
  }

  getBoundingClientRect(): DOMRect {
    return this.rect;
  }

  closest(selector: string): FakeElement | null {
    if (selector === "[data-drop-folder]" && this.dataset.dropFolder) return this;
    if (selector === "[data-drop-container]" && this.dataset.dropContainer) return this;
    if (selector === "[data-node-id]" && this.dataset.nodeId) return this;
    return this.parentElement?.closest(selector) ?? null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    if (selector === "[data-node-id]") return this.tiles;
    return [];
  }

  querySelector(): FakeElement | null {
    return null;
  }

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) {
    if (type === "scroll") this.scrollListeners++;
    this.events.addEventListener(type, listener, options);
  }

  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ) {
    if (type === "scroll") this.scrollListeners--;
    this.events.removeEventListener(type, listener, options);
  }

  dispatchEvent(event: Event): boolean {
    return this.events.dispatchEvent(event);
  }
}

function makeTree() {
  const folder: BookmarkNode = {
    id: "folder-1",
    parentId: "root",
    index: 0,
    title: "Dev",
    children: [
      { id: "bm-1", parentId: "folder-1", index: 0, title: "Alpha", url: "https://a.example" },
      { id: "bm-2", parentId: "folder-1", index: 1, title: "Beta", url: "https://b.example" },
    ],
  };
  const root: BookmarkNode = {
    id: "root",
    title: "",
    children: [
      folder,
      { id: "bm-3", parentId: "root", index: 1, title: "Gamma", url: "https://g.example" },
    ],
  };
  return { root, index: indexTree([root]) };
}

function pointerEvent(
  type: string,
  props: {
    pointerId: number;
    clientX?: number;
    clientY?: number;
    button?: number;
    metaKey?: boolean;
    ctrlKey?: boolean;
    shiftKey?: boolean;
  },
): PointerEvent {
  return Object.assign(new Event(type, { cancelable: true }), {
    pointerId: props.pointerId,
    clientX: props.clientX ?? 0,
    clientY: props.clientY ?? 0,
    button: props.button ?? 0,
    metaKey: props.metaKey ?? false,
    ctrlKey: props.ctrlKey ?? false,
    shiftKey: props.shiftKey ?? false,
  }) as unknown as PointerEvent;
}

function keyEvent(
  key: string,
  extra: {
    code?: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
    isComposing?: boolean;
    keyCode?: number;
    target?: EventTarget | null;
  } = {},
): KeyboardEvent {
  const ev = new Event("keydown", { cancelable: true, bubbles: true });
  Object.defineProperty(ev, "target", { value: extra.target ?? null, configurable: true });
  return Object.assign(ev, {
    key,
    code: extra.code,
    ctrlKey: extra.ctrlKey ?? false,
    metaKey: extra.metaKey ?? false,
    altKey: extra.altKey ?? false,
    shiftKey: extra.shiftKey ?? false,
    isComposing: extra.isComposing ?? false,
    keyCode: extra.keyCode ?? 0,
  }) as unknown as KeyboardEvent;
}

let winEvents: EventTarget;
let winListenerCount: number;
let elementAtPoint: FakeElement | null;

beforeEach(() => {
  dropNodesMock.mockClear();
  undoLastMock.mockClear();
  winEvents = new EventTarget();
  winListenerCount = 0;
  elementAtPoint = null;

  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("window", {
    innerWidth: 1000,
    innerHeight: 800,
    location: { search: "?mock=1", hash: "" },
    addEventListener(
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) {
      winListenerCount++;
      winEvents.addEventListener(type, listener, options);
    },
    removeEventListener(
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | EventListenerOptions,
    ) {
      winListenerCount--;
      winEvents.removeEventListener(type, listener, options);
    },
    dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
    setTimeout,
    clearTimeout,
  });
  vi.stubGlobal("document", {
    activeElement: null,
    body: { classList: { add() {}, remove() {} } },
    querySelector: () => null,
    elementFromPoint: () => elementAtPoint,
  });
  vi.stubGlobal("getComputedStyle", () => ({ overflowX: "visible", overflowY: "visible" }));
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});

  const { index } = makeTree();
  useConfigStore.setState({ config: DEFAULT_CONFIG, loaded: true, error: false });
  useBookmarksStore.setState({
    index,
    path: ["root", "folder-1"],
    loaded: true,
    error: false,
  });
  useUiStore.setState({
    menu: null,
    dialog: null,
    search: { open: false, query: "", caret: "select" },
    selection: { ids: [] },
    clipboard: null,
  });
  useDragStore.setState({ active: false, ids: [], x: 0, y: 0, target: null });
  useMarqueeStore.setState({ rect: null });
  consumeSuppressedClick();
});

afterEach(() => {
  // Ensure no dangling gesture listeners leak across tests.
  winEvents.dispatchEvent(new Event("blur"));
  useDragStore.setState({ active: false, ids: [], x: 0, y: 0, target: null });
  useMarqueeStore.setState({ rect: null });
  vi.unstubAllGlobals();
});

describe("drag-controller pointerId and re-entrancy guards", () => {
  it("ignores foreign pointermove/pointerup/pointercancel and overlapping pointerdown during active drag", () => {
    const dropFolder = new FakeElement({ dataset: { dropFolder: "folder-1" } });
    elementAtPoint = dropFolder;

    beginTilePointer(
      pointerEvent("pointerdown", {
        pointerId: 1,
        clientX: 10,
        clientY: 10,
      }) as unknown as ReactPointerEvent,
      "bm-3",
    );
    const listenersAfterStart = winListenerCount;
    expect(listenersAfterStart).toBeGreaterThan(0);

    // Move initiating pointer past threshold to activate drag.
    winEvents.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 1, clientX: 40, clientY: 40 }),
    );
    expect(useDragStore.getState()).toMatchObject({ active: true, ids: ["bm-3"], x: 40, y: 40 });

    // Second pointer presses down during active drag -> must not attach duplicate listeners.
    beginTilePointer(
      pointerEvent("pointerdown", {
        pointerId: 2,
        clientX: 200,
        clientY: 200,
      }) as unknown as ReactPointerEvent,
      "bm-1",
    );
    expect(winListenerCount).toBe(listenersAfterStart);
    expect(useDragStore.getState()).toMatchObject({ active: true, ids: ["bm-3"] });

    // Foreign pointer moves, cancels, and releases -> must be ignored (no premature drop).
    winEvents.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 2, clientX: 300, clientY: 300 }),
    );
    expect(useDragStore.getState()).toMatchObject({ active: true, x: 40, y: 40 });

    winEvents.dispatchEvent(pointerEvent("pointercancel", { pointerId: 2 }));
    expect(useDragStore.getState().active).toBe(true);

    winEvents.dispatchEvent(
      pointerEvent("pointerup", { pointerId: 2, clientX: 300, clientY: 300 }),
    );
    expect(useDragStore.getState().active).toBe(true);
    expect(dropNodesMock).not.toHaveBeenCalled();

    // Initiating pointer releases -> completes drop and removes all window listeners.
    winEvents.dispatchEvent(pointerEvent("pointerup", { pointerId: 1, clientX: 45, clientY: 45 }));
    expect(useDragStore.getState().active).toBe(false);
    expect(dropNodesMock).toHaveBeenCalledTimes(1);
    expect(dropNodesMock).toHaveBeenCalledWith(["bm-3"], { kind: "into", folderId: "folder-1" });
    expect(winListenerCount).toBe(0);
  });

  it("cleans up a stale pending listener on overlapping pointerdown before drag threshold", () => {
    beginTilePointer(
      pointerEvent("pointerdown", {
        pointerId: 1,
        clientX: 10,
        clientY: 10,
      }) as unknown as ReactPointerEvent,
      "bm-1",
    );
    const listenersAfterFirst = winListenerCount;

    beginTilePointer(
      pointerEvent("pointerdown", {
        pointerId: 2,
        clientX: 20,
        clientY: 20,
      }) as unknown as ReactPointerEvent,
      "bm-2",
    );
    expect(winListenerCount).toBe(listenersAfterFirst);

    winEvents.dispatchEvent(pointerEvent("pointerup", { pointerId: 2, clientX: 20, clientY: 20 }));
    expect(winListenerCount).toBe(0);
  });

  it("ignores beginTilePointer while a marquee is active", () => {
    useMarqueeStore.setState({ rect: { left: 0, top: 0, width: 50, height: 50 } });
    beginTilePointer(
      pointerEvent("pointerdown", {
        pointerId: 1,
        clientX: 10,
        clientY: 10,
      }) as unknown as ReactPointerEvent,
      "bm-1",
    );
    expect(winListenerCount).toBe(0);
  });

  it("only releases Escape-cancel click suppression on the initiating pointerId", () => {
    beginTilePointer(
      pointerEvent("pointerdown", {
        pointerId: 1,
        clientX: 10,
        clientY: 10,
      }) as unknown as ReactPointerEvent,
      "bm-1",
    );
    winEvents.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 1, clientX: 40, clientY: 40 }),
    );
    expect(useDragStore.getState().active).toBe(true);

    winEvents.dispatchEvent(keyEvent("Escape"));
    expect(useDragStore.getState().active).toBe(false);

    // Foreign pointer cancel must NOT clear suppression for pointer 1.
    winEvents.dispatchEvent(pointerEvent("pointercancel", { pointerId: 2 }));
    expect(consumeSuppressedClick()).toBe(true);
  });
});

describe("marquee pointerId and re-entrancy guards", () => {
  function makeMarqueeContainer() {
    const tile1 = new FakeElement({
      dataset: { nodeId: "bm-1" },
      rect: { left: 10, top: 10, width: 60, height: 60 },
    });
    const tile2 = new FakeElement({
      dataset: { nodeId: "bm-2" },
      rect: { left: 100, top: 10, width: 60, height: 60 },
    });
    const container = new FakeElement({
      rect: { left: 0, top: 0, width: 800, height: 600 },
      tiles: [tile1, tile2],
    });
    return { container, tile1, tile2 };
  }

  const marqueeDown = (
    container: FakeElement,
    pointerId: number,
    clientX: number,
    clientY: number,
  ) =>
    ({
      button: 0,
      pointerId,
      clientX,
      clientY,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      target: container,
      currentTarget: container,
    }) as unknown as ReactPointerEvent<HTMLElement>;

  it("ignores foreign pointer events and overlapping pointerdown during active marquee", () => {
    const { container } = makeMarqueeContainer();

    beginMarquee(marqueeDown(container, 1, 5, 5));
    const listenersAfterStart = winListenerCount;
    expect(container.scrollListeners).toBe(1);

    // Cross threshold -> marquee becomes active and selects bm-1.
    winEvents.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 1, clientX: 50, clientY: 50 }),
    );
    expect(useMarqueeStore.getState().rect).not.toBeNull();
    expect(useUiStore.getState().selection.ids).toEqual(["bm-1"]);

    // Second pointerdown on container -> ignored, no duplicate listeners.
    beginMarquee(marqueeDown(container, 2, 200, 200));
    expect(winListenerCount).toBe(listenersAfterStart);
    expect(container.scrollListeners).toBe(1);

    // Foreign pointer move/cancel/up -> ignored.
    winEvents.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 2, clientX: 150, clientY: 50 }),
    );
    expect(useUiStore.getState().selection.ids).toEqual(["bm-1"]);

    winEvents.dispatchEvent(pointerEvent("pointercancel", { pointerId: 2 }));
    expect(useMarqueeStore.getState().rect).not.toBeNull();

    winEvents.dispatchEvent(pointerEvent("pointerup", { pointerId: 2, clientX: 150, clientY: 50 }));
    expect(useMarqueeStore.getState().rect).not.toBeNull();

    // Initiating pointer finishes marquee and cleans up all listeners.
    winEvents.dispatchEvent(pointerEvent("pointerup", { pointerId: 1, clientX: 50, clientY: 50 }));
    expect(useMarqueeStore.getState().rect).toBeNull();
    expect(useUiStore.getState().selection.ids).toEqual(["bm-1"]);
    expect(winListenerCount).toBe(0);
    expect(container.scrollListeners).toBe(0);
  });

  it("cleans up a stale pending marquee listener on overlapping pointerdown before threshold", () => {
    const { container } = makeMarqueeContainer();

    beginMarquee(marqueeDown(container, 1, 5, 5));
    const listenersAfterFirst = winListenerCount;
    expect(container.scrollListeners).toBe(1);

    beginMarquee(marqueeDown(container, 2, 20, 20));
    expect(winListenerCount).toBe(listenersAfterFirst);
    expect(container.scrollListeners).toBe(1);

    winEvents.dispatchEvent(pointerEvent("pointerup", { pointerId: 2, clientX: 20, clientY: 20 }));
    expect(winListenerCount).toBe(0);
    expect(container.scrollListeners).toBe(0);
  });

  it("ignores beginMarquee while a drag is active", () => {
    const { container } = makeMarqueeContainer();
    useDragStore.setState({ active: true, ids: ["bm-1"], x: 20, y: 20, target: null });

    beginMarquee(marqueeDown(container, 1, 5, 5));
    expect(winListenerCount).toBe(0);
    expect(container.scrollListeners).toBe(0);
  });
});

describe("handleKeyDown guards during active gestures and Undo modifiers", () => {
  it("ignores page shortcuts while a drag is active", () => {
    useUiStore.setState({ selection: { ids: ["bm-1"] } });
    useDragStore.setState({ active: true, ids: ["bm-1"], x: 20, y: 20, target: null });

    for (const ev of [
      keyEvent("/"),
      keyEvent("k", { metaKey: true, code: "KeyK" }),
      keyEvent("?", { shiftKey: true }),
      keyEvent("a"),
      keyEvent("Delete"),
      keyEvent("Backspace"),
      keyEvent("Escape"),
      keyEvent("a", { metaKey: true, code: "KeyA" }),
      keyEvent("z", { metaKey: true, code: "KeyZ" }),
    ]) {
      handleKeyDown(ev);
      expect(ev.defaultPrevented, ev.key).toBe(false);
    }

    expect(useUiStore.getState().search.open).toBe(false);
    expect(useUiStore.getState().dialog).toBeNull();
    expect(useUiStore.getState().selection.ids).toEqual(["bm-1"]);
    expect(useBookmarksStore.getState().path).toEqual(["root", "folder-1"]);
    expect(undoLastMock).not.toHaveBeenCalled();
  });

  it("ignores page shortcuts while a marquee is active", () => {
    useUiStore.setState({ selection: { ids: ["bm-1"] } });
    useMarqueeStore.setState({ rect: { left: 0, top: 0, width: 40, height: 40 } });

    for (const ev of [
      keyEvent("/"),
      keyEvent("k", { ctrlKey: true, code: "KeyK" }),
      keyEvent("?", { shiftKey: true }),
      keyEvent("g"),
      keyEvent("Delete"),
      keyEvent("Backspace"),
      keyEvent("Escape"),
      keyEvent("z", { ctrlKey: true, code: "KeyZ" }),
    ]) {
      handleKeyDown(ev);
      expect(ev.defaultPrevented, ev.key).toBe(false);
    }

    expect(useUiStore.getState().search.open).toBe(false);
    expect(useUiStore.getState().dialog).toBeNull();
    expect(useUiStore.getState().selection.ids).toEqual(["bm-1"]);
    expect(useBookmarksStore.getState().path).toEqual(["root", "folder-1"]);
    expect(undoLastMock).not.toHaveBeenCalled();
  });

  it("preserves Escape cancellation for active drag and marquee without triggering goUp", () => {
    window.addEventListener("keydown", handleKeyDown);
    try {
      // Active drag cancelled by Escape does not navigate up.
      beginTilePointer(
        pointerEvent("pointerdown", {
          pointerId: 1,
          clientX: 10,
          clientY: 10,
        }) as unknown as ReactPointerEvent,
        "bm-1",
      );
      winEvents.dispatchEvent(
        pointerEvent("pointermove", { pointerId: 1, clientX: 40, clientY: 40 }),
      );
      expect(useDragStore.getState().active).toBe(true);

      const dragEsc = keyEvent("Escape");
      winEvents.dispatchEvent(dragEsc);
      expect(dragEsc.defaultPrevented).toBe(true);
      expect(useDragStore.getState().active).toBe(false);
      expect(useBookmarksStore.getState().path).toEqual(["root", "folder-1"]);
      winEvents.dispatchEvent(
        pointerEvent("pointerup", { pointerId: 1, clientX: 40, clientY: 40 }),
      );

      // Active marquee cancelled by Escape restores initial selection and does not navigate up.
      const tile1 = new FakeElement({
        dataset: { nodeId: "bm-1" },
        rect: { left: 10, top: 10, width: 60, height: 60 },
      });
      const container = new FakeElement({
        rect: { left: 0, top: 0, width: 800, height: 600 },
        tiles: [tile1],
      });
      beginMarquee({
        button: 0,
        pointerId: 3,
        clientX: 5,
        clientY: 5,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        target: container,
        currentTarget: container,
      } as unknown as ReactPointerEvent<HTMLElement>);
      winEvents.dispatchEvent(
        pointerEvent("pointermove", { pointerId: 3, clientX: 50, clientY: 50 }),
      );
      expect(useMarqueeStore.getState().rect).not.toBeNull();

      const marqueeEsc = keyEvent("Escape");
      winEvents.dispatchEvent(marqueeEsc);
      expect(marqueeEsc.defaultPrevented).toBe(true);
      expect(useMarqueeStore.getState().rect).toBeNull();
      expect(useBookmarksStore.getState().path).toEqual(["root", "folder-1"]);
    } finally {
      window.removeEventListener("keydown", handleKeyDown);
    }
  });

  it("does not trigger Undo for Cmd+Option+Z, Ctrl+Meta+Z, AltGr+Z, or IME Cmd+Z", () => {
    // Disable search so AltGr+Z is not absorbed by type-to-search.
    useConfigStore.setState({
      config: { ...DEFAULT_CONFIG, search: { ...DEFAULT_CONFIG.search, enabled: false } },
      loaded: true,
    });

    for (const ev of [
      keyEvent("z", { metaKey: true, altKey: true, code: "KeyZ" }),
      keyEvent("z", { ctrlKey: true, metaKey: true, code: "KeyZ" }),
      keyEvent("z", { ctrlKey: true, altKey: true, code: "KeyZ" }),
      keyEvent("z", { metaKey: true, code: "KeyZ", isComposing: true }),
      keyEvent("z", { metaKey: true, code: "KeyZ", keyCode: 229 }),
    ]) {
      handleKeyDown(ev);
      expect(ev.defaultPrevented).toBe(false);
    }
    expect(undoLastMock).not.toHaveBeenCalled();

    // Valid Cmd+Z and Russian layout Ctrl+я still trigger Undo.
    const validMac = keyEvent("z", { metaKey: true, code: "KeyZ" });
    handleKeyDown(validMac);
    expect(validMac.defaultPrevented).toBe(true);

    const validRu = keyEvent("я", { ctrlKey: true, code: "KeyZ" });
    handleKeyDown(validRu);
    expect(validRu.defaultPrevented).toBe(true);

    expect(undoLastMock).toHaveBeenCalledTimes(2);
  });
});
