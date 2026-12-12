import { z } from "zod";

export const IconSizeSchema = z.enum(["small", "medium", "large"]);

export const BackgroundSourceSchema = z.enum(["theme", "file", "color"]);

export const BlendModeSchema = z.enum([
  "normal",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
]);

/**
 * Text color of labels, the top bar, and the dock over the background:
 * `theme` uses the selected theme's own text color and shadow; `light`/`dark` force it.
 */
export const TextColorModeSchema = z.enum(["theme", "light", "dark"]);
export type TextColorMode = z.infer<typeof TextColorModeSchema>;

export const TesseraConfigSchema = z.object({
  version: z.literal(1).default(1),
  layout: z
    .object({
      maxColumns: z.number().int().min(3).max(16).default(9),
      columnGap: z.number().int().min(0).max(120).default(46),
      rowGap: z.number().int().min(0).max(120).default(16),
    })
    .default({ maxColumns: 9, columnGap: 46, rowGap: 16 }),
  icons: z
    .object({
      size: IconSizeSchema.default("medium"),
      previewFolderContents: z.boolean().default(true),
      folderGrid: z.enum(["2x2", "3x3"]).default("3x3"),
      folderBackgroundColor: z.string().default("#ffffff"),
      folderBackgroundOpacity: z.number().min(0).max(1).default(0.85),
      /** Ask a public favicon service for sites the browser has no icon for (public hosts only). */
      fetchMissingOnline: z.boolean().default(true),
      /** Tile outline: the theme's own, or forced square / rounded (`tileRadius`) / circle. */
      tileShape: z.enum(["theme", "square", "rounded", "circle"]).default("theme"),
      /** Corner radius of `rounded` tiles, in percent of the tile size. */
      tileRadius: z.number().min(0).max(40).default(22),
      /** Shape of the folder glyph that stands for a nested folder in folder previews. */
      folderGlyphShape: z.enum(["circle", "rounded", "square"]).default("circle"),
      /**
       * Favicon tiles: `plain` — the favicon on a white tile; `adaptive` — large icons on
       * their own opaque plate fill the whole tile, the rest sit on a white tile.
       */
      tileStyle: z.enum(["plain", "adaptive"]).default("adaptive"),
      /** Favicons in folder previews: `full` cell, on a `plain` white cell, or `adaptive`. */
      miniStyle: z.enum(["full", "plain", "adaptive"]).default("adaptive"),
    })
    .default({
      size: "medium",
      previewFolderContents: true,
      folderGrid: "3x3",
      folderBackgroundColor: "#ffffff",
      folderBackgroundOpacity: 0.85,
      fetchMissingOnline: true,
      tileShape: "theme",
      tileRadius: 22,
      folderGlyphShape: "circle",
      tileStyle: "adaptive",
      miniStyle: "adaptive",
    }),
  dock: z
    .object({
      enabled: z.boolean().default(true),
      folderId: z.string().default("2"),
      align: z.enum(["center", "left"]).default("center"),
      doubleClickOpensFolder: z.boolean().default(true),
      backgroundSource: z.enum(["theme", "color"]).default("theme"),
      backgroundColor: z.string().default("#222c3f"),
      backgroundOpacity: z.number().min(0).max(1).default(0.25),
    })
    .default({
      enabled: true,
      folderId: "2",
      align: "center",
      doubleClickOpensFolder: true,
      backgroundSource: "theme",
      backgroundColor: "#222c3f",
      backgroundOpacity: 0.25,
    }),
  theme: z
    .object({
      id: z.string().default("default-dark"),
      backgroundSource: BackgroundSourceSchema.default("theme"),
      backgroundColor: z.string().default("#5f6368"),
      backgroundFileName: z.string().nullable().default(null),
      filterActive: z.boolean().default(false),
      filterColor: z.string().default("#000000"),
      filterOpacity: z.number().min(0).max(1).default(0.25),
      filterBlendMode: BlendModeSchema.default("normal"),
      textColorMode: TextColorModeSchema.default("theme"),
    })
    .default({
      id: "default-dark",
      backgroundSource: "theme",
      backgroundColor: "#5f6368",
      backgroundFileName: null,
      filterActive: false,
      filterColor: "#000000",
      filterOpacity: 0.25,
      filterBlendMode: "normal",
      textColorMode: "theme",
    }),
  search: z
    .object({
      enabled: z.boolean().default(true),
      openInNewTab: z.boolean().default(false),
    })
    .default({ enabled: true, openInNewTab: false }),
  /** `auto` follows the browser UI language (RU → Russian, anything else → English). */
  language: z.enum(["auto", "en", "ru"]).default("auto"),
  popup: z
    .object({
      /** Folder that "Bookmark current tab" saves into (last used). */
      folderId: z.string().default("1"),
    })
    .default({ folderId: "1" }),
});

export type TesseraConfig = z.infer<typeof TesseraConfigSchema>;

export const BackupPayloadSchema = z.object({
  app: z.literal("tessera"),
  exportedAt: z.string(),
  config: TesseraConfigSchema,
  backgroundDataUrl: z
    .string()
    .regex(/^data:image\/[\w.+-]+;base64,/, "wallpaper must be a base64 image data URL")
    .nullable()
    .optional(),
  /** Custom tile images keyed by bookmark id, as base64 image data URLs. */
  customIcons: z
    .record(
      z.string(),
      z.string().regex(/^data:image\/[\w.+-]+;base64,/, "icons must be base64 image data URLs"),
    )
    .optional(),
  /**
   * Bookmark URL of each custom icon (same keys as `customIcons`). Restore matches by
   * URL first, so icons survive a move to another browser where bookmark ids differ.
   */
  customIconUrls: z.record(z.string(), z.string()).optional(),
});

export type BackupPayload = z.infer<typeof BackupPayloadSchema>;

export const DEFAULT_CONFIG: TesseraConfig = TesseraConfigSchema.parse({});

/** Validates a persisted config; anything invalid or missing falls back to defaults. */
export function parseStoredConfig(raw: unknown): TesseraConfig {
  if (raw === null || raw === undefined) return DEFAULT_CONFIG;
  const result = TesseraConfigSchema.safeParse(raw);
  return result.success ? result.data : DEFAULT_CONFIG;
}

export const CONFIG_STORAGE_KEY = "config";

export function parseBackupJson(raw: string): BackupPayload {
  return BackupPayloadSchema.parse(JSON.parse(raw));
}
