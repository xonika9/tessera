import { Folder } from "lucide-react";
import { folderPageUrl } from "#app/newtab/actions";
import { type TileVariant, useTileInteraction } from "#app/newtab/components/tile-interaction";
import type { FaviconLayout, FaviconVisual } from "#app/newtab/favicon/favicon-visual";
import { useBookmarkArtwork } from "#app/newtab/favicon/use-bookmark-artwork";
import { useT } from "#app/newtab/i18n";
import { isBackgroundOpen, openBookmark } from "#app/newtab/open-bookmark";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import type { BookmarkNode } from "#app/platform/types";
import { LIGHT_TILE_COLOR, withOpacity } from "#app/shared/color";
import { planFolderPreview } from "#app/shared/folder-preview";
import { countBookmarks, displayFolderTitle } from "#app/shared/tree";
import { getDomainStem } from "#app/shared/url";

interface FolderTileProps {
  node: BookmarkNode;
  variant?: TileVariant;
  tabIndex: number;
}

function miniBackground(visual: FaviconVisual | null, layout: FaviconLayout | undefined): string {
  if (layout === "full") return visual?.fullBleed ? visual.color : "transparent";
  if (layout === "plain") return LIGHT_TILE_COLOR;
  return visual?.color ?? "var(--tile-placeholder)";
}

const PREVIEW_LOOKUP = { allowRemote: false } as const;

function MiniBookmark({ id, url }: { id: string; url: string }) {
  const miniStyle = useConfigStore((s) => s.config.icons.miniStyle);
  const { custom, visual, layout } = useBookmarkArtwork(id, url, miniStyle, PREVIEW_LOOKUP);
  if (custom.status === "present") {
    return (
      <span className="mini-cell mini-custom">
        <img className="custom-icon-img" src={custom.url} alt="" draggable={false} />
      </span>
    );
  }
  const background = miniBackground(visual, layout);
  return (
    <span
      className="mini-cell mini-bookmark"
      data-state={visual && !visual.provisional ? "ready" : "loading"}
      data-tone={visual?.faviconUrl ? visual.tone : undefined}
      data-layout={layout}
      style={{ backgroundColor: background }}
    >
      {visual?.faviconUrl ? (
        <img src={visual.faviconUrl} alt="" draggable={false} />
      ) : visual ? (
        <span className="mini-letter">{getDomainStem(url).charAt(0)}</span>
      ) : null}
    </span>
  );
}

function FolderPreview({ node }: { node: BookmarkNode }) {
  const folderGrid = useConfigStore((s) => s.config.icons.folderGrid);
  const backgroundColor = useConfigStore((s) => s.config.icons.folderBackgroundColor);
  const backgroundOpacity = useConfigStore((s) => s.config.icons.folderBackgroundOpacity);
  const all = node.children ?? [];
  const plan = planFolderPreview(all.length, folderGrid);
  const children = all.slice(0, plan.visible);

  return (
    <span
      className={`tile-icon folder-preview folder-preview--${plan.grid}`}
      data-count={children.length}
      aria-hidden
      style={{ backgroundColor: withOpacity(backgroundColor, backgroundOpacity) }}
    >
      {children.length === 0 ? (
        <Folder className="folder-preview-empty" aria-hidden />
      ) : (
        children.map((child) =>
          child.url === undefined ? (
            <span key={child.id} className="mini-cell mini-folder">
              <span className="mini-folder-disc">
                <Folder fill="currentColor" strokeWidth={0} aria-hidden />
              </span>
            </span>
          ) : (
            <MiniBookmark key={child.id} id={child.id} url={child.url} />
          ),
        )
      )}
    </span>
  );
}

export function FolderTile({ node, variant = "grid", tabIndex }: FolderTileProps) {
  const preview = useConfigStore((s) => s.config.icons.previewFolderContents);
  const openFolder = useBookmarksStore((s) => s.openFolder);
  const interaction = useTileInteraction(node, () => folderPageUrl(node.id));
  const t = useT();
  const displayTitle = displayFolderTitle(node.title, t("folder.untitled"));
  const label = t("tile.folderLabel", { title: displayTitle, count: countBookmarks(node) });

  return (
    <button
      type="button"
      tabIndex={tabIndex}
      aria-label={label}
      className={`tile tile--${variant} ${interaction.className}`}
      title={displayTitle}
      data-selected={interaction.selected || undefined}
      data-testid="bookmark-tile"
      data-kind="folder"
      data-node-id={node.id}
      onPointerDown={interaction.onPointerDown}
      onClick={(event) => {
        if (interaction.handleClick(event)) return;
        if (isBackgroundOpen(event)) openBookmark(folderPageUrl(node.id), event);
        else openFolder(node.id);
      }}
      onAuxClick={interaction.onAuxClick}
      onMouseDown={interaction.onMouseDown}
    >
      {preview ? (
        <FolderPreview node={node} />
      ) : (
        <span className="tile-icon folder-plain" aria-hidden>
          <Folder aria-hidden />
        </span>
      )}
      <span className="tile-label">{displayTitle}</span>
    </button>
  );
}
