import { useEffect } from "react";
import { Background } from "#app/newtab/components/Background";
import { BookmarkGrid } from "#app/newtab/components/BookmarkGrid";
import { Dock } from "#app/newtab/components/Dock";
import { TopBar } from "#app/newtab/components/TopBar";
import {
  startBookmarksSync,
  useBookmarksStore,
  useCurrentFolder,
} from "#app/newtab/state/bookmarks-store";
import { startConfigSync, useConfigStore } from "#app/newtab/state/config-store";
import { useApplyTheme } from "#app/newtab/theme/useApplyTheme";

export function App() {
  const configLoaded = useConfigStore((s) => s.loaded);
  const bookmarksLoaded = useBookmarksStore((s) => s.loaded);
  const goUp = useBookmarksStore((s) => s.goUp);
  const folder = useCurrentFolder();

  useApplyTheme();

  useEffect(() => {
    const stopConfig = startConfigSync();
    const stopBookmarks = startBookmarksSync();
    return () => {
      stopConfig();
      stopBookmarks();
    };
  }, []);

  useEffect(() => {
    // Overlays added in Stage 2 should handle Escape first and call `preventDefault()`.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) goUp();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goUp]);

  const ready = configLoaded && bookmarksLoaded;

  return (
    <>
      <Background />
      {ready && (
        <div className="app">
          <TopBar />
          <main className="main" data-testid="main" data-folder-id={folder?.id}>
            <BookmarkGrid items={folder?.children ?? []} />
          </main>
          <Dock />
        </div>
      )}
    </>
  );
}
