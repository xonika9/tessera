import { ZodError } from "zod";
import { type BackupPayload, parseBackupJson, type TesseraConfig } from "#app/shared/config";
import { type KeyValueStore, KV_KEYS } from "#app/shared/kv";

/** Raised by `readBackup`; `kind` selects the localized message. */
export class BackupError extends Error {
  constructor(
    readonly kind: "json" | "format",
    readonly detail: string,
  ) {
    super(`${kind}: ${detail}`);
    this.name = "BackupError";
  }
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  const type = blob.type.startsWith("image/") ? blob.type : "image/png";
  return `data:${type};base64,${btoa(binary)}`;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) throw new BackupError("format", "invalid data URL");
  const binary = atob(match[2] ?? "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1] });
}

/** Settings + wallpaper + custom icons, shaped by `BackupPayloadSchema`. */
export async function createBackup(
  config: TesseraConfig,
  kv: KeyValueStore,
  now = new Date(),
): Promise<BackupPayload> {
  const wallpaper = await kv.get<Blob>(KV_KEYS.wallpaper);
  const icons = await kv.entries<Blob>(KV_KEYS.iconPrefix);
  const customIcons: Record<string, string> = {};
  for (const [key, blob] of icons) {
    if (blob instanceof Blob) {
      customIcons[key.slice(KV_KEYS.iconPrefix.length)] = await blobToDataUrl(blob);
    }
  }
  return {
    app: "tessera",
    exportedAt: now.toISOString(),
    config,
    backgroundDataUrl: wallpaper instanceof Blob ? await blobToDataUrl(wallpaper) : null,
    customIcons,
  };
}

export function backupFileName(now = new Date()): string {
  return `tessera-backup-${now.toISOString().slice(0, 10)}.json`;
}

/** Parses and validates a backup file via `parseBackupJson`, with a readable error. */
export function readBackup(raw: string): BackupPayload {
  try {
    return parseBackupJson(raw);
  } catch (error) {
    if (error instanceof SyntaxError) throw new BackupError("json", error.message);
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
      throw new BackupError("format", `${where}${issue?.message ?? "invalid"}`);
    }
    throw error;
  }
}

/**
 * Replaces wallpaper and custom icons in IndexedDB with the backup's assets
 * and returns the config to apply.
 */
export async function restoreBackup(
  payload: BackupPayload,
  kv: KeyValueStore,
): Promise<TesseraConfig> {
  await kv.delete(KV_KEYS.wallpaper);
  await kv.deleteByPrefix(KV_KEYS.iconPrefix);
  if (payload.backgroundDataUrl) {
    await kv.set(KV_KEYS.wallpaper, dataUrlToBlob(payload.backgroundDataUrl));
  }
  for (const [id, dataUrl] of Object.entries(payload.customIcons ?? {})) {
    await kv.set(`${KV_KEYS.iconPrefix}${id}`, dataUrlToBlob(dataUrl));
  }
  return payload.config;
}
