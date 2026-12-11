import { Folder, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCustomIcon } from "#app/newtab/favicon/custom-icons";
import { useFaviconVisual } from "#app/newtab/favicon/favicon-visual";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import { getPlatform } from "#app/platform/index";
import type { BookmarkNode } from "#app/platform/types";
import { type SearchResult, searchBookmarks } from "#app/shared/search";
import { getDomainStem } from "#app/shared/url";

function ResultIcon({ node }: { node: BookmarkNode }) {
  if (node.url === undefined) {
    return (
      <span className="search-icon search-icon--folder">
        <Folder fill="currentColor" strokeWidth={0} aria-hidden />
      </span>
    );
  }
  return <BookmarkResultIcon id={node.id} url={node.url} />;
}

function BookmarkResultIcon({ id, url }: { id: string; url: string }) {
  const visual = useFaviconVisual(url);
  const custom = useCustomIcon(id);
  if (custom) {
    return (
      <span className="search-icon">
        <img src={custom} alt="" className="search-icon-cover" />
      </span>
    );
  }
  return (
    <span
      className="search-icon"
      style={{ backgroundColor: visual?.color ?? "#dadce0" }}
      data-tone={visual?.faviconUrl ? visual.tone : undefined}
    >
      {visual?.faviconUrl ? (
        <img className="search-icon-img" src={visual.faviconUrl} alt="" />
      ) : (
        <span className="search-icon-letter">{getDomainStem(url).charAt(0)}</span>
      )}
    </span>
  );
}

export function SearchOverlay() {
  const search = useUiStore((s) => s.search);
  if (!search.open) return null;
  return <SearchPanel initialQuery={search.query} />;
}

function SearchPanel({ initialQuery }: { initialQuery: string }) {
  const index = useBookmarksStore((s) => s.index);
  const openFolder = useBookmarksStore((s) => s.openFolder);
  const closeSearch = useUiStore((s) => s.closeSearch);
  const openInNewTab = useConfigStore((s) => s.config.search.openInNewTab);
  const t = useT();
  const [query, setQuery] = useState(initialQuery);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const results = useMemo(() => searchBookmarks(index, query), [index, query]);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (result: SearchResult | undefined, background: boolean) => {
    if (!result) return;
    const { node } = result;
    if (node.url === undefined) {
      openFolder(node.id);
      closeSearch();
      return;
    }
    void getPlatform().tabs.open(node.url, { background, newTab: openInNewTab });
    if (!background) closeSearch();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSearch();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(results[active], event.metaKey || event.ctrlKey);
    }
  };

  return (
    <div
      className="search-backdrop"
      data-testid="search-overlay"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) closeSearch();
      }}
    >
      <div
        className="search-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t("app.searchBookmarks")}
      >
        <div className="search-field">
          <Search className="search-field-icon" aria-hidden />
          <input
            ref={inputRef}
            className="search-input"
            type="search"
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls="search-results"
            aria-activedescendant={results[active] ? `search-result-${active}` : undefined}
            placeholder={t("search.placeholder")}
            value={query}
            spellCheck={false}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        {query.trim() !== "" && (
          <div ref={listRef} id="search-results" className="search-results" role="listbox">
            {results.length === 0 ? (
              <div className="search-empty">{t("search.noResults")}</div>
            ) : (
              results.map((result, i) => (
                <div
                  key={result.node.id}
                  tabIndex={-1}
                  id={`search-result-${i}`}
                  role="option"
                  aria-selected={i === active}
                  data-index={i}
                  className="search-result"
                  onPointerEnter={() => setActive(i)}
                  onClick={(event) => choose(result, event.metaKey || event.ctrlKey)}
                  onKeyDown={() => undefined}
                >
                  <ResultIcon node={result.node} />
                  <span className="search-text">
                    <span className="search-title">{result.node.title || result.node.url}</span>
                    <span className="search-url">{result.node.url ?? t("search.folder")}</span>
                  </span>
                  <span className="search-trail">{result.trail.join(" › ")}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
