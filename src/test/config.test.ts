import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, type TesseraConfig, TesseraConfigSchema } from "#app/shared/config";

const COLOR_FIELDS = [
  ["icons", "folderBackgroundColor", "#ffffff"],
  ["dock", "backgroundColor", "#222c3f"],
  ["theme", "backgroundColor", "#5f6368"],
  ["theme", "filterColor", "#000000"],
] as const;

type ColorField = (typeof COLOR_FIELDS)[number];

const withColor = ([section, key]: ColorField, value: unknown) => ({
  [section]: { [key]: value },
});

const readColor = (config: TesseraConfig, [section, key]: ColorField) =>
  (config[section] as unknown as Record<string, unknown>)[key];

describe("TesseraConfigSchema", () => {
  it("produces expected defaults", () => {
    expect(DEFAULT_CONFIG.layout.maxColumns).toBe(9);
    expect(DEFAULT_CONFIG.icons.folderGrid).toBe("3x3");
    expect(DEFAULT_CONFIG.dock.enabled).toBe(true);
    expect(DEFAULT_CONFIG.icons.fetchMissingOnline).toBe(true);
  });

  it("uses clean first-install defaults for every color field", () => {
    const fresh = TesseraConfigSchema.parse({});
    expect(fresh).toEqual(DEFAULT_CONFIG);
    for (const field of COLOR_FIELDS) {
      const label = `${field[0]}.${field[1]}`;
      expect(readColor(fresh, field), label).toBe(field[2]);
    }
  });

  it("accepts short and full hex colors and normalizes case and prefix", () => {
    const inputs = [
      ["#A1B2C3", "#a1b2c3"],
      ["a1b2c3", "#a1b2c3"],
      ["#AbC", "#aabbcc"],
      ["DeF", "#ddeeff"],
      [" #123456 ", "#123456"],
    ] as const;
    for (const field of COLOR_FIELDS) {
      for (const [input, expected] of inputs) {
        const parsed = TesseraConfigSchema.parse(withColor(field, input));
        expect(readColor(parsed, field), `${field.join(".")} <- ${input}`).toBe(expected);
      }
    }
  });

  it("rejects empty and malformed color values in every color field", () => {
    const invalid = [
      "",
      "   ",
      "garbage",
      "#12",
      "#1234",
      "#12345",
      "#gggggg",
      "rgb(0, 0, 0)",
      "red",
      null,
      42,
    ] as unknown[];
    for (const field of COLOR_FIELDS) {
      for (const value of invalid) {
        const result = TesseraConfigSchema.safeParse(withColor(field, value));
        expect(result.success, `${field.join(".")} <- ${JSON.stringify(value)}`).toBe(false);
      }
    }
  });

  it("enables the online favicon fallback for configs saved before it existed", () => {
    const legacy = TesseraConfigSchema.parse({ icons: { size: "small", folderGrid: "2x2" } });
    expect(legacy.icons.fetchMissingOnline).toBe(true);
    const off = TesseraConfigSchema.parse({ icons: { fetchMissingOnline: false } });
    expect(off.icons.fetchMissingOnline).toBe(false);
  });
});
