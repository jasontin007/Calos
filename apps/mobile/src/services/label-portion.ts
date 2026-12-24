import {
  labelBasisAmount,
  labelFactorForAmount,
  labelFactorForPackageFraction,
  labelPackageAmount,
  scaleLabelNutrition,
  type LabelAnalysisResponse,
  type Locale,
  type MealItemDraft,
} from '@calos/shared';

/**
 * Portion selection for a transcribed nutrition label.
 *
 * The mode depends on what the label actually printed:
 * - 'package': net content (or servings per package) is known, so the
 *   user picks a fraction of the pack (1/4, half, whole, or slider).
 * - 'amount': per-100g/ml without net content — pick grams/ml eaten.
 * - 'servings': per-serving without package info — pick servings eaten.
 * Nothing is derived from guessed package sizes or density.
 */
export type LabelPortionMode = 'package' | 'amount' | 'servings';

export interface LabelSliderConfig {
  min: number;
  max: number;
  step: number;
}

export function labelPortionMode(
  label: LabelAnalysisResponse
): LabelPortionMode {
  if (labelPackageAmount(label) !== null) {
    return 'package';
  }
  if (label.basis === 'per_serving') {
    return 'servings';
  }
  return 'amount';
}

export function defaultLabelPortionValue(
  label: LabelAnalysisResponse
): number {
  switch (labelPortionMode(label)) {
    case 'package':
      return 1;
    case 'servings':
      return 1;
    case 'amount':
      return 100;
  }
}

export function labelSliderConfig(
  label: LabelAnalysisResponse
): LabelSliderConfig {
  switch (labelPortionMode(label)) {
    case 'package':
      return { min: 0.05, max: 1, step: 0.01 };
    case 'servings':
      return { min: 0.1, max: 4, step: 0.1 };
    case 'amount':
      return { min: 10, max: 500, step: 5 };
  }
}

/**
 * Common portion values the slider lightly magnetises to (tick marks),
 * so quarter/half/whole etc. are easy to land on without buttons.
 * The magnet only engages within a small threshold — free sliding
 * past a tick is never blocked.
 */
export function labelSliderSnapPoints(
  label: LabelAnalysisResponse
): number[] {
  switch (labelPortionMode(label)) {
    case 'package':
      return [0.25, 0.5, 0.75, 1];
    case 'servings':
      return [0.5, 1, 1.5, 2, 3, 4];
    case 'amount':
      return [50, 100, 150, 200, 300, 400, 500];
  }
}

function snapThreshold(label: LabelAnalysisResponse): number {
  switch (labelPortionMode(label)) {
    case 'package':
      return 0.03;
    case 'servings':
      return 0.08;
    case 'amount':
      return 8;
  }
}

export function snapLabelPortionValue(
  label: LabelAnalysisResponse,
  raw: number
): number {
  const { min, max, step } = labelSliderConfig(label);
  if (!Number.isFinite(raw)) {
    return defaultLabelPortionValue(label);
  }
  // Light magnet to common values first.
  const threshold = snapThreshold(label);
  for (const point of labelSliderSnapPoints(label)) {
    if (Math.abs(raw - point) <= threshold) {
      return point;
    }
  }
  const snapped = Math.round(raw / step) * step;
  const clamped = Math.min(max, Math.max(min, snapped));
  // Avoid 0.30000000000004-style slider values leaking into labels.
  return Math.round(clamped * 100) / 100;
}

export interface LabelPortionDisplay {
  /** Percent shown live while sliding (of pack / one serving / 100g-ml basis). */
  percent: number;
  /** Corresponding amount, e.g. "75g", "1.5 份（45g）", "150g". */
  amountText: string;
}

/**
 * Live slider readout: percentage plus the corresponding amount.
 * Package mode percent is of the whole pack; servings percent is of
 * one serving; amount percent is of the 100g/ml label basis.
 */
