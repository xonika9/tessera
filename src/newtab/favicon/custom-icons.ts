import { create } from "zustand";
import { decode, drawScaled, MAX_ICON_PIXELS, MAX_ICON_SIDE } from "#app/newtab/image";
import { type StoredBlobState, useStoredBlobUrl } from "#app/newtab/use-stored-blob-url";
import { broadcast } from "#app/shared/broadcast";
import { createPrefixSnapshot, getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { ASSETS_LOCK, withCrossPageLock } from "#app/shared/locks";

/**
 * User-picked tile images, stored as Blobs in IndexedDB under `icon:<bookmarkId>`.
 * A per-id version counter re-renders tiles after upload/reset.
 */
const useIconVersions = create<{
  versions: Record<string, number>;
  epoch: number;
  bump(id: string): void;
}>((set) => ({
  versions: {},
  epoch: 0,
  bump: (id) => set((s) => ({ versions: { ...s.versions, [id]: (s.versions[id] ?? 0) + 1 } })),
}));

const iconKey = (id: string) => `${KV_KEYS.iconPrefix}${id}`;

const storedIcons = createPrefixSnapshot<Blob>(KV_KEYS.iconPrefix, { missingMeansAbsent: true });

/** Re-reads one bookmark's custom icon (changed on another page). */
export function reloadCustomIcon(id: string) {
  storedIcons.invalidate(iconKey(id));
  useIconVersions.getState().bump(id);
}

/** Re-reads every custom icon (after Backup/Restore replaced them all). */
export function reloadAllCustomIcons() {
  storedIcons.reset();
  useIconVersions.setState((s) => ({ epoch: s.epoch + 1 }));
}

/** Edge of stored custom icons; generated icons are drawn at exactly this size. */
export const MAX_ICON_EDGE = 192;

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("encode failed"))),
      "image/png",
    ),
  );
}

async function downscale(file: Blob): Promise<Blob> {
  const img = await decode(file, { maxSide: MAX_ICON_SIDE, maxPixels: MAX_ICON_PIXELS });
  return canvasToPng(drawScaled(img, MAX_ICON_EDGE));
}

/**
 * Custom icons of the given bookmarks, for copying them or restoring them on Undo. Reads
 * IndexedDB directly: the tiles' snapshot may be older than what is about to be deleted.
 */
export async function readCustomIcons(ids: string[]): Promise<Map<string, Blob>> {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return new Map();
  const store = getKeyValueStore();
  const found = new Map<string, Blob>();
  try {
    const blobs = await store.getMany<Blob>(uniqueIds.map(iconKey));
    uniqueIds.forEach((id, i) => {
      const blob = blobs[i];
      if (blob) found.set(id, blob);
    });
  } catch {
    await Promise.all(
      uniqueIds.map(async (id) => {
        const blob = await store.get<Blob>(iconKey(id)).catch(() => undefined);
        if (blob) found.set(id, blob);
      }),
    );
  }
  return found;
}

/**
 * Stores a custom icon for bookmark `id`. Uploaded files are scaled to `MAX_ICON_EDGE`
 * and re-encoded as PNG; pass `{ prepared: true }` for a PNG already drawn at that size.
 */
export async function setCustomIcon(
  id: string,
  image: Blob,
  { prepared = false }: { prepared?: boolean } = {},
): Promise<void> {
  const blob = prepared ? image : await downscale(image);
  await withCrossPageLock(ASSETS_LOCK, () => getKeyValueStore().set(iconKey(id), blob));
  reloadCustomIcon(id);
  broadcast({ type: "custom-icon-changed", id });
}

export async function deleteCustomIcon(id: string): Promise<void> {
  await withCrossPageLock(ASSETS_LOCK, () => getKeyValueStore().delete(iconKey(id)));
  reloadCustomIcon(id);
  broadcast({ type: "custom-icon-changed", id });
}

/**
 * Custom icon state for a bookmark: `pending` while looked up, `present` with its object
 * URL, or `absent` (also used when the lookup fails, so tiles fall back to the favicon).
 */
export function useCustomIcon(id: string): StoredBlobState {
  const version = useIconVersions((s) => `${s.epoch}:${s.versions[id] ?? 0}`);
  return useStoredBlobUrl(() => storedIcons.get(iconKey(id)), `${id}:${version}`);
}
