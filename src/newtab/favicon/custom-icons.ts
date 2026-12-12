import { useEffect, useState } from "react";
import { create } from "zustand";
import { broadcast } from "#app/shared/broadcast";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";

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

/** Re-reads one bookmark's custom icon (changed on another page). */
export function reloadCustomIcon(id: string) {
  useIconVersions.getState().bump(id);
}

/** Re-reads every custom icon (after Backup/Restore replaced them all). */
export function reloadAllCustomIcons() {
  useIconVersions.setState((s) => ({ epoch: s.epoch + 1 }));
}

const MAX_ICON_EDGE = 192;

/** Decodes via `<img>` (unlike `createImageBitmap`, this also handles SVG files). */
async function decode(file: Blob): Promise<HTMLImageElement> {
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

async function downscale(file: Blob): Promise<Blob> {
  const img = await decode(file);
  const width = img.naturalWidth || MAX_ICON_EDGE;
  const height = img.naturalHeight || MAX_ICON_EDGE;
  const scale = Math.min(1, MAX_ICON_EDGE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("encode failed"))),
      "image/png",
    ),
  );
}

export async function setCustomIcon(id: string, file: Blob): Promise<void> {
  await getKeyValueStore().set(`${KV_KEYS.iconPrefix}${id}`, await downscale(file));
  reloadCustomIcon(id);
  broadcast({ type: "custom-icon-changed", id });
}

export async function deleteCustomIcon(id: string): Promise<void> {
  await getKeyValueStore()
    .delete(`${KV_KEYS.iconPrefix}${id}`)
    .catch(() => undefined);
  reloadCustomIcon(id);
  broadcast({ type: "custom-icon-changed", id });
}

/** Object URL of the custom icon for a bookmark, or `null` when it uses its favicon. */
export function useCustomIcon(id: string): string | null {
  const version = useIconVersions((s) => `${s.epoch}:${s.versions[id] ?? 0}`);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    void getKeyValueStore()
      .get<Blob>(`${KV_KEYS.iconPrefix}${id}`)
      .then((blob) => {
        if (!alive) return;
        objectUrl = blob instanceof Blob ? URL.createObjectURL(blob) : null;
        setUrl(objectUrl);
      })
      .catch(() => alive && setUrl(null));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // `version` re-reads the store after upload/reset.
  }, [id, version]);

  return url;
}
