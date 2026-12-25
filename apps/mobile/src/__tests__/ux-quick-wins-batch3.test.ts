import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runMigrations } from '../db/migrations';
import {
  createMeal,
  getAllMealsWithItems,
  getDailySummaries,
  getFavoriteMeals,
  getMealById,
  getMealsByDate,
  getSoftDeletedMeals,
  purgeSoftDeletedMeals,
  restoreMeal,
  softDeleteMeal,
  toggleFavorite,
} from '../db/repositories/mealsRepo';
import { copyMealToNow } from '../services/favorite-log';
import {
  SWIPE_ACTION_WIDTH,
  SWIPE_OPEN_WIDTH,
  clampSwipeX,
  resolveSwipeOpen,
} from '../services/meal-swipe';
import { createReviewSnapshot } from '../services/review-snapshot';
import {
  UNDO_DELETE_WINDOW_MS,
  isSoftDeleteExpired,
  softDeleteCutoffIso,
  softDeleteRemainingMs,
} from '../services/soft-delete';
import {
  createInMemoryTestDb,
  type TestDbHandle,
} from './sqlite-test-adapter';

const NOW = new Date(2026, 11, 25, 21, 30, 0);

describe('UX Quick Wins #2: pre-refine snapshot', () => {
  it('captures title/category/assumption/items/chips and rounded kcal', () => {
    const snapshot = createReviewSnapshot({
      mealTitle: '珍珠奶茶',
      mealType: 'snack',
      aiConfidence: 'high',
      aiCategory: 'drink',
      aiAssumption: '按全糖、中杯估算',
      items: [
        {
          name: '珍珠奶茶',
          portionLabel: '500ml',
          estimatedGrams: 500,
          quantityMultiplier: 1,
          baseCalories: 520.4,
          baseProteinG: 8,
          baseCarbsG: 86,
          baseFatG: 16,
          sortOrder: 0,
        },
      ],
      chipSelection: { sweetness: ['full_sugar'] },
      rememberedGroups: ['sweetness'],
      totalCalories: 520.4,
    });
    expect(snapshot.mealTitle).toBe('珍珠奶茶');
    expect(snapshot.aiCategory).toBe('drink');
    expect(snapshot.aiAssumption).toBe('按全糖、中杯估算');
    expect(snapshot.totalCalories).toBe(520);
    expect(snapshot.items).toHaveLength(1);
    expect(snapshot.chipSelection).toEqual({ sweetness: ['full_sugar'] });
  });

  it('deep-copies items and chips so later edits cannot mutate it', () => {
    const items = [
      {
        name: '雞腿飯',
        portionLabel: '1 盒',
        estimatedGrams: 450,
        quantityMultiplier: 1,
        baseCalories: 780,
        baseProteinG: 38,
        baseCarbsG: 82,
        baseFatG: 28,
        sortOrder: 0,
      },
    ];
    const chipSelection = { rice_amount: ['normal_rice'] };
    const rememberedGroups = ['rice_amount'];
    const snapshot = createReviewSnapshot({
      mealTitle: '雞腿飯',
      mealType: 'lunch',
      aiConfidence: 'medium',
      aiCategory: 'rice_noodle',
      aiAssumption: null,
      items,
      chipSelection,
      rememberedGroups,
      totalCalories: 780,
    });

    // Simulate the refine (and later manual edits) mutating live state.
    items[0].baseCalories = 395;
    items[0].name = '改咗名';
    chipSelection.rice_amount.push('half_rice');
    rememberedGroups.push('oil_sauce');

    expect(snapshot.items[0].baseCalories).toBe(780);
    expect(snapshot.items[0].name).toBe('雞腿飯');
    expect(snapshot.chipSelection).toEqual({ rice_amount: ['normal_rice'] });
    expect(snapshot.rememberedGroups).toEqual(['rice_amount']);
    expect(snapshot.totalCalories).toBe(780);
  });
});

