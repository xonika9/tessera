import { useEffect, useState } from "react";
import { create } from "zustand";
import { useConfigStore } from "#app/newtab/state/config-store";
import { getPlatform } from "#app/platform/index";
import { broadcast } from "#app/shared/broadcast";
import {
  fallbackColorForHost,
  opaquePlateColor,
  pickTileStyle,
  type TileTone,
} from "#app/shared/color";
import {
  CACHE_SCHEMA_VERSION,
  createOnDemandCache,
  ensureCacheSchema,
  getKeyValueStore,
  KV_KEYS,
} from "#app/shared/kv";
import { getFaviconHostKey, getPublicHost } from "#app/shared/url";

/** Tile appearance derived from a bookmark's favicon; cached per host in IndexedDB. */
export interface FaviconVisual {
  color: string;
  /** Tile color class from `pickTileStyle` (exposed as `data-tone` for tests). */
  tone: TileTone;
  /** `null` when the site has no favicon → render the domain text badge instead. */
  faviconUrl: string | null;
  /**
   * Large icon (≥ 64 px or vector) on its own opaque plate: can fill the whole tile like
   * an app icon. `color` is then the plate's edge color, shown behind its rounded corners.
   */
  fullBleed: boolean;
  /**
   * The browser's local favicon shown while a sharper online icon is still loading;
   * tiles stay in `data-state="loading"` until the final visual is known.
   */
  provisional?: boolean;
}

interface CachedVisual {
  v: number;
  color: string;
  tone: TileTone;
  hasFavicon: boolean;
  /** Favicon downloaded by the online fallback (`data:` URL), kept so the network is hit once. */
  remoteFavicon?: string;
  /** The online services already answered for this host (found or not). */
  onlineTried: boolean;
  /** The browser's own favicon at its real pixel size (`data:` URL), see `nativeFavicon`. */
  localFavicon?: string;
  fullBleed?: boolean;
}

/** Parallel downloads from the online favicon service. */
const REMOTE_CONCURRENCY = 4;
/**
 * Requested size of the browser's favicon. Chrome stores favicons at 16/32 px and serves
 * larger requests (or the same request on a Retina screen) as a blocky nearest-neighbor
 * upscale; `nativeFavicon` undoes that so the page can scale the real pixels smoothly.
 */
const FAVICON_SIZE = 32;
/**
 * An online icon replaces the browser's own favicon when it is at least this many times
 * larger (16 → 24+, 32 → 48+); tiles draw icons at ~45 CSS px (~90 device px on Retina).
 */
const HIRES_FACTOR = 1.5;
const SAMPLE_SIZE = 32;
/** Smaller favicons would look blurry stretched over the whole tile. */
const FULL_BLEED_MIN_SIZE = 64;
/** Unresolvable host: whatever the browser returns for it is its generic placeholder icon. */
const MISSING_FAVICON_PROBE = "https://tessera-missing-favicon.invalid/";

const memory = new Map<string, FaviconVisual>();
/** Local visuals shown while a sharper online favicon is still being fetched. */
const provisional = new Map<string, FaviconVisual>();
const pending = new Map<string, Promise<FaviconVisual>>();
/**
 * Bumped whenever results are forgotten (all hosts, or one host), so an analysis that
 * was already running then cannot write its now-outdated result back afterwards.
 */
let generation = 0;
const hostGenerations = new Map<string, number>();
const generationOf = (host: string) => `${generation}:${hostGenerations.get(host) ?? 0}`;
/** Bumped, for one host or all, whenever mounted tiles must look their visual up again. */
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
/** Upper bound on stored favicon entries kept in JS memory (only requested hosts are read). */
const STORED_VISUAL_CACHE_LIMIT = 256;
/**
 * Cached visuals from earlier page loads. Only the hosts requested by mounted tiles are
 * read, in batched IndexedDB transactions, and the load is bounded so a large cache does
 * not hold unused `data:` URLs in memory.
 */
