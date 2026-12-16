import { BookmarkPlus } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "#app/components/ui/button";
import { Tile } from "#app/newtab/components/Tile";
import { useRovingFocus } from "#app/newtab/components/use-roving-focus";
import { useT } from "#app/newtab/i18n";
import { focusTargetAfterNavigation } from "#app/newtab/keyboard";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import type { BookmarkNode } from "#app/platform/types";
import { gridMaxWidth, tileMetrics } from "#app/shared/layout";

export function BookmarkGrid({ items }: { items: BookmarkNode[] }) {
  const layout = useConfigStore((s) => s.config.layout);
  const size = useConfigStore((s) => s.config.icons.size);
  const path = useBookmarksStore((s) => s.path);
  const focusFirstTileFor = useBookmarksStore((s) => s.focusFirstTileFor);
  const clearFocusFirstTileRequest = useBookmarksStore((s) => s.clearFocusFirstTileRequest);
  const tile = tileMetrics(size);
  const t = useT();
  const openDialog = useUiStore((s) => s.openDialog);
  const ids = items.map((node) => node.id);
  const roving = useRovingFocus(ids);

  // Changing folder would drop focus on <body>: entering puts it on the first tile, going up on
  // the folder just left. (The first render only records the path.)
  const previousPath = useRef<string[] | null>(null);
  const { focusTile } = roving;
  const pathKey = path.join("/");
  // Runs once per folder change, with that render's `ids` and `path`.
  useEffect(() => {
    const previous = previousPath.current;
    previousPath.current = path;
    if (!previous) return;
    const explicit = focusFirstTileFor !== null && focusFirstTileFor === path[path.length - 1];
    if (focusFirstTileFor !== null) clearFocusFirstTileRequest();
    const target = focusTargetAfterNavigation(previous, path, ids, explicit);
    if (target) focusTile(target);
  }, [pathKey, focusFirstTileFor, clearFocusFirstTileRequest, focusTile]);

  if (items.length === 0) {
    const folderId = path[path.length - 1];
    return (
      <div className="grid-empty" data-testid="empty-folder">
        <p className="grid-empty-title">{t("app.emptyFolder")}</p>
        <p className="grid-empty-hint">{t("app.emptyFolderHint")}</p>
        {folderId !== undefined && (
          <Button
            type="button"
            variant="secondary"
            data-testid="empty-folder-add"
            onClick={() => openDialog({ kind: "bookmark", mode: "add", parentId: folderId })}
          >
            <BookmarkPlus aria-hidden />
            {t("menu.addBookmark")}
          </Button>
        )}
      </div>
    );
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrow/Space/Menu keys act on the focused tile inside.
    <div
      ref={roving.containerRef}
      className="bookmark-grid"
      data-testid="bookmark-grid"
      onFocus={roving.onFocus}
      onKeyDown={roving.onKeyDown}
      onKeyUp={roving.onKeyUp}
      style={{
        gridTemplateColumns: `repeat(auto-fill, ${tile.width}px)`,
        gridAutoRows: `${tile.height}px`,
        columnGap: layout.columnGap,
        rowGap: layout.rowGap,
        maxWidth: gridMaxWidth(layout, tile.width),
        ["--column-gap" as string]: `${layout.columnGap}px`,
      }}
    >
      {items.map((node) => (
        <Tile
          key={node.id}
          node={node}
          iconSize={tile.icon}
          tabIndex={node.id === roving.tabStopId ? 0 : -1}
        />
      ))}
    </div>
  );
}
