import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteCustomIcon, setCustomIcon } from "#app/newtab/favicon/custom-icons";
import {
  clearFaviconCache,
  type FaviconVisual,
  faviconVisualForHost,
  fetchRemoteLimited,
  forgetFaviconHost,
  forgetFaviconMemory,
  resolveFaviconVisual,
  startFaviconConfigSync,
} from "#app/newtab/favicon/favicon-visual";
import { useConfigStore } from "#app/newtab/state/config-store";
import { getPlatform } from "#app/platform/index";
import { fetchRemoteFavicon } from "#app/platform/remote-favicon";
import { onBroadcast, type TesseraMessage } from "#app/shared/broadcast";
import { TesseraConfigSchema } from "#app/shared/config";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { type Deferred, deferred } from "#app/test/helpers";

const ICON_URL =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#000"/></svg>',
  );

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const yieldOneMicrotask = () => Promise.resolve();

function setOnline(enabled: boolean): void {
  useConfigStore.setState({
    config: TesseraConfigSchema.parse({ icons: { fetchMissingOnline: enabled } }),
  });
}

let stopSync: (() => void) | null = null;
let originalFetch: ReturnType<typeof getPlatform>["favicon"]["fetchRemoteFavicon"];

beforeEach(async () => {
  originalFetch = getPlatform().favicon.fetchRemoteFavicon;
  await clearFaviconCache();
  useConfigStore.setState({
    config: TesseraConfigSchema.parse({ icons: { fetchMissingOnline: true } }),
    loaded: true,
  });
  stopSync = startFaviconConfigSync();
});

afterEach(() => {
  setOnline(false);
  stopSync?.();
  stopSync = null;
  getPlatform().favicon.fetchRemoteFavicon = originalFetch;
  vi.unstubAllGlobals();
});

describe("remote favicon requests", () => {
  it("cancels queued and in-flight requests when the online fallback is disabled", async () => {
    type Call = {
      host: string;
      options?: { minSize?: number; signal?: AbortSignal };
      result: Deferred<string | null>;
    };
    const calls: Call[] = [];
    getPlatform().favicon.fetchRemoteFavicon = (host, options) => {
      const result = deferred<string | null>();
      calls.push({ host, options, result });
      return result.promise;
    };

    const active = ["a.test", "b.test", "c.test", "d.test"].map((host) => fetchRemoteLimited(host));
    await flush();
    expect(calls.map((call) => call.host)).toEqual(["a.test", "b.test", "c.test", "d.test"]);

    const queued = [fetchRemoteLimited("e.test"), fetchRemoteLimited("f.test")];
    await flush();
    expect(calls).toHaveLength(4);

    setOnline(false);
    expect(calls.every((call) => call.options?.signal?.aborted)).toBe(true);
    await flush();
    expect(calls).toHaveLength(4);

    for (const call of calls) call.result.resolve(ICON_URL);
    await expect(Promise.all(active)).resolves.toEqual([null, null, null, null]);
    await expect(Promise.all(queued)).resolves.toEqual([null, null]);
    expect(calls).toHaveLength(4);

    setOnline(true);
    const revived = fetchRemoteLimited("g.test");
    await flush();
    const last = calls[calls.length - 1];
    expect(last?.host).toBe("g.test");
    last?.result.resolve(ICON_URL);
    await expect(revived).resolves.toBe(ICON_URL);
  });

  it("discards a response when the host generation changed while it was in flight", async () => {
    const result = deferred<string | null>();
    getPlatform().favicon.fetchRemoteFavicon = () => result.promise;

    const pending = fetchRemoteLimited("stale.test");
    await flush();
    forgetFaviconHost("stale.test");
    result.resolve(ICON_URL);
    await expect(pending).resolves.toBeNull();
  });

  it("tracks generation by cache key so www.* hosts still fetch after forgetFaviconHost", async () => {
    forgetFaviconHost("github.com");
    getPlatform().favicon.fetchRemoteFavicon = async () => ICON_URL;

    await expect(
      fetchRemoteLimited("www.github.com", undefined, undefined, "github.com"),
    ).resolves.toBe(ICON_URL);
  });

  it("never runs more than four downloads, including during slot handoff", async () => {
    let active = 0;
    let maxActive = 0;
    const started: string[] = [];
    const pending = new Map<string, (value: string | null) => void>();
    getPlatform().favicon.fetchRemoteFavicon = (host) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      started.push(host);
      const result = deferred<string | null>();
      pending.set(host, (value) => {
        active -= 1;
        result.resolve(value);
      });
      return result.promise;
    };
    const release = (host: string) => {
      const settle = pending.get(host);
      if (!settle) throw new Error(`no pending request for ${host}`);
      pending.delete(host);
      settle(ICON_URL);
    };

    const first = ["h1.test", "h2.test", "h3.test", "h4.test"].map((host) =>
      fetchRemoteLimited(host),
    );
    await flush();
    expect(started).toEqual(["h1.test", "h2.test", "h3.test", "h4.test"]);
    expect(active).toBe(4);

    const queued = [fetchRemoteLimited("h5.test"), fetchRemoteLimited("h6.test")];
    await flush();
    expect(started).toHaveLength(4);

    release("h1.test");
    await yieldOneMicrotask();
    const late = fetchRemoteLimited("h7.test");
    await flush();
    expect(started).toEqual(["h1.test", "h2.test", "h3.test", "h4.test", "h5.test"]);
    expect(maxActive).toBeLessThanOrEqual(4);

    for (const host of ["h2.test", "h3.test", "h4.test", "h5.test", "h6.test", "h7.test"]) {
      release(host);
      await flush();
    }
    const all = await Promise.all([...first, ...queued, late]);
    expect(all).toEqual(Array.from({ length: 7 }, () => ICON_URL));
    expect(maxActive).toBe(4);
    expect(active).toBe(0);
  });
});

