import { randomUUID } from 'expo-crypto';
import {
  UserProfileSchema,
  type ActivityLevel,
  type Gender,
  type GoalType,
  type Locale,
  type ThemeMode,
  type UnitSystem,
  type UserProfile,
} from '@calos/shared';
import { generateUuidV4, type DbClient } from '../client';

interface UserProfileRow {
  id: number;
  gender: string;
  age: number;
  height_cm: number;
  weight_kg: number;
  target_weight_kg: number | null;
  activity_level: string;
  goal_type: string;
  weekly_rate_kg: number;
  target_calories: number;
  target_protein_g: number;
  target_carbs_g: number;
  target_fat_g: number;
  is_manual_override: number;
  locale: string;
  unit_system: string;
  theme_mode: string;
  onboarding_completed: number;
  updated_at: string;
}

const DEFAULT_PROFILE_BASE: Omit<UserProfile, 'updatedAt'> = {
  id: 1,
  gender: 'male',
  age: 28,
  heightCm: 170,
  weightKg: 68,
  targetWeightKg: null,
  activityLevel: 'moderate',
  goalType: 'maintain',
  weeklyRateKg: 0.5,
  targetCalories: 2000,
  targetProteinG: 125,
  targetCarbsG: 225,
  targetFatG: 67,
  isManualOverride: false,
  locale: 'zh-TW',
  unitSystem: 'metric',
  themeMode: 'system',
  onboardingCompleted: false,
};

function mapProfileRow(row: UserProfileRow): UserProfile {
  return UserProfileSchema.parse({
    id: 1,
    gender: row.gender as Gender,
    age: Number(row.age),
    heightCm: Number(row.height_cm),
    weightKg: Number(row.weight_kg),
    targetWeightKg:
      row.target_weight_kg !== null && row.target_weight_kg !== undefined
        ? Number(row.target_weight_kg)
        : null,
    activityLevel: row.activity_level as ActivityLevel,
    goalType: row.goal_type as GoalType,
    weeklyRateKg: Number(row.weekly_rate_kg),
    targetCalories: Math.round(Number(row.target_calories)),
    targetProteinG: Math.round(Number(row.target_protein_g)),
    targetCarbsG: Math.round(Number(row.target_carbs_g)),
    targetFatG: Math.round(Number(row.target_fat_g)),
    isManualOverride: Boolean(row.is_manual_override),
    locale: row.locale as Locale,
    unitSystem: row.unit_system as UnitSystem,
    themeMode: row.theme_mode as ThemeMode,
    onboardingCompleted: Boolean(row.onboarding_completed),
    updatedAt: row.updated_at,
  });
}

export async function getProfile(db: DbClient): Promise<UserProfile> {
  const row = await db.getFirstAsync<UserProfileRow>(
    'SELECT * FROM user_profile WHERE id = 1;'
  );
  if (!row) {
    return upsertProfile(db, {});
  }
  return mapProfileRow(row);
}

export type UpsertProfilePatch = Partial<Omit<UserProfile, 'id' | 'updatedAt'>> & {
  updatedAt?: string;
};

export async function upsertProfile(
  db: DbClient,
  patch: UpsertProfilePatch
): Promise<UserProfile> {
  const existingRow = await db.getFirstAsync<UserProfileRow>(
    'SELECT * FROM user_profile WHERE id = 1;'
  );
  const existing: UserProfile = existingRow
    ? mapProfileRow(existingRow)
    : { ...DEFAULT_PROFILE_BASE, updatedAt: new Date().toISOString() };

  const merged = UserProfileSchema.parse({
    ...existing,
    ...patch,
    id: 1,
    updatedAt: patch.updatedAt ?? new Date().toISOString(),
  });

  await db.runAsync(
    `INSERT INTO user_profile (
      id, gender, age, height_cm, weight_kg, target_weight_kg,
      activity_level, goal_type, weekly_rate_kg,
      target_calories, target_protein_g, target_carbs_g, target_fat_g,
      is_manual_override, locale, unit_system, theme_mode,
      onboarding_completed, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      gender = excluded.gender,
      age = excluded.age,
      height_cm = excluded.height_cm,
      weight_kg = excluded.weight_kg,
      target_weight_kg = excluded.target_weight_kg,
      activity_level = excluded.activity_level,
      goal_type = excluded.goal_type,
      weekly_rate_kg = excluded.weekly_rate_kg,
      target_calories = excluded.target_calories,
      target_protein_g = excluded.target_protein_g,
      target_carbs_g = excluded.target_carbs_g,
      target_fat_g = excluded.target_fat_g,
      is_manual_override = excluded.is_manual_override,
      locale = excluded.locale,
      unit_system = excluded.unit_system,
      theme_mode = excluded.theme_mode,
      onboarding_completed = excluded.onboarding_completed,
      updated_at = excluded.updated_at;`,
    [
      1,
      merged.gender,
      merged.age,
      merged.heightCm,
      merged.weightKg,
      merged.targetWeightKg,
      merged.activityLevel,
      merged.goalType,
      merged.weeklyRateKg,
      merged.targetCalories,
      merged.targetProteinG,
      merged.targetCarbsG,
      merged.targetFatG,
      merged.isManualOverride ? 1 : 0,
      merged.locale,
      merged.unitSystem,
      merged.themeMode,
      merged.onboardingCompleted ? 1 : 0,
      merged.updatedAt,
    ]
  );

  return merged;
}

export async function getAppMeta(
  db: DbClient,
  key: string
): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_meta WHERE key = ?;',
    [key]
  );
  return row ? row.value : null;
}

const UPSERT_APP_META_SQL = `INSERT INTO app_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value;`;
const DELETE_APP_META_SQL = 'DELETE FROM app_meta WHERE key = ?;';
const DELETE_APP_META_IF_VALUE_SQL =
  'DELETE FROM app_meta WHERE key = ? AND value = ?;';

export async function setAppMeta(
  db: DbClient,
  key: string,
  value: string
): Promise<void> {
  await db.runAsync(UPSERT_APP_META_SQL, [key, value]);
}

export function setAppMetaSync(
  db: DbClient,
  key: string,
  value: string
): void {
  db.runSync(UPSERT_APP_META_SQL, [key, value]);
}

export async function deleteAppMeta(db: DbClient, key: string): Promise<void> {
  await db.runAsync(DELETE_APP_META_SQL, [key]);
}

export function deleteAppMetaSync(db: DbClient, key: string): void {
  db.runSync(DELETE_APP_META_SQL, [key]);
}

export function deleteAppMetaIfValueSync(
  db: DbClient,
  key: string,
  expectedValue: string
): void {
  db.runSync(DELETE_APP_META_IF_VALUE_SQL, [key, expectedValue]);
}

export async function getOrCreateDeviceId(db: DbClient): Promise<string> {
  const existing = await getAppMeta(db, 'device_id');
  if (existing && existing.length > 0) {
    return existing;
  }

  let deviceId: string;
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    deviceId = globalThis.crypto.randomUUID();
  } else {
    try {
      deviceId = randomUUID();
    } catch {
      deviceId = generateUuidV4();
    }
  }

  await setAppMeta(db, 'device_id', deviceId);
  return deviceId;
}
