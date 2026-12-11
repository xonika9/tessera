import { type FormEvent, type ReactNode, useEffect, useId, useRef } from "react";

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

/** Modal shell from docs/DESIGN_TOKENS.md → Dialogs (white, 6px radius, 7px accent stripe). */
export function Dialog({
  title,
  submitLabel = "Save",
  danger,
  hideSubmit,
  cancelLabel = "Cancel",
  onSubmit,
  onClose,
  children,
  testId,
}: DialogProps) {
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const form = formRef.current;
    const first = form?.querySelector<HTMLElement>("input:not([type=file]), button[type=submit]");
    (first ?? form)?.focus();
    if (first instanceof HTMLInputElement) first.select();
  }, []);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit?.();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click closes the modal; keyboard users close it with Escape on the dialog.
    <div
      className="dialog-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <form
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
        ref={formRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
        onSubmit={handleSubmit}
      >
        <h2 id={titleId} className="dialog-title">
          {title}
        </h2>
        <div className="dialog-body">{children}</div>
        <div className="dialog-actions">
          <button type="button" className="dialog-button" onClick={onClose}>
            {cancelLabel}
          </button>
          {!hideSubmit && (
            <button
              type="submit"
              className={`dialog-button dialog-button--primary${danger ? " dialog-button--danger" : ""}`}
            >
              {submitLabel}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is passed in as children.
    <label className="dialog-field">
      <span className="dialog-label">{label}</span>
      {children}
      {error && <span className="dialog-error">{error}</span>}
    </label>
  );
}
