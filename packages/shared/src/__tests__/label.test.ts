import { describe, expect, it } from 'vitest';
import {
  LabelAnalysisResponseSchema,
  labelBasisAmount,
  labelFactorForAmount,
  labelFactorForPackageFraction,
  labelPackageAmount,
  labelPackageFactor,
  scaleLabelNutrition,
  type LabelAnalysisResponse,
} from '../index.js';

function makeLabel(
  overrides: Partial<LabelAnalysisResponse> = {}
): LabelAnalysisResponse {
  return LabelAnalysisResponseSchema.parse({
    status: 'ok',
    sourceKind: 'photo_label',
    productName: '燕麥餅乾',
    basis: 'per_100g',
    servingSize: null,
    servingUnit: null,
    servingsPerPackage: null,
    netContent: 200,
    netContentUnit: 'g',
    calories: 450,
    proteinG: 6,
    carbsG: 65,
    sugarG: 18,
    fatG: 18,
    sodiumMg: 320,
    suggestedMealType: 'snack',
    confidence: 'high',
    ...overrides,
  });
}

describe('LabelAnalysisResponseSchema', () => {
  it('parses a per-100g label with sugar and sodium', () => {
    const label = makeLabel();
    expect(label.basis).toBe('per_100g');
    expect(label.sugarG).toBe(18);
    expect(label.sodiumMg).toBe(320);
  });

  it('defaults missing optional nutrients to null, not 0', () => {
    const label = LabelAnalysisResponseSchema.parse({
      status: 'ok',
      basis: 'per_100ml',
      calories: 42,
    });
    expect(label.sourceKind).toBe('photo_label');
    expect(label.productName).toBeNull();
    expect(label.proteinG).toBeNull();
    expect(label.sugarG).toBeNull();
    expect(label.sodiumMg).toBeNull();
    expect(label.netContent).toBeNull();
  });

  it('rejects ok without basis or calories (must be unclear instead)', () => {
    expect(
      LabelAnalysisResponseSchema.safeParse({ status: 'ok', calories: 100 })
        .success
    ).toBe(false);
    expect(
      LabelAnalysisResponseSchema.safeParse({
        status: 'ok',
        basis: 'per_100g',
        calories: null,
      }).success
    ).toBe(false);
  });

  it('parses unclear with all numbers null', () => {
    const label = LabelAnalysisResponseSchema.parse({ status: 'unclear' });
    expect(label.basis).toBeNull();
    expect(label.calories).toBeNull();
  });

  it('rejects negative nutrients', () => {
    expect(
      LabelAnalysisResponseSchema.safeParse({
        status: 'ok',
        basis: 'per_100g',
        calories: 100,
        sugarG: -1,
      }).success
    ).toBe(false);
  });
});

