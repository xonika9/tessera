import { z } from "zod/mini";
import { normalizeHexColor } from "#app/shared/color";
import { DEFAULT_THEME_ID } from "#app/shared/themes";

// zod/mini does not register a default locale; keep the same English messages.
z.config(z.locales.en());
// MV3 CSP forbids `new Function`, so disable Zod's JIT probe before any schema is constructed.
z.config({ jitless: true });

const IconSizeSchema = z.enum(["small", "medium", "large"]);
/** Bounds for persisted identifiers and names so a crafted backup cannot carry huge strings. */
const MAX_CONFIG_ID_LENGTH = 512;
const MAX_THEME_ID_LENGTH = 128;
const MAX_BACKGROUND_FILE_NAME_LENGTH = 1024;
/** Generous cap on custom icons in one backup (normal backups have at most one per bookmark). */
export const MAX_BACKUP_CUSTOM_ICONS = 5000;

const HexColorSchema = z.pipe(
  z.string().check(z.refine((value) => normalizeHexColor(value) !== null, "must be a hex color")),
  z.transform((value) => normalizeHexColor(value) ?? value),
);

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
const TextColorModeSchema = z.pipe(
  z.transform(migrateLegacyTextColorMode),
  z.enum(TEXT_COLOR_MODES),
);

export const TesseraConfigSchema = z.object({
  version: z._default(z.literal(1), 1),
  layout: z.prefault(
    z.object({
      maxColumns: z._default(z.number().check(z.int(), z.minimum(3), z.maximum(16)), 9),
      columnGap: z._default(z.number().check(z.int(), z.minimum(0), z.maximum(120)), 46),
      rowGap: z._default(z.number().check(z.int(), z.minimum(0), z.maximum(120)), 16),
    }),
    {},
  ),
  icons: z.prefault(
    z.object({
      size: z._default(IconSizeSchema, "medium"),
      previewFolderContents: z._default(z.boolean(), true),
      folderGrid: z._default(z.enum(["2x2", "3x3"]), "3x3"),
      folderBackgroundColor: z._default(HexColorSchema, "#ffffff"),
      folderBackgroundOpacity: z._default(z.number().check(z.minimum(0), z.maximum(1)), 0.85),
      /** Ask a public favicon service for sites the browser has no icon for (public hosts only). */
      fetchMissingOnline: z._default(z.boolean(), true),
      /** Tile outline: the theme's own, or forced square / rounded (`tileRadius`) / circle. */
      tileShape: z._default(z.enum(["theme", "square", "rounded", "circle"]), "theme"),
      /** Corner radius of `rounded` tiles, in percent of the tile size. */
      tileRadius: z._default(z.number().check(z.minimum(0), z.maximum(40)), 22),
      /** Shape of the folder glyph that stands for a nested folder in folder previews. */
      folderGlyphShape: z._default(z.enum(["circle", "rounded", "square"]), "circle"),
      /**
       * Favicon tiles: `plain` — the favicon on a white tile; `adaptive` — large icons on
       * their own opaque plate fill the whole tile, the rest sit on a white tile.
       */
      tileStyle: z._default(z.enum(["plain", "adaptive"]), "adaptive"),
      /** Favicons in folder previews: `full` cell, on a `plain` white cell, or `adaptive`. */
      miniStyle: z._default(z.enum(["full", "plain", "adaptive"]), "adaptive"),
    }),
    {},
  ),
  dock: z.prefault(
    z.object({
      enabled: z._default(z.boolean(), true),
      folderId: z._default(z.string().check(z.maxLength(MAX_CONFIG_ID_LENGTH)), "2"),
      align: z._default(z.enum(["center", "left"]), "center"),
      doubleClickOpensFolder: z._default(z.boolean(), true),
      backgroundSource: z._default(z.enum(["theme", "color"]), "theme"),
      backgroundColor: z._default(HexColorSchema, "#222c3f"),
      backgroundOpacity: z._default(z.number().check(z.minimum(0), z.maximum(1)), 0.25),
    }),
    {},
  ),
  theme: z.prefault(
    z.object({
      id: z._default(z.string().check(z.maxLength(MAX_THEME_ID_LENGTH)), DEFAULT_THEME_ID),
      backgroundSource: z._default(BackgroundSourceSchema, "theme"),
      backgroundColor: z._default(HexColorSchema, "#5f6368"),
      backgroundFileName: z._default(
        z.nullable(z.string().check(z.maxLength(MAX_BACKGROUND_FILE_NAME_LENGTH))),
        null,
      ),
      filterActive: z._default(z.boolean(), false),
      filterColor: z._default(HexColorSchema, "#000000"),
      filterOpacity: z._default(z.number().check(z.minimum(0), z.maximum(1)), 0.25),
      filterBlendMode: z._default(BlendModeSchema, "normal"),
      textColorMode: z._default(TextColorModeSchema, "auto"),
    }),
    {},
  ),
  search: z.prefault(
    z.object({
      enabled: z._default(z.boolean(), true),
      openInNewTab: z._default(z.boolean(), false),
    }),
    {},
  ),
  /** `auto` follows the browser UI language (RU → Russian, anything else → English). */
  language: z._default(z.enum(["auto", "en", "ru"]), "auto"),
  popup: z.prefault(
    z.object({
      /** Folder that "Bookmark current tab" saves into (last used). */
      folderId: z._default(z.string().check(z.maxLength(MAX_CONFIG_ID_LENGTH)), "1"),
    }),
    {},
  ),
});

export type TesseraConfig = z.infer<typeof TesseraConfigSchema>;

const IMAGE_DATA_URL = /^data:image\/[\w.+-]+;base64,/;

const hasAtMostEntries = (record: Record<string, unknown>, max: number) =>
  Object.keys(record).length <= max;

export const BackupPayloadSchema = z.object({
  app: z.literal("tessera"),
  exportedAt: z.string(),
  config: TesseraConfigSchema,
  backgroundDataUrl: z.optional(
    z.nullable(
      z.string().check(z.regex(IMAGE_DATA_URL, "wallpaper must be a base64 image data URL")),
    ),
  ),
  /** Custom tile images keyed by bookmark id, as base64 image data URLs. */
  customIcons: z.optional(
    z
      .record(
        z.string(),
        z.string().check(z.regex(IMAGE_DATA_URL, "icons must be base64 image data URLs")),
      )
      .check(
        z.refine((icons) => hasAtMostEntries(icons, MAX_BACKUP_CUSTOM_ICONS), {
          message: `too many custom icons (at most ${MAX_BACKUP_CUSTOM_ICONS})`,
        }),
      ),
  ),
  /**
   * Bookmark URL of each custom icon (same keys as `customIcons`). Restore matches by
   * URL first, so icons survive a move to another browser where bookmark ids differ.
   */
  customIconUrls: z.optional(
    z.record(z.string(), z.string()).check(
      z.refine((urls) => hasAtMostEntries(urls, MAX_BACKUP_CUSTOM_ICONS), {
        message: `too many custom icon URLs (at most ${MAX_BACKUP_CUSTOM_ICONS})`,
      }),
    ),
  ),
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
  schema: { shape: Record<string, z.ZodMiniType> },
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
    const wrapped =
      fieldSchema instanceof z.ZodMiniPrefault ? fieldSchema.def.innerType : fieldSchema;
    const rawSection = asRecord(value);
    const defaultSection = asRecord(fallback);
    if (wrapped instanceof z.ZodMiniObject && rawSection && defaultSection) {
      recovered[key] = recoverFields(
        wrapped as unknown as { shape: Record<string, z.ZodMiniType> },
        rawSection,
        defaultSection,
      );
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
