import { type FormEvent, type ReactNode, useEffect, useId, useRef } from "react";
import { Button } from "#app/components/ui/button";
import {
  DialogContent,
  DialogFooter,
  DialogHeader,
  Dialog as DialogRoot,
  DialogTitle,
} from "#app/components/ui/dialog";
import { Label } from "#app/components/ui/label";
import { restoreFocus } from "#app/newtab/focus";
import { useT } from "#app/newtab/i18n";
import { type DialogState, onDismiss, useUiStore } from "#app/newtab/state/ui-store";
import { useExclusive } from "#app/newtab/use-exclusive";

interface DialogProps {
  title: string;
  submitLabel?: string;
  danger?: boolean;
  /** Starts on Cancel even when the action is not destructive (e.g. opening many tabs). */
  initialFocus?: "cancel";
  cancelLabel?: string;
  onSubmit?: () => void | Promise<void>;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
}

/** Modal form shell on shadcn `Dialog` (docs/DESIGN_TOKENS.md → Dialogs). */
export function Dialog({
  title,
  submitLabel,
  danger,
  initialFocus,
  cancelLabel,
  onSubmit,
  onClose,
  children,
  testId,
}: DialogProps) {
  const t = useT();
  const formRef = useRef<HTMLFormElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const { busy, run } = useExclusive();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (onSubmit) void run(onSubmit);
  };

  /**
   * First text field (selected, ready to retype), otherwise the primary button. Danger
   * dialogs and dialogs with `initialFocus="cancel"` start on Cancel so a stray Enter
   * cannot confirm a destructive or large action.
   */
  const resolveInitialFocus = () => {
    if ((danger || initialFocus === "cancel") && cancelRef.current) return cancelRef.current;
    const form = formRef.current;
    const field = form?.querySelector<HTMLInputElement>(
      "input:not([type=file]):not([type=color]):not([hidden]):not([data-skip-autofocus])",
    );
    if (field) {
      queueMicrotask(() => field.select());
      return field;
    }
    return form?.querySelector<HTMLElement>("button[type=submit]") ?? true;
  };

  return (
    <DialogRoot open onOpenChange={onDismiss(onClose)}>
      <DialogContent
        initialFocus={resolveInitialFocus}
        data-testid={testId}
        className="sm:max-w-md"
      >
        <form ref={formRef} className="flex min-w-0 flex-col gap-4" onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="truncate">{title}</DialogTitle>
          </DialogHeader>
          {children}
          <DialogFooter>
            <Button ref={cancelRef} type="button" variant="outline" onClick={onClose}>
              {cancelLabel ?? t("dialog.cancel")}
            </Button>
            {onSubmit && (
              <Button type="submit" variant={danger ? "destructive" : "default"} disabled={busy}>
                {submitLabel ?? t("dialog.save")}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </DialogRoot>
  );
}

/**
 * Closes `dialog` (leaving any newer dialog alone) and restores focus to the element that opened
 * it when its backing bookmark or folder disappears externally.
 */
export function useCloseIfMissing(dialog: DialogState, missing: boolean): void {
  const closeDialogIf = useUiStore((s) => s.closeDialogIf);
  const opener = useRef(document.activeElement);
  useEffect(() => {
    if (!missing) return;
    closeDialogIf(dialog);
    restoreFocus(opener.current, '[data-testid="search-button"], [data-node-id]');
  }, [missing, dialog, closeDialogIf]);
}

/** Label + control + inline error; `children` receives the generated control id. */
export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string | null;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
