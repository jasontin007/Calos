import { describe, expect, it } from 'vitest';
import { calculateStreak, isCompliantDay } from '../nutrition/streak.js';

describe('streak calculations', () => {
  it('validates compliant days strictly in [0.70, 1.10] with mealCount >= 1', () => {
    const target = 2000;
    expect(isCompliantDay({ totalCalories: 1400, mealCount: 1 }, target)).toBe(true); // 70%
    expect(isCompliantDay({ totalCalories: 2200, mealCount: 3 }, target)).toBe(true); // 110%
    expect(isCompliantDay({ totalCalories: 1399.9, mealCount: 2 }, target)).toBe(false);
    expect(isCompliantDay({ totalCalories: 2200.1, mealCount: 2 }, target)).toBe(false);
    expect(isCompliantDay({ totalCalories: 1800, mealCount: 0 }, target)).toBe(false);
    expect(isCompliantDay(undefined, target)).toBe(false);
  });

  it('counts today when compliant and falls back to yesterday when today is not yet compliant', () => {
    const summaries = [
      { dateKey: '2026-05-01', totalCalories: 1900, mealCount: 3 },
      { dateKey: '2026-05-02', totalCalories: 2050, mealCount: 3 },
      { dateKey: '2026-05-03', totalCalories: 1600, mealCount: 2 },
    ];

    // Today (05-03) is compliant
    const resTodayOk = calculateStreak({
      dailySummaries: summaries,
      targetCalories: 2000,
      todayDateKey: '2026-05-03',
    });
    expect(resTodayOk.currentStreak).toBe(3);
    expect(resTodayOk.longestStreak).toBe(3);
    expect(resTodayOk.todayStatus).toBe('on_target');

    // Today (05-04) has no meals yet -> falls back to yesterday (05-03)
    const resTodayEmpty = calculateStreak({
      dailySummaries: summaries,
      targetCalories: 2000,
      todayDateKey: '2026-05-04',
    });
    expect(resTodayEmpty.currentStreak).toBe(3);
    expect(resTodayEmpty.todayStatus).toBe('under_or_empty');

    // Today (05-04) is over target -> falls back to yesterday (05-03), marks todayStatus 'over'
    const resTodayOver = calculateStreak({
      dailySummaries: [
        ...summaries,
        { dateKey: '2026-05-04', totalCalories: 2600, mealCount: 3 },
      ],
      targetCalories: 2000,
      todayDateKey: '2026-05-04',
    });
    expect(resTodayOver.currentStreak).toBe(3);
    expect(resTodayOver.todayStatus).toBe('over');

    // Missed yesterday (05-04 empty, checking on 05-05) -> currentStreak resets to 0
    const resBroken = calculateStreak({
      dailySummaries: summaries,
      targetCalories: 2000,
      todayDateKey: '2026-05-05',
    });
    expect(resBroken.currentStreak).toBe(0);
    expect(resBroken.longestStreak).toBe(3);
  });

  it('handles cross-month, leap-year, cross-year, and DST UTC boundaries cleanly', () => {
    // Cross-year: 2025-12-30, 2025-12-31, 2026-01-01, 2026-01-02
    const crossYear = calculateStreak({
      dailySummaries: [
        { dateKey: '2025-12-30', totalCalories: 1800, mealCount: 3 },
        { dateKey: '2025-12-31', totalCalories: 1950, mealCount: 3 },
        { dateKey: '2026-01-01', totalCalories: 2000, mealCount: 3 },
        { dateKey: '2026-01-02', totalCalories: 1700, mealCount: 2 },
      ],
      targetCalories: 2000,
      todayDateKey: '2026-01-02',
    });
    expect(crossYear.currentStreak).toBe(4);
    expect(crossYear.longestStreak).toBe(4);

    // Leap year cross-month: 2024-02-28, 2024-02-29, 2024-03-01
    const leapYear = calculateStreak({
      dailySummaries: [
        { dateKey: '2024-02-28', totalCalories: 1800, mealCount: 2 },
        { dateKey: '2024-02-29', totalCalories: 1900, mealCount: 3 },
        { dateKey: '2024-03-01', totalCalories: 2100, mealCount: 3 },
      ],
      targetCalories: 2000,
      todayDateKey: '2024-03-01',
    });
    expect(leapYear.currentStreak).toBe(3);

    // Non-leap cross-month: 2026-02-28 -> 2026-03-01 (no Feb 29)
    const nonLeap = calculateStreak({
      dailySummaries: [
        { dateKey: '2026-02-28', totalCalories: 1800, mealCount: 2 },
        { dateKey: '2026-03-01', totalCalories: 1900, mealCount: 2 },
      ],
      targetCalories: 2000,
      todayDateKey: '2026-03-01',
    });
    expect(nonLeap.currentStreak).toBe(2);

    // US DST spring forward (2026-03-08) and fall back (2026-11-01)
    const dstSpring = calculateStreak({
      dailySummaries: [
        { dateKey: '2026-03-07', totalCalories: 1900, mealCount: 2 },
        { dateKey: '2026-03-08', totalCalories: 1950, mealCount: 2 },
        { dateKey: '2026-03-09', totalCalories: 2000, mealCount: 2 },
      ],
      targetCalories: 2000,
      todayDateKey: '2026-03-09',
    });
    expect(dstSpring.currentStreak).toBe(3);

    const dstFall = calculateStreak({
      dailySummaries: [
        { dateKey: '2026-10-31', totalCalories: 1900, mealCount: 2 },
        { dateKey: '2026-11-01', totalCalories: 1950, mealCount: 2 },
        { dateKey: '2026-11-02', totalCalories: 2000, mealCount: 2 },
      ],
      targetCalories: 2000,
      todayDateKey: '2026-11-02',
    });
    expect(dstFall.currentStreak).toBe(3);
  });

  it('computes longestStreak accurately across unsorted summaries and gaps', () => {
    const res = calculateStreak({
      dailySummaries: [
        { dateKey: '2026-04-10', totalCalories: 1900, mealCount: 3 },
        { dateKey: '2026-04-02', totalCalories: 1850, mealCount: 2 },
        { dateKey: '2026-04-04', totalCalories: 1900, mealCount: 2 },
        { dateKey: '2026-04-01', totalCalories: 1800, mealCount: 2 },
        { dateKey: '2026-04-03', totalCalories: 2100, mealCount: 3 },
        { dateKey: '2026-04-05', totalCalories: 500, mealCount: 1 }, // under
        { dateKey: '2026-04-09', totalCalories: 1950, mealCount: 2 },
      ],
      targetCalories: 2000,
      todayDateKey: '2026-04-10',
    });
    expect(res.currentStreak).toBe(2); // 04-09, 04-10
    expect(res.longestStreak).toBe(4); // 04-01..04-04
    expect(res.compliantDates).toEqual([
      '2026-04-01',
      '2026-04-02',
      '2026-04-03',
      '2026-04-04',
      '2026-04-09',
      '2026-04-10',
    ]);
  });
});