describe('UX Quick Wins #3: swipe geometry', () => {
  it('reveals two 72px actions', () => {
    expect(SWIPE_ACTION_WIDTH).toBe(72);
    expect(SWIPE_OPEN_WIDTH).toBe(144);
  });

  it('clamps translation between rest and fully open', () => {
    expect(clampSwipeX(30)).toBe(0);
    expect(clampSwipeX(-80)).toBe(-80);
    expect(clampSwipeX(-300)).toBe(-144);
    expect(clampSwipeX(Number.NaN)).toBe(0);
    expect(clampSwipeX(-300, 72)).toBe(-72);
  });

  it('opens past halfway, flick velocity wins over position', () => {
    expect(resolveSwipeOpen(-80, 0)).toBe(true);
    expect(resolveSwipeOpen(-40, 0)).toBe(false);
    expect(resolveSwipeOpen(-20, -600)).toBe(true);
    expect(resolveSwipeOpen(-140, 600)).toBe(false);
    expect(resolveSwipeOpen(-40, 0, 72)).toBe(true);
  });
});

describe('UX Quick Wins #3: soft-delete window helpers', () => {
  it('window is 5 seconds', () => {
    expect(UNDO_DELETE_WINDOW_MS).toBe(5000);
    const deletedAt = NOW.toISOString();
    expect(isSoftDeleteExpired(deletedAt, new Date(NOW.getTime() + 4999))).toBe(
      false
    );
    expect(isSoftDeleteExpired(deletedAt, new Date(NOW.getTime() + 5000))).toBe(
      true
    );
    expect(softDeleteRemainingMs(deletedAt, new Date(NOW.getTime() + 2000))).toBe(
      3000
    );
    expect(softDeleteRemainingMs(deletedAt, new Date(NOW.getTime() + 9000))).toBe(
      0
    );
    expect(softDeleteCutoffIso(new Date(NOW.getTime() + 5000))).toBe(
      NOW.toISOString()
    );
  });

  it('treats corrupt stamps as expired so meals cannot hide forever', () => {
    expect(isSoftDeleteExpired('junk', NOW)).toBe(true);
    expect(softDeleteRemainingMs('junk', NOW)).toBe(0);
  });
});

