import { afterEach, describe, expect, it, vi } from "vitest";
import type { StorageAdapter } from "#app/platform/types";
import { DEFAULT_CONFIG, type TesseraConfig, TesseraConfigSchema } from "#app/shared/config";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.doUnmock("#app/platform/index");
  vi.resetModules();
});

async function setup(initial?: TesseraConfig) {
  const gates: Deferred<void>[] = [];
  let stored: unknown = initial ? structuredClone(initial) : null;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const storage: StorageAdapter = {
    async get<T>() {
      return stored as T | null;
    },
    async set<T>(_key: string, value: T) {
      const gate = deferred<void>();
      gates.push(gate);
      await gate.promise;
      stored = structuredClone(value);
      notify();
    },
    async remove() {
      stored = null;
      notify();
    },
    subscribe(_key, listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  vi.resetModules();
  vi.doMock("#app/platform/index", () => ({
    getPlatform: () => ({ storage }),
  }));
  const { useConfigStore, startConfigSync } = await import("#app/newtab/state/config-store");
  const stop = startConfigSync();
  stops.push(stop);
  await vi.waitFor(() => expect(useConfigStore.getState().loaded).toBe(true));
  const gate = (index: number) => {
    const pending = gates[index];
    if (!pending) throw new Error(`missing deferred write ${index}`);
    return pending;
  };
  return {
    store: useConfigStore,
    gate,
    persisted: () => stored as TesseraConfig,
  };
}

const withColumns = (config: TesseraConfig, maxColumns: number): TesseraConfig => ({
  ...config,
  layout: { ...config.layout, maxColumns },
});

describe("config store persistence", () => {
  it("reconciles back to the last confirmed config when a write fails", async () => {
    const saved = withColumns(DEFAULT_CONFIG, 5);
    const { store, gate, persisted } = await setup(saved);
    const unsaved = withColumns(store.getState().config, 7);

    const write = store.getState().updateConfig(unsaved);
    const rejection = write.catch((error: unknown) => error);
    // Optimistic live preview before storage settles.
    expect(store.getState().config.layout.maxColumns).toBe(7);
    gate(0).reject(new Error("storage quota exceeded"));

    expect(await rejection).toBeInstanceOf(Error);
    expect(store.getState().config).toEqual(saved);
    expect(store.getState().saveError).toBe(true);
    expect(persisted()).toEqual(saved);

    // A later successful write clears the error and stays applied.
    const retry = store.getState().updateConfig(unsaved);
    gate(1).resolve();
    await retry;
    expect(store.getState().config).toEqual(unsaved);
    expect(store.getState().saveError).toBe(false);
    expect(persisted()).toEqual(unsaved);
  });

  it("keeps a newer successful write when an older write fails later", async () => {
    const saved = withColumns(DEFAULT_CONFIG, 5);
    const { store, gate, persisted } = await setup(saved);
    const older = withColumns(store.getState().config, 6);
    const newer = withColumns(store.getState().config, 7);

    const first = store.getState().updateConfig(older);
    const firstError = first.catch((error: unknown) => error);
    const second = store.getState().updateConfig(newer);
    expect(store.getState().config.layout.maxColumns).toBe(7);

    // The newer write settles first and confirms its value.
    gate(1).resolve();
    await second;
    expect(store.getState().config.layout.maxColumns).toBe(7);
    expect(store.getState().saveError).toBe(false);

    // The older write fails afterwards; it must not roll the store back.
    gate(0).reject(new Error("late failure"));
    expect(await firstError).toBeInstanceOf(Error);
    expect(store.getState().config.layout.maxColumns).toBe(7);
    expect(store.getState().saveError).toBe(false);
    expect(persisted().layout.maxColumns).toBe(7);
  });

  it("keeps slider write echoes clean without re-rendering or rolling back", async () => {
    const { store, gate, persisted } = await setup(
      TesseraConfigSchema.parse({ layout: { columnGap: 10 } }),
    );
    const seen: number[] = [];
    stops.push(
      store.subscribe((state) => {
        seen.push(state.config.layout.columnGap);
      }),
    );

    const first = store.getState().patchConfig((config) => ({
      ...config,
      layout: { ...config.layout, columnGap: 20 },
    }));
    expect(store.getState().config.layout.columnGap).toBe(20);
    gate(0).resolve();
    await first;
    const afterFirst = store.getState().config;
    expect(afterFirst.layout.columnGap).toBe(20);

    const second = store.getState().patchConfig((config) => ({
      ...config,
      layout: { ...config.layout, columnGap: 25 },
    }));
    gate(1).resolve();
    await second;

    // Each drag step updates the store once; the storage echo is skipped.
    expect(seen).toEqual([20, 25]);
    expect(store.getState().config.layout.columnGap).toBe(25);
    expect(store.getState().saveError).toBe(false);
    expect(persisted().layout.columnGap).toBe(25);
  });
});
