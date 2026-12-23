import type { AnalyzedFoodItem, FoodAnalysisResponse } from '../schemas/analysis.js';
import type { MealItem } from '../schemas/meal.js';

export interface ScalableMealItem {
  baseCalories: number;
  baseProteinG: number;
  baseCarbsG: number;
  baseFatG: number;
  /** Null/undefined = unknown (not on a label); never counted as 0. */
  baseSugarG?: number | null;
  baseSodiumMg?: number | null;
  estimatedGrams?: number | null;
  quantityMultiplier: number;
}

export interface ScaledItemValues {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  sugarG: number | null;
  sodiumMg: number | null;
  estimatedGrams: number | null;
}

export interface MealTotals {
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  /** Sum of known item values; null when no item carries the nutrient. */
  totalSugarG: number | null;
  totalSodiumMg: number | null;
}

export function round1(n: number): number {
  const rounded = Math.round(n * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

export function computeScaledItemValues(item: ScalableMealItem): ScaledItemValues {
  const mult = item.quantityMultiplier;
  return {
    calories: round1(item.baseCalories * mult),
    proteinG: round1(item.baseProteinG * mult),
    carbsG: round1(item.baseCarbsG * mult),
    fatG: round1(item.baseFatG * mult),
    sugarG:
      item.baseSugarG !== null && item.baseSugarG !== undefined
        ? round1(item.baseSugarG * mult)
        : null,
    sodiumMg:
      item.baseSodiumMg !== null && item.baseSodiumMg !== undefined
        ? Math.round(item.baseSodiumMg * mult)
        : null,
    estimatedGrams:
      item.estimatedGrams !== null && item.estimatedGrams !== undefined
        ? round1(item.estimatedGrams * mult)
        : null,
  };
}

export function computeMealTotals(
  items: ReadonlyArray<
    Pick<
      ScalableMealItem,
      | 'baseCalories'
      | 'baseProteinG'
      | 'baseCarbsG'
      | 'baseFatG'
      | 'baseSugarG'
      | 'baseSodiumMg'
      | 'quantityMultiplier'
    >
  >
): MealTotals {
  let calories = 0;
  let proteinG = 0;
  let carbsG = 0;
  let fatG = 0;
  let sugarG: number | null = null;
  let sodiumMg: number | null = null;

  for (const item of items) {
    const mult = item.quantityMultiplier;
    calories += item.baseCalories * mult;
    proteinG += item.baseProteinG * mult;
    carbsG += item.baseCarbsG * mult;
    fatG += item.baseFatG * mult;
    if (item.baseSugarG !== null && item.baseSugarG !== undefined) {
      sugarG = (sugarG ?? 0) + item.baseSugarG * mult;
    }
    if (item.baseSodiumMg !== null && item.baseSodiumMg !== undefined) {
      sodiumMg = (sodiumMg ?? 0) + item.baseSodiumMg * mult;
    }
  }

  return {
    totalCalories: round1(calories),
    totalProteinG: round1(proteinG),
    totalCarbsG: round1(carbsG),
    totalFatG: round1(fatG),
    totalSugarG: sugarG === null ? null : round1(sugarG),
    totalSodiumMg: sodiumMg === null ? null : Math.round(sodiumMg),
  };
}

export function recomputeAnalysisTotals(
  response: FoodAnalysisResponse
): FoodAnalysisResponse {
  const trimmedTitle = response.mealTitle.trim();

  if (response.status === 'not_food') {
    return {
      ...response,
      mealTitle: trimmedTitle.length > 0 ? trimmedTitle : 'Not food',
      items: [],
      totalCalories: 0,
      totalProteinG: 0,
      totalCarbsG: 0,
      totalFatG: 0,
      totalSugarG: null,
      totalSodiumMg: null,
    };
  }

  const mealTitle =
    trimmedTitle.length > 0
      ? trimmedTitle
      : response.status === 'unclear'
        ? 'Unclear image'
        : trimmedTitle;

  let totalCalories = 0;
  let totalProteinG = 0;
  let totalCarbsG = 0;
  let totalFatG = 0;
  let totalSugarG: number | null = null;
  let totalSodiumMg: number | null = null;

  for (const item of response.items) {
    totalCalories += item.calories;
    totalProteinG += item.proteinG;
    totalCarbsG += item.carbsG;
    totalFatG += item.fatG;
    if (item.sugarG !== null && item.sugarG !== undefined) {
      totalSugarG = (totalSugarG ?? 0) + item.sugarG;
    }
    if (item.sodiumMg !== null && item.sodiumMg !== undefined) {
      totalSodiumMg = (totalSodiumMg ?? 0) + item.sodiumMg;
    }
  }

  return {
    ...response,
    mealTitle,
    totalCalories: round1(totalCalories),
    totalProteinG: round1(totalProteinG),
    totalCarbsG: round1(totalCarbsG),
    totalFatG: round1(totalFatG),
    totalSugarG: totalSugarG === null ? null : round1(totalSugarG),
    totalSodiumMg: totalSodiumMg === null ? null : Math.round(totalSodiumMg),
  };
}

export function analyzedItemsToMealItems(
  mealId: string,
  items: ReadonlyArray<AnalyzedFoodItem>,
  createId: () => string
): MealItem[] {
  return items.map((item, index) => ({
    id: createId(),
    mealId,
    name: item.name,
    portionLabel: item.portionLabel,
    estimatedGrams: item.estimatedGrams,
    quantityMultiplier: 1.0,
    baseCalories: item.calories,
    baseProteinG: item.proteinG,
    baseCarbsG: item.carbsG,
    baseFatG: item.fatG,
    baseSugarG: item.sugarG ?? null,
    baseSodiumMg: item.sodiumMg ?? null,
    sortOrder: index,
  }));
}
