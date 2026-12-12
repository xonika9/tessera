import { useEffect, useState } from "react";
import { create } from "zustand";
import { useConfigStore } from "#app/newtab/state/config-store";
import { getPlatform } from "#app/platform/index";
import { fallbackColorForHost, pickTileStyle, type TileTone } from "#app/shared/color";
import { CACHE_SCHEMA_VERSION, ensureCacheSchema, getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { getHostKey, getPublicHost } from "#app/shared/url";

/** Tile appearance derived from a bookmark's favicon; cached per host in IndexedDB. */
export interface FaviconVisual {
  color: string;
  /** `color` → favicon on a light disc; `dark`/`light` → bare favicon on a graphite/white tile. */
  tone: TileTone;
  /** `null` when the site has no favicon → render the domain text badge instead. */
  faviconUrl: string | null;
}

interface CachedVisual {
  v: number;
  color: string;
  tone: TileTone;
  hasFavicon: boolean;
  /** Favicon downloaded by the online fallback (`data:` URL), kept so the network is hit once. */
  remoteFavicon?: string;
  /** The online fallback already ran for this host (found or not). */
  onlineTried: boolean;
}

/** Parallel downloads from the online favicon service. */
const REMOTE_CONCURRENCY = 4;
const FAVICON_SIZE = 64;
const SAMPLE_SIZE = 32;
/** Unresolvable host: whatever the browser returns for it is its generic placeholder icon. */
const MISSING_FAVICON_PROBE = "https://tessera-missing-favicon.invalid/";

const memory = new Map<string, FaviconVisual>();
const pending = new Map<string, Promise<FaviconVisual>>();
/** Bumped per host by `refreshFaviconVisual` so mounted tiles re-resolve. */
const faviconRevision = create<{
  all: number;
  byHost: Record<string, number>;
  bump(host: string): void;
  bumpAll(): void;
}>((set) => ({
  all: 0,
  byHost: {},
  bump: (host) => set((s) => ({ byHost: { ...s.byHost, [host]: (s.byHost[host] ?? 0) + 1 } })),
  bumpAll: () => set((s) => ({ all: s.all + 1 })),
}));

let missingSignature: Promise<Uint8ClampedArray | null> | null = null;
let onlineFallback = true;

/** Follows the "Fetch missing favicons online" setting; re-resolves tiles when it changes. */
export function setOnlineFaviconFallback(enabled: boolean): void {
  if (enabled === onlineFallback) return;
  onlineFallback = enabled;
  memory.clear();
  pending.clear();
  faviconRevision.getState().bumpAll();
}

/** Keeps the online fallback in step with the config; subscribe before the config loads. */
export function startFaviconConfigSync(): () => void {
  void whenCacheReady();
  const apply = () =>
    setOnlineFaviconFallback(useConfigStore.getState().config.icons.fetchMissingOnline);
  apply();
  return useConfigStore.subscribe(apply);
}

let activeDownloads = 0;
const downloadQueue: (() => void)[] = [];

async function fetchRemoteLimited(host: string): Promise<string | null> {
  if (activeDownloads >= REMOTE_CONCURRENCY) {
    await new Promise<void>((resume) => downloadQueue.push(resume));
  }
  activeDownloads += 1;
  try {
    return await getPlatform().favicon.fetchRemoteFavicon(host);
  } finally {
    activeDownloads -= 1;
    downloadQueue.shift()?.();
  }
}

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

/** Tile style for a loaded favicon, or `null` when it is the browser's generic placeholder. */
async function styleFor(src: string, checkPlaceholder: boolean): Promise<FaviconVisual | null> {
  const img = await loadImage(src);
  if (checkPlaceholder) {
    const placeholder = await getMissingSignature();
    if (placeholder && isSameImage(samplePixels(img, 16), placeholder)) return null;
  }
  const style = pickTileStyle(samplePixels(img, SAMPLE_SIZE));
  return style ? { ...style, faviconUrl: src } : null;
}

let cacheSchemaReady: Promise<unknown> | null = null;

/** Runs once per page load before the first cache read (see `CACHE_SCHEMA_VERSION`). */
function whenCacheReady(): Promise<unknown> {
  cacheSchemaReady ??= ensureCacheSchema(getKeyValueStore()).catch(() => undefined);
  return cacheSchemaReady;
}

async function analyze(pageUrl: string, host: string): Promise<FaviconVisual> {
  await whenCacheReady();
  const kv = getKeyValueStore();
  const cacheKey = `${KV_KEYS.faviconPrefix}${host}`;
  const faviconUrl = getPlatform().favicon.getFaviconUrl(pageUrl, FAVICON_SIZE) || null;
  const publicHost = onlineFallback ? getPublicHost(pageUrl) : null;
  const textTile: FaviconVisual = {
    color: fallbackColorForHost(host),
    tone: "color",
    faviconUrl: null,
  };

  const cached = await kv.get<CachedVisual>(cacheKey).catch(() => undefined);
  if (
    cached?.v === CACHE_SCHEMA_VERSION &&
    (cached.hasFavicon || cached.onlineTried || !publicHost)
  ) {
    if (!cached.hasFavicon) return textTile;
    return {
      color: cached.color,
      tone: cached.tone,
      faviconUrl: cached.remoteFavicon ?? faviconUrl,
    };
  }

  let visual: FaviconVisual | null = null;
  let remoteFavicon: string | undefined;
  if (faviconUrl) {
    visual = await styleFor(faviconUrl, true).catch(() => null);
  }
  if (!visual && publicHost) {
    // The browser has no icon for this site (e.g. never visited in this profile): ask online once.
    const remote = await fetchRemoteLimited(publicHost).catch(() => null);
    if (remote) {
      visual = await styleFor(remote, false).catch(() => null);
      if (visual) remoteFavicon = remote;
    }
  }
  visual ??= textTile;

  await kv
    .set<CachedVisual>(cacheKey, {
      v: CACHE_SCHEMA_VERSION,
      color: visual.color,
      tone: visual.tone,
      hasFavicon: visual.faviconUrl !== null,
      remoteFavicon,
      onlineTried: publicHost !== null,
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
  const revision = faviconRevision((s) => `${s.all}:${s.byHost[host] ?? 0}`);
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

/** Forgets this page's in-memory favicon results and re-resolves mounted tiles. */
export function forgetFaviconMemory(): void {
  memory.clear();
  pending.clear();
  missingSignature = null;
  faviconRevision.getState().bumpAll();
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
