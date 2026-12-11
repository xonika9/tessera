import { useEffect, useState } from "react";
import { create } from "zustand";
import { getPlatform } from "#app/platform/index";
import { fallbackColorForHost, normalizeTileColor, pickDominantColor } from "#app/shared/color";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { getHostKey } from "#app/shared/url";

/** Tile appearance derived from a bookmark's favicon; cached per host in IndexedDB. */
export interface FaviconVisual {
  color: string;
  /** `null` when the site has no favicon → render the domain text badge instead. */
  faviconUrl: string | null;
}

interface CachedVisual {
  v: number;
  color: string;
  hasFavicon: boolean;
}

const CACHE_VERSION = 1;
const FAVICON_SIZE = 64;
const SAMPLE_SIZE = 32;
/** Unresolvable host: whatever the browser returns for it is its generic placeholder icon. */
const MISSING_FAVICON_PROBE = "https://tessera-missing-favicon.invalid/";

const memory = new Map<string, FaviconVisual>();
const pending = new Map<string, Promise<FaviconVisual>>();
/** Bumped per host by `refreshFaviconVisual` so mounted tiles re-resolve. */
const faviconRevision = create<{ byHost: Record<string, number>; bump(host: string): void }>(
  (set) => ({
    byHost: {},
    bump: (host) => set((s) => ({ byHost: { ...s.byHost, [host]: (s.byHost[host] ?? 0) + 1 } })),
  }),
);

let missingSignature: Promise<Uint8ClampedArray | null> | null = null;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load favicon ${src}`));
    img.src = src;
  });
}

function samplePixels(img: HTMLImageElement, size: number): Uint8ClampedArray {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return new Uint8ClampedArray();
  ctx.drawImage(img, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

function getMissingSignature(): Promise<Uint8ClampedArray | null> {
  missingSignature ??= (async () => {
    const url = getPlatform().favicon.getFaviconUrl(MISSING_FAVICON_PROBE, FAVICON_SIZE);
    if (!url) return null;
    try {
      return samplePixels(await loadImage(url), 16);
    } catch {
      return null;
    }
  })();
  return missingSignature;
}

function isSameImage(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return diff / a.length < 6;
}

async function analyze(pageUrl: string, host: string): Promise<FaviconVisual> {
  const kv = getKeyValueStore();
  const cacheKey = `${KV_KEYS.faviconPrefix}${host}`;
  const faviconUrl = getPlatform().favicon.getFaviconUrl(pageUrl, FAVICON_SIZE) || null;

  const cached = await kv.get<CachedVisual>(cacheKey).catch(() => undefined);
  if (cached?.v === CACHE_VERSION) {
    return { color: cached.color, faviconUrl: cached.hasFavicon ? faviconUrl : null };
  }

  let visual: FaviconVisual = { color: fallbackColorForHost(host), faviconUrl: null };
  if (faviconUrl) {
    try {
      const img = await loadImage(faviconUrl);
      const placeholder = await getMissingSignature();
      if (!placeholder || !isSameImage(samplePixels(img, 16), placeholder)) {
        const dominant = pickDominantColor(samplePixels(img, SAMPLE_SIZE));
        visual = {
          color: dominant ? normalizeTileColor(dominant) : fallbackColorForHost(host),
          faviconUrl,
        };
      }
    } catch {
      // Broken favicon → text badge with the deterministic fallback color.
    }
  }

  await kv
    .set<CachedVisual>(cacheKey, {
      v: CACHE_VERSION,
      color: visual.color,
      hasFavicon: visual.faviconUrl !== null,
    })
    .catch(() => undefined);
  return visual;
}

export function resolveFaviconVisual(pageUrl: string): Promise<FaviconVisual> {
  const host = getHostKey(pageUrl);
  const known = memory.get(host);
  if (known) return Promise.resolve(known);
  let promise = pending.get(host);
  if (!promise) {
    promise = analyze(pageUrl, host).then((visual) => {
      memory.set(host, visual);
      pending.delete(host);
      return visual;
    });
    pending.set(host, promise);
  }
  return promise;
}

/** Returns the cached visual synchronously when known, otherwise `null` until resolved. */
export function useFaviconVisual(pageUrl: string): FaviconVisual | null {
  const host = getHostKey(pageUrl);
  const revision = faviconRevision((s) => s.byHost[host] ?? 0);
  const [visual, setVisual] = useState<FaviconVisual | null>(() => memory.get(host) ?? null);

  useEffect(() => {
    let alive = true;
    const known = memory.get(host);
    if (known) {
      setVisual(known);
      return;
    }
    setVisual(null);
    void resolveFaviconVisual(pageUrl).then((next) => {
      if (alive) setVisual(next);
    });
    return () => {
      alive = false;
    };
    // `revision` re-runs the lookup after `refreshFaviconVisual`.
  }, [host, pageUrl, revision]);

  return visual;
}

/** Drops every cached favicon color (wired to the Stage 3 "Clear cache" button). */
export async function clearFaviconCache(): Promise<void> {
  memory.clear();
  pending.clear();
  missingSignature = null;
  await getKeyValueStore().deleteByPrefix(KV_KEYS.faviconPrefix);
}

/** Forgets the cached color/favicon of one host so it is analyzed again ("Refresh favicon"). */
export async function refreshFaviconVisual(pageUrl: string): Promise<void> {
  const host = getHostKey(pageUrl);
  memory.delete(host);
  pending.delete(host);
  await getKeyValueStore()
    .delete(`${KV_KEYS.faviconPrefix}${host}`)
    .catch(() => undefined);
  faviconRevision.getState().bump(host);
}
