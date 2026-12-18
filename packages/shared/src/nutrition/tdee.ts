import type { ActivityLevel, Gender, GoalType } from '../schemas/profile.js';

export const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

export const SAFETY_FLOOR_CALORIES: Record<Gender, number> = {
  female: 1200,
  male: 1500,
  other: 1500,
};

export interface MacroSplit {
  protein: number;
  carbs: number;
  fat: number;
}

export const MACRO_SPLITS: Record<GoalType, MacroSplit> = {
  lose: { protein: 0.3, carbs: 0.4, fat: 0.3 },
  maintain: { protein: 0.25, carbs: 0.45, fat: 0.3 },
  gain: { protein: 0.25, carbs: 0.5, fat: 0.25 },
};

export const KCAL_PER_KG_BODY_FAT = 7700;

export interface BmrInput {
  gender: Gender;
  age: number;
  heightCm: number;
  weightKg: number;
}

export interface NutritionTargetInput extends BmrInput {
  activityLevel: ActivityLevel;
  goalType: GoalType;
  weeklyRateKg?: number;
  isManualOverride?: boolean;
  manualTargets?: {
    targetCalories: number;
    targetProteinG?: number;
    targetCarbsG?: number;
    targetFatG?: number;
  };
}

export interface NutritionTargetsResult {
  bmr: number;
  tdee: number;
  targetCalories: number;
  targetProteinG: number;
  targetCarbsG: number;
  targetFatG: number;
  floorApplied: boolean;
}

export function calculateBmr(input: BmrInput): number {
  const base = 10 * input.weightKg + 6.25 * input.heightCm - 5 * input.age;
  if (input.gender === 'male') {
    return base + 5;
  }
  if (input.gender === 'female') {
    return base - 161;
  }
  return base - 78;
}

export function calculateMacroTargets(
  targetCalories: number,
  goalType: GoalType
): {
  targetProteinG: number;
  targetCarbsG: number;
  targetFatG: number;
} {
  const split = MACRO_SPLITS[goalType];
  return {
    targetProteinG: Math.round((targetCalories * split.protein) / 4),
    targetCarbsG: Math.round((targetCalories * split.carbs) / 4),
    targetFatG: Math.round((targetCalories * split.fat) / 9),
  };
}

export function calculateNutritionTargets(
  input: NutritionTargetInput
): NutritionTargetsResult {
  const rawBmr = calculateBmr(input);
  const bmr = Math.round(rawBmr);
  const tdee = Math.round(rawBmr * ACTIVITY_MULTIPLIERS[input.activityLevel]);

  if (
    input.isManualOverride &&
    input.manualTargets &&
    Number.isFinite(input.manualTargets.targetCalories)
  ) {
    const manualCalories = Math.max(1, Math.round(input.manualTargets.targetCalories));
    const derivedMacros = calculateMacroTargets(manualCalories, input.goalType);
    return {
      bmr,
      tdee,
      targetCalories: manualCalories,
      targetProteinG:
        input.manualTargets.targetProteinG !== undefined &&
        Number.isFinite(input.manualTargets.targetProteinG)
          ? Math.max(0, Math.round(input.manualTargets.targetProteinG))
          : derivedMacros.targetProteinG,
      targetCarbsG:
        input.manualTargets.targetCarbsG !== undefined &&
        Number.isFinite(input.manualTargets.targetCarbsG)
          ? Math.max(0, Math.round(input.manualTargets.targetCarbsG))
          : derivedMacros.targetCarbsG,
      targetFatG:
        input.manualTargets.targetFatG !== undefined &&
        Number.isFinite(input.manualTargets.targetFatG)
          ? Math.max(0, Math.round(input.manualTargets.targetFatG))
          : derivedMacros.targetFatG,
      floorApplied: false,
    };
  }

  const weeklyRateKg = Math.max(0, input.weeklyRateKg ?? 0.5);
  const dailyDelta = (weeklyRateKg * KCAL_PER_KG_BODY_FAT) / 7;

  let rawTarget: number;
  if (input.goalType === 'lose') {
    rawTarget = tdee - dailyDelta;
  } else if (input.goalType === 'gain') {
    const leanSurplus = Math.min(Math.max(dailyDelta, 250), 350);
    rawTarget = tdee + leanSurplus;
  } else {
    rawTarget = tdee;
  }

  const roundedTarget = Math.round(rawTarget);
  const safetyFloor = SAFETY_FLOOR_CALORIES[input.gender];
  const floorApplied = roundedTarget < safetyFloor;
  const targetCalories = Math.max(safetyFloor, roundedTarget);
  const macros = calculateMacroTargets(targetCalories, input.goalType);

  return {
    bmr,
    tdee,
    targetCalories,
    ...macros,
    floorApplied,
  };
}
