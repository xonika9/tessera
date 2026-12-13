import { describe, expect, it } from "vitest";
import {
  countColumns,
  focusTargetAfterNavigation,
  isPrintableKey,
  type KeyLike,
  navigateIndex,
  resolveGlobalKey,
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
  // 7 tiles in 3 columns:  0 1 2 / 3 4 5 / 6
  const go = (key: Parameters<typeof navigateIndex>[0], from: number, toEnds = false) =>
    navigateIndex(key, from, 7, 3, toEnds);

  it("moves by one horizontally without wrapping", () => {
    expect(go("ArrowRight", 0)).toBe(1);
    expect(go("ArrowRight", 6)).toBe(6);
    expect(go("ArrowLeft", 4)).toBe(3);
    expect(go("ArrowLeft", 0)).toBe(0);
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
    expect(navigateIndex("ArrowDown", 1, 4, 1)).toBe(2);
    expect(navigateIndex("ArrowUp", 0, 4, 1)).toBe(0);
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

  it("focuses the folder just left when going up one level or several", () => {
    expect(focusTargetAfterNavigation(["root", "dev"], ["root"], ["x", "dev"])).toBe("dev");
    expect(focusTargetAfterNavigation(["root", "dev", "css"], ["root"], ["x", "dev"])).toBe("dev");
    expect(focusTargetAfterNavigation(["root", "dev", "css"], ["root", "dev"], ["css"])).toBe(
      "css",
    );
  });

  it("leaves focus alone for root switches and repaired paths", () => {
    expect(focusTargetAfterNavigation(["a"], ["b"], ["x"])).toBeNull();
    expect(focusTargetAfterNavigation(["root", "gone"], ["root"], ["x"])).toBeNull();
    expect(focusTargetAfterNavigation(["root"], ["root"], ["x"])).toBeNull();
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
