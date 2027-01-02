import { describe, expect, it } from "vitest";
import {
  appendSearchKey,
  countColumns,
  type EditShortcutAction,
  focusDestinationAfterNavigation,
  focusTargetAfterNavigation,
  isImeEvent,
  isPrintableKey,
  type KeyLike,
  navigateIndex,
  resolveEditShortcut,
  resolveGlobalKey,
  shouldCloseOverlayOnEscape,
} from "#app/newtab/keyboard";
import { createTranslator } from "#app/shared/i18n";

const press = (key: string, extra: Partial<KeyLike> = {}): KeyLike => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...extra,
});

describe("isPrintableKey", () => {
  it("accepts Latin, Cyrillic, digits, and punctuation", () => {
    for (const key of ["a", "Z", "я", "Ё", "7", ".", "-", "é", "漢"]) {
      expect(isPrintableKey(press(key)), key).toBe(true);
    }
    expect(isPrintableKey(press("A", { shiftKey: true })), "shifted").toBe(true);
  });

  it("rejects named keys, whitespace, and dead keys", () => {
    for (const key of ["Enter", "Escape", "ArrowUp", "Backspace", "Tab", "Shift", "Dead", " "]) {
      expect(isPrintableKey(press(key)), key).toBe(false);
    }
  });

  it("does not hijack ⌘, Ctrl, or Alt shortcuts", () => {
    expect(isPrintableKey(press("c", { metaKey: true }))).toBe(false);
    expect(isPrintableKey(press("c", { ctrlKey: true }))).toBe(false);
    expect(isPrintableKey(press("d", { altKey: true }))).toBe(false);
    expect(isPrintableKey(press("с", { metaKey: true }))).toBe(false);
  });

  it("accepts AltGr (reported as Ctrl+Alt) characters", () => {
    expect(isPrintableKey(press("@", { ctrlKey: true, altKey: true }))).toBe(true);
  });

  it("ignores IME composition", () => {
    expect(isPrintableKey(press("k", { isComposing: true }))).toBe(false);
    expect(isPrintableKey(press("Process", { keyCode: 229 }))).toBe(false);
    expect(isPrintableKey(press("н", { keyCode: 229 }))).toBe(false);
  });
});

describe("resolveGlobalKey", () => {
  const on = { searchEnabled: true };
  const off = { searchEnabled: false };

  it("opens an empty search for / and ⌘K / Ctrl+K", () => {
    const empty = { type: "search", query: "", caret: "select" };
    expect(resolveGlobalKey(press("/"), on)).toMatchObject({ type: "search", query: "" });
    expect(resolveGlobalKey(press("k", { metaKey: true }), on)).toEqual(empty);
    expect(resolveGlobalKey(press("K", { ctrlKey: true }), on)).toEqual(empty);
  });

  it("keeps ⌘K working on a Russian layout (physical key)", () => {
    expect(resolveGlobalKey(press("л", { metaKey: true, code: "KeyK" }), on)).toMatchObject({
      type: "search",
      query: "",
    });
  });

  it("opens search prefilled with the typed character", () => {
    expect(resolveGlobalKey(press("g"), on)).toEqual({ type: "search", query: "g", caret: "end" });
    expect(resolveGlobalKey(press("п"), on)).toEqual({ type: "search", query: "п", caret: "end" });
  });

  it("opens the shortcuts sheet for ? and never mistakes it for a search character", () => {
    expect(resolveGlobalKey(press("?", { shiftKey: true }), on)).toEqual({ type: "shortcuts" });
    expect(resolveGlobalKey(press("?", { shiftKey: true }), off)).toEqual({ type: "shortcuts" });
    expect(resolveGlobalKey(press("/"), on)).not.toEqual({ type: "shortcuts" });
  });

  it("does nothing for modifier shortcuts, named keys, and IME input", () => {
    for (const event of [
      press("c", { metaKey: true }),
      press("z", { ctrlKey: true }),
      press("/", { metaKey: true }),
      press("?", { ctrlKey: true }),
      press("k", { metaKey: true, altKey: true }),
      press("Enter"),
      press(" "),
      press("Escape"),
      press("a", { isComposing: true }),
    ]) {
      expect(resolveGlobalKey(event, on), event.key).toBeNull();
    }
  });

  it("leaves everything but ? alone when search is turned off", () => {
    expect(resolveGlobalKey(press("/"), off)).toBeNull();
    expect(resolveGlobalKey(press("g"), off)).toBeNull();
    expect(resolveGlobalKey(press("k", { metaKey: true }), off)).toBeNull();
  });
});

