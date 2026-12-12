import { ChevronRight, Search } from "lucide-react";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import { getRootFolders } from "#app/shared/tree";

export function TopBar() {
  const t = useT();
  const openSearch = useUiStore((s) => s.openSearch);
  const searchEnabled = useConfigStore((s) => s.config.search.enabled);
  const tree = useBookmarksStore((s) => s.tree);
  const index = useBookmarksStore((s) => s.index);
  const path = useBookmarksStore((s) => s.path);
  const openRoot = useBookmarksStore((s) => s.openRoot);
  const goTo = useBookmarksStore((s) => s.goTo);
  const roots = getRootFolders(tree);
  const crumbs = path.map((id) => index.get(id)).filter((n) => n !== undefined);
  // Inside a folder the trail replaces the root tabs; its first crumb leads back to the root.
  const inFolder = crumbs.length > 1;

  return (
    <header className="topbar" data-testid="topbar">
      {!inFolder && (
        <nav className="topbar-roots" aria-label={t("app.rootFolders")}>
          {roots.map((root) => (
            <button
              key={root.id}
              type="button"
              className="topbar-item topbar-root"
              aria-current={root.id === path[0] ? "page" : undefined}
              data-label={root.title}
              data-drop-folder={root.id}
              onClick={() => openRoot(root.id)}
            >
              {root.title}
            </button>
          ))}
        </nav>
      )}

      {inFolder && (
        <nav className="breadcrumbs" aria-label={t("app.breadcrumb")} data-testid="breadcrumbs">
          {crumbs.map((node, i) => {
            const isLast = i === crumbs.length - 1;
            return (
              <span key={node.id} className="breadcrumb">
                {i > 0 && <ChevronRight className="breadcrumb-sep" aria-hidden />}
                {isLast ? (
                  <span className="topbar-item breadcrumb-current" aria-current="location">
                    {node.title}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="topbar-item breadcrumb-link"
                    data-drop-folder={node.id}
                    onClick={() => goTo(node.id)}
                  >
                    {node.title}
                  </button>
                )}
              </span>
            );
          })}
        </nav>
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
