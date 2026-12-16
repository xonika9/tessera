import { ChevronRight, ClipboardPaste, Search, X } from "lucide-react";
import { paste } from "#app/newtab/actions";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import { displayFolderTitle, getRootFolders, visibleRootFolders } from "#app/shared/tree";

export function TopBar() {
  const t = useT();
  const openSearch = useUiStore((s) => s.openSearch);
  const searchEnabled = useConfigStore((s) => s.config.search.enabled);
  const tree = useBookmarksStore((s) => s.tree);
  const index = useBookmarksStore((s) => s.index);
  const path = useBookmarksStore((s) => s.path);
  const openRoot = useBookmarksStore((s) => s.openRoot);
  const goTo = useBookmarksStore((s) => s.goTo);
  const clipboard = useUiStore((s) => s.clipboard);
  const setClipboard = useUiStore((s) => s.setClipboard);
  const roots = visibleRootFolders(getRootFolders(tree), path[0]);
  const crumbs = path.map((id) => index.get(id)).filter((n) => n !== undefined);
  const untitledTitle = t("folder.untitled");
  // Inside a folder the trail replaces the root tabs; its first crumb leads back to the root.
  const inFolder = crumbs.length > 1;

  return (
    <header className="topbar" data-testid="topbar">
      {!inFolder && (
        <nav
          className="topbar-roots"
          aria-label={t("app.rootFolders")}
          onFocus={(event) => {
            // Keep the keyboard-focused root tab fully visible inside the horizontal strip.
            if (event.target instanceof HTMLElement) {
              event.target.scrollIntoView({ block: "nearest", inline: "nearest" });
            }
          }}
        >
          {roots.map((root) => {
            const label = displayFolderTitle(root.title, untitledTitle);
            return (
              <button
                key={root.id}
                type="button"
                className="topbar-item topbar-root"
                aria-current={root.id === path[0] ? "page" : undefined}
                data-label={label}
                data-drop-folder={root.id}
                onClick={() => openRoot(root.id)}
              >
                {label}
              </button>
            );
          })}
        </nav>
      )}

      {inFolder && (
        <nav className="breadcrumbs" aria-label={t("app.breadcrumb")} data-testid="breadcrumbs">
          {crumbs.map((node, i) => {
            const isLast = i === crumbs.length - 1;
            const label = displayFolderTitle(node.title, untitledTitle);
            return (
              <span key={node.id} className="breadcrumb">
                {i > 0 && <ChevronRight className="breadcrumb-sep" aria-hidden />}
                {isLast ? (
                  <span className="topbar-item breadcrumb-current" aria-current="location">
                    {label}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="topbar-item breadcrumb-link"
                    data-drop-folder={node.id}
                    onClick={() => goTo(node.id)}
                  >
                    {label}
                  </button>
                )}
              </span>
            );
          })}
        </nav>
      )}

      {clipboard?.mode === "cut" && clipboard.ids.length > 0 && (
        // Cut items wait here until pasted; Escape (with focus inside) or × forgets them.
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape handler for the buttons inside.
        <div
          className="topbar-clipboard"
          data-testid="cut-indicator"
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            setClipboard(null);
          }}
        >
          <button
            type="button"
            className="topbar-item topbar-clipboard-paste"
            data-testid="cut-paste"
            onClick={() => {
              const folderId = path[path.length - 1];
              if (folderId) void paste(folderId);
            }}
          >
            <ClipboardPaste aria-hidden />
            {t("clipboard.cutPaste", { count: clipboard.ids.length })}
          </button>
          <button
            type="button"
            className="topbar-item topbar-clipboard-clear"
            aria-label={t("clipboard.clear")}
            title={t("clipboard.clear")}
            data-testid="cut-clear"
            onClick={() => setClipboard(null)}
          >
            <X aria-hidden />
          </button>
        </div>
      )}

      {searchEnabled && (
        <button
          type="button"
          className="topbar-item topbar-search"
          aria-label={t("app.searchBookmarks")}
          title={t("app.searchBookmarks")}
          data-testid="search-button"
          onClick={() => openSearch()}
        >
          <Search aria-hidden />
        </button>
      )}
    </header>
  );
}
