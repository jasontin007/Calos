import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runMigrations } from '../db/migrations';
import {
  createMeal,
  getFavoriteMeals,
  getMealsByDate,
  toggleFavorite,
} from '../db/repositories/mealsRepo';
import {
  buildFavoriteCloneInput,
  logFavoriteMeal,
} from '../services/favorite-log';
import {
  describeBackupRelative,
  describeQuotaReset,
  isQuotaLow,
} from '../services/settings-status';
import {
  computeWeightMovingAverage,
  estimateSvgTextWidth,
  isOverCalorieTarget,
  targetLineLabelLayout,
} from '../services/trend-charts';
import {
  createInMemoryTestDb,
  type TestDbHandle,
} from './sqlite-test-adapter';

// Local-time constructors keep these assertions timezone-independent.
const NOW = new Date(2026, 11, 25, 21, 30, 0);

describe('UX Quick Wins #5: settings status helpers', () => {
  it('treats missing or invalid last_backup_at as never backed up', () => {
    expect(describeBackupRelative(null, NOW)).toEqual({ kind: 'never' });
    expect(describeBackupRelative(undefined, NOW)).toEqual({
      kind: 'never',
    });
    expect(describeBackupRelative('not-a-date', NOW)).toEqual({
      kind: 'never',
    });
  });

  it('describes today / yesterday / days ago with local time', () => {
    expect(
      describeBackupRelative(new Date(2026, 11, 25, 21, 4).toISOString(), NOW)
    ).toEqual({ kind: 'today', time: '21:04' });
    expect(
      describeBackupRelative(new Date(2026, 11, 24, 8, 5).toISOString(), NOW)
    ).toEqual({ kind: 'yesterday', time: '08:05' });
    expect(
      describeBackupRelative(new Date(2026, 11, 22, 9, 0).toISOString(), NOW)
    ).toEqual({ kind: 'daysAgo', days: 3, time: '09:00' });
    expect(
      describeBackupRelative(new Date(2026, 11, 19, 9, 0).toISOString(), NOW)
    ).toEqual({ kind: 'daysAgo', days: 6, time: '09:00' });
  });

  it('falls back to a plain date beyond a week or for future timestamps', () => {
    expect(
      describeBackupRelative(new Date(2026, 11, 18, 9, 0).toISOString(), NOW)
    ).toEqual({ kind: 'date', date: '2026/12/18', time: '09:00' });
    expect(
      describeBackupRelative(new Date(2026, 11, 26, 9, 0).toISOString(), NOW)
    ).toEqual({ kind: 'date', date: '2026/12/26', time: '09:00' });
  });

  it('describes quota reset today / tomorrow / later, null when invalid', () => {
    expect(
      describeQuotaReset(new Date(2026, 11, 25, 23, 59).toISOString(), NOW)
    ).toEqual({ kind: 'today', time: '23:59' });
    // API returns next UTC midnight, e.g. 08:00 local in Hong Kong.
    expect(
      describeQuotaReset(new Date(2026, 11, 26, 8, 0).toISOString(), NOW)
    ).toEqual({ kind: 'tomorrow', time: '08:00' });
    expect(
      describeQuotaReset(new Date(2026, 11, 28, 8, 0).toISOString(), NOW)
    ).toEqual({ kind: 'date', date: '2026/12/28', time: '08:00' });
    expect(describeQuotaReset('junk', NOW)).toBeNull();
    expect(describeQuotaReset(null, NOW)).toBeNull();
  });

  it('flags low quota at 5 or fewer remaining', () => {
    expect(isQuotaLow(30)).toBe(false);
    expect(isQuotaLow(6)).toBe(false);
    expect(isQuotaLow(5)).toBe(true);
    expect(isQuotaLow(0)).toBe(true);
  });
});

