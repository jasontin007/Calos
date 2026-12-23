import { describe, expect, it } from 'vitest';
import {
  applyQuickChipDelta,
  computeQuickChipDelta,
  defaultQuickChipSelection,
  FoodAnalysisResponseSchema,
  getQuickChipGroups,
  isBaselineSelection,
  toggleQuickChip,
} from '../index.js';

describe('quick chips constants', () => {
  it('exposes drink and rice groups, nothing for other categories', () => {
    expect(getQuickChipGroups('drink').map((g) => g.id)).toEqual([
      'sweetness',
      'cup_size',
      'milk',
      'toppings',
    ]);
    expect(getQuickChipGroups('rice_noodle').map((g) => g.id)).toEqual([
      'rice_amount',
      'oil_sauce',
      'portion_eaten',
    ]);
    expect(getQuickChipGroups('two_dish')).toEqual(
      getQuickChipGroups('rice_noodle')
    );
    for (const category of ['soup_noodle', 'dim_sum', 'packaged', 'other'] as const) {
      expect(getQuickChipGroups(category)).toEqual([]);
    }
  });

  it('every group marks a baseline chip with zero delta', () => {
    for (const category of ['drink', 'rice_noodle'] as const) {
      for (const group of getQuickChipGroups(category)) {
        const baseline = group.chips.find((c) => c.id === group.baselineChipId);
        expect(baseline, `${category}/${group.id}`).toBeDefined();
        expect(baseline?.delta).toEqual({
          calories: 0,
          proteinG: 0,
          carbsG: 0,
          fatG: 0,
        });
      }
    }
  });
});