describe("lazy overlay keyboard buffering", () => {
  it("appends printable characters and removes the last code point on Backspace", () => {
    let query = "к";
    for (const key of ["о", "т"]) {
      query = appendSearchKey(query, press(key)) ?? query;
    }
    expect(query).toBe("кот");
    expect(appendSearchKey(query, press(" "))).toBe("кот ");
    expect(appendSearchKey(query, press("Backspace"))).toBe("ко");
    expect(appendSearchKey("😀", press("Backspace"))).toBe("");
    expect(appendSearchKey("", press("Backspace"))).toBe("");
  });

  it("ignores IME composition, shortcuts, whitespace controls, and named keys", () => {
    for (const event of [
      press("a", { isComposing: true }),
      press("a", { keyCode: 229 }),
      press("a", { metaKey: true }),
      press("a", { ctrlKey: true }),
      press(" ", { metaKey: true }),
      press("Backspace", { metaKey: true }),
      press("Backspace", { ctrlKey: true }),
      press("Backspace", { altKey: true }),
      press("Backspace", { isComposing: true }),
      press("ArrowDown"),
      press("Enter"),
      press("Tab"),
    ]) {
      expect(appendSearchKey("q", event), event.key).toBeNull();
    }
  });

  it("closes on Escape only before the lazy overlay is mounted and never during IME", () => {
    expect(shouldCloseOverlayOnEscape(press("Escape"), "menu", false)).toBe(true);
    expect(shouldCloseOverlayOnEscape(press("Escape"), "dialog", false)).toBe(true);
    expect(shouldCloseOverlayOnEscape(press("Escape"), "search", false)).toBe(true);

    expect(shouldCloseOverlayOnEscape(press("Escape"), "dialog", true)).toBe(false);
    expect(shouldCloseOverlayOnEscape(press("Escape"), "search", true)).toBe(false);
    expect(shouldCloseOverlayOnEscape(press("Enter"), "dialog", false)).toBe(false);
    expect(shouldCloseOverlayOnEscape(press("Escape"), null, false)).toBe(false);

    const composing = press("Escape", { isComposing: true });
    expect(isImeEvent(composing)).toBe(true);
    expect(shouldCloseOverlayOnEscape(composing, "dialog", false)).toBe(false);
    expect(shouldCloseOverlayOnEscape(press("Escape", { keyCode: 229 }), "search", false)).toBe(
      false,
    );
  });
});

describe("resolveEditShortcut", () => {
  it("matches Latin A/X/C/V/Z by character or physical key under Ctrl and Meta", () => {
    expect(resolveEditShortcut(press("a", { ctrlKey: true }))).toBe("selectAll");
    expect(resolveEditShortcut(press("x", { metaKey: true, code: "KeyX" }))).toBe("cut");
    expect(resolveEditShortcut(press("C", { ctrlKey: true, code: "KeyC" }))).toBe("copy");
    expect(resolveEditShortcut(press("v", { metaKey: true, code: "KeyV" }))).toBe("paste");
    expect(resolveEditShortcut(press("z", { metaKey: true, code: "KeyZ" }))).toBe("undo");
    expect(resolveEditShortcut(press("Z", { ctrlKey: true, code: "KeyZ" }))).toBe("undo");
    expect(resolveEditShortcut(press("c", { ctrlKey: true, code: "KeyJ" }))).toBe("copy");
  });

  it("matches Russian ф, ч, с, м, я by physical key under Ctrl and Meta", () => {
    const cases: [string, string, EditShortcutAction][] = [
      ["ф", "KeyA", "selectAll"],
      ["ч", "KeyX", "cut"],
      ["с", "KeyC", "copy"],
      ["м", "KeyV", "paste"],
      ["я", "KeyZ", "undo"],
    ];
    for (const [key, code, action] of cases) {
      expect(resolveEditShortcut(press(key, { ctrlKey: true, code })), key).toBe(action);
      expect(resolveEditShortcut(press(key, { metaKey: true, code })), key).toBe(action);
      expect(resolveEditShortcut(press(key.toUpperCase(), { ctrlKey: true, code })), key).toBe(
        action,
      );
    }
  });

  it("ignores extra modifiers, Ctrl+Meta together, IME composition, and other keys", () => {
    for (const event of [
      press("ф", { ctrlKey: true, altKey: true, code: "KeyA" }),
      press("a", { metaKey: true, altKey: true }),
      press("a", { ctrlKey: true, shiftKey: true }),
      press("a", { ctrlKey: true, metaKey: true }),
      press("ф", { ctrlKey: true, code: "KeyA", isComposing: true }),
      press("a", { ctrlKey: true, keyCode: 229 }),
      press("z", { metaKey: true, altKey: true, code: "KeyZ" }),
      press("z", { ctrlKey: true, altKey: true, code: "KeyZ" }),
      press("z", { ctrlKey: true, metaKey: true, code: "KeyZ" }),
      press("z", { metaKey: true, shiftKey: true, code: "KeyZ" }),
      press("z", { metaKey: true, code: "KeyZ", isComposing: true }),
      press("z", { metaKey: true, code: "KeyZ", keyCode: 229 }),
      press("a"),
      press("b", { ctrlKey: true, code: "KeyB" }),
    ]) {
      expect(resolveEditShortcut(event), event.key).toBeNull();
    }
  });
});

