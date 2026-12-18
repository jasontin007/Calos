import {
  ReminderSettingSchema,
  type ReminderMealType,
  type ReminderSetting,
} from '@calos/shared';
import type { DbClient } from '../client';

interface ReminderSettingRow {
  meal_type: string;
  enabled: number;
  hour: number;
  minute: number;
  notification_id: string | null;
}

const MEAL_ORDER: Record<ReminderMealType, number> = {
  breakfast: 0,
  lunch: 1,
  dinner: 2,
};

function mapReminderRow(row: ReminderSettingRow): ReminderSetting {
  return ReminderSettingSchema.parse({
    mealType: row.meal_type as ReminderMealType,
    enabled: Boolean(row.enabled),
    hour: Number(row.hour),
    minute: Number(row.minute),
    notificationId: row.notification_id,
  });
}

export async function getAllReminders(
  db: DbClient
): Promise<ReminderSetting[]> {
  const rows = await db.getAllAsync<ReminderSettingRow>(
    'SELECT * FROM reminder_settings;'
  );
  return rows
    .map(mapReminderRow)
    .sort((a, b) => MEAL_ORDER[a.mealType] - MEAL_ORDER[b.mealType]);
}

export async function upsertReminder(
  db: DbClient,
  setting: ReminderSetting
): Promise<ReminderSetting> {
  const validated = ReminderSettingSchema.parse(setting);

  await db.runAsync(
    `INSERT INTO reminder_settings (meal_type, enabled, hour, minute, notification_id)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(meal_type) DO UPDATE SET
       enabled = excluded.enabled,
       hour = excluded.hour,
       minute = excluded.minute,
       notification_id = excluded.notification_id;`,
    [
      validated.mealType,
      validated.enabled ? 1 : 0,
      validated.hour,
      validated.minute,
      validated.notificationId,
    ]
  );

  return validated;
}
