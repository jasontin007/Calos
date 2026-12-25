/**
 * Pure helpers for the Trends charts (UX Quick Wins #4): calorie
 * over-target judgement and the weight 7-day moving average.
 */

export const WEIGHT_MOVING_AVERAGE_WINDOW_DAYS = 7;
export const WEIGHT_MOVING_AVERAGE_MIN_POINTS = 3;

const MS_PER_DAY = 86_400_000;

/** Bars turn pink only above 110% of target, matching the streak/calendar 70%–110% compliance band. */
export const OVER_CALORIE_TARGET_RATIO = 1.1;

/**
 * A day is over target only when its calories strictly exceed 110%
 * of the target (100%–110% stays green, exactly 110% is not over),
 * unified with the streak/calendar 70%–110% compliance band.
 * Invalid targets or calorie values are never over.
 */
export function isOverCalorieTarget(
  calories: number,
  targetCalories: number
): boolean {
  if (
    !Number.isFinite(calories) ||
    !Number.isFinite(targetCalories) ||
    targetCalories <= 0
  ) {
    return false;
  }
  return calories > targetCalories * OVER_CALORIE_TARGET_RATIO;
}

export interface WeightPointInput {
  dateKey: string;
  value: number;
}

export interface WeightMovingAveragePoint {
  dateKey: string;
  value: number;
  /** Trailing-window average, or null when there are too few points. */
  average: number | null;
  /** Recorded days inside the trailing window (missing days excluded). */
  sampleCount: number;
}

function parseDateKeyUtcMs(dateKey: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const dt = new Date(utcMs);
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return utcMs;
}

/**
 * Trailing moving average over a calendar window (default 7 days,
 * including the point's own day). Only recorded days count: a missing
 * day is excluded from both the sum and the denominator, never
 * averaged in as 0 — the same unknown-is-not-zero rule used for
 * sugar/sodium. With fewer than `minPoints` recorded points overall
 * every average is null so the chart can hide the line and show a
 * hint instead. Input may be unsorted; a repeated dateKey keeps the
 * last value. Invalid dates/values are dropped.
 */
export function computeWeightMovingAverage(
  points: ReadonlyArray<WeightPointInput>,
  windowDays: number = WEIGHT_MOVING_AVERAGE_WINDOW_DAYS,
  minPoints: number = WEIGHT_MOVING_AVERAGE_MIN_POINTS
): WeightMovingAveragePoint[] {
  const byDateKey = new Map<
    string,
    { dateKey: string; value: number; utcMs: number }
  >();
  for (const point of points) {
    const utcMs = parseDateKeyUtcMs(point.dateKey);
    if (utcMs === null || !Number.isFinite(point.value) || point.value <= 0) {
      continue;
    }
    byDateKey.set(point.dateKey, {
      dateKey: point.dateKey,
      value: point.value,
      utcMs,
    });
  }

  const sorted = [...byDateKey.values()].sort((a, b) => a.utcMs - b.utcMs);
  const windowMs = Math.max(1, windowDays) * MS_PER_DAY;
  const enoughPoints = sorted.length >= minPoints;

  return sorted.map((point, idx) => {
    let sum = 0;
    let sampleCount = 0;
    for (let j = idx; j >= 0; j -= 1) {
      // Window is (date - windowDays, date]: the day exactly
      // windowDays earlier falls outside a trailing 7-day window.
      if (point.utcMs - sorted[j].utcMs >= windowMs) {
        break;
      }
      sum += sorted[j].value;
      sampleCount += 1;
    }
    return {
      dateKey: point.dateKey,
      value: point.value,
      average: enoughPoints && sampleCount > 0 ? sum / sampleCount : null,
      sampleCount,
    };
  });
}