describe('UX Quick Wins #6: one-tap favorite logging', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
  });

  afterEach(() => {
    handle.close();
    vi.restoreAllMocks();
  });

  async function seedFavorite() {
    const created = await createMeal(handle.client, {
      dateKey: '2026-12-20',
      eatenAt: new Date(2026, 11, 20, 12, 30).toISOString(),
      mealType: 'lunch',
      sourceType: 'photo_food',
      title: '雞胸飯',
      userNote: '少飯',
      photoLocalUri: 'meal-photos/original.jpg',
      aiConfidence: 'high',
      isFavorite: false,
      items: [
        {
          name: '雞胸',
          portionLabel: '1 塊',
          estimatedGrams: 150,
          quantityMultiplier: 1,
          baseCalories: 248,
          baseProteinG: 46,
          baseCarbsG: 0,
          baseFatG: 5,
          baseSugarG: null,
          baseSodiumMg: null,
          sortOrder: 0,
        },
        {
          name: '白飯',
          portionLabel: '1 碗',
          estimatedGrams: 200,
          quantityMultiplier: 0.5,
          baseCalories: 260,
          baseProteinG: 5,
          baseCarbsG: 57,
          baseFatG: 1,
          baseSugarG: 1,
          baseSodiumMg: 10,
          sortOrder: 1,
        },
      ],
    });
    await toggleFavorite(handle.client, created.id, true);
    const favorites = await getFavoriteMeals(handle.client);
    expect(favorites).toHaveLength(1);
    return favorites[0];
  }

  it('builds a clone input for today at the current time, portions intact', async () => {
    const favorite = await seedFavorite();
    const input = buildFavoriteCloneInput(
      favorite,
      NOW,
      'clone-id',
      'meal-photos/clone.jpg'
    );

    expect(input.id).toBe('clone-id');
    expect(input.dateKey).toBe('2026-12-25');
    expect(input.eatenAt).toBe(NOW.toISOString());
    expect(input.mealType).toBe('dinner'); // 21:30 local
    expect(input.sourceType).toBe('favorite_clone');
    expect(input.title).toBe('雞胸飯');
    expect(input.userNote).toBe('少飯');
    expect(input.photoLocalUri).toBe('meal-photos/clone.jpg');
    expect(input.aiConfidence).toBeNull();
    expect(input.isFavorite).toBe(false);
    expect(input.items).toHaveLength(2);
    expect(input.items[0].baseSugarG).toBeNull();
    expect(input.items[0].baseSodiumMg).toBeNull();
    expect(input.items[1].quantityMultiplier).toBe(0.5);
    expect(input.items.map((item) => item.sortOrder)).toEqual([0, 1]);
  });

  it('logs into today without any network/AI call (no quota consumed)', async () => {
    const favorite = await seedFavorite();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('network must not be used'));
    const copyPhoto = vi.fn(async () => 'meal-photos/copied.jpg');

    const logged = await logFavoriteMeal(handle.client, favorite, {
      now: NOW,
      copyPhoto,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(copyPhoto).toHaveBeenCalledWith(
      'meal-photos/original.jpg',
      logged.id
    );
    expect(logged.dateKey).toBe('2026-12-25');
    expect(logged.eatenAt).toBe(NOW.toISOString());
    expect(logged.photoLocalUri).toBe('meal-photos/copied.jpg');
    expect(logged.isFavorite).toBe(false);
    expect(logged.totalCalories).toBeCloseTo(favorite.totalCalories);
    expect(logged.totalProteinG).toBeCloseTo(favorite.totalProteinG);
    // Sugar/sodium: known only from the rice item, never zero-filled.
    expect(logged.totalSugarG).toBeCloseTo(0.5);
    expect(logged.totalSodiumMg).toBeCloseTo(5);

    const todaysMeals = await getMealsByDate(handle.client, '2026-12-25');
    expect(todaysMeals.map((meal) => meal.id)).toEqual([logged.id]);
    // The favorite itself is untouched and still favorited.
    const favoritesAfter = await getFavoriteMeals(handle.client);
    expect(favoritesAfter.map((meal) => meal.id)).toEqual([favorite.id]);
  });

  it('still logs when thumbnail copying fails', async () => {
    const favorite = await seedFavorite();
    const logged = await logFavoriteMeal(handle.client, favorite, {
      now: NOW,
      copyPhoto: async () => {
        throw new Error('missing thumbnail');
      },
    });
    expect(logged.photoLocalUri).toBeNull();
    expect(logged.dateKey).toBe('2026-12-25');
  });
});

describe('UX Quick Wins #4: calorie over-target judgement', () => {
  it('is over only above 110% of target, matching the streak/calendar band', () => {
    expect(isOverCalorieTarget(1999, 2000)).toBe(false);
    expect(isOverCalorieTarget(2000, 2000)).toBe(false);
    expect(isOverCalorieTarget(2001, 2000)).toBe(false);
    expect(isOverCalorieTarget(2100, 2000)).toBe(false);
    expect(isOverCalorieTarget(2200, 2000)).toBe(false);
    expect(isOverCalorieTarget(2201, 2000)).toBe(true);
    expect(isOverCalorieTarget(2600, 2000)).toBe(true);
    expect(isOverCalorieTarget(0, 2000)).toBe(false);
  });

  it('never flags invalid targets or calorie values', () => {
    expect(isOverCalorieTarget(3000, 0)).toBe(false);
    expect(isOverCalorieTarget(3000, -2000)).toBe(false);
    expect(isOverCalorieTarget(Number.NaN, 2000)).toBe(false);
    expect(isOverCalorieTarget(3000, Number.NaN)).toBe(false);
  });
});

