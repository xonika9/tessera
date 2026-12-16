import { describe, expect, it } from "vitest";
import { type DialogState, hasOverlay, useUiStore } from "#app/newtab/state/ui-store";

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
