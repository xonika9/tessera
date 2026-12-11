import { Folder } from "lucide-react";
import { useFaviconVisual } from "#app/newtab/favicon/favicon-visual";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import type { BookmarkNode } from "#app/platform/types";
import { withOpacity } from "#app/shared/color";
import { getDomainStem } from "#app/shared/url";

interface FolderTileProps {
  node: BookmarkNode;
  variant?: "grid" | "dock";
}

function MiniBookmark({ url }: { url: string }) {
  const visual = useFaviconVisual(url);
  return (
    <span
      className="mini-cell mini-bookmark"
      data-state={visual ? "ready" : "loading"}
      style={{ backgroundColor: visual?.color ?? "var(--tile-placeholder)" }}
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
  const icons = useConfigStore((s) => s.config.icons);
  const columns = icons.folderGrid === "2x2" ? 2 : 3;
  const children = (node.children ?? []).slice(0, columns * columns);

  return (
    <span
      className={`tile-icon folder-preview folder-preview--${icons.folderGrid}`}
      style={{
        backgroundColor: withOpacity(icons.folderBackgroundColor, icons.folderBackgroundOpacity),
      }}
    >
      {children.length === 0 ? (
        <Folder className="folder-preview-empty" aria-hidden />
      ) : (
        children.map((child) =>
          child.url === undefined ? (
            <span key={child.id} className="mini-cell mini-folder">
              <Folder fill="currentColor" strokeWidth={0} aria-hidden />
            </span>
          ) : (
            <MiniBookmark key={child.id} url={child.url} />
          ),
        )
      )}
    </span>
  );
}

export function FolderTile({ node, variant = "grid" }: FolderTileProps) {
  const preview = useConfigStore((s) => s.config.icons.previewFolderContents);
  const openFolder = useBookmarksStore((s) => s.openFolder);

  return (
    <button
      type="button"
      className={`tile tile--${variant}`}
      title={node.title}
      data-testid="bookmark-tile"
      data-kind="folder"
      data-node-id={node.id}
      onClick={() => openFolder(node.id)}
    >
      {preview ? (
        <FolderPreview node={node} />
      ) : (
        <span className="tile-icon folder-plain">
          <Folder aria-hidden />
        </span>
      )}
      <span className="tile-label">{node.title}</span>
    </button>
  );
}
