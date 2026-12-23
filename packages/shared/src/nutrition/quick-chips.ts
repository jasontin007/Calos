import type { MealCategory } from '../schemas/analysis.js';

/**
 * Quick Chips: one-tap adjustments on the review screen.
 *
 * Every chip is a delta relative to the AI baseline estimate. The baseline
 * chip of each group has a zero delta and matches the assumption the AI is
 * prompted to use (e.g. drink = full sugar, medium cup, fresh milk, pearls
 * included; rice meal = normal rice, regular oil/sauce, whole portion).
 * Switching chips inside a single-select group replaces the delta; it never
 * stacks. Multi-select toppings stack, except the baseline topping (pearls)
 * whose selected delta is 0 — deselecting it applies its absentDelta.
 */

export interface QuickChipDelta {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface QuickChip {
  id: string;
  /** Delta vs the AI baseline when this chip is selected. Baseline = 0. */
  delta: QuickChipDelta;
  /**
   * Multi-select only: delta applied when this baseline chip is deselected
   * (e.g. removing the pearls the baseline assumed were included).
   */
  absentDelta?: QuickChipDelta;
  /**
   * Portion-style chips scale with the meal instead of using a fixed delta:
   * fixed deltas from other groups are added to the base totals first, then
   * the adjusted total is multiplied by scaleFactor. `delta` holds the
   * nominal value for a typical meal, used when no base is given.
   */
  scaleFactor?: number;
}

export interface QuickChipGroup {
  id: string;
  selection: 'single' | 'multi';
  baselineChipId: string;
  chips: readonly QuickChip[];
}

/** groupId -> selected chip ids (exactly 1 for single-select groups). */
export type QuickChipSelection = Record<string, string[]>;

const ZERO: QuickChipDelta = { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 };

function delta(
  calories: number,
  proteinG: number,
  carbsG: number,
  fatG: number
): QuickChipDelta {
  return { calories, proteinG, carbsG, fatG };
}

export const DRINK_QUICK_CHIP_GROUPS: readonly QuickChipGroup[] = [
  {
    id: 'sweetness',
    selection: 'single',
    baselineChipId: 'full_sugar',
    chips: [
      // ~22g sugar removed vs full sugar
      { id: 'no_sugar', delta: delta(-90, 0, -22, 0) },
      { id: 'less_sweet', delta: delta(-60, 0, -15, 0) },
      { id: 'slightly_sweet', delta: delta(-30, 0, -8, 0) },
      { id: 'full_sugar', delta: ZERO },
    ],
  },
  {
    id: 'cup_size',
    selection: 'single',
    baselineChipId: 'medium',
    chips: [
      { id: 'small', delta: delta(-110, -2, -17, -3) },
      { id: 'medium', delta: ZERO },
      { id: 'large', delta: delta(150, 2, 24, 5) },
    ],
  },
  {
    id: 'milk',
    selection: 'single',
    baselineChipId: 'fresh_milk',
    chips: [
      { id: 'fresh_milk', delta: ZERO },
      { id: 'creamer', delta: delta(45, 0, 4, 4) },
      { id: 'oat_milk', delta: delta(-35, -1, -3, -3) },
    ],
  },
  {
    id: 'toppings',
    selection: 'multi',
    baselineChipId: 'pearls',
    chips: [
      {
        id: 'pearls',
        delta: ZERO,
        absentDelta: delta(-90, 0, -22, 0),
      },
      { id: 'cheese_foam', delta: delta(70, 1, 6, 5) },
      { id: 'coconut_jelly', delta: delta(25, 0, 6, 0) },
    ],
  },
];

export const RICE_QUICK_CHIP_GROUPS: readonly QuickChipGroup[] = [
  {
    id: 'rice_amount',
    selection: 'single',
    baselineChipId: 'normal_rice',
    chips: [
      // One bowl of cooked rice ≈ 260 kcal / 58g carbs
      { id: 'veg_base', delta: delta(-260, -4, -58, 0) },
      { id: 'half_rice', delta: delta(-130, -2, -29, 0) },
      { id: 'less_rice', delta: delta(-65, -1, -15, 0) },
      { id: 'normal_rice', delta: ZERO },
      { id: 'more_rice', delta: delta(130, 2, 29, 0) },
    ],
  },
  {
    id: 'oil_sauce',
    selection: 'single',
    baselineChipId: 'regular_oil',
    chips: [
      { id: 'less_oil_no_sauce', delta: delta(-70, 0, -2, -8) },
      { id: 'regular_oil', delta: ZERO },
      { id: 'extra_oil_sauce', delta: delta(90, 0, 2, 10) },
    ],
  },
  {
    id: 'portion_eaten',
    selection: 'single',
    baselineChipId: 'whole',
    chips: [
      {
        id: 'half_eaten',
        delta: delta(-390, -17, -46, -14),
        scaleFactor: 0.5,
      },
      {
        id: 'two_thirds_eaten',
        delta: delta(-260, -11, -31, -9),
        scaleFactor: 2 / 3,
      },
      { id: 'whole', delta: ZERO, scaleFactor: 1 },
    ],
  },
];

/** Categories without an entry show no chips (Phase A: drink + rice only). */
export const QUICK_CHIP_GROUPS_BY_CATEGORY: Partial<
  Record<MealCategory, readonly QuickChipGroup[]>
> = {
  drink: DRINK_QUICK_CHIP_GROUPS,
  rice_noodle: RICE_QUICK_CHIP_GROUPS,
  two_dish: RICE_QUICK_CHIP_GROUPS,
};

export function getQuickChipGroups(
  category: MealCategory
): readonly QuickChipGroup[] {
  return QUICK_CHIP_GROUPS_BY_CATEGORY[category] ?? [];
}

function baselineSelection(
  groups: readonly QuickChipGroup[]
): QuickChipSelection {
  const selection: QuickChipSelection = {};
  for (const group of groups) {
    selection[group.id] = [group.baselineChipId];
  }
  return selection;
}

/**
 * Default selection for a category: baseline chips, overlaid with the user's
 * remembered preference (validated against the known chip ids).
 */
export function defaultQuickChipSelection(
  category: MealCategory,
  preference?: QuickChipSelection | null
): QuickChipSelection {
  const groups = getQuickChipGroups(category);
  const selection = baselineSelection(groups);
  if (!preference) {
    return selection;
  }
  for (const group of groups) {
    const preferred = preference[group.id];
    if (!Array.isArray(preferred)) {
      continue;
    }
    const valid = preferred.filter((id) =>
      group.chips.some((chip) => chip.id === id)
    );
    if (group.selection === 'single') {
      if (valid.length > 0) {
        selection[group.id] = [valid[0]];
      }
    } else {
      // Multi-select: an empty array is a real preference (no toppings).
      selection[group.id] = valid;
    }
  }
  return selection;
}

/** Toggle/select a chip. Single-select replaces; multi-select toggles. */
export function toggleQuickChip(
  category: MealCategory,
  selection: QuickChipSelection,
  groupId: string,
  chipId: string
): QuickChipSelection {
  const group = getQuickChipGroups(category).find((g) => g.id === groupId);
  if (!group || !group.chips.some((chip) => chip.id === chipId)) {
    return selection;
  }
  const next: QuickChipSelection = { ...selection };
  if (group.selection === 'single') {
    next[groupId] = [chipId];
  } else {
    const current = selection[groupId] ?? [group.baselineChipId];
    next[groupId] = current.includes(chipId)
      ? current.filter((id) => id !== chipId)
      : [...current, chipId];
  }
  return next;
}

function round1(n: number): number {
  const rounded = Math.round(n * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Total delta for a selection. Pass the meal's base totals so portion-style
 * chips (scaleFactor) scale with the actual meal.
 *
 * Order matters: fixed deltas (less rice, less oil, toppings…) describe the
 * whole meal as served, so they are added to the base totals first and the
 * portion factor then scales the adjusted total. E.g. base 800 kcal with
 * less-rice −130 eaten half gives (800 − 130) / 2 = 335, not 800 − 400 − 130.
 * Without base totals the portion chip falls back to its nominal delta.
 */
export function computeQuickChipDelta(
  category: MealCategory,
  selection: QuickChipSelection,
  baseTotals?: QuickChipDelta | null
): QuickChipDelta {
  const fixed: QuickChipDelta = { ...ZERO };
  let scaleFactor: number | null = null;
  for (const group of getQuickChipGroups(category)) {
    const selected = selection[group.id] ?? [group.baselineChipId];
    for (const chip of group.chips) {
      const isSelected = selected.includes(chip.id);
      let chipDelta: QuickChipDelta | null = null;
      if (isSelected && chip.scaleFactor !== undefined && baseTotals) {
        scaleFactor = (scaleFactor ?? 1) * chip.scaleFactor;
      } else if (isSelected) {
        chipDelta = chip.delta;
      } else if (group.selection === 'multi' && chip.absentDelta) {
        chipDelta = chip.absentDelta;
      }
      if (chipDelta) {
        fixed.calories += chipDelta.calories;
        fixed.proteinG += chipDelta.proteinG;
        fixed.carbsG += chipDelta.carbsG;
        fixed.fatG += chipDelta.fatG;
      }
    }
  }
  if (scaleFactor === null || !baseTotals || scaleFactor === 1) {
    return {
      calories: round1(fixed.calories),
      proteinG: round1(fixed.proteinG),
      carbsG: round1(fixed.carbsG),
      fatG: round1(fixed.fatG),
    };
  }
  const scaledDelta = (base: number, fixedDelta: number): number =>
    round1(scaleFactor * Math.max(0, base + fixedDelta) - base);
  return {
    calories: scaledDelta(baseTotals.calories, fixed.calories),
    proteinG: scaledDelta(baseTotals.proteinG, fixed.proteinG),
    carbsG: scaledDelta(baseTotals.carbsG, fixed.carbsG),
    fatG: scaledDelta(baseTotals.fatG, fixed.fatG),
  };
}

/** Apply a chip delta to meal totals, clamped so nothing goes below 0. */
export function applyQuickChipDelta(
  baseTotals: QuickChipDelta,
  chipDelta: QuickChipDelta
): QuickChipDelta {
  return {
    calories: round1(Math.max(0, baseTotals.calories + chipDelta.calories)),
    proteinG: round1(Math.max(0, baseTotals.proteinG + chipDelta.proteinG)),
    carbsG: round1(Math.max(0, baseTotals.carbsG + chipDelta.carbsG)),
    fatG: round1(Math.max(0, baseTotals.fatG + chipDelta.fatG)),
  };
}

export function isBaselineSelection(
  category: MealCategory,
  selection: QuickChipSelection
): boolean {
  const baseline = baselineSelection(getQuickChipGroups(category));
  return Object.keys(baseline).every((groupId) => {
    const a = [...(selection[groupId] ?? [])].sort();
    const b = [...baseline[groupId]].sort();
    return a.length === b.length && a.every((id, i) => id === b[i]);
  });
}