describe("countColumns", () => {
  it("counts the leading tiles that share a row", () => {
    expect(countColumns([10, 10, 10, 10, 120, 120])).toBe(4);
    expect(countColumns([10.4, 10, 9.6, 130])).toBe(3);
  });
  it("handles a single row, a single tile, and no tiles", () => {
    expect(countColumns([5, 5, 5])).toBe(3);
    expect(countColumns([5])).toBe(1);
    expect(countColumns([])).toBe(1);
  });
});

describe("navigateIndex", () => {
  const COLUMNS = 3;
  const LONE_LAST_TILE_COUNT = 2 * COLUMNS + 1;
  const PARTIAL_ROW_TILE_COUNT = 2 * COLUMNS + 2;
  const go = (key: Parameters<typeof navigateIndex>[0], from: number, toEnds = false) =>
    navigateIndex(key, from, LONE_LAST_TILE_COUNT, COLUMNS, toEnds);

  it("moves by one horizontally without wrapping", () => {
    expect(go("ArrowRight", 0)).toBe(1);
    expect(go("ArrowRight", 6)).toBe(6);
    expect(go("ArrowLeft", 4)).toBe(3);
    expect(go("ArrowLeft", 0)).toBe(0);
  });

  it("stops horizontal movement at row edges", () => {
    expect(go("ArrowRight", 2)).toBe(2);
    expect(go("ArrowLeft", 3)).toBe(3);
    expect(go("ArrowRight", 5)).toBe(5);
    expect(go("ArrowLeft", 6)).toBe(6);
    expect(go("ArrowRight", 6)).toBe(6);
  });

  it("stops horizontal movement at the edges of a partial last row", () => {
    const partial = (key: Parameters<typeof navigateIndex>[0], from: number) =>
      navigateIndex(key, from, PARTIAL_ROW_TILE_COUNT, COLUMNS);
    expect(partial("ArrowRight", 7)).toBe(7);
    expect(partial("ArrowLeft", 6)).toBe(6);
    expect(partial("ArrowRight", 6)).toBe(7);
    expect(partial("ArrowLeft", 7)).toBe(6);
  });

  it("moves by a full row vertically and stays at the edges", () => {
    expect(go("ArrowDown", 1)).toBe(4);
    expect(go("ArrowDown", 4)).toBe(6);
    expect(go("ArrowUp", 4)).toBe(1);
    expect(go("ArrowUp", 1)).toBe(1);
    expect(go("ArrowDown", 6)).toBe(6);
  });

  it("drops onto the last tile when the row below is shorter", () => {
    expect(go("ArrowDown", 5)).toBe(6);
    expect(go("ArrowDown", 3)).toBe(6);
    expect(go("ArrowDown", 2)).toBe(5);
  });

  it("jumps to row ends with Home/End and to the first/last tile with ⌘/Ctrl", () => {
    expect(go("Home", 4)).toBe(3);
    expect(go("End", 4)).toBe(5);
    expect(go("End", 6)).toBe(6);
    expect(go("Home", 6)).toBe(6);
    expect(go("Home", 4, true)).toBe(0);
    expect(go("End", 1, true)).toBe(6);
  });

  it("works for a single row and a single column", () => {
    expect(navigateIndex("ArrowDown", 1, 4, 4)).toBe(1);
    expect(navigateIndex("ArrowRight", 1, 4, 4)).toBe(2);
    expect(navigateIndex("ArrowRight", 3, 4, 4)).toBe(3);
    expect(navigateIndex("ArrowLeft", 0, 4, 4)).toBe(0);
    expect(navigateIndex("ArrowDown", 1, 4, 1)).toBe(2);
    expect(navigateIndex("ArrowUp", 0, 4, 1)).toBe(0);
    expect(navigateIndex("ArrowRight", 1, 4, 1)).toBe(1);
    expect(navigateIndex("ArrowLeft", 1, 4, 1)).toBe(1);
    expect(navigateIndex("ArrowRight", 0, 0, 3)).toBe(-1);
  });

  it("treats more columns than tiles as one row", () => {
    expect(navigateIndex("End", 0, 2, 9)).toBe(1);
    expect(navigateIndex("ArrowDown", 0, 2, 9)).toBe(0);
  });
});

