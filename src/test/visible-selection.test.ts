import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { beginTilePointer, useDragStore } from "#app/newtab/dnd/drag-controller";
import { openTileMenu } from "#app/newtab/menus";
import { startBookmarksSync, useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import { DEFAULT_CONFIG, type TesseraConfig } from "#app/shared/config";
import { byTitle } from "#app/test/helpers";

class FakeElement {
  dataset: Record<string, string>;
  constructor(id: string) {
    this.dataset = { nodeId: id, kind: "bookmark" };
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 10, height: 10 };
  }
}

let stop: () => void;
let events: EventTarget;
let github: string;
let mail: string;
let personal: string;

const setConfig = (change: (config: TesseraConfig) => TesseraConfig) =>
  useConfigStore.setState((state) => ({ config: change(state.config) }));
const hideDock = () => setConfig((c) => ({ ...c, dock: { ...c.dock, enabled: false } }));
const selection = () => useUiStore.getState().selection.ids;

beforeEach(async () => {
  events = new EventTarget();
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("window", {
    location: { search: "?mock=1", hash: "" },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    setTimeout,
    clearTimeout,
  });
  vi.stubGlobal("document", {
    body: { classList: { add() {}, remove() {} } },
    querySelector: () => null,
  });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  useConfigStore.setState({ config: DEFAULT_CONFIG });
  useBookmarksStore.setState({ loaded: false, path: [] });
  stop = startBookmarksSync();
  await vi.waitFor(() => expect(useBookmarksStore.getState().loaded).toBe(true));
  const { index } = useBookmarksStore.getState();
  github = byTitle(index, "GitHub").id;
  mail = byTitle(index, "Mail").id;
  personal = byTitle(index, "Personal").id;
  useUiStore.setState({ menu: null, selection: { ids: [mail, github, personal] } });
});

afterEach(() => {
  stop();
  useUiStore.setState({ menu: null, selection: { ids: [] } });
  useConfigStore.setState({ config: DEFAULT_CONFIG });
  vi.unstubAllGlobals();
});

describe("selection of tiles that left the screen", () => {
  it("drops dock tiles when the dock is hidden, narrowed, or shows another folder", () => {
    setConfig((c) => ({ ...c, layout: { ...c.layout, maxColumns: 3 } }));
    expect(selection()).toEqual([mail, github]);
    hideDock();
    expect(selection()).toEqual([github]);

    setConfig((c) => ({ ...c, dock: { ...c.dock, enabled: true } }));
    useUiStore.getState().select([mail, github]);
    setConfig((c) => ({ ...c, dock: { ...c.dock, folderId: "3" } }));
    expect(selection()).toEqual([github]);
  });

  it("a tile menu and a drag skip hidden ids even if the selection still has them", () => {
    hideDock();
    useUiStore.getState().select([mail, github]);
    openTileMenu(new FakeElement(github) as unknown as HTMLElement, "1");
    expect(useUiStore.getState().menu).toMatchObject({ ids: [github], targetId: github });

    beginTilePointer(
      { button: 0, clientX: 0, clientY: 0 } as Parameters<typeof beginTilePointer>[0],
      github,
    );
    events.dispatchEvent(Object.assign(new Event("pointermove"), { clientX: 50, clientY: 50 }));
    expect(useDragStore.getState()).toMatchObject({ active: true, ids: [github] });
    events.dispatchEvent(new Event("pointercancel"));
    expect(useDragStore.getState().active).toBe(false);
  });
});
