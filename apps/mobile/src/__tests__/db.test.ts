import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calculateStreak } from '@calos/shared';
import { runMigrations } from '../db/migrations';
import {
  createMeal,
  deleteMeal,
  getDailySummaries,
  getMealById,
  toggleFavorite,
  updateMeal,
} from '../db/repositories/mealsRepo';
import {
  getOrCreateDeviceId,
  getProfile,
  upsertProfile,
} from '../db/repositories/profileRepo';
import { getAllReminders, upsertReminder } from '../db/repositories/reminderRepo';
import {
  getWeightLogs,
  getWeightLogsInRange,
  upsertWeightLog,
} from '../db/repositories/weightRepo';
import {
  createInMemoryTestDb,
  type TestDbHandle,
} from './sqlite-test-adapter';

describe('SQLite migrations & repositories', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
  });

  afterEach(() => {
    handle.close();
  });

  it('sets PRAGMA user_version = 1, foreign_keys = ON, and seeds defaults idempotently', async () => {
    const version = await handle.client.getFirstAsync<{ user_version: number }>(
      'PRAGMA user_version;'
    );
    const fk = await handle.client.getFirstAsync<{ foreign_keys: number }>(
      'PRAGMA foreign_keys;'
    );
    expect(version?.user_version).toBe(1);
    expect(fk?.foreign_keys).toBe(1);

    // Run migrations a second time to verify idempotency
    await runMigrations(handle.client);

    const profile = await getProfile(handle.client);
    expect(profile.id).toBe(1);
    expect(profile.targetCalories).toBe(2000);
    expect(profile.locale).toBe('zh-TW');

    const reminders = await getAllReminders(handle.client);
    expect(reminders.map((r) => r.mealType)).toEqual([
      'breakfast',
      'lunch',
      'dinner',
    ]);
    expect(reminders.every((r) => r.enabled === false && r.notificationId === null)).toBe(
      true
    );
  });

  it('creates and updates meals while recomputing totals from scaled meal_items and cascades deletes', async () => {
    const created = await createMeal(handle.client, {
      dateKey: '2026-04-10',
      eatenAt: '2026-04-10T12:15:00.000Z',
      mealType: 'lunch',
      sourceType: 'photo_food',
      title: '雞腿便當',
      userNote: '飯吃一半',
      photoLocalUri: 'thumbnails/meal-1.jpg',
      aiConfidence: 'high',
      items: [
        {
          name: '滷雞腿',
          portionLabel: '1支',
          estimatedGrams: 150,
          quantityMultiplier: 1,
          baseCalories: 320,
          baseProteinG: 28,
          baseCarbsG: 4,
          baseFatG: 21,
        },
        {
          name: '白飯',
          portionLabel: '1碗',
          estimatedGrams: 200,
          quantityMultiplier: 0.5,
          baseCalories: 280,
          baseProteinG: 5,
          baseCarbsG: 62,
          baseFatG: 0.5,
        },
      ],
    });

    // 320 + 280*0.5 = 460; P: 28 + 2.5 = 30.5; C: 4 + 31 = 35; F: 21 + 0.25 = 21.3
    expect(created.totalCalories).toBe(460);
    expect(created.totalProteinG).toBe(30.5);
    expect(created.totalCarbsG).toBe(35);
    expect(created.totalFatG).toBe(21.3);
    expect(created.items).toHaveLength(2);
    // Base values stay untouched
    expect(created.items[1].baseCalories).toBe(280);
    expect(created.items[1].quantityMultiplier).toBe(0.5);

    // Update multiplier to 1.5x on chicken leg & remove rice
    const updated = await updateMeal(handle.client, {
      id: created.id,
      title: '加量雞腿餐',
      items: [
        {
          name: '滷雞腿',
          portionLabel: '1支',
          estimatedGrams: 150,
          quantityMultiplier: 1.5,
          baseCalories: 320,
          baseProteinG: 28,
          baseCarbsG: 4,
          baseFatG: 21,
        },
      ],
    });

    expect(updated).not.toBeNull();
    expect(updated!.totalCalories).toBe(480);
    expect(updated!.totalProteinG).toBe(42);
    expect(updated!.totalCarbsG).toBe(6);
    expect(updated!.totalFatG).toBe(31.5);

    const toggled = await toggleFavorite(handle.client, created.id, true);
    expect(toggled?.isFavorite).toBe(true);

    // Cascade delete check
    const deleted = await deleteMeal(handle.client, created.id);
    expect(deleted).toBe(true);
    expect(await getMealById(handle.client, created.id)).toBeNull();

    const orphanCount = await handle.client.getFirstAsync<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM meal_items WHERE meal_id = ?;',
      [created.id]
    );
    expect(orphanCount?.cnt).toBe(0);
  });

  it('upserts weight_logs on the same date_key without duplicating rows', async () => {
    const first = await upsertWeightLog(handle.client, {
      dateKey: '2026-04-10',
      weightKg: 70.5,
      note: 'Morning',
    });
    const second = await upsertWeightLog(handle.client, {
      dateKey: '2026-04-10',
      weightKg: 69.8,
      note: 'After workout',
    });
    await upsertWeightLog(handle.client, {
      dateKey: '2026-04-11',
      weightKg: 69.5,
      note: null,
    });

    expect(second.weightKg).toBe(69.8);
    expect(second.note).toBe('After workout');
    expect(first.dateKey).toBe(second.dateKey);

    const all = await getWeightLogs(handle.client);
    expect(all).toHaveLength(2);
    expect(all[0].dateKey).toBe('2026-04-11');
    expect(all[1].weightKg).toBe(69.8);

    const inRange = await getWeightLogsInRange(
      handle.client,
      '2026-04-10',
      '2026-04-10'
    );
    expect(inRange).toHaveLength(1);
    expect(inRange[0].weightKg).toBe(69.8);
  });

  it('persists device_id, profile updates, reminders, and keeps summaries & streak synchronized', async () => {
    const id1 = await getOrCreateDeviceId(handle.client);
    const id2 = await getOrCreateDeviceId(handle.client);
    expect(id1).toBe(id2);
    expect(id1.length).toBeGreaterThan(10);

    await upsertProfile(handle.client, {
      targetCalories: 2000,
      locale: 'en',
      unitSystem: 'imperial',
      onboardingCompleted: true,
    });

    await upsertReminder(handle.client, {
      mealType: 'breakfast',
      enabled: true,
      hour: 7,
      minute: 45,
      notificationId: 'notif-abc',
    });
    const reminders = await getAllReminders(handle.client);
    expect(reminders[0]).toMatchObject({
      mealType: 'breakfast',
      enabled: true,
      hour: 7,
      minute: 45,
      notificationId: 'notif-abc',
    });

    // Add meals for 2026-04-08 and 2026-04-09 (each 1800 kcal -> compliant for 2000 target)
    const meal8 = await createMeal(handle.client, {
      dateKey: '2026-04-08',
      eatenAt: '2026-04-08T12:00:00.000Z',
      mealType: 'lunch',
      sourceType: 'manual',
      title: 'Day 8 Meal',
      items: [
        {
          name: 'Bowl',
          portionLabel: '1',
          estimatedGrams: 500,
          quantityMultiplier: 1,
          baseCalories: 1800,
          baseProteinG: 100,
          baseCarbsG: 200,
          baseFatG: 60,
        },
      ],
    });
    await createMeal(handle.client, {
      dateKey: '2026-04-09',
      eatenAt: '2026-04-09T12:00:00.000Z',
      mealType: 'lunch',
      sourceType: 'manual',
      title: 'Day 9 Meal',
      items: [
        {
          name: 'Bowl',
          portionLabel: '1',
          estimatedGrams: 500,
          quantityMultiplier: 1,
          baseCalories: 1800,
          baseProteinG: 100,
          baseCarbsG: 200,
          baseFatG: 60,
        },
      ],
    });

    let summaries = await getDailySummaries(handle.client);
    let streak = calculateStreak({
      dailySummaries: summaries,
      targetCalories: 2000,
      todayDateKey: '2026-04-10',
    });
    expect(streak.currentStreak).toBe(2);
    expect(streak.longestStreak).toBe(2);

    // Edit past-date meal so Day 8 drops below 70% (e.g. 0.5x = 900 kcal)
    await updateMeal(handle.client, {
      id: meal8.id,
      items: [
        {
          name: 'Bowl',
          portionLabel: '1',
          estimatedGrams: 500,
          quantityMultiplier: 0.5,
          baseCalories: 1800,
          baseProteinG: 100,
          baseCarbsG: 200,
          baseFatG: 60,
        },
      ],
    });

    summaries = await getDailySummaries(handle.client);
    streak = calculateStreak({
      dailySummaries: summaries,
      targetCalories: 2000,
      todayDateKey: '2026-04-10',
    });
    expect(streak.currentStreak).toBe(1);
    expect(streak.longestStreak).toBe(1);
  });
});