describe('label portion conversion', () => {
  it('per_100g with net content: quarter / half / whole package', () => {
    const label = makeLabel();
    expect(labelPackageFactor(label)).toBe(2);
    expect(labelPackageAmount(label)).toEqual({ amount: 200, unit: 'g' });

    const quarter = scaleLabelNutrition(
      label,
      labelFactorForPackageFraction(label, 0.25)!
    );
    expect(quarter).toMatchObject({
      calories: 225,
      proteinG: 3,
      carbsG: 32.5,
      sugarG: 9,
      fatG: 9,
      sodiumMg: 160,
      consumedAmount: 50,
      consumedUnit: 'g',
    });

    const half = scaleLabelNutrition(
      label,
      labelFactorForPackageFraction(label, 0.5)!
    );
    expect(half?.calories).toBe(450);
    expect(half?.consumedAmount).toBe(100);

    const whole = scaleLabelNutrition(
      label,
      labelFactorForPackageFraction(label, 1)!
    );
    expect(whole?.calories).toBe(900);
    expect(whole?.sugarG).toBe(36);
    expect(whole?.sodiumMg).toBe(640);
  });

  it('per_100ml drink: slider fraction of a 500ml bottle', () => {
    const label = makeLabel({
      basis: 'per_100ml',
      netContent: 500,
      netContentUnit: 'ml',
      calories: 42,
      sugarG: 10.6,
      sodiumMg: 8,
    });
    const scaled = scaleLabelNutrition(
      label,
      labelFactorForPackageFraction(label, 0.6)!
    );
    expect(scaled?.consumedAmount).toBe(300);
    expect(scaled?.consumedUnit).toBe('ml');
    expect(scaled?.calories).toBe(126);
    expect(scaled?.sugarG).toBe(31.8);
    expect(scaled?.sodiumMg).toBe(24);
  });

  it('per_serving with servings per package', () => {
    const label = makeLabel({
      basis: 'per_serving',
      servingSize: 30,
      servingUnit: 'g',
      servingsPerPackage: 4,
      netContent: 120,
      netContentUnit: 'g',
      calories: 150,
      sugarG: 5,
      sodiumMg: 90,
    });
    expect(labelBasisAmount(label)).toEqual({ amount: 30, unit: 'g' });
    expect(labelPackageFactor(label)).toBe(4);
    const half = scaleLabelNutrition(
      label,
      labelFactorForPackageFraction(label, 0.5)!
    );
    expect(half?.calories).toBe(300);
    expect(half?.consumedAmount).toBe(60);
    // Two servings by amount
    expect(labelFactorForAmount(label, 60)).toBe(2);
  });

  it('per_serving derives package factor from net content / serving size', () => {
    const label = makeLabel({
      basis: 'per_serving',
      servingSize: 250,
      servingUnit: 'ml',
      servingsPerPackage: null,
      netContent: 1000,
      netContentUnit: 'ml',
      calories: 110,
    });
    expect(labelPackageFactor(label)).toBe(4);
  });

  it('missing net content: no package fraction, basis amount still works', () => {
    const label = makeLabel({ netContent: null, netContentUnit: null });
    expect(labelPackageFactor(label)).toBeNull();
    expect(labelFactorForPackageFraction(label, 0.5)).toBeNull();
    expect(labelPackageAmount(label)).toBeNull();
    // Fallback: choose an amount against the 100g basis.
    const scaled = scaleLabelNutrition(label, labelFactorForAmount(label, 50)!);
    expect(scaled?.calories).toBe(225);
    expect(scaled?.consumedAmount).toBe(50);
  });

  it('unit mismatch (per_100g but net in ml) does not invent density', () => {
    const label = makeLabel({ netContent: 500, netContentUnit: 'ml' });
    expect(labelPackageFactor(label)).toBeNull();
  });

  it('per_serving without serving size: factor still scales, amount unknown', () => {
    const label = makeLabel({
      basis: 'per_serving',
      servingSize: null,
      servingUnit: null,
      servingsPerPackage: null,
      netContent: null,
      netContentUnit: null,
      calories: 200,
    });
    expect(labelBasisAmount(label)).toBeNull();
    expect(labelPackageFactor(label)).toBeNull();
    const scaled = scaleLabelNutrition(label, 0.5);
    expect(scaled?.calories).toBe(100);
    expect(scaled?.consumedAmount).toBeNull();
  });

  it('unknown nutrients stay null at every portion', () => {
    const label = makeLabel({ sugarG: null, sodiumMg: null, proteinG: null });
    const scaled = scaleLabelNutrition(label, 2);
    expect(scaled?.sugarG).toBeNull();
    expect(scaled?.sodiumMg).toBeNull();
    expect(scaled?.proteinG).toBeNull();
    expect(scaled?.calories).toBe(900);
  });

  it('unclear label never produces numbers', () => {
    const label = LabelAnalysisResponseSchema.parse({ status: 'unclear' });
    expect(scaleLabelNutrition(label, 1)).toBeNull();
    expect(labelPackageFactor(label)).toBeNull();
    expect(labelBasisAmount(label)).toBeNull();
  });

  it('clamps absurd factors and rejects non-positive ones', () => {
    const label = makeLabel();
    expect(scaleLabelNutrition(label, 0)).toBeNull();
    expect(scaleLabelNutrition(label, -1)).toBeNull();
    expect(scaleLabelNutrition(label, Number.NaN)).toBeNull();
    expect(scaleLabelNutrition(label, 100000)?.factor).toBe(100);
  });

  it('rounds grams to 0.1 and sodium to whole mg', () => {
    const label = makeLabel({ calories: 333, sugarG: 10.05, sodiumMg: 101 });
    const scaled = scaleLabelNutrition(label, 0.5);
    expect(scaled?.calories).toBe(166.5);
    expect(scaled?.sodiumMg).toBe(51);
  });
});

describe('g/ml are never interchanged (review fixes)', () => {
  it('per_100ml label with net content in g: package factor unknown', () => {
    const label = makeLabel({
      basis: 'per_100ml',
      netContent: 500,
      netContentUnit: 'g',
      calories: 42,
    });
    expect(labelPackageFactor(label)).toBeNull();
    expect(labelFactorForPackageFraction(label, 0.5)).toBeNull();
  });

  it('per_serving ml serving with net content in g: unknown, no density guess', () => {
    const label = makeLabel({
      basis: 'per_serving',
      servingSize: 250,
      servingUnit: 'ml',
      servingsPerPackage: null,
      netContent: 1000,
      netContentUnit: 'g',
      calories: 110,
    });
    expect(labelPackageFactor(label)).toBeNull();
  });

  it('unknown net content unit: package factor unknown even if amounts divide', () => {
    const per100 = makeLabel({ netContent: 200, netContentUnit: null });
    expect(labelPackageFactor(per100)).toBeNull();
    const perServing = makeLabel({
      basis: 'per_serving',
      servingSize: 30,
      servingUnit: 'g',
      servingsPerPackage: null,
      netContent: 120,
      netContentUnit: null,
      calories: 150,
    });
    expect(labelPackageFactor(perServing)).toBeNull();
  });
});
