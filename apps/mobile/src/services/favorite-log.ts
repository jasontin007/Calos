import type { CreateMealInput, Meal, MealItemDraft } from '@calos/shared';
import { generateUuidV4, type DbClient } from '../db/client';
import { createMeal } from '../db/repositories/mealsRepo';
import { getLocalDateKey } from '../store/useAppStore';
import { suggestMealTypeForDate } from '../store/useReviewDraftStore';

/**
 * One-tap logging from Favorites (UX Quick Wins #6).
 *
 * Clones the favorite meal into today at the current time with its
 * original portions. This is a purely local insert: no review page,
 * no AI call, so it never consumes AI quota.
 */

/**
 * Copies the favorite's thumbnail for the new meal and returns the new
 * relative path (or null). Injected so this module stays free of the
 * native image pipeline and remains unit-testable; the screen passes
 * the same resolve + save flow the review page uses.
 */
export type FavoritePhotoCopier = (
  sourceRelativePath: string,
  newMealId: string
) => Promise<string | null>;

export function buildFavoriteCloneInput(
  meal: Meal,
  now: Date,
  mealId: string,
  photoLocalUri: string | null
): CreateMealInput {
  const items: MealItemDraft[] = meal.items.map((item, idx) => ({
    name: item.name,
    portionLabel: item.portionLabel,
    estimatedGrams: item.estimatedGrams,
    quantityMultiplier: item.quantityMultiplier,
    baseCalories: item.baseCalories,
    baseProteinG: item.baseProteinG,
    baseCarbsG: item.baseCarbsG,
    baseFatG: item.baseFatG,
    // Unknown sugar/sodium stay null — never coerced to 0.
    baseSugarG: item.baseSugarG,
    baseSodiumMg: item.baseSodiumMg,
    sortOrder: idx,
  }));

  return {
    id: mealId,
    dateKey: getLocalDateKey(now),
    eatenAt: now.toISOString(),
    mealType: suggestMealTypeForDate(now),
    sourceType: 'favorite_clone',
    title: meal.title,
    userNote: meal.userNote,
    photoLocalUri,
    aiConfidence: null,
    isFavorite: false,
    items,
  };
}

export interface LogFavoriteMealOptions {
  now?: Date;
  copyPhoto?: FavoritePhotoCopier;
}

export async function logFavoriteMeal(
  db: DbClient,
  meal: Meal,
  options: LogFavoriteMealOptions = {}
): Promise<Meal> {
  const now = options.now ?? new Date();
  const mealId = generateUuidV4();

  let photoLocalUri: string | null = null;
  if (meal.photoLocalUri && options.copyPhoto) {
    try {
      photoLocalUri = await options.copyPhoto(meal.photoLocalUri, mealId);
    } catch {
      // A missing/corrupt thumbnail must not block logging the meal.
      photoLocalUri = null;
    }
  }

  return createMeal(
    db,
    buildFavoriteCloneInput(meal, now, mealId, photoLocalUri)
  );
}

/**
 * Copy a meal from today's list (UX Quick Wins #3 swipe action):
 * same clone semantics as one-tap favorite logging — new meal at the
 * current time with original portions and a copied thumbnail, no AI
 * call, original untouched (including its favorite flag).
 */
export async function copyMealToNow(
  db: DbClient,
  meal: Meal,
  options: LogFavoriteMealOptions = {}
): Promise<Meal> {
  return logFavoriteMeal(db, meal, options);
}
