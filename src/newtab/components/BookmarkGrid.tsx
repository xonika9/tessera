import { Tile } from "#app/newtab/components/Tile";
import { useT } from "#app/newtab/i18n";
import { useConfigStore } from "#app/newtab/state/config-store";
import type { BookmarkNode } from "#app/platform/types";
import { gridMaxWidth, tileMetrics } from "#app/shared/layout";

export function BookmarkGrid({ items }: { items: BookmarkNode[] }) {
  const layout = useConfigStore((s) => s.config.layout);
  const size = useConfigStore((s) => s.config.icons.size);
  const tile = tileMetrics(size);
  const t = useT();

  if (items.length === 0) {
    return (
      <p className="grid-empty" data-testid="empty-folder">
        {t("app.emptyFolder")}
      </p>
    );
  }

  return (
    <div
      className="bookmark-grid"
      data-testid="bookmark-grid"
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
        <Tile key={node.id} node={node} iconSize={tile.icon} />
      ))}
    </div>
  );
}
