import type { DbClient } from './client';

export const CURRENT_SCHEMA_VERSION = 3;

const SCHEMA_V1_DDL = `
CREATE TABLE IF NOT EXISTS user_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  gender TEXT NOT NULL DEFAULT 'male',
  age INTEGER NOT NULL DEFAULT 28,
  height_cm REAL NOT NULL DEFAULT 170,
  weight_kg REAL NOT NULL DEFAULT 68,
  target_weight_kg REAL,
  activity_level TEXT NOT NULL DEFAULT 'moderate',
  goal_type TEXT NOT NULL DEFAULT 'maintain',
  weekly_rate_kg REAL NOT NULL DEFAULT 0.5,
  target_calories INTEGER NOT NULL DEFAULT 2000,
  target_protein_g INTEGER NOT NULL DEFAULT 125,
  target_carbs_g INTEGER NOT NULL DEFAULT 225,
  target_fat_g INTEGER NOT NULL DEFAULT 67,
  is_manual_override INTEGER NOT NULL DEFAULT 0,
  locale TEXT NOT NULL DEFAULT 'zh-TW',
  unit_system TEXT NOT NULL DEFAULT 'metric',
  theme_mode TEXT NOT NULL DEFAULT 'system',
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meals (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL,
  eaten_at TEXT NOT NULL,
  meal_type TEXT NOT NULL,
  source_type TEXT NOT NULL,
  title TEXT NOT NULL,
  user_note TEXT,
  photo_local_uri TEXT,
  total_calories REAL NOT NULL DEFAULT 0,
  total_protein_g REAL NOT NULL DEFAULT 0,
  total_carbs_g REAL NOT NULL DEFAULT 0,
  total_fat_g REAL NOT NULL DEFAULT 0,
  ai_confidence TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meals_date_key ON meals(date_key);
CREATE INDEX IF NOT EXISTS idx_meals_favorite ON meals(is_favorite, updated_at DESC);

CREATE TABLE IF NOT EXISTS meal_items (
  id TEXT PRIMARY KEY,
  meal_id TEXT NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  portion_label TEXT NOT NULL,
  estimated_grams REAL,
  quantity_multiplier REAL NOT NULL DEFAULT 1.0,
  base_calories REAL NOT NULL DEFAULT 0,
  base_protein_g REAL NOT NULL DEFAULT 0,
  base_carbs_g REAL NOT NULL DEFAULT 0,
  base_fat_g REAL NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_meal_items_meal_id ON meal_items(meal_id);

CREATE TABLE IF NOT EXISTS weight_logs (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL UNIQUE,
  weight_kg REAL NOT NULL,
  note TEXT,
  recorded_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_weight_logs_date_key ON weight_logs(date_key DESC);

CREATE TABLE IF NOT EXISTS reminder_settings (
  meal_type TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  hour INTEGER NOT NULL,
  minute INTEGER NOT NULL,
  notification_id TEXT
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export async function runMigrations(db: DbClient): Promise<void> {
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const versionRow = await db.getFirstAsync<{ user_version: number }>(
    'PRAGMA user_version;'
  );
  const currentVersion = Number(versionRow?.user_version ?? 0);

  if (currentVersion < 1) {
    const now = new Date().toISOString();
    await db.withTransactionAsync(async () => {
      await db.execAsync(SCHEMA_V1_DDL);

      await db.runAsync(
        `INSERT OR IGNORE INTO user_profile (
          id, gender, age, height_cm, weight_kg, target_weight_kg,
          activity_level, goal_type, weekly_rate_kg,
          target_calories, target_protein_g, target_carbs_g, target_fat_g,
          is_manual_override, locale, unit_system, theme_mode,
          onboarding_completed, updated_at
        ) VALUES (1, 'male', 28, 170, 68, NULL, 'moderate', 'maintain', 0.5, 2000, 125, 225, 67, 0, 'zh-TW', 'metric', 'system', 0, ?);`,
        [now]
      );

      await db.runAsync(
        `INSERT OR IGNORE INTO reminder_settings (meal_type, enabled, hour, minute, notification_id)
         VALUES ('breakfast', 0, 8, 30, NULL), ('lunch', 0, 12, 30, NULL), ('dinner', 0, 18, 30, NULL);`
      );

      await db.execAsync('PRAGMA user_version = 1;');
    });
  }

  if (currentVersion < 2) {
    // Phase B label OCR: sugar/sodium transcribed from nutrition labels.
    // Nullable with no default — existing records stay NULL (unknown),
    // never 0, so statistics do not treat them as zero intake.
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE meals ADD COLUMN total_sugar_g REAL;
        ALTER TABLE meals ADD COLUMN total_sodium_mg REAL;
        ALTER TABLE meal_items ADD COLUMN base_sugar_g REAL;
        ALTER TABLE meal_items ADD COLUMN base_sodium_mg REAL;
      `);
      await db.execAsync('PRAGMA user_version = 2;');
    });
  }

  if (currentVersion < 3) {
    // UX Quick Wins #3 soft delete: deleting a meal stamps deleted_at
    // and hides it from every read; the row (and its thumbnail) is
    // only hard-deleted once the 5s undo window expires. NULL = live.
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE meals ADD COLUMN deleted_at TEXT;
        CREATE INDEX IF NOT EXISTS idx_meals_deleted_at ON meals(deleted_at);
      `);
      await db.execAsync('PRAGMA user_version = 3;');
    });
  }
}
