import type { MealType } from '@calos/shared';
import type { DbClient } from '../db/client';
import { getAppMeta, setAppMeta } from '../db/repositories/profileRepo';

/**
 * Frequent meals (常食一鍵再記): meals eaten at least twice in the
 * last 90 days are auto-detected by normalized title and offered on
 * Today for one-tap re-logging. Purely local: no AI call, no quota,
 * no new table and no migration — the hidden list lives in app_meta
 * like the Quick Chips preferences.
 */

export const FREQUENT_HIDDEN_META_KEY = 'frequent_hidden_v1';
export const FREQUENT_WINDOW_DAYS = 90;
export const FREQUENT_MIN_COUNT = 2;
export const FREQUENT_MAX_CARDS = 8;

const DAY_MS = 24 * 60 * 60 * 1000;

// Trailing punctuation stripped from the grouping key. Brackets are
// deliberately excluded: 「珍珠奶茶（少甜）」 is a different way of
// eating it and must stay a different group from 「珍珠奶茶」.
const TRAILING_PUNCTUATION = /[\s.,!?;:、。！？，；：·•…~～\-—_]+$/u;

/**
 * Grouping key for a meal title: trim, full-width → half-width,
 * collapse runs of whitespace, lowercase Latin letters, and strip
 * trailing punctuation. Bracketed content is kept, and no fuzzy
 * matching is done (「奶茶」 never merges into 「珍珠奶茶」) — a
 * missed suggestion is better than logging the wrong meal.
 */
export function normalizeMealTitle(title: string): string {
  let halfWidth = '';
  for (const char of title) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0xff01 && code <= 0xff5e) {
      halfWidth += String.fromCodePoint(code - 0xfee0);
    } else if (code === 0x3000) {
      halfWidth += ' ';
    } else {
      halfWidth += char;
    }
  }
  return halfWidth
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(TRAILING_PUNCTUATION, '')
    .trim();
}

/**
 * Validate an untrusted hidden-list value (app_meta row or backup
 * payload): keep strings only, normalize each, drop empties and
 * duplicates. Anything else becomes an empty list.
 */
export function sanitizeFrequentHidden(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') {
      continue;
    }
    const key = normalizeMealTitle(entry);
    if (key && !seen.has(key)) {
      seen.add(key);
      result.push(key);
    }
  }
  return result;
}

