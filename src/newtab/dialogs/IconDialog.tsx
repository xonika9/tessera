import { ImageUp, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "#app/components/ui/button";
import { ColorInput } from "#app/components/ui/color-input";
import { Input } from "#app/components/ui/input";
import { Label } from "#app/components/ui/label";
import { BookmarkIcon } from "#app/newtab/components/BookmarkTile";
import { Dialog } from "#app/newtab/dialogs/Dialog";
import { deleteCustomIcon, setCustomIcon, useCustomIcon } from "#app/newtab/favicon/custom-icons";
import { refreshFaviconVisual, useFaviconVisual } from "#app/newtab/favicon/favicon-visual";
import {
  GLYPH_COLORS,
  GLYPH_ICONS,
  type Glyph,
  renderGlyphIcon,
} from "#app/newtab/favicon/glyph-icon";
import { restoreFocus } from "#app/newtab/focus";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { type DialogState, useUiStore } from "#app/newtab/state/ui-store";
import { initialGrapheme } from "#app/shared/text";
import { getDomainStem } from "#app/shared/url";

const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function IconDialog({
  dialog,
  onClose,
}: {
  dialog: Extract<DialogState, { kind: "icon" }>;
  onClose: () => void;
}) {
  const { id } = dialog;
  const node = useBookmarksStore((s) => s.index.get(id));
  const closeDialogIf = useUiStore((s) => s.closeDialogIf);
  const custom = useCustomIcon(id);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const visual = useFaviconVisual(node?.url ?? "");
  const [color, setColor] = useState<string | null>(null);
  const [glyph, setGlyph] = useState<Glyph | null>(null);
  const [emoji, setEmoji] = useState("");
  /** Icon writes run one after another, so the last pick (or Reset) is what stays. */
  const lastIconWrite = useRef<Promise<void>>(Promise.resolve());
  const designSeq = useRef(0);
  const opener = useRef(document.activeElement);
  const t = useT();
  const enqueueIconWrite = (write: () => Promise<void>) => {
    const next = lastIconWrite.current.catch(() => undefined).then(write);
    lastIconWrite.current = next;
    return next;
  };
  const missing = !node?.url;
  // The bookmark was deleted elsewhere: close this dialog instance (not a newer one) and put
  // focus somewhere usable instead of leaving keyboard shortcuts blocked on a stale overlay.
  useEffect(() => {
    if (!missing) return;
    closeDialogIf(dialog);
    restoreFocus(opener.current, '[data-testid="search-button"], [data-node-id]');
  }, [missing, dialog, closeDialogIf]);

  if (!node?.url) return null;
  const url = node.url;
  const tileColor = color ?? visual?.color ?? GLYPH_COLORS[2] ?? "#2563eb";
  const letter: Glyph = {
    kind: "letter",
    value: initialGrapheme(node.title || getDomainStem(url)).toUpperCase() || "•",
  };

  const design = async (nextColor: string, nextGlyph: Glyph) => {
    const seq = ++designSeq.current;
    setColor(nextColor);
    setGlyph(nextGlyph);
    try {
      setError(null);
      await enqueueIconWrite(async () => {
        // Dragging in the color picker queues many designs: only the newest is worth rendering.
        if (seq !== designSeq.current) return;
        await setCustomIcon(id, await renderGlyphIcon(nextColor, nextGlyph), { prepared: true });
      });
    } catch {
      setError(t("icon.unreadable"));
    }
  };
  const isIcon = (name: string) => glyph?.kind === "icon" && glyph.name === name;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > MAX_FILE_BYTES) {
      setError(t("icon.tooLarge"));
      return;
    }
    try {
      setError(null);
      await enqueueIconWrite(() => setCustomIcon(id, file));
    } catch {
      setError(t("icon.unreadable"));
    }
  };

  return (
    <Dialog
      title={t("icon.title", { title: node.title || getDomainStem(url) })}
      cancelLabel={t("dialog.done")}
      onClose={onClose}
      testId="icon-dialog"
    >
      <div className="flex items-center gap-5">
        <div className="flex shrink-0 [--bookmark-icon-size:80px] items-center justify-center rounded-xl bg-muted p-3">
          <BookmarkIcon node={{ ...node, url }} iconSize={80} />
        </div>
        <div className="flex min-w-0 flex-col items-start gap-2">
          <p className="text-muted-foreground">
            {t(custom.status === "present" ? "icon.usingCustom" : "icon.usingFavicon")}
          </p>
          <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
            <ImageUp data-icon="inline-start" aria-hidden />
            {t("icon.choose")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setColor(null);
              setGlyph(null);
              setError(null);
              void enqueueIconWrite(async () => {
                try {
                  await deleteCustomIcon(id);
                  await refreshFaviconVisual(url);
                } catch (failure) {
                  console.warn("[tessera] resetting the custom icon failed:", failure);
                  setError(t("icon.resetFailed"));
                }
              });
            }}
          >
            <RotateCcw data-icon="inline-start" aria-hidden />
            {t(custom.status === "present" ? "icon.reset" : "icon.refresh")}
          </Button>
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            data-testid="icon-file-input"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>
      <div className="flex flex-col gap-3 border-t pt-4" data-testid="icon-designer">
        <Label className="text-muted-foreground text-xs">{t("icon.color")}</Label>
        <div className="flex flex-wrap items-center gap-1.5">
          {GLYPH_COLORS.map((swatch) => (
            <button
              key={swatch}
              type="button"
              className="size-6 rounded-md ring-1 ring-foreground/10 ring-inset aria-pressed:outline-2 aria-pressed:outline-ring aria-pressed:outline-offset-2"
              style={{ backgroundColor: swatch }}
              aria-label={swatch}
              aria-pressed={glyph !== null && tileColor === swatch}
              data-color={swatch}
              onClick={() => void design(swatch, glyph ?? letter)}
            />
          ))}
          <ColorInput
            label={t("icon.customColor")}
            value={tileColor}
            onChange={(value) => void design(value, glyph ?? letter)}
          />
        </div>
        <Label className="text-muted-foreground text-xs">{t("icon.symbol")}</Label>
        <div className="flex flex-wrap gap-1">
          <Button
            type="button"
            variant={glyph?.kind === "letter" ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label={t("icon.letter")}
            aria-pressed={glyph?.kind === "letter"}
            onClick={() => void design(tileColor, letter)}
          >
            <span className="font-semibold">{letter.value}</span>
          </Button>
          {Object.entries(GLYPH_ICONS).map(([name, Icon]) => (
            <Button
              key={name}
              type="button"
              variant={isIcon(name) ? "secondary" : "ghost"}
              size="icon-sm"
              aria-label={name}
              aria-pressed={isIcon(name)}
              data-glyph={name}
              onClick={() => void design(tileColor, { kind: "icon", name })}
            >
              <Icon aria-hidden />
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Input
            className="w-36"
            data-skip-autofocus
            aria-label={t("icon.emoji")}
            placeholder={t("icon.emojiPlaceholder")}
            value={emoji}
            maxLength={16}
            onChange={(event) => setEmoji(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (emoji.trim()) void design(tileColor, { kind: "emoji", value: emoji.trim() });
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={!emoji.trim()}
            onClick={() => void design(tileColor, { kind: "emoji", value: emoji.trim() })}
          >
            {t("icon.useEmoji")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
