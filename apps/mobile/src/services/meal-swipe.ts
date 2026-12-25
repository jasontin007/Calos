/**
 * Swipe-to-reveal actions on today's meal cards (UX Quick Wins #3).
 *
 * Pure geometry/decision helpers so the gesture behaviour is unit
 * testable without a device. The card itself wires these into a
 * gesture-handler Pan (already a dependency — no new packages).
 */

/** Width of each revealed action button (copy / delete). */
export const SWIPE_ACTION_WIDTH = 72;
/** Total reveal width: copy + delete. */
export const SWIPE_OPEN_WIDTH = SWIPE_ACTION_WIDTH * 2;
/**
 * Horizontal travel (px) before the pan activates. Together with the
 * vertical fail offset in the card, this splits horizontal swipes
 * from vertical list scrolling.
 */
export const SWIPE_ACTIVE_OFFSET_X = 14;
export const SWIPE_FAIL_OFFSET_Y = 12;

/** Clamp card translation: never right of rest, never past fully open. */
export function clampSwipeX(
  x: number,
  openWidth: number = SWIPE_OPEN_WIDTH
): number {
  'worklet';
  if (!Number.isFinite(x)) {
    return 0;
  }
  return Math.max(-openWidth, Math.min(0, x));
}

/**
 * Decide open/closed when the finger lifts. A fast flick wins over
 * position; otherwise the card opens once dragged past halfway.
 */
export function resolveSwipeOpen(
  translateX: number,
  velocityX: number,
  openWidth: number = SWIPE_OPEN_WIDTH
): boolean {
  'worklet';
  if (velocityX < -500) {
    return true;
  }
  if (velocityX > 500) {
    return false;
  }
  return translateX < -openWidth / 2;
}
