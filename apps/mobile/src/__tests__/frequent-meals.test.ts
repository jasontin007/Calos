import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MealSourceTypeSchema } from '@calos/shared';
import { runMigrations } from '../db/migrations';
import {
  createMeal,
  getMealsByDate,
  restoreMeal,
  softDeleteMeal,
} from '../db/repositories/mealsRepo';
import { getAppMeta, setAppMeta } from '../db/repositories/profileRepo';
import { resolveRefineSourceKind } from '../services/api-client';
import {
  createBackupPayload,
  restoreBackupPayload,
} from '../services/backup-service';
import {
  buildFrequentCloneInput,
  logFrequentMeal,
} from '../services/favorite-log';
import {
  FREQUENT_HIDDEN_META_KEY,
  getFrequentMeals,
  groupFrequentMeals,
  hideFrequentMeal,
  loadFrequentHidden,
  mergeFrequentMealsPreservingOrder,
  normalizeMealTitle,
  parseFrequentHidden,
  unhideFrequentMeal,
  type FrequentMealRow,
} from '../services/frequent-meals';
import { getLocalDateKey } from '../store/useAppStore';
import {
  createInMemoryTestDb,
  type TestDbHandle,
} from './sqlite-test-adapter';

// Local-time constructors keep these assertions timezone-independent.
const NOW = new Date(2026, 11, 26, 12, 0, 0);
const DAY_MS = 24 * 60 * 60 * 1000;

function daysAgo(days: number, extraMs = 0): Date {
  return new Date(NOW.getTime() - days * DAY_MS - extraMs);
}

let rowSeq = 0;
function row(
  title: string,
  eatenAt: Date,
  overrides: Partial<FrequentMealRow> = {}
): FrequentMealRow {
  rowSeq += 1;
  return {
    id: `row-${rowSeq}`,
    title,
    eatenAt: eatenAt.toISOString(),
    dateKey: getLocalDateKey(eatenAt),
    mealType: 'lunch',
    totalCalories: 500,
    photoLocalUri: null,
    isFavorite: false,
    ...overrides,
  };
}

describe('frequent meals: title normalization', () => {
  it('trims and collapses whitespace, including full-width spaces', () => {
    expect(normalizeMealTitle('  珍珠奶茶  ')).toBe('珍珠奶茶');
    expect(normalizeMealTitle('珍珠　奶茶')).toBe('珍珠 奶茶');
    expect(normalizeMealTitle('雞胸   飯')).toBe('雞胸 飯');
  });

  it('folds full-width characters to half-width and lowercases Latin', () => {
    expect(normalizeMealTitle('Ｂｕｂｂｌｅ　Ｔｅａ１２３')).toBe(
      'bubble tea123'
    );
    expect(normalizeMealTitle('Iced LATTE')).toBe('iced latte');
  });

  it('strips trailing punctuation, repeatedly', () => {
    expect(normalizeMealTitle('珍珠奶茶！')).toBe('珍珠奶茶');
    expect(normalizeMealTitle('珍珠奶茶！！。')).toBe('珍珠奶茶');
    expect(normalizeMealTitle('叉燒飯...')).toBe('叉燒飯');
    expect(normalizeMealTitle('Salad, ')).toBe('salad');
  });

  it('keeps bracketed content, so variants stay separate groups', () => {
    expect(normalizeMealTitle('珍珠奶茶（少甜）')).toBe('珍珠奶茶(少甜)');
    expect(normalizeMealTitle('珍珠奶茶(少甜)')).toBe('珍珠奶茶(少甜)');
    expect(normalizeMealTitle('珍珠奶茶（少甜）')).not.toBe(
      normalizeMealTitle('珍珠奶茶')
    );
    expect(normalizeMealTitle('珍珠奶茶（少甜）！')).toBe('珍珠奶茶(少甜)');
  });

  it('does no fuzzy matching and keeps internal punctuation', () => {
    expect(normalizeMealTitle('奶茶')).not.toBe(normalizeMealTitle('珍珠奶茶'));
    expect(normalizeMealTitle('A-B 餐')).toBe('a-b 餐');
  });
});