const storedVisuals = createOnDemandCache<CachedVisual>({ maxEntries: STORED_VISUAL_CACHE_LIMIT });

/** The "Fetch missing favicons online" setting. */
const onlineFallbackEnabled = () => useConfigStore.getState().config.icons.fetchMissingOnline;

/** Cancels every in-flight online request so a setting change takes effect immediately. */
let remoteFetches = new AbortController();
function cancelRemoteFetches(): void {
  remoteFetches.abort();
  remoteFetches = new AbortController();
}

/** Forgets every resolved and running lookup of this page (not the stored cache). */
function forgetResults(): void {
  generation += 1;
  memory.clear();
  provisional.clear();
  pending.clear();
  cancelPendingWrites();
}

/** Re-resolves every tile when "Fetch missing favicons online" changes. */
export function startFaviconConfigSync(): () => void {
  void whenCacheReady();
  return useConfigStore.subscribe((state, prev) => {
    if (state.config.icons.fetchMissingOnline === prev.config.icons.fetchMissingOnline) return;
    forgetResults();
    cancelRemoteFetches();
    faviconRevision.getState().bumpAll();
  });
}

let activeDownloads = 0;

/** Waiting downloads, oldest first; calling one hands it a slot. */
const downloadQueue: (() => void)[] = [];

/** Takes a download slot, or waits in FIFO order; `false` when aborted while waiting. */
function acquireDownloadSlot(signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  if (activeDownloads < REMOTE_CONCURRENCY) {
    activeDownloads += 1;
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    const grant = () => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    };
    const onAbort = () => {
      const index = downloadQueue.indexOf(grant);
      if (index !== -1) downloadQueue.splice(index, 1);
      resolve(false);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    downloadQueue.push(grant);
  });
}

/** Hands a freed slot directly to the next waiter so a new caller cannot jump ahead. */
function releaseDownloadSlot(): void {
  const next = downloadQueue.shift();
  if (next) next();
  else activeDownloads -= 1;
}

/**
 * Fetches `host`'s favicon through the online adapter within the concurrency limit.
 * Returns `null` when the online fallback was disabled or the result became stale
 * before waiting for a slot, after getting one, or after the response arrives.
 * Rejects when the services could not answer.
 */
