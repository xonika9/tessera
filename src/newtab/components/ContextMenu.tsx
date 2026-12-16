import { useEffect, useMemo } from "react";
import {
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenu as ContextMenuRoot,
  ContextMenuSeparator,
  ContextMenuShortcut,
} from "#app/components/ui/context-menu";
import { useT } from "#app/newtab/i18n";
import { buildMenu, type MenuEntry, type MenuItem } from "#app/newtab/menus";
import { claimEscape, useUiStore } from "#app/newtab/state/ui-store";

/** Splits the flat entry list into groups at dividers (shadcn: items live inside a group). */
function groupEntries(entries: MenuEntry[]): MenuItem[][] {
  const groups: MenuItem[][] = [[]];
  for (const entry of entries) {
    if (entry.type === "divider") groups.push([]);
    else groups[groups.length - 1]?.push(entry);
  }
  return groups.filter((group) => group.length > 0);
}

/**
 * The three context menus (empty area, folder, bookmark). The menu is opened from the
 * store by `openContextMenu`, so it is controlled and anchored to the cursor position.
 */
export function ContextMenu() {
  const menu = useUiStore((s) => s.menu);
  const closeMenu = useUiStore((s) => s.closeMenu);
  const t = useT();

  const x = menu?.x ?? 0;
  const y = menu?.y ?? 0;
  const anchor = useMemo(
    () => ({ getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }) }),
    [x, y],
  );
  const open = menu !== null;

  // Without a trigger element Base UI cannot tell an outside press, so close it here
  // (outside pointer press, scroll wheel outside the menu, resize, or the window losing focus).
  useEffect(() => {
    if (!open) return;
    const inMenu = (target: EventTarget | null) =>
      target instanceof Element && target.closest('[data-slot="context-menu-content"]') !== null;
    const onPointerDown = (event: PointerEvent) => {
      if (!inMenu(event.target)) closeMenu();
    };
    const onWheel = (event: WheelEvent) => {
      if (!inMenu(event.target)) closeMenu();
    };
    const onClose = () => closeMenu();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    window.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("wheel", onWheel);
    };
  }, [open, closeMenu]);

  if (!menu) return null;
  const groups = groupEntries(buildMenu(menu, t));

  return (
    <ContextMenuRoot
      key={`${menu.x}:${menu.y}:${menu.kind}`}
      open
      onOpenChange={(open, details) => {
        if (open) return;
        claimEscape(details);
        closeMenu();
      }}
    >
      <ContextMenuContent
        anchor={anchor}
        side="bottom"
        align="start"
        alignOffset={2}
        sideOffset={2}
        className="min-w-56"
        data-testid="context-menu"
        onContextMenu={(event) => event.preventDefault()}
      >
        {groups.map((group, i) => (
          <MenuGroup key={group[0]?.id ?? i} items={group} separator={i > 0} />
        ))}
      </ContextMenuContent>
    </ContextMenuRoot>
  );
}

function MenuGroup({ items, separator }: { items: MenuItem[]; separator: boolean }) {
  return (
    <>
      {separator && <ContextMenuSeparator />}
      <ContextMenuGroup>
        {items.map((entry) => {
          const Icon = entry.icon;
          return (
            <ContextMenuItem
              key={entry.id}
              data-menu-id={entry.id}
              variant={entry.destructive ? "destructive" : "default"}
              disabled={entry.disabled}
              onClick={() => {
                // Closing the menu without an action drops a selection the right-click made.
                useUiStore.getState().keepMenuSelection();
                entry.run();
              }}
            >
              <Icon aria-hidden />
              <span data-menu-label>{entry.label}</span>
              {entry.shortcut && (
                <ContextMenuShortcut aria-hidden>{entry.shortcut}</ContextMenuShortcut>
              )}
            </ContextMenuItem>
          );
        })}
      </ContextMenuGroup>
    </>
  );
}
