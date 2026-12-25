/**
 * Soft-delete undo window for meal deletion (UX Quick Wins #3).
 *
 * Deleting a meal only stamps `meals.deleted_at`; every read query
 * filters those rows out, so the meal (and its thumbnail file, which
 * is untouched) can be restored exactly during the undo window.
 * Once the window expires the row is hard-deleted and the thumbnail
 * removed.
 *
 * App restart during the window: the row stays hidden. On startup
 * the today screen purges rows whose window already expired
 * (deletion stands, thumbnail cleaned up then) and schedules a purge
 * for any row still inside its window. There is no undo UI after a
 * restart — the window is time-based, not session-based.
 */
export const UNDO_DELETE_WINDOW_MS = 5000;

/** Cutoff timestamp: rows soft-deleted at or before this are expired. */
export function softDeleteCutoffIso(now: Date): string {
  return new Date(now.getTime() - UNDO_DELETE_WINDOW_MS).toISOString();
}

export function isSoftDeleteExpired(
  deletedAtIso: string,
  now: Date
): boolean {
  const deletedAt = Date.parse(deletedAtIso);
  if (Number.isNaN(deletedAt)) {
    // A corrupt stamp must not keep a deleted meal hidden forever.
    return true;
  }
  return now.getTime() - deletedAt >= UNDO_DELETE_WINDOW_MS;
}

/** Milliseconds left in the undo window (0 when already expired). */
export function softDeleteRemainingMs(
  deletedAtIso: string,
  now: Date
): number {
  const deletedAt = Date.parse(deletedAtIso);
  if (Number.isNaN(deletedAt)) {
    return 0;
  }
  return Math.max(0, deletedAt + UNDO_DELETE_WINDOW_MS - now.getTime());
}
