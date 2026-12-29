import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calculateStreak, type Meal } from '@calos/shared';
import type { DbClient } from '../db/client';
import { runMigrations } from '../db/migrations';
import {
  createMeal,
  getAllMealsWithItems,
  getDailySummaries,
  getMealById,
  updateMeal,
} from '../db/repositories/mealsRepo';
import { getProfile, upsertProfile } from '../db/repositories/profileRepo';
import { getAllReminders, upsertReminder } from '../db/repositories/reminderRepo';
import { getWeightLogs, upsertWeightLog } from '../db/repositories/weightRepo';
import {
  MEALS_CSV_HEADER,
  createBackupPayload,
  generateMealsCsv,
  restoreBackupPayload,
} from '../services/backup-service';
import {
  createInMemoryTestDb,
  type TestDbHandle,
} from './sqlite-test-adapter';

/** Minimal RFC 4180 CSV parser to empirically verify CSV round-trip fidelity. */
function parseRfc4180Csv(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && csvText[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

describe('Calos Mobile empirical challenger probes', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
  });

  afterEach(() => {
    handle.close();
  });

  it('preserves base_* values without drift across repeated SQLite updateMeal 0.5x -> 1.5x -> 1x round-trips', async () => {
    const created = await createMeal(handle.client, {
      dateKey: '2026-04-15',
      eatenAt: '2026-04-15T12:00:00.000Z',
      mealType: 'lunch',
      sourceType: 'photo_food',
      title: '便當',
      items: [
        {
          name: '雞腿',
          portionLabel: '1支',
          estimatedGrams: 160,
          quantityMultiplier: 1,
          baseCalories: 333.3,
          baseProteinG: 24.7,
          baseCarbsG: 4.3,
          baseFatG: 22.1,
        },
      ],
    });

    for (const mult of [0.5, 1.5, 1, 0.5, 1.5, 1]) {
      const existing = await getMealById(handle.client, created.id);
      expect(existing).not.toBeNull();
      await updateMeal(handle.client, {
        id: created.id,
        items: existing!.items.map((it) => ({
          id: it.id,
          name: it.name,
          portionLabel: it.portionLabel,
          estimatedGrams: it.estimatedGrams,
          quantityMultiplier: mult,
          baseCalories: it.baseCalories,
          baseProteinG: it.baseProteinG,
          baseCarbsG: it.baseCarbsG,
          baseFatG: it.baseFatG,
          sortOrder: it.sortOrder,
        })),
      });
    }

    const finalMeal = await getMealById(handle.client, created.id);
    expect(finalMeal).not.toBeNull();
    expect(finalMeal!.totalCalories).toBe(333.3);
    expect(finalMeal!.totalProteinG).toBe(24.7);
    expect(finalMeal!.totalCarbsG).toBe(4.3);
    expect(finalMeal!.totalFatG).toBe(22.1);
    expect(finalMeal!.items[0].baseCalories).toBe(333.3);
    expect(finalMeal!.items[0].quantityMultiplier).toBe(1);
  });

  it('computes SQLite daily summary streaks accurately across leap-year and year boundaries', async () => {
    for (const dateKey of [
      '2024-02-28',
      '2024-02-29',
      '2024-03-01',
      '2025-12-31',
      '2026-01-01',
    ]) {
      await createMeal(handle.client, {
        dateKey,
        eatenAt: `${dateKey}T12:00:00.000Z`,
        mealType: 'lunch',
        sourceType: 'manual',
        title: `Meal ${dateKey}`,
        items: [
          {
            name: 'Combo',
            portionLabel: '1 serving',
            estimatedGrams: 500,
            quantityMultiplier: 1,
            baseCalories: 1800,
            baseProteinG: 110,
            baseCarbsG: 200,
            baseFatG: 60,
          },
        ],
      });
    }

    const summaries = await getDailySummaries(handle.client);
    const leapStreak = calculateStreak({
      dailySummaries: summaries,
      targetCalories: 2000,
      todayDateKey: '2024-03-01',
    });
    expect(leapStreak.currentStreak).toBe(3);

    const yearStreak = calculateStreak({
      dailySummaries: summaries,
      targetCalories: 2000,
      todayDateKey: '2026-01-01',
    });
    expect(yearStreak.currentStreak).toBe(2);
    expect(yearStreak.longestStreak).toBe(3);
  });

  it('rolls back restoreBackupPayload atomically when meal_items insert fails mid-transaction', async () => {
    await upsertProfile(handle.client, {
      gender: 'female',
      targetCalories: 1888,
      onboardingCompleted: true,
    });
    const existingMeal = await createMeal(handle.client, {
      dateKey: '2026-04-12',
      eatenAt: '2026-04-12T12:00:00.000Z',
      mealType: 'lunch',
      sourceType: 'manual',
      title: 'Protected Existing Meal',
      items: [
        {
          name: 'Protected Item',
          portionLabel: '1 bowl',
          estimatedGrams: 250,
          quantityMultiplier: 1,
          baseCalories: 500,
          baseProteinG: 30,
          baseCarbsG: 50,
          baseFatG: 20,
        },
      ],
    });
    await upsertWeightLog(handle.client, {
      dateKey: '2026-04-12',
      weightKg: 61.5,
    });
    await upsertReminder(handle.client, {
      mealType: 'breakfast',
      enabled: true,
      hour: 8,
      minute: 0,
      notificationId: 'keep-me',
    });

    const baselinePayload = await createBackupPayload(handle.client);

    // Duplicate meal_item ID passes BackupPayloadSchema but fails SQLite PRIMARY KEY on meal_items AFTER user_profile & meals were mutated
    const corruptMealItemPayload = {
      ...baselinePayload,
      profile: { ...baselinePayload.profile, targetCalories: 1234 },
      meals: [
        {
          ...existingMeal,
          id: 'new-meal-1',
          title: 'Should Be Rolled Back',
          items: [
            { ...existingMeal.items[0], id: 'dup-item-id', mealId: 'new-meal-1' },
            { ...existingMeal.items[0], id: 'dup-item-id', mealId: 'new-meal-1' },
          ],
        },
      ],
      weightLogs: [],
    };

    await expect(
      restoreBackupPayload(handle.client, JSON.stringify(corruptMealItemPayload))
    ).rejects.toThrow();

    // Every table must remain identical to pre-restore state
    const profileAfter = await getProfile(handle.client);
    expect(profileAfter.targetCalories).toBe(1888);
    expect(profileAfter.gender).toBe('female');

    const mealsAfter = await getAllMealsWithItems(handle.client);
    expect(mealsAfter).toHaveLength(1);
    expect(mealsAfter[0].id).toBe(existingMeal.id);
    expect(mealsAfter[0].items).toHaveLength(1);

    const weightsAfter = await getWeightLogs(handle.client);
    expect(weightsAfter).toHaveLength(1);
    expect(weightsAfter[0].weightKg).toBe(61.5);

    const remindersAfter = await getAllReminders(handle.client);
    expect(remindersAfter[0].notificationId).toBe('keep-me');
  });

  it('rolls back restoreBackupPayload atomically when user_profile insert fails mid-transaction', async () => {
    await upsertProfile(handle.client, {
      targetCalories: 2222,
      onboardingCompleted: true,
    });
    await createMeal(handle.client, {
      dateKey: '2026-04-12',
      eatenAt: '2026-04-12T12:00:00.000Z',
      mealType: 'dinner',
      sourceType: 'manual',
      title: 'Surviving Dinner',
      items: [
        {
          name: 'Salmon',
          portionLabel: '1 fillet',
          estimatedGrams: 180,
          quantityMultiplier: 1,
          baseCalories: 380,
          baseProteinG: 34,
          baseCarbsG: 0,
          baseFatG: 26,
        },
      ],
    });

    const validPayload = await createBackupPayload(handle.client);

    const failingProfileDb: DbClient = {
      execAsync: (sql) => handle.client.execAsync(sql),
      getFirstAsync: (sql, params) => handle.client.getFirstAsync(sql, params),
      getAllAsync: (sql, params) => handle.client.getAllAsync(sql, params),
      withTransactionAsync: (fn) => handle.client.withTransactionAsync(fn),
      runSync: (sql, params) => handle.client.runSync(sql, params),
      withTransactionSync: (fn) => handle.client.withTransactionSync!(fn),
      async runAsync(sql, params) {
        if (sql.includes('INSERT INTO user_profile')) {
          throw new Error('Simulated user_profile insert failure');
        }
        return handle.client.runAsync(sql, params);
      },
    };

    await expect(
      restoreBackupPayload(failingProfileDb, JSON.stringify(validPayload))
    ).rejects.toThrow('Simulated user_profile insert failure');

    // Existing profile and meals must survive despite DELETE statements executing before INSERT INTO user_profile
    const profileAfter = await getProfile(handle.client);
    expect(profileAfter.targetCalories).toBe(2222);

    const mealsAfter = await getAllMealsWithItems(handle.client);
    expect(mealsAfter).toHaveLength(1);
    expect(mealsAfter[0].title).toBe('Surviving Dinner');
  });

  it('produces valid RFC 4180 CSV with UTF-8 BOM, quotes, commas, CRLF/LF newlines, Traditional Chinese, and 0-item fallback', () => {
    const meals: Meal[] = [
      {
        id: 'm1',
        dateKey: '2026-04-12',
        eatenAt: '2026-04-12T12:30:00',
        mealType: 'lunch',
        sourceType: 'photo_food',
        title: '招牌"滷雞腿", 特製\r\n便當',
        userNote: '備註：去皮,\n"少飯"',
        photoLocalUri: null,
        totalCalories: 460,
        totalProteinG: 30.5,
        totalCarbsG: 35,
        totalFatG: 21.3,
        totalSugarG: null,
        totalSodiumMg: null,
        aiConfidence: 'high',
        isFavorite: false,
        createdAt: '2026-04-12T12:30:00.000Z',
        updatedAt: '2026-04-12T12:30:00.000Z',
        items: [
          {
            id: 'i1',
            mealId: 'm1',
            name: '滷雞腿, "去皮"',
            portionLabel: '1支 (150g)',
            estimatedGrams: 150,
            quantityMultiplier: 1.5,
            baseCalories: 200,
            baseProteinG: 20,
            baseCarbsG: 2,
            baseFatG: 12,
            baseSugarG: null,
            baseSodiumMg: null,
            sortOrder: 0,
          },
        ],
      },
      {
        id: 'm2',
        dateKey: '2026-04-12',
        eatenAt: '2026-04-12T19:00:00',
        mealType: 'dinner',
        sourceType: 'manual',
        title: '空項目餐點',
        userNote: null,
        photoLocalUri: null,
        totalCalories: 350,
        totalProteinG: 20,
        totalCarbsG: 40,
        totalFatG: 10,
        totalSugarG: null,
        totalSodiumMg: null,
        aiConfidence: null,
        isFavorite: false,
        createdAt: '2026-04-12T19:00:00.000Z',
        updatedAt: '2026-04-12T19:00:00.000Z',
        items: [],
      },
    ];

    const csv = generateMealsCsv(meals);
    expect(csv.startsWith('\uFEFF')).toBe(true);

    const parsed = parseRfc4180Csv(csv.slice(1));
    expect(parsed).toHaveLength(3); // Header + 1 item row + 1 empty-items fallback row
    expect(parsed[0].join(',')).toBe(MEALS_CSV_HEADER);

    expect(parsed[1]).toEqual([
      '2026-04-12',
      '12:30',
      'lunch',
      '招牌"滷雞腿", 特製\r\n便當',
      '滷雞腿, "去皮"',
      '1支 (150g)',
      '1.5',
      '300',
      '30',
      '3',
      '18',
      '',
      '',
      '備註：去皮,\n"少飯"',
    ]);

    expect(parsed[2]).toEqual([
      '2026-04-12',
      '19:00',
      'dinner',
      '空項目餐點',
      '空項目餐點',
      '-',
      '1',
      '350',
      '20',
      '40',
      '10',
      '',
      '',
      '',
    ]);
  });
});
