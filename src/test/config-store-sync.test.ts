import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StorageAdapter } from "#app/platform/types";
import { DEFAULT_CONFIG, type TesseraConfig, TesseraConfigSchema } from "#app/shared/config";

const mocks = vi.hoisted(() => ({
  storage: null as unknown as StorageAdapter,
}));

vi.mock("#app/platform/index", () => ({
  getPlatform: () => ({ storage: mocks.storage }),
}));

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const configWithMaxColumns = (maxColumns: number): TesseraConfig =>
  TesseraConfigSchema.parse({ layout: { maxColumns } });

function createManualStorage() {
  const reads: Deferred<unknown>[] = [];
  const listeners = new Set<() => void>();
  const adapter: StorageAdapter = {
    get<T>() {
      const read = deferred<unknown>();
      reads.push(read);
      return read.promise as Promise<T | null>;
    },
    async set() {},
    async remove() {},
    subscribe(_key, listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    adapter,
    read(index: number) {
      const read = reads[index];
      if (!read) throw new Error(`expected storage read #${index}`);
      return read;
    },
    count: () => reads.length,
    emit() {
      for (const listener of listeners) listener();
    },
  };
}

async function loadConfigStore() {
  vi.resetModules();
  return await import("#app/newtab/state/config-store");
}

beforeEach(() => {
  vi.resetModules();
});

describe("config store sync", () => {
  it("keeps the latest value when storage reads resolve out of order", async () => {
    const storage = createManualStorage();
    mocks.storage = storage.adapter;
    const { useConfigStore, startConfigSync } = await loadConfigStore();

    const stop = startConfigSync();
    expect(storage.count()).toBe(1);
    storage.emit();
    expect(storage.count()).toBe(2);

    storage.read(1).resolve(configWithMaxColumns(7));
    await flush();
    expect(useConfigStore.getState().loaded).toBe(true);
    expect(useConfigStore.getState().config.layout.maxColumns).toBe(7);

    storage.read(0).resolve(configWithMaxColumns(4));
    await flush();
    expect(useConfigStore.getState().config.layout.maxColumns).toBe(7);

    stop();
  });

  it("drops a read from a stopped sync after a fresh sync starts", async () => {
    const storage = createManualStorage();
    mocks.storage = storage.adapter;
    const { useConfigStore, startConfigSync } = await loadConfigStore();

    const stopFirst = startConfigSync();
    expect(storage.count()).toBe(1);
    stopFirst();

    const stopSecond = startConfigSync();
    expect(storage.count()).toBe(2);
    storage.read(1).resolve(configWithMaxColumns(8));
    await flush();
    expect(useConfigStore.getState().config.layout.maxColumns).toBe(8);

    storage.read(0).resolve(configWithMaxColumns(3));
    await flush();
    expect(useConfigStore.getState().config.layout.maxColumns).toBe(8);

    stopSecond();
  });

  it("defers an external read during a write and ignores own echoes", async () => {
    let stored: TesseraConfig = DEFAULT_CONFIG;
    let writeGate: Deferred<void> | null = null;
    let readCount = 0;
    const listeners = new Set<() => void>();
    const adapter: StorageAdapter = {
      async get<T>() {
        readCount += 1;
        return stored as T;
      },
      async set<T>(_key: string, value: T) {
        await writeGate?.promise;
        stored = value as TesseraConfig;
      },
      async remove() {},
      subscribe(_key, listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
    const emitStorageEvent = () => {
      for (const listener of listeners) listener();
    };

    mocks.storage = adapter;
    const { useConfigStore, startConfigSync } = await loadConfigStore();
    const stop = startConfigSync();
    await flush();
    expect(useConfigStore.getState().loaded).toBe(true);
    const initialReads = readCount;

    // Our slider write is in flight; the live state already holds its value.
    writeGate = deferred<void>();
    const writing = useConfigStore.getState().updateConfig(configWithMaxColumns(6));
    expect(useConfigStore.getState().config.layout.maxColumns).toBe(6);

    // Another page writes a different config and fires storage events meanwhile.
    stored = configWithMaxColumns(4);
    emitStorageEvent();
    emitStorageEvent();
    await flush();
    expect(readCount).toBe(initialReads + 2);
    expect(useConfigStore.getState().config.layout.maxColumns).toBe(6);

    // Finishing the write triggers exactly one deferred re-read for both events.
    writeGate.resolve();
    writeGate = null;
    await writing;
    await flush();
    expect(readCount).toBe(initialReads + 3);
    expect(useConfigStore.getState().config.layout.maxColumns).toBe(6);

    // The echo event from our own write does not replace or reset the store state.
    let updates = 0;
    const unsubscribeStore = useConfigStore.subscribe(() => {
      updates += 1;
    });
    const beforeEcho = useConfigStore.getState().config;
    emitStorageEvent();
    await flush();
    expect(readCount).toBe(initialReads + 4);
    expect(updates).toBe(0);
    expect(useConfigStore.getState().config).toBe(beforeEcho);
    unsubscribeStore();
    stop();
  });
});
