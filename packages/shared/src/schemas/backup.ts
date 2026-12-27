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
  // Normalized titles hidden from the Frequent row (app_meta
  // `frequent_hidden_v1`). Optional so backups written before this
  // field existed still parse; restoring one leaves the device's
  // current hidden list untouched.
  frequentHidden: z.array(z.string()).optional(),
});
export type BackupPayload = z.infer<typeof BackupPayloadSchema>;
