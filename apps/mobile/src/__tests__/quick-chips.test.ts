import { describe, expect, it } from 'vitest';
import {
  computeMealTotals,
  computeQuickChipDelta,
  defaultQuickChipSelection,
  toggleQuickChip,
  type MealItemDraft,
} from '@calos/shared';
import {
  applyChipDeltaToItems,
  initialQuickChipSelection,
  parseQuickChipPrefs,
} from '../services/quick-chips';

function item(partial: Partial<MealItemDraft>): MealItemDraft {
  return {
    name: 'item',
    portionLabel: '1 份',
    estimatedGrams: 100,
    quantityMultiplier: 1,
    baseCalories: 0,
    baseProteinG: 0,
    baseCarbsG: 0,
    baseFatG: 0,
    sortOrder: 0,
    ...partial,
  };
}

describe('mobile quick chip recalculation', () => {
  it('chip delta applied to items matches the displayed adjusted totals', () => {
    const items = [
      item({
        name: '珍珠奶茶',
        baseCalories: 520,
        baseProteinG: 8,
        baseCarbsG: 82,
        baseFatG: 16,
      }),
    ];
    let selection = defaultQuickChipSelection('drink', null);
    selection = toggleQuickChip('drink', selection, 'sweetness', 'less_sweet');
    selection = toggleQuickChip('drink', selection, 'toppings', 'cheese_foam');
    const base = computeMealTotals(items);
    const delta = computeQuickChipDelta('drink', selection, {
      calories: base.totalCalories,
      proteinG: base.totalProteinG,
      carbsG: base.totalCarbsG,
      fatG: base.totalFatG,
    });
    const saved = applyChipDeltaToItems(items, delta);
    const savedTotals = computeMealTotals(saved);
    expect(savedTotals.totalCalories).toBe(520 - 60 + 70);
    expect(savedTotals.totalCarbsG).toBe(82 - 15 + 6);
    expect(savedTotals.totalFatG).toBe(16 + 5);
  });

  it('switching chips does not double-count when reapplied from baseline items', () => {
    const items = [item({ baseCalories: 780, baseCarbsG: 92 })];
    const base = computeMealTotals(items);
    const baseDelta = {
      calories: base.totalCalories,
      proteinG: base.totalProteinG,
      carbsG: base.totalCarbsG,
      fatG: base.totalFatG,
    };
    let selection = defaultQuickChipSelection('two_dish', null);
    selection = toggleQuickChip('two_dish', selection, 'rice_amount', 'veg_base');
    let saved = applyChipDeltaToItems(
      items,
      computeQuickChipDelta('two_dish', selection, baseDelta)
    );
    expect(computeMealTotals(saved).totalCalories).toBe(520);
    selection = toggleQuickChip('two_dish', selection, 'rice_amount', 'half_rice');
    saved = applyChipDeltaToItems(
      items,
      computeQuickChipDelta('two_dish', selection, baseDelta)
    );
    expect(computeMealTotals(saved).totalCalories).toBe(650);
  });

  it('respects quantity multiplier and spills across items without going negative', () => {
    const items = [
      item({ name: '飯', baseCalories: 100, baseCarbsG: 20, quantityMultiplier: 2 }),
      item({ name: '餸', baseCalories: 300, baseCarbsG: 10 }),
    ];
    const saved = applyChipDeltaToItems(items, {
      calories: -260,
      proteinG: 0,
      carbsG: -58,
      fatG: 0,
    });
    const totals = computeMealTotals(saved);
    expect(totals.totalCalories).toBe(500 - 260);
    // carbs total was 50, delta -58 clamps to 0 across items
    expect(totals.totalCarbsG).toBe(0);
    for (const savedItem of saved) {
      expect(savedItem.baseCalories).toBeGreaterThanOrEqual(0);
      expect(savedItem.baseCarbsG).toBeGreaterThanOrEqual(0);
    }
  });

  it('remembered preference is applied and reported per group', () => {
    const prefs = parseQuickChipPrefs(
      JSON.stringify({ drink: { sweetness: ['less_sweet'] } })
    );
    const { selection, rememberedGroups } = initialQuickChipSelection(
      'drink',
      prefs
    );
    expect(selection.sweetness).toEqual(['less_sweet']);
    expect(selection.cup_size).toEqual(['medium']);
    expect(rememberedGroups).toEqual(['sweetness']);
    expect(computeQuickChipDelta('drink', selection).calories).toBe(-60);
  });

  it('parseQuickChipPrefs tolerates junk', () => {
    expect(parseQuickChipPrefs(null)).toEqual({});
    expect(parseQuickChipPrefs('not json')).toEqual({});
    expect(parseQuickChipPrefs('[1,2]')).toEqual({});
    expect(parseQuickChipPrefs('"drink"')).toEqual({});
    expect(parseQuickChipPrefs('42')).toEqual({});
  });

  it('parseQuickChipPrefs validates chip ids and drops invalid data', () => {
    const prefs = parseQuickChipPrefs(
      JSON.stringify({
        drink: {
          sweetness: 'less_sweet', // single-select as bare string
          cup_size: ['large', 'bogus'], // single-select array: first wins
          milk: ['bogus'], // invalid id dropped -> baseline fallback
          toppings: ['cheese_foam', 'bogus', 42, 'cheese_foam'],
          unknown_group: ['x'],
        },
        two_dish: 'not-an-object',
        bogus_category: { sweetness: ['less_sweet'] },
      })
    );
    expect(prefs).toEqual({
      drink: {
        sweetness: ['less_sweet'],
        cup_size: ['large'],
        toppings: ['cheese_foam'],
      },
    });
    const { selection } = initialQuickChipSelection('drink', prefs);
    expect(selection.milk).toEqual(['fresh_milk']);
    // less sweet -60, large +150, cheese foam +70, pearls removed -90
    expect(computeQuickChipDelta('drink', selection).calories).toBe(
      -60 + 150 + 70 - 90
    );
  });

  it('corrupt prefs fall back to baseline selection without crashing', () => {
    for (const raw of [
      JSON.stringify({ drink: { sweetness: 42, toppings: 'pearls' } }),
      JSON.stringify({ drink: [1, 2, 3] }),
      JSON.stringify({ two_dish: { portion_eaten: null, rice_amount: {} } }),
    ]) {
      const prefs = parseQuickChipPrefs(raw);
      const { selection, rememberedGroups } = initialQuickChipSelection(
        'drink',
        prefs
      );
      expect(selection).toEqual(defaultQuickChipSelection('drink', null));
      expect(rememberedGroups).toEqual([]);
      expect(computeQuickChipDelta('drink', selection).calories).toBe(0);
    }
    // an empty multi-select array is a real preference and survives parsing
    const prefs = parseQuickChipPrefs(
      JSON.stringify({ drink: { toppings: [] } })
    );
    expect(prefs.drink?.toppings).toEqual([]);
  });

  it('portion chip scales after fixed deltas, display matches saved items', () => {
    const items = [
      item({
        name: '兩餸飯',
        baseCalories: 800,
        baseProteinG: 40,
        baseCarbsG: 100,
        baseFatG: 30,
      }),
    ];
    let selection = defaultQuickChipSelection('two_dish', null);
    selection = toggleQuickChip('two_dish', selection, 'rice_amount', 'half_rice');
    selection = toggleQuickChip('two_dish', selection, 'portion_eaten', 'half_eaten');
    const base = computeMealTotals(items);
    const delta = computeQuickChipDelta('two_dish', selection, {
      calories: base.totalCalories,
      proteinG: base.totalProteinG,
      carbsG: base.totalCarbsG,
      fatG: base.totalFatG,
    });
    // displayed total: (800 - 130) / 2 = 335
    expect(base.totalCalories + delta.calories).toBe(335);
    const savedTotals = computeMealTotals(applyChipDeltaToItems(items, delta));
    expect(savedTotals.totalCalories).toBe(335);
    expect(savedTotals.totalCarbsG).toBe(35.5);
    expect(savedTotals.totalProteinG).toBe(19);
    expect(savedTotals.totalFatG).toBe(15);
  });

  it('applyChipDeltaToItems treats invalid quantity multipliers as 1', () => {
    for (const quantityMultiplier of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      const items = [
        item({ name: '大份', baseCalories: 500, baseCarbsG: 60, quantityMultiplier }),
        item({ name: '細份', baseCalories: 100, baseCarbsG: 10 }),
      ];
      const saved = applyChipDeltaToItems(items, {
        calories: -130,
        proteinG: 0,
        carbsG: -29,
        fatG: 0,
      });
      // largest item (500, multiplier treated as 1) absorbs the whole delta
      expect(saved[0].baseCalories).toBe(370);
      expect(saved[0].baseCarbsG).toBe(31);
      expect(saved[1].baseCalories).toBe(100);
      expect(Number.isFinite(saved[0].baseCalories)).toBe(true);
    }
  });
});
