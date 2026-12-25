import type {
  Confidence,
  MealCategory,
  MealItemDraft,
  MealType,
  QuickChipSelection,
} from '@calos/shared';

/**
 * Pre-refine snapshot for the review screen (UX Quick Wins #2).
 *
 * Before an AI refine runs, the current draft is captured so a bad
 * refine can be rolled back in one tap ("還原上一版"). Only the most
 * recent snapshot is kept, in memory only — leaving the page discards
 * it, and any manual edit after the refine invalidates it (the screen
 * clears it), so restore never silently overwrites the user's own
 * newer changes.
 *
 * Chip selection is part of the snapshot because the displayed totals
 * include the chip delta and a refine resets chips to baseline;
 * restoring items without chips would not reproduce the previous
 * totals. Meal type / confidence are captured for the same reason:
 * a refine may change them too.
 */
export interface ReviewSnapshot {
  mealTitle: string;
  mealType: MealType;
  aiConfidence: Confidence | null;
  aiCategory: MealCategory;
  aiAssumption: string | null;
  items: MealItemDraft[];
  chipSelection: QuickChipSelection;
  rememberedGroups: string[];
  /** Rounded total kcal at snapshot time, for the restore button label. */
  totalCalories: number;
}

export interface ReviewSnapshotInput {
  mealTitle: string;
  mealType: MealType;
  aiConfidence: Confidence | null;
  aiCategory: MealCategory;
  aiAssumption: string | null;
  items: readonly MealItemDraft[];
  chipSelection: QuickChipSelection;
  rememberedGroups: readonly string[];
  totalCalories: number;
}

export function createReviewSnapshot(
  input: ReviewSnapshotInput
): ReviewSnapshot {
  return {
    mealTitle: input.mealTitle,
    mealType: input.mealType,
    aiConfidence: input.aiConfidence,
    aiCategory: input.aiCategory,
    aiAssumption: input.aiAssumption,
    // Deep copies: later edits to the live draft must not mutate the
    // snapshot (items are edited in place via row onChange objects).
    items: input.items.map((item) => ({ ...item })),
    chipSelection: Object.fromEntries(
      Object.entries(input.chipSelection).map(([groupId, chipIds]) => [
        groupId,
        [...chipIds],
      ])
    ),
    rememberedGroups: [...input.rememberedGroups],
    totalCalories: Math.round(input.totalCalories),
  };
}
