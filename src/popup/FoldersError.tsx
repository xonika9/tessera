import { cn } from "cn";
import { Button } from "#app/components/ui/button";
import { useT } from "#app/newtab/i18n";

export type FoldersStatus = "loading" | "ready" | "error";

export function FoldersError({ onRetry, className }: { onRetry: () => void; className?: string }) {
  const t = useT();
  return (
    <div className={cn("flex items-center justify-between gap-2", className)}>
      <p className="text-destructive text-sm" role="alert">
        {t("popup.foldersError")}
      </p>
      <Button type="button" size="sm" variant="outline" onClick={onRetry}>
        {t("popup.retry")}
      </Button>
    </div>
  );
}
