import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChromePlatform } from "#app/platform/chrome";

type Listener = (...args: unknown[]) => void;

const CHANGE_EVENTS = [
  "onCreated",
  "onRemoved",
  "onChanged",
  "onMoved",
  "onChildrenReordered",
] as const;

const IMPORT_EVENTS = ["onImportBegan", "onImportEnded"] as const;

type EventName = (typeof CHANGE_EVENTS)[number] | (typeof IMPORT_EVENTS)[number];

function createEvent() {
  const listeners = new Set<Listener>();
  return {
    addListener: vi.fn((listener: Listener) => {
      listeners.add(listener);
    }),
    removeListener: vi.fn((listener: Listener) => {
      listeners.delete(listener);
    }),
    fire: (...args: unknown[]) => {
      for (const listener of [...listeners]) listener(...args);
    },
    listenerCount: () => listeners.size,
  };
}

function createChromeBookmarksMock() {
  const events = {} as Record<EventName, ReturnType<typeof createEvent>>;
  for (const name of [...CHANGE_EVENTS, ...IMPORT_EVENTS]) events[name] = createEvent();
  return {
    events,
    bookmarks: {
      onCreated: events.onCreated,
      onRemoved: events.onRemoved,
      onChanged: events.onChanged,
      onMoved: events.onMoved,
      onChildrenReordered: events.onChildrenReordered,
      onImportBegan: events.onImportBegan,
      onImportEnded: events.onImportEnded,
    } as unknown as typeof chrome.bookmarks,
  };
}

describe("chrome platform bookmark subscribe", () => {
  let events: Record<EventName, ReturnType<typeof createEvent>>;

  beforeEach(() => {
    const mock = createChromeBookmarksMock();
    events = mock.events;
    vi.stubGlobal("chrome", { bookmarks: mock.bookmarks });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("batches events during a bookmark import and reports once when it ends", () => {
    const listener = vi.fn();
    const unsubscribe = createChromePlatform().bookmarks.subscribe(listener);

    events.onCreated.fire("101", { id: "101" });
    expect(listener).toHaveBeenCalledTimes(1);

    events.onImportBegan.fire();
    // 100 events across all change types while the import is running.
    for (const name of CHANGE_EVENTS) {
      for (let i = 0; i < 20; i += 1) events[name].fire();
    }
    expect(listener).toHaveBeenCalledTimes(1);

    events.onImportEnded.fire();
    expect(listener).toHaveBeenCalledTimes(2);

    events.onChanged.fire();
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
  });

  it("removes all listeners and ignores later events after unsubscribe", () => {
    const listener = vi.fn();
    const unsubscribe = createChromePlatform().bookmarks.subscribe(listener);
    const allEvents = [...CHANGE_EVENTS, ...IMPORT_EVENTS];

    for (const name of allEvents) expect(events[name].listenerCount()).toBe(1);

    unsubscribe();

    for (const name of allEvents) expect(events[name].listenerCount()).toBe(0);
    for (const name of IMPORT_EVENTS) events[name].fire();
    for (const name of CHANGE_EVENTS) events[name].fire();
    expect(listener).not.toHaveBeenCalled();
  });
});
