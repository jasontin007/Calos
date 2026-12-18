import { describe, expect, it } from 'vitest';
import {
  AnalyzeRefineRequestSchema,
  FoodAnalysisResponseSchema,
  calculateStreak,
  cmToFtIn,
  computeMealTotals,
  computeScaledItemValues,
  formatHeight,
  ftInToCm,
  recomputeAnalysisTotals,
} from '../index.js';

describe('@calos/shared challenger boundary probes', () => {
  it('maintains zero drift across repeated 0.5x -> 1.5x -> 1x multiplier round-trips', () => {
    const item = {
      baseCalories: 333.3,
      baseProteinG: 24.7,
      baseCarbsG: 41.3,
      baseFatG: 7.9,
      estimatedGrams: 185,
      quantityMultiplier: 1,
    };

    const baselineScaled = computeScaledItemValues(item);
    const baselineTotals = computeMealTotals([item]);

    const multipliers = [0.5, 1.5, 1, 0.5, 1.5, 0.5, 1, 1.5, 1];
    let current = { ...item };
    for (const mult of multipliers) {
      current = { ...current, quantityMultiplier: mult };
      computeScaledItemValues(current);
      computeMealTotals([current]);
    }

    expect(current.quantityMultiplier).toBe(1);
    expect(current.baseCalories).toBe(333.3);
    expect(current.baseProteinG).toBe(24.7);
    expect(current.baseCarbsG).toBe(41.3);
    expect(current.baseFatG).toBe(7.9);
    expect(computeScaledItemValues(current)).toEqual(baselineScaled);
    expect(computeMealTotals([current])).toEqual(baselineTotals);
  });

  it('carries 5 ft 11.9 in cleanly to 6 ft 0 in in cmToFtIn and formatHeight', () => {
    const cm5ft11_9 = ftInToCm(5, 11.9); // 71.9 * 2.54 = 182.626 cm
    expect(cmToFtIn(cm5ft11_9)).toEqual({ feet: 6, inches: 0 });
    expect(formatHeight(cm5ft11_9, 'imperial')).toBe(`6'0"`);

    // 5 ft 11.5 in rounds to 12 inches -> carries to 6 ft 0 in
    expect(cmToFtIn(ftInToCm(5, 11.5))).toEqual({ feet: 6, inches: 0 });
    // 5 ft 11.49 in rounds to 11 inches -> stays 5 ft 11 in
    expect(cmToFtIn(ftInToCm(5, 11.49))).toEqual({ feet: 5, inches: 11 });
    // 0 cm edge
    expect(cmToFtIn(0)).toEqual({ feet: 0, inches: 0 });
  });

  it('calculates streak across leap year (2024-02-28 -> 2024-03-01) and year boundary (2025-12-31 -> 2026-01-01)', () => {
    // Leap year with Feb 29 present -> 3-day streak
    const leapFull = calculateStreak({
      dailySummaries: [
        { dateKey: '2024-02-28', totalCalories: 1900, mealCount: 2 },
        { dateKey: '2024-02-29', totalCalories: 1850, mealCount: 2 },
        { dateKey: '2024-03-01', totalCalories: 2000, mealCount: 2 },
      ],
      targetCalories: 2000,
      todayDateKey: '2024-03-01',
    });
    expect(leapFull.currentStreak).toBe(3);
    expect(leapFull.longestStreak).toBe(3);

    // Leap year missing 2024-02-29 -> streak MUST break between 02-28 and 03-01
    const leapMissing29 = calculateStreak({
      dailySummaries: [
        { dateKey: '2024-02-28', totalCalories: 1900, mealCount: 2 },
        { dateKey: '2024-03-01', totalCalories: 2000, mealCount: 2 },
      ],
      targetCalories: 2000,
      todayDateKey: '2024-03-01',
    });
    expect(leapMissing29.currentStreak).toBe(1);
    expect(leapMissing29.longestStreak).toBe(1);

    // Year boundary 2025-12-31 -> 2026-01-01
    const yearBoundary = calculateStreak({
      dailySummaries: [
        { dateKey: '2025-12-31', totalCalories: 1400, mealCount: 1 }, // exact 70%
        { dateKey: '2026-01-01', totalCalories: 2200, mealCount: 3 }, // exact 110%
      ],
      targetCalories: 2000,
      todayDateKey: '2026-01-01',
    });
    expect(yearBoundary.currentStreak).toBe(2);
    expect(yearBoundary.longestStreak).toBe(2);
    expect(yearBoundary.todayStatus).toBe('on_target');

    // Checking on 2026-01-01 before logging anything when 2025-12-31 was compliant
    const yearBoundaryPendingToday = calculateStreak({
      dailySummaries: [
        { dateKey: '2025-12-31', totalCalories: 2000, mealCount: 2 },
      ],
      targetCalories: 2000,
      todayDateKey: '2026-01-01',
    });
    expect(yearBoundaryPendingToday.currentStreak).toBe(1);
    expect(yearBoundaryPendingToday.todayStatus).toBe('under_or_empty');
  });

  it('rejects AnalyzeRefineRequest when imageBase64 is provided without mimeType or is empty after data-url strip', () => {
    const validMeal = FoodAnalysisResponseSchema.parse({
      status: 'ok',
      sourceKind: 'photo_food',
      mealTitle: 'Chicken Bento',
      suggestedMealType: 'lunch',
      confidence: 'high',
      items: [
        {
          name: 'Chicken',
          portionLabel: '1 piece',
          estimatedGrams: 150,
          calories: 300,
          proteinG: 25,
          carbsG: 5,
          fatG: 18,
        },
      ],
    });

    const missingMime = AnalyzeRefineRequestSchema.safeParse({
      currentMeal: validMeal,
      instruction: 'Remove skin',
      imageBase64: '/9j/4AAQSkZJRg==',
      locale: 'en',
    });
    expect(missingMime.success).toBe(false);
    if (!missingMime.success) {
      expect(missingMime.error.flatten().fieldErrors.mimeType).toBeDefined();
    }

    const emptyDataUrl = AnalyzeRefineRequestSchema.safeParse({
      currentMeal: validMeal,
      instruction: 'Remove skin',
      imageBase64: 'data:image/jpeg;base64,   ',
      mimeType: 'image/jpeg',
      locale: 'en',
    });
    expect(emptyDataUrl.success).toBe(false);
  });

  it('normalizes not_food responses with blank mealTitle and stray items', () => {
    const parsed = FoodAnalysisResponseSchema.parse({
      status: 'not_food',
      sourceKind: 'photo_food',
      mealTitle: '',
      suggestedMealType: 'snack',
      confidence: 'high',
      items: [
        {
          name: 'Keyboard',
          portionLabel: '1 unit',
          estimatedGrams: 500,
          calories: 100,
          proteinG: 0,
          carbsG: 0,
          fatG: 0,
        },
      ],
    });
    const normalized = recomputeAnalysisTotals(parsed);
    expect(normalized.mealTitle).toBe('Not food');
    expect(normalized.items).toEqual([]);
    expect(normalized.totalCalories).toBe(0);
    expect(normalized.totalProteinG).toBe(0);
    expect(normalized.totalCarbsG).toBe(0);
    expect(normalized.totalFatG).toBe(0);
  });
});
