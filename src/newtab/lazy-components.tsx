import { type ComponentType, lazy, Suspense } from "react";

export interface LazyEntry<P extends object> {
  readonly Lazy: ComponentType<P>;
  readonly load: () => Promise<ComponentType<P>>;
  loaded: ComponentType<P> | null;
  pending: Promise<void> | null;
  preload: () => Promise<void>;
}

function createLazyEntry<P extends object>(load: () => Promise<ComponentType<P>>): LazyEntry<P> {
  const entry: LazyEntry<P> = {
    Lazy: lazy(() => load().then((component) => ({ default: component }))),
    load,
    loaded: null,
    pending: null,
    preload() {
      entry.pending ??= load().then((component) => {
        entry.loaded = component;
      });
      return entry.pending;
    },
  };
  return entry;
}

/**
 * A `React.lazy` component that renders synchronously once its chunk has been preloaded.
 * Before that, it behaves like a plain lazy component behind a `null` Suspense fallback.
 */
export function Preloadable<P extends object>({ entry, ...props }: { entry: LazyEntry<P> } & P) {
  if (entry.loaded) {
    const Resolved = entry.loaded;
    return <Resolved {...(props as unknown as P)} />;
  }
  const Lazy = entry.Lazy;
  return (
    <Suspense fallback={null}>
      <Lazy {...(props as unknown as P)} />
    </Suspense>
  );
}

export const contextMenuEntry = createLazyEntry(() =>
  import("#app/newtab/components/ContextMenu").then((module) => module.ContextMenu),
);
export const searchOverlayEntry = createLazyEntry(() =>
  import("#app/newtab/components/SearchOverlay").then((module) => module.SearchOverlay),
);
export const bookmarkDialogEntry = createLazyEntry(() =>
  import("#app/newtab/dialogs/BookmarkDialog").then((module) => module.BookmarkDialog),
);
export const deleteDialogEntry = createLazyEntry(() =>
  import("#app/newtab/dialogs/DeleteDialog").then((module) => module.DeleteDialog),
);
export const folderDialogEntry = createLazyEntry(() =>
  import("#app/newtab/dialogs/FolderDialog").then((module) => module.FolderDialog),
);
export const iconDialogEntry = createLazyEntry(() =>
  import("#app/newtab/dialogs/IconDialog").then((module) => module.IconDialog),
);
export const moveDialogEntry = createLazyEntry(() =>
  import("#app/newtab/dialogs/MoveDialog").then((module) => module.MoveDialog),
);
export const openManyDialogEntry = createLazyEntry(() =>
  import("#app/newtab/dialogs/OpenManyDialog").then((module) => module.OpenManyDialog),
);
export const shortcutsDialogEntry = createLazyEntry(() =>
  import("#app/newtab/dialogs/ShortcutsDialog").then((module) => module.ShortcutsDialog),
);

/** Warms the interaction chunks during startup; IconDialog stays fully on demand. */
export function preloadInteractionChunks() {
  void Promise.allSettled([
    contextMenuEntry.preload(),
    searchOverlayEntry.preload(),
    bookmarkDialogEntry.preload(),
    deleteDialogEntry.preload(),
    folderDialogEntry.preload(),
    moveDialogEntry.preload(),
    openManyDialogEntry.preload(),
    shortcutsDialogEntry.preload(),
  ]);
}
