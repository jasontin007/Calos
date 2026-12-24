import {
  FoodAnalysisResponseSchema,
  LabelAnalysisResponseSchema,
  recomputeAnalysisTotals,
  type AnalyzedFoodItem,
  type Confidence,
  type FoodAnalysisResponse,
  type LabelAmountUnit,
  type LabelAnalysisResponse,
  type LabelBasis,
  type Locale,
  type MealCategory,
  type MealType,
  type PhotoAnalysisResponse,
  type SourceKind,
} from '@calos/shared';
import { ApiError } from '../types.js';

export interface NormalizeAnalysisContext {
  locale: Locale;
  defaultSourceKind?: SourceKind;
}

const VALID_MEAL_TYPES: ReadonlySet<MealType> = new Set([
  'breakfast',
  'lunch',
  'dinner',
  'snack',
]);

const VALID_CONFIDENCES: ReadonlySet<Confidence> = new Set(['high', 'medium', 'low']);

const VALID_CATEGORIES: ReadonlySet<MealCategory> = new Set([
  'drink',
  'rice_noodle',
  'two_dish',
  'soup_noodle',
  'dim_sum',
  'packaged',
  'other',
]);

// Deterministic fallback when the model omits category or returns 'other'.
// Order matters: drink first, then two_dish / soup_noodle / dim_sum before
// the generic rice/noodle keywords (兩餸飯 contains 飯, 湯麵 contains 麵).
const CATEGORY_KEYWORDS: ReadonlyArray<readonly [MealCategory, readonly string[]]> = [
  [
    'drink',
    [
      '奶茶', '珍珠', '手搖', '咖啡', '拿鐵', '果汁', '茶飲', '奶昔', '汽水',
      'bubble tea', 'boba', 'milk tea', 'coffee', 'latte', 'juice', 'smoothie',
    ],
  ],
  ['two_dish', ['兩餸', '雙餸', '便當', 'two-dish', 'two dish', 'bento']],
  [
    'soup_noodle',
    ['湯麵', '湯麪', '拉麵', '米線', '河粉', '湯粉', '牛肉麵', 'ramen', 'pho', 'noodle soup'],
  ],
  ['dim_sum', ['點心', '蝦餃', '燒賣', 'dim sum', 'siu mai', 'har gow']],
  [
    'rice_noodle',
    ['炒飯', '碟頭', '炒麵', '炒麪', '撈麵', '撈麪', '飯', 'fried rice', 'chow mein', 'rice plate'],
  ],
];

export function inferMealCategory(mealTitle: string, itemNames: readonly string[]): MealCategory {
  const haystack = [mealTitle, ...itemNames].join(' ').toLowerCase();
  for (const [category, keywords] of CATEGORY_KEYWORDS) {
    if (keywords.some((keyword) => haystack.includes(keyword))) {
      return category;
    }
  }
  return 'other';
}

const DEFAULT_ASSUMPTIONS: Record<MealCategory, { zh: string; en: string }> = {
  drink: { zh: '按全糖、中杯、鮮奶估算', en: 'Estimated as full sugar, medium cup, fresh milk' },
  two_dish: { zh: '按正常飯量、一般油量及汁量估算', en: 'Estimated with a normal rice portion and regular oil/sauce' },
  rice_noodle: { zh: '按正常飯量、一般油量及汁量估算', en: 'Estimated with a normal portion and regular oil/sauce' },
  soup_noodle: { zh: '按一般湯底、正常麵量估算', en: 'Estimated with regular broth and a normal noodle portion' },
  dim_sum: { zh: '按一般一件份量估算', en: 'Estimated per typical piece' },
  packaged: { zh: '按包裝標示份量估算', en: 'Estimated from the package serving size' },
  other: { zh: '按一般一人份量估算', en: 'Estimated as a typical single serving' },
};

const VALID_SOURCE_KINDS: ReadonlySet<SourceKind> = new Set([
  'photo_food',
  'photo_label',
  'text_ai',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickString(...candidates: unknown[]): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }
  return undefined;
}

