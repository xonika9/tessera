import { create } from "zustand";

export interface Toast {
  id: number;
  message: string;
  /** One button next to the message (e.g. Undo). */
  action?: { label: string; run: () => void };
  durationMs: number;
}

interface ToastState {
  toast: Toast | null;
  show(toast: { message: string; action?: Toast["action"]; durationMs?: number }): void;
  dismiss(): void;
}

/** Default time a toast stays up; long enough to notice a deletion and reach for Undo. */
export const TOAST_DURATION_MS = 8000;

let nextId = 1;

/** One toast at a time: a newer one replaces the older one. */
export const useToastStore = create<ToastState>((set) => ({
  toast: null,
  show: ({ message, action, durationMs }) =>
    set({
      toast: { id: nextId++, message, action, durationMs: durationMs ?? TOAST_DURATION_MS },
    }),
  dismiss: () => set((s) => (s.toast === null ? s : { toast: null })),
}));

export const showToast: ToastState["show"] = (toast) => useToastStore.getState().show(toast);
export const dismissToast = () => useToastStore.getState().dismiss();
