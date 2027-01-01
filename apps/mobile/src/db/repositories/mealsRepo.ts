import {
  CreateMealInputSchema,
  MealItemSchema,
  MealSchema,
  UpdateMealInputSchema,
  computeMealTotals,
  type Confidence,
  type CreateMealInput,
  type DailyCalorieSummary,
  type Meal,
  type MealItem,
  type MealItemDraft,
  type MealSourceType,
  type MealType,
  type UpdateMealInput,
} from '@calos/shared';
import { generateUuidV4, type DbClient } from '../client';

interface MealRow {
  id: string;
  date_key: string;
  eaten_at: string;
  meal_type: string;
  source_type: string;
  title: string;
  user_note: string | null;
  photo_local_uri: string | null;
  total_calories: number;
  total_protein_g: number;
  total_carbs_g: number;
  total_fat_g: number;
  total_sugar_g: number | null;
  total_sodium_mg: number | null;
  ai_confidence: string | null;
  is_favorite: number;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

interface MealItemRow {
  id: string;
  meal_id: string;
  name: string;
  portion_label: string;
  estimated_grams: number | null;
  quantity_multiplier: number;
  base_calories: number;
  base_protein_g: number;
  base_carbs_g: number;
  base_fat_g: number;
  base_sugar_g: number | null;
  base_sodium_mg: number | null;
  sort_order: number;
}

export interface DailyNutritionSummary extends DailyCalorieSummary {
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  /**
   * Sum over meals whose sugar/sodium is known (from a label); null when
   * no meal that day carries the nutrient. Unknown meals are never
   * counted as 0 — compare the known counts against mealCount to tell
   * a complete total from a partial (known-only) one.
   */
  totalSugarG: number | null;
  totalSodiumMg: number | null;
  sugarKnownMealCount: number;
  sodiumKnownMealCount: number;
}

function mapMealItemRow(row: MealItemRow): MealItem {
  return MealItemSchema.parse({
    id: row.id,
    mealId: row.meal_id,
    name: row.name,
    portionLabel: row.portion_label,
    estimatedGrams:
      row.estimated_grams !== null && row.estimated_grams !== undefined
        ? Number(row.estimated_grams)
        : null,
    quantityMultiplier: Number(row.quantity_multiplier),
    baseCalories: Number(row.base_calories),
    baseProteinG: Number(row.base_protein_g),
    baseCarbsG: Number(row.base_carbs_g),
    baseFatG: Number(row.base_fat_g),
    baseSugarG:
      row.base_sugar_g !== null && row.base_sugar_g !== undefined
        ? Number(row.base_sugar_g)
        : null,
    baseSodiumMg:
      row.base_sodium_mg !== null && row.base_sodium_mg !== undefined
        ? Number(row.base_sodium_mg)
        : null,
    sortOrder: Number(row.sort_order),
  });
}

function mapMealRow(row: MealRow, items: MealItem[]): Meal {
  return MealSchema.parse({
    id: row.id,
    dateKey: row.date_key,
    eatenAt: row.eaten_at,
    mealType: row.meal_type as MealType,
    sourceType: row.source_type as MealSourceType,
    title: row.title,
    userNote: row.user_note,
    photoLocalUri: row.photo_local_uri,
    totalCalories: Number(row.total_calories),
    totalProteinG: Number(row.total_protein_g),
    totalCarbsG: Number(row.total_carbs_g),
    totalFatG: Number(row.total_fat_g),
    totalSugarG:
      row.total_sugar_g !== null && row.total_sugar_g !== undefined
        ? Number(row.total_sugar_g)
        : null,
    totalSodiumMg:
      row.total_sodium_mg !== null && row.total_sodium_mg !== undefined
        ? Number(row.total_sodium_mg)
        : null,
    aiConfidence: (row.ai_confidence as Confidence | null) ?? null,
    isFavorite: Boolean(row.is_favorite),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items,
  });
}

function buildMealItems(
  mealId: string,
  drafts: readonly MealItemDraft[]
): MealItem[] {
  return drafts.map((draft, index) =>
    MealItemSchema.parse({
      id: draft.id ?? generateUuidV4(),
      mealId,
      name: draft.name,
      portionLabel: draft.portionLabel,
      estimatedGrams: draft.estimatedGrams ?? null,
      quantityMultiplier: draft.quantityMultiplier ?? 1,
      baseCalories: draft.baseCalories,
      baseProteinG: draft.baseProteinG,
      baseCarbsG: draft.baseCarbsG,
      baseFatG: draft.baseFatG,
      baseSugarG: draft.baseSugarG ?? null,
      baseSodiumMg: draft.baseSodiumMg ?? null,
      sortOrder: draft.sortOrder ?? index,
    })
  );
}

async function attachItemsToMeals(
  db: DbClient,
  mealRows: readonly MealRow[]
): Promise<Meal[]> {
  if (mealRows.length === 0) {
    return [];
  }

  const placeholders = mealRows.map(() => '?').join(', ');
  const itemRows = await db.getAllAsync<MealItemRow>(
    `SELECT * FROM meal_items WHERE meal_id IN (${placeholders}) ORDER BY sort_order ASC, id ASC;`,
    mealRows.map((m) => m.id)
  );

  const itemsByMealId = new Map<string, MealItem[]>();
  for (const row of itemRows) {
    const mapped = mapMealItemRow(row);
    const list = itemsByMealId.get(mapped.mealId);
    if (list) {
      list.push(mapped);
    } else {
      itemsByMealId.set(mapped.mealId, [mapped]);
    }
  }

  return mealRows.map((row) =>
    mapMealRow(row, itemsByMealId.get(row.id) ?? [])
  );
}

async function insertMealItems(
  db: DbClient,
  items: readonly MealItem[]
): Promise<void> {
  for (const item of items) {
    await db.runAsync(
      `INSERT INTO meal_items (
        id, meal_id, name, portion_label, estimated_grams,
        quantity_multiplier, base_calories, base_protein_g, base_carbs_g, base_fat_g,
        base_sugar_g, base_sodium_mg,
        sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        item.id,
        item.mealId,
        item.name,
        item.portionLabel,
        item.estimatedGrams,
        item.quantityMultiplier,
        item.baseCalories,
        item.baseProteinG,
        item.baseCarbsG,
        item.baseFatG,
        item.baseSugarG,
        item.baseSodiumMg,
        item.sortOrder,
      ]
    );
  }
}

export async function createMeal(
  db: DbClient,
  rawInput: CreateMealInput
): Promise<Meal> {
  const input = CreateMealInputSchema.parse(rawInput);
  const mealId = input.id ?? generateUuidV4();
  const now = new Date().toISOString();
  const items = buildMealItems(mealId, input.items);
  const totals = computeMealTotals(items);

  const meal: Meal = MealSchema.parse({
    id: mealId,
    dateKey: input.dateKey,
    eatenAt: input.eatenAt,
    mealType: input.mealType,
    sourceType: input.sourceType,
    title: input.title,
    userNote: input.userNote ?? null,
    photoLocalUri: input.photoLocalUri ?? null,
    totalCalories: totals.totalCalories,
    totalProteinG: totals.totalProteinG,
    totalCarbsG: totals.totalCarbsG,
    totalFatG: totals.totalFatG,
    totalSugarG: totals.totalSugarG,
    totalSodiumMg: totals.totalSodiumMg,
    aiConfidence: input.aiConfidence ?? null,
    isFavorite: input.isFavorite ?? false,
    createdAt: now,
    updatedAt: now,
    items,
  });

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO meals (
        id, date_key, eaten_at, meal_type, source_type, title,
        user_note, photo_local_uri,
        total_calories, total_protein_g, total_carbs_g, total_fat_g,
        total_sugar_g, total_sodium_mg,
        ai_confidence, is_favorite, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        meal.id,
        meal.dateKey,
        meal.eatenAt,
        meal.mealType,
        meal.sourceType,
        meal.title,
        meal.userNote,
        meal.photoLocalUri,
        meal.totalCalories,
        meal.totalProteinG,
        meal.totalCarbsG,
        meal.totalFatG,
        meal.totalSugarG,
        meal.totalSodiumMg,
        meal.aiConfidence,
        meal.isFavorite ? 1 : 0,
        meal.createdAt,
        meal.updatedAt,
      ]
    );
    await insertMealItems(db, meal.items);
  });

  return meal;
}

export async function updateMeal(
  db: DbClient,
  rawInput: UpdateMealInput
): Promise<Meal | null> {
  const input = UpdateMealInputSchema.parse(rawInput);

  return db.withTransactionAsync(async () => {
    const existingRow = await db.getFirstAsync<MealRow>(
      'SELECT * FROM meals WHERE id = ? AND deleted_at IS NULL;',
      [input.id]
    );
    if (!existingRow) {
      return null;
    }

    const existingItemRows = await db.getAllAsync<MealItemRow>(
      'SELECT * FROM meal_items WHERE meal_id = ? ORDER BY sort_order ASC, id ASC;',
      [input.id]
    );
    const existingItems = existingItemRows.map(mapMealItemRow);

    const nextItems =
      input.items !== undefined
        ? buildMealItems(input.id, input.items)
        : existingItems;

    const totals = computeMealTotals(nextItems);
    const now = new Date().toISOString();

    const updatedMeal = MealSchema.parse({
      id: existingRow.id,
      dateKey: input.dateKey ?? existingRow.date_key,
      eatenAt: input.eatenAt ?? existingRow.eaten_at,
      mealType: input.mealType ?? (existingRow.meal_type as MealType),
      sourceType: existingRow.source_type as MealSourceType,
      title: input.title ?? existingRow.title,
      userNote:
        input.userNote !== undefined ? input.userNote : existingRow.user_note,
      photoLocalUri:
        input.photoLocalUri !== undefined
          ? input.photoLocalUri
          : existingRow.photo_local_uri,
      totalCalories: totals.totalCalories,
      totalProteinG: totals.totalProteinG,
      totalCarbsG: totals.totalCarbsG,
      totalFatG: totals.totalFatG,
      totalSugarG: totals.totalSugarG,
      totalSodiumMg: totals.totalSodiumMg,
      aiConfidence: (existingRow.ai_confidence as Confidence | null) ?? null,
      isFavorite:
        input.isFavorite !== undefined
          ? input.isFavorite
          : Boolean(existingRow.is_favorite),
      createdAt: existingRow.created_at,
      updatedAt: now,
      items: nextItems,
    });

    await db.runAsync(
      `UPDATE meals SET
        date_key = ?,
        eaten_at = ?,
        meal_type = ?,
        title = ?,
        user_note = ?,
        photo_local_uri = ?,
        total_calories = ?,
        total_protein_g = ?,
        total_carbs_g = ?,
        total_fat_g = ?,
        total_sugar_g = ?,
        total_sodium_mg = ?,
        is_favorite = ?,
        updated_at = ?
      WHERE id = ?;`,
      [
        updatedMeal.dateKey,
        updatedMeal.eatenAt,
        updatedMeal.mealType,
        updatedMeal.title,
        updatedMeal.userNote,
        updatedMeal.photoLocalUri,
        updatedMeal.totalCalories,
        updatedMeal.totalProteinG,
        updatedMeal.totalCarbsG,
        updatedMeal.totalFatG,
        updatedMeal.totalSugarG,
        updatedMeal.totalSodiumMg,
        updatedMeal.isFavorite ? 1 : 0,
        updatedMeal.updatedAt,
        updatedMeal.id,
      ]
    );

    if (input.items !== undefined) {
      await db.runAsync('DELETE FROM meal_items WHERE meal_id = ?;', [
        updatedMeal.id,
      ]);
      await insertMealItems(db, updatedMeal.items);
    }

    return updatedMeal;
  });
}

export async function deleteMeal(db: DbClient, id: string): Promise<boolean> {
  const result = await db.runAsync('DELETE FROM meals WHERE id = ?;', [id]);
  return result.changes > 0;
}

/**
 * Soft delete (UX Quick Wins #3): stamp deleted_at so every read
 * hides the meal while the undo window runs. The row and its
 * thumbnail file stay intact until purge, so undo restores both.
 */
export async function softDeleteMeal(
  db: DbClient,
  id: string,
  deletedAtIso: string = new Date().toISOString()
): Promise<boolean> {
  const result = await db.runAsync(
    'UPDATE meals SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL;',
    [deletedAtIso, deletedAtIso, id]
  );
  return result.changes > 0;
}

/** Undo a soft delete. Returns false if the meal was already purged. */
export async function restoreMeal(db: DbClient, id: string): Promise<boolean> {
  const result = await db.runAsync(
    'UPDATE meals SET deleted_at = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NOT NULL;',
    [new Date().toISOString(), id]
  );
  return result.changes > 0;
}

export interface SoftDeletedMealRef {
  id: string;
  photoLocalUri: string | null;
  deletedAt: string;
}

/** All meals currently inside (or past) their soft-delete undo window. */
export async function getSoftDeletedMeals(
  db: DbClient
): Promise<SoftDeletedMealRef[]> {
  const rows = await db.getAllAsync<{
    id: string;
    photo_local_uri: string | null;
    deleted_at: string;
  }>(
    'SELECT id, photo_local_uri, deleted_at FROM meals WHERE deleted_at IS NOT NULL ORDER BY deleted_at ASC;'
  );
  return rows.map((row) => ({
    id: row.id,
    photoLocalUri: row.photo_local_uri,
    deletedAt: row.deleted_at,
  }));
}

/**
 * Hard-delete soft-deleted meals whose undo window expired at or
 * before `cutoffIso`. Returns the purged refs so the caller can
 * remove their thumbnail files. Used by the undo timer and by the
 * startup sweep after an app restart inside the window.
 */
export async function purgeSoftDeletedMeals(
  db: DbClient,
  cutoffIso: string,
  excludeIds?: ReadonlySet<string>
): Promise<SoftDeletedMealRef[]> {
  const cutoffMs = Date.parse(cutoffIso);
  const expired = (await getSoftDeletedMeals(db)).filter((ref) => {
    if (excludeIds?.has(ref.id)) {
      return false;
    }
    const deletedMs = Date.parse(ref.deletedAt);
    // Corrupt stamps count as expired so a deleted meal cannot stay
    // hidden in the DB forever.
    return Number.isNaN(deletedMs) || deletedMs <= cutoffMs;
  });
  const purged: SoftDeletedMealRef[] = [];
  for (const ref of expired) {
    // Match the exact deleted_at stamp so a meal restored (or
    // re-deleted) between the SELECT and here is never hard-deleted.
    const result = await db.runAsync(
      'DELETE FROM meals WHERE id = ? AND deleted_at = ?;',
      [ref.id, ref.deletedAt]
    );
    if (result.changes > 0) {
      purged.push(ref);
    }
  }
  return purged;
}

export async function toggleFavorite(
  db: DbClient,
  id: string,
  nextValue?: boolean
): Promise<Meal | null> {
  const existing = await db.getFirstAsync<{ is_favorite: number }>(
    'SELECT is_favorite FROM meals WHERE id = ? AND deleted_at IS NULL;',
    [id]
  );
  if (!existing) {
    return null;
  }

  const targetValue =
    nextValue !== undefined ? nextValue : !Boolean(existing.is_favorite);
  const now = new Date().toISOString();

  await db.runAsync(
    'UPDATE meals SET is_favorite = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL;',
    [targetValue ? 1 : 0, now, id]
  );

  return getMealById(db, id);
}

export async function getMealById(
  db: DbClient,
  id: string
): Promise<Meal | null> {
  const row = await db.getFirstAsync<MealRow>(
    'SELECT * FROM meals WHERE id = ? AND deleted_at IS NULL;',
    [id]
  );
  if (!row) {
    return null;
  }
  const meals = await attachItemsToMeals(db, [row]);
  return meals[0] ?? null;
}

export async function getMealsByDate(
  db: DbClient,
  dateKey: string
): Promise<Meal[]> {
  const rows = await db.getAllAsync<MealRow>(
    'SELECT * FROM meals WHERE date_key = ? AND deleted_at IS NULL ORDER BY eaten_at ASC, created_at ASC;',
    [dateKey]
  );
  return attachItemsToMeals(db, rows);
}

export async function getFavoriteMeals(
  db: DbClient,
  searchQuery?: string
): Promise<Meal[]> {
  const rows = await db.getAllAsync<MealRow>(
    'SELECT * FROM meals WHERE is_favorite = 1 AND deleted_at IS NULL ORDER BY updated_at DESC;'
  );
  const meals = await attachItemsToMeals(db, rows);
  const q = searchQuery?.trim().toLowerCase();
  if (!q) {
    return meals;
  }
  return meals.filter(
    (meal) =>
      meal.title.toLowerCase().includes(q) ||
      meal.items.some((item) => item.name.toLowerCase().includes(q))
  );
}

export async function getRecentMeals(
  db: DbClient,
  limit = 20
): Promise<Meal[]> {
  const rows = await db.getAllAsync<MealRow>(
    'SELECT * FROM meals WHERE deleted_at IS NULL ORDER BY eaten_at DESC, created_at DESC LIMIT ?;',
    [limit]
  );
  return attachItemsToMeals(db, rows);
}

export async function getDailySummaries(
  db: DbClient,
  startDateKey?: string,
  endDateKey?: string
): Promise<DailyNutritionSummary[]> {
  const clauses: string[] = [];
  const params: string[] = [];

  if (startDateKey) {
    clauses.push('date_key >= ?');
    params.push(startDateKey);
  }
  if (endDateKey) {
    clauses.push('date_key <= ?');
    params.push(endDateKey);
  }

  clauses.push('deleted_at IS NULL');
  const where = `WHERE ${clauses.join(' AND ')}`;
  const rows = await db.getAllAsync<{
    date_key: string;
    total_calories: number;
    total_protein_g: number;
    total_carbs_g: number;
    total_fat_g: number;
    total_sugar_g: number | null;
    total_sodium_mg: number | null;
    sugar_known_count: number;
    sodium_known_count: number;
    meal_count: number;
  }>(
    `SELECT
      date_key,
      SUM(total_calories) AS total_calories,
      SUM(total_protein_g) AS total_protein_g,
      SUM(total_carbs_g) AS total_carbs_g,
      SUM(total_fat_g) AS total_fat_g,
      SUM(total_sugar_g) AS total_sugar_g,
      SUM(total_sodium_mg) AS total_sodium_mg,
      COUNT(total_sugar_g) AS sugar_known_count,
      COUNT(total_sodium_mg) AS sodium_known_count,
      COUNT(*) AS meal_count
    FROM meals
    ${where}
    GROUP BY date_key
    ORDER BY date_key ASC;`,
    params
  );

  return rows.map((r) => ({
    dateKey: r.date_key,
    totalCalories: Number(r.total_calories ?? 0),
    totalProteinG: Number(r.total_protein_g ?? 0),
    totalCarbsG: Number(r.total_carbs_g ?? 0),
    totalFatG: Number(r.total_fat_g ?? 0),
    // SQL SUM ignores NULLs and yields NULL when every meal is unknown.
    totalSugarG:
      r.total_sugar_g !== null && r.total_sugar_g !== undefined
        ? Math.round(Number(r.total_sugar_g) * 10) / 10
        : null,
    totalSodiumMg:
      r.total_sodium_mg !== null && r.total_sodium_mg !== undefined
        ? Math.round(Number(r.total_sodium_mg))
        : null,
    sugarKnownMealCount: Number(r.sugar_known_count ?? 0),
    sodiumKnownMealCount: Number(r.sodium_known_count ?? 0),
    mealCount: Number(r.meal_count ?? 0),
  }));
}

export async function getAllMealsWithItems(db: DbClient): Promise<Meal[]> {
  const rows = await db.getAllAsync<MealRow>(
    'SELECT * FROM meals WHERE deleted_at IS NULL ORDER BY date_key DESC, eaten_at DESC;'
  );
  return attachItemsToMeals(db, rows);
}
