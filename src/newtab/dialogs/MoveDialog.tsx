import { Folder } from "lucide-react";
import { useMemo, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "#app/components/ui/command";
import { Dialog, DialogContent, DialogTitle } from "#app/components/ui/dialog";
import { moveNodes } from "#app/newtab/actions";
import { canMoveInto } from "#app/newtab/dnd/plan";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { onDismiss } from "#app/newtab/state/ui-store";
import { displayNodeTitle, folderTrail, listFolders } from "#app/shared/tree";

/** "Move to…": a filterable list of every folder the selection can legally go into. */
export function MoveDialog({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const t = useT();
  const tree = useBookmarksStore((s) => s.tree);
  const index = useBookmarksStore((s) => s.index);
  const [query, setQuery] = useState("");
  const untitledTitle = t("folder.untitled");

  const title = useMemo(() => {
    const first = index.get(ids[0] ?? "");
    return ids.length === 1 && first
      ? t("move.titleOne", { title: displayNodeTitle(first, untitledTitle) })
      : t("move.titleMany", { count: ids.length });
  }, [ids, index, t, untitledTitle]);

  const candidates = useMemo(() => {
    const parents = new Set(ids.map((id) => index.get(id)?.parentId));
    const isCurrentParent = (folderId: string) => parents.size === 1 && parents.has(folderId);
    return listFolders(tree, untitledTitle)
      .filter((folder) => canMoveInto(index, ids, folder.id) && !isCurrentParent(folder.id))
      .map((folder) => {
        const node = index.get(folder.id);
        const trail = node ? folderTrail(index, node, untitledTitle) : [];
        return {
          ...folder,
          trail,
          searchText: `${folder.title} ${trail.join(" ")}`.toLowerCase(),
        };
      });
  }, [tree, index, ids, untitledTitle]);
  const needle = query.trim().toLowerCase();
  const options = useMemo(
    () => candidates.filter((folder) => folder.searchText.includes(needle)),
    [candidates, needle],
  );
  const filtering = needle !== "";

  return (
    <Dialog open onOpenChange={onDismiss(onClose)}>
      <DialogContent
        showCloseButton={false}
        data-testid="move-dialog"
        className="top-[72px] translate-y-0 overflow-hidden p-0 sm:max-w-md"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <Command shouldFilter={false} loop className="rounded-none!">
          <div className="truncate px-3 pt-3 pb-1 font-medium">{title}</div>
          <CommandInput
            autoFocus
            placeholder={t("move.placeholder")}
            value={query}
            spellCheck={false}
            onValueChange={setQuery}
          />
          <CommandList className="max-h-[min(360px,calc(100vh-240px))]">
            <CommandEmpty>{t("move.empty")}</CommandEmpty>
            <CommandGroup>
              {options.map((folder) => (
                <CommandItem
                  key={folder.id}
                  value={folder.id}
                  style={filtering ? undefined : { paddingLeft: 8 + folder.depth * 16 }}
                  onSelect={() => {
                    onClose();
                    void moveNodes(ids, folder.id);
                  }}
                >
                  <Folder aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{folder.title}</span>
                  {filtering && folder.trail.length > 0 && (
                    <span className="max-w-[45%] shrink-0 truncate text-muted-foreground text-xs">
                      {folder.trail.join(" › ")}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