export function coerceNonNegativeNumber(
  value: unknown,
  options?: { convertKjIfExplicit?: boolean }
): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.max(0, value) : undefined;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;

    const cleaned = trimmed.replace(/,/g, '');
    const match = cleaned.match(/(-?\d+(?:\.\d+)?)/);
    if (!match) return undefined;

    const parsed = Number.parseFloat(match[1]);
    if (!Number.isFinite(parsed)) return undefined;

    const nonNeg = Math.max(0, parsed);
    if (options?.convertKjIfExplicit) {
      const hasKcal = /(?:(?:\b|\d)kcal\b|大卡|千卡)/i.test(cleaned);
      const hasKj = /(?:(?:\b|\d)kj\b|千焦)/i.test(cleaned);

      if (hasKcal) {
        const kcalMatch = cleaned.match(/(-?\d+(?:\.\d+)?)\s*(?:kcal\b|大卡|千卡)/i);
        if (kcalMatch) {
          const kcalVal = Number.parseFloat(kcalMatch[1]);
          if (Number.isFinite(kcalVal)) {
            return Math.max(0, kcalVal);
          }
        }
      } else if (hasKj) {
        return Math.round((nonNeg / 4.184) * 10) / 10;
      }
    }

    return nonNeg;
  }

  return undefined;
}

function pickNumber(
  candidates: unknown[],
  options?: { convertKjIfExplicit?: boolean }
): number | undefined {
  for (const candidate of candidates) {
    const num = coerceNonNegativeNumber(candidate, options);
    if (num !== undefined) {
      return num;
    }
  }
  return undefined;
}

function kjToKcal(kj: number): number {
  return Math.round((Math.max(0, kj) / 4.184) * 10) / 10;
}

function resolveCaloriesFromRecord(
  obj: Record<string, unknown>,
  calorieCandidates: unknown[],
  kjCandidates: unknown[]
): number {
  const energyUnit = pickString(obj.energyUnit, obj.energy_unit)?.toLowerCase();
  const unitIsKj = energyUnit === 'kj' || energyUnit === '千焦';

  const explicit = pickNumber(calorieCandidates, { convertKjIfExplicit: true });
  const kjOnly = pickNumber(kjCandidates);

  if (explicit !== undefined && !(explicit === 0 && kjOnly !== undefined && kjOnly > 0)) {
    // If the record had generic `energy` with `energyUnit: 'kJ'` (and no explicit kcal field), convert it
    const hasDedicatedKcalField = calorieCandidates
      .slice(0, -1)
      .some((c) => coerceNonNegativeNumber(c) !== undefined);
    if (unitIsKj && !hasDedicatedKcalField) {
      return kjToKcal(explicit);
    }
    return explicit;
  }

  if (kjOnly !== undefined) {
    return kjToKcal(kjOnly);
  }

  return 0;
}

function normalizeSourceKind(raw: Record<string, unknown>, fallback: SourceKind): SourceKind {
  const val = pickString(raw.sourceKind, raw.source_kind)?.toLowerCase();
  if (!val) return fallback;

  if (VALID_SOURCE_KINDS.has(val as SourceKind)) {
    return val as SourceKind;
  }
  if (val === 'label' || val === 'nutrition_label') {
    return 'photo_label';
  }
  if (val === 'food' || val === 'photo') {
    return 'photo_food';
  }
  if (val === 'text') {
    return 'text_ai';
  }
  return fallback;
}

function normalizeConfidence(rawConfidence: unknown): Confidence {
  if (typeof rawConfidence === 'string') {
    const lower = rawConfidence.trim().toLowerCase();
    if (VALID_CONFIDENCES.has(lower as Confidence)) {
      return lower as Confidence;
    }
  }

  const numeric = coerceNonNegativeNumber(rawConfidence);
  if (numeric !== undefined) {
    if (numeric >= 0.75) return 'high';
    if (numeric >= 0.45) return 'medium';
    return 'low';
  }

  return 'medium';
}

