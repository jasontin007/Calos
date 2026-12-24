import { describe, expect, it } from 'vitest';
import {
  analyzedItemsToMealItems,
  computeMealTotals,
  computeScaledItemValues,
  recomputeAnalysisTotals,
  round1,
} from '../nutrition/meal-math.js';
import type { FoodAnalysisResponse } from '../schemas/analysis.js';

describe('meal-math calculations', () => {
  it('rounds to 1 decimal place and avoids negative zero', () => {
    expect(round1(12.34)).toBe(12.3);
    expect(round1(12.35)).toBe(12.4);
    expect(Object.is(round1(-0.01), 0)).toBe(true);
  });

  it('scales items by 0.5x, 1x, 1.5x without mutating base values or introducing drift', () => {
    const baseItem = {
      baseCalories: 333,
      baseProteinG: 24.3,
      baseCarbsG: 41.7,
      baseFatG: 7.4,
      estimatedGrams: 185,
      quantityMultiplier: 1,
    };

    const half = computeScaledItemValues({ ...baseItem, quantityMultiplier: 0.5 });
    expect(half).toEqual({
      calories: 166.5,
      proteinG: 12.2,
      carbsG: 20.9,
      fatG: 3.7,
      sugarG: null,
      sodiumMg: null,
      estimatedGrams: 92.5,
    });

    const one = computeScaledItemValues({ ...baseItem, quantityMultiplier: 1 });
    expect(one).toEqual({
      calories: 333,
      proteinG: 24.3,
      carbsG: 41.7,
      fatG: 7.4,
      sugarG: null,
      sodiumMg: null,
      estimatedGrams: 185,
    });

    const oneAndHalf = computeScaledItemValues({ ...baseItem, quantityMultiplier: 1.5 });
    expect(oneAndHalf).toEqual({
      calories: 499.5,
      proteinG: 36.5,
      carbsG: 62.6,
      fatG: 11.1,
      sugarG: null,
      sodiumMg: null,
      estimatedGrams: 277.5,
    });

    // Simulate repeated user toggles 1 -> 0.5 -> 1.5 -> 0.5 -> 1 without modifying base_*
    const sequence = [1, 0.5, 1.5, 0.5, 1];
    let lastValues = one;
    for (const mult of sequence) {
      const current = { ...baseItem, quantityMultiplier: mult };
      lastValues = computeScaledItemValues(current);
    }
    expect(lastValues).toEqual(one);
    expect(baseItem).toEqual({
      baseCalories: 333,
      baseProteinG: 24.3,
      baseCarbsG: 41.7,
      baseFatG: 7.4,
      estimatedGrams: 185,
      quantityMultiplier: 1,
    });
  });

  it('handles null estimatedGrams in computeScaledItemValues', () => {
    const scaled = computeScaledItemValues({
      baseCalories: 120,
      baseProteinG: 4,
      baseCarbsG: 18,
      baseFatG: 3.5,
      estimatedGrams: null,
      quantityMultiplier: 1.5,
    });
    expect(scaled.estimatedGrams).toBeNull();
    expect(scaled.calories).toBe(180);
  });

  it('computes meal totals accurately across items with mixed multipliers', () => {
    const totals = computeMealTotals([
      {
        baseCalories: 280,
        baseProteinG: 26,
        baseCarbsG: 2,
        baseFatG: 18,
        quantityMultiplier: 1,
      },
      {
        baseCalories: 260,
        baseProteinG: 5.2,
        baseCarbsG: 56.4,
        baseFatG: 0.6,
        quantityMultiplier: 0.5,
      },
      {
        baseCalories: 90,
        baseProteinG: 3.1,
        baseCarbsG: 10.2,
        baseFatG: 4.1,
        quantityMultiplier: 1.5,
      },
    ]);

    expect(totals).toEqual({
      totalCalories: 545,
      totalProteinG: 33.3,
      totalCarbsG: 45.5,
      totalFatG: 24.5,
      totalSugarG: null,
      totalSodiumMg: null,
    });

    expect(computeMealTotals([])).toEqual({
      totalCalories: 0,
      totalProteinG: 0,
      totalCarbsG: 0,
      totalFatG: 0,
      totalSugarG: null,
      totalSodiumMg: null,
    });
  });

  it('recomputeAnalysisTotals sums items for ok responses and normalizes not_food and unclear', () => {
    const okRaw: FoodAnalysisResponse = {
      resultType: 'food',
      status: 'ok',
      sourceKind: 'photo_food',
      mealTitle: 'Chicken Bento',
      suggestedMealType: 'lunch',
      confidence: 'high',
      category: 'other',
      items: [
        {
          name: 'Grilled Chicken Leg',
          portionLabel: '1 piece',
          estimatedGrams: 160,
          calories: 320.25,
          proteinG: 28.44,
          carbsG: 4.12,
          fatG: 20.34,
          sugarG: null,
          sodiumMg: null,
        },
        {
          name: 'Steamed Rice',
          portionLabel: '1 bowl',
          estimatedGrams: 200,
          calories: 260.34,
          proteinG: 5.22,
          carbsG: 57.14,
          fatG: 0.52,
          sugarG: null,
          sodiumMg: null,
        },
      ],
      totalCalories: 9999, // intentionally wrong model sum
      totalProteinG: 0,
      totalCarbsG: 0,
      totalFatG: 0,
      totalSugarG: null,
      totalSodiumMg: null,
    };

    const recomputedOk = recomputeAnalysisTotals(okRaw);
    expect(recomputedOk.totalCalories).toBe(580.6);
    expect(recomputedOk.totalProteinG).toBe(33.7);
    expect(recomputedOk.totalCarbsG).toBe(61.3);
    expect(recomputedOk.totalFatG).toBe(20.9);
    // Does not mutate input
    expect(okRaw.totalCalories).toBe(9999);

    const notFoodRaw: FoodAnalysisResponse = {
      resultType: 'food',
      status: 'not_food',
      sourceKind: 'photo_food',
      mealTitle: '   ',
      suggestedMealType: 'snack',
      confidence: 'high',
      category: 'other',
      items: [
        {
          name: 'Sneaker',
          portionLabel: '1 item',
          estimatedGrams: 400,
          calories: 500,
          proteinG: 0,
          carbsG: 0,
          fatG: 0,
          sugarG: null,
          sodiumMg: null,
        },
      ],
      totalCalories: 500,
      totalProteinG: 0,
      totalCarbsG: 0,
      totalFatG: 0,
      totalSugarG: null,
      totalSodiumMg: null,
      notes: 'No food detected.',
    };

    const recomputedNotFood = recomputeAnalysisTotals(notFoodRaw);
    expect(recomputedNotFood.items).toEqual([]);
    expect(recomputedNotFood.totalCalories).toBe(0);
    expect(recomputedNotFood.totalProteinG).toBe(0);
    expect(recomputedNotFood.totalCarbsG).toBe(0);
    expect(recomputedNotFood.totalFatG).toBe(0);
    expect(recomputedNotFood.mealTitle).toBe('Not food');

    const unclearRaw: FoodAnalysisResponse = {
      resultType: 'food',
      status: 'unclear',
      sourceKind: 'photo_food',
      mealTitle: '',
      suggestedMealType: 'snack',
      confidence: 'low',
      category: 'other',
      items: [],
      totalCalories: 0,
      totalProteinG: 0,
      totalCarbsG: 0,
      totalFatG: 0,
      totalSugarG: null,
      totalSodiumMg: null,
    };
    expect(recomputeAnalysisTotals(unclearRaw).mealTitle).toBe('Unclear image');
  });

  it('converts AnalyzedFoodItem[] into MealItem[] with quantityMultiplier 1.0', () => {
    let counter = 0;
    const items = analyzedItemsToMealItems(
      'meal-1',
      [
        {
          name: 'Latte',
          portionLabel: '1 cup',
          estimatedGrams: 350,
          calories: 150,
          proteinG: 8,
          carbsG: 12,
          fatG: 7,
          sugarG: null,
          sodiumMg: null,
        },
      ],
      () => `item-${++counter}`
    );

    expect(items).toEqual([
      {
        id: 'item-1',
        mealId: 'meal-1',
        name: 'Latte',
        portionLabel: '1 cup',
        estimatedGrams: 350,
        quantityMultiplier: 1,
        baseCalories: 150,
        baseProteinG: 8,
        baseCarbsG: 12,
        baseFatG: 7,
        baseSugarG: null,
        baseSodiumMg: null,
        sortOrder: 0,
      },
    ]);
  });
});