describe("favicon lookup across page loads", () => {
  const PAGE = "https://learned.example.com/";
  const LOCAL_ICON = "data:image/png;base64,bG9jYWw=";
  const REMOTE_ICON = "data:image/png;base64,cmVtb3Rl";
  let localIcon = "";
  let originalLocal: ReturnType<typeof getPlatform>["favicon"]["getFaviconUrl"];

  /** Decodes every `data:` image as a solid icon: 32 px local, 128 px remote. */
  function stubImages() {
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 0;
      naturalHeight = 0;
      set src(value: string) {
        const size = value === REMOTE_ICON ? 128 : 32;
        this.naturalWidth = size;
        this.naturalHeight = size;
        queueMicrotask(() => (value ? this.onload?.() : this.onerror?.()));
      }
    }
    vi.stubGlobal("Image", FakeImage);
    vi.stubGlobal("document", {
      createElement: () => {
        const context = {
          drawImage: () => undefined,
          getImageData: (_x: number, _y: number, width: number, height: number) => {
            const data = new Uint8ClampedArray(width * height * 4);
            // Alternating columns, so the icon is not taken for a block upscale.
            for (let i = 0; i < width * height; i++) {
              data.set(i % 2 ? [200, 30, 30, 255] : [160, 20, 20, 255], i * 4);
            }
            return { data };
          },
        };
        return { width: 0, height: 0, getContext: () => context, toDataURL: () => LOCAL_ICON };
      },
    });
  }

  const stored = () =>
    getKeyValueStore().get<{ hasFavicon: boolean; onlineTried: boolean }>(
      `${KV_KEYS.faviconPrefix}learned.example.com`,
    );

  function stubRemote(answer: () => Promise<string | null>) {
    const remote = vi.fn(answer);
    getPlatform().favicon.fetchRemoteFavicon = remote;
    return remote;
  }
  const offline = async (): Promise<string | null> => {
    throw new TypeError("Failed to fetch");
  };

  beforeEach(() => {
    localIcon = "";
    const { favicon } = getPlatform();
    originalLocal = favicon.getFaviconUrl;
    favicon.getFaviconUrl = (url) => (url === PAGE ? localIcon : "");
    stubImages();
  });

  afterEach(() => {
    getPlatform().favicon.getFaviconUrl = originalLocal;
  });

  it("asks once per page load while offline and again on the next one", async () => {
    let remote = stubRemote(offline);
    expect((await resolveFaviconVisual(PAGE)).faviconUrl).toBeNull();
    expect((await resolveFaviconVisual(PAGE)).faviconUrl).toBeNull();
    expect(remote).toHaveBeenCalledTimes(1);
    expect(await stored()).toMatchObject({ hasFavicon: false, onlineTried: false });

    forgetFaviconMemory();
    remote = stubRemote(async () => REMOTE_ICON);
    expect((await resolveFaviconVisual(PAGE)).faviconUrl).toBe(REMOTE_ICON);
    expect(remote).toHaveBeenCalledTimes(1);
    expect(await stored()).toMatchObject({ hasFavicon: true, onlineTried: true });
  });

  it("remembers a definitive miss, so the next page load does not ask", async () => {
    const remote = stubRemote(async () => null);
    await resolveFaviconVisual(PAGE);
    expect(await stored()).toMatchObject({ hasFavicon: false, onlineTried: true });
    forgetFaviconMemory();
    expect((await resolveFaviconVisual(PAGE)).faviconUrl).toBeNull();
    expect(remote).toHaveBeenCalledTimes(1);
  });

  it("retries the sharper version of a cached local icon until the services answer", async () => {
    localIcon = LOCAL_ICON;
    const remote = stubRemote(offline);
    for (const load of [1, 2]) {
      expect((await resolveFaviconVisual(PAGE)).faviconUrl).toBe(LOCAL_ICON);
      expect(remote).toHaveBeenCalledTimes(load);
      expect(await stored()).toMatchObject({ hasFavicon: true, onlineTried: false });
      forgetFaviconMemory();
    }
    stubRemote(async () => null);
    expect((await resolveFaviconVisual(PAGE)).faviconUrl).toBe(LOCAL_ICON);
    expect(await stored()).toMatchObject({ hasFavicon: true, onlineTried: true });
  });

  it("upgrades a cached text tile once the browser knows the icon, without the network", async () => {
    const remote = stubRemote(async () => null);
    await resolveFaviconVisual(PAGE);
    forgetFaviconMemory();

    localIcon = LOCAL_ICON;
    expect((await resolveFaviconVisual(PAGE)).faviconUrl).toBe(LOCAL_ICON);
    expect(await stored()).toMatchObject({ hasFavicon: true, onlineTried: true });
    forgetFaviconMemory();
    expect((await resolveFaviconVisual(PAGE)).faviconUrl).toBe(LOCAL_ICON);
    expect(remote).toHaveBeenCalledTimes(1);
  });
});

