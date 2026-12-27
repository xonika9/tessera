import { core } from "zod/mini";
import type { BookmarkNode } from "#app/platform/types";
import { broadcast } from "#app/shared/broadcast";
import {
  type BackupPayload,
  MAX_BACKUP_CUSTOM_ICONS,
  parseBackupJson,
  type TesseraConfig,
} from "#app/shared/config";
import { type KeyValueStore, KV_KEYS } from "#app/shared/kv";
import { ASSETS_LOCK, withCrossPageLock } from "#app/shared/locks";
import { indexTree, isBookmark } from "#app/shared/tree";
import { bookmarkUrlKey } from "#app/shared/url";

const MB = 1024 * 1024;
/** Largest wallpaper accepted by an upload or a restore. */
export const MAX_WALLPAPER_BYTES = 20 * MB;
/** Far above any icon Tessera stores (PNG of at most 192×192 px, ~150 KB uncompressed). */
export const MAX_ICON_BYTES = 2 * MB;
/** Fits a maximum-size wallpaper in base64 (~27 MB) plus hundreds of custom icons. */
export const MAX_BACKUP_FILE_BYTES = 64 * MB;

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
  const mime = blob.type.split(";")[0]?.trim().toLowerCase() ?? "";
  const type = mime.startsWith("image/") ? mime : "image/png";
  return `data:${type};base64,${btoa(binary)}`;
}

function dataUrlToBlob(dataUrl: string, label: string, maxBytes: number): Blob {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) throw new BackupError("format", "invalid data URL");
  const base64 = match[2] ?? "";
  // Checked on the encoded text, so an oversized image is never decoded into memory.
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  if (Math.floor((base64.length * 3) / 4) - padding > maxBytes) {
    throw new BackupError("format", `${label}: image is larger than ${maxBytes / MB} MB`);
  }
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    throw new BackupError("format", "invalid base64 data");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1] });
}

/** Either an already-read config or a reader run while the assets lock is held. */
export type BackupConfigSource = TesseraConfig | (() => TesseraConfig | Promise<TesseraConfig>);

/**
 * Settings + wallpaper + custom icons, shaped by `BackupPayloadSchema`. Each custom icon
 * also records its bookmark's URL (from `tree`) so restore can match it by URL.
 */
export async function createBackup(
  config: BackupConfigSource,
  kv: KeyValueStore,
  tree: BookmarkNode[],
  now = new Date(),
): Promise<BackupPayload> {
  // Same lock as every asset writer, so the config, wallpaper, and icons come from one
  // consistent state. A config reader runs here, after any in-flight write has settled.
  const [latestConfig, wallpaper, icons] = await withCrossPageLock(ASSETS_LOCK, async () => {
    const [resolvedConfig, wallpaper, icons] = await Promise.all([
      typeof config === "function" ? config() : config,
      kv.get<Blob>(KV_KEYS.wallpaper),
      kv.entries<Blob>(KV_KEYS.iconPrefix),
    ]);
    return [resolvedConfig, wallpaper, icons] as const;
  });
  const index = indexTree(tree);
  const kept = icons.flatMap(([key, blob]) => {
    const id = key.slice(KV_KEYS.iconPrefix.length);
    const url = index.get(id)?.url;
    // An icon whose bookmark is gone would only ever restore onto an unrelated id.
    return blob instanceof Blob && url ? [{ id, url, blob }] : [];
  });
  if (kept.length > MAX_BACKUP_CUSTOM_ICONS) {
    throw new BackupError(
      "format",
      `customIcons: too many custom icons (at most ${MAX_BACKUP_CUSTOM_ICONS})`,
    );
  }
  const [backgroundDataUrl, ...iconDataUrls] = await Promise.all([
    wallpaper instanceof Blob ? blobToDataUrl(wallpaper) : null,
    ...kept.map(({ blob }) => blobToDataUrl(blob)),
  ]);
  const customIcons: Record<string, string> = {};
  const customIconUrls: Record<string, string> = {};
  kept.forEach(({ id, url }, i) => {
    customIcons[id] = iconDataUrls[i] as string;
    customIconUrls[id] = url;
  });
  return {
    app: "tessera",
    exportedAt: now.toISOString(),
    config: latestConfig,
    backgroundDataUrl,
    customIcons,
    customIconUrls,
  };
}

