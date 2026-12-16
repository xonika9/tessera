import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import { Button } from "#app/components/ui/button";
import {
  DialogContent,
  DialogFooter,
  DialogHeader,
  Dialog as DialogRoot,
  DialogTitle,
} from "#app/components/ui/dialog";
import { Label } from "#app/components/ui/label";
import { useT } from "#app/newtab/i18n";
import { claimEscape } from "#app/newtab/state/ui-store";

interface DialogProps {
  title: string;
  submitLabel?: string;
  danger?: boolean;
  /** Starts on Cancel even when the action is not destructive (e.g. opening many tabs). */
  initialFocus?: "cancel";
  cancelLabel?: string;
  /** Without it there is no primary button (e.g. the icon dialog applies changes immediately). */
  /** May be async: further submits are ignored until it settles (no double-create). */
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
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!onSubmit || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await onSubmit();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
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
    <DialogRoot
      open
      onOpenChange={(open, details) => {
        if (open) return;
        claimEscape(details);
        onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={resolveInitialFocus}
        data-testid={testId}
        className="sm:max-w-md"
        onContextMenu={(event) => event.preventDefault()}
      >
        <form
          ref={formRef}
          className="flex flex-col gap-4"
          onSubmit={(event) => void handleSubmit(event)}
        >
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
