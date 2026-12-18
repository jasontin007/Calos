import { z } from 'zod';
import { LocaleSchema } from './analysis.js';
import { DateKeySchema } from './meal.js';

export const GenderSchema = z.enum(['male', 'female', 'other']);
export type Gender = z.infer<typeof GenderSchema>;

export const ActivityLevelSchema = z.enum([
  'sedentary',
  'light',
  'moderate',
  'active',
  'very_active',
]);
export type ActivityLevel = z.infer<typeof ActivityLevelSchema>;

export const GoalTypeSchema = z.enum(['lose', 'maintain', 'gain']);
export type GoalType = z.infer<typeof GoalTypeSchema>;

export const UnitSystemSchema = z.enum(['metric', 'imperial']);
export type UnitSystem = z.infer<typeof UnitSystemSchema>;

export const ThemeModeSchema = z.enum(['system', 'light', 'dark']);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const ReminderMealTypeSchema = z.enum(['breakfast', 'lunch', 'dinner']);
export type ReminderMealType = z.infer<typeof ReminderMealTypeSchema>;

export const UserProfileSchema = z.object({
  id: z.literal(1),
  gender: GenderSchema,
  age: z.number().int().min(10).max(120),
  heightCm: z.number().finite().positive().max(300),
  weightKg: z.number().finite().positive().max(500),
  targetWeightKg: z.number().finite().positive().max(500).nullable(),
  activityLevel: ActivityLevelSchema,
  goalType: GoalTypeSchema,
  weeklyRateKg: z.number().finite().nonnegative().max(2),
  targetCalories: z.number().int().positive(),
  targetProteinG: z.number().int().nonnegative(),
  targetCarbsG: z.number().int().nonnegative(),
  targetFatG: z.number().int().nonnegative(),
  isManualOverride: z.boolean(),
  locale: LocaleSchema,
  unitSystem: UnitSystemSchema,
  themeMode: ThemeModeSchema,
  onboardingCompleted: z.boolean(),
  updatedAt: z.string().min(1),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const WeightLogSchema = z.object({
  id: z.string().min(1),
  dateKey: DateKeySchema,
  weightKg: z.number().finite().positive().max(500),
  note: z.string().nullable(),
  recordedAt: z.string().min(1),
});
export type WeightLog = z.infer<typeof WeightLogSchema>;

export const ReminderSettingSchema = z.object({
  mealType: ReminderMealTypeSchema,
  enabled: z.boolean(),
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59),
  notificationId: z.string().nullable(),
});
export type ReminderSetting = z.infer<typeof ReminderSettingSchema>;
