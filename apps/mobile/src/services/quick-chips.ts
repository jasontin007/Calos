import {
  defaultQuickChipSelection,
  getQuickChipGroups,
  MealCategorySchema,
  type MealCategory,
  type MealItemDraft,
  type QuickChipDelta,
  type QuickChipSelection,
} from '@calos/shared';
import { getAppMeta, setAppMeta } from '../db/repositories/profileRepo';
import type { DbClient } from '../db/client';

export const QUICK_CHIP_PREFS_META_KEY = 'quick_chip_prefs_v1';

export type QuickChipPrefs = Partial<
  Record<MealCategory, QuickChipSelection>
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Parse remembered chip preferences from app_meta. Stored data is untrusted
 * (older app versions, corrupted rows), so every category/group/chip id is
 * validated against the known chip definitions: single-select groups accept
 * a chip id string or a one-element string array, multi-select groups accept
 * a string array of valid chip ids. Anything invalid is dropped, which makes
 * the review screen fall back to baseline chips instead of crashing.
 */
export function parseQuickChipPrefs(raw: string | null): QuickChipPrefs {
  if (!raw) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
  if (!isRecord(parsed)) {
    return {};
  }
  const prefs: QuickChipPrefs = {};
  for (const category of MealCategorySchema.options) {
    const rawSelection = parsed[category];
    if (!isRecord(rawSelection)) {
      continue;
    }
    const selection: QuickChipSelection = {};
    for (const group of getQuickChipGroups(category)) {
      const rawValue = rawSelection[group.id];
      const validIds = new Set(group.chips.map((chip) => chip.id));
      if (group.selection === 'single') {
        const candidate = Array.isArray(rawValue) ? rawValue[0] : rawValue;
        if (typeof candidate === 'string' && validIds.has(candidate)) {
          selection[group.id] = [candidate];
        }
      } else if (Array.isArray(rawValue)) {
        selection[group.id] = [
          ...new Set(
            rawValue.filter(
              (id): id is string => typeof id === 'string' && validIds.has(id)
            )
          ),
        ];
      }
    }
    if (Object.keys(selection).length > 0) {
      prefs[category] = selection;
    }
  }
  return prefs;
}

export async function loadQuickChipPrefs(
  db: DbClient
): Promise<QuickChipPrefs> {
  try {
    return parseQuickChipPrefs(await getAppMeta(db, QUICK_CHIP_PREFS_META_KEY));
  } catch {
    return {};
  }
}

/** Persist the selection for one category, keeping other categories intact. */
export async function saveQuickChipPreference(
  db: DbClient,
  category: MealCategory,
  selection: QuickChipSelection
): Promise<void> {
  const prefs = await loadQuickChipPrefs(db);
  prefs[category] = selection;
  await setAppMeta(db, QUICK_CHIP_PREFS_META_KEY, JSON.stringify(prefs));
}

/**
 * Initial selection for the review screen: remembered preference overlaid on
 * baseline chips, plus which groups came from memory (for the hint label).
 */
export function initialQuickChipSelection(
  category: MealCategory,
  prefs: QuickChipPrefs
): { selection: QuickChipSelection; rememberedGroups: string[] } {
  const preference = prefs[category] ?? null;
  const selection = defaultQuickChipSelection(category, preference);
  const baseline = defaultQuickChipSelection(category, null);
  const rememberedGroups = Object.keys(baseline).filter((groupId) => {
    const a = [...(selection[groupId] ?? [])].sort().join(',');
    const b = [...(baseline[groupId] ?? [])].sort().join(',');
    return a !== b;
  });
  return { selection, rememberedGroups };
}

function round1(n: number): number {
  const rounded = Math.round(n * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Bake a chip delta into item base values for saving/refining, so stored
 * totals match what the review screen showed. The delta is applied to the
 * largest item first (by scaled calories), spilling to the next items if a
 * field would go below zero. Quantity multipliers are respected by working
 * in scaled space and converting back to base values.
 */
export function applyChipDeltaToItems(
  items: readonly MealItemDraft[],
  chipDelta: QuickChipDelta
): MealItemDraft[] {
  const result = items.map((item) => ({ ...item }));
  if (result.length === 0) {
    return result;
  }
  // A non-finite or non-positive multiplier is corrupt data; treat it as 1
  // consistently for both the spill order and the delta math below.
  const safeMultiplier = (item: MealItemDraft): number =>
    Number.isFinite(item.quantityMultiplier) && item.quantityMultiplier > 0
      ? item.quantityMultiplier
      : 1;
  const order = result
    .map((item, index) => ({
      index,
      scaledCalories: item.baseCalories * safeMultiplier(item),
    }))
    .sort((a, b) => b.scaledCalories - a.scaledCalories)
    .map((entry) => entry.index);

  const fields = [
    ['baseCalories', chipDelta.calories],
    ['baseProteinG', chipDelta.proteinG],
    ['baseCarbsG', chipDelta.carbsG],
    ['baseFatG', chipDelta.fatG],
  ] as const;

  for (const [field, delta] of fields) {
    let remaining = delta;
    for (const index of order) {
      if (remaining === 0) {
        break;
      }
      const item = result[index];
      const mult = safeMultiplier(item);
      const scaled = item[field] * mult;
      const nextScaled = Math.max(0, scaled + remaining);
      remaining = round1(remaining - (nextScaled - scaled));
      item[field] = round1(nextScaled / mult);
    }
  }
  return result;
}
