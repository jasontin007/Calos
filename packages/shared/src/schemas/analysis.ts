import { z } from 'zod';

/** Default per-device daily AI quota shared across photo, label, text, and refine. */
export const DEFAULT_DAILY_QUOTA = 10;

/** Hard upper cap for per-device daily AI quota during testing (legacy DAILY_QUOTA=30 cannot widen it). */
export const MAX_DEVICE_DAILY_QUOTA = 10;

export const AI_QUOTA_SHARED_MODES = ['photo', 'label', 'text', 'refine'] as const;

export const LocaleSchema = z.enum(['zh-TW', 'en']);
export type Locale = z.infer<typeof LocaleSchema>;

export const MealTypeSchema = z.enum(['breakfast', 'lunch', 'dinner', 'snack']);
export type MealType = z.infer<typeof MealTypeSchema>;

export const AnalysisStatusSchema = z.enum(['ok', 'not_food', 'unclear']);
export type AnalysisStatus = z.infer<typeof AnalysisStatusSchema>;

export const SourceKindSchema = z.enum(['photo_food', 'photo_label', 'text_ai']);
export type SourceKind = z.infer<typeof SourceKindSchema>;

export const ConfidenceSchema = z.enum(['high', 'medium', 'low']);
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const MealCategorySchema = z.enum([
  'drink',
  'rice_noodle',
  'two_dish',
  'soup_noodle',
  'dim_sum',
  'packaged',
  'other',
]);
export type MealCategory = z.infer<typeof MealCategorySchema>;

export const ImageMimeTypeSchema = z.enum(['image/jpeg', 'image/png', 'image/webp']);
export type ImageMimeType = z.infer<typeof ImageMimeTypeSchema>;

const Base64ImagePayloadSchema = z
  .string()
  .transform((value) => value.trim().replace(/^data:[^;]+;base64,/i, ''))
  .pipe(z.string().min(1));

export const AnalyzedFoodItemSchema = z.object({
  name: z.string().trim().min(1),
  portionLabel: z.string().trim().min(1),
  estimatedGrams: z.number().finite().nonnegative(),
  calories: z.number().finite().nonnegative(),
  proteinG: z.number().finite().nonnegative(),
  carbsG: z.number().finite().nonnegative(),
  fatG: z.number().finite().nonnegative(),
  // Only known when transcribed from a nutrition label; null = unknown,
  // never treated as 0 in totals/statistics.
  sugarG: z.number().finite().nonnegative().nullable().default(null),
  sodiumMg: z.number().finite().nonnegative().nullable().default(null),
});
export type AnalyzedFoodItem = z.infer<typeof AnalyzedFoodItemSchema>;

export const FoodAnalysisResponseSchema = z
  .object({
    // Discriminator for the unified photo endpoint: 'food' = estimated
    // meal, 'label' = transcribed nutrition label (see label.ts).
    // Defaults so older responses without it still parse.
    resultType: z.literal('food').default('food'),
    status: AnalysisStatusSchema,
    sourceKind: SourceKindSchema,
    mealTitle: z.string().trim(),
    suggestedMealType: MealTypeSchema,
    confidence: ConfidenceSchema,
    // Quick Chips category; defaults to 'other' so older responses still parse.
    category: MealCategorySchema.default('other'),
    // Short baseline-assumption sentence shown on the review screen.
    assumption: z.string().trim().max(200).optional(),
    items: z.array(AnalyzedFoodItemSchema).max(20),
    totalCalories: z.number().finite().nonnegative().default(0),
    totalProteinG: z.number().finite().nonnegative().default(0),
    totalCarbsG: z.number().finite().nonnegative().default(0),
    totalFatG: z.number().finite().nonnegative().default(0),
    // Sum of known item values; null when no item carries sugar/sodium.
    totalSugarG: z.number().finite().nonnegative().nullable().default(null),
    totalSodiumMg: z.number().finite().nonnegative().nullable().default(null),
    notes: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.status === 'ok' && val.mealTitle.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mealTitle'],
        message: 'mealTitle is required when status is ok',
      });
    }
  });
export type FoodAnalysisResponse = z.infer<typeof FoodAnalysisResponseSchema>;

export const AnalyzePhotoRequestSchema = z.object({
  imageBase64: Base64ImagePayloadSchema,
  mimeType: ImageMimeTypeSchema,
  note: z.string().max(500).optional(),
  locale: LocaleSchema,
});
export type AnalyzePhotoRequest = z.infer<typeof AnalyzePhotoRequestSchema>;

export const AnalyzeTextRequestSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  locale: LocaleSchema,
});
export type AnalyzeTextRequest = z.infer<typeof AnalyzeTextRequestSchema>;

export const AnalyzeRefineRequestSchema = z
  .object({
    currentMeal: FoodAnalysisResponseSchema,
    instruction: z.string().trim().min(1).max(500),
    imageBase64: Base64ImagePayloadSchema.optional(),
    mimeType: ImageMimeTypeSchema.optional(),
    locale: LocaleSchema,
  })
  .refine((v) => !v.imageBase64 || Boolean(v.mimeType), {
    message: 'mimeType is required when imageBase64 is provided',
    path: ['mimeType'],
  });
export type AnalyzeRefineRequest = z.infer<typeof AnalyzeRefineRequestSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  mode: z.enum(['gemini', 'openai_compatible', 'mock']),
  model: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const QuotaResponseSchema = z.object({
  dailyLimit: z.number().int().positive(),
  used: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
  resetAt: z.string(),
  globalDailyLimit: z.number().int().positive().nullable().optional(),
  globalUsed: z.number().int().nonnegative().optional(),
  globalRemaining: z.number().int().nonnegative().optional(),
  globalExhausted: z.boolean().optional(),
});
export type QuotaResponse = z.infer<typeof QuotaResponseSchema>;

export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export const FOOD_ANALYSIS_JSON_SCHEMA = {
  type: 'object',
  required: [
    'status',
    'sourceKind',
    'mealTitle',
    'suggestedMealType',
    'confidence',
    'items',
  ],
  properties: {
    resultType: { type: 'string', enum: ['food'] },
    status: { type: 'string', enum: ['ok', 'not_food', 'unclear'] },
    sourceKind: { type: 'string', enum: ['photo_food', 'photo_label', 'text_ai'] },
    mealTitle: { type: 'string' },
    suggestedMealType: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    category: {
      type: 'string',
      enum: [
        'drink',
        'rice_noodle',
        'two_dish',
        'soup_noodle',
        'dim_sum',
        'packaged',
        'other',
      ],
    },
    assumption: { type: 'string' },
    notes: { type: 'string' },
    items: {
      type: 'array',
      maxItems: 20,
      items: {
        type: 'object',
        required: [
          'name',
          'portionLabel',
          'estimatedGrams',
          'calories',
          'proteinG',
          'carbsG',
          'fatG',
        ],
        properties: {
          name: { type: 'string' },
          portionLabel: { type: 'string' },
          estimatedGrams: { type: 'number' },
          calories: { type: 'number' },
          proteinG: { type: 'number' },
          carbsG: { type: 'number' },
          fatG: { type: 'number' },
          sugarG: { type: 'number' },
          sodiumMg: { type: 'number' },
        },
      },
    },
  },
} as const;
