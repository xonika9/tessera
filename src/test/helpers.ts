import { createMockPlatform } from "#app/platform/mock";
import { indexTree, type NodeIndex } from "#app/shared/tree";

export interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function byTitle(index: NodeIndex, title: string) {
  const node = [...index.values()].find((n) => n.title === title);
  if (!node) throw new Error(`no node ${title}`);
  return node;
}

export const titles = (index: NodeIndex, id: string) =>
  (index.get(id)?.children ?? []).map((child) => child.title);

export function setupMockBookmarks() {
  const { bookmarks } = createMockPlatform();
  const snapshot = async () => indexTree(await bookmarks.getTree());
  return { bookmarks, snapshot };
}