describe('UX Quick Wins #3: soft delete / undo / purge', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
  });

  afterEach(() => {
    handle.close();
    vi.restoreAllMocks();
  });

  async function seedMeal(title = '雲吞麵') {
    return createMeal(handle.client, {
      dateKey: '2026-12-25',
      eatenAt: new Date(2026, 11, 25, 12, 30).toISOString(),
      mealType: 'lunch',
      sourceType: 'photo_food',
      title,
      userNote: null,
      photoLocalUri: 'meal-photos/wonton.jpg',
      aiConfidence: 'high',
      isFavorite: false,
      items: [
        {
          name: title,
          portionLabel: '1 碗',
          estimatedGrams: 400,
          quantityMultiplier: 1,
          baseCalories: 540,
          baseProteinG: 24,
          baseCarbsG: 68,
          baseFatG: 16,
          baseSugarG: null,
          baseSodiumMg: null,
          sortOrder: 0,
        },
      ],
    });
  }

  it('migration v3 adds deleted_at and is idempotent', async () => {
    await runMigrations(handle.client);
    const version = await handle.client.getFirstAsync<{
      user_version: number;
    }>('PRAGMA user_version;');
    expect(version?.user_version).toBe(3);
    const meal = await seedMeal();
    expect(await softDeleteMeal(handle.client, meal.id)).toBe(true);
  });

  it('hides soft-deleted meals from every read, restore brings back all', async () => {
    const meal = await seedMeal();
    await toggleFavorite(handle.client, meal.id, true);

    expect(
      await softDeleteMeal(handle.client, meal.id, NOW.toISOString())
    ).toBe(true);
    // Second soft delete is a no-op.
    expect(
      await softDeleteMeal(handle.client, meal.id, NOW.toISOString())
    ).toBe(false);

    expect(await getMealsByDate(handle.client, '2026-12-25')).toEqual([]);
    expect(await getMealById(handle.client, meal.id)).toBeNull();
    expect(await getFavoriteMeals(handle.client)).toEqual([]);
    expect(await getAllMealsWithItems(handle.client)).toEqual([]);
    expect(await getDailySummaries(handle.client)).toEqual([]);
    expect(await getSoftDeletedMeals(handle.client)).toEqual([
      {
        id: meal.id,
        photoLocalUri: 'meal-photos/wonton.jpg',
        deletedAt: NOW.toISOString(),
      },
    ]);

    expect(await restoreMeal(handle.client, meal.id)).toBe(true);
    const restored = await getMealById(handle.client, meal.id);
    expect(restored?.title).toBe('雲吞麵');
    expect(restored?.photoLocalUri).toBe('meal-photos/wonton.jpg');
    expect(restored?.isFavorite).toBe(true);
    expect(restored?.items).toHaveLength(1);
    expect(restored?.totalCalories).toBe(540);
    // Restoring a live meal is a no-op.
    expect(await restoreMeal(handle.client, meal.id)).toBe(false);
  });

  it('purges only expired rows and returns thumbnails to clean up', async () => {
    const expired = await seedMeal('已過期');
    const fresh = await seedMeal('未過期');
    const live = await seedMeal('未刪');
    await softDeleteMeal(
      handle.client,
      expired.id,
      new Date(NOW.getTime() - 6000).toISOString()
    );
    await softDeleteMeal(
      handle.client,
      fresh.id,
      new Date(NOW.getTime() - 1000).toISOString()
    );

    const purged = await purgeSoftDeletedMeals(
      handle.client,
      softDeleteCutoffIso(NOW)
    );
    expect(purged.map((ref) => ref.id)).toEqual([expired.id]);
    expect(purged[0].photoLocalUri).toBe('meal-photos/wonton.jpg');

    // Fresh soft-delete still hidden but restorable; live untouched.
    expect(
      (await getSoftDeletedMeals(handle.client)).map((ref) => ref.id)
    ).toEqual([fresh.id]);
    expect(await restoreMeal(handle.client, fresh.id)).toBe(true);
    expect(await getMealById(handle.client, expired.id)).toBeNull();
    expect(await restoreMeal(handle.client, expired.id)).toBe(false);
    expect(
      (await getMealsByDate(handle.client, '2026-12-25')).map((m) => m.id)
    ).toEqual(expect.arrayContaining([fresh.id, live.id]));
  });

  it('startup sweep after restart: expired purged, in-window stays hidden', async () => {
    // Simulate: deleted, app killed inside the window, reopened later.
    const meal = await seedMeal();
    await softDeleteMeal(handle.client, meal.id, NOW.toISOString());

    // Reopened 2s later: still hidden, not purged yet.
    const reopenedSoon = new Date(NOW.getTime() + 2000);
    expect(
      await purgeSoftDeletedMeals(
        handle.client,
        softDeleteCutoffIso(reopenedSoon)
      )
    ).toEqual([]);
    expect(await getMealsByDate(handle.client, '2026-12-25')).toEqual([]);

    // Reopened after the window: deletion stands, row purged.
    const reopenedLate = new Date(NOW.getTime() + 60_000);
    const purged = await purgeSoftDeletedMeals(
      handle.client,
      softDeleteCutoffIso(reopenedLate)
    );
    expect(purged.map((ref) => ref.id)).toEqual([meal.id]);
    expect(await getSoftDeletedMeals(handle.client)).toEqual([]);
  });

  it('copy duplicates at the current time with thumbnail, original intact', async () => {
    const meal = await seedMeal('雞胸沙律');
    await toggleFavorite(handle.client, meal.id, true);
    const original = await getMealById(handle.client, meal.id);
    const copyPhoto = vi.fn(async () => 'meal-photos/copy.jpg');

    const copied = await copyMealToNow(handle.client, original!, {
      now: NOW,
      copyPhoto,
    });

    expect(copied.id).not.toBe(meal.id);
    expect(copied.dateKey).toBe('2026-12-25');
    expect(copied.eatenAt).toBe(NOW.toISOString());
    expect(copied.title).toBe('雞胸沙律');
    expect(copied.photoLocalUri).toBe('meal-photos/copy.jpg');
    expect(copied.isFavorite).toBe(false);
    expect(copied.totalCalories).toBe(original!.totalCalories);
    expect(copyPhoto).toHaveBeenCalledWith(
      'meal-photos/wonton.jpg',
      copied.id
    );

    const after = await getMealById(handle.client, meal.id);
    expect(after?.isFavorite).toBe(true);
    expect(after?.eatenAt).toBe(original!.eatenAt);
    expect(await getMealsByDate(handle.client, '2026-12-25')).toHaveLength(2);
  });
});
