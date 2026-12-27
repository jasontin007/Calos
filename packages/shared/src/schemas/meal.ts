import { z } from 'zod';
import { ConfidenceSchema, MealTypeSchema } from './analysis.js';

export const MealSourceTypeSchema = z.enum([
  'photo_food',
  'photo_label',
  'text_ai',
  'favorite_clone',
  'frequent_clone',
  'manual',
]);
export type MealSourceType = z.infer<typeof MealSourceTypeSchema>;

export const DateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export type DateKey = z.infer<typeof DateKeySchema>;

export const MealItemSchema = z.object({
  id: z.string().min(1),
  mealId: z.string().min(1),
  name: z.string().trim().min(1),
  portionLabel: z.string().trim().min(1),
  estimatedGrams: z.number().finite().nonnegative().nullable(),
  quantityMultiplier: z.number().finite().positive(),
  baseCalories: z.number().finite().nonnegative(),
  baseProteinG: z.number().finite().nonnegative(),
  baseCarbsG: z.number().finite().nonnegative(),
  baseFatG: z.number().finite().nonnegative(),
  // Transcribed from a nutrition label when known; null = unknown
  // (older records / backups without the field parse as null, not 0).
  baseSugarG: z.number().finite().nonnegative().nullable().default(null),
  baseSodiumMg: z.number().finite().nonnegative().nullable().default(null),
  sortOrder: z.number().int().nonnegative(),
});
export type MealItem = z.infer<typeof MealItemSchema>;

export const MealSchema = z.object({
  id: z.string().min(1),
  dateKey: DateKeySchema,
  eatenAt: z.string().min(1),
  mealType: MealTypeSchema,
  sourceType: MealSourceTypeSchema,
  title: z.string().trim().min(1),
  userNote: z.string().nullable(),
  photoLocalUri: z.string().nullable(),
  totalCalories: z.number().finite().nonnegative(),
  totalProteinG: z.number().finite().nonnegative(),
  totalCarbsG: z.number().finite().nonnegative(),
  totalFatG: z.number().finite().nonnegative(),
  // Sum of known item values; null when no item carries sugar/sodium.
  totalSugarG: z.number().finite().nonnegative().nullable().default(null),
  totalSodiumMg: z.number().finite().nonnegative().nullable().default(null),
  aiConfidence: ConfidenceSchema.nullable(),
  isFavorite: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  items: z.array(MealItemSchema),
});
export type Meal = z.infer<typeof MealSchema>;

export const MealItemDraftSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1),
  portionLabel: z.string().trim().min(1),
  estimatedGrams: z.number().finite().nonnegative().nullable(),
  quantityMultiplier: z.number().finite().positive().default(1),
  baseCalories: z.number().finite().nonnegative(),
  baseProteinG: z.number().finite().nonnegative(),
  baseCarbsG: z.number().finite().nonnegative(),
  baseFatG: z.number().finite().nonnegative(),
  // Optional on input (manual items omit them); repositories store null.
  baseSugarG: z.number().finite().nonnegative().nullable().optional(),
  baseSodiumMg: z.number().finite().nonnegative().nullable().optional(),
  sortOrder: z.number().int().nonnegative().optional(),
});
export type MealItemDraft = z.infer<typeof MealItemDraftSchema>;

export const CreateMealInputSchema = z.object({
  id: z.string().min(1).optional(),
  dateKey: DateKeySchema,
  eatenAt: z.string().min(1),
  mealType: MealTypeSchema,
  sourceType: MealSourceTypeSchema,
  title: z.string().trim().min(1),
  userNote: z.string().nullable().optional(),
  photoLocalUri: z.string().nullable().optional(),
  aiConfidence: ConfidenceSchema.nullable().optional(),
  isFavorite: z.boolean().optional(),
  items: z.array(MealItemDraftSchema),
});
export type CreateMealInput = z.infer<typeof CreateMealInputSchema>;

export const UpdateMealInputSchema = z.object({
  id: z.string().min(1),
  dateKey: DateKeySchema.optional(),
  eatenAt: z.string().min(1).optional(),
  mealType: MealTypeSchema.optional(),
  title: z.string().trim().min(1).optional(),
  userNote: z.string().nullable().optional(),
  photoLocalUri: z.string().nullable().optional(),
  isFavorite: z.boolean().optional(),
  items: z.array(MealItemDraftSchema).optional(),
});
export type UpdateMealInput = z.infer<typeof UpdateMealInputSchema>;