export async function fetchRemoteLimited(
  host: string,
  options?: { minSize?: number },
  startedAt?: string,
  cacheHost: string = host,
): Promise<string | null> {
  const expected = startedAt ?? generationOf(cacheHost);
  const signal = remoteFetches.signal;
  const allowed = () =>
    onlineFallbackEnabled() && !signal.aborted && generationOf(cacheHost) === expected;
  if (!allowed()) return null;
  const granted = await acquireDownloadSlot(signal);
  if (!granted) return null;
  try {
    // The setting or generation may have changed while this request was queued.
    if (!allowed()) return null;
    const url = await getPlatform().favicon.fetchRemoteFavicon(host, { ...options, signal });
    return allowed() ? url : null;
  } finally {
    releaseDownloadSlot();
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

function samplePixels(img: CanvasImageSource, size: number): Uint8ClampedArray {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return new Uint8ClampedArray();
  ctx.drawImage(img, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

/** Every `block`×`block` square of the image is a single color (a nearest-neighbor upscale). */
function isBlockUpscale(pixels: Uint8ClampedArray, width: number, block: number): boolean {
  const at = (x: number, y: number, c: number) => pixels[(y * width + x) * 4 + c] ?? 0;
  for (let y = 0; y < width; y += block) {
    for (let x = 0; x < width; x += block) {
      for (let dy = 0; dy < block; dy++) {
        for (let dx = 0; dx < block; dx++) {
          for (let c = 0; c < 4; c++) {
            if (Math.abs(at(x + dx, y + dy, c) - at(x, y, c)) > 2) return false;
          }
        }
      }
    }
  }
  return true;
}

interface NativeFavicon {
  url: string;
  /** Real pixel size (what an online icon must beat). */
  size: number;
  /** The decoded image at `url` and its width, so it is decoded only once. */
  image: CanvasImageSource;
  width: number;
}

const isSvgDataUrl = (src: string) => src.startsWith("data:image/svg");

/**
 * The browser's favicon at its real resolution. Chrome may hand back a 16/32 px icon
 * blown up 2×/4×/8× with hard pixel blocks (always on Retina screens); such an image is
 * shrunk back to the original pixels (`data:` URL) so the tile scales it smoothly and
 * its true size decides whether it is large enough to fill a tile.
 */
async function nativeFavicon(src: string): Promise<NativeFavicon> {
  const img = await loadImage(src);
  const width = img.naturalWidth;
  const asIs = (size: number) => ({ url: src, size, image: img, width });
  if (isSvgDataUrl(src) || width === 0 || width !== img.naturalHeight) {
    return asIs(FAVICON_SIZE);
  }
  const pixels = samplePixels(img, width);
  const block = [8, 4, 2].find(
    (k) => width % k === 0 && width / k >= 16 && isBlockUpscale(pixels, width, k),
  );
  if (!block) return asIs(width);
  const size = width / block;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return asIs(width);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, size, size);
  return { url: canvas.toDataURL("image/png"), size, image: canvas, width: size };
}

/** Tile style for the browser's own favicon (`null`: none, or only its placeholder). */
async function fromBrowser(
  faviconUrl: string,
): Promise<{ visual: FaviconVisual; size: number; localFavicon?: string } | null> {
  const local = await nativeFavicon(faviconUrl).catch(() => null);
  if (!local) return null;
  const visual = await styleFor(local.url, local.image, local.width, true).catch(() => null);
  if (!visual) return null;
  return {
    visual,
    size: local.size,
    localFavicon: local.url !== faviconUrl ? local.url : undefined,
  };
}

/** `failed`: the services could not answer, so a later page load should ask again. */
type NetworkResult =
  | { status: "found"; visual: FaviconVisual; url: string }
  | { status: "missing" }
  | { status: "failed" };

/** Tile style for an icon from the online services (`data:` URL kept as `url`). */
async function fromNetwork(
  publicHost: string,
  cacheHost: string,
  startedAt: string,
  options?: { minSize?: number },
): Promise<NetworkResult> {
  let url: string | null;
  try {
    url = await fetchRemoteLimited(publicHost, options, startedAt, cacheHost);
  } catch {
    return { status: "failed" };
  }
  if (!url) return { status: "missing" };
  const visual = await loadImage(url)
    .then((img) => styleFor(url, img, img.naturalWidth, false))
    .catch(() => null);
  if (!visual) return { status: "missing" };
  if (!onlineFallbackEnabled() || generationOf(cacheHost) !== startedAt) {
    return { status: "missing" };
  }
  return { status: "found", visual, url };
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

/**
 * Tile style for a decoded favicon `image` of `width` px served at `src`, or `null`
 * when it is the browser's generic placeholder.
 */
async function styleFor(
  src: string,
  image: CanvasImageSource,
  width: number,
  checkPlaceholder: boolean,
): Promise<FaviconVisual | null> {
  if (checkPlaceholder) {
    const placeholder = await getMissingSignature();
    if (placeholder && isSameImage(samplePixels(image, 16), placeholder)) return null;
  }
  const pixels = samplePixels(image, SAMPLE_SIZE);
  const style = pickTileStyle(pixels);
  if (!style) return null;
  // Vector images report their declared size; Chrome's own favicons are at most 32 px.
  const large = width >= FULL_BLEED_MIN_SIZE || isSvgDataUrl(src);
  const plate = large ? opaquePlateColor(pixels, SAMPLE_SIZE) : null;
  return plate
    ? { ...style, color: plate, faviconUrl: src, fullBleed: true }
    : { ...style, faviconUrl: src, fullBleed: false };
}

/**
 * How a favicon is drawn: `full` covers the whole tile/cell (large icons on their own
 * opaque plate, or every icon in the `full` style), `plain` sits on a white surface.
 */
export type FaviconLayout = "full" | "plain";

export function faviconLayout(
  visual: FaviconVisual,
  style: "full" | "plain" | "adaptive",
): FaviconLayout {
  if (style === "adaptive") return visual.fullBleed ? "full" : "plain";
  return style;
}

let cacheSchemaReady: Promise<unknown> | null = null;

/** Runs once per page load before the first cache read (see `CACHE_SCHEMA_VERSION`). */
function whenCacheReady(): Promise<unknown> {
  cacheSchemaReady ??= ensureCacheSchema(getKeyValueStore()).catch(() => undefined);
  return cacheSchemaReady;
}

interface PendingVisualWrite {
  host: string;
  cacheKey: string;
  expectedGeneration: string;
  value: CachedVisual;
  waiters: (() => void)[];
}

const pendingWrites = new Map<string, PendingVisualWrite>();
let writeFlushScheduled = false;
let writeFlushInFlight = false;

function resolveWriteWaiters(entries: Iterable<PendingVisualWrite>): void {
  for (const entry of entries) {
    for (const resolve of entry.waiters) resolve();
  }
}

function cancelPendingWrites(cacheKey?: string): void {
  if (cacheKey !== undefined) {
    const entry = pendingWrites.get(cacheKey);
    if (!entry) return;
    pendingWrites.delete(cacheKey);
    resolveWriteWaiters([entry]);
    return;
  }
  if (pendingWrites.size === 0) return;
  const cancelled = [...pendingWrites.values()];
  pendingWrites.clear();
  resolveWriteWaiters(cancelled);
}

function scheduleWriteFlush(): void {
  if (writeFlushScheduled || writeFlushInFlight || pendingWrites.size === 0) return;
  writeFlushScheduled = true;
  queueMicrotask(() => {
    writeFlushScheduled = false;
    void flushPendingWrites();
  });
}

async function flushPendingWrites(): Promise<void> {
  if (writeFlushInFlight || pendingWrites.size === 0) return;
  const batch: PendingVisualWrite[] = [];
  const stale: PendingVisualWrite[] = [];
  for (const entry of pendingWrites.values()) {
    if (generationOf(entry.host) === entry.expectedGeneration) batch.push(entry);
    else stale.push(entry);
  }
  pendingWrites.clear();
  if (stale.length > 0) resolveWriteWaiters(stale);
  if (batch.length === 0) return;

  writeFlushInFlight = true;
  try {
    const puts: [string, CachedVisual][] = batch.map((entry) => [entry.cacheKey, entry.value]);
    await getKeyValueStore().replace({ puts });
  } catch {
    // A failed write only means these hosts are analyzed again next time.
  } finally {
    writeFlushInFlight = false;
    resolveWriteWaiters(batch);
    if (pendingWrites.size > 0) scheduleWriteFlush();
  }
}

/**
 * Caches a host's visual, coalescing concurrent writes (same microtask or arriving while a
 * previous batch transaction is in flight) into one IndexedDB `readwrite` transaction.
 * Promises resolve only after the transaction settles (or after invalidation cancels the write).
 */
function storeVisual(
  host: string,
  expectedGeneration: string,
  cacheKey: string,
  visual: FaviconVisual,
  source: Pick<CachedVisual, "remoteFavicon" | "localFavicon" | "onlineTried">,
): Promise<void> {
  if (generationOf(host) !== expectedGeneration) return Promise.resolve();
  storedVisuals.invalidate(cacheKey);
  const value: CachedVisual = {
    v: CACHE_SCHEMA_VERSION,
    color: visual.color,
    tone: visual.tone,
    hasFavicon: visual.faviconUrl !== null,
    fullBleed: visual.fullBleed,
    ...source,
  };
  return new Promise<void>((resolve) => {
    const existing = pendingWrites.get(cacheKey);
    if (existing) {
      if (generationOf(existing.host) !== existing.expectedGeneration) {
        resolveWriteWaiters([existing]);
        pendingWrites.set(cacheKey, {
          host,
          cacheKey,
          expectedGeneration,
          value,
          waiters: [resolve],
        });
      } else {
        existing.value = value;
        existing.waiters.push(resolve);
      }
    } else {
      pendingWrites.set(cacheKey, {
        host,
        cacheKey,
        expectedGeneration,
        value,
        waiters: [resolve],
      });
    }
    scheduleWriteFlush();
  });
}

/** Shows `visual` on mounted tiles while the online lookup for `host` is still running. */
function showProvisional(host: string, visual: FaviconVisual, startedAt: string): void {
  if (generationOf(host) !== startedAt) return;
  provisional.set(host, { ...visual, provisional: true });
  faviconRevision.getState().bump(host);
}

function textVisual(host: string): FaviconVisual {
  return {
    color: fallbackColorForHost(host),
    tone: "color",
    faviconUrl: null,
    fullBleed: false,
  };
}

function visualFromStored(cached: CachedVisual, faviconUrl: string | null): FaviconVisual {
  return {
    color: cached.color,
    tone: cached.tone,
    fullBleed: cached.fullBleed ?? false,
    faviconUrl: cached.remoteFavicon ?? cached.localFavicon ?? faviconUrl,
  };
}

async function analyze(pageUrl: string, host: string): Promise<FaviconVisual> {
  const startedAt = generationOf(host);
  await whenCacheReady();
  const cacheKey = `${KV_KEYS.faviconPrefix}${host}`;
  const favicon = getPlatform().favicon;
  const faviconUrl = favicon.getFaviconUrl(pageUrl, FAVICON_SIZE) || null;
  const publicHost = onlineFallbackEnabled() ? getPublicHost(pageUrl) : null;
  const textTile = textVisual(host);

  const stored = await storedVisuals.get(cacheKey).catch(() => undefined);
  const cached = stored?.v === CACHE_SCHEMA_VERSION ? stored : undefined;
  if (cached && (cached.hasFavicon || cached.onlineTried || !publicHost)) {
    if (!cached.hasFavicon) {
      // The browser may have learned this site's icon since (e.g. on the first visit).
      const learned = faviconUrl ? await fromBrowser(faviconUrl) : null;
      if (!learned) return textTile;
      if (generationOf(host) === startedAt) {
        await storeVisual(host, startedAt, cacheKey, learned.visual, {
          localFavicon: learned.localFavicon,
          onlineTried: cached.onlineTried,
        });
      }
      return learned.visual;
    }
    const cachedVisual = visualFromStored(cached, faviconUrl);
    // Cached while online fetching was off or unreachable: ask now, keeping the browser's
    // icon if no sharper one exists, and remember the attempt once the services answered.
    if (!publicHost || cached.onlineTried || cached.remoteFavicon) return cachedVisual;
    showProvisional(host, cachedVisual, startedAt);
    const existingUrl = cached.localFavicon ?? faviconUrl;
    const existingWidth = existingUrl
      ? await loadImage(existingUrl)
          .then((img) => img.naturalWidth)
          .catch(() => 0)
      : 0;
    const sharp = await fromNetwork(publicHost, host, startedAt, {
      minSize: Math.ceil((existingWidth || FAVICON_SIZE) * HIRES_FACTOR),
    });
    if (sharp.status === "failed") return cachedVisual;
    const found = sharp.status === "found" ? sharp : null;
    const visual = found?.visual ?? cachedVisual;
    if (generationOf(host) !== startedAt || !onlineFallbackEnabled()) return visual;
    await storeVisual(host, startedAt, cacheKey, visual, {
      remoteFavicon: found?.url,
      localFavicon: cached.localFavicon,
      onlineTried: true,
    });
    return visual;
  }

  let onlineTried = publicHost !== null;
  let found: { visual: FaviconVisual; remoteFavicon?: string; localFavicon?: string } | null = null;
  const local = faviconUrl ? await fromBrowser(faviconUrl) : null;
  if (local) {
    // The browser's favicon is at most 32 px: show it right away while a sharper online
    // version is requested, and swap only when that larger icon arrives.
    if (publicHost) showProvisional(host, local.visual, startedAt);
    const minSize = Math.ceil(local.size * HIRES_FACTOR);
    const sharp = publicHost ? await fromNetwork(publicHost, host, startedAt, { minSize }) : null;
    if (sharp?.status === "failed") onlineTried = false;
    found =
      sharp?.status === "found"
        ? { visual: sharp.visual, remoteFavicon: sharp.url }
        : { visual: local.visual, localFavicon: local.localFavicon };
  } else if (publicHost) {
    // The browser has no icon for this site (e.g. never visited in this profile): ask online once.
    // A text tile cached after an unanswered lookup stays visible while asking again.
    if (cached) showProvisional(host, textTile, startedAt);
    const remote = await fromNetwork(publicHost, host, startedAt);
    if (remote.status === "failed") onlineTried = false;
    if (remote.status === "found") found = { visual: remote.visual, remoteFavicon: remote.url };
  }
  const visual = found?.visual ?? textTile;
  const { remoteFavicon, localFavicon } = found ?? {};

  if (generationOf(host) !== startedAt) return visual;
  if (!onlineFallbackEnabled() && publicHost !== null) return visual;
  await storeVisual(host, startedAt, cacheKey, visual, {
    remoteFavicon,
    localFavicon,
    onlineTried,
  });
  return visual;
}

/**
 * Resolves a folder-preview visual using only the stored cache and the browser's local
 * favicon, never the online services. The result is not stored in the page's resolved
 * memory, so opening the folder still runs the normal lookup (including online fallback).
 */
export async function resolveFaviconPreview(pageUrl: string): Promise<FaviconVisual> {
  const host = getFaviconHostKey(pageUrl);
  const known = memory.get(host);
  if (known) return known;
  await whenCacheReady();
  const cacheKey = `${KV_KEYS.faviconPrefix}${host}`;
  const favicon = getPlatform().favicon;
  const faviconUrl = favicon.getFaviconUrl(pageUrl, FAVICON_SIZE) || null;
  const stored = await storedVisuals.get(cacheKey).catch(() => undefined);
  const cached = stored?.v === CACHE_SCHEMA_VERSION ? stored : undefined;
  if (cached?.hasFavicon) {
    const visual = visualFromStored(cached, faviconUrl);
    if (visual.faviconUrl) return visual;
  }
  if (faviconUrl) {
    const local = await fromBrowser(faviconUrl).catch(() => null);
    if (local) return local.visual;
  }
  return textVisual(host);
}

/** The visual for `pageUrl`, looked up at most once per host and page load. */
export function resolveFaviconVisual(pageUrl: string): Promise<FaviconVisual> {
  const host = getFaviconHostKey(pageUrl);
  const known = memory.get(host);
  if (known) return Promise.resolve(known);
  let promise = pending.get(host);
  if (!promise) {
    const startedAt = generationOf(host);
    const analysis: Promise<FaviconVisual> = analyze(pageUrl, host)
      .then((visual) => {
        if (generationOf(host) === startedAt) {
          memory.set(host, visual);
          provisional.delete(host);
        }
        return visual;
      })
      .finally(() => {
        if (pending.get(host) === analysis) pending.delete(host);
      });
    promise = analysis;
    pending.set(host, promise);
  }
  return promise;
}

interface HostVisualState {
  host: string;
  visual: FaviconVisual | null;
}

const cachedVisual = (host: string): FaviconVisual | null =>
  memory.get(host) ?? provisional.get(host) ?? null;

/** A stored hook state is only valid for the host it was loaded for. */
export function faviconVisualForHost(
  host: string,
  enabled: boolean,
  state: HostVisualState | null,
): FaviconVisual | null {
  if (!enabled) return memory.get(host) ?? null;
  return state?.host === host ? state.visual : cachedVisual(host);
}

export interface FaviconLookupOptions {
  /** When false, only cached and browser-local icons are used (no online requests). */
  allowRemote?: boolean;
}

/**
 * Returns the cached visual synchronously when known, otherwise `null` until resolved.
 * With `enabled` false no lookup starts (though an existing in-memory hit is still returned
 * so warm remounts do not flash a placeholder while waiting for custom-icon lookup).
 */
export function useFaviconVisual(
  pageUrl: string,
  enabled = true,
  options?: FaviconLookupOptions,
): FaviconVisual | null {
  const host = getFaviconHostKey(pageUrl);
  const allowRemote = options?.allowRemote ?? true;
  const [state, setState] = useState<HostVisualState>(() => ({
    host,
    visual: cachedVisual(host),
  }));

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let lookup = 0;
    const sync = () => {
      const current = ++lookup;
      const known = memory.get(host);
      if (known) {
        setState({ host, visual: known });
        return;
      }
      if (!allowRemote) {
        setState({ host, visual: null });
        void resolveFaviconPreview(pageUrl).then((next) => {
          if (alive && current === lookup) {
            setState({ host, visual: next });
          }
        });
        return;
      }
      setState({ host, visual: provisional.get(host) ?? null });
      const startedAt = generationOf(host);
      void resolveFaviconVisual(pageUrl).then((next) => {
        if (alive && current === lookup && generationOf(host) === startedAt) {
          setState({ host, visual: next });
        }
      });
    };
    let lastAll = faviconRevision.getState().all;
    let lastHost = faviconRevision.getState().byHost[host] ?? 0;
    const unsubscribe = faviconRevision.subscribe((state) => {
      const nextHost = state.byHost[host] ?? 0;
      if (state.all === lastAll && nextHost === lastHost) return;
      lastAll = state.all;
      lastHost = nextHost;
      sync();
    });
    sync();
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [host, pageUrl, enabled, allowRemote]);

  return faviconVisualForHost(host, enabled, state);
}

/** Drops this page's in-memory results and its snapshot of the stored cache. */
function dropMemory(): void {
  forgetResults();
  missingSignature = null;
  storedVisuals.reset();
}

/** Forgets this page's in-memory favicon results and re-resolves mounted tiles. */
export function forgetFaviconMemory(): void {
  dropMemory();
  faviconRevision.getState().bumpAll();
}

/** Drops every cached favicon and tile color ("Clear cache") and tells the other open pages. */
export async function clearFaviconCache(): Promise<void> {
  dropMemory();
  await getKeyValueStore().deleteByPrefix(KV_KEYS.faviconPrefix);
  broadcast({ type: "favicon-cache-cleared" });
}

/** Drops this host's in-memory result, in-flight request, and snapshot of its stored cache. */
function invalidateFaviconHost(host: string): void {
  hostGenerations.set(host, (hostGenerations.get(host) ?? 0) + 1);
  memory.delete(host);
  provisional.delete(host);
  pending.delete(host);
  const cacheKey = `${KV_KEYS.faviconPrefix}${host}`;
  storedVisuals.invalidate(cacheKey);
  cancelPendingWrites(cacheKey);
}

/** Forgets this page's in-memory result for one host and re-resolves its tiles. */
export function forgetFaviconHost(host: string): void {
  invalidateFaviconHost(host);
  faviconRevision.getState().bump(host);
}

/** Forgets the cached color/favicon of one host so it is analyzed again ("Refresh favicon"). */
export async function refreshFaviconVisual(pageUrl: string): Promise<void> {
  const host = getFaviconHostKey(pageUrl);
  // Invalidate before awaiting cleanup so a stale in-flight analysis cannot write its
  // result back to memory or IndexedDB while the cached entry is being deleted.
  invalidateFaviconHost(host);
  await getKeyValueStore()
    .delete(`${KV_KEYS.faviconPrefix}${host}`)
    .catch(() => undefined);
  forgetFaviconHost(host);
  broadcast({ type: "favicon-refreshed", host });
}
