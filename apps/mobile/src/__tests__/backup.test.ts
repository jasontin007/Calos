import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Meal } from '@calos/shared';
import { runMigrations } from '../db/migrations';
import { createMeal, getAllMealsWithItems } from '../db/repositories/mealsRepo';
import {
  getAppMeta,
  getOrCreateDeviceId,
  getProfile,
  setAppMeta,
  upsertProfile,
} from '../db/repositories/profileRepo';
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

describe('backup-service (JSON round-trip, atomic rollback & CSV export)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
  });

  afterEach(() => {
    handle.close();
  });

  it('round-trips backup payload, clears stale notificationId, and preserves app_meta', async () => {
    const deviceId = await getOrCreateDeviceId(handle.client);
    await setAppMeta(handle.client, 'api_base_url', 'http://192.168.1.50:8787');

    await upsertProfile(handle.client, {
      gender: 'female',
      age: 31,
      heightCm: 164,
      weightKg: 58,
      goalType: 'lose',
      targetCalories: 1550,
      locale: 'en',
      unitSystem: 'imperial',
      themeMode: 'dark',
      onboardingCompleted: true,
    });

    await createMeal(handle.client, {
      dateKey: '2026-04-12',
      eatenAt: '2026-04-12T08:15:00.000Z',
      mealType: 'breakfast',
      sourceType: 'text_ai',
      title: 'Iced Latte & Toast',
      userNote: 'No sugar',
      items: [
        {
          name: 'Oat Latte',
          portionLabel: '1 cup',
          estimatedGrams: 350,
          quantityMultiplier: 1.5,
          baseCalories: 120,
          baseProteinG: 4,
          baseCarbsG: 16,
          baseFatG: 4.5,
        },
      ],
    });

    await upsertWeightLog(handle.client, {
      dateKey: '2026-04-12',
      weightKg: 58.2,
      note: 'Before breakfast',
    });

    await upsertReminder(handle.client, {
      mealType: 'breakfast',
      enabled: true,
      hour: 8,
      minute: 15,
      notificationId: 'stale-expo-notif-id-999',
    });

    const payload = await createBackupPayload(handle.client);
    expect(payload.schemaVersion).toBe(1);
    expect(payload.meals).toHaveLength(1);
    expect(payload.weightLogs).toHaveLength(1);
    expect(payload.reminderSettings[0].notificationId).toBe(
      'stale-expo-notif-id-999'
    );

    // Mutate DB on a second handle (or overwrite current DB) with different device_id & api_base_url
    const targetHandle = createInMemoryTestDb();
    await runMigrations(targetHandle.client);
    await setAppMeta(targetHandle.client, 'device_id', 'target-device-uuid-1');
    await setAppMeta(
      targetHandle.client,
      'api_base_url',
      'http://10.0.0.5:8787'
    );

    try {
      const restored = await restoreBackupPayload(
        targetHandle.client,
        JSON.stringify(payload)
      );

      expect(restored.mealsCount).toBe(1);
      expect(restored.weightLogsCount).toBe(1);
      expect(restored.profile.targetCalories).toBe(1550);
      expect(restored.profile.locale).toBe('en');

      // Stale notificationId must be cleared
      const restoredReminders = await getAllReminders(targetHandle.client);
      expect(restoredReminders[0].enabled).toBe(true);
      expect(restoredReminders[0].hour).toBe(8);
      expect(restoredReminders[0].minute).toBe(15);
      expect(restoredReminders[0].notificationId).toBeNull();

      // Meals & weight logs restored accurately
      const restoredMeals = await getAllMealsWithItems(targetHandle.client);
      expect(restoredMeals).toHaveLength(1);
      expect(restoredMeals[0].totalCalories).toBe(180); // 120 * 1.5
      expect(restoredMeals[0].items[0].quantityMultiplier).toBe(1.5);

      const restoredWeights = await getWeightLogs(targetHandle.client);
      expect(restoredWeights).toHaveLength(1);
      expect(restoredWeights[0].weightKg).toBe(58.2);

      // app_meta preserved
      expect(await getAppMeta(targetHandle.client, 'device_id')).toBe(
        'target-device-uuid-1'
      );
      expect(await getAppMeta(targetHandle.client, 'api_base_url')).toBe(
        'http://10.0.0.5:8787'
      );
      expect(deviceId).not.toBe('target-device-uuid-1');
    } finally {
      targetHandle.close();
    }
  });

  it('rolls back cleanly without modifying existing data on invalid payload or mid-transaction error', async () => {
    await upsertProfile(handle.client, {
      targetCalories: 2345,
      onboardingCompleted: true,
    });
    await createMeal(handle.client, {
      dateKey: '2026-04-12',
      eatenAt: '2026-04-12T12:00:00.000Z',
      mealType: 'lunch',
      sourceType: 'manual',
      title: 'Existing Meal',
      items: [
        {
          name: 'Salad',
          portionLabel: '1 bowl',
          estimatedGrams: 300,
          quantityMultiplier: 1,
          baseCalories: 450,
          baseProteinG: 30,
          baseCarbsG: 20,
          baseFatG: 25,
        },
      ],
    });

    // 1. Invalid JSON
    await expect(
      restoreBackupPayload(handle.client, '{broken json')
    ).rejects.toThrow();

    // 2. Invalid schema version
    const validPayload = await createBackupPayload(handle.client);
    await expect(
      restoreBackupPayload(
        handle.client,
        JSON.stringify({ ...validPayload, schemaVersion: 99 })
      )
    ).rejects.toThrow();

    // 3. Mid-transaction failure (e.g., duplicate weightLog dateKey violating UNIQUE constraint)
    const failingPayload = {
      ...validPayload,
      profile: { ...validPayload.profile, targetCalories: 1777 },
      meals: [],
      weightLogs: [
        {
          id: 'w-1',
          dateKey: '2026-04-12',
          weightKg: 70,
          note: null,
          recordedAt: '2026-04-12T08:00:00.000Z',
        },
        {
          id: 'w-2',
          dateKey: '2026-04-12', // Duplicate dateKey triggers SQLite UNIQUE constraint error mid-tx
          weightKg: 71,
          note: null,
          recordedAt: '2026-04-12T09:00:00.000Z',
        },
      ],
    };

    await expect(
      restoreBackupPayload(handle.client, JSON.stringify(failingPayload))
    ).rejects.toThrow();

    // Existing data must remain completely intact!
    const profileAfter = await getProfile(handle.client);
    expect(profileAfter.targetCalories).toBe(2345);
    const mealsAfter = await getAllMealsWithItems(handle.client);
    expect(mealsAfter).toHaveLength(1);
    expect(mealsAfter[0].title).toBe('Existing Meal');
  });

  it('generates RFC 4180 CSV with UTF-8 BOM, exact 14-column header, scaled item macros, and proper escaping', () => {
    const meals: Meal[] = [
      {
        id: 'm1',
        dateKey: '2026-04-12',
        eatenAt: '2026-04-12T12:30:00',
        mealType: 'lunch',
        sourceType: 'photo_food',
        title: '雞腿便當, "特製"',
        userNote: '去皮\n少飯',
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
            name: '白飯',
            portionLabel: '1碗 (200g)',
            estimatedGrams: 200,
            quantityMultiplier: 0.5,
            baseCalories: 280,
            baseProteinG: 5,
            baseCarbsG: 62,
            baseFatG: 0.5,
            baseSugarG: null,
            baseSodiumMg: null,
            sortOrder: 0,
          },
        ],
      },
    ];

    const csv = generateMealsCsv(meals);
    expect(csv.startsWith('\uFEFF')).toBe(true);

    const withoutBom = csv.slice(1);
    const firstNewline = withoutBom.indexOf('\r\n');
    const header = withoutBom.slice(0, firstNewline);
    expect(header).toBe(MEALS_CSV_HEADER);
    expect(header.split(',')).toHaveLength(14);

    const body = withoutBom.slice(firstNewline + 2);
    // Title with comma + quotes escaped as "" and wrapped in ""
    expect(body).toContain('"雞腿便當, ""特製"""');
    // Note with newline wrapped in ""
    expect(body).toContain('"去皮\n少飯"');
    // Scaled values: 280*0.5=140, 5*0.5=2.5, 62*0.5=31, 0.5*0.5=0.3 (round1(0.25)=0.3)
    expect(body).toContain('0.5,140,2.5,31,0.3');
    // Traditional Chinese preserved
    expect(body).toContain('白飯');
  });
});
