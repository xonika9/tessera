import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StateCreator } from "zustand/vanilla";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useWallpaperRevision } from "#app/newtab/state/wallpaper-revision";
import { useBackdropTone } from "#app/newtab/theme/backdrop-tone";
import { scopedName } from "#app/platform/mode";
import { effectiveTextTone, resolveColorScheme, resolveRootVars } from "#app/shared/appearance";
import { bandLuminance, pickTextTone, textBands } from "#app/shared/backdrop";
import { DEFAULT_CONFIG, TesseraConfigSchema } from "#app/shared/config";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { deferred } from "#app/test/helpers";

const reactHarness = vi.hoisted(() => {
  interface HookRunner {
    states: unknown[];
    effects: { deps: unknown[] | undefined; cleanup?: () => void }[];
    cursor: number;
    effectCursor: number;
    pendingEffects: { slot: number; fn: () => undefined | (() => void) }[];
    scheduleRender: () => void;
  }

  let active: HookRunner | null = null;

  const depsChanged = (prev: unknown[] | undefined, next: unknown[] | undefined) => {
    if (!prev || !next || prev.length !== next.length) return true;
    return prev.some((value, index) => !Object.is(value, next[index]));
  };

  const stateHook = <T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] => {
    const runner = active;
    if (!runner) throw new Error("useState called outside render");
    const slot = runner.cursor++;
    if (!(slot in runner.states)) {
      runner.states[slot] = typeof initial === "function" ? (initial as () => T)() : initial;
    }
    const setState = (next: T | ((prev: T) => T)) => {
      const prev = runner.states[slot] as T;
      const value = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
      if (Object.is(prev, value)) return;
      runner.states[slot] = value;
      runner.scheduleRender();
    };
    return [runner.states[slot] as T, setState];
  };

  const effectHook = (fn: () => undefined | (() => void), deps?: unknown[]) => {
    const runner = active;
    if (!runner) throw new Error("useEffect called outside render");
    const slot = runner.effectCursor++;
    const prev = runner.effects[slot];
    if (!prev || depsChanged(prev.deps, deps)) {
      runner.effects[slot] = { deps, cleanup: prev?.cleanup };
      runner.pendingEffects.push({ slot, fn });
    }
  };

  function mount<T>(hook: () => T) {
    let mounted = true;
    let current!: T;
    let rendering = false;
    let dirty = false;

    const runner: HookRunner = {
      states: [],
      effects: [],
      cursor: 0,
      effectCursor: 0,
      pendingEffects: [],
      scheduleRender: () => {
        if (!mounted) return;
        if (rendering) {
          dirty = true;
          return;
        }
        render();
      },
    };

    const render = () => {
      do {
        dirty = false;
        rendering = true;
        runner.cursor = 0;
        runner.effectCursor = 0;
        runner.pendingEffects = [];
        active = runner;
        try {
          current = hook();
        } finally {
          active = null;
          rendering = false;
        }
        const pending = runner.pendingEffects.splice(0);
        for (const { slot, fn } of pending) {
          if (!mounted) break;
          runner.effects[slot]?.cleanup?.();
          const cleanup = fn();
          const entry = runner.effects[slot];
          if (entry) entry.cleanup = typeof cleanup === "function" ? cleanup : undefined;
        }
      } while (dirty && mounted);
    };

    render();

    return {
      get current() {
        return current;
      },
      unmount() {
        mounted = false;
        for (const entry of runner.effects) entry?.cleanup?.();
      },
    };
  }

  return {
    mount,
    react: {
      useState: stateHook,
      useEffect: effectHook,
    },
  };
});

const imageMocks = vi.hoisted(() => ({
  decode: vi.fn<(file: Blob) => Promise<HTMLImageElement>>(),
  drawScaled: vi.fn<(img: HTMLImageElement, maxEdge: number) => HTMLCanvasElement>(),
}));

vi.mock("react", () => ({
  default: reactHarness.react,
  ...reactHarness.react,
}));

vi.mock("zustand", async () => {
  const { createStore } = await import("zustand/vanilla");
  const createImpl = <T>(createState: StateCreator<T>) => {
    const api = createStore<T>(createState);
    const useBoundStore = <U = T>(selector: (state: T) => U = (state) => state as unknown as U) =>
      selector(api.getState());
    return Object.assign(useBoundStore, api);
  };
  const create = <T>(createState?: StateCreator<T>) =>
    createState ? createImpl(createState) : createImpl;
  return { create };
});

vi.mock("#app/newtab/image", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#app/newtab/image")>();
  return { ...actual, decode: imageMocks.decode, drawScaled: imageMocks.drawScaled };
});

function stripes(width: number, grays: number[]): { data: Uint8ClampedArray; height: number } {
  const data = new Uint8ClampedArray(width * grays.length * 4);
  grays.forEach((gray, y) => {
    for (let x = 0; x < width; x++) data.set([gray, gray, gray, 255], (y * width + x) * 4);
  });
  return { data, height: grays.length };
}

