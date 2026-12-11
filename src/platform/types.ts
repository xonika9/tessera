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
}

export interface FaviconAdapter {
  getFaviconUrl(pageUrl: string, size?: number): string;
}

export interface PlatformAdapters {
  bookmarks: BookmarksAdapter;
  storage: StorageAdapter;
  favicon: FaviconAdapter;
  isExtension: boolean;
}
