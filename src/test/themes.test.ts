import { describe, expect, it } from "vitest";
import { resolveRootVars } from "#app/shared/appearance";
import { contrastRatio, hexToRgb } from "#app/shared/color";
import { DEFAULT_CONFIG, parseStoredConfig, TesseraConfigSchema } from "#app/shared/config";
import { BUILTIN_THEMES, getTheme } from "#app/shared/themes";

describe("built-in themes", () => {
  it("have unique ids and cover light, dark, and color kinds and every tile shape", () => {
    const ids = BUILTIN_THEMES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(BUILTIN_THEMES.length).toBeGreaterThanOrEqual(8);
    expect(BUILTIN_THEMES.length).toBeLessThanOrEqual(10);
    expect(new Set(BUILTIN_THEMES.map((t) => t.kind))).toEqual(new Set(["light", "dark", "color"]));
    expect(new Set(BUILTIN_THEMES.map((t) => t.shape))).toEqual(
      new Set(["square", "rounded", "circle"]),
    );
  });

  it("match the declared tile shape with the radius variable", () => {
    for (const theme of BUILTIN_THEMES) {
      const radius = theme.vars["--theme-icon-border-radius"];
      if (theme.shape === "circle") expect(radius, theme.id).toBe("50%");
      else {
        const px = Number.parseFloat(radius);
        if (theme.shape === "square") expect(px, theme.id).toBeLessThanOrEqual(4);
        else expect(px, theme.id).toBeGreaterThanOrEqual(7);
      }
      // Folder previews never become circles: the 3x3 grid would be clipped.
      expect(theme.vars["--theme-folder-border-radius"], theme.id).not.toBe("50%");
    }
  });

  it("are not near-duplicates of each other", () => {
    const signature = (theme: (typeof BUILTIN_THEMES)[number]) => {
      const bg = hexToRgb(theme.vars["--theme-background-color"]);
      return { bg, shape: theme.shape, text: theme.vars["--theme-text-color"] };
    };
    for (const [i, a] of BUILTIN_THEMES.entries()) {
      for (const b of BUILTIN_THEMES.slice(i + 1)) {
        const sa = signature(a);
        const sb = signature(b);
        if (!sa.bg || !sb.bg) throw new Error("theme background must be a hex color");
        const distance = Math.hypot(sa.bg.r - sb.bg.r, sa.bg.g - sb.bg.g, sa.bg.b - sb.bg.b);
        // Close backgrounds are only allowed when the tile shape differs as well.
        expect(distance > 40 || sa.shape !== sb.shape, `${a.id} vs ${b.id}`).toBe(true);
      }
    }
  });

  it("keep label text readable on the base background color", () => {
    for (const theme of BUILTIN_THEMES) {
      const bg = hexToRgb(theme.vars["--theme-background-color"]);
      const fg = hexToRgb(theme.vars["--theme-text-color"]);
      expect(bg && fg, theme.id).toBeTruthy();
      if (bg && fg) expect(contrastRatio(bg, fg), theme.id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("falls back to the default theme for unknown ids and maps removed duplicates", () => {
    expect(getTheme("nope").id).toBe("default-dark");
    expect(getTheme("paper").id).toBe("default-white");
    expect(getTheme("default-grey").id).toBe("default-white");
    expect(getTheme("stone").id).toBe("default-white");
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

  it("keeps the theme's text color on any wallpaper or solid color until a tone is measured", () => {
    for (const backgroundSource of ["theme", "file", "color"] as const) {
      const dark = resolveRootVars(
        TesseraConfigSchema.parse({
          theme: { id: "default-dark", backgroundSource, backgroundColor: "#fdfdfd" },
        }),
      );
      expect(dark["--theme-text-color"], backgroundSource).toBe("#ffffff");
      expect(dark["--theme-text-shadow"]).toBe(
        getTheme("default-dark").vars["--theme-text-shadow"],
      );

      const white = resolveRootVars(
        TesseraConfigSchema.parse({
          theme: { id: "default-white", backgroundSource, backgroundColor: "#111111" },
        }),
      );
      expect(white["--theme-text-color"], backgroundSource).toBe("#202124");
      expect(white["--theme-text-shadow"]).toBe("none");
    }
  });

  it("forces light or dark text when textColorMode asks for it", () => {
    const light = resolveRootVars(
      TesseraConfigSchema.parse({ theme: { id: "default-white", textColorMode: "light" } }),
    );
    expect(light["--theme-text-color"]).toBe("#ffffff");
    expect(light["--theme-text-shadow"]).toContain("rgba(0, 0, 0");

    const dark = resolveRootVars(
      TesseraConfigSchema.parse({
        theme: { id: "default-dark", backgroundSource: "file", textColorMode: "dark" },
      }),
    );
    expect(dark["--theme-text-color"]).toBe("#202124");
    expect(dark["--theme-text-shadow"]).toContain("255, 255, 255");

    const darkOnTheme = resolveRootVars(
      TesseraConfigSchema.parse({ theme: { id: "mint", textColorMode: "dark" } }),
    );
    expect(darkOnTheme["--theme-text-shadow"]).toBe("none");
  });

  it("overrides the theme's tile shape; folder previews of circle tiles stay rounded squares", () => {
    const shaped = (tileShape: "square" | "rounded" | "circle") =>
      resolveRootVars(TesseraConfigSchema.parse({ icons: { tileShape, tileRadius: 30 } }));
    expect(shaped("square")["--theme-icon-border-radius"]).toBe("0%");
    expect(shaped("rounded")["--theme-icon-border-radius"]).toBe("30%");
    expect(shaped("rounded")["--theme-folder-border-radius"]).toBe("30%");
    const circle = shaped("circle");
    expect(circle["--theme-icon-border-radius"]).toBe("50%");
    // A 3×3 preview would be clipped by a circle.
    expect(circle["--theme-folder-border-radius"]).toBe("28%");
    const fromTheme = resolveRootVars(DEFAULT_CONFIG);
    expect(fromTheme["--theme-icon-border-radius"]).toBe(
      getTheme("default-dark").vars["--theme-icon-border-radius"],
    );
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

  it("defaults textColorMode to auto, migrates the old `theme` value, and rejects unknown modes", () => {
    expect(DEFAULT_CONFIG.theme.textColorMode).toBe("auto");
    expect(parseStoredConfig({ theme: { id: "ocean" } }).theme.textColorMode).toBe("auto");
    expect(parseStoredConfig({ theme: { textColorMode: "theme" } }).theme.textColorMode).toBe(
      "auto",
    );
    expect(parseStoredConfig({ theme: { textColorMode: "auto" } }).theme.textColorMode).toBe(
      "auto",
    );
    expect(parseStoredConfig({ theme: { textColorMode: "dark" } }).theme.textColorMode).toBe(
      "dark",
    );
    expect(parseStoredConfig({ theme: { textColorMode: "sepia" } })).toEqual(DEFAULT_CONFIG);
  });

  it("returns clean first-install defaults for missing, non-object, and unknown-version input", () => {
    expect(parseStoredConfig(undefined)).toEqual(DEFAULT_CONFIG);
    expect(parseStoredConfig({})).toEqual(DEFAULT_CONFIG);
    expect(parseStoredConfig("garbage")).toEqual(DEFAULT_CONFIG);
    expect(parseStoredConfig([])).toEqual(DEFAULT_CONFIG);
    expect(parseStoredConfig({ version: 2, language: "ru" })).toEqual(DEFAULT_CONFIG);
  });

  it("recovers all valid fields when one field is corrupted, including explicit false", () => {
    const recovered = parseStoredConfig({
      version: 1,
      language: "ru",
      icons: {
        fetchMissingOnline: false,
        previewFolderContents: false,
        folderBackgroundColor: "not-a-color",
        size: "huge",
      },
      dock: { folderId: "7", enabled: false, align: "left", backgroundColor: "#ABC" },
      theme: { filterColor: "#112233", textColorMode: "theme" },
    });
    expect(recovered.icons.fetchMissingOnline).toBe(false);
    expect(recovered.icons.previewFolderContents).toBe(false);
    expect(recovered.icons.folderBackgroundColor).toBe("#ffffff");
    expect(recovered.icons.size).toBe("medium");
    expect(recovered.language).toBe("ru");
    expect(recovered.dock.enabled).toBe(false);
    expect(recovered.dock.folderId).toBe("7");
    expect(recovered.dock.align).toBe("left");
    expect(recovered.dock.backgroundColor).toBe("#aabbcc");
    expect(recovered.theme.filterColor).toBe("#112233");
    expect(recovered.theme.textColorMode).toBe("auto");
  });

  it("falls back only the invalid color field for every color field", () => {
    const fields = [
      ["icons", "folderBackgroundColor", "#ffffff"],
      ["dock", "backgroundColor", "#222c3f"],
      ["theme", "backgroundColor", "#5f6368"],
      ["theme", "filterColor", "#000000"],
    ] as const;
    for (const [section, key, fallback] of fields) {
      const recovered = parseStoredConfig({
        version: 1,
        language: "ru",
        [section]: { [key]: "garbage" },
      });
      expect(
        (recovered[section] as unknown as Record<string, unknown>)[key],
        `${section}.${key}`,
      ).toBe(fallback);
      expect(recovered.language, `${section}.${key}`).toBe("ru");
    }
  });
});