/** Parse the stored hidden list; corrupt JSON counts as empty. */
export function parseFrequentHidden(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    return sanitizeFrequentHidden(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

export async function loadFrequentHidden(db: DbClient): Promise<string[]> {
  try {
    return parseFrequentHidden(
      await getAppMeta(db, FREQUENT_HIDDEN_META_KEY)
    );
  } catch {
    return [];
  }
}

/**
 * Hide a frequent card for good: the normalized title joins the
 * hidden list and is never suggested again, however often it is
 * eaten. No meal records are touched.
 */
export async function hideFrequentMeal(
  db: DbClient,
  key: string
): Promise<string[]> {
  const normalized = normalizeMealTitle(key);
  const hidden = await loadFrequentHidden(db);
  if (normalized && !hidden.includes(normalized)) {
    hidden.push(normalized);
    await setAppMeta(db, FREQUENT_HIDDEN_META_KEY, JSON.stringify(hidden));
  }
  return hidden;
}

/**
 * Undo a hide: remove the normalized title from the hidden list so
 * the card is suggested again (the 5-second toast Undo on Today).
 */
export async function unhideFrequentMeal(
  db: DbClient,
  key: string
): Promise<string[]> {
  const normalized = normalizeMealTitle(key);
  const hidden = await loadFrequentHidden(db);
  const next = hidden.filter((entry) => entry !== normalized);
  if (next.length !== hidden.length) {
    await setAppMeta(db, FREQUENT_HIDDEN_META_KEY, JSON.stringify(next));
  }
  return next;
}

/** One meal row considered for frequent detection. */
export interface FrequentMealRow {
  id: string;
  title: string;
  eatenAt: string;
  dateKey: string;
  mealType: MealType;
  totalCalories: number;
  photoLocalUri: string | null;
  isFavorite: boolean;
  /** Soft-deleted rows never count (undo window included). */
  deletedAt?: string | null;
}

export interface FrequentMeal {
  /** Normalized title — the grouping / hidden-list key. */
  key: string;
  /** Display title from the most recent meal in the group. */
  title: string;
  count: number;
  lastEatenAt: string;
  lastDateKey: string;
  /** Most recent meal: its items/portions are what gets cloned. */
  latestMealId: string;
  /** Most recent meal's total — what the card shows and logs. */
  totalCalories: number;
  photoLocalUri: string | null;
  mealType: MealType;
  /** Whether the most recent meal is favorited. */
  isFavorite: boolean;
}

export function frequentWindowStartIso(now: Date): string {
  return new Date(now.getTime() - FREQUENT_WINDOW_DAYS * DAY_MS).toISOString();
}

/**
 * Group meal rows into frequent cards: same normalized title, at
 * least FREQUENT_MIN_COUNT times inside the trailing 90-day window
 * (boundary inclusive), hidden keys excluded, sorted by count then
 * most recent, capped at FREQUENT_MAX_CARDS. Label meals count like
 * any other. Card fields come from the group's most recent meal —
 * never an average, so the kcal shown matches a real past meal.
 */
export function groupFrequentMeals(
  rows: readonly FrequentMealRow[],
  hiddenKeys: readonly string[],
  now: Date
): FrequentMeal[] {
  const windowStartMs = now.getTime() - FREQUENT_WINDOW_DAYS * DAY_MS;
  const hidden = new Set(hiddenKeys.map((key) => normalizeMealTitle(key)));
  const groups = new Map<string, FrequentMealRow[]>();

  for (const row of rows) {
    if (row.deletedAt) {
      continue;
    }
    const eatenMs = Date.parse(row.eatenAt);
    if (Number.isNaN(eatenMs) || eatenMs < windowStartMs) {
      continue;
    }
    const key = normalizeMealTitle(row.title);
    if (!key || hidden.has(key)) {
      continue;
    }
    const group = groups.get(key);
    if (group) {
      group.push(row);
    } else {
      groups.set(key, [row]);
    }
  }

  const cards: FrequentMeal[] = [];
  for (const [key, group] of groups) {
    if (group.length < FREQUENT_MIN_COUNT) {
      continue;
    }
    const latest = [...group].sort((a, b) =>
      b.eatenAt.localeCompare(a.eatenAt)
    )[0];
    cards.push({
      key,
      title: latest.title.trim(),
      count: group.length,
      lastEatenAt: latest.eatenAt,
      lastDateKey: latest.dateKey,
      latestMealId: latest.id,
      totalCalories: latest.totalCalories,
      photoLocalUri: latest.photoLocalUri,
      mealType: latest.mealType,
      isFavorite: latest.isFavorite,
    });
  }

  cards.sort((a, b) => {
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    const byRecency = b.lastEatenAt.localeCompare(a.lastEatenAt);
    return byRecency !== 0 ? byRecency : a.key.localeCompare(b.key);
  });

  return cards.slice(0, FREQUENT_MAX_CARDS);
}

/**
 * Refresh card data without moving cards the user is looking at:
 * cards already on screen keep their position (logging a frequent
 * meal must not make the row jump), newly qualifying cards append
 * in ranked order, and cards that no longer qualify drop out. A
 * full re-rank happens on the next visit to Today.
 */
export function mergeFrequentMealsPreservingOrder(
  previous: readonly FrequentMeal[],
  fresh: readonly FrequentMeal[]
): FrequentMeal[] {
  const freshByKey = new Map(fresh.map((card) => [card.key, card]));
  const merged: FrequentMeal[] = [];
  for (const card of previous) {
    const updated = freshByKey.get(card.key);
    if (updated) {
      merged.push(updated);
      freshByKey.delete(card.key);
    }
  }
  for (const card of fresh) {
    if (freshByKey.has(card.key)) {
      merged.push(card);
    }
  }
  return merged.slice(0, FREQUENT_MAX_CARDS);
}

interface FrequentMealDbRow {
  id: string;
  title: string;
  eaten_at: string;
  date_key: string;
  meal_type: string;
  total_calories: number;
  photo_local_uri: string | null;
  is_favorite: number;
}

/**
 * Load frequent cards from the DB. Normalization happens in JS
 * (SQLite cannot fold full-width characters); a personal meal log
 * is small, so scanning the 90-day window needs no extra index.
 */
export async function getFrequentMeals(
  db: DbClient,
  now: Date = new Date(),
  excludeIds?: ReadonlySet<string>
): Promise<FrequentMeal[]> {
  const [hidden, rows] = await Promise.all([
    loadFrequentHidden(db),
    db.getAllAsync<FrequentMealDbRow>(
      `SELECT id, title, eaten_at, date_key, meal_type, total_calories,
              photo_local_uri, is_favorite
       FROM meals
       WHERE deleted_at IS NULL AND eaten_at >= ?
       ORDER BY eaten_at DESC, created_at DESC;`,
      [frequentWindowStartIso(now)]
    ),
  ]);

  const visibleRows =
    excludeIds && excludeIds.size > 0
      ? rows.filter((row) => !excludeIds.has(row.id))
      : rows;

  return groupFrequentMeals(
    visibleRows.map((row) => ({
      id: row.id,
      title: row.title,
      eatenAt: row.eaten_at,
      dateKey: row.date_key,
      mealType: row.meal_type as MealType,
      totalCalories: Number(row.total_calories),
      photoLocalUri: row.photo_local_uri,
      isFavorite: Boolean(row.is_favorite),
    })),
    hidden,
    now
  );
}
