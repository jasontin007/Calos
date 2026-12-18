import { z } from 'zod';
import { MealSchema } from './meal.js';
import {
  ReminderSettingSchema,
  UserProfileSchema,
  WeightLogSchema,
} from './profile.js';

export const BackupPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: z.string().min(1),
  profile: UserProfileSchema,
  meals: z.array(MealSchema),
  weightLogs: z.array(WeightLogSchema),
  reminderSettings: z.array(ReminderSettingSchema),
});
export type BackupPayload = z.infer<typeof BackupPayloadSchema>;
