import { create } from 'zustand';

export type ToastTone = 'default' | 'success' | 'warning';

export interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  durationMs: number;
}

export interface ShowToastOptions {
  message: string;
  tone?: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface ToastState {
  toast: ToastMessage | null;
  showToast: (options: ShowToastOptions) => void;
  dismissToast: (id?: number) => void;
}

let nextToastId = 1;
let dismissTimer: ReturnType<typeof setTimeout> | null = null;

function clearPendingTimer(): void {
  if (dismissTimer !== null) {
    clearTimeout(dismissTimer);
    dismissTimer = null;
  }
}

/** Global store powering the floating frosted-glass Toast host. */
export const useToastStore = create<ToastState>((set, get) => ({
  toast: null,

  showToast: ({
    message,
    tone = 'default',
    actionLabel,
    onAction,
    durationMs = 2400,
  }) => {
    clearPendingTimer();
    const id = nextToastId;
    nextToastId += 1;

    set({
      toast: {
        id,
        message,
        tone,
        actionLabel,
        onAction,
        durationMs,
      },
    });

    dismissTimer = setTimeout(() => {
      if (get().toast?.id === id) {
        set({ toast: null });
      }
      dismissTimer = null;
    }, durationMs);
  },

  dismissToast: (id) => {
    const current = get().toast;
    if (!current) {
      return;
    }
    if (id !== undefined && current.id !== id) {
      return;
    }
    clearPendingTimer();
    set({ toast: null });
  },
}));
