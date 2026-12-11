import { describe, expect, it } from "vitest";
import { resolveRootVars } from "#app/shared/appearance";
import { contrastRatio, hexToRgb } from "#app/shared/color";
import { DEFAULT_CONFIG, parseStoredConfig, TesseraConfigSchema } from "#app/shared/config";
import { BUILTIN_THEMES, getTheme } from "#app/shared/themes";

describe("built-in themes", () => {
  it("have unique ids and cover light, grey, dark, and color kinds", () => {
    const ids = BUILTIN_THEMES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(BUILTIN_THEMES.map((t) => t.kind))).toEqual(
      new Set(["light", "grey", "dark", "color"]),
    );
  });

  it("keep label text readable on the base background color", () => {
    for (const theme of BUILTIN_THEMES) {
      const bg = hexToRgb(theme.vars["--theme-background-color"]);
      const fg = hexToRgb(theme.vars["--theme-text-color"]);
      expect(bg && fg, theme.id).toBeTruthy();
      if (bg && fg) expect(contrastRatio(bg, fg), theme.id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("falls back to the default theme for unknown ids", () => {
    expect(getTheme("nope").id).toBe("default-dark");
  });
});

describe("resolveRootVars", () => {
  it("sets the icon size and theme vars", () => {
    const vars = resolveRootVars(
      TesseraConfigSchema.parse({ icons: { size: "large" }, theme: { id: "ocean" } }),
    );
    expect(vars["--bookmark-icon-size"]).toBe("96px");
    expect(vars["--theme-background-color"]).toBe("#1e5f8c");
  });

  it("picks readable text for a custom background color", () => {
    const vars = resolveRootVars(
      TesseraConfigSchema.parse({
        theme: { id: "default-dark", backgroundSource: "color", backgroundColor: "#fdfdfd" },
      }),
    );
    expect(vars["--theme-text-color"]).toBe("#202124");
  });

  it("switches text to dark on a light uploaded wallpaper, unless a filter darkens it", () => {
    const light = TesseraConfigSchema.parse({ theme: { backgroundSource: "file" } });
    const lightVars = resolveRootVars(light, { wallpaperColor: "#f3eee6" });
    expect(lightVars["--theme-text-color"]).toBe("#202124");
    expect(lightVars["--theme-text-shadow"]).toContain("255, 255, 255");

    const filtered = TesseraConfigSchema.parse({
      theme: {
        backgroundSource: "file",
        filterActive: true,
        filterColor: "#000000",
        filterOpacity: 0.7,
        filterBlendMode: "normal",
      },
    });
    expect(resolveRootVars(filtered, { wallpaperColor: "#f3eee6" })["--theme-text-color"]).toBe(
      "#ffffff",
    );
    // Not analyzed yet → the theme's own text color.
    expect(resolveRootVars(light)["--theme-text-color"]).toBe("#ffffff");
  });
});

describe("parseStoredConfig", () => {
  it("returns defaults for missing or invalid input", () => {
    expect(parseStoredConfig(null)).toEqual(DEFAULT_CONFIG);
    expect(parseStoredConfig({ layout: { maxColumns: 999 } })).toEqual(DEFAULT_CONFIG);
  });

  it("fills partial objects with defaults", () => {
    expect(parseStoredConfig({ icons: { size: "small" } }).icons.folderGrid).toBe("3x3");
  });
});