describe("text bands", () => {
  it("cover the top bar, the grid, and the dock without gaps", () => {
    const bands = textBands(800, 56, 128);
    expect(bands).toHaveLength(3);
    expect(bands[0]).toEqual({ topFraction: 0, bottomFraction: 56 / 800 });
    expect(bands[1]?.topFraction).toBe(56 / 800);
    expect(bands[1]?.bottomFraction).toBe(bands[2]?.topFraction);
    expect(bands[2]?.bottomFraction).toBe(1);
  });

  it("skips the dock band when there is no dock", () => {
    expect(textBands(800, 56, 0)).toHaveLength(2);
  });
});

describe("bandLuminance", () => {
  it("averages only the rows inside the band", () => {
    const { data, height } = stripes(4, [0, 0, 255, 255]);
    expect(bandLuminance(data, 4, height, { topFraction: 0, bottomFraction: 0.5 })).toBe(0);
    expect(bandLuminance(data, 4, height, { topFraction: 0.5, bottomFraction: 1 })).toBeCloseTo(
      1,
      5,
    );
    expect(bandLuminance(data, 4, height, { topFraction: 0, bottomFraction: 1 })).toBeCloseTo(
      0.5,
      5,
    );
  });

  it("always reads at least one row", () => {
    const { data, height } = stripes(2, [255, 0]);
    expect(bandLuminance(data, 2, height, { topFraction: 0.99, bottomFraction: 1 })).toBe(0);
  });
});

describe("pickTextTone", () => {
  it("picks light text on dark backgrounds and dark text on light ones", () => {
    expect(pickTextTone([0.02, 0.03, 0.05])).toBe("light");
    expect(pickTextTone([0.9, 0.85, 0.95])).toBe("dark");
  });

  it("switches near the luminance where both texts have equal contrast", () => {
    expect(pickTextTone([0.18])).toBe("light");
    expect(pickTextTone([0.26])).toBe("dark");
  });

  it("judges by the worst band, so one dark region keeps light text readable there", () => {
    expect(pickTextTone([0.01, 0.9])).toBe("light");
    expect(pickTextTone([0.4, 0.9])).toBe("dark");
  });

  it("defaults to light without any measurement", () => {
    expect(pickTextTone([])).toBe("light");
  });
});

describe("auto text color", () => {
  const config = (theme: Record<string, unknown>) => TesseraConfigSchema.parse({ theme });

  it("follows the measured tone on a wallpaper or solid color", () => {
    for (const backgroundSource of ["file", "color"]) {
      const auto = config({ id: "default-dark", backgroundSource });
      expect(effectiveTextTone(auto, "dark")).toBe("dark");
      expect(effectiveTextTone(auto, "light")).toBe("light");
      expect(effectiveTextTone(auto, null)).toBeNull();
      const vars = resolveRootVars(auto, "dark");
      expect(vars["--theme-text-color"]).toBe("#202124");
      expect(vars["--theme-text-shadow"]).toContain("255, 255, 255");
    }
  });

  it("keeps the theme's own text on the theme's own background", () => {
    const onTheme = config({ id: "default-dark", backgroundSource: "theme" });
    expect(effectiveTextTone(onTheme, "dark")).toBeNull();
    expect(resolveRootVars(onTheme, "dark")["--theme-text-color"]).toBe("#ffffff");
  });

  it("lets an explicit Light or Dark win over the measurement", () => {
    const forced = config({ backgroundSource: "file", textColorMode: "light" });
    expect(effectiveTextTone(forced, "dark")).toBe("light");
    expect(resolveRootVars(forced, "dark")["--theme-text-color"]).toBe("#ffffff");
    const dark = config({ backgroundSource: "file", textColorMode: "dark" });
    expect(effectiveTextTone(dark, "light")).toBe("dark");
  });
});

describe("resolveColorScheme", () => {
  const scheme = (theme: Record<string, unknown>, tone: "light" | "dark" | null = null) =>
    resolveColorScheme(TesseraConfigSchema.parse({ theme }), tone);

  it("is dark for themes with light text and light for themes with dark text", () => {
    expect(scheme({ id: "default-dark" })).toBe("dark");
    expect(scheme({ id: "graphite" })).toBe("dark");
    expect(scheme({ id: "ocean" })).toBe("dark");
    expect(scheme({ id: "default-white" })).toBe("light");
    expect(scheme({ id: "mint" })).toBe("light");
  });

  it("follows the text over a wallpaper", () => {
    expect(scheme({ id: "default-dark", backgroundSource: "file" }, "dark")).toBe("light");
    expect(scheme({ id: "default-white", backgroundSource: "file" }, "light")).toBe("dark");
    expect(scheme({ id: "default-white", textColorMode: "light" })).toBe("dark");
  });
});

