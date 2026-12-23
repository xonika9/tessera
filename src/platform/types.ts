import type { SettingsSection } from "#app/shared/settings-sections";

export interface BookmarkNode {
  id: string;
  parentId?: string;
  index?: number;
  title: string;
  url?: string;
  children?: BookmarkNode[];
}

export interface BookmarksAdapter {
  getTree(): Promise<BookmarkNode[]>;
  create(input: {
    parentId?: string;
    index?: number;
    title: string;
    url?: string;
  }): Promise<BookmarkNode>;
  update(id: string, changes: { title?: string; url?: string }): Promise<BookmarkNode>;
  move(id: string, destination: { parentId?: string; index?: number }): Promise<BookmarkNode>;
  removeTree(id: string): Promise<void>;
  subscribe(listener: () => void): () => void;
}

export interface StorageAdapter {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
  /** Fires when `key` changes in this or another extension page (settings, popup). */
  subscribe(key: string, listener: () => void): () => void;
}

/** Outer size of the settings window (its page lays out for ~880×640). */
export const SETTINGS_WINDOW = { width: 880, height: 680 };

export interface WindowBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function centerWithin(
  host: WindowBounds,
  width: number,
  height: number,
): { left: number; top: number } {
  return {
    left: Math.round(host.left + (host.width - width) / 2),
    top: Math.max(host.top, Math.round(host.top + (host.height - height) / 2)),
  };
}

export interface FaviconAdapter {
  /** URL of the favicon image for `pageUrl`; empty string when none can be provided. */
  getFaviconUrl(pageUrl: string, size?: number): string;
  /**
   * Downloads a favicon for a public `host` from an online favicon service and
   * returns it as a `data:` URL, or `null` when none is available. Rejects when that could
   * not be determined (offline, timeout, service error), so a later try may succeed. Callers must
   * pass only hosts accepted by `getPublicHost` (`src/shared/url.ts`). With
   * `minSize`, returns only an icon at least that many pixels wide (or `null`).
   * Aborting `signal` cancels an in-flight request and skips remaining services.
   */
  fetchRemoteFavicon(
    host: string,
    options?: { minSize?: number; signal?: AbortSignal },
  ): Promise<string | null>;
}

/** Where a single link opens: in place, or in a new inactive/active tab. */
export type OpenPlacement = "current" | "background" | "foreground";

/** Where several links open together. */
export type OpenManyTarget = "tab" | "window" | "incognito";

export type OpenTarget = OpenPlacement | OpenManyTarget | "extension";

export interface TabsAdapter {
  open(url: string, placement?: OpenPlacement): Promise<void>;
  /**
   * Opens several URLs: as inactive tabs, or together in one new (incognito) window.
   * Resolves with how many links could not be opened.
   */
  openMany(urls: string[], target: OpenManyTarget): Promise<number>;
  /** Opens a page of this extension (e.g. `newtab.html`) in a new active tab. */
  openExtensionPage(path: string): Promise<void>;
  /**
   * Opens the settings window (a separate small browser window), or focuses the one
   * already open and switches it to `section`.
   */
  openSettings(section?: SettingsSection): Promise<void>;
  /** The tab the user is looking at (for the toolbar popup), or `null` if unavailable. */
  getActive(): Promise<ActiveTab | null>;
}

export interface ActiveTab {
  title: string;
  url: string;
}

export interface PlatformAdapters {
  bookmarks: BookmarksAdapter;
  storage: StorageAdapter;
  favicon: FaviconAdapter;
  tabs: TabsAdapter;
  i18n: {
    /** Browser UI language, e.g. `ru` or `en-US`. */
    getUILanguage(): string;
  };
  isExtension: boolean;
}