describe('frequent meals: grouping', () => {
  it('requires at least 2 meals in the window', () => {
    const cards = groupFrequentMeals(
      [
        row('叉燒飯', daysAgo(1)),
        row('雲吞麵', daysAgo(2)),
        row('雲吞麵', daysAgo(5)),
      ],
      [],
      NOW
    );
    expect(cards.map((card) => card.title)).toEqual(['雲吞麵']);
    expect(cards[0].count).toBe(2);
  });

  it('groups title variants that normalize to the same key', () => {
    const cards = groupFrequentMeals(
      [
        row('珍珠奶茶', daysAgo(3)),
        row('珍珠奶茶 ', daysAgo(2)),
        row('珍珠奶茶！', daysAgo(1)),
        row('珍珠奶茶（少甜）', daysAgo(1)),
      ],
      [],
      NOW
    );
    expect(cards).toHaveLength(1);
    expect(cards[0].key).toBe('珍珠奶茶');
    expect(cards[0].count).toBe(3);
  });

  it('counts the exact 90-day boundary but nothing older', () => {
    const cards = groupFrequentMeals(
      [
        row('兩餸飯', daysAgo(90)),
        row('兩餸飯', daysAgo(1)),
        row('雞蛋仔', daysAgo(90, 1000)),
        row('雞蛋仔', daysAgo(1)),
        row('菠蘿包', daysAgo(120)),
        row('菠蘿包', daysAgo(100)),
      ],
      [],
      NOW
    );
    expect(cards.map((card) => card.title)).toEqual(['兩餸飯']);
  });

  it('sorts by count first, then most recent', () => {
    const cards = groupFrequentMeals(
      [
        row('甲餐', daysAgo(1)),
        row('甲餐', daysAgo(2)),
        row('乙餐', daysAgo(3)),
        row('乙餐', daysAgo(4)),
        row('乙餐', daysAgo(5)),
        row('丙餐', daysAgo(0)),
        row('丙餐', daysAgo(6)),
      ],
      [],
      NOW
    );
    expect(cards.map((card) => card.title)).toEqual(['乙餐', '丙餐', '甲餐']);
  });

  it('caps the row at 8 cards', () => {
    const rows: FrequentMealRow[] = [];
    for (let i = 0; i < 10; i += 1) {
      rows.push(row(`餐${i}`, daysAgo(i + 1)), row(`餐${i}`, daysAgo(i + 2)));
    }
    const cards = groupFrequentMeals(rows, [], NOW);
    expect(cards).toHaveLength(8);
  });

  it('excludes hidden keys and soft-deleted rows', () => {
    const cards = groupFrequentMeals(
      [
        row('珍珠奶茶', daysAgo(1)),
        row('珍珠奶茶', daysAgo(2)),
        row('叉燒飯', daysAgo(1)),
        row('叉燒飯', daysAgo(2), { deletedAt: NOW.toISOString() }),
      ],
      ['珍珠奶茶'],
      NOW
    );
    expect(cards).toEqual([]);
  });

  it('takes card fields from the most recent meal, never an average', () => {
    const older = row('雞胸飯', daysAgo(4), {
      totalCalories: 400,
      photoLocalUri: 'meal-photos/old.jpg',
      isFavorite: true,
    });
    const latest = row('雞胸飯', daysAgo(1), {
      totalCalories: 650,
      photoLocalUri: 'meal-photos/new.jpg',
      isFavorite: false,
      mealType: 'dinner',
    });
    const [card] = groupFrequentMeals([older, latest], [], NOW);
    expect(card.latestMealId).toBe(latest.id);
    expect(card.totalCalories).toBe(650);
    expect(card.photoLocalUri).toBe('meal-photos/new.jpg');
    expect(card.isFavorite).toBe(false);
    expect(card.mealType).toBe('dinner');
    expect(card.lastDateKey).toBe(getLocalDateKey(daysAgo(1)));
  });

  it('refreshes data in place without reordering on-screen cards', () => {
    const before = groupFrequentMeals(
      [
        row('甲餐', daysAgo(1)),
        row('甲餐', daysAgo(2)),
        row('乙餐', daysAgo(3)),
        row('乙餐', daysAgo(4)),
      ],
      [],
      NOW
    );
    // 乙餐 was just logged again: ranked first now, but the row the
    // user is looking at must not jump.
    const fresh = groupFrequentMeals(
      [
        row('甲餐', daysAgo(1)),
        row('甲餐', daysAgo(2)),
        row('乙餐', daysAgo(3)),
        row('乙餐', daysAgo(4)),
        row('乙餐', NOW),
        row('丙餐', daysAgo(1)),
        row('丙餐', daysAgo(2)),
      ],
      [],
      NOW
    );
    const merged = mergeFrequentMealsPreservingOrder(before, fresh);
    expect(merged.map((card) => card.title)).toEqual(['甲餐', '乙餐', '丙餐']);
    expect(merged[1].count).toBe(3);
  });
});