export function labelPortionDisplay(
  label: LabelAnalysisResponse,
  value: number,
  locale: Locale
): LabelPortionDisplay {
  const isZh = locale === 'zh-TW';
  const factor = labelFactorForPortionValue(label, value);
  const scaled = factor === null ? null : scaleLabelNutrition(label, factor);
  const amount = formatAmount(
    scaled?.consumedAmount ?? null,
    scaled?.consumedUnit ?? null
  );
  switch (labelPortionMode(label)) {
    case 'package':
      return {
        percent: Math.round(value * 100),
        amountText: amount,
      };
    case 'servings': {
      const servingsText = isZh
        ? `${value} 份`
        : `${value} serving${value === 1 ? '' : 's'}`;
      return {
        percent: Math.round(value * 100),
        amountText: amount ? `${servingsText}（${amount}）` : servingsText,
      };
    }
    case 'amount': {
      const basis = labelBasisAmount(label);
      return {
        percent: Math.round(value),
        amountText: formatAmount(value, basis?.unit ?? 'g'),
      };
    }
  }
}

/** Basis factor for a portion value in the label's mode, or null. */
export function labelFactorForPortionValue(
  label: LabelAnalysisResponse,
  value: number
): number | null {
  switch (labelPortionMode(label)) {
    case 'package':
      return labelFactorForPackageFraction(label, value);
    case 'amount':
      return labelFactorForAmount(label, value);
    case 'servings':
      return Number.isFinite(value) && value > 0 ? value : null;
  }
}

function formatAmount(amount: number | null, unit: string | null): string {
  if (amount === null || unit === null) {
    return '';
  }
  const rounded = Math.round(amount * 10) / 10;
  return `${rounded}${unit}`;
}

export function formatLabelPortionLabel(
  label: LabelAnalysisResponse,
  value: number,
  locale: Locale
): string {
  const isZh = locale === 'zh-TW';
  const factor = labelFactorForPortionValue(label, value);
  const scaled = factor === null ? null : scaleLabelNutrition(label, factor);
  const amountText = formatAmount(
    scaled?.consumedAmount ?? null,
    scaled?.consumedUnit ?? null
  );
  const suffix = amountText ? (isZh ? `（${amountText}）` : ` (${amountText})`) : '';

  switch (labelPortionMode(label)) {
    case 'package': {
      if (value === 1) return isZh ? `整包${suffix}` : `Whole pack${suffix}`;
      if (value === 0.5) return isZh ? `半包${suffix}` : `Half pack${suffix}`;
      if (value === 0.25) return isZh ? `1/4 包${suffix}` : `1/4 pack${suffix}`;
      const pct = Math.round(value * 100);
      return isZh ? `${pct}% 包${suffix}` : `${pct}% of pack${suffix}`;
    }
    case 'servings': {
      if (value === 0.5) return isZh ? `半份${suffix}` : `Half serving${suffix}`;
      return isZh ? `${value} 份${suffix}` : `${value} serving${value === 1 ? '' : 's'}${suffix}`;
    }
    case 'amount': {
      const basis = labelBasisAmount(label);
      return formatAmount(value, basis?.unit ?? 'g');
    }
  }
}

/**
 * Build the single meal item for the chosen label portion. Returns null
 * for unclear labels — the caller must show a retake prompt instead of
 * saving invented numbers. Unknown macros from the label (null) become
 * 0 only where the meal schema requires a number (protein/carbs/fat);
 * sugar/sodium keep null so statistics never treat them as zero.
 */
export function buildLabelItemDraft(
  label: LabelAnalysisResponse,
  value: number,
  locale: Locale
): MealItemDraft | null {
  const factor = labelFactorForPortionValue(label, value);
  if (factor === null) {
    return null;
  }
  const scaled = scaleLabelNutrition(label, factor);
  if (!scaled) {
    return null;
  }
  const isZh = locale === 'zh-TW';
  return {
    name: label.productName ?? (isZh ? '包裝食品（營養標籤）' : 'Packaged Food (Nutrition Label)'),
    portionLabel: formatLabelPortionLabel(label, value, locale),
    estimatedGrams: scaled.consumedAmount,
    quantityMultiplier: 1,
    baseCalories: scaled.calories,
    baseProteinG: scaled.proteinG ?? 0,
    baseCarbsG: scaled.carbsG ?? 0,
    baseFatG: scaled.fatG ?? 0,
    baseSugarG: scaled.sugarG,
    baseSodiumMg: scaled.sodiumMg,
    sortOrder: 0,
  };
}
