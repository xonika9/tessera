import { describe, expect, it } from "vitest";
import { shortcutLabel } from "#app/newtab/menus";

describe("context menu shortcuts", () => {
  it("uses ⌘ glyphs on macOS and Ctrl elsewhere", () => {
    expect(
      ["cut", "copy", "paste", "delete"].map((id) => shortcutLabel(id as "cut", true)),
    ).toEqual(["⌘X", "⌘C", "⌘V", "⌫"]);
    expect(shortcutLabel("copy", false)).toBe("Ctrl+C");
    expect(shortcutLabel("delete", false)).toBe("Del");
  });
});
