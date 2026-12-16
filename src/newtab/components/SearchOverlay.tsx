import { Folder } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "#app/components/ui/command";
import { Dialog, DialogContent, DialogTitle } from "#app/components/ui/dialog";
import { openUrl } from "#app/newtab/actions";
import { useCustomIcon } from "#app/newtab/favicon/custom-icons";
import { faviconLayout, useFaviconVisual } from "#app/newtab/favicon/favicon-visual";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { recordOpened, useRecentsStore } from "#app/newtab/state/recents";
import { claimEscape, hasOverlay, useUiStore } from "#app/newtab/state/ui-store";
import type { BookmarkNode } from "#app/platform/types";
import { LIGHT_TILE_COLOR } from "#app/shared/color";
import {
  highlightParts,
  resultPath,
  resultsForIds,
  type SearchResult,
  searchBookmarks,
} from "#app/shared/search";
import { displayFolderTitle, getRootFolders } from "#app/shared/tree";
import { displayUrl, getDomainStem } from "#app/shared/url";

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
  const custom = useCustomIcon(id);
  const visual = useFaviconVisual(url, custom.status === "absent");
  const tileStyle = useConfigStore((s) => s.config.icons.tileStyle);
  if (custom.status === "present") {
    return (
      <span className={ICON_BOX}>
        <img src={custom.url} alt="" className="size-full object-cover" />
      </span>
    );
  }
  // Same look as the grid tiles (`icons.tileStyle`).
  const layout = visual?.faviconUrl ? faviconLayout(visual, tileStyle) : undefined;
  return (
    <span
      className={`${ICON_BOX} ${layout === "plain" ? "ring-1 ring-foreground/10 ring-inset" : ""}`}
      style={{
        backgroundColor: layout === "plain" ? LIGHT_TILE_COLOR : (visual?.color ?? "#dadce0"),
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

/** `text` with the parts matching the query in `<mark>` (bold on a soft tint, not color alone). */
function Highlight({ text, query }: { text: string; query: string }) {
  return highlightParts(text, query).map((part, i) =>
    part.match ? (
      <mark key={i} className="rounded-[3px] bg-foreground/12 font-semibold text-foreground">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

interface ResultRowProps {
  result: SearchResult;
  /** What the user typed; empty for the recently opened list (nothing to highlight). */
  query: string;
  /** Title of the browser's main folder, left out of the path shown beside the result. */
  mainFolderTitle: string | undefined;
  onPointerDown: (event: React.PointerEvent) => void;
  onSelect: () => void;
}

function ResultRow({ result, query, mainFolderTitle, onPointerDown, onSelect }: ResultRowProps) {
  const t = useT();
  const { node } = result;
  const title =
    node.url === undefined
      ? displayFolderTitle(node.title, t("folder.untitled"))
      : node.title || displayUrl(node.url);
  const path = resultPath(result.trail, mainFolderTitle).join(" › ");
  return (
    <CommandItem
      value={node.id}
      // No trailing check mark: it would reserve empty space on the right.
      className="gap-3 [&>svg:last-child]:hidden"
      onPointerDown={onPointerDown}
      onSelect={onSelect}
    >
      <ResultIcon node={node} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">
          <Highlight text={title} query={query} />
        </span>
        <span className="truncate text-muted-foreground text-xs">
          {node.url === undefined ? (
            t("search.folder")
          ) : (
            <Highlight text={displayUrl(node.url)} query={query} />
          )}
        </span>
      </span>
      {path !== "" && (
        <span className="max-w-[40%] shrink-0 truncate text-muted-foreground text-xs">{path}</span>
      )}
    </CommandItem>
  );
}

export function SearchOverlay() {
  const search = useUiStore((s) => s.search);
  if (!search.open) return null;
  return <SearchPanel initialQuery={search.query} caret={search.caret} />;
}

/** Bookmark search: shadcn `Command` inside a `Dialog`; ranking comes from `searchBookmarks`. */
function SearchPanel({ initialQuery, caret }: { initialQuery: string; caret: "select" | "end" }) {
  const index = useBookmarksStore((s) => s.index);
  const openFolder = useBookmarksStore((s) => s.openFolder);
  const closeSearch = useUiStore((s) => s.closeSearch);
  const openInNewTab = useConfigStore((s) => s.config.search.openInNewTab);
  const t = useT();
  const [query, setQuery] = useState(initialQuery);
  const [selected, setSelected] = useState("");
  /** Cmd/Ctrl held on the Enter or click that picked the result → open it in the background. */
  const openInBackground = useRef(false);
  const tree = useBookmarksStore((s) => s.tree);
  const recentIds = useRecentsStore((s) => s.ids);
  const untitledTitle = t("folder.untitled");
  const results = useMemo(
    () => searchBookmarks(index, query, 50, untitledTitle),
    [index, query, untitledTitle],
  );
  const recent = useMemo(
    () => resultsForIds(index, recentIds, untitledTitle),
    [index, recentIds, untitledTitle],
  );
  const mainRoot = getRootFolders(tree)[0];
  const mainFolderTitle = mainRoot ? displayFolderTitle(mainRoot.title, untitledTitle) : undefined;
  const searching = query.trim() !== "";

  // Focus before the dialog took it (`autoFocus` runs before Base UI looks, so it cannot know).
  const opener = useRef(document.activeElement);
  // Closing hands focus back there; from a bare page or a vanished menu item, to the search
  // button. A folder chosen in the results moves focus itself first, and is left alone.
  useEffect(
    () => () =>
      queueMicrotask(() => {
        const active = document.activeElement;
        if (hasOverlay() || (active && active !== document.body)) return;
        const before = opener.current;
        const target =
          before instanceof HTMLElement && before.isConnected && before !== document.body
            ? before
            : document.querySelector<HTMLElement>('[data-testid="search-button"]');
        target?.focus();
      }),
    [],
  );

  const choose = (result: SearchResult | undefined) => {
    if (!result) return;
    const { node } = result;
    if (node.url === undefined) {
      openFolder(node.id, { focusFirstTile: true });
      closeSearch();
      return;
    }
    const placement = openInBackground.current
      ? "background"
      : openInNewTab
        ? "foreground"
        : "current";
    recordOpened(node.id);
    void openUrl(node.url, placement);
    if (!openInBackground.current) closeSearch();
  };

  const renderRow = (result: SearchResult) => (
    <ResultRow
      key={result.node.id}
      result={result}
      query={searching ? query : ""}
      mainFolderTitle={mainFolderTitle}
      onPointerDown={(event) => {
        openInBackground.current = event.metaKey || event.ctrlKey;
      }}
      onSelect={() => choose(result)}
    />
  );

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
        // The grid behind stays sharp: only a light dim, no blur.
        overlayClassName="supports-backdrop-filter:backdrop-blur-none"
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
            onFocus={(event) => {
              const input = event.currentTarget;
              // Typed text (`/`, a letter) keeps the caret after it; a prefilled host is selected.
              if (caret === "end") input.setSelectionRange(input.value.length, input.value.length);
              else input.select();
            }}
          />
          <CommandList className="max-h-[min(480px,calc(100vh-200px))]">
            {searching ? (
              <>
                <CommandEmpty>{t("search.noResults")}</CommandEmpty>
                {results.length > 0 && <CommandGroup>{results.map(renderRow)}</CommandGroup>}
              </>
            ) : recent.length > 0 ? (
              <CommandGroup heading={t("search.recent")}>{recent.map(renderRow)}</CommandGroup>
            ) : (
              <p className="px-4 py-6 text-center text-muted-foreground text-sm">
                {t("search.hint")}
              </p>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
