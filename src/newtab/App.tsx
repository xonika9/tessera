import { Folder, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { getPlatform } from "#app/platform/index";
import type { BookmarkNode } from "#app/platform/types";

export function App() {
  const [roots, setRoots] = useState<BookmarkNode[]>([]);
  const [activeFolderId, setActiveFolderId] = useState<string>("1");

  useEffect(() => {
    const platform = getPlatform();
    const load = async () => {
      const tree = await platform.bookmarks.getTree();
      const top = tree[0]?.children ?? [];
      setRoots(top);
      if (top[0] && !top.some((n) => n.id === activeFolderId)) {
        setActiveFolderId(top[0].id);
      }
    };
    void load();
    return platform.bookmarks.subscribe(() => {
      void load();
    });
  }, [activeFolderId]);

  const activeFolder = roots.find((r) => r.id === activeFolderId) ?? roots[0];
  const items = activeFolder?.children ?? [];

  return (
    <div className="flex h-full w-full flex-col">
      <header
        className="flex h-14 items-center justify-center gap-6 px-6 text-sm"
        style={{ backgroundColor: "var(--theme-overlay-color)" }}
      >
        {roots.map((folder) => (
          <button
            key={folder.id}
            type="button"
            onClick={() => setActiveFolderId(folder.id)}
            className="cursor-pointer transition-opacity hover:opacity-100"
            style={{ opacity: folder.id === activeFolder?.id ? 1 : 0.7 }}
          >
            {folder.title}
          </button>
        ))}
        <button
          type="button"
          aria-label="Search bookmarks"
          className="cursor-pointer opacity-75 transition-opacity hover:opacity-100"
        >
          <Search className="h-4 w-4" />
        </button>
      </header>

      <main className="flex-1 overflow-y-auto px-12 py-10">
        <div className="mx-auto grid max-w-5xl grid-cols-[repeat(auto-fill,120px)] justify-center gap-x-[46px] gap-y-[16px]">
          {items.map((item) => {
            const isFolder = !item.url;
            return (
              <div
                key={item.id}
                className="flex w-[120px] flex-col items-center text-center"
                data-testid="bookmark-tile"
              >
                <div
                  className="flex h-20 w-20 items-center justify-center rounded-[5px] bg-white/85 text-slate-800 shadow-sm"
                  style={{ filter: "var(--theme-icon-filter)" }}
                >
                  {isFolder ? (
                    <Folder className="h-9 w-9 text-[#e91e63]" />
                  ) : (
                    <span className="text-lg font-semibold uppercase">
                      {item.title.slice(0, 2)}
                    </span>
                  )}
                </div>
                <span
                  className="mt-[7px] line-clamp-2 text-xs leading-[15px]"
                  style={{ textShadow: "var(--theme-text-shadow)" }}
                >
                  {item.title}
                </span>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