interface DecodedIcon {
  blob: Blob;
  type: string;
  size: number;
  digest: string;
}

const ICON_DECODE_CONCURRENCY = 8;

async function digestBytes(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function decodeIcon(dataUrl: string, label: string): Promise<DecodedIcon> {
  const blob = dataUrlToBlob(dataUrl, label, MAX_ICON_BYTES);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return {
    blob,
    type: blob.type,
    size: bytes.byteLength,
    digest: await digestBytes(bytes),
  };
}

function sameIcon(a: DecodedIcon, b: DecodedIcon): boolean {
  return a.type === b.type && a.size === b.size && a.digest === b.digest;
}

function iconSignature(icon: DecodedIcon): string {
  return `${icon.type}\u0000${icon.size}\u0000${icon.digest}`;
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await run(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

export function backupFileName(now = new Date()): string {
  return `tessera-backup-${now.toISOString().slice(0, 10)}.json`;
}

export function readBackup(raw: string): BackupPayload {
  try {
    return parseBackupJson(raw);
  } catch (error) {
    if (error instanceof SyntaxError) throw new BackupError("json", error.message);
    if (error instanceof core.$ZodError) {
      const issue = error.issues[0];
      const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
      throw new BackupError("format", `${where}${issue?.message ?? "invalid"}`);
    }
    throw error;
  }
}

/**
 * Browser-side check that a decoded asset can actually be rendered (e.g. via `Image`).
 * A thrown `BackupError` is reported as is, anything else as an undecodable image.
 */
export type ImageValidator = (blob: Blob, label: string) => Promise<void>;

export interface RestoreSession {
  config: TesseraConfig;
  /**
   * Atomically puts back the wallpaper and custom icons from before the restore.
   * Rejects if that write itself fails.
   */
  rollback(): Promise<void>;
}

/**
 * Replaces wallpaper and custom icons in IndexedDB with the backup's assets in one
 * transaction and returns the config to apply plus a handle that restores the
 * previous image snapshot if saving the config fails.
 */
export async function restoreBackupWithRollback(
  payload: BackupPayload,
  kv: KeyValueStore,
  tree: BookmarkNode[],
  validateImage?: ImageValidator,
): Promise<RestoreSession> {
  const index = indexTree(tree);
  const byUrl = new Map<string, string[]>();
  for (const node of index.values()) {
    if (!node.url) continue;
    const key = bookmarkUrlKey(node.url);
    const ids = byUrl.get(key);
    if (ids) ids.push(node.id);
    else byUrl.set(key, [node.id]);
  }
  // Decode everything first: a broken or ambiguous file must leave the current assets untouched.
  const assets: { label: string; blob: Blob }[] = [];
  const wallpaper = payload.backgroundDataUrl
    ? dataUrlToBlob(payload.backgroundDataUrl, "wallpaper", MAX_WALLPAPER_BYTES)
    : null;
  if (wallpaper) assets.push({ label: "wallpaper", blob: wallpaper });
  const urls = payload.customIconUrls ?? {};
  const entries = await mapWithConcurrency(
    Object.entries(payload.customIcons ?? {}),
    ICON_DECODE_CONCURRENCY,
    async ([id, dataUrl]) => {
      const icon = await decodeIcon(dataUrl, `customIcons.${id}`);
      const url = Object.hasOwn(urls, id) ? urls[id] : undefined;
      return { id, icon, urlKey: url ? bookmarkUrlKey(url) : undefined };
    },
  );
  for (const entry of entries) {
    assets.push({ label: `customIcons.${entry.id}`, blob: entry.icon.blob });
  }
  const byUrlIcons = new Map<string, typeof entries>();
  for (const entry of entries) {
    if (entry.urlKey === undefined) continue;
    const group = byUrlIcons.get(entry.urlKey);
    if (group) group.push(entry);
    else byUrlIcons.set(entry.urlKey, [entry]);
  }
  const assignments = new Map<string, DecodedIcon>();
  const assign = (targetId: string, icon: DecodedIcon) => {
    const existing = assignments.get(targetId);
    if (existing && !sameIcon(existing, icon)) {
      throw new BackupError("format", `conflicting custom icons for bookmark ${targetId}`);
    }
    assignments.set(targetId, icon);
  };
  for (const [urlKey, group] of byUrlIcons) {
    const targets = byUrl.get(urlKey) ?? [];
    if (targets.length === 0) continue;
    const distinct = new Map<string, DecodedIcon>();
    for (const entry of group) {
      const signature = iconSignature(entry.icon);
      if (!distinct.has(signature)) distinct.set(signature, entry.icon);
    }
    const shared = distinct.size === 1 ? distinct.values().next().value : undefined;
    if (shared) {
      for (const target of targets) assign(target, shared);
      continue;
    }
    // Every entry's own bookmark is present: other bookmarks with this URL had no icon.
    const targetSet = new Set(targets);
    const allClaimed = group.every((entry) => targetSet.has(entry.id));
    for (const target of targets) {
      // Several different icons share this URL (bookmarks with the same link): only the
      // entry with the exact bookmark id + URL may claim the target.
      const exact = group.find((entry) => entry.id === target);
      if (!exact) {
        if (allClaimed) continue;
        throw new BackupError(
          "format",
          `conflicting custom icons for the same URL (${urlKey}) without a matching bookmark id`,
        );
      }
      assign(target, exact.icon);
    }
  }
  for (const entry of entries) {
    if (entry.urlKey !== undefined) continue;
    const node = index.get(entry.id);
    if (node && isBookmark(node)) assign(entry.id, entry.icon);
  }
  if (validateImage) {
    for (const { label, blob } of assets) {
      try {
        await validateImage(blob, label);
      } catch (error) {
        if (error instanceof BackupError) throw error;
        throw new BackupError("format", `${label}: image data could not be decoded`);
      }
    }
  }
  const icons = [...assignments].map(([target, icon]) => ({
    key: `${KV_KEYS.iconPrefix}${target}`,
    blob: icon.blob,
  }));
  const [previousWallpaper, previousIcons] = await Promise.all([
    kv.get<Blob>(KV_KEYS.wallpaper),
    kv.entries<Blob>(KV_KEYS.iconPrefix),
  ]);
  const replaceAssets = (nextWallpaper: Blob | null, nextIcons: [string, Blob][]) =>
    kv.replace({
      deletePrefixes: [KV_KEYS.iconPrefix],
      deleteKeys: [KV_KEYS.wallpaper],
      puts: [
        ...(nextWallpaper ? [[KV_KEYS.wallpaper, nextWallpaper] as [string, Blob]] : []),
        ...nextIcons,
      ],
    });
  await replaceAssets(
    wallpaper,
    icons.map(({ key, blob }) => [key, blob]),
  );
  return {
    config: payload.config,
    async rollback() {
      await replaceAssets(previousWallpaper ?? null, previousIcons);
    },
  };
}

export type RestoreOutcome =
  | { status: "restored" }
  /** Saving the config failed; the previous images are back in place. */
  | { status: "rolled-back"; error: unknown }
  /** Saving the config failed and so did the rollback: storage still holds the backup's images. */
  | { status: "rollback-failed"; error: unknown; rollbackError: unknown };

/**
 * Restores the backup's images, then its config through `saveConfig`, undoing the images when
 * the config cannot be saved. Holds the assets lock throughout, so the rollback cannot erase
 * an icon or wallpaper another page saved meanwhile. Other pages are told to re-read the
 * images whenever the stored ones ended up different. Rejects if nothing was changed.
 */
export async function applyBackup(
  payload: BackupPayload,
  options: {
    kv: KeyValueStore;
    tree: BookmarkNode[];
    validateImage?: ImageValidator;
    saveConfig(config: TesseraConfig): Promise<void>;
  },
): Promise<RestoreOutcome> {
  const { kv, tree, validateImage, saveConfig } = options;
  const outcome = await withCrossPageLock(ASSETS_LOCK, async (): Promise<RestoreOutcome> => {
    const restored = await restoreBackupWithRollback(payload, kv, tree, validateImage);
    try {
      await saveConfig(restored.config);
      return { status: "restored" };
    } catch (error) {
      try {
        await restored.rollback();
        return { status: "rolled-back", error };
      } catch (rollbackError) {
        return { status: "rollback-failed", error, rollbackError };
      }
    }
  });
  if (outcome.status !== "rolled-back") {
    broadcast({ type: "wallpaper-changed" });
    broadcast({ type: "custom-icons-changed" });
  }
  return outcome;
}
