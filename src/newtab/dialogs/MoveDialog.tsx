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
import { claimEscape } from "#app/newtab/state/ui-store";
import { displayFolderTitle, folderTrail, listFolders } from "#app/shared/tree";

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
      ? t("move.titleOne", {
          title:
            first.url === undefined
              ? displayFolderTitle(first.title, untitledTitle)
              : first.title || first.url || "",
        })
      : t("move.titleMany", { count: ids.length });
  }, [ids, index, t, untitledTitle]);

  const options = useMemo(() => {
    const parents = new Set(ids.map((id) => index.get(id)?.parentId));
    const needle = query.trim().toLowerCase();
    return (
      listFolders(tree, untitledTitle)
        .filter((folder) => canMoveInto(index, ids, folder.id))
        // Already there: moving would change nothing.
        .filter((folder) => !(parents.size === 1 && parents.has(folder.id)))
        .map((folder) => {
          const node = index.get(folder.id);
          return { ...folder, trail: node ? folderTrail(index, node, untitledTitle) : [] };
        })
        .filter(
          (folder) =>
            needle === "" ||
            `${folder.title} ${folder.trail.join(" ")}`.toLowerCase().includes(needle),
        )
    );
  }, [tree, index, ids, query, untitledTitle]);
  const filtering = query.trim() !== "";

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        claimEscape(details);
        onClose();
      }}
    >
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
                  className="gap-2 [&>svg:last-child]:hidden"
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