describe('frequent meals: hidden list parsing', () => {
  it('treats corrupt or non-array JSON as an empty list', () => {
    expect(parseFrequentHidden(null)).toEqual([]);
    expect(parseFrequentHidden('{broken')).toEqual([]);
    expect(parseFrequentHidden('"珍珠奶茶"')).toEqual([]);
    expect(parseFrequentHidden('{"a":1}')).toEqual([]);
  });

  it('keeps strings only, normalized and deduplicated', () => {
    expect(
      parseFrequentHidden(
        JSON.stringify(['珍珠奶茶！', '珍珠奶茶', 42, null, '  ', 'LATTE'])
      )
    ).toEqual(['珍珠奶茶', 'latte']);
  });
});

describe('frequent meals: DB detection, hide, soft-delete', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
  });

  afterEach(() => {
    handle.close();
    vi.restoreAllMocks();
  });

  async function seedMeal(
    title: string,
    eatenAt: Date,
    overrides: {
      sourceType?: 'photo_food' | 'photo_label' | 'text_ai' | 'manual';
      calories?: number;
      sugarG?: number | null;
      sodiumMg?: number | null;
      photoLocalUri?: string | null;
    } = {}
  ) {
    return createMeal(handle.client, {
      dateKey: getLocalDateKey(eatenAt),
      eatenAt: eatenAt.toISOString(),
      mealType: 'lunch',
      sourceType: overrides.sourceType ?? 'photo_food',
      title,
      photoLocalUri: overrides.photoLocalUri ?? null,
      items: [
        {
          name: title,
          portionLabel: '1 份',
          estimatedGrams: null,
          quantityMultiplier: 1,
          baseCalories: overrides.calories ?? 500,
          baseProteinG: 20,
          baseCarbsG: 50,
          baseFatG: 15,
          baseSugarG: overrides.sugarG ?? null,
          baseSodiumMg: overrides.sodiumMg ?? null,
          sortOrder: 0,
        },
      ],
    });
  }

  it('detects frequent meals from the DB, label meals included', async () => {
    await seedMeal('蛋白棒', daysAgo(6), {
      sourceType: 'photo_label',
      calories: 210,
      sugarG: 2,
      sodiumMg: null,
    });
    await seedMeal('蛋白棒', daysAgo(2), {
      sourceType: 'photo_label',
      calories: 210,
      sugarG: 2,
      sodiumMg: null,
    });
    await seedMeal('只食一次', daysAgo(1));

    const cards = await getFrequentMeals(handle.client, NOW);
    expect(cards.map((card) => card.title)).toEqual(['蛋白棒']);
    expect(cards[0].count).toBe(2);
    expect(cards[0].totalCalories).toBe(210);
  });

  it('soft-deleted meals stop counting; undo brings the card back', async () => {
    await seedMeal('雲吞麵', daysAgo(3));
    const second = await seedMeal('雲吞麵', daysAgo(1));
    expect(await getFrequentMeals(handle.client, NOW)).toHaveLength(1);

    await softDeleteMeal(handle.client, second.id, NOW.toISOString());
    expect(await getFrequentMeals(handle.client, NOW)).toEqual([]);

    await restoreMeal(handle.client, second.id);
    const cards = await getFrequentMeals(handle.client, NOW);
    expect(cards).toHaveLength(1);
    expect(cards[0].count).toBe(2);
  });

  it('hiding persists in app_meta and filters the card for good', async () => {
    await seedMeal('珍珠奶茶', daysAgo(3));
    await seedMeal('珍珠奶茶', daysAgo(1));
    expect(await getFrequentMeals(handle.client, NOW)).toHaveLength(1);

    await hideFrequentMeal(handle.client, '珍珠奶茶');
    expect(await loadFrequentHidden(handle.client)).toEqual(['珍珠奶茶']);
    expect(
      await getAppMeta(handle.client, FREQUENT_HIDDEN_META_KEY)
    ).toBe(JSON.stringify(['珍珠奶茶']));
    expect(await getFrequentMeals(handle.client, NOW)).toEqual([]);

    // Eating it again does not bring it back.
    await seedMeal('珍珠奶茶', NOW);
    expect(await getFrequentMeals(handle.client, NOW)).toEqual([]);
  });

  it('unhide (toast Undo) restores the card and clears the hidden key', async () => {
    await seedMeal('珍珠奶茶', daysAgo(3));
    await seedMeal('珍珠奶茶', daysAgo(1));
    await hideFrequentMeal(handle.client, '珍珠奶茶');
    expect(await getFrequentMeals(handle.client, NOW)).toEqual([]);

    await unhideFrequentMeal(handle.client, '珍珠奶茶');
    expect(await loadFrequentHidden(handle.client)).toEqual([]);
    const cards = await getFrequentMeals(handle.client, NOW);
    expect(cards).toHaveLength(1);
    expect(cards[0].title).toBe('珍珠奶茶');

    // Unhiding something not hidden is a harmless no-op.
    await unhideFrequentMeal(handle.client, '叉燒飯');
    expect(await loadFrequentHidden(handle.client)).toEqual([]);
  });

  it('tolerates a corrupt hidden list in app_meta', async () => {
    await seedMeal('叉燒飯', daysAgo(2));
    await seedMeal('叉燒飯', daysAgo(1));
    await setAppMeta(handle.client, FREQUENT_HIDDEN_META_KEY, '{not json');

    expect(await loadFrequentHidden(handle.client)).toEqual([]);
    expect(await getFrequentMeals(handle.client, NOW)).toHaveLength(1);
  });

  it('builds a frequent_clone input with label nulls preserved', async () => {
    const source = await seedMeal('蛋白棒', daysAgo(2), {
      sourceType: 'photo_label',
      calories: 210,
      sugarG: 2,
      sodiumMg: null,
      photoLocalUri: 'meal-photos/bar.jpg',
    });
    const input = buildFrequentCloneInput(
      source,
      NOW,
      'clone-id',
      'meal-photos/clone.jpg'
    );
    expect(input.sourceType).toBe('frequent_clone');
    expect(MealSourceTypeSchema.parse(input.sourceType)).toBe(
      'frequent_clone'
    );
    expect(input.dateKey).toBe(getLocalDateKey(NOW));
    expect(input.eatenAt).toBe(NOW.toISOString());
    expect(input.mealType).toBe('lunch'); // 12:00 local
    expect(input.isFavorite).toBe(false);
    expect(input.aiConfidence).toBeNull();
    expect(input.items[0].baseSugarG).toBe(2);
    expect(input.items[0].baseSodiumMg).toBeNull();
    // Refine treats clones like favorites: by photo presence.
    expect(resolveRefineSourceKind('frequent_clone', true)).toBe('photo_food');
    expect(resolveRefineSourceKind('frequent_clone', false)).toBe('text_ai');
  });

  it('logs the clone into today locally, thumbnail copied, no AI call', async () => {
    await seedMeal('蛋白棒', daysAgo(6), {
      sourceType: 'photo_label',
      calories: 210,
      sugarG: null,
      sodiumMg: null,
      photoLocalUri: 'meal-photos/bar.jpg',
    });
    const latest = await seedMeal('蛋白棒', daysAgo(2), {
      sourceType: 'photo_label',
      calories: 210,
      sugarG: null,
      sodiumMg: null,
      photoLocalUri: 'meal-photos/bar.jpg',
    });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('network must not be used'));
    const copyPhoto = vi.fn(async () => 'meal-photos/copied.jpg');

    const logged = await logFrequentMeal(handle.client, latest, {
      now: NOW,
      copyPhoto,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(copyPhoto).toHaveBeenCalledWith('meal-photos/bar.jpg', logged.id);
    expect(logged.sourceType).toBe('frequent_clone');
    expect(logged.dateKey).toBe(getLocalDateKey(NOW));
    expect(logged.photoLocalUri).toBe('meal-photos/copied.jpg');
    expect(logged.isFavorite).toBe(false);
    expect(logged.totalCalories).toBe(210);
    // Unknown sugar/sodium stay unknown, never zero-filled.
    expect(logged.totalSugarG).toBeNull();
    expect(logged.totalSodiumMg).toBeNull();

    const todaysMeals = await getMealsByDate(
      handle.client,
      getLocalDateKey(NOW)
    );
    expect(todaysMeals.map((meal) => meal.id)).toEqual([logged.id]);
  });

  it('still logs when thumbnail copying fails', async () => {
    const source = await seedMeal('叉燒飯', daysAgo(1), {
      photoLocalUri: 'meal-photos/missing.jpg',
    });
    const logged = await logFrequentMeal(handle.client, source, {
      now: NOW,
      copyPhoto: async () => {
        throw new Error('missing thumbnail');
      },
    });
    expect(logged.photoLocalUri).toBeNull();
    expect(logged.sourceType).toBe('frequent_clone');
  });

  it('backs up the hidden list and restores it on another device', async () => {
    await seedMeal('珍珠奶茶', daysAgo(3));
    await seedMeal('珍珠奶茶', daysAgo(1));
    await hideFrequentMeal(handle.client, '珍珠奶茶');

    const payload = await createBackupPayload(handle.client);
    expect(payload.frequentHidden).toEqual(['珍珠奶茶']);

    const target = createInMemoryTestDb();
    await runMigrations(target.client);
    try {
      await restoreBackupPayload(target.client, JSON.stringify(payload));
      expect(await loadFrequentHidden(target.client)).toEqual(['珍珠奶茶']);
      // Restored meals exist but the hidden card stays hidden.
      expect(await getFrequentMeals(target.client, NOW)).toEqual([]);
    } finally {
      target.close();
    }
  });

  it('restores a pre-Frequent backup, keeping the current hidden list', async () => {
    await seedMeal('叉燒飯', daysAgo(2));
    await seedMeal('叉燒飯', daysAgo(1));
    const payload = await createBackupPayload(handle.client);
    const legacyPayload: Record<string, unknown> = { ...payload };
    delete legacyPayload.frequentHidden;

    const target = createInMemoryTestDb();
    await runMigrations(target.client);
    try {
      await hideFrequentMeal(target.client, '叉燒飯');
      const restored = await restoreBackupPayload(
        target.client,
        JSON.stringify(legacyPayload)
      );
      expect(restored.mealsCount).toBe(2);
      expect(await loadFrequentHidden(target.client)).toEqual(['叉燒飯']);
    } finally {
      target.close();
    }
  });

  it('sanitizes a hand-edited frequentHidden list on restore', async () => {
    const payload = await createBackupPayload(handle.client);
    const edited = {
      ...payload,
      frequentHidden: ['珍珠奶茶！', '珍珠奶茶', '  '],
    };
    await restoreBackupPayload(handle.client, JSON.stringify(edited));
    expect(await loadFrequentHidden(handle.client)).toEqual(['珍珠奶茶']);
  });
});
