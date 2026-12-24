import { z } from 'zod';
import {
  ConfidenceSchema,
  FOOD_ANALYSIS_JSON_SCHEMA,
  FoodAnalysisResponseSchema,
  ImageMimeTypeSchema,
  LocaleSchema,
  MealTypeSchema,
} from './analysis.js';

/**
 * Nutrition-label OCR (Phase B).
 *
 * The model only transcribes numbers printed on the label; it never
 * estimates. Any value that is not printed / not legible is null, and a
 * label whose energy or basis column cannot be read comes back as
 * status 'unclear' with every numeric field null — the app must not
 * show invented numbers for it.
 */

export const LabelBasisSchema = z.enum(['per_100g', 'per_100ml', 'per_serving']);
export type LabelBasis = z.infer<typeof LabelBasisSchema>;

export const LabelAmountUnitSchema = z.enum(['g', 'ml']);
export type LabelAmountUnit = z.infer<typeof LabelAmountUnitSchema>;

export const LabelStatusSchema = z.enum(['ok', 'unclear']);
export type LabelStatus = z.infer<typeof LabelStatusSchema>;

const NullableNonNegative = z.number().finite().nonnegative().nullable().default(null);
const NullablePositive = z.number().finite().positive().nullable().default(null);

export const LabelAnalysisResponseSchema = z
  .object({
    resultType: z.literal('label').default('label'),
    status: LabelStatusSchema,
    sourceKind: z.literal('photo_label').default('photo_label'),
    /** Product name as printed, when visible. */
    productName: z.string().trim().min(1).nullable().default(null),
    /**
     * Which column the nutrient values were transcribed from.
     * Null when status is 'unclear'.
     */
    basis: LabelBasisSchema.nullable().default(null),
    /** Grams/ml in one serving; only meaningful for basis 'per_serving'. */
    servingSize: NullablePositive,
    servingUnit: LabelAmountUnitSchema.nullable().default(null),
    /** Servings in the whole package, when printed. */
    servingsPerPackage: NullablePositive,
    /** Net content of the whole package (g or ml), when printed. */
    netContent: NullablePositive,
    netContentUnit: LabelAmountUnitSchema.nullable().default(null),
    /** Energy in kcal per basis amount. Required when status is 'ok'. */
    calories: NullableNonNegative,
    proteinG: NullableNonNegative,
    carbsG: NullableNonNegative,
    /** Sugars in grams per basis amount; null when not printed. */
    sugarG: NullableNonNegative,
    fatG: NullableNonNegative,
    /** Sodium in milligrams per basis amount; null when not printed. */
    sodiumMg: NullableNonNegative,
    suggestedMealType: MealTypeSchema.default('snack'),
    confidence: ConfidenceSchema.default('medium'),
    notes: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.status === 'ok') {
      if (val.basis === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['basis'],
          message: 'basis is required when status is ok',
        });
      }
      if (val.calories === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['calories'],
          message: 'calories is required when status is ok',
        });
      }
    }
  });
export type LabelAnalysisResponse = z.infer<typeof LabelAnalysisResponseSchema>;

const Base64ImagePayloadSchema = z
  .string()
  .transform((value) => value.trim().replace(/^data:[^;]+;base64,/i, ''))
  .pipe(z.string().min(1));

export const AnalyzeLabelRequestSchema = z.object({
  imageBase64: Base64ImagePayloadSchema,
  mimeType: ImageMimeTypeSchema,
  note: z.string().max(500).optional(),
  locale: LocaleSchema,
});
export type AnalyzeLabelRequest = z.infer<typeof AnalyzeLabelRequestSchema>;

/**
 * JSON schema handed to structured-output providers. `energyKj` is a
 * transcription-only escape hatch: when the label prints energy in kJ
 * without kcal, the model reports the kJ figure here and the API
 * converts it (kcal = kJ / 4.184) instead of asking the model to do
 * arithmetic. It is not part of LabelAnalysisResponse. Nullable fields
 * are simply not required here (structured-output schema subsets handle
 * omission more reliably than null types); normalization maps both
 * missing and explicit null to null.
 */
export const LABEL_ANALYSIS_JSON_SCHEMA = {
  type: 'object',
  required: ['status', 'sourceKind'],
  properties: {
    resultType: { type: 'string', enum: ['label'] },
    status: { type: 'string', enum: ['ok', 'unclear'] },
    sourceKind: { type: 'string', enum: ['photo_label'] },
    productName: { type: 'string' },
    basis: { type: 'string', enum: ['per_100g', 'per_100ml', 'per_serving'] },
    servingSize: { type: 'number' },
    servingUnit: { type: 'string', enum: ['g', 'ml'] },
    servingsPerPackage: { type: 'number' },
    netContent: { type: 'number' },
    netContentUnit: { type: 'string', enum: ['g', 'ml'] },
    calories: { type: 'number' },
    energyKj: { type: 'number' },
    proteinG: { type: 'number' },
    carbsG: { type: 'number' },
    sugarG: { type: 'number' },
    fatG: { type: 'number' },
    sodiumMg: { type: 'number' },
    suggestedMealType: {
      type: 'string',
      enum: ['breakfast', 'lunch', 'dinner', 'snack'],
    },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    notes: { type: 'string' },
  },
} as const;

/**
 * Unified photo analysis (影相自動偵測): one model call classifies the
 * image and either estimates the food ('food') or transcribes the
 * nutrition label ('label'). `resultType` is the discriminator; it
 * defaults on both branches so older payloads still parse.
 */
export const PhotoAnalysisResponseSchema = z.union([
  LabelAnalysisResponseSchema,
  FoodAnalysisResponseSchema,
]);
export type PhotoAnalysisResponse = z.infer<typeof PhotoAnalysisResponseSchema>;

/**
 * Merged structured-output schema for the unified photo call: the model
 * fills the food fields OR the label fields depending on resultType.
 * Only resultType/status/sourceKind are required; normalization routes
 * and validates the branch (label ok requires basis + energy, otherwise
 * it is downgraded to unclear with numbers stripped).
 */
export const PHOTO_ANALYSIS_JSON_SCHEMA = {
  type: 'object',
  required: ['resultType', 'status', 'sourceKind'],
  properties: {
    ...FOOD_ANALYSIS_JSON_SCHEMA.properties,
    ...LABEL_ANALYSIS_JSON_SCHEMA.properties,
    resultType: { type: 'string', enum: ['food', 'label'] },
    status: { type: 'string', enum: ['ok', 'not_food', 'unclear'] },
    sourceKind: {
      type: 'string',
      enum: ['photo_food', 'photo_label', 'text_ai'],
    },
  },
} as const;
