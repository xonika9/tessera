import { z } from "zod";
import { normalizeHexColor } from "#app/shared/color";
import { DEFAULT_THEME_ID } from "#app/shared/themes";

// MV3 CSP forbids `new Function`, so disable Zod's JIT probe before any schema is constructed.
z.config({ jitless: true });

const IconSizeSchema = z.enum(["small", "medium", "large"]);
/** Bounds for persisted identifiers and names so a crafted backup cannot carry huge strings. */
const MAX_CONFIG_ID_LENGTH = 512;
const MAX_THEME_ID_LENGTH = 128;
const MAX_BACKGROUND_FILE_NAME_LENGTH = 1024;
/** Generous cap on custom icons in one backup (normal backups have at most one per bookmark). */
export const MAX_BACKUP_CUSTOM_ICONS = 5000;

const HexColorSchema = z.string().transform((value, ctx) => {
  const normalized = normalizeHexColor(value);
  if (!normalized) {
    ctx.addIssue({ code: "custom", message: "must be a hex color" });
    return z.NEVER;
  }
  return normalized;
});

const BackgroundSourceSchema = z.enum(["theme", "file", "color"]);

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
 * `auto` uses the selected theme's own text on the theme's background and picks light or dark
 * from the wallpaper's brightness on an uploaded file or a solid color; `light`/`dark` force it.
 * Configs saved before `auto` existed hold `theme` (always the theme's text); they become `auto`.
 */
export const TEXT_COLOR_MODES = ["auto", "light", "dark"] as const;
const migrateLegacyTextColorMode = (value: unknown) => (value === "theme" ? "auto" : value);
const TextColorModeSchema = z.preprocess(migrateLegacyTextColorMode, z.enum(TEXT_COLOR_MODES));

export const TesseraConfigSchema = z.object({
  version: z.literal(1).default(1),
  layout: z
    .object({
      maxColumns: z.number().int().min(3).max(16).default(9),
      columnGap: z.number().int().min(0).max(120).default(46),
      rowGap: z.number().int().min(0).max(120).default(16),
    })
    .prefault({}),
  icons: z
    .object({
      size: IconSizeSchema.default("medium"),
      previewFolderContents: z.boolean().default(true),
      folderGrid: z.enum(["2x2", "3x3"]).default("3x3"),
      folderBackgroundColor: HexColorSchema.default("#ffffff"),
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
    .prefault({}),
  dock: z
    .object({
      enabled: z.boolean().default(true),
      folderId: z.string().max(MAX_CONFIG_ID_LENGTH).default("2"),
      align: z.enum(["center", "left"]).default("center"),
      doubleClickOpensFolder: z.boolean().default(true),
      backgroundSource: z.enum(["theme", "color"]).default("theme"),
      backgroundColor: HexColorSchema.default("#222c3f"),
      backgroundOpacity: z.number().min(0).max(1).default(0.25),
    })
    .prefault({}),
  theme: z
    .object({
      id: z.string().max(MAX_THEME_ID_LENGTH).default(DEFAULT_THEME_ID),
      backgroundSource: BackgroundSourceSchema.default("theme"),
      backgroundColor: HexColorSchema.default("#5f6368"),
      backgroundFileName: z.string().max(MAX_BACKGROUND_FILE_NAME_LENGTH).nullable().default(null),
      filterActive: z.boolean().default(false),
      filterColor: HexColorSchema.default("#000000"),
      filterOpacity: z.number().min(0).max(1).default(0.25),
      filterBlendMode: BlendModeSchema.default("normal"),
      textColorMode: TextColorModeSchema.default("auto"),
    })
    .prefault({}),
  search: z
    .object({
      enabled: z.boolean().default(true),
      openInNewTab: z.boolean().default(false),
    })
    .prefault({}),
  /** `auto` follows the browser UI language (RU → Russian, anything else → English). */
  language: z.enum(["auto", "en", "ru"]).default("auto"),
  popup: z
    .object({
      /** Folder that "Bookmark current tab" saves into (last used). */
      folderId: z.string().max(MAX_CONFIG_ID_LENGTH).default("1"),
    })
    .prefault({}),
});

export type TesseraConfig = z.infer<typeof TesseraConfigSchema>;

const IMAGE_DATA_URL = /^data:image\/[\w.+-]+;base64,/;

const hasAtMostEntries = (record: Record<string, unknown>, max: number) =>
  Object.keys(record).length <= max;

export const BackupPayloadSchema = z.object({
  app: z.literal("tessera"),
  exportedAt: z.string(),
  config: TesseraConfigSchema,
  backgroundDataUrl: z
    .string()
    .regex(IMAGE_DATA_URL, "wallpaper must be a base64 image data URL")
    .nullable()
    .optional(),
  /** Custom tile images keyed by bookmark id, as base64 image data URLs. */
  customIcons: z
    .record(z.string(), z.string().regex(IMAGE_DATA_URL, "icons must be base64 image data URLs"))
    .refine((icons) => hasAtMostEntries(icons, MAX_BACKUP_CUSTOM_ICONS), {
      message: `too many custom icons (at most ${MAX_BACKUP_CUSTOM_ICONS})`,
    })
    .optional(),
  /**
   * Bookmark URL of each custom icon (same keys as `customIcons`). Restore matches by
   * URL first, so icons survive a move to another browser where bookmark ids differ.
   */
  customIconUrls: z
    .record(z.string(), z.string())
    .refine((urls) => hasAtMostEntries(urls, MAX_BACKUP_CUSTOM_ICONS), {
      message: `too many custom icon URLs (at most ${MAX_BACKUP_CUSTOM_ICONS})`,
    })
    .optional(),
});

export type BackupPayload = z.infer<typeof BackupPayloadSchema>;

export const DEFAULT_CONFIG: TesseraConfig = TesseraConfigSchema.parse({});

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Parses every field independently: invalid leaves fall back to their own defaults while
 * valid siblings (including explicit `false`) survive. Nested sections are recovered one
 * field at a time when the section itself does not parse as a whole.
 */
function recoverFields(
  schema: { shape: Record<string, z.ZodType> },
  raw: Record<string, unknown>,
  defaults: Record<string, unknown>,
): Record<string, unknown> {
  const recovered: Record<string, unknown> = {};
  for (const [key, fieldSchema] of Object.entries(schema.shape)) {
    const value = raw[key];
    const fallback = defaults[key];
    const parsed = fieldSchema.safeParse(value);
    if (parsed.success) {
      recovered[key] = parsed.data;
      continue;
    }
    const wrapped = fieldSchema instanceof z.ZodPrefault ? fieldSchema.unwrap() : fieldSchema;
    const rawSection = asRecord(value);
    const defaultSection = asRecord(fallback);
    if (wrapped instanceof z.ZodObject && rawSection && defaultSection) {
      recovered[key] = recoverFields(wrapped, rawSection, defaultSection);
    } else {
      recovered[key] = fallback;
    }
  }
  return recovered;
}

/** Validates a persisted config; invalid fields fall back to their defaults, leaving valid ones intact. */
export function parseStoredConfig(raw: unknown): TesseraConfig {
  if (raw === null || raw === undefined) return DEFAULT_CONFIG;
  const record = asRecord(raw);
  if (!record) return DEFAULT_CONFIG;
  // Never migrate or recover from another schema version.
  if (record.version !== undefined && record.version !== 1) return DEFAULT_CONFIG;
  const parsed = TesseraConfigSchema.safeParse(record);
  if (parsed.success) return parsed.data;
  const recovered = recoverFields(TesseraConfigSchema, record, {
    ...DEFAULT_CONFIG,
  } as Record<string, unknown>);
  const result = TesseraConfigSchema.safeParse(recovered);
  return result.success ? result.data : DEFAULT_CONFIG;
}

export const CONFIG_STORAGE_KEY = "config";

export function parseBackupJson(raw: string): BackupPayload {
  return BackupPayloadSchema.parse(JSON.parse(raw));
}
