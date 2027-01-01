import { create } from 'zustand';
import type { Meal } from '@calos/shared';
import type { DbClient } from '../db/client';
import {
  getSoftDeletedMeals,
  purgeSoftDeletedMeals,
  restoreMeal,
  softDeleteMeal,
} from '../db/repositories/mealsRepo';
import { hapticSuccess, hapticWarning } from '../services/haptics';
import { deleteThumbnail } from '../services/image-service';
import {
  UNDO_DELETE_WINDOW_MS,
  softDeleteCutoffIso,
  softDeleteRemainingMs,
} from '../services/soft-delete';
import { useToastStore } from './useToastStore';

function deleteToastKey(mealId: string): string {
  return `meal-delete:${mealId}`;
}

interface PendingDeleteEntry {
  meal: Meal;
  db: DbClient;
  timer: ReturnType<typeof setTimeout>;
  restoredMessage: string;
  restoreFailedMessage: string;
  retryLabel?: string;
  bumpDataVersion: () => void;
  onAfterRestore?: (meal: Meal) => void;
  expiresAtMs: number;
}

const inFlightDeletes = new Map<string, Meal>();
const pendingDeletes = new Map<string, PendingDeleteEntry>();
const restoringDeletes = new Set<string>();
const committingDeletes = new Set<string>();
let sweepTimer: ReturnType<typeof setTimeout> | null = null;

function clearSweepTimer(): void {
  if (sweepTimer !== null) {
    clearTimeout(sweepTimer);
    sweepTimer = null;
  }
}

function getProtectedDeleteIds(exceptMealId?: string): Set<string> {
  const ids = new Set<string>([
    ...inFlightDeletes.keys(),
    ...pendingDeletes.keys(),
    ...restoringDeletes,
    ...committingDeletes,
  ]);
  if (exceptMealId !== undefined) {
    ids.delete(exceptMealId);
  }
  return ids;
}

export interface ScheduleSoftDeleteParams {
  db: DbClient;
  meal: Meal;
  deletedMessage?: string;
  restoredMessage?: string;
  failedMessage: string;
  restoreFailedMessage?: string;
  undoLabel?: string;
  retryLabel?: string;
  silent?: boolean;
  bumpDataVersion: () => void;
  onAfterSoftDelete?: () => void;
  onAfterRestore?: (meal: Meal) => void;
  onRollback?: () => void;
}

export interface UndoSoftDeleteParams {
  db: DbClient;
  mealId: string;
  restoredMessage: string;
  bumpDataVersion: () => void;
  onAfterRestore?: (meal: Meal) => void;
}

export interface SweepExpiredParams {
  db: DbClient;
  bumpDataVersion: () => void;
}

interface MealDeleteState {
  inFlightDeleteMap: Record<string, Meal>;
  pendingDeleteMap: Record<string, Meal>;
  scheduleSoftDelete: (params: ScheduleSoftDeleteParams) => void;
  undoSoftDelete: (params: UndoSoftDeleteParams) => Promise<void>;
  sweepExpiredSoftDeletes: (params: SweepExpiredParams) => Promise<void>;
  isPendingOrCommitting: (mealId: string) => boolean;
  getHiddenMealIds: () => Set<string>;
}

function removeFromMap(
  set: (fn: (s: MealDeleteState) => Partial<MealDeleteState>) => void,
  field: 'inFlightDeleteMap' | 'pendingDeleteMap',
  ids: string[]
): void {
  if (ids.length === 0) {
    return;
  }
  set((state) => {
    let changed = false;
    const next = { ...state[field] };
    for (const id of ids) {
      if (id in next) {
        delete next[id];
        changed = true;
      }
    }
    return changed ? { [field]: next } : {};
  });
}

