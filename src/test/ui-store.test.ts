import { describe, expect, it, vi } from "vitest";
import { useToastStore } from "#app/newtab/state/toast-store";
import { type DialogState, hasOverlay, useUiStore } from "#app/newtab/state/ui-store";
import { getPlatform } from "#app/platform/index";

describe("closeDialogIf", () => {
  it("closes only the exact dialog instance it was given", () => {
    const first: DialogState = { kind: "icon", id: "a" };
    useUiStore.getState().openDialog(first);
    const replacement: DialogState = { kind: "icon", id: "a" };
    useUiStore.getState().openDialog(replacement);

    useUiStore.getState().closeDialogIf(first);
    expect(useUiStore.getState().dialog).toBe(replacement);
    expect(hasOverlay()).toBe(true);

    useUiStore.getState().closeDialogIf(replacement);
    expect(useUiStore.getState().dialog).toBeNull();
    expect(hasOverlay()).toBe(false);
  });
});

describe("setSearchQuery", () => {
  it("updates the buffered query only while search is open", () => {
    const ui = useUiStore.getState();
    ui.setSearchQuery("ignored");
    expect(useUiStore.getState().search.query).toBe("");

    ui.openSearch("к", "end");
    ui.setSearchQuery("кот");
    expect(useUiStore.getState().search).toMatchObject({ open: true, query: "кот", caret: "end" });

    ui.closeSearch();
    expect(useUiStore.getState().search).toEqual({ open: false, query: "", caret: "select" });
  });
});

describe("openSettings", () => {
  it("shows a notice when the settings window cannot be opened", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(getPlatform().tabs, "openSettings").mockRejectedValue(new Error("no window"));
    useUiStore.getState().openSettings();
    await vi.waitFor(() =>
      expect(useToastStore.getState().toast?.message).toBe(
        "Couldn't open Settings. Please try again.",
      ),
    );
    expect(warn).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });
});
