import type { CSSProperties } from "react";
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

export function BookmarkTile({ node, iconSize, variant = "grid" }: BookmarkTileProps) {
  const visual = useFaviconVisual(node.url);
  const stem = getDomainStem(node.url);
  const label = node.title.trim() || stem;
  const iconStyle: CSSProperties = { backgroundColor: visual?.color ?? "var(--tile-placeholder)" };

  return (
    <a
      className={`tile tile--${variant}`}
      href={node.url}
      draggable={false}
      title={node.title ? `${node.title}\n${node.url}` : node.url}
      data-testid="bookmark-tile"
      data-kind="bookmark"
      data-node-id={node.id}
      data-state={visual ? "ready" : "loading"}
      onClick={(event) => openBookmark(node.url, event)}
      onAuxClick={(event) => {
        if (event.button === 1) openBookmark(node.url, event);
      }}
      onMouseDown={(event) => {
        // Suppress middle-click autoscroll so the aux click reaches the tile.
        if (event.button === 1) event.preventDefault();
      }}
    >
      <span className="tile-icon" style={iconStyle}>
        {visual?.faviconUrl ? (
          <span className="tile-badge">
            <img className="tile-favicon" src={visual.faviconUrl} alt="" draggable={false} />
          </span>
        ) : visual ? (
          <span className="tile-stem" style={{ fontSize: stemFontSize(stem, iconSize) }}>
            {stem}
          </span>
        ) : null}
      </span>
      <span className="tile-label">{label}</span>
    </a>
  );
}
