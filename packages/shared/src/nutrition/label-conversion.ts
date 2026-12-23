import type {
  LabelAmountUnit,
  LabelAnalysisResponse,
} from '../schemas/label.js';
import { round1 } from './meal-math.js';

/**
 * Pure portion conversion for transcribed nutrition labels.
 *
 * Everything is expressed as a `factor`: multiples of the label's basis
 * amount (100g / 100ml / one serving). Eating the whole 200g pack of a
 * per-100g label is factor 2; eating half a serving is factor 0.5.
 *
 * Unknown stays unknown: a nutrient the label did not print is null at
 * every factor, never 0.
 */

export interface LabelBasisAmount {
  amount: number;
  unit: LabelAmountUnit;
}

export interface ScaledLabelNutrition {
  /** Factor relative to the basis amount that produced these values. */
  factor: number;
  calories: number;
  proteinG: number | null;
  carbsG: number | null;
  sugarG: number | null;
  fatG: number | null;
  sodiumMg: number | null;
  /** Amount eaten in g/ml, when the basis amount is known. */
  consumedAmount: number | null;
  consumedUnit: LabelAmountUnit | null;
}

const MAX_LABEL_FACTOR = 100;

function isUsableLabel(
  label: LabelAnalysisResponse
): label is LabelAnalysisResponse & { basis: NonNullable<LabelAnalysisResponse['basis']>; calories: number } {
  return label.status === 'ok' && label.basis !== null && label.calories !== null;
}

function clampFactor(factor: number): number | null {
  if (!Number.isFinite(factor) || factor <= 0) {
    return null;
  }
  return Math.min(MAX_LABEL_FACTOR, factor);
}

/** The amount one set of label values refers to (100g, 100ml, or a serving). */
export function labelBasisAmount(
  label: LabelAnalysisResponse
): LabelBasisAmount | null {
  if (!isUsableLabel(label)) {
    return null;
  }
  if (label.basis === 'per_100g') {
    return { amount: 100, unit: 'g' };
  }
  if (label.basis === 'per_100ml') {
    return { amount: 100, unit: 'ml' };
  }
  if (label.servingSize !== null && label.servingSize > 0) {
    return { amount: label.servingSize, unit: label.servingUnit ?? 'g' };
  }
  return null;
}

/**
 * Factor for eating the whole package, or null when it cannot be derived
 * from printed numbers (no net content, unit mismatch with the basis, or
 * a per-serving label with neither servings-per-package nor a serving
 * size to divide the net content by). Never guessed from density.
 */
export function labelPackageFactor(
  label: LabelAnalysisResponse
): number | null {
  if (!isUsableLabel(label)) {
    return null;
  }
  if (label.basis === 'per_serving') {
    if (label.servingsPerPackage !== null && label.servingsPerPackage > 0) {
      return clampFactor(label.servingsPerPackage);
    }
    const basis = labelBasisAmount(label);
    // g and ml are never interchanged: an explicit unit mismatch, or
    // an unknown net-content unit, keeps the package factor unknown
    // instead of assuming a density of 1.
    if (
      basis &&
      label.netContent !== null &&
      label.netContent > 0 &&
      label.netContentUnit === basis.unit
    ) {
      return clampFactor(label.netContent / basis.amount);
    }
    return null;
  }
  const basis = labelBasisAmount(label);
  if (
    basis &&
    label.netContent !== null &&
    label.netContent > 0 &&
    label.netContentUnit === basis.unit
  ) {
    return clampFactor(label.netContent / basis.amount);
  }
  return null;
}

/** Whole-package amount in g/ml when derivable, else null. */
export function labelPackageAmount(
  label: LabelAnalysisResponse
): LabelBasisAmount | null {
  const basis = labelBasisAmount(label);
  const factor = labelPackageFactor(label);
  if (!basis || factor === null) {
    return null;
  }
  return { amount: round1(basis.amount * factor), unit: basis.unit };
}

/**
 * Factor for eating a fraction (0.25 / 0.5 / 1 …) of the whole package.
 * Null when the package size is unknown — the UI then offers
 * basis-amount choices (e.g. 50g / 100g / 200g) instead of fractions.
 */
export function labelFactorForPackageFraction(
  label: LabelAnalysisResponse,
  fraction: number
): number | null {
  const packageFactor = labelPackageFactor(label);
  if (packageFactor === null || !Number.isFinite(fraction) || fraction <= 0) {
    return null;
  }
  return clampFactor(packageFactor * Math.min(fraction, MAX_LABEL_FACTOR));
}

/** Factor for eating `amount` g/ml (or `amount` servings when per-serving size unknown is not supported). */
export function labelFactorForAmount(
  label: LabelAnalysisResponse,
  amount: number
): number | null {
  const basis = labelBasisAmount(label);
  if (!basis || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }
  return clampFactor(amount / basis.amount);
}

function scaleNullable(value: number | null, factor: number): number | null {
  return value === null ? null : round1(value * factor);
}

/**
 * Convert label values to the portion actually eaten.
 * Returns null for unclear labels or a non-positive factor — callers
 * must show a retake prompt rather than any number.
 */
export function scaleLabelNutrition(
  label: LabelAnalysisResponse,
  factor: number
): ScaledLabelNutrition | null {
  if (!isUsableLabel(label)) {
    return null;
  }
  const clamped = clampFactor(factor);
  if (clamped === null) {
    return null;
  }
  const basis = labelBasisAmount(label);
  return {
    factor: clamped,
    calories: round1(label.calories * clamped),
    proteinG: scaleNullable(label.proteinG, clamped),
    carbsG: scaleNullable(label.carbsG, clamped),
    sugarG: scaleNullable(label.sugarG, clamped),
    fatG: scaleNullable(label.fatG, clamped),
    sodiumMg:
      label.sodiumMg === null ? null : Math.round(label.sodiumMg * clamped),
    consumedAmount: basis ? round1(basis.amount * clamped) : null,
    consumedUnit: basis ? basis.unit : null,
  };
}
