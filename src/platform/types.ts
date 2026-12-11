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

export interface FaviconAdapter {
  /** URL of the favicon image for `pageUrl`; empty string when none can be provided. */
  getFaviconUrl(pageUrl: string, size?: number): string;
}

export type OpenTarget = "current" | "background" | "tab" | "window" | "incognito";

export interface TabsAdapter {
  /** Opens `url` in the current tab, or in a new inactive tab when `background` is set. */
  open(url: string, options?: { background?: boolean }): Promise<void>;
  /** Opens several URLs: as inactive tabs, or together in one new (incognito) window. */
  openMany(urls: string[], target: "tab" | "window" | "incognito"): Promise<void>;
}

export interface PlatformAdapters {
  bookmarks: BookmarksAdapter;
  storage: StorageAdapter;
  favicon: FaviconAdapter;
  tabs: TabsAdapter;
  isExtension: boolean;
}
