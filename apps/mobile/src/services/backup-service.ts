import { getDocumentAsync } from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import {
  BackupPayloadSchema,
  computeMealTotals,
  computeScaledItemValues,
  type BackupPayload,
  type Locale,
  type Meal,
  type ReminderSetting,
  type UserProfile,
} from '@calos/shared';
import type { DbClient } from '../db/client';
import { getAllMealsWithItems } from '../db/repositories/mealsRepo';
import { getProfile, setAppMeta } from '../db/repositories/profileRepo';
import { getAllReminders } from '../db/repositories/reminderRepo';
import { getWeightLogs } from '../db/repositories/weightRepo';
import {
  FREQUENT_HIDDEN_META_KEY,
  loadFrequentHidden,
  sanitizeFrequentHidden,
} from './frequent-meals';
import { rescheduleAllEnabledReminders } from './notifications';

export const MEALS_CSV_HEADER =
  'Date,Time,MealType,Title,ItemName,Portion,Multiplier,Calories_kcal,Protein_g,Carbs_g,Fat_g,Sugar_g,Sodium_mg,Note';

export interface RestoreBackupResult {
  profile: UserProfile;
  mealsCount: number;
  weightLogsCount: number;
  reminderSettings: ReminderSetting[];
}

export async function createBackupPayload(
  db: DbClient
): Promise<BackupPayload> {
  // app_meta as a whole is not backed up (device id, API URL and the
  // like stay on this device); the Frequent hidden list is the one
  // key that travels, as an optional payload field.
  const [profile, meals, weightLogs, reminderSettings, frequentHidden] =
    await Promise.all([
      getProfile(db),
      getAllMealsWithItems(db),
      getWeightLogs(db),
      getAllReminders(db),
      loadFrequentHidden(db),
    ]);

  return BackupPayloadSchema.parse({
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    profile,
    meals,
    weightLogs,
    reminderSettings,
    frequentHidden,
  });
}

export async function restoreBackupPayload(
  db: DbClient,
  rawJson: string
): Promise<RestoreBackupResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON backup file');
  }

  const payload = BackupPayloadSchema.parse(parsed);
  const clearedReminders: ReminderSetting[] = payload.reminderSettings.map(
    (setting) => ({
      ...setting,
      notificationId: null,
    })
  );

  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM meal_items;');
    await db.runAsync('DELETE FROM meals;');
    await db.runAsync('DELETE FROM weight_logs;');
    await db.runAsync('DELETE FROM reminder_settings;');
    await db.runAsync('DELETE FROM user_profile;');

    const p = payload.profile;
    await db.runAsync(
      `INSERT INTO user_profile (
        id, gender, age, height_cm, weight_kg, target_weight_kg,
        activity_level, goal_type, weekly_rate_kg,
        target_calories, target_protein_g, target_carbs_g, target_fat_g,
        is_manual_override, locale, unit_system, theme_mode,
        onboarding_completed, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        1,
        p.gender,
        p.age,
        p.heightCm,
        p.weightKg,
        p.targetWeightKg,
        p.activityLevel,
        p.goalType,
        p.weeklyRateKg,
        p.targetCalories,
        p.targetProteinG,
        p.targetCarbsG,
        p.targetFatG,
        p.isManualOverride ? 1 : 0,
        p.locale,
        p.unitSystem,
        p.themeMode,
        p.onboardingCompleted ? 1 : 0,
        p.updatedAt,
      ]
    );

    for (const meal of payload.meals) {
      const totals =
        meal.items.length > 0
          ? computeMealTotals(meal.items)
          : {
              totalCalories: meal.totalCalories,
              totalProteinG: meal.totalProteinG,
              totalCarbsG: meal.totalCarbsG,
              totalFatG: meal.totalFatG,
              totalSugarG: meal.totalSugarG ?? null,
              totalSodiumMg: meal.totalSodiumMg ?? null,
            };

      await db.runAsync(
        `INSERT INTO meals (
          id, date_key, eaten_at, meal_type, source_type, title,
          user_note, photo_local_uri,
          total_calories, total_protein_g, total_carbs_g, total_fat_g,
          total_sugar_g, total_sodium_mg,
          ai_confidence, is_favorite, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          meal.id,
          meal.dateKey,
          meal.eatenAt,
          meal.mealType,
          meal.sourceType,
          meal.title,
          meal.userNote,
          meal.photoLocalUri,
          totals.totalCalories,
          totals.totalProteinG,
          totals.totalCarbsG,
          totals.totalFatG,
          totals.totalSugarG,
          totals.totalSodiumMg,
          meal.aiConfidence,
          meal.isFavorite ? 1 : 0,
          meal.createdAt,
          meal.updatedAt,
        ]
      );

      for (const item of meal.items) {
        await db.runAsync(
          `INSERT INTO meal_items (
            id, meal_id, name, portion_label, estimated_grams,
            quantity_multiplier, base_calories, base_protein_g, base_carbs_g, base_fat_g,
            base_sugar_g, base_sodium_mg,
            sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            item.id,
            meal.id,
            item.name,
            item.portionLabel,
            item.estimatedGrams,
            item.quantityMultiplier,
            item.baseCalories,
            item.baseProteinG,
            item.baseCarbsG,
            item.baseFatG,
            item.baseSugarG ?? null,
            item.baseSodiumMg ?? null,
            item.sortOrder,
          ]
        );
      }
    }

    for (const log of payload.weightLogs) {
      await db.runAsync(
        `INSERT INTO weight_logs (id, date_key, weight_kg, note, recorded_at)
         VALUES (?, ?, ?, ?, ?);`,
        [log.id, log.dateKey, log.weightKg, log.note, log.recordedAt]
      );
    }

    for (const reminder of clearedReminders) {
      await db.runAsync(
        `INSERT INTO reminder_settings (meal_type, enabled, hour, minute, notification_id)
         VALUES (?, ?, ?, ?, NULL);`,
        [
          reminder.mealType,
          reminder.enabled ? 1 : 0,
          reminder.hour,
          reminder.minute,
        ]
      );
    }

    // Backups from before the Frequent row have no frequentHidden
    // field: leave the device's current hidden list (and the rest of
    // app_meta) untouched, as restore always has.
    if (payload.frequentHidden !== undefined) {
      await db.runAsync(
        `INSERT INTO app_meta (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
        [
          FREQUENT_HIDDEN_META_KEY,
          JSON.stringify(sanitizeFrequentHidden(payload.frequentHidden)),
        ]
      );
    }
  });

  return {
    profile: payload.profile,
    mealsCount: payload.meals.length,
    weightLogsCount: payload.weightLogs.length,
    reminderSettings: clearedReminders,
  };
}

