import type { AnalyzedFoodItem, FoodAnalysisResponse } from '../schemas/analysis.js';
import type { MealItem } from '../schemas/meal.js';

export interface ScalableMealItem {
  baseCalories: number;
  baseProteinG: number;
  baseCarbsG: number;
  baseFatG: number;
  estimatedGrams?: number | null;
  quantityMultiplier: number;
}

export interface ScaledItemValues {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  estimatedGrams: number | null;
}

export interface MealTotals {
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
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
      'baseCalories' | 'baseProteinG' | 'baseCarbsG' | 'baseFatG' | 'quantityMultiplier'
    >
  >
): MealTotals {
  let calories = 0;
  let proteinG = 0;
  let carbsG = 0;
  let fatG = 0;

  for (const item of items) {
    const mult = item.quantityMultiplier;
    calories += item.baseCalories * mult;
    proteinG += item.baseProteinG * mult;
    carbsG += item.baseCarbsG * mult;
    fatG += item.baseFatG * mult;
  }

  return {
    totalCalories: round1(calories),
    totalProteinG: round1(proteinG),
    totalCarbsG: round1(carbsG),
    totalFatG: round1(fatG),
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

  for (const item of response.items) {
    totalCalories += item.calories;
    totalProteinG += item.proteinG;
    totalCarbsG += item.carbsG;
    totalFatG += item.fatG;
  }

  return {
    ...response,
    mealTitle,
    totalCalories: round1(totalCalories),
    totalProteinG: round1(totalProteinG),
    totalCarbsG: round1(totalCarbsG),
    totalFatG: round1(totalFatG),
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
    sortOrder: index,
  }));
}