describe("focusTargetAfterNavigation", () => {
  it("focuses the first tile when entering a folder", () => {
    expect(focusTargetAfterNavigation(["root"], ["root", "dev"], ["a", "b"])).toBe("a");
    expect(focusTargetAfterNavigation(["root"], ["root", "dev"], [])).toBeNull();
  });

  it("targets the empty-folder container instead of dropping focus on <body>", () => {
    expect(focusDestinationAfterNavigation(["root"], ["root", "empty"], [])).toEqual({
      kind: "empty",
    });
    expect(focusDestinationAfterNavigation(["root"], ["root", "empty"], [], true)).toEqual({
      kind: "empty",
    });
    expect(focusDestinationAfterNavigation(["root"], ["root", "dev"], ["a"], true)).toEqual({
      kind: "tile",
      id: "a",
    });
    expect(focusDestinationAfterNavigation(["root"], ["other"], [])).toBeNull();
  });

  it("focuses the folder just left when going up one level or several", () => {
    expect(focusTargetAfterNavigation(["root", "dev"], ["root"], ["x", "dev"])).toBe("dev");
    expect(focusTargetAfterNavigation(["root", "dev", "css"], ["root"], ["x", "dev"])).toBe("dev");
    expect(focusTargetAfterNavigation(["root", "dev", "css"], ["root", "dev"], ["css"])).toBe(
      "css",
    );
  });

  it("leaves focus alone for root switches and repaired paths", () => {
    expect(focusTargetAfterNavigation(["a"], ["b"], ["x"])).toBeNull();
    expect(focusTargetAfterNavigation(["root", "dev"], ["root", "reading"], ["x"])).toBeNull();
    expect(focusTargetAfterNavigation(["root", "gone"], ["root"], ["x"])).toBeNull();
    expect(focusTargetAfterNavigation(["root"], ["root"], ["x"])).toBeNull();
  });

  it("focuses the first tile of a folder explicitly chosen on another branch", () => {
    expect(focusTargetAfterNavigation(["root", "dev"], ["root", "reading"], ["a", "b"], true)).toBe(
      "a",
    );
    expect(focusTargetAfterNavigation(["root", "dev"], ["root", "reading"], [], true)).toBeNull();
    expect(focusTargetAfterNavigation(["root", "dev"], ["root", "dev"], ["a"], true)).toBe("a");
  });
});

describe("folder tile label plural forms", () => {
  const label = (locale: "en" | "ru", count: number) =>
    createTranslator(locale)("tile.folderLabel", { title: "Dev", count });

  it("uses English singular and plural", () => {
    expect(label("en", 1)).toBe("Dev, folder, 1 bookmark");
    expect(label("en", 0)).toBe("Dev, folder, empty");
    expect(label("en", 17)).toBe("Dev, folder, 17 bookmarks");
  });

  it("uses all three Russian forms", () => {
    expect(label("ru", 0)).toBe("Dev, папка, пусто");
    expect(label("ru", 1)).toBe("Dev, папка, 1 закладка");
    expect(label("ru", 2)).toBe("Dev, папка, 2 закладки");
    expect(label("ru", 4)).toBe("Dev, папка, 4 закладки");
    expect(label("ru", 5)).toBe("Dev, папка, 5 закладок");
    expect(label("ru", 11)).toBe("Dev, папка, 11 закладок");
    expect(label("ru", 12)).toBe("Dev, папка, 12 закладок");
    expect(label("ru", 17)).toBe("Dev, папка, 17 закладок");
    expect(label("ru", 21)).toBe("Dev, папка, 21 закладка");
    expect(label("ru", 22)).toBe("Dev, папка, 22 закладки");
    expect(label("ru", 100)).toBe("Dev, папка, 100 закладок");
    expect(label("ru", 101)).toBe("Dev, папка, 101 закладка");
  });
});
