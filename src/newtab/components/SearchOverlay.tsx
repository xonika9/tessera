import { Folder } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "#app/components/ui/command";
import { Dialog, DialogContent, DialogTitle } from "#app/components/ui/dialog";
import { PLAIN_TILE } from "#app/newtab/components/BookmarkTile";
import { useCustomIcon } from "#app/newtab/favicon/custom-icons";
import { faviconLayout, useFaviconVisual } from "#app/newtab/favicon/favicon-visual";
import { useT } from "#app/newtab/i18n";
import { claimEscape } from "#app/newtab/interaction";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import { getPlatform } from "#app/platform/index";
import type { BookmarkNode } from "#app/platform/types";
import { type SearchResult, searchBookmarks } from "#app/shared/search";
import { getDomainStem } from "#app/shared/url";

const ICON_BOX = "flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md";

function ResultIcon({ node }: { node: BookmarkNode }) {
  if (node.url === undefined) {
    return (
      <span className={`${ICON_BOX} text-(--theme-icon-folder-background-color)`}>
        <Folder className="size-6" fill="currentColor" strokeWidth={0} aria-hidden />
      </span>
    );
  }
  return <BookmarkResultIcon id={node.id} url={node.url} />;
}

function BookmarkResultIcon({ id, url }: { id: string; url: string }) {
  const visual = useFaviconVisual(url);
  const custom = useCustomIcon(id);
  const tileStyle = useConfigStore((s) => s.config.icons.tileStyle);
  if (custom) {
    return (
      <span className={ICON_BOX}>
        <img src={custom} alt="" className="size-full object-cover" />
      </span>
    );
  }
  // Same look as the grid tiles (`icons.tileStyle`).
  const layout = visual?.faviconUrl ? faviconLayout(visual, tileStyle) : undefined;
  return (
    <span
      className={`${ICON_BOX} ${layout === "plain" ? "ring-1 ring-foreground/10 ring-inset" : ""}`}
      style={{
        backgroundColor: layout === "plain" ? PLAIN_TILE : (visual?.color ?? "#dadce0"),
      }}
      data-layout={layout}
    >
      {visual?.faviconUrl ? (
        <img
          className={layout === "full" ? "size-full object-cover" : "size-[18px] object-contain"}
          src={visual.faviconUrl}
          alt=""
        />
      ) : (
        <span className="font-semibold text-[13px] text-white uppercase">
          {getDomainStem(url).charAt(0)}
        </span>
      )}
    </span>
  );
}

export function SearchOverlay() {
  const search = useUiStore((s) => s.search);
  if (!search.open) return null;
  return <SearchPanel initialQuery={search.query} />;
}

/** Bookmark search: shadcn `Command` inside a `Dialog`; ranking comes from `searchBookmarks`. */
function SearchPanel({ initialQuery }: { initialQuery: string }) {
  const index = useBookmarksStore((s) => s.index);
  const openFolder = useBookmarksStore((s) => s.openFolder);
  const closeSearch = useUiStore((s) => s.closeSearch);
  const openInNewTab = useConfigStore((s) => s.config.search.openInNewTab);
  const t = useT();
  const [query, setQuery] = useState(initialQuery);
  const [selected, setSelected] = useState("");
  /** Cmd/Ctrl held on the Enter or click that picked the result → open it in the background. */
  const openInBackground = useRef(false);
  const results = useMemo(() => searchBookmarks(index, query), [index, query]);

  const choose = (result: SearchResult | undefined) => {
    if (!result) return;
    const { node } = result;
    if (node.url === undefined) {
      openFolder(node.id);
      closeSearch();
      return;
    }
    const placement = openInBackground.current
      ? "background"
      : openInNewTab
        ? "foreground"
        : "current";
    void getPlatform().tabs.open(node.url, placement);
    if (!openInBackground.current) closeSearch();
  };

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        claimEscape(details);
        closeSearch();
      }}
    >
      <DialogContent
        showCloseButton={false}
        data-testid="search-overlay"
        className="top-[72px] translate-y-0 overflow-hidden p-0 sm:max-w-xl"
      >
        <DialogTitle className="sr-only">{t("app.searchBookmarks")}</DialogTitle>
        <Command
          shouldFilter={false}
          loop
          value={selected}
          onValueChange={setSelected}
          onKeyDown={(event) => {
            openInBackground.current = event.metaKey || event.ctrlKey;
          }}
          className="rounded-none!"
        >
          <CommandInput
            autoFocus
            placeholder={t("search.placeholder")}
            value={query}
            spellCheck={false}
            onValueChange={setQuery}
            onFocus={(event) => event.currentTarget.select()}
          />
          {query.trim() !== "" && (
            <CommandList className="max-h-[min(480px,calc(100vh-200px))]">
              <CommandEmpty>{t("search.noResults")}</CommandEmpty>
              {results.length > 0 && (
                <CommandGroup>
                  {results.map((result) => (
                    <CommandItem
                      key={result.node.id}
                      value={result.node.id}
                      // No trailing check mark: it would reserve empty space on the right.
                      className="gap-3 [&>svg:last-child]:hidden"
                      onPointerDown={(event) => {
                        openInBackground.current = event.metaKey || event.ctrlKey;
                      }}
                      onSelect={() => choose(result)}
                    >
                      <ResultIcon node={result.node} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium">
                          {result.node.title || result.node.url}
                        </span>
                        <span className="truncate text-muted-foreground text-xs">
                          {result.node.url ?? t("search.folder")}
                        </span>
                      </span>
                      <span className="max-w-[40%] shrink-0 truncate text-muted-foreground text-xs">
                        {result.trail.join(" › ")}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          )}
        </Command>
      </DialogContent>
    </Dialog>
  );
}
