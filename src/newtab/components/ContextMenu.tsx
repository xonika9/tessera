import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "#app/newtab/i18n";
import { buildMenu, type MenuEntry } from "#app/newtab/menus";
import { useUiStore } from "#app/newtab/state/ui-store";

const VIEWPORT_MARGIN = 4;

export function ContextMenu() {
  const menu = useUiStore((s) => s.menu);
  const t = useT();
  if (!menu) return null;
  return (
    <MenuSurface
      key={`${menu.x}:${menu.y}:${menu.kind}`}
      x={menu.x}
      y={menu.y}
      entries={buildMenu(menu, t)}
    />
  );
}

function MenuSurface({ x, y, entries }: { x: number; y: number; entries: MenuEntry[] }) {
  const closeMenu = useUiStore((s) => s.closeMenu);
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  const [active, setActive] = useState(-1);
  const enabled = entries
    .map((entry, i) => (entry.type === "item" && !entry.disabled ? i : -1))
    .filter((i) => i >= 0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPosition({
      left: Math.max(VIEWPORT_MARGIN, Math.min(x, window.innerWidth - width - VIEWPORT_MARGIN)),
      top: Math.max(VIEWPORT_MARGIN, Math.min(y, window.innerHeight - height - VIEWPORT_MARGIN)),
    });
    el.focus();
  }, [x, y]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) closeMenu();
    };
    const onClose = () => closeMenu();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    window.addEventListener("wheel", onClose, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("wheel", onClose);
    };
  }, [closeMenu]);

  const run = (entry: MenuEntry) => {
    if (entry.type !== "item" || entry.disabled) return;
    closeMenu();
    entry.run();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const pos = enabled.indexOf(active);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next =
        pos < 0
          ? step > 0
            ? 0
            : enabled.length - 1
          : (pos + step + enabled.length) % enabled.length;
      setActive(enabled[next] ?? -1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const entry = entries[active];
      if (entry) run(entry);
    }
  };

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      tabIndex={-1}
      data-testid="context-menu"
      style={position}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {entries.map((entry, i) =>
        entry.type === "divider" ? (
          <hr key={`divider-${i}`} className="context-menu-divider" />
        ) : (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            className="context-menu-item"
            data-active={i === active || undefined}
            data-menu-id={entry.id}
            disabled={entry.disabled}
            onPointerEnter={() => setActive(entry.disabled ? -1 : i)}
            onClick={() => run(entry)}
          >
            {entry.label}
          </button>
        ),
      )}
    </div>
  );
}