describe("useBackdropTone", () => {
  const flush = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  };

  let storage: Map<string, string>;
  let sampledGray = 240;

  const seedToneCache = (
    theme: ReturnType<typeof TesseraConfigSchema.parse>["theme"],
    tone: "light" | "dark",
  ) => {
    const key = JSON.stringify([
      theme.id,
      theme.backgroundSource,
      theme.backgroundSource === "color" ? theme.backgroundColor : theme.backgroundFileName,
      theme.filterActive && [theme.filterColor, theme.filterOpacity, theme.filterBlendMode],
    ]);
    storage.set(scopedName("tessera:backdrop-tone"), JSON.stringify({ key, tone }));
  };

  beforeEach(async () => {
    storage = new Map<string, string>();
    sampledGray = 240;

    const target = new EventTarget();
    vi.stubGlobal("window", {
      innerWidth: 1280,
      innerHeight: 800,
      location: { search: "?mock=1", hash: "" },
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });

    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    });

    vi.stubGlobal("document", {
      createElement: () => {
        const canvas = {
          width: 0,
          height: 0,
          getContext: () => ({
            fillStyle: "",
            globalAlpha: 1,
            globalCompositeOperation: "source-over",
            fillRect: () => undefined,
            drawImage: () => undefined,
            getImageData: (_x: number, _y: number, w: number, h: number) => {
              const data = new Uint8ClampedArray(w * h * 4);
              for (let i = 0; i < data.length; i += 4) {
                data[i] = sampledGray;
                data[i + 1] = sampledGray;
                data[i + 2] = sampledGray;
                data[i + 3] = 255;
              }
              return { data };
            },
          }),
        };
        return canvas;
      },
    });

    imageMocks.decode.mockReset();
    imageMocks.drawScaled
      .mockReset()
      .mockReturnValue({ width: 192, height: 108 } as HTMLCanvasElement);
    useConfigStore.setState({ config: DEFAULT_CONFIG, loaded: true, error: false });
    useWallpaperRevision.setState({ revision: 0 });
    await getKeyValueStore().delete(KV_KEYS.wallpaper);
  });

  afterEach(async () => {
    await getKeyValueStore().delete(KV_KEYS.wallpaper);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("settles to null and clears stale localStorage cache when wallpaper is missing", async () => {
    const config = TesseraConfigSchema.parse({
      theme: {
        id: "default-dark",
        backgroundSource: "file",
        backgroundFileName: "light.png",
        textColorMode: "auto",
      },
    });
    useConfigStore.setState({ config });
    seedToneCache(config.theme, "dark");

    const hook = reactHarness.mount(() => useBackdropTone());
    try {
      await flush();
      expect(hook.current).toBeNull();
      expect(localStorage.getItem(scopedName("tessera:backdrop-tone"))).toBeNull();
    } finally {
      hook.unmount();
    }
  });

  it("settles to null and clears stale localStorage cache when wallpaper decode fails", async () => {
    const config = TesseraConfigSchema.parse({
      theme: {
        id: "default-dark",
        backgroundSource: "file",
        backgroundFileName: "broken.png",
        textColorMode: "auto",
      },
    });
    useConfigStore.setState({ config });
    seedToneCache(config.theme, "dark");
    await getKeyValueStore().set(KV_KEYS.wallpaper, new Blob(["corrupt"], { type: "image/png" }));
    imageMocks.decode.mockRejectedValue(new Error("image could not be decoded"));

    const hook = reactHarness.mount(() => useBackdropTone());
    try {
      await flush();
      expect(hook.current).toBeNull();
      expect(localStorage.getItem(scopedName("tessera:backdrop-tone"))).toBeNull();
    } finally {
      hook.unmount();
    }
  });

  it("returns cached startup tone synchronously before async measurement settles for a valid wallpaper", async () => {
    const config = TesseraConfigSchema.parse({
      theme: {
        id: "default-dark",
        backgroundSource: "file",
        backgroundFileName: "bright.png",
        textColorMode: "auto",
      },
    });
    useConfigStore.setState({ config });
    seedToneCache(config.theme, "dark");
    await getKeyValueStore().set(KV_KEYS.wallpaper, new Blob(["png"], { type: "image/png" }));
    const gate = deferred<HTMLImageElement>();
    imageMocks.decode.mockReturnValue(gate.promise);
    sampledGray = 240;

    const hook = reactHarness.mount(() => useBackdropTone());
    try {
      // Synchronously before async decode finishes, startup anti-flash returns cached tone.
      expect(hook.current).toBe("dark");
      expect(localStorage.getItem(scopedName("tessera:backdrop-tone"))).not.toBeNull();

      gate.resolve({ naturalWidth: 1920, naturalHeight: 1080 } as HTMLImageElement);
      await flush();

      expect(hook.current).toBe("dark");
      expect(localStorage.getItem(scopedName("tessera:backdrop-tone"))).not.toBeNull();
    } finally {
      hook.unmount();
    }
  });
});
