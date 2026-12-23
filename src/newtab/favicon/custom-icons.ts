import { create } from "zustand";
import { type StoredBlobState, useStoredBlobUrl } from "#app/newtab/use-stored-blob-url";
import { broadcast } from "#app/shared/broadcast";
import { createPrefixSnapshot, getKeyValueStore, KV_KEYS } from "#app/shared/kv";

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

/** Decodes via `<img>` (unlike `createImageBitmap`, this also handles SVG files). */
export async function decode(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** `img` on a canvas whose longest side is at most `maxEdge` (never enlarged). */
export function drawScaled(img: HTMLImageElement, maxEdge: number): HTMLCanvasElement {
  // An SVG without its own size reports 0.
  const width = img.naturalWidth || maxEdge;
  const height = img.naturalHeight || maxEdge;
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function downscale(file: Blob): Promise<Blob> {
  return canvasToPng(drawScaled(await decode(file), MAX_ICON_EDGE));
}

/**
 * Custom icons of the given bookmarks, for copying them or restoring them on Undo. Reads
 * IndexedDB directly: the tiles' snapshot may be older than what is about to be deleted.
 */
export async function readCustomIcons(ids: string[]): Promise<Map<string, Blob>> {
  const store = getKeyValueStore();
  const found = new Map<string, Blob>();
  await Promise.all(
    ids.map(async (id) => {
      const blob = await store.get<Blob>(iconKey(id)).catch(() => undefined);
      if (blob) found.set(id, blob);
    }),
  );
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
  await getKeyValueStore().set(iconKey(id), blob);
  reloadCustomIcon(id);
  broadcast({ type: "custom-icon-changed", id });
}

export async function deleteCustomIcon(id: string): Promise<void> {
  await getKeyValueStore()
    .delete(iconKey(id))
    .catch(() => undefined);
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
