import { type FormEvent, type ReactNode, useId, useRef } from "react";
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
import { claimEscape } from "#app/newtab/interaction";

interface DialogProps {
  title: string;
  submitLabel?: string;
  danger?: boolean;
  /** Hide the primary button (e.g. the icon dialog applies changes immediately). */
  hideSubmit?: boolean;
  cancelLabel?: string;
  onSubmit?: () => void;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
}

/** Modal form shell on shadcn `Dialog` (docs/DESIGN_TOKENS.md → Dialogs). */
export function Dialog({
  title,
  submitLabel,
  danger,
  hideSubmit,
  cancelLabel,
  onSubmit,
  onClose,
  children,
  testId,
}: DialogProps) {
  const t = useT();
  const formRef = useRef<HTMLFormElement>(null);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit?.();
  };

  /** First text field (selected, ready to retype), otherwise the primary button. */
  const initialFocus = () => {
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
        initialFocus={initialFocus}
        data-testid={testId}
        className="sm:max-w-md"
        onContextMenu={(event) => event.preventDefault()}
      >
        <form ref={formRef} className="flex flex-col gap-4" onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="truncate">{title}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4">{children}</div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {cancelLabel ?? t("dialog.cancel")}
            </Button>
            {!hideSubmit && (
              <Button type="submit" variant={danger ? "destructive" : "default"}>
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