describe('UX Quick Wins #4: weight 7-day moving average', () => {
  it('averages recorded days only; missing days are never counted as 0', () => {
    const result = computeWeightMovingAverage([
      { dateKey: '2026-12-01', value: 70 },
      { dateKey: '2026-12-03', value: 72 },
      { dateKey: '2026-12-07', value: 74 },
    ]);
    // (70 + 72 + 74) / 3 recorded days, not / 7 calendar days.
    expect(result[2]).toEqual({
      dateKey: '2026-12-07',
      value: 74,
      average: 72,
      sampleCount: 3,
    });
    expect(result[0].average).toBe(70);
    expect(result[1].average).toBe(71);
  });

  it('drops points that fall out of the trailing 7-day window', () => {
    const result = computeWeightMovingAverage([
      { dateKey: '2026-12-01', value: 70 },
      { dateKey: '2026-12-03', value: 72 },
      { dateKey: '2026-12-07', value: 74 },
      { dateKey: '2026-12-08', value: 76 },
    ]);
    // Window for 12-08 is 12-02..12-08, so 12-01 no longer counts.
    expect(result[3].sampleCount).toBe(3);
    expect(result[3].average).toBe(74);
  });

  it('returns null averages below 3 points so no line is drawn', () => {
    expect(computeWeightMovingAverage([])).toEqual([]);
    const two = computeWeightMovingAverage([
      { dateKey: '2026-12-01', value: 70 },
      { dateKey: '2026-12-02', value: 71 },
    ]);
    expect(two.map((p) => p.average)).toEqual([null, null]);
    const three = computeWeightMovingAverage([
      { dateKey: '2026-12-01', value: 70 },
      { dateKey: '2026-12-02', value: 71 },
      { dateKey: '2026-12-03', value: 72 },
    ]);
    expect(three.every((p) => p.average !== null)).toBe(true);
  });

  it('sorts unsorted input, keeps the last duplicate day, drops invalid rows', () => {
    const result = computeWeightMovingAverage([
      { dateKey: '2026-12-03', value: 72 },
      { dateKey: '2026-12-01', value: 70 },
      { dateKey: '2026-12-02', value: 99 },
      { dateKey: '2026-12-02', value: 71 },
      { dateKey: '2026-13-01', value: 60 },
      { dateKey: 'not-a-date', value: 60 },
      { dateKey: '2026-12-04', value: Number.NaN },
      { dateKey: '2026-12-05', value: 0 },
    ]);
    expect(result.map((p) => p.dateKey)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
    expect(result[1].value).toBe(71);
    expect(result[2].average).toBe(71);
  });

  it('smooths daily noise toward the recorded trend', () => {
    const values = [70, 72, 69, 71, 68, 70, 67, 69];
    const result = computeWeightMovingAverage(
      values.map((value, i) => ({
        dateKey: `2026-12-0${i + 1}`,
        value,
      }))
    );
    const last = result[result.length - 1];
    // Last 7 recorded days: 72+69+71+68+70+67+69 = 486 / 7.
    expect(last.sampleCount).toBe(7);
    expect(last.average).toBeCloseTo(486 / 7, 10);
  });
});

describe('UX Quick Wins #4: target-line label layout', () => {
  const base = { plotLeft: 4, plotWidth: 292, targetY: 60 };

  it('anchors left above the line with margin, pill inside plot (zh)', () => {
    const l = targetLineLabelLayout({ ...base, label: '目標 2,000' });
    expect(l.pillX).toBeGreaterThan(base.plotLeft);
    expect(l.pillX + l.pillWidth).toBeLessThan(base.plotLeft + base.plotWidth);
    expect(l.pillY + l.pillHeight).toBeLessThan(base.targetY);
    expect(l.textX).toBeGreaterThan(l.pillX);
    expect(l.textY).toBeGreaterThan(l.pillY);
    expect(l.textY).toBeLessThan(l.pillY + l.pillHeight);
  });

  it('fits the longer English label without clipping', () => {
    const zh = targetLineLabelLayout({ ...base, label: '目標 2,000' });
    const en = targetLineLabelLayout({ ...base, label: 'Target 2,000' });
    expect(en.pillWidth).toBeGreaterThan(zh.pillWidth);
    expect(en.pillX + en.pillWidth).toBeLessThanOrEqual(
      base.plotLeft + base.plotWidth
    );
    expect(estimateSvgTextWidth('目標', 10.5)).toBe(21);
  });

  it('drops below the line instead of clipping at the top', () => {
    const l = targetLineLabelLayout({ ...base, targetY: 12, label: '目標 2,000' });
    expect(l.pillY).toBeGreaterThan(12);
  });

  it('clamps pill width on a narrow plot', () => {
    const l = targetLineLabelLayout({
      plotLeft: 4,
      plotWidth: 80,
      targetY: 60,
      label: 'Target 12,500',
    });
    expect(l.pillX + l.pillWidth).toBeLessThanOrEqual(84);
  });
});
