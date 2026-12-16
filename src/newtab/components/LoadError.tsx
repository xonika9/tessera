import { cn } from "cn";
import { Button } from "#app/components/ui/button";
import { useT } from "#app/newtab/i18n";

/** Localized startup read failure with an explicit retry action. */
export function LoadError({ onRetry, className }: { onRetry: () => void; className?: string }) {
  const t = useT();
  return (
    <div
      className={cn("flex flex-col items-center justify-center gap-3 p-6 text-center", className)}
      data-testid="load-error"
    >
      <p className="m-0 font-medium text-sm" role="alert">
        {t("app.loadError")}
      </p>
      <Button type="button" variant="outline" onClick={onRetry} data-testid="load-retry">
        {t("app.retry")}
      </Button>
    </div>
  );
}
