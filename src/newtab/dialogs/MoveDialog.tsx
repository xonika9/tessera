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
import { moveNodes } from "#app/newtab/actions";
import { canMoveInto } from "#app/newtab/dnd/plan";
import { restoreFocus } from "#app/newtab/focus";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { type DialogState, onDismiss, useUiStore } from "#app/newtab/state/ui-store";
import { displayNodeTitle, folderTrail, listFolders } from "#app/shared/tree";

type Props = { dialog: Extract<DialogState, { kind: "move" }>; onClose: () => void };

/** "Move to…": a filterable list of every folder the selection can legally go into. */
export function MoveDialog({ dialog, onClose }: Props) {
  const { ids } = dialog;
  const t = useT();
  const tree = useBookmarksStore((s) => s.tree);
  const index = useBookmarksStore((s) => s.index);
  const closeDialogIf = useUiStore((s) => s.closeDialogIf);
  const [query, setQuery] = useState("");
  const opener = useRef(document.activeElement);
  const untitledTitle = t("folder.untitled");

  const survivingNodes = useMemo(
    () =>
      ids.flatMap((id) => {
        const node = index.get(id);
        return node ? [node] : [];
      }),
    [ids, index],
  );
  const survivingIds = useMemo(() => survivingNodes.map((node) => node.id), [survivingNodes]);
  const missing = survivingIds.length === 0;

  // All target items were deleted or moved away in another window: close this dialog instance
  // (not a newer one) and put focus somewhere usable.
  useEffect(() => {
    if (!missing) return;
    closeDialogIf(dialog);
    restoreFocus(opener.current, '[data-testid="search-button"], [data-node-id]');
  }, [missing, dialog, closeDialogIf]);

  const title = useMemo(() => {
    const first = survivingNodes[0];
    return survivingNodes.length === 1 && first
      ? t("move.titleOne", { title: displayNodeTitle(first, untitledTitle) })
      : t("move.titleMany", { count: survivingNodes.length });
  }, [survivingNodes, t, untitledTitle]);

  const candidates = useMemo(() => {
    const parents = new Set(survivingNodes.map((node) => node.parentId));
    const isCurrentParent = (folderId: string) => parents.size === 1 && parents.has(folderId);
    return listFolders(tree, untitledTitle)
      .filter(
        (folder) => canMoveInto(index, survivingIds, folder.id) && !isCurrentParent(folder.id),
      )
      .map((folder) => {
        const node = index.get(folder.id);
        const trail = node ? folderTrail(index, node, untitledTitle) : [];
        return {
          ...folder,
          trail,
          searchText: `${folder.title} ${trail.join(" ")}`.toLowerCase(),
        };
      });
  }, [tree, index, survivingNodes, survivingIds, untitledTitle]);
  const needle = query.trim().toLowerCase();
  const options = useMemo(
    () => candidates.filter((folder) => folder.searchText.includes(needle)),
    [candidates, needle],
  );
  const filtering = needle !== "";

  if (missing) return null;

  return (
    <Dialog open onOpenChange={onDismiss(onClose)}>
      <DialogContent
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
                    void moveNodes(survivingIds, folder.id);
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
