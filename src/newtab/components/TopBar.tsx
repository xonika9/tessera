import { ChevronRight, Search } from "lucide-react";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import { getRootFolders } from "#app/shared/tree";

export function TopBar() {
  const openSearch = useUiStore((s) => s.openSearch);
  const tree = useBookmarksStore((s) => s.tree);
  const index = useBookmarksStore((s) => s.index);
  const path = useBookmarksStore((s) => s.path);
  const openRoot = useBookmarksStore((s) => s.openRoot);
  const goTo = useBookmarksStore((s) => s.goTo);
  const roots = getRootFolders(tree);
  const crumbs = path.map((id) => index.get(id)).filter((n) => n !== undefined);

  return (
    <header className="topbar" data-testid="topbar">
      <nav className="topbar-roots" aria-label="Bookmark folders">
        {roots.map((root) => (
          <button
            key={root.id}
            type="button"
            className="topbar-item topbar-root"
            aria-current={root.id === path[0] ? "page" : undefined}
            data-drop-folder={root.id}
            onClick={() => openRoot(root.id)}
          >
            {root.title}
          </button>
        ))}
      </nav>

      {crumbs.length > 1 && (
        <nav className="breadcrumbs" aria-label="Breadcrumb" data-testid="breadcrumbs">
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

      <button
        type="button"
        className="topbar-item topbar-search"
        aria-label="Search bookmarks"
        title="Search bookmarks"
        data-testid="search-button"
        onClick={() => openSearch()}
      >
        <Search aria-hidden />
      </button>
    </header>
  );
}