describe('quick chip delta computation', () => {
  it('baseline selection is a zero delta', () => {
    for (const category of ['drink', 'rice_noodle'] as const) {
      const selection = defaultQuickChipSelection(category, null);
      expect(isBaselineSelection(category, selection)).toBe(true);
      expect(computeQuickChipDelta(category, selection)).toEqual({
        calories: 0,
        proteinG: 0,
        carbsG: 0,
        fatG: 0,
      });
    }
  });

  it('switching within a single-select group replaces, never stacks', () => {
    let selection = defaultQuickChipSelection('drink', null);
    selection = toggleQuickChip('drink', selection, 'sweetness', 'no_sugar');
    expect(computeQuickChipDelta('drink', selection).calories).toBe(-90);
    selection = toggleQuickChip('drink', selection, 'sweetness', 'less_sweet');
    expect(computeQuickChipDelta('drink', selection).calories).toBe(-60);
    selection = toggleQuickChip('drink', selection, 'sweetness', 'full_sugar');
    expect(computeQuickChipDelta('drink', selection).calories).toBe(0);
  });

  it('combines groups and stacks multi-select toppings', () => {
    let selection = defaultQuickChipSelection('drink', null);
    selection = toggleQuickChip('drink', selection, 'sweetness', 'less_sweet');
    selection = toggleQuickChip('drink', selection, 'cup_size', 'large');
    selection = toggleQuickChip('drink', selection, 'toppings', 'cheese_foam');
    selection = toggleQuickChip('drink', selection, 'toppings', 'coconut_jelly');
    const delta = computeQuickChipDelta('drink', selection);
    expect(delta.calories).toBe(-60 + 150 + 70 + 25);
    // toggling a topping back off removes only its delta
    selection = toggleQuickChip('drink', selection, 'toppings', 'cheese_foam');
    expect(computeQuickChipDelta('drink', selection).calories).toBe(
      -60 + 150 + 25
    );
  });

  it('deselecting baseline pearls subtracts them', () => {
    let selection = defaultQuickChipSelection('drink', null);
    selection = toggleQuickChip('drink', selection, 'toppings', 'pearls');
    expect(selection.toppings).toEqual([]);
    expect(computeQuickChipDelta('drink', selection)).toEqual({
      calories: -90,
      proteinG: 0,
      carbsG: -22,
      fatG: 0,
    });
  });

  it('portion chips scale with the actual meal when base totals are given', () => {
    let selection = defaultQuickChipSelection('two_dish', null);
    selection = toggleQuickChip('two_dish', selection, 'portion_eaten', 'half_eaten');
    const base = { calories: 600, proteinG: 30, carbsG: 70, fatG: 20 };
    expect(computeQuickChipDelta('two_dish', selection, base)).toEqual({
      calories: -300,
      proteinG: -15,
      carbsG: -35,
      fatG: -10,
    });
    // fixed deltas adjust the whole meal first, then the portion scales it:
    // (600 - 130) / 2 = 235, so the delta is 235 - 600 = -365
    selection = toggleQuickChip('two_dish', selection, 'rice_amount', 'half_rice');
    expect(computeQuickChipDelta('two_dish', selection, base).calories).toBe(
      -365
    );
  });

  it('portion factor applies after fixed deltas from other groups', () => {
    let selection = defaultQuickChipSelection('two_dish', null);
    selection = toggleQuickChip('two_dish', selection, 'rice_amount', 'half_rice');
    selection = toggleQuickChip('two_dish', selection, 'portion_eaten', 'half_eaten');
    const base = { calories: 800, proteinG: 40, carbsG: 100, fatG: 30 };
    const delta = computeQuickChipDelta('two_dish', selection, base);
    // (800 - 130) / 2 = 335, not 800 - 400 - 130 = 270
    expect(applyQuickChipDelta(base, delta).calories).toBe(335);
    expect(delta.calories).toBe(-465);
    // carbs: (100 - 29) / 2 = 35.5; protein/fat halve with no fixed delta
    expect(applyQuickChipDelta(base, delta)).toEqual({
      calories: 335,
      proteinG: 19,
      carbsG: 35.5,
      fatG: 15,
    });
    // two-thirds with extra oil: (800 + 90) * 2/3 = 593.3
    selection = toggleQuickChip('two_dish', selection, 'rice_amount', 'normal_rice');
    selection = toggleQuickChip('two_dish', selection, 'oil_sauce', 'extra_oil_sauce');
    selection = toggleQuickChip('two_dish', selection, 'portion_eaten', 'two_thirds_eaten');
    expect(
      applyQuickChipDelta(
        base,
        computeQuickChipDelta('two_dish', selection, base)
      ).calories
    ).toBe(593.3);
  });

  it('applyQuickChipDelta clamps at zero', () => {
    expect(
      applyQuickChipDelta(
        { calories: 100, proteinG: 2, carbsG: 10, fatG: 1 },
        { calories: -260, proteinG: -4, carbsG: -58, fatG: -8 }
      )
    ).toEqual({ calories: 0, proteinG: 0, carbsG: 0, fatG: 0 });
  });

  it('remembered preference overlays baseline and validates ids', () => {
    const selection = defaultQuickChipSelection('drink', {
      sweetness: ['less_sweet'],
      toppings: [],
      cup_size: ['bogus'],
    });
    expect(selection.sweetness).toEqual(['less_sweet']);
    expect(selection.toppings).toEqual([]);
    expect(selection.cup_size).toEqual(['medium']);
    expect(computeQuickChipDelta('drink', selection).calories).toBe(-150);
  });
});

describe('analysis schema category/assumption', () => {
  const base = {
    status: 'ok',
    sourceKind: 'photo_food',
    mealTitle: '珍珠奶茶',
    suggestedMealType: 'snack',
    confidence: 'high',
    items: [
      {
        name: '珍珠奶茶',
        portionLabel: '1 杯',
        estimatedGrams: 500,
        calories: 520,
        proteinG: 8,
        carbsG: 82,
        fatG: 16,
      },
    ],
  };

  it('defaults category to other for older responses (backward compatible)', () => {
    const parsed = FoodAnalysisResponseSchema.parse(base);
    expect(parsed.category).toBe('other');
    expect(parsed.assumption).toBeUndefined();
  });

  it('parses category and assumption when present', () => {
    const parsed = FoodAnalysisResponseSchema.parse({
      ...base,
      category: 'drink',
      assumption: '按全糖、中杯、鮮奶、含珍珠估算',
    });
    expect(parsed.category).toBe('drink');
    expect(parsed.assumption).toContain('全糖');
  });

  it('rejects unknown category values', () => {
    expect(() =>
      FoodAnalysisResponseSchema.parse({ ...base, category: 'pizza' })
    ).toThrow();
  });
});