function armPurgeTimer(
  mealId: string,
  entry: PendingDeleteEntry,
  set: (fn: (s: MealDeleteState) => Partial<MealDeleteState>) => void
): ReturnType<typeof setTimeout> {
  const delayMs = Math.max(0, entry.expiresAtMs - Date.now()) + 50;
  return setTimeout(() => {
    const current = pendingDeletes.get(mealId);
    if (!current || current !== entry) {
      return;
    }
    const remainingMs = current.expiresAtMs - Date.now();
    if (remainingMs > 0) {
      current.timer = armPurgeTimer(mealId, current, set);
      return;
    }
    pendingDeletes.delete(mealId);
    committingDeletes.add(mealId);
    void (async () => {
      try {
        const purged = await purgeSoftDeletedMeals(
          current.db,
          softDeleteCutoffIso(new Date()),
          getProtectedDeleteIds(mealId)
        );
        for (const ref of purged) {
          await deleteThumbnail(ref.photoLocalUri);
        }
      } catch {
        // Stays hidden in SQLite; retried on next sweep.
      } finally {
        committingDeletes.delete(mealId);
        removeFromMap(set, 'pendingDeleteMap', [mealId]);
        current.bumpDataVersion();
      }
    })();
  }, delayMs);
}

export const useMealDeleteStore = create<MealDeleteState>((set, get) => ({
  inFlightDeleteMap: {},
  pendingDeleteMap: {},

  isPendingOrCommitting: (mealId) =>
    inFlightDeletes.has(mealId) ||
    pendingDeletes.has(mealId) ||
    committingDeletes.has(mealId),

  getHiddenMealIds: () =>
    new Set<string>([
      ...inFlightDeletes.keys(),
      ...pendingDeletes.keys(),
      ...committingDeletes,
    ]),

  undoSoftDelete: async ({
    db,
    mealId,
    restoredMessage,
    bumpDataVersion,
    onAfterRestore,
  }) => {
    if (restoringDeletes.has(mealId)) {
      return;
    }
    const pending = pendingDeletes.get(mealId);
    if (!pending) {
      return;
    }
    clearTimeout(pending.timer);
    restoringDeletes.add(mealId);

    let restored = false;
    let restoreThrew = false;
    try {
      restored = await restoreMeal(db, mealId);
    } catch {
      restored = false;
      restoreThrew = true;
    } finally {
      restoringDeletes.delete(mealId);
    }

    if (restored) {
      pendingDeletes.delete(mealId);
      removeFromMap(set, 'pendingDeleteMap', [mealId]);
      useToastStore.getState().dismissToastByKey(deleteToastKey(mealId));
      hapticSuccess();
      useToastStore.getState().showToast({
        message: restoredMessage,
        tone: 'success',
        durationMs: 1800,
      });
      onAfterRestore?.(pending.meal);
      bumpDataVersion();
      return;
    }

    let stillSoftDeleted = restoreThrew;
    if (!restoreThrew) {
      try {
        const remaining = await getSoftDeletedMeals(db);
        stillSoftDeleted = remaining.some((ref) => ref.id === mealId);
      } catch {
        stillSoftDeleted = true;
      }
    }

    hapticWarning();
    if (stillSoftDeleted) {
      pending.expiresAtMs = Date.now() + UNDO_DELETE_WINDOW_MS;
      pending.timer = armPurgeTimer(mealId, pending, set);
      useToastStore.getState().showToast({
        key: deleteToastKey(mealId),
        message: pending.restoreFailedMessage,
        tone: 'warning',
        actionLabel: pending.retryLabel,
        durationMs: UNDO_DELETE_WINDOW_MS,
        onAction: pending.retryLabel
          ? () => {
              void get().undoSoftDelete({
                db,
                mealId,
                restoredMessage: pending.restoredMessage,
                bumpDataVersion: pending.bumpDataVersion,
                onAfterRestore: pending.onAfterRestore,
              });
            }
          : undefined,
      });
      return;
    }

    pendingDeletes.delete(mealId);
    removeFromMap(set, 'pendingDeleteMap', [mealId]);
    useToastStore.getState().dismissToastByKey(deleteToastKey(mealId));
    useToastStore.getState().showToast({
      message: pending.restoreFailedMessage,
      tone: 'warning',
      durationMs: 2600,
    });
    bumpDataVersion();
  },

  scheduleSoftDelete: ({
    db,
    meal,
    deletedMessage,
    restoredMessage,
    failedMessage,
    restoreFailedMessage,
    undoLabel,
    retryLabel,
    silent = false,
    bumpDataVersion,
    onAfterSoftDelete,
    onAfterRestore,
    onRollback,
  }) => {
    if (
      inFlightDeletes.has(meal.id) ||
      pendingDeletes.has(meal.id) ||
      committingDeletes.has(meal.id)
    ) {
      return;
    }

    inFlightDeletes.set(meal.id, meal);
    set((state) => ({
      inFlightDeleteMap: { ...state.inFlightDeleteMap, [meal.id]: meal },
    }));
    hapticWarning();

    void softDeleteMeal(db, meal.id).then(
      (ok) => {
        inFlightDeletes.delete(meal.id);
        removeFromMap(set, 'inFlightDeleteMap', [meal.id]);

        if (!ok) {
          bumpDataVersion();
          return;
        }

        const entry: PendingDeleteEntry = {
          meal,
          db,
          timer: undefined as unknown as ReturnType<typeof setTimeout>,
          restoredMessage: restoredMessage ?? '',
          restoreFailedMessage: restoreFailedMessage ?? failedMessage,
          retryLabel: retryLabel ?? undoLabel,
          bumpDataVersion,
          onAfterRestore,
          expiresAtMs: Date.now() + UNDO_DELETE_WINDOW_MS,
        };
        entry.timer = armPurgeTimer(meal.id, entry, set);
        pendingDeletes.set(meal.id, entry);
        set((state) => ({
          pendingDeleteMap: { ...state.pendingDeleteMap, [meal.id]: meal },
        }));

        if (!silent && deletedMessage && restoredMessage && undoLabel) {
          useToastStore.getState().showToast({
            key: deleteToastKey(meal.id),
            message: deletedMessage,
            tone: 'warning',
            actionLabel: undoLabel,
            durationMs: UNDO_DELETE_WINDOW_MS,
            onAction: () => {
              void get().undoSoftDelete({
                db,
                mealId: meal.id,
                restoredMessage,
                bumpDataVersion,
                onAfterRestore,
              });
            },
          });
        }

        bumpDataVersion();
        onAfterSoftDelete?.();
      },
      () => {
        inFlightDeletes.delete(meal.id);
        removeFromMap(set, 'inFlightDeleteMap', [meal.id]);
        onRollback?.();
        bumpDataVersion();
        useToastStore.getState().showToast({
          message: failedMessage,
          tone: 'warning',
          durationMs: 2600,
        });
      }
    );
  },

  sweepExpiredSoftDeletes: async ({ db, bumpDataVersion }) => {
    clearSweepTimer();
    try {
      const protectedIds = getProtectedDeleteIds();
      const purged = await purgeSoftDeletedMeals(
        db,
        softDeleteCutoffIso(new Date()),
        protectedIds
      );
      const purgedIds: string[] = [];
      for (const ref of purged) {
        purgedIds.push(ref.id);
        await deleteThumbnail(ref.photoLocalUri);
        const pending = pendingDeletes.get(ref.id);
        if (pending) {
          clearTimeout(pending.timer);
          pendingDeletes.delete(ref.id);
        }
      }
      if (purgedIds.length > 0) {
        removeFromMap(set, 'pendingDeleteMap', purgedIds);
        bumpDataVersion();
      }
      const remaining = await getSoftDeletedMeals(db);
      const activeProtectedIds = getProtectedDeleteIds();
      const nextRemainingMs = remaining
        .filter((ref) => !activeProtectedIds.has(ref.id))
        .map((ref) => softDeleteRemainingMs(ref.deletedAt, new Date()))
        .filter((ms) => ms > 0)
        .sort((a, b) => a - b)[0];
      if (nextRemainingMs !== undefined) {
        sweepTimer = setTimeout(() => {
          sweepTimer = null;
          void get().sweepExpiredSoftDeletes({ db, bumpDataVersion });
        }, nextRemainingMs + 50);
      }
    } catch {
      // A failed sweep retries on next focus; rows stay hidden.
    }
  },
}));

export function resetMealDeleteStore(): void {
  clearSweepTimer();
  inFlightDeletes.clear();
  for (const entry of pendingDeletes.values()) {
    clearTimeout(entry.timer);
  }
  pendingDeletes.clear();
  restoringDeletes.clear();
  committingDeletes.clear();
  useMealDeleteStore.setState({ inFlightDeleteMap: {}, pendingDeleteMap: {} });
}
