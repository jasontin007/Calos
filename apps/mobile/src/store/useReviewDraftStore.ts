import { create } from 'zustand';
import type {
  Confidence,
  ImageMimeType,
  MealCategory,
  MealItemDraft,
  MealSourceType,
  MealType,
} from '@calos/shared';
import { getLocalDateKey } from './useAppStore';

export interface ReviewDraftData {
  mealTitle: string;
  mealType: MealType;
  dateKey: string;
  eatenAt: string;
  sourceType: MealSourceType;
  aiConfidence: Confidence | null;
  aiCategory: MealCategory;
  aiAssumption: string | null;
  userNote: string | null;
  tempPhotoUri: string | null;
  aiImageBase64: string | null;
  aiImageMimeType: ImageMimeType | null;
  existingPhotoRelativeUri: string | null;
  items: MealItemDraft[];
}

export type ReviewDraftInput = Omit<
  ReviewDraftData,
  'existingPhotoRelativeUri' | 'aiCategory' | 'aiAssumption'
> & {
  existingPhotoRelativeUri?: string | null;
  aiCategory?: MealCategory;
  aiAssumption?: string | null;
};

export interface ReviewDraftState extends ReviewDraftData {
  hasDraft: boolean;
  setDraft: (draft: ReviewDraftInput) => void;
  clearDraft: () => void;
}

export function suggestMealTypeForDate(date: Date = new Date()): MealType {
  const hour = date.getHours();
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 17 && hour < 22) return 'dinner';
  return 'snack';
}

export function buildEatenAtIso(dateKey: string, referenceDate: Date = new Date()): string {
  const parts = dateKey.split('-').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return referenceDate.toISOString();
  }
  const [year, month, day] = parts;
  const local = new Date(
    year,
    month - 1,
    day,
    referenceDate.getHours(),
    referenceDate.getMinutes(),
    referenceDate.getSeconds(),
    0
  );
  if (Number.isNaN(local.getTime())) {
    return referenceDate.toISOString();
  }
  return local.toISOString();
}

function createInitialDraft(): ReviewDraftData {
  const now = new Date();
  const dateKey = getLocalDateKey(now);
  return {
    mealTitle: '',
    mealType: suggestMealTypeForDate(now),
    dateKey,
    eatenAt: now.toISOString(),
    sourceType: 'manual',
    aiConfidence: null,
    aiCategory: 'other',
    aiAssumption: null,
    userNote: null,
    tempPhotoUri: null,
    aiImageBase64: null,
    aiImageMimeType: null,
    existingPhotoRelativeUri: null,
    items: [],
  };
}

export const useReviewDraftStore = create<ReviewDraftState>((set) => ({
  ...createInitialDraft(),
  hasDraft: false,

  setDraft: (draft) => {
    set({
      ...draft,
      aiCategory: draft.aiCategory ?? 'other',
      aiAssumption: draft.aiAssumption ?? null,
      existingPhotoRelativeUri: draft.existingPhotoRelativeUri ?? null,
      hasDraft: true,
    });
  },

  clearDraft: () => {
    set({
      ...createInitialDraft(),
      hasDraft: false,
    });
  },
}));
