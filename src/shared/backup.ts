import { ZodError } from "zod";
import type { BookmarkNode } from "#app/platform/types";
import { type BackupPayload, parseBackupJson, type TesseraConfig } from "#app/shared/config";
import { type KeyValueStore, KV_KEYS } from "#app/shared/kv";
import { indexTree } from "#app/shared/tree";
import { bookmarkUrlKey } from "#app/shared/url";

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

/**
 * Settings + wallpaper + custom icons, shaped by `BackupPayloadSchema`. Each custom icon
 * also records its bookmark's URL (from `tree`) so restore can match it by URL.
 */
export async function createBackup(
  config: TesseraConfig,
  kv: KeyValueStore,
  tree: BookmarkNode[],
  now = new Date(),
): Promise<BackupPayload> {
  const wallpaper = await kv.get<Blob>(KV_KEYS.wallpaper);
  const icons = await kv.entries<Blob>(KV_KEYS.iconPrefix);
  const index = indexTree(tree);
  const customIcons: Record<string, string> = {};
  const customIconUrls: Record<string, string> = {};
  for (const [key, blob] of icons) {
    if (!(blob instanceof Blob)) continue;
    const id = key.slice(KV_KEYS.iconPrefix.length);
    const url = index.get(id)?.url;
    // An icon whose bookmark is gone would only ever restore onto an unrelated id.
    if (!url) continue;
    customIcons[id] = await blobToDataUrl(blob);
    customIconUrls[id] = url;
  }
  return {
    app: "tessera",
    exportedAt: now.toISOString(),
    config,
    backgroundDataUrl: wallpaper instanceof Blob ? await blobToDataUrl(wallpaper) : null,
    customIcons,
    customIconUrls,
  };
}

/**
 * Bookmark ids an icon from a backup belongs to: every bookmark with the same URL
 * (`bookmarkUrlKey`) when the backup knows it, otherwise the original id if it still
 * exists in this browser (backups made before URLs were recorded).
 */
function restoreTargets(
  id: string,
  url: string | undefined,
  byUrl: Map<string, string[]>,
  ids: Set<string>,
): string[] {
  if (url) return byUrl.get(bookmarkUrlKey(url)) ?? [];
  return ids.has(id) ? [id] : [];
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
  tree: BookmarkNode[],
): Promise<TesseraConfig> {
  const byUrl = new Map<string, string[]>();
  const ids = new Set<string>();
  for (const node of indexTree(tree).values()) {
    ids.add(node.id);
    if (!node.url) continue;
    const key = bookmarkUrlKey(node.url);
    byUrl.set(key, [...(byUrl.get(key) ?? []), node.id]);
  }
  await kv.delete(KV_KEYS.wallpaper);
  await kv.deleteByPrefix(KV_KEYS.iconPrefix);
  if (payload.backgroundDataUrl) {
    await kv.set(KV_KEYS.wallpaper, dataUrlToBlob(payload.backgroundDataUrl));
  }
  for (const [id, dataUrl] of Object.entries(payload.customIcons ?? {})) {
    const blob = dataUrlToBlob(dataUrl);
    for (const target of restoreTargets(id, payload.customIconUrls?.[id], byUrl, ids)) {
      await kv.set(`${KV_KEYS.iconPrefix}${target}`, blob);
    }
  }
  return payload.config;
}
