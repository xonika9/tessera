import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearFaviconCache,
  fetchRemoteLimited,
  forgetFaviconHost,
  startFaviconConfigSync,
} from "#app/newtab/favicon/favicon-visual";
import { useConfigStore } from "#app/newtab/state/config-store";
import { getPlatform } from "#app/platform/index";
import { fetchRemoteFavicon } from "#app/platform/remote-favicon";
import { TesseraConfigSchema } from "#app/shared/config";

const ICON_URL =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#000"/></svg>',
  );

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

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

    // Even an adapter that ignores the abort signal cannot leak a late result through.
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
    // Let h1's `finally` hand its slot to h5; a new caller arrives before h5 resumes.
    await Promise.resolve();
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
