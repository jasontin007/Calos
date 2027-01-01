import { create } from 'zustand';

export type ToastTone = 'default' | 'success' | 'warning';

export interface ToastMessage {
  id: number;
  key?: string;
  message: string;
  tone: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  durationMs: number;
}

export interface ShowToastOptions {
  key?: string;
  message: string;
  tone?: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
  shouldDisplay?: () => boolean;
}

interface ToastState {
  toast: ToastMessage | null;
  actionToasts: ToastMessage[];
  showToast: (options: ShowToastOptions) => void;
  dismissToast: (id?: number) => void;
  dismissToastByKey: (key: string) => void;
}

let nextToastId = 1;
const actionTimers = new Map<number, ReturnType<typeof setTimeout>>();
let transientTimer: ReturnType<typeof setTimeout> | null = null;
let transientToast: ToastMessage | null = null;
let queuedTransientToast: ShowToastOptions | null = null;

function clearTransientTimer(): void {
  if (transientTimer !== null) {
    clearTimeout(transientTimer);
    transientTimer = null;
  }
}

function clearActionTimer(id: number): void {
  const timer = actionTimers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    actionTimers.delete(id);
  }
}

function clearAllActionTimers(): void {
  for (const timer of actionTimers.values()) {
    clearTimeout(timer);
  }
  actionTimers.clear();
}

function makeToastMessage(options: ShowToastOptions): ToastMessage {
  const id = nextToastId;
  nextToastId += 1;
  return {
    id,
    key: options.key,
    message: options.message,
    tone: options.tone ?? 'default',
    actionLabel: options.actionLabel,
    onAction: options.onAction,
    durationMs: options.durationMs ?? 2400,
  };
}

function computeActiveToast(
  actionToasts: ToastMessage[],
  currentTransient: ToastMessage | null
): ToastMessage | null {
  if (currentTransient) {
    if (actionToasts.length === 0 || currentTransient.tone === 'warning') {
      return currentTransient;
    }
  }
  if (actionToasts.length > 0) {
    return actionToasts[actionToasts.length - 1] ?? null;
  }
  return currentTransient;
}

/** Global store powering the floating frosted-glass Toast host. */
export const useToastStore = create<ToastState>((set, get) => {
  const tryActivateQueued = (): boolean => {
    if (!queuedTransientToast) {
      return false;
    }
    const next = queuedTransientToast;
    queuedTransientToast = null;
    if (next.shouldDisplay && !next.shouldDisplay()) {
      return false;
    }
    activateTransient(next);
    return true;
  };

  const activateTransient = (options: ShowToastOptions) => {
    clearTransientTimer();
    const item = makeToastMessage(options);
    transientToast = item;
    const { actionToasts } = get();
    set({ toast: computeActiveToast(actionToasts, transientToast) });

    transientTimer = setTimeout(() => {
      transientTimer = null;
      if (transientToast?.id !== item.id) {
        return;
      }
      transientToast = null;
      const latestActions = get().actionToasts;
      if (latestActions.length === 0 && tryActivateQueued()) {
        return;
      }
      set({ toast: computeActiveToast(latestActions, null) });
    }, item.durationMs);
  };

  const removeActionById = (id: number): ToastMessage[] => {
    clearActionTimer(id);
    return get().actionToasts.filter((entry) => entry.id !== id);
  };

  const flushOrSetState = (nextActions: ToastMessage[], flushQueued: boolean) => {
    if (nextActions.length === 0) {
      if (!flushQueued) {
        queuedTransientToast = null;
      } else if (!transientToast && queuedTransientToast) {
        set({ actionToasts: [] });
        if (tryActivateQueued()) {
          return;
        }
      }
    }
    set({
      actionToasts: nextActions,
      toast: computeActiveToast(nextActions, transientToast),
    });
  };

  return {
    toast: null,
    actionToasts: [],

    showToast: (options) => {
      const incomingTone = options.tone ?? 'default';

      if (options.onAction) {
        const item = makeToastMessage(options);
        let nextActions = [...get().actionToasts];
        if (options.key !== undefined) {
          const existing = nextActions.find(
            (entry) => entry.key === options.key
          );
          if (existing) {
            clearActionTimer(existing.id);
            nextActions = nextActions.filter(
              (entry) => entry.id !== existing.id
            );
          }
          if (transientToast?.key === options.key) {
            clearTransientTimer();
            transientToast = null;
          }
        }
        nextActions.push(item);

        if (transientToast && transientToast.tone !== 'warning') {
          clearTransientTimer();
          transientToast = null;
        }

        const timer = setTimeout(() => {
          actionTimers.delete(item.id);
          const stillPresent = get().actionToasts.some(
            (entry) => entry.id === item.id
          );
          if (!stillPresent) {
            return;
          }
          flushOrSetState(
            get().actionToasts.filter((entry) => entry.id !== item.id),
            true
          );
        }, item.durationMs);
        actionTimers.set(item.id, timer);

        set({
          actionToasts: nextActions,
          toast: nextActions[nextActions.length - 1] ?? null,
        });
        return;
      }

      const currentActions = get().actionToasts;
      if (currentActions.length > 0 && incomingTone !== 'warning') {
        queuedTransientToast = options;
        return;
      }
      if (currentActions.length > 0 && incomingTone === 'warning') {
        activateTransient(options);
        return;
      }
      queuedTransientToast = null;
      activateTransient(options);
    },

    dismissToast: (id) => {
      if (id === undefined) {
        clearAllActionTimers();
        clearTransientTimer();
        transientToast = null;
        queuedTransientToast = null;
        if (get().toast === null && get().actionToasts.length === 0) {
          return;
        }
        set({ toast: null, actionToasts: [] });
        return;
      }

      if (get().actionToasts.some((entry) => entry.id === id)) {
        flushOrSetState(removeActionById(id), false);
        return;
      }

      if (transientToast?.id === id) {
        clearTransientTimer();
        transientToast = null;
        flushOrSetState(get().actionToasts, false);
      }
    },

    dismissToastByKey: (key) => {
      const matchingActionIds = get()
        .actionToasts.filter((entry) => entry.key === key)
        .map((entry) => entry.id);
      let nextActions = get().actionToasts;
      if (matchingActionIds.length > 0) {
        for (const id of matchingActionIds) {
          clearActionTimer(id);
        }
        const matchSet = new Set(matchingActionIds);
        nextActions = nextActions.filter((entry) => !matchSet.has(entry.id));
      }
      let clearedTransient = false;
      if (transientToast?.key === key) {
        clearTransientTimer();
        transientToast = null;
        clearedTransient = true;
      }
      if (queuedTransientToast?.key === key) {
        queuedTransientToast = null;
      }
      if (
        matchingActionIds.length > 0 ||
        clearedTransient ||
        get().toast?.key === key
      ) {
        flushOrSetState(nextActions, false);
      }
    },
  };
});
