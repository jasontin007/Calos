import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_MULTIPLIERS,
  MACRO_SPLITS,
  calculateBmr,
  calculateMacroTargets,
  calculateNutritionTargets,
} from '../nutrition/tdee.js';

describe('tdee nutrition calculations', () => {
  it('computes Mifflin-St Jeor BMR accurately for male, female, and other', () => {
    const base = { age: 28, heightCm: 170, weightKg: 68 };
    // 10*68 + 6.25*170 - 5*28 = 680 + 1062.5 - 140 = 1602.5
    expect(calculateBmr({ ...base, gender: 'male' })).toBeCloseTo(1607.5, 5);
    expect(calculateBmr({ ...base, gender: 'female' })).toBeCloseTo(1441.5, 5);
    expect(calculateBmr({ ...base, gender: 'other' })).toBeCloseTo(1524.5, 5);
  });

  it('applies all 5 activity multipliers accurately for maintenance', () => {
    const profile = {
      gender: 'male' as const,
      age: 30,
      heightCm: 175,
      weightKg: 70,
      goalType: 'maintain' as const,
    };
    const bmr = calculateBmr(profile); // 700 + 1093.75 - 150 + 5 = 1648.75

    expect(ACTIVITY_MULTIPLIERS).toEqual({
      sedentary: 1.2,
      light: 1.375,
      moderate: 1.55,
      active: 1.725,
      very_active: 1.9,
    });

    for (const [level, mult] of Object.entries(ACTIVITY_MULTIPLIERS)) {
      const result = calculateNutritionTargets({
        ...profile,
        activityLevel: level as keyof typeof ACTIVITY_MULTIPLIERS,
      });
      expect(result.bmr).toBe(Math.round(bmr));
      expect(result.tdee).toBe(Math.round(bmr * mult));
      expect(result.targetCalories).toBe(result.tdee);
      expect(result.floorApplied).toBe(false);
    }
  });

  it('computes lose, maintain, and lean gain targets with clamped gain surplus', () => {
    const base = {
      gender: 'male' as const,
      age: 28,
      heightCm: 175,
      weightKg: 75,
      activityLevel: 'moderate' as const,
    };

    const lose = calculateNutritionTargets({
      ...base,
      goalType: 'lose',
      weeklyRateKg: 0.5, // -550 kcal/day
    });
    expect(lose.targetCalories).toBe(lose.tdee - 550);

    const maintain = calculateNutritionTargets({
      ...base,
      goalType: 'maintain',
    });
    expect(maintain.targetCalories).toBe(maintain.tdee);

    const gainLow = calculateNutritionTargets({
      ...base,
      goalType: 'gain',
      weeklyRateKg: 0.1, // clamped to +250
    });
    expect(gainLow.targetCalories).toBe(gainLow.tdee + 250);

    const gainMid = calculateNutritionTargets({
      ...base,
      goalType: 'gain',
      weeklyRateKg: 0.25, // +275 kcal/day
    });
    expect(gainMid.targetCalories).toBe(gainMid.tdee + 275);

    const gainHigh = calculateNutritionTargets({
      ...base,
      goalType: 'gain',
      weeklyRateKg: 1.0, // clamped to +350
    });
    expect(gainHigh.targetCalories).toBe(gainHigh.tdee + 350);
  });

  it('enforces 1200 kcal floor for female and 1500 kcal floor for male and other', () => {
    const female = calculateNutritionTargets({
      gender: 'female',
      age: 45,
      heightCm: 155,
      weightKg: 48,
      activityLevel: 'sedentary',
      goalType: 'lose',
      weeklyRateKg: 1.0,
    });
    expect(female.targetCalories).toBe(1200);
    expect(female.floorApplied).toBe(true);

    const male = calculateNutritionTargets({
      gender: 'male',
      age: 45,
      heightCm: 165,
      weightKg: 58,
      activityLevel: 'sedentary',
      goalType: 'lose',
      weeklyRateKg: 1.0,
    });
    expect(male.targetCalories).toBe(1500);
    expect(male.floorApplied).toBe(true);

    const other = calculateNutritionTargets({
      gender: 'other',
      age: 45,
      heightCm: 162,
      weightKg: 54,
      activityLevel: 'sedentary',
      goalType: 'lose',
      weeklyRateKg: 1.0,
    });
    expect(other.targetCalories).toBe(1500);
    expect(other.floorApplied).toBe(true);
  });

  it('respects manual override targets without applying safety floors', () => {
    const manualWithDerivedMacros = calculateNutritionTargets({
      gender: 'male',
      age: 30,
      heightCm: 175,
      weightKg: 70,
      activityLevel: 'moderate',
      goalType: 'lose',
      isManualOverride: true,
      manualTargets: {
        targetCalories: 1350,
      },
    });
    expect(manualWithDerivedMacros.targetCalories).toBe(1350);
    expect(manualWithDerivedMacros.floorApplied).toBe(false);
    expect(manualWithDerivedMacros.targetProteinG).toBe(Math.round((1350 * 0.3) / 4));
    expect(manualWithDerivedMacros.targetCarbsG).toBe(Math.round((1350 * 0.4) / 4));
    expect(manualWithDerivedMacros.targetFatG).toBe(Math.round((1350 * 0.3) / 9));

    const manualExplicitMacros = calculateNutritionTargets({
      gender: 'female',
      age: 26,
      heightCm: 162,
      weightKg: 55,
      activityLevel: 'light',
      goalType: 'gain',
      isManualOverride: true,
      manualTargets: {
        targetCalories: 2300,
        targetProteinG: 160,
        targetCarbsG: 260,
        targetFatG: 70,
      },
    });
    expect(manualExplicitMacros.targetCalories).toBe(2300);
    expect(manualExplicitMacros.targetProteinG).toBe(160);
    expect(manualExplicitMacros.targetCarbsG).toBe(260);
    expect(manualExplicitMacros.targetFatG).toBe(70);
    expect(manualExplicitMacros.floorApplied).toBe(false);
  });

  it('falls back safely when manualTargets contains non-finite values (NaN / Infinity)', () => {
    const baseInput = {
      gender: 'male' as const,
      age: 30,
      heightCm: 175,
      weightKg: 70,
      activityLevel: 'moderate' as const,
      goalType: 'maintain' as const,
    };
    const expectedComputed = calculateNutritionTargets(baseInput);

    const nanCalories = calculateNutritionTargets({
      ...baseInput,
      isManualOverride: true,
      manualTargets: {
        targetCalories: Number.NaN,
        targetProteinG: 150,
      },
    });
    expect(nanCalories).toEqual(expectedComputed);
    expect(Number.isFinite(nanCalories.targetCalories)).toBe(true);

    const infCalories = calculateNutritionTargets({
      ...baseInput,
      isManualOverride: true,
      manualTargets: {
        targetCalories: Number.POSITIVE_INFINITY,
      },
    });
    expect(infCalories).toEqual(expectedComputed);

    const nanMacros = calculateNutritionTargets({
      ...baseInput,
      isManualOverride: true,
      manualTargets: {
        targetCalories: 2000,
        targetProteinG: Number.NaN,
        targetCarbsG: Number.POSITIVE_INFINITY,
        targetFatG: Number.NEGATIVE_INFINITY,
      },
    });
    expect(nanMacros.targetCalories).toBe(2000);
    expect(nanMacros.targetProteinG).toBe(125);
    expect(nanMacros.targetCarbsG).toBe(225);
    expect(nanMacros.targetFatG).toBe(67);
    expect(nanMacros.floorApplied).toBe(false);
  });

  it('calculates macro splits accurately for lose (30/40/30), maintain (25/45/30), and gain (25/50/25)', () => {
    expect(MACRO_SPLITS.lose).toEqual({ protein: 0.3, carbs: 0.4, fat: 0.3 });
    expect(MACRO_SPLITS.maintain).toEqual({ protein: 0.25, carbs: 0.45, fat: 0.3 });
    expect(MACRO_SPLITS.gain).toEqual({ protein: 0.25, carbs: 0.5, fat: 0.25 });

    // 2000 kcal lose: P = 600/4 = 150g, C = 800/4 = 200g, F = 600/9 = 67g
    expect(calculateMacroTargets(2000, 'lose')).toEqual({
      targetProteinG: 150,
      targetCarbsG: 200,
      targetFatG: 67,
    });

    // 2000 kcal maintain: P = 500/4 = 125g, C = 900/4 = 225g, F = 600/9 = 67g
    expect(calculateMacroTargets(2000, 'maintain')).toEqual({
      targetProteinG: 125,
      targetCarbsG: 225,
      targetFatG: 67,
    });

    // 2000 kcal gain: P = 500/4 = 125g, C = 1000/4 = 250g, F = 500/9 = 56g
    expect(calculateMacroTargets(2000, 'gain')).toEqual({
      targetProteinG: 125,
      targetCarbsG: 250,
      targetFatG: 56,
    });
  });
});
