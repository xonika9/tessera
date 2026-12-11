import type { CSSProperties } from "react";
import { useTileInteraction } from "#app/newtab/components/tile-interaction";
import { useCustomIcon } from "#app/newtab/favicon/custom-icons";
import { useFaviconVisual } from "#app/newtab/favicon/favicon-visual";
import { openBookmark } from "#app/newtab/open-bookmark";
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

/** Tile artwork: custom image, favicon badge on the dominant color, or domain text. */
export function BookmarkIcon({
  node,
  iconSize,
}: {
  node: BookmarkNode & { url: string };
  iconSize: number;
}) {
  const visual = useFaviconVisual(node.url);
  const custom = useCustomIcon(node.id);
  const stem = getDomainStem(node.url);

  if (custom) {
    return (
      <span className="tile-icon tile-icon--custom" data-state="ready">
        <img className="custom-icon-img" src={custom} alt="" draggable={false} />
      </span>
    );
  }
  const style: CSSProperties = { backgroundColor: visual?.color ?? "var(--tile-placeholder)" };
  return (
    <span
      className="tile-icon"
      style={style}
      data-state={visual ? "ready" : "loading"}
      data-tone={visual?.faviconUrl ? visual.tone : undefined}
    >
      {visual?.faviconUrl && visual.tone !== "color" ? (
        // Graphite/white tiles already contrast with the favicon: no light disc.
        <img
          className="tile-favicon tile-favicon--bare"
          src={visual.faviconUrl}
          alt=""
          draggable={false}
        />
      ) : visual?.faviconUrl ? (
        <span className="tile-badge">
          <img className="tile-favicon" src={visual.faviconUrl} alt="" draggable={false} />
        </span>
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
