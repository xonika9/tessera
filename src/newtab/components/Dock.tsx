import type { MouseEvent } from "react";
import { Tile } from "#app/newtab/components/Tile";
import { useRovingFocus } from "#app/newtab/components/use-roving-focus";
import { useT } from "#app/newtab/i18n";
import { openContextMenu } from "#app/newtab/menus";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useMediaQuery } from "#app/newtab/use-media-query";
import type { BookmarkNode } from "#app/platform/types";
import { withOpacity } from "#app/shared/color";
import { gridMaxWidth, tileMetrics, visibleDockItems } from "#app/shared/layout";
import { isFolder } from "#app/shared/tree";

/** Dock tiles are `icon + 38px` tall (`.tile--dock`). */
const DOCK_TILE_EXTRA_HEIGHT = 38;
/** On a short viewport (a 720px laptop) the dock shrinks to this icon size to leave room for the grid. */
const COMPACT_DOCK_ICON = 64;
const SHORT_VIEWPORT = "(max-height: 799px)";

/** The dock's single row of tiles: one Tab stop, arrow keys inside (like the grid). */
function DockRow({
  items,
  iconSize,
  rowHeight,
  centered,
}: {
  items: BookmarkNode[];
  iconSize: number;
  rowHeight: number;
  centered: boolean;
}) {
  const layout = useConfigStore((s) => s.config.layout);
  const size = useConfigStore((s) => s.config.icons.size);
  const tile = tileMetrics(size);
  // A smaller dock icon keeps the grid's column pitch: grid tracks stay as wide as the grid's
  // tiles (icons centered in them), and a wrapping centered row widens its gap by the difference.
  const slack = tile.icon - iconSize;
  const roving = useRovingFocus(
    items.map((node) => node.id),
    { singleRow: true },
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrow/Space/Menu keys act on the focused tile inside.
    <div
      ref={roving.containerRef}
      className="dock-row"
      data-testid="dock-row"
      onFocus={roving.onFocus}
      onKeyDown={roving.onKeyDown}
      onKeyUp={roving.onKeyUp}
      style={{
        gridTemplateColumns: `repeat(auto-fill, ${tile.width}px)`,
        gridAutoRows: `${rowHeight}px`,
        columnGap: layout.columnGap + (centered ? slack : 0),
        height: rowHeight,
        maxWidth: gridMaxWidth(layout, tile.width),
        ["--column-gap" as string]: `${layout.columnGap}px`,
        ["--bookmark-icon-size" as string]: `${iconSize}px`,
      }}
    >
      {items.map((node) => (
        <Tile
          key={node.id}
          node={node}
          iconSize={iconSize}
          variant="dock"
          tabIndex={node.id === roving.tabStopId ? 0 : -1}
        />
      ))}
    </div>
  );
}

export function Dock() {
  const dock = useConfigStore((s) => s.config.dock);
  const size = useConfigStore((s) => s.config.icons.size);
  const layout = useConfigStore((s) => s.config.layout);
  const folder = useBookmarksStore((s) => s.index.get(dock.folderId));
  const openFolder = useBookmarksStore((s) => s.openFolder);
  const t = useT();
  const compact = useMediaQuery(SHORT_VIEWPORT);

  if (!dock.enabled || !folder || !isFolder(folder)) return null;

  const tile = tileMetrics(size);
  // At most one grid row of icons: as many as the grid has columns.
  const items = visibleDockItems(folder.children, layout.maxColumns);
  const iconSize = compact ? Math.min(tile.icon, COMPACT_DOCK_ICON) : tile.icon;
  const rowHeight = iconSize + DOCK_TILE_EXTRA_HEIGHT;
  const background =
    dock.backgroundSource === "color"
      ? withOpacity(dock.backgroundColor, dock.backgroundOpacity)
      : "var(--theme-dock-background-color)";

  const onDoubleClick = (event: MouseEvent<HTMLElement>) => {
    if (!dock.doubleClickOpensFolder) return;
    if ((event.target as Element).closest(".tile")) return;
    openFolder(folder.id);
  };

  return (
    <section
      className="dock"
      data-testid="dock"
      data-align={dock.align}
      data-compact={compact || undefined}
      aria-label={`${t("settings.nav.dock")}: ${folder.title}`}
      title={dock.doubleClickOpensFolder ? t("app.dockHint", { title: folder.title }) : undefined}
      style={{ background }}
      onDoubleClick={onDoubleClick}
      onContextMenu={(event) => openContextMenu(event, folder.id)}
      data-drop-container={folder.id}
    >
      {items.length === 0 ? (
        <p className="dock-empty">{t("app.dockEmpty", { title: folder.title })}</p>
      ) : (
        <DockRow
          items={items}
          iconSize={iconSize}
          rowHeight={rowHeight}
          centered={dock.align === "center"}
        />
      )}
    </section>
  );
}