describe("remote favicon adapter", () => {
  it("aborts an in-flight request and does not try the next provider", async () => {
    const controller = new AbortController();
    const requested: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      requested.push(String(input));
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });

    const result = fetchRemoteFavicon("example.com", { signal: controller.signal });
    expect(requested).toHaveLength(1);
    controller.abort();
    await expect(result).resolves.toBeNull();
    expect(requested).toHaveLength(1);
  });

  it("skips fetching when the signal is already aborted", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchRemoteFavicon("example.com", { signal: controller.signal }),
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("favicon visual host identity", () => {
  it("does not return a previous host's visual after the URL changes", () => {
    const oldHost = "old-visual.example";
    const newHost = "new-visual.example";
    forgetFaviconHost(oldHost);
    forgetFaviconHost(newHost);
    const oldVisual: FaviconVisual = {
      color: "#c0392b",
      tone: "color",
      faviconUrl: "data:image/png;base64,b2xk",
      fullBleed: false,
    };
    const state = { host: oldHost, visual: oldVisual };
    expect(faviconVisualForHost(oldHost, true, state)).toBe(oldVisual);
    expect(faviconVisualForHost(newHost, true, state)).toBeNull();
  });
});

describe("custom icon changes", () => {
  it("announce the bookmark to other pages on every save and delete", async () => {
    const messages: TesseraMessage[] = [];
    const stop = onBroadcast((message) => messages.push(message));
    try {
      await setCustomIcon("42", new Blob(["icon"]), { prepared: true });
      await vi.waitFor(() => expect(messages).toHaveLength(1));
      await deleteCustomIcon("42");
      await vi.waitFor(() => expect(messages).toHaveLength(2));
      await flush();
      expect(messages).toEqual([
        { type: "custom-icon-changed", id: "42" },
        { type: "custom-icon-changed", id: "42" },
      ]);
    } finally {
      stop();
    }
  });

  it("propagates a delete failure without announcing a change", async () => {
    const messages: TesseraMessage[] = [];
    const stop = onBroadcast((message) => messages.push(message));
    const store = getKeyValueStore();
    const deleteIcon = vi.spyOn(store, "delete").mockRejectedValueOnce(new Error("IDB failed"));
    try {
      await expect(deleteCustomIcon("42")).rejects.toThrow("IDB failed");
      await flush();
      expect(messages).toEqual([]);
    } finally {
      deleteIcon.mockRestore();
      stop();
    }
  });
});
