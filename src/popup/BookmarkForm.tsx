import type { FormEvent } from "react";
import { Button } from "#app/components/ui/button";
import { Input } from "#app/components/ui/input";
import { Label } from "#app/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#app/components/ui/select";
import { useT } from "#app/newtab/i18n";
import { FoldersError, type FoldersStatus } from "#app/popup/FoldersError";
import type { FolderOption } from "#app/shared/tree";

export function BookmarkForm({
  title,
  onTitleChange,
  folders,
  folderId,
  foldersStatus,
  onFolderChange,
  error,
  saving,
  folderExists,
  onSubmit,
  onCancel,
  onRetryFolders,
}: {
  title: string;
  onTitleChange: (value: string) => void;
  folders: FolderOption[];
  folderId: string;
  foldersStatus: FoldersStatus;
  onFolderChange: (value: string) => void;
  error: string | null;
  saving: boolean;
  folderExists: boolean;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
  onRetryFolders: () => void;
}) {
  const t = useT();
  return (
    <form
      className="flex w-[280px] flex-col gap-3 p-3"
      onSubmit={onSubmit}
      data-testid="popup-form"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="popup-title">{t("popup.name")}</Label>
        <Input
          id="popup-title"
          autoFocus
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="popup-folder">{t("popup.folder")}</Label>
        <Select
          items={folders.map((f) => ({ value: f.id, label: f.title }))}
          value={folderId}
          disabled={foldersStatus !== "ready"}
          onValueChange={(next) => {
            if (next !== null) onFolderChange(next);
          }}
        >
          <SelectTrigger id="popup-folder" className="w-full" data-testid="popup-folder">
            <SelectValue />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            <SelectGroup>
              {folders.map((f) => (
                <SelectItem
                  key={f.id}
                  value={f.id}
                  data-folder-id={f.id}
                  style={{ paddingLeft: `${6 + f.depth * 12}px` }}
                >
                  {f.title}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {foldersStatus === "error" && <FoldersError onRetry={onRetryFolders} />}
      </div>
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("popup.cancel")}
        </Button>
        <Button type="submit" disabled={saving || !folderId || !folderExists}>
          {t("popup.save")}
        </Button>
      </div>
    </form>
  );
}
