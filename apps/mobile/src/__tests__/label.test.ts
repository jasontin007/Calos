import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LabelAnalysisResponseSchema,
  type LabelAnalysisResponse,
} from '@calos/shared';
import { runMigrations } from '../db/migrations';
import {
  createMeal,
  getDailySummaries,
  getMealById,
} from '../db/repositories/mealsRepo';
import { analyzeLabel } from '../services/api-client';
import {
  createBackupPayload,
  generateMealsCsv,
  restoreBackupPayload,
} from '../services/backup-service';
import {
  buildLabelItemDraft,
  defaultLabelPortionValue,
  formatLabelPortionLabel,
  labelPortionDisplay,
  labelSliderSnapPoints,
  labelPortionMode,
  snapLabelPortionValue,
} from '../services/label-portion';
import {
  createInMemoryTestDb,
  type TestDbHandle,
} from './sqlite-test-adapter';

function makeLabel(
  overrides: Partial<LabelAnalysisResponse> = {}
): LabelAnalysisResponse {
  return LabelAnalysisResponseSchema.parse({
    status: 'ok',
    sourceKind: 'photo_label',
    productName: '燕麥餅乾',
    basis: 'per_100g',
    netContent: 200,
    netContentUnit: 'g',
    calories: 450,
    proteinG: 6,
    carbsG: 65,
    sugarG: 18,
    fatG: 18,
    sodiumMg: 320,
    suggestedMealType: 'snack',
    confidence: 'high',
    ...overrides,
  });
}

