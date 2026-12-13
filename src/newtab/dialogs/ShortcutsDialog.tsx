import { Dialog } from "#app/newtab/dialogs/Dialog";
import { useT } from "#app/newtab/i18n";
import { isMac, shortcutLabel } from "#app/newtab/menus";
import type { Translate } from "#app/shared/i18n";

interface Row {
  label: string;
  /** Alternative key combinations for the same action. */
  keys: string[];
}

function groups(t: Translate, mac: boolean): { title: string; rows: Row[] }[] {
  return [
    {
      title: t("shortcuts.group.find"),
      rows: [
        { label: t("shortcuts.search"), keys: ["/", shortcutLabel("search", mac)] },
        { label: t("shortcuts.typeToSearch"), keys: [t("shortcuts.anyLetter")] },
        { label: t("shortcuts.help"), keys: ["?"] },
      ],
    },
    {
      title: t("shortcuts.group.navigate"),
      rows: [
        { label: t("shortcuts.move"), keys: ["←", "↑", "→", "↓"] },
        { label: t("shortcuts.rowEnds"), keys: ["Home", "End"] },
        { label: t("shortcuts.open"), keys: [mac ? "↩" : "Enter"] },
        { label: t("shortcuts.openBackground"), keys: [shortcutLabel("openBackground", mac)] },
        { label: t("shortcuts.select"), keys: [t("shortcuts.keySpace")] },
        { label: t("shortcuts.selectAll"), keys: [shortcutLabel("selectAll", mac)] },
        { label: t("shortcuts.escape"), keys: ["Esc"] },
        { label: t("shortcuts.contextMenu"), keys: ["Shift+F10", "Menu"] },
      ],
    },
    {
      title: t("shortcuts.group.edit"),
      rows: [
        { label: t("shortcuts.cut"), keys: [shortcutLabel("cut", mac)] },
        { label: t("shortcuts.copy"), keys: [shortcutLabel("copy", mac)] },
        { label: t("shortcuts.paste"), keys: [shortcutLabel("paste", mac)] },
        { label: t("shortcuts.delete"), keys: [shortcutLabel("delete", mac)] },
        { label: t("shortcuts.undo"), keys: [shortcutLabel("undo", mac)] },
      ],
    },
  ];
}

/** The `?` sheet: every keyboard shortcut, with ⌘ or Ctrl for the platform in use. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <Dialog
      title={t("shortcuts.title")}
      cancelLabel={t("dialog.done")}
      onClose={onClose}
      testId="shortcuts-dialog"
    >
      <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
        {groups(t, isMac()).map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h3 className="mb-1.5 font-medium text-muted-foreground text-xs">{group.title}</h3>
            <dl className="m-0 flex flex-col gap-1">
              {group.rows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-4">
                  <dt className="min-w-0">{row.label}</dt>
                  <dd className="m-0 flex shrink-0 gap-1">
                    {row.keys.map((combo) => (
                      <kbd
                        key={combo}
                        className="rounded-md border bg-muted px-1.5 py-0.5 font-medium text-foreground text-xs"
                      >
                        {combo}
                      </kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="text-muted-foreground text-xs">{t("shortcuts.hint")}</p>
      </div>
    </Dialog>
  );
}