function extractGramsFromLabel(label?: string): number | undefined {
  if (!label) return undefined;
  const cleaned = label.replace(/,/g, '');
  const match = cleaned.match(/(\d+(?:\.\d+)?)\s*(?:(?:g|ml)\b|克|毫升)/i);
  if (!match) return undefined;
  const parsed = Number.parseFloat(match[1]);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function normalizeItem(
  rawItem: unknown,
  fallbackTitle: string,
  locale: Locale
): AnalyzedFoodItem | null {
  if (!isRecord(rawItem)) {
    return null;
  }

  const isZh = locale === 'zh-TW';
  const name =
    pickString(rawItem.name, rawItem.item_name, rawItem.title, rawItem.food_name) ??
    (fallbackTitle || (isZh ? '食物項目' : 'Food item'));

  const portionLabel =
    pickString(
      rawItem.portionLabel,
      rawItem.portion_label,
      rawItem.portion,
      rawItem.servingSize,
      rawItem.serving_size
    ) ?? (isZh ? '1 份' : '1 serving');

  const calories = resolveCaloriesFromRecord(
    rawItem,
    [rawItem.calories, rawItem.energy_kcal, rawItem.kcal, rawItem.energy],
    [rawItem.energy_kj, rawItem.energyKj, rawItem.kj, rawItem.total_kj]
  );

  const proteinG =
    pickNumber([rawItem.proteinG, rawItem.protein_g, rawItem.protein]) ?? 0;
  const carbsG =
    pickNumber([
      rawItem.carbsG,
      rawItem.carbs_g,
      rawItem.carbohydrates,
      rawItem.carbohydrate,
      rawItem.carbs,
    ]) ?? 0;
  const fatG = pickNumber([rawItem.fatG, rawItem.fat_g, rawItem.fat]) ?? 0;
  // Sugar/sodium are only known from a label; absent means unknown (null),
  // never 0, so totals/statistics do not silently treat them as zero.
  const sugarG =
    pickNumber([rawItem.sugarG, rawItem.sugar_g, rawItem.sugars, rawItem.sugar]) ?? null;
  const sodiumMg = pickSodiumMg(rawItem);

  const estimatedGrams =
    pickNumber([
      rawItem.estimatedGrams,
      rawItem.estimated_grams,
      rawItem.servingGrams,
      rawItem.serving_grams,
      rawItem.grams,
    ]) ??
    extractGramsFromLabel(portionLabel) ??
    0;

  return {
    name,
    portionLabel,
    estimatedGrams,
    calories,
    proteinG,
    carbsG,
    fatG,
    sugarG,
    sodiumMg,
  };
}

export function normalizeAnalysisResponse(
  raw: unknown,
  context: NormalizeAnalysisContext
): FoodAnalysisResponse {
  if (!isRecord(raw)) {
    throw new ApiError(502, 'UPSTREAM_ERROR', 'AI model output was not a JSON object');
  }

  const isZh = context.locale === 'zh-TW';

  const rawStatus = pickString(raw.status)?.toLowerCase() ?? 'ok';
  const sourceKind = normalizeSourceKind(raw, context.defaultSourceKind ?? 'photo_food');

  const rawMealType = pickString(
    raw.suggestedMealType,
    raw.suggested_meal_type,
    raw.mealType,
    raw.meal_type
  )?.toLowerCase();
  const suggestedMealType: MealType =
    rawMealType && VALID_MEAL_TYPES.has(rawMealType as MealType)
      ? (rawMealType as MealType)
      : 'snack';

  const confidence = normalizeConfidence(raw.confidence);

  let mealTitle =
    pickString(raw.mealTitle, raw.meal_title, raw.title, raw.productName, raw.product_name) ?? '';
  let notes = pickString(raw.notes, raw.note, raw.explanation);

  const rawItemsCandidate =
    raw.items ?? raw.foods ?? raw.dishes ?? raw.ingredients ?? raw.components;
  const rawItems = Array.isArray(rawItemsCandidate) ? rawItemsCandidate : [];
  const normalizedItems: AnalyzedFoodItem[] = [];
  for (const item of rawItems.slice(0, 20)) {
    const normalized = normalizeItem(item, mealTitle, context.locale);
    if (normalized) {
      normalizedItems.push(normalized);
    }
  }

  const topCalories = resolveCaloriesFromRecord(
    raw,
    [raw.totalCalories, raw.total_calories, raw.calories, raw.energy_kcal, raw.kcal, raw.energy],
    [raw.energy_kj, raw.energyKj, raw.kj, raw.total_kj, raw.totalKj]
  );
  const topProteinG =
    pickNumber([raw.totalProteinG, raw.total_protein_g, raw.proteinG, raw.protein_g, raw.protein]) ??
    0;
  const topCarbsG =
    pickNumber([
      raw.totalCarbsG,
      raw.total_carbs_g,
      raw.carbsG,
      raw.carbs_g,
      raw.carbohydrates,
      raw.carbs,
    ]) ?? 0;
  const topFatG = pickNumber([raw.totalFatG, raw.total_fat_g, raw.fatG, raw.fat_g, raw.fat]) ?? 0;
  const topSugarG =
    pickNumber([raw.totalSugarG, raw.total_sugar_g, raw.sugarG, raw.sugar_g, raw.sugars, raw.sugar]) ??
    null;
  const topSodiumMg = pickSodiumMg(raw);

  let status = rawStatus;

  if (status === 'ok' && normalizedItems.length === 0) {
    const hasTopLevelNutrition =
      topCalories > 0 || topProteinG > 0 || topCarbsG > 0 || topFatG > 0;

    if (hasTopLevelNutrition) {
      const defaultLabelName = isZh
        ? '包裝食品（營養標示）'
        : 'Packaged Food (Nutrition Label)';
      const itemName = mealTitle || defaultLabelName;
      const portionLabel =
        pickString(
          raw.servingSize,
          raw.serving_size,
          raw.portionLabel,
          raw.portion_label,
          raw.serving
        ) ?? (isZh ? '1 份' : '1 serving');
      const estimatedGrams =
        pickNumber([
          raw.estimatedGrams,
          raw.estimated_grams,
          raw.servingGrams,
          raw.serving_grams,
          raw.grams,
        ]) ??
        extractGramsFromLabel(portionLabel) ??
        100;

      normalizedItems.push({
        name: itemName,
        portionLabel,
        estimatedGrams,
        calories: topCalories,
        proteinG: topProteinG,
        carbsG: topCarbsG,
        fatG: topFatG,
        sugarG: topSugarG,
        sodiumMg: topSodiumMg,
      });

      if (!mealTitle) {
        mealTitle = itemName;
      }
    } else {
      status = 'unclear';
      if (!mealTitle) {
        mealTitle = isZh ? '無法清晰辨識' : 'Unclear image';
      }
      if (!notes) {
        notes = isZh
          ? '無法清晰讀取餐點或營養標示數值，請靠近對焦後重拍，或改用文字輸入。'
          : 'Could not clearly read food items or nutrition label values. Please take a closer, clearer photo or enter text.';
      }
    }
  } else if (status === 'ok' && !mealTitle && normalizedItems.length > 0) {
    mealTitle = normalizedItems
      .slice(0, 2)
      .map((item) => item.name)
      .join(isZh ? '、' : ' & ');
  }

  // Category/assumption: keep the model's values when present; the model
  // often omits them or returns 'other', so fall back to deterministic
  // keyword inference from the title + item names.
  const rawCategory = pickString(raw.category)?.toLowerCase();
  let category: MealCategory =
    rawCategory && VALID_CATEGORIES.has(rawCategory as MealCategory)
      ? (rawCategory as MealCategory)
      : 'other';
  if (status === 'ok' && category === 'other') {
    category = inferMealCategory(
      mealTitle,
      normalizedItems.map((item) => item.name)
    );
    if (category === 'other' && sourceKind === 'photo_label') {
      category = 'packaged';
    }
  }
  const assumption =
    pickString(raw.assumption)?.slice(0, 200) ??
    (status === 'ok'
      ? isZh
        ? DEFAULT_ASSUMPTIONS[category].zh
        : DEFAULT_ASSUMPTIONS[category].en
      : undefined);

  const candidate = {
    resultType: 'food' as const,
    status,
    sourceKind,
    mealTitle,
    suggestedMealType,
    confidence,
    category,
    ...(assumption ? { assumption } : {}),
    items: normalizedItems,
    totalCalories: topCalories,
    totalProteinG: topProteinG,
    totalCarbsG: topCarbsG,
    totalFatG: topFatG,
    totalSugarG: topSugarG,
    totalSodiumMg: topSodiumMg,
    ...(notes ? { notes } : {}),
  };

  const validated = FoodAnalysisResponseSchema.safeParse(candidate);
  if (!validated.success) {
    throw new ApiError(
      502,
      'UPSTREAM_ERROR',
      'AI model output did not match expected nutrition schema',
      validated.error.flatten()
    );
  }

  return recomputeAnalysisTotals(validated.data);
}

/**
 * Sodium in mg from any of the shapes models emit.
 *
 * Explicit units always win, even over the field name: "0.42g" in a
 * sodiumMg field is 420mg, "420mg" in a sodium_g field is 420mg.
 * Gram fields (sodium_g / sodiumG) with bare numbers convert x1000.
 * A bare number with no unit anywhere is taken as milligrams exactly
 * as printed on HK/TW labels and as the prompt requires the model to
 * report — including small values: a low-sodium label can legitimately
 * print 5mg, so guessing "small means grams" would invent 5000mg.
 * Absent sodium is null (unknown), never 0.
 */
function parseSodiumValue(value: unknown, fieldUnit: 'mg' | 'g' | null): number | null {
  const num = coerceNonNegativeNumber(value);
  if (num === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    const lower = value.toLowerCase();
    if (/mg|毫克/.test(lower)) {
      return Math.round(num);
    }
    if (/(?:^|\d)\s*(?:g|克)/.test(lower) || lower.includes('克')) {
      return Math.round(num * 1000);
    }
  }
  return Math.round(fieldUnit === 'g' ? num * 1000 : num);
}

export function pickSodiumMg(obj: Record<string, unknown>): number | null {
  for (const value of [obj.sodiumMg, obj.sodium_mg, obj.totalSodiumMg, obj.total_sodium_mg]) {
    const parsed = parseSodiumValue(value, 'mg');
    if (parsed !== null) return parsed;
  }
  for (const value of [obj.sodiumG, obj.sodium_g]) {
    const parsed = parseSodiumValue(value, 'g');
    if (parsed !== null) return parsed;
  }
  return parseSodiumValue(obj.sodium, null);
}

const LABEL_BASIS_ALIASES: Record<string, LabelBasis> = {
  per_100g: 'per_100g',
  per100g: 'per_100g',
  'per 100g': 'per_100g',
  'per 100 g': 'per_100g',
  '每100克': 'per_100g',
  '每 100 克': 'per_100g',
  '每100g': 'per_100g',
  per_100ml: 'per_100ml',
  per100ml: 'per_100ml',
  'per 100ml': 'per_100ml',
  'per 100 ml': 'per_100ml',
  '每100毫升': 'per_100ml',
  '每 100 毫升': 'per_100ml',
  '每100ml': 'per_100ml',
  per_serving: 'per_serving',
  perserving: 'per_serving',
  'per serving': 'per_serving',
  serving: 'per_serving',
  '每份': 'per_serving',
  '每食用份量': 'per_serving',
};

function normalizeLabelBasis(raw: Record<string, unknown>): LabelBasis | null {
  const value = pickString(raw.basis, raw.basisType, raw.basis_type, raw.per)?.toLowerCase();
  if (!value) {
    return null;
  }
  return LABEL_BASIS_ALIASES[value] ?? null;
}

interface ParsedAmountUnit {
  unit: LabelAmountUnit;
  /** Multiply the printed number by this to get g/ml. */
  multiplier: number;
}

/**
 * Recognise an amount unit, including kg and litres. Order matters:
 * "kg" contains "g" and "ml" contains "l", so check the compound
 * units first. Returns null for anything unrecognised — the unit then
 * stays unknown rather than being guessed from the label basis.
 */
function parseAmountUnitText(text: string): ParsedAmountUnit | null {
  const lower = text.toLowerCase();
  if (/kg|公斤|千克/.test(lower) || lower.startsWith('kilogram')) {
    return { unit: 'g', multiplier: 1000 };
  }
  if (/ml|毫升/.test(lower) || lower.startsWith('millil')) {
    return { unit: 'ml', multiplier: 1 };
  }
  if (/(?:^|\d)\s*(?:g|克)/.test(lower) || lower === '克' || lower.startsWith('gram')) {
    return { unit: 'g', multiplier: 1 };
  }
  if (
    /(?:^|\d)\s*(?:l|公升|升)(?:\b|$)/.test(lower) ||
    lower === 'l' ||
    lower === '升' ||
    lower === '公升' ||
    lower.startsWith('litre') ||
    lower.startsWith('liter')
  ) {
    return { unit: 'ml', multiplier: 1000 };
  }
  return null;
}

function normalizeAmountUnit(value: unknown): ParsedAmountUnit | null {
  const text = pickString(value);
  return text ? parseAmountUnitText(text) : null;
}

function unitFromAmountString(value: unknown): ParsedAmountUnit | null {
  return typeof value === 'string' ? parseAmountUnitText(value) : null;
}

/**
 * Resolve an amount + unit pair (serving size / net content) to g/ml.
 * An explicit unit — in the unit field or embedded in the amount
 * string ("1.5kg", "1L") — is converted; with no explicit unit the
 * amount is kept but the unit stays null (unknown), never inferred
 * from the basis, so a g/ml mismatch can never be silently assumed
 * away downstream.
 */
function resolveAmount(
  amountRaw: unknown,
  unitRaw: unknown
): { amount: number | null; unit: LabelAmountUnit | null } {
  const amount = positiveOrNull(coerceNonNegativeNumber(amountRaw));
  if (amount === null) {
    return { amount: null, unit: null };
  }
  const parsed = normalizeAmountUnit(unitRaw) ?? unitFromAmountString(amountRaw);
  if (!parsed) {
    return { amount, unit: null };
  }
  return { amount: amount * parsed.multiplier, unit: parsed.unit };
}

function positiveOrNull(value: number | undefined): number | null {
  return value !== undefined && value > 0 ? value : null;
}

/**
 * Normalize a model label transcription. The contract is strict about
 * honesty: status 'ok' requires a known basis and a legible energy
 * value; anything else becomes 'unclear' with every numeric field
 * stripped to null so the app can never display invented numbers.
 * Individual nutrients that were not printed stay null.
 */
export function normalizeLabelResponse(
  raw: unknown,
  context: { locale: Locale }
): LabelAnalysisResponse {
  if (!isRecord(raw)) {
    throw new ApiError(502, 'UPSTREAM_ERROR', 'AI model output was not a JSON object');
  }

  const isZh = context.locale === 'zh-TW';
  const basis = normalizeLabelBasis(raw);

  const calorieCandidates = [raw.calories, raw.energy_kcal, raw.kcal, raw.energy];
  const kjCandidates = [raw.energyKj, raw.energy_kj, raw.kj, raw.total_kj];
  const hasEnergy =
    calorieCandidates.some((c) => coerceNonNegativeNumber(c) !== undefined) ||
    kjCandidates.some((c) => coerceNonNegativeNumber(c) !== undefined);
  const calories = hasEnergy
    ? resolveCaloriesFromRecord(raw, calorieCandidates, kjCandidates)
    : null;

  const rawStatus = pickString(raw.status)?.toLowerCase();
  const status: 'ok' | 'unclear' =
    rawStatus === 'ok' && basis !== null && calories !== null ? 'ok' : 'unclear';

  const productName =
    pickString(raw.productName, raw.product_name, raw.name, raw.title) ?? null;
  const notes = pickString(raw.notes, raw.note, raw.explanation);

  const rawMealType = pickString(
    raw.suggestedMealType,
    raw.suggested_meal_type,
    raw.mealType,
    raw.meal_type
  )?.toLowerCase();
  const suggestedMealType: MealType =
    rawMealType && VALID_MEAL_TYPES.has(rawMealType as MealType)
      ? (rawMealType as MealType)
      : 'snack';
  const confidence = normalizeConfidence(raw.confidence);

  if (status === 'unclear') {
    const candidate = {
      resultType: 'label' as const,
      status,
      sourceKind: 'photo_label' as const,
      productName,
      basis: null,
      servingSize: null,
      servingUnit: null,
      servingsPerPackage: null,
      netContent: null,
      netContentUnit: null,
      calories: null,
      proteinG: null,
      carbsG: null,
      sugarG: null,
      fatG: null,
      sodiumMg: null,
      suggestedMealType,
      confidence,
      notes:
        notes ??
        (isZh
          ? '無法清晰讀取營養標籤數值，請靠近對焦、避免反光後重拍，或改用文字輸入。'
          : 'Could not clearly read the nutrition label. Please retake a closer, glare-free photo or enter the food as text.'),
    };
    const validated = LabelAnalysisResponseSchema.safeParse(candidate);
    if (!validated.success) {
      throw new ApiError(
        502,
        'UPSTREAM_ERROR',
        'AI model output did not match expected label schema',
        validated.error.flatten()
      );
    }
    return validated.data;
  }

  const serving = resolveAmount(
    raw.servingSize ?? raw.serving_size ?? raw.servingAmount,
    raw.servingUnit ?? raw.serving_unit
  );
  const servingSize = serving.amount;
  const servingUnit = serving.unit;

  const net = resolveAmount(
    raw.netContent ?? raw.net_content ?? raw.netWeight ?? raw.net_weight ?? raw.packageSize,
    raw.netContentUnit ?? raw.net_content_unit
  );
  const netContent = net.amount;
  const netContentUnit = net.unit;

  const candidate = {
    resultType: 'label' as const,
    status,
    sourceKind: 'photo_label' as const,
    productName,
    basis,
    servingSize,
    servingUnit: servingSize === null ? null : servingUnit,
    servingsPerPackage: positiveOrNull(
      pickNumber([
        raw.servingsPerPackage,
        raw.servings_per_package,
        raw.servingsPerContainer,
        raw.servings_per_container,
      ])
    ),
    netContent,
    netContentUnit,
    calories,
    proteinG:
      pickNumber([raw.proteinG, raw.protein_g, raw.protein]) ?? null,
    carbsG:
      pickNumber([
        raw.carbsG,
        raw.carbs_g,
        raw.carbohydrates,
        raw.carbohydrate,
        raw.carbs,
      ]) ?? null,
    sugarG:
      pickNumber([raw.sugarG, raw.sugar_g, raw.sugars, raw.sugar]) ?? null,
    fatG: pickNumber([raw.fatG, raw.fat_g, raw.fat]) ?? null,
    sodiumMg: pickSodiumMg(raw),
    suggestedMealType,
    confidence,
    ...(notes ? { notes } : {}),
  };

  const validated = LabelAnalysisResponseSchema.safeParse(candidate);
  if (!validated.success) {
    throw new ApiError(
      502,
      'UPSTREAM_ERROR',
      'AI model output did not match expected label schema',
      validated.error.flatten()
    );
  }
  return validated.data;
}

/**
 * Route a unified photo model output to the label or food branch.
 * The model's explicit resultType wins; fallbacks cover models that
 * omit it: a photo_label sourceKind or label-only fields (basis /
 * netContent / servingsPerPackage) mean it transcribed a label.
 * A label branch then goes through normalizeLabelResponse, so an
 * unreadable label becomes unclear with every number stripped —
 * never estimated food numbers.
 */
export function isLabelPhotoRaw(raw: unknown): boolean {
  if (!isRecord(raw)) {
    return false;
  }
  const resultType = pickString(raw.resultType, raw.result_type)?.toLowerCase();
  if (resultType === 'label') return true;
  if (resultType === 'food') return false;
  if (
    raw.basis !== undefined ||
    raw.netContent !== undefined ||
    raw.net_content !== undefined ||
    raw.servingsPerPackage !== undefined ||
    raw.servings_per_package !== undefined
  ) {
    return true;
  }
  const sourceKind = pickString(raw.sourceKind, raw.source_kind)?.toLowerCase();
  if (sourceKind === 'photo_label' || sourceKind === 'label' || sourceKind === 'nutrition_label') {
    // A food-shaped reply (mealTitle / items) stays on the food branch
    // so its recovery logic can synthesize the item; a bare label
    // transcription shape routes to the label branch.
    const hasFoodShape =
      pickString(raw.mealTitle, raw.meal_title) !== undefined ||
      (Array.isArray(raw.items) && raw.items.length > 0);
    return !hasFoodShape;
  }
  return false;
}

export function normalizePhotoResponse(
  raw: unknown,
  context: { locale: Locale }
): PhotoAnalysisResponse {
  if (isLabelPhotoRaw(raw)) {
    return normalizeLabelResponse(raw, context);
  }
  return normalizeAnalysisResponse(raw, {
    locale: context.locale,
    defaultSourceKind: 'photo_food',
  });
}