describe('label portion helpers', () => {
  it('package mode when net content is known: slider with snap ticks', () => {
    const label = makeLabel();
    expect(labelPortionMode(label)).toBe('package');
    expect(defaultLabelPortionValue(label)).toBe(1);
    expect(labelSliderSnapPoints(label)).toEqual([0.25, 0.5, 0.75, 1]);
    const half = buildLabelItemDraft(label, 0.5, 'zh-TW');
    expect(half).toMatchObject({
      name: '燕麥餅乾',
      portionLabel: '半包（100g）',
      estimatedGrams: 100,
      baseCalories: 450,
      baseSugarG: 18,
      baseSodiumMg: 320,
    });
    expect(formatLabelPortionLabel(label, 0.25, 'en')).toBe('1/4 pack (50g)');
    expect(formatLabelPortionLabel(label, 0.6, 'zh-TW')).toBe('60% 包（120g）');
  });

  it('amount mode when per-100g label has no net content', () => {
    const label = makeLabel({ netContent: null, netContentUnit: null });
    expect(labelPortionMode(label)).toBe('amount');
    expect(defaultLabelPortionValue(label)).toBe(100);
    expect(labelSliderSnapPoints(label)).toEqual([50, 100, 150, 200, 300, 400, 500]);
    const item = buildLabelItemDraft(label, 50, 'zh-TW');
    expect(item?.portionLabel).toBe('50g');
    expect(item?.baseCalories).toBe(225);
    expect(item?.baseSugarG).toBe(9);
  });

  it('servings mode for per-serving labels without package info', () => {
    const label = makeLabel({
      basis: 'per_serving',
      servingSize: 30,
      servingUnit: 'g',
      netContent: null,
      netContentUnit: null,
      calories: 150,
      sugarG: 5,
      sodiumMg: 90,
    });
    expect(labelPortionMode(label)).toBe('servings');
    const item = buildLabelItemDraft(label, 2, 'zh-TW');
    expect(item?.portionLabel).toBe('2 份（60g）');
    expect(item?.baseCalories).toBe(300);
    expect(item?.baseSodiumMg).toBe(180);
  });

  it('unclear label builds no item (no invented numbers)', () => {
    const label = LabelAnalysisResponseSchema.parse({ status: 'unclear' });
    expect(buildLabelItemDraft(label, 1, 'zh-TW')).toBeNull();
  });

  it('unknown sugar/sodium stay null in the draft', () => {
    const label = makeLabel({ sugarG: null, sodiumMg: null });
    const item = buildLabelItemDraft(label, 1, 'en');
    expect(item?.baseSugarG).toBeNull();
    expect(item?.baseSodiumMg).toBeNull();
    expect(item?.baseCalories).toBe(900);
  });

  it('snaps slider values to step and clamps to range', () => {
    const label = makeLabel();
    expect(snapLabelPortionValue(label, 0.6)).toBe(0.6);
    expect(snapLabelPortionValue(label, 0.53)).toBe(0.53);
    expect(snapLabelPortionValue(label, 2)).toBe(1);
    expect(snapLabelPortionValue(label, 0)).toBe(0.05);
  });

  it('lightly magnetises to common portions without blocking free sliding', () => {
    const label = makeLabel();
    // Within threshold of 50% / 25% / 75% ticks.
    expect(snapLabelPortionValue(label, 0.48)).toBe(0.5);
    expect(snapLabelPortionValue(label, 0.27)).toBe(0.25);
    expect(snapLabelPortionValue(label, 0.73)).toBe(0.75);
    // Outside threshold: free value kept (1% steps).
    expect(snapLabelPortionValue(label, 0.42)).toBe(0.42);
    expect(snapLabelPortionValue(label, 0.63)).toBe(0.63);
    // Amount mode magnets to 100g etc.
    const amount = makeLabel({ netContent: null, netContentUnit: null });
    expect(snapLabelPortionValue(amount, 97)).toBe(100);
    expect(snapLabelPortionValue(amount, 130)).toBe(130);
  });

  it('live display shows percent plus corresponding amount in every mode', () => {
    const pkg = makeLabel();
    expect(labelPortionDisplay(pkg, 0.5, 'zh-TW')).toEqual({
      percent: 50,
      amountText: '100g',
    });
    expect(labelPortionDisplay(pkg, 0.37, 'en')).toEqual({
      percent: 37,
      amountText: '74g',
    });
    const amount = makeLabel({ netContent: null, netContentUnit: null });
    expect(labelPortionDisplay(amount, 150, 'zh-TW')).toEqual({
      percent: 150,
      amountText: '150g',
    });
    const servings = makeLabel({
      basis: 'per_serving',
      servingSize: 30,
      servingUnit: 'g',
      netContent: null,
      netContentUnit: null,
    });
    expect(labelPortionDisplay(servings, 1.5, 'zh-TW')).toEqual({
      percent: 150,
      amountText: '1.5 份（45g）',
    });
  });
});

