import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, parseBackupJson, TesseraConfigSchema } from "#app/shared/config";

describe("TesseraConfigSchema", () => {
  it("produces expected defaults", () => {
    expect(DEFAULT_CONFIG.layout.maxColumns).toBe(9);
    expect(DEFAULT_CONFIG.icons.folderGrid).toBe("3x3");
    expect(DEFAULT_CONFIG.dock.enabled).toBe(true);
  });

  it("round-trips a backup payload", () => {
    const raw = JSON.stringify({
      app: "tessera",
      exportedAt: "2026-12-11T00:00:00.000Z",
      config: TesseraConfigSchema.parse({ layout: { maxColumns: 7, columnGap: 32, rowGap: 16 } }),
      backgroundDataUrl: null,
    });
    const parsed = parseBackupJson(raw);
    expect(parsed.config.layout.maxColumns).toBe(7);
  });
});
