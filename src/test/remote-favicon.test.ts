import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchRemoteFavicon } from "#app/platform/remote-favicon";

interface ImageResponseOptions {
  type?: string | null;
  contentLength?: string | number;
  fill?: number;
  status?: number;
}

function bytes(size: number, fill = 1): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(new ArrayBuffer(size));
  data.fill(fill);
  return data;
}

function imageResponse(size: number, options: ImageResponseOptions = {}): Response {
  const { type = "image/png", contentLength, fill = 1, status = 200 } = options;
  const headers = new Headers();
  if (type !== null) headers.set("content-type", type);
  if (contentLength !== undefined) headers.set("content-length", String(contentLength));
  const blob = new Blob([bytes(size, fill)], { type: type ?? "" });
  return new Response(blob, { status, headers });
}

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(
    async (input, init) => {
      const response = await handler(input, init);
      if (!response.url) {
        Object.defineProperty(response, "url", { value: String(input), configurable: true });
      }
      return response;
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function stubDecoder(
  result: (
    call: number,
    blob: Blob,
  ) =>
    | { width: number; height: number }
    | "corrupt"
    | Promise<{ width: number; height: number } | "corrupt"> = () => ({
    width: 128,
    height: 128,
  }),
) {
  let calls = 0;
  const closeCalls: ReturnType<typeof vi.fn>[] = [];
  const decoder = vi.fn<(blob: Blob) => Promise<ImageBitmap>>(async (blob) => {
    const next = await result(calls++, blob);
    if (next === "corrupt") throw new Error("cannot decode raster image");
    const close = vi.fn();
    closeCalls.push(close);
    return { width: next.width, height: next.height, close } as unknown as ImageBitmap;
  });
  vi.stubGlobal("createImageBitmap", decoder);
  return { decoder, closeCalls };
}

function decodeDataUrl(value: string | null): { header: string; binary: string } {
  expect(value).toMatch(/^data:image\/[a-z0-9.+-]+;base64,/);
  const [header = "", payload = ""] = (value ?? "").split(",");
  return { header, binary: atob(payload) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fetchRemoteFavicon fallback", () => {
  it("falls back to the second source when the first raster is corrupted", async () => {
    const fetchMock = stubFetch((url) =>
      url.startsWith("https://www.google.com/")
        ? imageResponse(128, { fill: 1 })
        : imageResponse(128, { fill: 2 }),
    );
    const { decoder, closeCalls } = stubDecoder(async (_call, blob) => {
      const first = new Uint8Array(await blob.slice(0, 1).arrayBuffer())[0];
      return first === 1 ? "corrupt" : { width: 128, height: 128 };
    });

    const result = await fetchRemoteFavicon("example.com");
    const { binary } = decodeDataUrl(result);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(decoder).toHaveBeenCalledTimes(2);
    expect(closeCalls).toHaveLength(1);
    expect(binary.length).toBe(128);
    expect(binary.charCodeAt(0)).toBe(2);
  });

  it("falls back to the second source on timeout", async () => {
    const fetchMock = stubFetch((url, init) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      if (url.startsWith("https://www.google.com/")) {
        return Promise.reject(new DOMException("timed out", "TimeoutError"));
      }
      return imageResponse(128, { fill: 2 });
    });
    stubDecoder();

    const result = await fetchRemoteFavicon("example.com");
    const { binary } = decodeDataUrl(result);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(binary.charCodeAt(0)).toBe(2);
  });

  it("falls back to the second source on 404", async () => {
    const fetchMock = stubFetch((url) =>
      url.startsWith("https://www.google.com/")
        ? imageResponse(128, { type: "text/html", fill: 1, status: 404 })
        : imageResponse(128, { fill: 2 }),
    );
    const { decoder } = stubDecoder();

    const result = await fetchRemoteFavicon("example.com");
    const { binary } = decodeDataUrl(result);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(decoder).toHaveBeenCalledTimes(1);
    expect(binary.charCodeAt(0)).toBe(2);
  });

  it("stops fetching after the first source succeeds", async () => {
    const fetchMock = stubFetch(() => imageResponse(128, { fill: 3 }));
    const { decoder, closeCalls } = stubDecoder();

    const result = await fetchRemoteFavicon("example.com");
    const { binary } = decodeDataUrl(result);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(decoder).toHaveBeenCalledTimes(1);
    expect(closeCalls).toHaveLength(1);
    expect(binary.charCodeAt(0)).toBe(3);
  });
});

describe("fetchRemoteFavicon definitive and transient misses", () => {
  const isGoogle = (url: string) => url.startsWith("https://www.google.com/");
  const notFound = () => imageResponse(128, { status: 404 });
  const offline = () => Promise.reject(new TypeError("Failed to fetch"));

  it("resolves null when every source answers 404", async () => {
    const fetchMock = stubFetch(notFound);
    expect(await fetchRemoteFavicon("example.com")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["the network is down", offline],
    ["a request times out", () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
    ["the service answers 429", () => imageResponse(128, { status: 429 })],
    ["the service answers 503", () => imageResponse(128, { status: 503 })],
  ])("rejects when %s on either source and the other has no icon", async (_label, fail) => {
    for (const failing of [true, false]) {
      const fetchMock = stubFetch((url) => (isGoogle(url) === failing ? fail() : notFound()));
      await expect(fetchRemoteFavicon("example.com")).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
  });

  it("rejects a minSize request the only source could not answer", async () => {
    const fetchMock = stubFetch(offline);
    await expect(fetchRemoteFavicon("example.com", { minSize: 48 })).rejects.toThrow(
      "Failed to fetch",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("fetchRemoteFavicon header validation", () => {
  it.each([
    ["a non-image content-type", () => imageResponse(128, { type: "text/html" })],
    ["a missing content-type", () => imageResponse(128, { type: null })],
    ["a malformed image content-type", () => imageResponse(128, { type: "image/" })],
    ["a content-length below the minimum", () => imageResponse(128, { contentLength: 63 })],
    ["a content-length above the maximum", () => imageResponse(128, { contentLength: 262145 })],
    ["a malformed content-length", () => imageResponse(128, { contentLength: "abc" })],
    ["a negative content-length", () => imageResponse(128, { contentLength: -1 })],
  ])("rejects %s before reading the body and falls back", async (_label, makeBad) => {
    const bad = makeBad();
    const readBody = vi.spyOn(bad, "blob");
    const fetchMock = stubFetch((url) =>
      url.startsWith("https://www.google.com/") ? bad : imageResponse(128, { fill: 2 }),
    );
    const { decoder } = stubDecoder();

    const result = await fetchRemoteFavicon("example.com");
    const { binary } = decodeDataUrl(result);

    expect(readBody).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(decoder).toHaveBeenCalledTimes(1);
    expect(binary.charCodeAt(0)).toBe(2);
  });

  it("accepts a case-insensitive image content-type with parameters", async () => {
    stubFetch(() => imageResponse(128, { type: "IMAGE/PNG; charset=binary" }));
    stubDecoder();

    const result = await fetchRemoteFavicon("example.com");

    expect(result).toMatch(/^data:image\/png;base64,/);
  });
});

describe("fetchRemoteFavicon size and decoding checks", () => {
  it.each([64, 262144])("accepts a %i-byte icon at the size bound", async (size) => {
    stubFetch(() => imageResponse(size, { contentLength: size }));
    stubDecoder();

    const result = await fetchRemoteFavicon("example.com");
    const { binary } = decodeDataUrl(result);

    expect(binary.length).toBe(size);
  });

  it.each([63, 262145])("rejects a %i-byte body after reading it", async (size) => {
    const fetchMock = stubFetch(() => imageResponse(size));
    const { decoder } = stubDecoder();

    expect(await fetchRemoteFavicon("example.com")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(decoder).not.toHaveBeenCalled();
  });

  it.each([32, 262145])(
    "checks the actual %i-byte body even when content-length claims a valid size",
    async (actualSize) => {
      const fetchMock = stubFetch(() => imageResponse(actualSize, { contentLength: 128 }));
      const { decoder } = stubDecoder();

      expect(await fetchRemoteFavicon("example.com")).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(decoder).not.toHaveBeenCalled();
    },
  );

  it("rejects undecodable rasters even without minSize", async () => {
    const fetchMock = stubFetch(() => imageResponse(128));
    const { decoder } = stubDecoder(() => "corrupt");

    expect(await fetchRemoteFavicon("example.com")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(decoder).toHaveBeenCalledTimes(2);
  });

  it("cancels a chunked response once it exceeds the byte cap without a content-length", async () => {
    let pulls = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls > 100) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(64 * 1024).fill(1));
      },
      cancel() {
        cancelled = true;
      },
    });
    const oversized = new Response(body, {
      status: 200,
      headers: { "content-type": "image/png" },
    });
    const fetchMock = stubFetch((url) =>
      url.startsWith("https://www.google.com/") ? oversized : imageResponse(128, { fill: 2 }),
    );
    const { decoder } = stubDecoder();

    const result = await fetchRemoteFavicon("example.com");

    expect(decodeDataUrl(result).binary.charCodeAt(0)).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(decoder).toHaveBeenCalledTimes(1);
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThan(10);
  });
});

describe("fetchRemoteFavicon provider redirects", () => {
  it("accepts Google's redirect to a gstatic host", async () => {
    const redirected = imageResponse(128, { fill: 3 });
    Object.defineProperty(redirected, "url", {
      value: "https://encrypted-tbn0.gstatic.com/faviconV2?url=example.com",
      configurable: true,
    });
    stubFetch(() => redirected);
    stubDecoder();

    const result = await fetchRemoteFavicon("example.com");

    expect(decodeDataUrl(result).binary.charCodeAt(0)).toBe(3);
  });

  it("rejects a final response URL on a public host outside the favicon providers", async () => {
    const redirected = imageResponse(128, { fill: 1 });
    Object.defineProperty(redirected, "url", {
      value: "https://cdn.example.com/favicon.png",
      configurable: true,
    });
    const fetchMock = stubFetch((url) =>
      url.startsWith("https://www.google.com/") ? redirected : imageResponse(128, { fill: 2 }),
    );
    const { decoder } = stubDecoder();

    const result = await fetchRemoteFavicon("example.com");

    expect(decodeDataUrl(result).binary.charCodeAt(0)).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(decoder).toHaveBeenCalledTimes(1);
  });

  it("rejects a lookalike provider host suffix", async () => {
    const redirected = imageResponse(128, { fill: 1 });
    Object.defineProperty(redirected, "url", {
      value: "https://www.google.com.evil.example/icon.png",
      configurable: true,
    });
    const fetchMock = stubFetch(() => redirected);
    const { decoder } = stubDecoder();

    expect(await fetchRemoteFavicon("example.com")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(decoder).not.toHaveBeenCalled();
  });
});

describe("fetchRemoteFavicon minSize and SVG handling", () => {
  it("rejects an icon smaller than minSize and does not try the second source", async () => {
    const fetchMock = stubFetch(() => imageResponse(128));
    const { decoder, closeCalls } = stubDecoder(() => ({ width: 64, height: 128 }));

    expect(await fetchRemoteFavicon("example.com", { minSize: 128 })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toContain("https://www.google.com/");
    expect(decoder).toHaveBeenCalledTimes(1);
    expect(closeCalls).toHaveLength(1);
  });

  it("accepts an icon that meets minSize", async () => {
    stubFetch(() => imageResponse(128));
    stubDecoder(() => ({ width: 256, height: 128 }));

    const result = await fetchRemoteFavicon("example.com", { minSize: 128 });

    expect(decodeDataUrl(result).binary.length).toBe(128);
  });

  it("does not fall back to the second source when a minSize raster is corrupted", async () => {
    const fetchMock = stubFetch(() => imageResponse(128));
    const { decoder } = stubDecoder(() => "corrupt");

    expect(await fetchRemoteFavicon("example.com", { minSize: 128 })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(decoder).toHaveBeenCalledTimes(1);
  });

  it("passes SVG through without raster decoding", async () => {
    const fetchMock = stubFetch(() => imageResponse(128, { type: "image/svg+xml", fill: 5 }));
    const { decoder } = stubDecoder();

    const result = await fetchRemoteFavicon("example.com");
    const { header, binary } = decodeDataUrl(result);

    expect(header).toBe("data:image/svg+xml;base64");
    expect(binary.length).toBe(128);
    expect(binary.charCodeAt(0)).toBe(5);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(decoder).not.toHaveBeenCalled();
  });

  it("accepts SVG for minSize requests without raster decoding", async () => {
    const fetchMock = stubFetch(() =>
      imageResponse(128, { type: "image/svg+xml; charset=utf-8", fill: 6 }),
    );
    const { decoder } = stubDecoder();

    const result = await fetchRemoteFavicon("example.com", { minSize: 128 });
    const { header, binary } = decodeDataUrl(result);

    expect(header).toBe("data:image/svg+xml;base64");
    expect(binary.charCodeAt(0)).toBe(6);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(decoder).not.toHaveBeenCalled();
  });
});

describe("fetchRemoteFavicon privacy", () => {
  it.each([
    "localhost",
    "localhost:5173",
    "app.localhost",
    "printer.local",
    "wiki.internal",
    "127.0.0.1",
    "10.0.0.5",
    "192.168.1.1",
    "172.16.0.1",
    "172.31.255.254",
    "[::1]:3000",
    "router",
    "example.com/secret-path?token=abc",
    "user:pass@example.com",
    "example.com#fragment",
  ])("never fetches private, credentialed, or path-bearing host %s", async (host) => {
    const fetchMock = stubFetch(() => imageResponse(128));

    expect(await fetchRemoteFavicon(host)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requests only the public host origin without credentials or referrer", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchMock = stubFetch((url, init) => {
      calls.push({ url, init });
      return url.startsWith("https://www.google.com/")
        ? imageResponse(128, { type: "text/html", fill: 1 })
        : imageResponse(128, { fill: 2 });
    });
    stubDecoder();

    await fetchRemoteFavicon("example.com");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const googleUrl = new URL(calls[0]?.url ?? "");
    const duckDuckGoUrl = new URL(calls[1]?.url ?? "");
    expect(googleUrl.origin).toBe("https://www.google.com");
    expect(googleUrl.searchParams.get("domain_url")).toBe("https://example.com/");
    expect(googleUrl.searchParams.get("sz")).toBe("128");
    expect(duckDuckGoUrl.href).toBe("https://icons.duckduckgo.com/ip3/example.com.ico");
    for (const { url, init } of calls) {
      expect(url).not.toContain("secret-path");
      expect(url).not.toContain("user:pass");
      expect(init).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
      expect(init?.referrer).toBeUndefined();
    }
  });
});
