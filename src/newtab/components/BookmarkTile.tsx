import type { CSSProperties } from "react";
import { useTileInteraction } from "#app/newtab/components/tile-interaction";
import { useCustomIcon } from "#app/newtab/favicon/custom-icons";
import { faviconLayout, useFaviconVisual } from "#app/newtab/favicon/favicon-visual";
import { openBookmark } from "#app/newtab/open-bookmark";
import { useConfigStore } from "#app/newtab/state/config-store";
import type { BookmarkNode } from "#app/platform/types";
import { getDomainStem } from "#app/shared/url";

interface BookmarkTileProps {
  node: BookmarkNode & { url: string };
  iconSize: number;
  variant?: "grid" | "dock";
}

/** Font size that fits the domain stem on one line inside the tile. */
function stemFontSize(stem: string, iconSize: number): number {
  const fit = (iconSize * 0.82) / (Math.max(stem.length, 1) * 0.56);
  return Math.round(Math.max(iconSize * 0.14, Math.min(iconSize * 0.24, fit)));
}

/** Surface behind favicons that do not fill the tile. */
export const PLAIN_TILE = "#ffffff";

/**
 * Tile artwork: custom image, the favicon (filling the tile or on a white tile, see
 * `faviconLayout`), or the domain as text on a color derived from the host.
 */
export function BookmarkIcon({
  node,
  iconSize,
}: {
  node: BookmarkNode & { url: string };
  iconSize: number;
}) {
  const visual = useFaviconVisual(node.url);
  const custom = useCustomIcon(node.id);
  const tileStyle = useConfigStore((s) => s.config.icons.tileStyle);
  const stem = getDomainStem(node.url);

  if (custom) {
    return (
      <span className="tile-icon tile-icon--custom" data-state="ready">
        <img className="custom-icon-img" src={custom} alt="" draggable={false} />
      </span>
    );
  }
  const layout = visual?.faviconUrl ? faviconLayout(visual, tileStyle) : undefined;
  const style: CSSProperties = {
    backgroundColor: layout === "plain" ? PLAIN_TILE : (visual?.color ?? "var(--tile-placeholder)"),
  };
  return (
    <span
      className="tile-icon"
      style={style}
      data-state={visual ? "ready" : "loading"}
      data-tone={visual?.faviconUrl ? visual.tone : undefined}
      data-layout={layout}
    >
      {visual?.faviconUrl ? (
        <img
          className={`tile-favicon tile-favicon--${layout}`}
          src={visual.faviconUrl}
          alt=""
          draggable={false}
        />
      ) : visual ? (
        <span className="tile-stem" style={{ fontSize: stemFontSize(stem, iconSize) }}>
          {stem}
        </span>
      ) : null}
    </span>
  );
}

export function BookmarkTile({ node, iconSize, variant = "grid" }: BookmarkTileProps) {
  const interaction = useTileInteraction(node);
  const label = node.title.trim() || getDomainStem(node.url);

  return (
    <a
      className={`tile tile--${variant} ${interaction.className}`}
      href={node.url}
      draggable={false}
      title={node.title ? `${node.title}\n${node.url}` : node.url}
      data-selected={interaction.selected || undefined}
      data-testid="bookmark-tile"
      data-kind="bookmark"
      data-node-id={node.id}
      onPointerDown={interaction.onPointerDown}
      onClick={(event) => {
        if (interaction.handleClick(event)) return;
        openBookmark(node.url, event);
      }}
      onAuxClick={(event) => {
        if (event.button === 1) openBookmark(node.url, event);
      }}
      onMouseDown={(event) => {
        // Suppress middle-click autoscroll so the aux click reaches the tile.
        if (event.button === 1) event.preventDefault();
      }}
    >
      <BookmarkIcon node={node} iconSize={iconSize} />
      <span className="tile-label">{label}</span>
    </a>
  );
}