describe('label sugar/sodium persistence', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
  });

  afterEach(() => {
    handle.close();
  });

  it('stores label sugar/sodium on item + meal and in daily summaries', async () => {
    const item = buildLabelItemDraft(makeLabel(), 0.5, 'zh-TW')!;
    const meal = await createMeal(handle.client, {
      dateKey: '2026-12-24',
      eatenAt: '2026-12-24T15:00:00.000Z',
      mealType: 'snack',
      sourceType: 'photo_label',
      title: item.name,
      aiConfidence: 'high',
      items: [item],
    });
    expect(meal.totalSugarG).toBe(18);
    expect(meal.totalSodiumMg).toBe(320);
    expect(meal.items[0].baseSugarG).toBe(18);

    const loaded = await getMealById(handle.client, meal.id);
    expect(loaded?.totalSugarG).toBe(18);
    expect(loaded?.items[0].baseSodiumMg).toBe(320);

    // A second, non-label meal the same day: known-only sum, coverage 1/2.
    await createMeal(handle.client, {
      dateKey: '2026-12-24',
      eatenAt: '2026-12-24T12:00:00.000Z',
      mealType: 'lunch',
      sourceType: 'photo_food',
      title: '雞腿便當',
      items: [
        {
          name: '雞腿便當',
          portionLabel: '1 份',
          estimatedGrams: 500,
          quantityMultiplier: 1,
          baseCalories: 800,
          baseProteinG: 35,
          baseCarbsG: 80,
          baseFatG: 30,
        },
      ],
    });

    const summaries = await getDailySummaries(handle.client);
    expect(summaries).toHaveLength(1);
    expect(summaries[0].totalSugarG).toBe(18);
    expect(summaries[0].totalSodiumMg).toBe(320);
    expect(summaries[0].sugarKnownMealCount).toBe(1);
    expect(summaries[0].mealCount).toBe(2);
  });

  it('daily sugar/sodium are null (not 0) when no meal has label data', async () => {
    await createMeal(handle.client, {
      dateKey: '2026-12-24',
      eatenAt: '2026-12-24T12:00:00.000Z',
      mealType: 'lunch',
      sourceType: 'manual',
      title: '手動餐點',
      items: [
        {
          name: '手動餐點',
          portionLabel: '1 份',
          estimatedGrams: 300,
          quantityMultiplier: 1,
          baseCalories: 500,
          baseProteinG: 20,
          baseCarbsG: 50,
          baseFatG: 15,
        },
      ],
    });
    const summaries = await getDailySummaries(handle.client);
    expect(summaries[0].totalSugarG).toBeNull();
    expect(summaries[0].totalSodiumMg).toBeNull();
    expect(summaries[0].sugarKnownMealCount).toBe(0);
  });

  it('migration v1 -> v2 keeps old records with NULL sugar/sodium', async () => {
    const old = createInMemoryTestDb();
    try {
      // Minimal v1 schema (pre-label columns) with an existing meal.
      await old.client.execAsync(`
        CREATE TABLE meals (
          id TEXT PRIMARY KEY, date_key TEXT NOT NULL, eaten_at TEXT NOT NULL,
          meal_type TEXT NOT NULL, source_type TEXT NOT NULL, title TEXT NOT NULL,
          user_note TEXT, photo_local_uri TEXT,
          total_calories REAL NOT NULL DEFAULT 0,
          total_protein_g REAL NOT NULL DEFAULT 0,
          total_carbs_g REAL NOT NULL DEFAULT 0,
          total_fat_g REAL NOT NULL DEFAULT 0,
          ai_confidence TEXT, is_favorite INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE meal_items (
          id TEXT PRIMARY KEY, meal_id TEXT NOT NULL, name TEXT NOT NULL,
          portion_label TEXT NOT NULL, estimated_grams REAL,
          quantity_multiplier REAL NOT NULL DEFAULT 1.0,
          base_calories REAL NOT NULL DEFAULT 0,
          base_protein_g REAL NOT NULL DEFAULT 0,
          base_carbs_g REAL NOT NULL DEFAULT 0,
          base_fat_g REAL NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0
        );
        PRAGMA user_version = 1;
      `);
      await old.client.runAsync(
        `INSERT INTO meals (id, date_key, eaten_at, meal_type, source_type, title,
           total_calories, total_protein_g, total_carbs_g, total_fat_g,
           is_favorite, created_at, updated_at)
         VALUES ('old-1', '2026-12-20', '2026-12-20T12:00:00.000Z', 'lunch',
           'photo_food', '舊餐點', 700, 30, 70, 25, 0,
           '2026-12-20T12:00:00.000Z', '2026-12-20T12:00:00.000Z');`
      );
      await old.client.runAsync(
        `INSERT INTO meal_items (id, meal_id, name, portion_label, estimated_grams,
           quantity_multiplier, base_calories, base_protein_g, base_carbs_g,
           base_fat_g, sort_order)
         VALUES ('old-i1', 'old-1', '舊餐點', '1 份', 450, 1, 700, 30, 70, 25, 0);`
      );

      await runMigrations(old.client);

      const version = await old.client.getFirstAsync<{ user_version: number }>(
        'PRAGMA user_version;'
      );
      expect(version?.user_version).toBe(3);

      const meal = await getMealById(old.client, 'old-1');
      expect(meal?.title).toBe('舊餐點');
      expect(meal?.totalSugarG).toBeNull();
      expect(meal?.totalSodiumMg).toBeNull();
      expect(meal?.items[0].baseSugarG).toBeNull();
      expect(meal?.items[0].baseSodiumMg).toBeNull();

      // Idempotent: running again does not re-add columns or throw.
      await runMigrations(old.client);
    } finally {
      old.close();
    }
  });

  it('backup round-trip preserves sugar/sodium; old-format backup restores as null', async () => {
    const item = buildLabelItemDraft(makeLabel(), 1, 'zh-TW')!;
    await createMeal(handle.client, {
      dateKey: '2026-12-24',
      eatenAt: '2026-12-24T15:00:00.000Z',
      mealType: 'snack',
      sourceType: 'photo_label',
      title: item.name,
      items: [item],
    });

    const payload = await createBackupPayload(handle.client);
    expect(payload.meals[0].totalSugarG).toBe(36);
    expect(payload.meals[0].items[0].baseSodiumMg).toBe(640);

    // Simulate an old backup without the new fields anywhere.
    const oldJson = JSON.parse(JSON.stringify(payload)) as {
      meals: Array<Record<string, unknown> & { items: Array<Record<string, unknown>> }>;
    };
    for (const meal of oldJson.meals) {
      delete meal.totalSugarG;
      delete meal.totalSodiumMg;
      for (const mealItem of meal.items) {
        delete mealItem.baseSugarG;
        delete mealItem.baseSodiumMg;
      }
    }

    const restored = await restoreBackupPayload(
      handle.client,
      JSON.stringify(oldJson)
    );
    expect(restored.mealsCount).toBe(1);
    const afterOld = await createBackupPayload(handle.client);
    expect(afterOld.meals[0].totalSugarG).toBeNull();
    expect(afterOld.meals[0].items[0].baseSugarG).toBeNull();

    // New-format backup restores the values.
    await restoreBackupPayload(handle.client, JSON.stringify(payload));
    const afterNew = await createBackupPayload(handle.client);
    expect(afterNew.meals[0].totalSugarG).toBe(36);
    expect(afterNew.meals[0].totalSodiumMg).toBe(640);
  });

  it('CSV includes sugar/sodium columns, empty when unknown', async () => {
    const item = buildLabelItemDraft(makeLabel(), 0.5, 'zh-TW')!;
    const meal = await createMeal(handle.client, {
      dateKey: '2026-12-24',
      eatenAt: '2026-12-24T15:00:00.000Z',
      mealType: 'snack',
      sourceType: 'photo_label',
      title: item.name,
      items: [item],
    });
    const csv = generateMealsCsv([meal]);
    expect(csv).toContain('Sugar_g,Sodium_mg');
    expect(csv).toContain(',18,320,');
  });
});

describe('analyzeLabel api client', () => {
  it('posts to /api/v1/analyze/label and parses the label response', async () => {
    let requestedUrl = '';
    const fetchFn = async (url: unknown) => {
      requestedUrl = String(url);
      return new Response(
        JSON.stringify({
          status: 'ok',
          sourceKind: 'photo_label',
          productName: '燕麥餅乾',
          basis: 'per_100g',
          netContent: 200,
          netContentUnit: 'g',
          calories: 450,
          proteinG: 6,
          carbsG: 65,
          sugarG: 18,
          fatG: 18,
          sodiumMg: 320,
          suggestedMealType: 'snack',
          confidence: 'high',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };
    const label = await analyzeLabel(
      {
        apiBaseUrl: 'http://localhost:8787',
        deviceId: 'device-1',
        aiConsentGranted: true,
        fetchFn: fetchFn as typeof fetch,
      },
      { imageBase64: 'aGVsbG8=', mimeType: 'image/jpeg', locale: 'zh-TW' }
    );
    expect(requestedUrl).toBe('http://localhost:8787/api/v1/analyze/label');
    expect(label.basis).toBe('per_100g');
    expect(label.sugarG).toBe(18);
  });
});
