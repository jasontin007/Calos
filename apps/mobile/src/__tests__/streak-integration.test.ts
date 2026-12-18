import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calculateStreak, kgToLb, lbToKg, round1 } from '@calos/shared';
import { runMigrations } from '../db/migrations';
import { createMeal, getDailySummaries } from '../db/repositories/mealsRepo';
import { getReminderCopy } from '../services/notifications';
import {
  createInMemoryTestDb,
  type TestDbHandle,
} from './sqlite-test-adapter';

describe('Trends, streak integration & notification copy', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
  });

  afterEach(() => {
    handle.close();
  });

  it('computes multi-day compliance streaks accurately from SQLite daily summaries across month boundaries', async () => {
    const dates = ['2026-03-30', '2026-03-31', '2026-04-01'];
    for (const dateKey of dates) {
      await createMeal(handle.client, {
        dateKey,
        eatenAt: `${dateKey}T12:00:00.000Z`,
        mealType: 'lunch',
        sourceType: 'manual',
        title: 'Balanced Meal',
        items: [
          {
            name: 'Combo',
            portionLabel: '1 serving',
            estimatedGrams: 500,
            quantityMultiplier: 1,
            baseCalories: 1900,
            baseProteinG: 120,
            baseCarbsG: 200,
            baseFatG: 65,
          },
        ],
      });
    }

    // Over-target day (2400 > 2000 * 1.10) on 2026-04-02
    await createMeal(handle.client, {
      dateKey: '2026-04-02',
      eatenAt: '2026-04-02T19:00:00.000Z',
      mealType: 'dinner',
      sourceType: 'manual',
      title: 'Feast',
      items: [
        {
          name: 'Pizza',
          portionLabel: '1 whole',
          estimatedGrams: 800,
          quantityMultiplier: 1,
          baseCalories: 2400,
          baseProteinG: 90,
          baseCarbsG: 280,
          baseFatG: 100,
        },
      ],
    });

    const summaries = await getDailySummaries(handle.client);
    const streakOnDay2 = calculateStreak({
      dailySummaries: summaries,
      targetCalories: 2000,
      todayDateKey: '2026-04-02',
    });

    // Today (04-02) is over target, so currentStreak counts backwards from yesterday (04-01, 03-31, 03-30)
    expect(streakOnDay2.todayStatus).toBe('over');
    expect(streakOnDay2.currentStreak).toBe(3);
    expect(streakOnDay2.longestStreak).toBe(3);
  });

  it('converts metric/imperial weights cleanly for WeightChart & Trends input', () => {
    const kg = 70;
    const lb = round1(kgToLb(kg));
    expect(lb).toBe(154.3);
    expect(round1(lbToKg(lb))).toBe(70);
  });

  it('provides localized notification copy for zh-TW and en', () => {
    const zh = getReminderCopy('breakfast', 'zh-TW');
    const en = getReminderCopy('dinner', 'en');
    expect(zh.title).toContain('早餐');
    expect(en.title.toLowerCase()).toContain('dinner');
  });
});
