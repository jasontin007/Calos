/**
 * Portion multiplier slider (replaces the 0.5/1/1.5 chips).
 * Range 0.25x–3x in 0.05 steps; common values get a light magnet snap,
 * mirroring the nutrition-label portion slider feel.
 */
export const PORTION_SLIDER_MIN = 0.25;
export const PORTION_SLIDER_MAX = 3;
export const PORTION_SLIDER_STEP = 0.05;
export const PORTION_SLIDER_SNAP_POINTS = [0.5, 1, 1.5, 2] as const;
/** Within this distance of a snap point, the value sticks to it. */
export const PORTION_SLIDER_SNAP_RADIUS = 0.06;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Clamp any stored multiplier into the slider range for display. */
export function clampPortionMultiplier(multiplier: number): number {
  if (!Number.isFinite(multiplier) || multiplier <= 0) {
    return 1;
  }
  return Math.min(
    PORTION_SLIDER_MAX,
    Math.max(PORTION_SLIDER_MIN, round2(multiplier))
  );
}

/**
 * Snap a raw slider value to the step grid, then apply the light magnet
 * toward common portions (0.5/1/1.5/2). Always within [min, max].
 */
export function snapPortionMultiplier(raw: number): number {
  if (!Number.isFinite(raw)) {
    return 1;
  }
  const stepped = round2(
    Math.round(raw / PORTION_SLIDER_STEP) * PORTION_SLIDER_STEP
  );
  for (const point of PORTION_SLIDER_SNAP_POINTS) {
    if (Math.abs(stepped - point) <= PORTION_SLIDER_SNAP_RADIUS) {
      return point;
    }
  }
  return Math.min(PORTION_SLIDER_MAX, Math.max(PORTION_SLIDER_MIN, stepped));
}

/** "1.25x" / "1x" / "0.5x" readout without trailing zeros. */
export function formatMultiplier(multiplier: number): string {
  const safe = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  return `${round2(safe)}x`;
}
