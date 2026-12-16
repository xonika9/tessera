import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "#app/components/ui/button";
import { useT } from "#app/newtab/i18n";
import { type Toast, useToastStore } from "#app/newtab/state/toast-store";

/**
 * The single toast ("Deleted: … · Undo"). The live region stays mounted so screen readers
 * announce a message when it appears; colors come from the shadcn tokens, so it follows the
 * active theme. Sits above the dock so it does not cover dock icons.
 */
export function Toaster() {
  const toast = useToastStore((s) => s.toast);
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-0 z-[70] flex justify-center px-4"
      style={{ bottom: "calc(var(--dock-height, 0px) + 1rem)" }}
    >
      {toast && <ToastView key={toast.id} toast={toast} />}
    </div>
  );
}

/** Dismisses itself after `durationMs`; the timer pauses while the pointer or focus is on it. */
function ToastView({ toast }: { toast: Toast }) {
  const dismiss = useToastStore((s) => s.dismiss);
  const t = useT();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(dismiss, toast.durationMs);
    return () => window.clearTimeout(timer);
  }, [paused, toast.durationMs, dismiss]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hover and focus only pause the timer.
    <div
      data-testid="toast"
      className="pointer-events-auto flex max-w-[min(32rem,100%)] items-center gap-2 rounded-xl bg-popover py-1.5 pr-1.5 pl-4 text-popover-foreground text-sm shadow-lg ring-1 ring-foreground/10 duration-150 animate-in fade-in-0 slide-in-from-bottom-2"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setFocused(false);
        }
      }}
    >
      <span className="min-w-0 truncate" data-testid="toast-message">
        {toast.message}
      </span>
      {toast.action && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid="toast-action"
          onClick={() => {
            dismiss();
            toast.action?.run();
          }}
        >
          {toast.action.label}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t("toast.dismiss")}
        onClick={dismiss}
      >
        <X aria-hidden />
      </Button>
    </div>
  );
}