export function escapeCsvField(
  value: string | number | null | undefined
): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  if (
    str.includes(',') ||
    str.includes('"') ||
    str.includes('\n') ||
    str.includes('\r')
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatMealTime(eatenAt: string): string {
  const parsed = new Date(eatenAt);
  if (!Number.isNaN(parsed.getTime())) {
    const hours = String(parsed.getHours()).padStart(2, '0');
    const minutes = String(parsed.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  }
  const match = /T(\d{2}:\d{2})/.exec(eatenAt);
  return match ? match[1] : eatenAt;
}

export function generateMealsCsv(meals: readonly Meal[]): string {
  const lines: string[] = [MEALS_CSV_HEADER];

  for (const meal of meals) {
    const timeStr = formatMealTime(meal.eatenAt);
    if (meal.items.length === 0) {
      const row = [
        meal.dateKey,
        timeStr,
        meal.mealType,
        meal.title,
        meal.title,
        '-',
        1,
        meal.totalCalories,
        meal.totalProteinG,
        meal.totalCarbsG,
        meal.totalFatG,
        meal.totalSugarG ?? null,
        meal.totalSodiumMg ?? null,
        meal.userNote ?? '',
      ].map(escapeCsvField);
      lines.push(row.join(','));
      continue;
    }

    for (const item of meal.items) {
      const scaled = computeScaledItemValues(item);
      const row = [
        meal.dateKey,
        timeStr,
        meal.mealType,
        meal.title,
        item.name,
        item.portionLabel,
        item.quantityMultiplier,
        scaled.calories,
        scaled.proteinG,
        scaled.carbsG,
        scaled.fatG,
        scaled.sugarG,
        scaled.sodiumMg,
        meal.userNote ?? '',
      ].map(escapeCsvField);
      lines.push(row.join(','));
    }
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

function getFileDateStamp(date: Date = new Date()): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

export async function exportJsonBackup(
  db: DbClient
): Promise<{ uri: string; exportedAt: string }> {
  const payload = await createBackupPayload(db);

  const targetDir = Paths.cache ?? Paths.document;
  if (!targetDir) {
    throw new Error('No writable directory available');
  }

  const file = new File(targetDir, `calos-backup-${getFileDateStamp()}.json`);
  file.create({ intermediates: true, overwrite: true });
  await file.write(JSON.stringify(payload, null, 2), { encoding: 'utf8' });

  await setAppMeta(db, 'last_backup_at', payload.exportedAt);

  if (await isAvailableAsync()) {
    await shareAsync(file.uri, {
      mimeType: 'application/json',
      UTI: 'public.json',
      dialogTitle: 'Calos Backup (JSON)',
    });
  }

  return { uri: file.uri, exportedAt: payload.exportedAt };
}

export type PickRestoreBackupResult =
  | { canceled: true }
  | ({ canceled: false } & RestoreBackupResult);

export async function pickAndRestoreJsonBackup(
  db: DbClient,
  fallbackLocale: Locale = 'zh-TW'
): Promise<PickRestoreBackupResult> {
  const picked = await getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (picked.canceled || !picked.assets || picked.assets.length === 0) {
    return { canceled: true };
  }

  const asset = picked.assets[0];
  const rawJson = asset.file
    ? await asset.file.text()
    : await new File(asset.uri).text();

  const restored = await restoreBackupPayload(db, rawJson);

  let reminderSettings = restored.reminderSettings;
  try {
    reminderSettings = await rescheduleAllEnabledReminders(
      db,
      restored.profile.locale ?? fallbackLocale
    );
  } catch {
    // Notification rescheduling may fail in environments without notification permissions
  }

  return {
    canceled: false,
    ...restored,
    reminderSettings,
  };
}

export async function exportMealsCsv(
  db: DbClient
): Promise<{ uri: string; rowCount: number }> {
  const meals = await getAllMealsWithItems(db);

  const targetDir = Paths.cache ?? Paths.document;
  if (!targetDir) {
    throw new Error('No writable directory available');
  }

  const csvContent = generateMealsCsv(meals);
  const file = new File(targetDir, `calos-meals-${getFileDateStamp()}.csv`);
  file.create({ intermediates: true, overwrite: true });
  await file.write(csvContent, { encoding: 'utf8' });

  if (await isAvailableAsync()) {
    await shareAsync(file.uri, {
      mimeType: 'text/csv',
      UTI: 'public.comma-separated-values-text',
      dialogTitle: 'Calos Meals Export (CSV)',
    });
  }

  const rowCount = meals.reduce(
    (sum, meal) => sum + Math.max(meal.items.length, 1),
    0
  );

  return { uri: file.uri, rowCount };
}
