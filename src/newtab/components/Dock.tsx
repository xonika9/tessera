import type { MouseEvent } from "react";
import { Tile } from "#app/newtab/components/Tile";
import { useT } from "#app/newtab/i18n";
import { openContextMenu } from "#app/newtab/interaction";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { withOpacity } from "#app/shared/color";
import { tileMetrics } from "#app/shared/layout";

export function Dock() {
  const dock = useConfigStore((s) => s.config.dock);
  const size = useConfigStore((s) => s.config.icons.size);
  const columnGap = useConfigStore((s) => s.config.layout.columnGap);
  const folder = useBookmarksStore((s) => s.index.get(dock.folderId));
  const openFolder = useBookmarksStore((s) => s.openFolder);
  const t = useT();

  if (!dock.enabled || !folder || folder.url !== undefined) return null;

  const tile = tileMetrics(size);
  const items = folder.children ?? [];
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
        <div className="dock-row" style={{ ["--column-gap" as string]: `${columnGap}px` }}>
          {items.map((node) => (
            <Tile key={node.id} node={node} iconSize={tile.icon} variant="dock" />
          ))}
        </div>
      )}
    </section>
  );
}
