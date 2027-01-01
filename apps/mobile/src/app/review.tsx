import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react-native';
import {
  applyQuickChipDelta,
  computeMealTotals,
  labelBasisAmount,
  labelPackageAmount,
  computeQuickChipDelta,
  computeScaledItemValues,
  defaultQuickChipSelection,
  getQuickChipGroups,
  toggleQuickChip,
  type FoodAnalysisResponse,
  type MealCategory,
  type MealItemDraft,
  type MealSourceType,
  type MealType,
  type QuickChipSelection,
} from '@calos/shared';
import { AiConsentModal } from '../components/AiConsentModal';
import { AiScanningOverlay } from '../components/AiScanningOverlay';
import { AmbientGlassBackdrop } from '../components/AmbientGlassBackdrop';
import { BentoEntrance } from '../components/BentoEntrance';
import { FoodItemRow } from '../components/FoodItemRow';
import { LabelPortionSlider } from '../components/LabelPortionSlider';
import { GlassCard } from '../components/GlassCard';
import { LiquidGlassSurface } from '../components/LiquidGlassSurface';
import { MealDateTimePicker } from '../components/MealDateTimePicker';
import { RollingNumber } from '../components/RollingNumber';
import { SlidingSegmentedControl } from '../components/SlidingSegmentedControl';
import { StatusBanner, type StatusBannerKind } from '../components/StatusBanner';
import { generateUuidV4 } from '../db/client';
import { createMeal } from '../db/repositories/mealsRepo';
import {
  ApiClientError,
  analyzeRefine,
  extractQuotaErrorScope,
} from '../services/api-client';
import {
  getProviderDisplayName,
  isAnyQuotaExhausted,
} from '../services/ai-consent';
import {
  InFlightRequestGuard,
  MAX_MANUAL_NOTE_LENGTH,
} from '../services/capture-manual';
import {
  applyChipDeltaToItems,
  initialQuickChipSelection,
  loadQuickChipPrefs,
  saveQuickChipPreference,
  type QuickChipPrefs,
} from '../services/quick-chips';
import {
  buildLabelItemDraft,
  defaultLabelPortionValue,
  labelPortionDisplay,
  labelPortionMode,
  labelSliderConfig,
  labelSliderSnapPoints,
  snapLabelPortionValue,
} from '../services/label-portion';
import {
  hapticMedium,
  hapticSelection,
  hapticSuccess,
} from '../services/haptics';
import {
  cleanupTempImage,
  resolveThumbnailUri,
  saveMealThumbnail,
} from '../services/image-service';
import {
  applyPickerConfirm,
  formatTime12Hour,
  isFutureMealDateTime,
  pickerMaximumDate,
  pickerValueFromState,
  type MealPickerMode,
} from '../services/meal-datetime-picker';
import {
  createReviewSnapshot,
  type ReviewSnapshot,
} from '../services/review-snapshot';
import { useAppStore } from '../store/useAppStore';
import { useReviewDraftStore } from '../store/useReviewDraftStore';
import { useToastStore } from '../store/useToastStore';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING, tabularNums } from '../theme/tokens';

const MEAL_TYPES: readonly MealType[] = [
  'breakfast',
  'lunch',
  'dinner',
  'snack',
];

function isValidCalendarDateKey(dateKey: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) {
    return false;
  }
  const y = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10);
  const d = Number.parseInt(match[3], 10);
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function isValidTimeHHmm(timeHHmm: string): boolean {
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeHHmm.trim());
  if (!match) {
    return false;
  }
  const h = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

function extractTimeHHmm(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
  return `${String(parsed.getHours()).padStart(2, '0')}:${String(parsed.getMinutes()).padStart(2, '0')}`;
}

function combineDateKeyAndTime(dateKey: string, timeHHmm: string): string {
  const dateParts = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(timeHHmm.trim());
  const now = new Date();

  const year = dateParts.length === 3 && Number.isFinite(dateParts[0]) ? dateParts[0] : now.getFullYear();
  const month = dateParts.length === 3 && Number.isFinite(dateParts[1]) ? dateParts[1] - 1 : now.getMonth();
  const day = dateParts.length === 3 && Number.isFinite(dateParts[2]) ? dateParts[2] : now.getDate();

  let hours = now.getHours();
  let minutes = now.getMinutes();
  if (timeMatch) {
    const h = Number.parseInt(timeMatch[1], 10);
    const m = Number.parseInt(timeMatch[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      hours = h;
      minutes = m;
    }
  }

  const combined = new Date(year, month, day, hours, minutes, 0, 0);
  return Number.isNaN(combined.getTime()) ? now.toISOString() : combined.toISOString();
}

function mapSourceBadgeKey(sourceType: MealSourceType): string {
  switch (sourceType) {
    case 'photo_label':
      return 'review.labelBadge';
    case 'photo_food':
      return 'review.photoFoodBadge';
    case 'text_ai':
      return 'review.textAiBadge';
    case 'favorite_clone':
      return 'review.cloneBadge';
    case 'frequent_clone':
      return 'review.frequentCloneBadge';
    case 'manual':
      return 'review.manualBadge';
  }
}

function mapApiErrorToBannerKind(error: ApiClientError): StatusBannerKind {
  switch (error.code) {
    case 'OFFLINE':
      return 'offline';
    case 'TIMEOUT':
      return 'timeout';
    case 'QUOTA_EXCEEDED':
      return extractQuotaErrorScope(error) === 'global'
        ? 'global_quota_exceeded'
        : 'quota_exceeded';
    case 'CONSENT_MISMATCH':
      return 'consent_mismatch';
    case 'RATE_LIMITED':
      return 'rate_limited';
    case 'PAYLOAD_TOO_LARGE':
      return 'payload_too_large';
    default:
      return 'server_error';
  }
}

export default function ReviewScreen() {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const router = useRouter();

  const db = useAppStore((s) => s.db);
  const profile = useAppStore((s) => s.profile);
  const deviceId = useAppStore((s) => s.deviceId);
  const apiBaseUrl = useAppStore((s) => s.apiBaseUrl);
  const aiPrivacyConfig = useAppStore((s) => s.aiPrivacyConfig);
  const hasValidAiConsent = useAppStore((s) => s.hasValidAiConsent);
  const isAiAvailableForCurrentBackend = useAppStore(
    (s) => s.isAiAvailableForCurrentBackend
  );
  const grantAiConsent = useAppStore((s) => s.grantAiConsent);
  const revokeAiConsent = useAppStore((s) => s.revokeAiConsent);
  const deviceQuotaExhaustedResetAt = useAppStore(
    (s) => s.deviceQuotaExhaustedResetAt
  );
  const globalQuotaExhaustedResetAt = useAppStore(
    (s) => s.globalQuotaExhaustedResetAt
  );
  const markDeviceQuotaExhausted = useAppStore(
    (s) => s.markDeviceQuotaExhausted
  );
  const markGlobalQuotaExhausted = useAppStore(
    (s) => s.markGlobalQuotaExhausted
  );
  const setSelectedDateKey = useAppStore((s) => s.setSelectedDateKey);
  const bumpDataVersion = useAppStore((s) => s.bumpDataVersion);
  const showToast = useToastStore((s) => s.showToast);

  const draft = useReviewDraftStore();
  const isLabelDraft =
    Boolean(draft.label) || draft.sourceType === 'photo_label';

  const [mealTitle, setMealTitle] = useState(draft.mealTitle);
  const [mealType, setMealType] = useState<MealType>(draft.mealType);
  const [dateKey, setDateKey] = useState(draft.dateKey);
  const [timeText, setTimeText] = useState(() => extractTimeHHmm(draft.eatenAt));
  const [userNote, setUserNote] = useState(draft.userNote ?? '');
  const [items, setItems] = useState<MealItemDraft[]>(draft.items);
  const [aiConfidence, setAiConfidence] = useState(draft.aiConfidence);
  const [aiCategory, setAiCategory] = useState<MealCategory>(draft.aiCategory);
  const [aiAssumption, setAiAssumption] = useState<string | null>(
    draft.aiAssumption
  );
  const [chipSelection, setChipSelection] = useState<QuickChipSelection>(() =>
    defaultQuickChipSelection(draft.aiCategory, null)
  );
  const [chipPrefs, setChipPrefs] = useState<QuickChipPrefs>({});
  const [labelPortionValue, setLabelPortionValue] = useState<number>(() =>
    draft.label ? defaultLabelPortionValue(draft.label) : 1
  );
  const [rememberedGroups, setRememberedGroups] = useState<string[]>([]);
  const chipTouchedRef = useRef(false);

  const [refineInstruction, setRefineInstruction] = useState('');
  const [refineSheetOpen, setRefineSheetOpen] = useState(false);
  const [isRefining, setIsRefining] = useState(false);
  const [consentModalVisible, setConsentModalVisible] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);
  const [discardModalVisible, setDiscardModalVisible] = useState(false);
  const [noteOpen, setNoteOpen] = useState(
    () => (draft.userNote ?? '').trim().length > 0
  );
  const [noteExpanded, setNoteExpanded] = useState(false);
  const [expandedItemIndex, setExpandedItemIndex] = useState<number | null>(
    () =>
      draft.sourceType === 'manual' &&
      draft.items.length === 1 &&
      draft.items[0]?.baseCalories === 0
        ? 0
        : null
  );
  const refineGuardRef = useRef(new InFlightRequestGuard());
  const quotaExhausted = isAnyQuotaExhausted(
    deviceQuotaExhaustedResetAt,
    globalQuotaExhaustedResetAt
  );
  // Pre-refine snapshot for one-tap restore (UX Quick Wins #2).
  // Memory only; any manual edit invalidates it.
  const [refineSnapshot, setRefineSnapshot] =
    useState<ReviewSnapshot | null>(null);
  const invalidateSnapshot = useCallback(() => {
    refineGuardRef.current.cancel();
    setConsentSubmitting(false);
    setIsRefining(false);
    setRefineSnapshot((prev) => (prev ? null : prev));
  }, []);
  const [isSaving, setIsSaving] = useState(false);
  const saveLockRef = useRef(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<{
    kind: StatusBannerKind;
    detail?: string | null;
  } | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [pickerMode, setPickerMode] = useState<MealPickerMode | null>(null);
  const savedOrDiscardedRef = useRef(false);

  const locale = profile?.locale ?? 'zh-TW';
  const unitSystem = profile?.unitSystem ?? 'metric';

  useFocusEffect(
    useCallback(() => {
      return () => {
        refineGuardRef.current.cancel();
        setConsentSubmitting(false);
        setIsRefining(false);
        setRefineSheetOpen(false);
        setConsentModalVisible(false);
      };
    }, [])
  );

  // Cleanup temp photo & draft on iOS swipe-back unmount if not saved/discarded
  useEffect(() => {
    return () => {
      refineGuardRef.current.cancel();
      if (!savedOrDiscardedRef.current) {
        const state = useReviewDraftStore.getState();
        void cleanupTempImage(state.tempPhotoUri);
        state.clearDraft();
      }
    };
  }, []);

  useEffect(() => {
    if (!hasValidAiConsent) {
      refineGuardRef.current.cancel();
      setConsentSubmitting(false);
      setIsRefining(false);
    }
  }, [hasValidAiConsent, apiBaseUrl]);

  // Sync local state if draft changes externally
  useEffect(() => {
    setMealTitle(draft.mealTitle);
    setMealType(draft.mealType);
    setDateKey(draft.dateKey);
    setTimeText(extractTimeHHmm(draft.eatenAt));
    setUserNote(draft.userNote ?? '');
    setNoteOpen((draft.userNote ?? '').trim().length > 0);
    setItems(draft.items);
    setExpandedItemIndex(
      draft.sourceType === 'manual' &&
        draft.items.length === 1 &&
        draft.items[0]?.baseCalories === 0
        ? 0
        : null
    );
    setAiConfidence(draft.aiConfidence);
    setAiCategory(draft.aiCategory);
    setAiAssumption(draft.aiAssumption);
    if (draft.label) {
      setLabelPortionValue(defaultLabelPortionValue(draft.label));
    }
    chipTouchedRef.current = false;
    setRefineSnapshot(null);
    setChipSelection(defaultQuickChipSelection(draft.aiCategory, null));
    setRememberedGroups([]);
    setPreviewFailed(false);
  }, [
    draft.mealTitle,
    draft.mealType,
    draft.dateKey,
    draft.eatenAt,
    draft.userNote,
    draft.items,
    draft.aiConfidence,
    draft.aiCategory,
    draft.aiAssumption,
    draft.label,
  ]);

  // Load remembered Quick Chip preferences once per draft/category.
  useEffect(() => {
    if (!db || getQuickChipGroups(aiCategory).length === 0) {
      return;
    }
    let cancelled = false;
    void loadQuickChipPrefs(db).then((prefs) => {
      if (cancelled) {
        return;
      }
      setChipPrefs(prefs);
      if (!chipTouchedRef.current) {
        const initial = initialQuickChipSelection(aiCategory, prefs);
        setChipSelection(initial.selection);
        setRememberedGroups(initial.rememberedGroups);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [db, aiCategory]);

  const previewUri = useMemo(() => {
    if (draft.tempPhotoUri) {
      return draft.tempPhotoUri;
    }
    return resolveThumbnailUri(draft.existingPhotoRelativeUri);
  }, [draft.tempPhotoUri, draft.existingPhotoRelativeUri]);

  const baseTotals = useMemo(() => computeMealTotals(items), [items]);
  const chipDelta = useMemo(
    () =>
      computeQuickChipDelta(aiCategory, chipSelection, {
        calories: baseTotals.totalCalories,
        proteinG: baseTotals.totalProteinG,
        carbsG: baseTotals.totalCarbsG,
        fatG: baseTotals.totalFatG,
      }),
    [aiCategory, chipSelection, baseTotals]
  );
  const totals = useMemo(() => {
    const adjusted = applyQuickChipDelta(
      {
        calories: baseTotals.totalCalories,
        proteinG: baseTotals.totalProteinG,
        carbsG: baseTotals.totalCarbsG,
        fatG: baseTotals.totalFatG,
      },
      chipDelta
    );
    return {
      totalCalories: adjusted.calories,
      totalProteinG: adjusted.proteinG,
      totalCarbsG: adjusted.carbsG,
      totalFatG: adjusted.fatG,
      totalSugarG: baseTotals.totalSugarG,
      totalSodiumMg: baseTotals.totalSodiumMg,
    };
  }, [baseTotals, chipDelta]);

  const handleChipPress = useCallback(
    (groupId: string, chipId: string) => {
      invalidateSnapshot();
      hapticSelection();
      chipTouchedRef.current = true;
      setChipSelection((prev) => {
        const next = toggleQuickChip(aiCategory, prev, groupId, chipId);
        if (db) {
          void saveQuickChipPreference(db, aiCategory, next).catch(
            () => undefined
          );
          setChipPrefs((prefs) => ({ ...prefs, [aiCategory]: next }));
        }
        return next;
      });
    },
    [aiCategory, db, invalidateSnapshot]
  );
  const handleLabelPortionChange = useCallback(
    (rawValue: number) => {
      if (!draft.label) {
        return;
      }
      invalidateSnapshot();
      const value = snapLabelPortionValue(draft.label, rawValue);
      setLabelPortionValue(value);
      const built = buildLabelItemDraft(draft.label, value, locale);
      if (!built) {
        return;
      }
      setItems((prev) => {
        const existing = prev[0];
        const nextItem = existing
          ? { ...built, id: existing.id, name: existing.name }
          : built;
        return [nextItem, ...prev.slice(1)];
      });
    },
    [draft.label, locale, invalidateSnapshot]
  );

  const targetTotalCalories = Math.round(totals.totalCalories);

  const confirmDiscard = useCallback(async () => {
    refineGuardRef.current.cancel();
    setConsentSubmitting(false);
    setIsRefining(false);
    setConsentModalVisible(false);
    setDiscardModalVisible(false);
    savedOrDiscardedRef.current = true;
    await cleanupTempImage(draft.tempPhotoUri);
    draft.clearDraft();
    if (typeof router.canGoBack === 'function' ? router.canGoBack() : true) {
      router.back();
    } else {
      router.replace('/(tabs)' as never);
    }
  }, [draft, router]);

  const handleDiscard = useCallback(() => {
    hapticSelection();
    setDiscardModalVisible(true);
  }, []);

  const handleUpdateItem = useCallback(
    (index: number, updated: MealItemDraft) => {
      invalidateSnapshot();
      setItems((prev) => prev.map((it, i) => (i === index ? updated : it)));
      setValidationError(null);
    },
    [invalidateSnapshot]
  );

  const handleDeleteItem = useCallback(
    (index: number) => {
      invalidateSnapshot();
      setItems((prev) => prev.filter((_, i) => i !== index));
    },
    [invalidateSnapshot]
  );

  const handleAddItem = useCallback(() => {
    invalidateSnapshot();
    setValidationError(null);
    setExpandedItemIndex(items.length);
    setItems((prev) => [
      ...prev,
      {
        name: locale === 'zh-TW' ? '自訂食物' : 'Custom Food',
        portionLabel: locale === 'zh-TW' ? '1 份' : '1 serving',
        estimatedGrams: 100,
        quantityMultiplier: 1,
        baseCalories: 100,
        baseProteinG: 5,
        baseCarbsG: 15,
        baseFatG: 2,
        sortOrder: prev.length,
      },
    ]);
  }, [locale, invalidateSnapshot, items.length]);

  const executeRefine = useCallback(
    async (existingPendingSeq?: number) => {
      const latest = useAppStore.getState();
      if (
        isLabelDraft ||
        !latest.deviceId ||
        isRefining ||
        isAnyQuotaExhausted(
          latest.deviceQuotaExhaustedResetAt,
          latest.globalQuotaExhaustedResetAt
        ) ||
        !latest.hasValidAiConsent
      ) {
        return;
      }
      const instruction = refineInstruction.trim();
      if (!instruction) {
        return;
      }

      const started = refineGuardRef.current.begin(existingPendingSeq);
      if (!started) {
        return;
      }
      const { seq, signal } = started;
      setBannerError(null);
      setIsRefining(true);

      // Capture the pre-refine version; only kept if refine succeeds.
      const snapshot = createReviewSnapshot({
        mealTitle,
        mealType,
        aiConfidence,
        aiCategory,
        aiAssumption,
        items,
        chipSelection,
        rememberedGroups,
        totalCalories: totals.totalCalories,
      });

      try {
        const currentAnalysisSourceKind =
          draft.sourceType === 'photo_label' ||
          draft.sourceType === 'photo_food' ||
          draft.sourceType === 'text_ai'
            ? draft.sourceType
            : 'text_ai';

        const currentMealPayload: FoodAnalysisResponse = {
          resultType: 'food',
          status: 'ok',
          sourceKind: currentAnalysisSourceKind,
          mealTitle:
            mealTitle.trim() ||
            (locale === 'zh-TW' ? '我的餐點' : 'My Meal'),
          suggestedMealType: mealType,
          confidence: aiConfidence ?? 'medium',
          category: aiCategory,
          assumption: aiAssumption ?? undefined,
          items: applyChipDeltaToItems(items, chipDelta).map((item) => {
            const scaled = computeScaledItemValues(item);
            return {
              name: item.name.trim() || 'Food',
              portionLabel:
                item.portionLabel.trim() ||
                (locale === 'zh-TW' ? '1 份' : '1 serving'),
              estimatedGrams: scaled.estimatedGrams ?? 100,
              calories: scaled.calories,
              proteinG: scaled.proteinG,
              carbsG: scaled.carbsG,
              fatG: scaled.fatG,
              sugarG: scaled.sugarG,
              sodiumMg: scaled.sodiumMg,
            };
          }),
          totalCalories: totals.totalCalories,
          totalProteinG: totals.totalProteinG,
          totalCarbsG: totals.totalCarbsG,
          totalFatG: totals.totalFatG,
          totalSugarG: totals.totalSugarG,
          totalSodiumMg: totals.totalSodiumMg,
        };

        const liveBeforeFetch = useAppStore.getState();
        if (
          !refineGuardRef.current.isCurrent(seq) ||
          !liveBeforeFetch.hasValidAiConsent
        ) {
          return;
        }

        const refined = await analyzeRefine(
          {
            apiBaseUrl: liveBeforeFetch.apiBaseUrl,
            deviceId: liveBeforeFetch.deviceId!,
            aiConsentGranted: liveBeforeFetch.hasValidAiConsent,
            aiProviderRouteId: liveBeforeFetch.aiPrivacyConfig.providerRouteId,
            aiDisclosureVersion:
              liveBeforeFetch.aiPrivacyConfig.disclosureVersion,
            signal,
          },
          {
            currentMeal: currentMealPayload,
            instruction,
            imageBase64: draft.aiImageBase64 ?? undefined,
            mimeType: draft.aiImageBase64
              ? (draft.aiImageMimeType ?? 'image/jpeg')
              : undefined,
            locale,
          }
        );

        if (
          !refineGuardRef.current.isCurrent(seq) ||
          !useAppStore.getState().hasValidAiConsent
        ) {
          return;
        }

        if (refined.status === 'not_food' || refined.status === 'unclear') {
          setBannerError({
            kind: refined.status,
            detail: refined.notes ?? null,
          });
          return;
        }

        setMealTitle(refined.mealTitle);
        setMealType(refined.suggestedMealType);
        setAiConfidence(refined.confidence);
        setAiCategory(refined.category);
        setAiAssumption(refined.assumption ?? null);
        chipTouchedRef.current = true;
        setChipSelection(defaultQuickChipSelection(refined.category, null));
        setRememberedGroups([]);
        setItems(
          refined.items.map((it, idx) => ({
            name: it.name,
            portionLabel: it.portionLabel,
            estimatedGrams: it.estimatedGrams,
            quantityMultiplier: 1,
            baseCalories: it.calories,
            baseProteinG: it.proteinG,
            baseCarbsG: it.carbsG,
            baseFatG: it.fatG,
            baseSugarG: it.sugarG,
            baseSodiumMg: it.sodiumMg,
            sortOrder: idx,
          }))
        );
        setRefineInstruction('');
        setRefineSnapshot(snapshot);
        setRefineSheetOpen(false);
        hapticSuccess();
        showToast({
          message: t('review.refinedToast'),
          tone: 'success',
          durationMs: 2000,
        });
      } catch (error) {
        if (!refineGuardRef.current.isCurrent(seq)) {
          return;
        }
        if (error instanceof ApiClientError) {
          if (error.code === 'CONSENT_REQUIRED') {
            setRefineSheetOpen(false);
            setConsentModalVisible(true);
            return;
          }
          if (error.code === 'CONSENT_MISMATCH') {
            void revokeAiConsent();
            setBannerError({ kind: 'consent_mismatch', detail: null });
            return;
          }
          if (error.code === 'QUOTA_EXCEEDED') {
            if (extractQuotaErrorScope(error) === 'global') {
              markGlobalQuotaExhausted(error.resetAt);
            } else {
              markDeviceQuotaExhausted(error.resetAt);
            }
          }
          const detail = error.resetAt
            ? t('settings.quotaResetAt', { resetAt: error.resetAt })
            : null;
          setBannerError({
            kind: mapApiErrorToBannerKind(error),
            detail,
          });
        } else {
          setBannerError({ kind: 'server_error' });
        }
      } finally {
        if (refineGuardRef.current.isCurrent(seq)) {
          refineGuardRef.current.finish(seq);
          setIsRefining(false);
        }
      }
    },
    [
      isRefining,
      isLabelDraft,
      refineInstruction,
      draft.sourceType,
      draft.aiImageBase64,
      draft.aiImageMimeType,
      mealTitle,
      mealType,
      aiConfidence,
      aiCategory,
      aiAssumption,
      chipDelta,
      chipSelection,
      rememberedGroups,
      items,
      totals,
      locale,
      revokeAiConsent,
      markDeviceQuotaExhausted,
      markGlobalQuotaExhausted,
      showToast,
      t,
    ]
  );

  const handleRefine = useCallback(() => {
    if (isLabelDraft || !deviceId || isRefining || quotaExhausted) {
      return;
    }
    if (refineInstruction.trim().length === 0) {
      return;
    }
    if (!hasValidAiConsent) {
      setRefineSheetOpen(false);
      setConsentModalVisible(true);
      return;
    }
    void executeRefine();
  }, [
    isLabelDraft,
    deviceId,
    isRefining,
    quotaExhausted,
    refineInstruction,
    hasValidAiConsent,
    executeRefine,
  ]);

  const handleConsentAgree = useCallback(async () => {
    if (refineGuardRef.current.isConsentWriteInFlight()) {
      return;
    }
    setConsentSubmitting(true);
    let grantFailedWhileActive = false;
    try {
      const approved = await refineGuardRef.current.runConsentThenAction({
        grantConsent: async (opts) => {
          const ok = await grantAiConsent(opts);
          if (!ok && !opts?.signal?.aborted) {
            grantFailedWhileActive = true;
          }
          return ok;
        },
        isStillAllowed: () => {
          const latest = useAppStore.getState();
          return (
            latest.hasValidAiConsent &&
            !isAnyQuotaExhausted(
              latest.deviceQuotaExhaustedResetAt,
              latest.globalQuotaExhaustedResetAt
            )
          );
        },
        onApproved: async (pendingSeq) => {
          setConsentModalVisible(false);
          await executeRefine(pendingSeq);
        },
      });
      if (!approved && grantFailedWhileActive) {
        setConsentModalVisible(false);
        showToast({
          message: t('errors.generic'),
          tone: 'warning',
          durationMs: 2800,
        });
      }
    } finally {
      setConsentSubmitting(false);
    }
  }, [grantAiConsent, executeRefine, showToast, t]);

  const handleConsentDismiss = useCallback(() => {
    refineGuardRef.current.cancel();
    setConsentSubmitting(false);
    setConsentModalVisible(false);
  }, []);

  const providerDisplayName = getProviderDisplayName(aiPrivacyConfig, locale);

  const handleRestoreSnapshot = useCallback(() => {
    if (!refineSnapshot) {
      return;
    }
    setMealTitle(refineSnapshot.mealTitle);
    setMealType(refineSnapshot.mealType);
    setAiConfidence(refineSnapshot.aiConfidence);
    setAiCategory(refineSnapshot.aiCategory);
    setAiAssumption(refineSnapshot.aiAssumption);
    setItems(refineSnapshot.items.map((item) => ({ ...item })));
    // Restored chips are the user's previous choice; do not let the
    // preference loader re-apply remembered chips on category change.
    chipTouchedRef.current = true;
    setChipSelection(
      Object.fromEntries(
        Object.entries(refineSnapshot.chipSelection).map(
          ([groupId, chipIds]) => [groupId, [...chipIds]]
        )
      )
    );
    setRememberedGroups([...refineSnapshot.rememberedGroups]);
    setRefineSnapshot(null);
    setValidationError(null);
    hapticSuccess();
    showToast({
      message: t('review.restoredToast'),
      tone: 'success',
      durationMs: 2000,
    });
  }, [refineSnapshot, showToast, t]);

  const handleSaveMeal = useCallback(async () => {
    if (!db || isSaving || saveLockRef.current) {
      return;
    }

    if (items.length === 0) {
      setValidationError(t('review.emptyItemsError'));
      return;
    }

    const sanitizedItems = applyChipDeltaToItems(items, chipDelta).map(
      (item, idx) => ({
      ...item,
        name: item.name.trim(),
        portionLabel: item.portionLabel.trim(),
        sortOrder: idx,
      })
    );

    if (sanitizedItems.some((item) => item.name.length === 0)) {
      setValidationError(t('review.emptyItemNameError'));
      return;
    }

    if (sanitizedItems.some((item) => item.portionLabel.length === 0)) {
      setValidationError(t('review.emptyPortionError'));
      return;
    }

    const trimmedDateKey = dateKey.trim();
    const trimmedTime = timeText.trim();
    if (!isValidCalendarDateKey(trimmedDateKey) || !isValidTimeHHmm(trimmedTime)) {
      setValidationError(t('review.invalidDateTimeError'));
      return;
    }

    if (isFutureMealDateTime({ dateKey: trimmedDateKey, timeText: trimmedTime })) {
      setValidationError(t('review.futureDateTimeError'));
      return;
    }

    const validDateKey = trimmedDateKey;
    const eatenAt = combineDateKeyAndTime(validDateKey, trimmedTime);
    const finalTitle =
      mealTitle.trim() ||
      sanitizedItems[0]?.name ||
      (locale === 'zh-TW' ? '餐點紀錄' : 'Meal');

    saveLockRef.current = true;
    refineGuardRef.current.cancel();
    setConsentSubmitting(false);
    setConsentModalVisible(false);
    setIsSaving(true);
    setValidationError(null);

    try {
      const mealId = generateUuidV4();
      let photoLocalUri: string | null = null;

      if (draft.tempPhotoUri) {
        photoLocalUri = await saveMealThumbnail(draft.tempPhotoUri, mealId);
      } else if (draft.existingPhotoRelativeUri) {
        const existingResolved = resolveThumbnailUri(
          draft.existingPhotoRelativeUri
        );
        if (existingResolved) {
          try {
            photoLocalUri = await saveMealThumbnail(existingResolved, mealId);
          } catch {
            photoLocalUri = null;
          }
        }
      }

      await createMeal(db, {
        id: mealId,
        dateKey: validDateKey,
        eatenAt,
        mealType,
        sourceType: draft.sourceType,
        title: finalTitle,
        userNote: userNote.trim() || null,
        photoLocalUri,
        aiConfidence,
        isFavorite: false,
        items: sanitizedItems,
      });

      setSelectedDateKey(validDateKey);
      bumpDataVersion();

      savedOrDiscardedRef.current = true;
      await cleanupTempImage(draft.tempPhotoUri);
      draft.clearDraft();

      hapticSuccess();
      showToast({
        message: t('review.savedToast'),
        tone: 'success',
        durationMs: 2200,
      });

      router.replace('/(tabs)' as never);
    } catch {
      setValidationError(t('errors.generic'));
    } finally {
      saveLockRef.current = false;
      setIsSaving(false);
    }
  }, [
    db,
    isSaving,
    items,
    chipDelta,
    dateKey,
    timeText,
    mealTitle,
    locale,
    draft,
    mealType,
    userNote,
    aiConfidence,
    setSelectedDateKey,
    bumpDataVersion,
    showToast,
    router,
    t,
  ]);

  const confidenceBadge = useMemo(() => {
    if (aiConfidence !== 'low') {
      return null;
    }
    return {
      label: t('review.confidenceLow'),
      bg: colors.statusWarningSoft,
      fg: colors.statusWarning,
    };
  }, [aiConfidence, colors, t]);

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <AmbientGlassBackdrop />
      <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.header}>
            <Pressable
              onPress={handleDiscard}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t('common.back')}
              style={({ pressed }) => ({
                transform: [{ scale: pressed ? 0.92 : 1 }],
              })}
            >
              <LiquidGlassSurface
                interactive
                radius={RADII.pill}
                fallbackBg={colors.lgOrbBg}
                fallbackBorder={colors.glassBorder}
                contentStyle={styles.headerBackPill}
              >
                <ArrowLeft size={18} color={colors.textPrimary} />
              </LiquidGlassSurface>
            </Pressable>
            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
              {t('review.title')}
            </Text>
            {!isLabelDraft ? (
              <Pressable
                onPress={() => {
                  hapticSelection();
                  setRefineSheetOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel={t('review.refineBtn')}
                style={({ pressed }) => ({
                  transform: [{ scale: pressed ? 0.95 : 1 }],
                })}
              >
                <LiquidGlassSurface
                  interactive
                  radius={RADII.pill}
                  fallbackBg={colors.brandPrimarySoft}
                  fallbackBorder={colors.brandPrimary}
                  contentStyle={styles.headerRefinePill}
                >
                  <Text
                    style={[
                      styles.headerRefineText,
                      { color: colors.brandPrimary },
                    ]}
                  >
                    {t('review.refineBtn')}
                  </Text>
                </LiquidGlassSurface>
              </Pressable>
            ) : (
              <View style={styles.headerSpacer} />
            )}
          </View>

          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {bannerError && !refineSheetOpen && (
              <StatusBanner
                kind={bannerError.kind}
                detail={bannerError.detail}
                canRetry={
                  !isLabelDraft &&
                  !quotaExhausted &&
                  hasValidAiConsent &&
                  !isRefining &&
                  refineInstruction.trim().length > 0
                }
                onRetry={
                  !isLabelDraft &&
                  !quotaExhausted &&
                  hasValidAiConsent &&
                  !isRefining &&
                  refineInstruction.trim().length > 0
                    ? () => setRefineSheetOpen(true)
                    : undefined
                }
                onDismiss={() => setBannerError(null)}
              />
            )}

            <BentoEntrance index={0}>
              <GlassCard
                variant="solid"
                radius={20}
                contentStyle={styles.summaryCard}
              >
                {previewUri && !previewFailed && (
                  <View
                    style={[
                      styles.photoCard,
                      { backgroundColor: colors.bgSubtle },
                    ]}
                  >
                    <Image
                      source={{ uri: previewUri }}
                      style={styles.photoImage}
                      resizeMode="cover"
                      onError={() => setPreviewFailed(true)}
                    />
                  </View>
                )}

                <View style={styles.summaryTitleRow}>
                  <TextInput
                    value={mealTitle}
                    onChangeText={(text) => {
                      invalidateSnapshot();
                      setMealTitle(text);
                    }}
                    placeholder={t('review.mealTitleLabel')}
                    placeholderTextColor={colors.textSecondary}
                    style={[
                      styles.summaryTitleInput,
                      { color: colors.textPrimary },
                    ]}
                  />
                  <View
                    style={[
                      styles.sourcePill,
                      { backgroundColor: colors.bgSubtle },
                    ]}
                  >
                    <Text
                      style={[
                        styles.sourcePillText,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t(mapSourceBadgeKey(draft.sourceType))}
                    </Text>
                  </View>
                </View>

                {confidenceBadge && (
                  <View
                    style={[
                      styles.confidenceBanner,
                      { backgroundColor: confidenceBadge.bg },
                    ]}
                  >
                    <Text
                      style={[
                        styles.confidenceText,
                        { color: confidenceBadge.fg },
                      ]}
                    >
                      {confidenceBadge.label}
                    </Text>
                  </View>
                )}

                <View
                  style={[
                    styles.summaryDivider,
                    { backgroundColor: colors.borderSubtle },
                  ]}
                />

                <View style={styles.summaryKcalRow}>
                  <View style={styles.summaryKcalLeft}>
                    <RollingNumber
                      value={targetTotalCalories}
                      durationMs={180}
                      style={[
                        styles.summaryKcalVal,
                        { color: colors.textPrimary },
                      ]}
                    />
                    <Text
                      style={[
                        styles.summaryKcalUnit,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t('common.kcal')}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.summaryMacrosInline,
                      tabularNums(),
                      { color: colors.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {t('common.proteinShort')} {totals.totalProteinG}g ·{' '}
                    {t('common.carbsShort')} {totals.totalCarbsG}g ·{' '}
                    {t('common.fatShort')} {totals.totalFatG}g
                  </Text>
                </View>

                {(totals.totalSugarG !== null ||
                  totals.totalSodiumMg !== null) && (
                  <Text
                    style={[
                      styles.summaryExtraLine,
                      tabularNums(),
                      { color: colors.textSecondary },
                    ]}
                  >
                    {[
                      totals.totalSugarG !== null
                        ? `${t('common.sugar')} ${totals.totalSugarG}g`
                        : null,
                      totals.totalSodiumMg !== null
                        ? `${t('common.sodium')} ${totals.totalSodiumMg}mg`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                )}

                {draft.label ? (
                  <Text
                    style={[
                      styles.assumptionText,
                      { color: colors.brandPrimary },
                    ]}
                  >
                    {t('review.label.convertedNote')}
                  </Text>
                ) : aiAssumption ? (
                  <Text
                    style={[
                      styles.assumptionText,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {aiAssumption}
                  </Text>
                ) : null}

                <SlidingSegmentedControl
                  variant="segmented"
                  value={mealType}
                  options={MEAL_TYPES.map((mt) => ({
                    value: mt,
                    label: t(`today.${mt}`),
                  }))}
                  onChange={(mt) => {
                    invalidateSnapshot();
                    hapticSelection();
                    setMealType(mt);
                  }}
                />

                <View style={styles.dateTimeGrid}>
                  <Pressable
                    onPress={() => {
                      hapticSelection();
                      setPickerMode('date');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('mealDetail.pickDate')}
                    style={({ pressed }) => [
                      styles.dtPill,
                      {
                        backgroundColor: colors.bgSubtle,
                        borderColor: colors.borderSubtle,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Calendar size={15} color={colors.brandPrimary} />
                    <View style={styles.dtTextCol}>
                      <Text
                        style={[
                          styles.dtLabel,
                          { color: colors.textSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {t('review.dateLabel')}
                      </Text>
                      <Text
                        style={[
                          styles.dtValue,
                          tabularNums(),
                          { color: colors.textPrimary },
                        ]}
                        numberOfLines={1}
                      >
                        {dateKey}
                      </Text>
                    </View>
                    <ChevronRight size={14} color={colors.textSecondary} />
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      hapticSelection();
                      setPickerMode('time');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('mealDetail.pickTime')}
                    style={({ pressed }) => [
                      styles.dtPill,
                      {
                        backgroundColor: colors.bgSubtle,
                        borderColor: colors.borderSubtle,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Clock size={15} color={colors.brandPrimary} />
                    <View style={styles.dtTextCol}>
                      <Text
                        style={[
                          styles.dtLabel,
                          { color: colors.textSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {t('review.timeLabel')}
                      </Text>
                      <Text
                        style={[
                          styles.dtValue,
                          tabularNums(),
                          { color: colors.textPrimary },
                        ]}
                        numberOfLines={1}
                      >
                        {formatTime12Hour(timeText, locale)}
                      </Text>
                    </View>
                    <ChevronRight size={14} color={colors.textSecondary} />
                  </Pressable>
                </View>
              </GlassCard>
            </BentoEntrance>

            {refineSnapshot && (
              <Pressable
                onPress={handleRestoreSnapshot}
                accessibilityRole="button"
                accessibilityLabel={t('review.restorePrevious', {
                  kcal: refineSnapshot.totalCalories,
                })}
                style={({ pressed }) => [
                  styles.restoreBtn,
                  {
                    backgroundColor: colors.brandPrimarySoft,
                    borderColor: colors.brandPrimary,
                    opacity: pressed ? 0.85 : 1,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}
              >
                <RotateCcw size={14} color={colors.brandPrimary} />
                <Text
                  style={[
                    styles.restoreBtnText,
                    tabularNums(),
                    { color: colors.brandPrimary },
                  ]}
                >
                  {t('review.restorePrevious', {
                    kcal: refineSnapshot.totalCalories,
                  })}
                </Text>
              </Pressable>
            )}

            {draft.label && draft.label.status === 'ok' && (
              <BentoEntrance index={1}>
                <GlassCard variant="solid" radius={18} contentStyle={styles.card}>
                  <Text
                    style={[styles.label, { color: colors.textSecondary }]}
                  >
                    {t('review.label.title')}
                  </Text>
                  <Text
                    style={[
                      styles.labelBasisText,
                      { color: colors.textPrimary },
                    ]}
                  >
                    {draft.label.basis === 'per_100g'
                      ? t('review.label.basisPer100g')
                      : draft.label.basis === 'per_100ml'
                        ? t('review.label.basisPer100ml')
                        : labelBasisAmount(draft.label)
                          ? t('review.label.basisPerServing', {
                              amount: `${labelBasisAmount(draft.label)!.amount}${labelBasisAmount(draft.label)!.unit}`,
                            })
                          : t('review.label.basisPerServingNoSize')}
                    {labelPackageAmount(draft.label)
                      ? ` · ${t('review.label.netContent', {
                          amount: `${labelPackageAmount(draft.label)!.amount}${labelPackageAmount(draft.label)!.unit}`,
                        })}`
                      : ''}
                  </Text>
                  <Text
                    style={[styles.label, { color: colors.textSecondary }]}
                  >
                    {t('review.label.portionTitle')}
                  </Text>
                  {(() => {
                    const display = labelPortionDisplay(
                      draft.label,
                      labelPortionValue,
                      locale
                    );
                    return (
                      <View style={styles.labelPortionDisplayRow}>
                        <Text
                          style={[
                            styles.labelPortionPercent,
                            tabularNums(),
                            { color: colors.brandPrimary },
                          ]}
                        >
                          {display.percent}%
                        </Text>
                        <View>
                          <Text
                            style={[
                              styles.labelPortionAmount,
                              tabularNums(),
                              { color: colors.textPrimary },
                            ]}
                          >
                            {display.amountText}
                          </Text>
                          <Text
                            style={[
                              styles.labelPortionKcal,
                              tabularNums(),
                              { color: colors.textSecondary },
                            ]}
                          >
                            {Math.round(totals.totalCalories)} kcal ·{' '}
                            {t('common.protein')} {totals.totalProteinG}g ·{' '}
                            {t('common.carbs')} {totals.totalCarbsG}g ·{' '}
                            {t('common.fat')} {totals.totalFatG}g
                          </Text>
                        </View>
                      </View>
                    );
                  })()}
                  <LabelPortionSlider
                    value={labelPortionValue}
                    min={labelSliderConfig(draft.label).min}
                    max={labelSliderConfig(draft.label).max}
                    step={labelSliderConfig(draft.label).step}
                    onChange={handleLabelPortionChange}
                    accessibilityLabel={t('review.label.portionTitle')}
                    snapPoints={labelSliderSnapPoints(draft.label)}
                  />
                  <Text
                    style={[
                      styles.quickChipsHint,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {labelPortionMode(draft.label) === 'package'
                      ? t('review.label.sliderHint')
                      : t('review.label.noNetContentHint')}
                  </Text>
                </GlassCard>
              </BentoEntrance>
            )}

            {getQuickChipGroups(aiCategory).length > 0 && (
              <BentoEntrance index={1}>
                <GlassCard variant="solid" radius={18} contentStyle={styles.card}>
                  <Text
                    style={[styles.label, { color: colors.textSecondary }]}
                  >
                    {t('review.quickChips.title')}
                  </Text>
                  {getQuickChipGroups(aiCategory).map((group) => (
                    <View key={group.id} style={styles.quickChipGroup}>
                      <Text
                        style={[
                          styles.quickChipGroupLabel,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {t(`review.quickChips.groups.${group.id}`)}
                        {rememberedGroups.includes(group.id)
                          ? ` · ${t('review.quickChips.remembered')}`
                          : ''}
                      </Text>
                      <View style={styles.quickChipsRow}>
                        {group.chips.map((chip) => {
                          const active = (
                            chipSelection[group.id] ?? [group.baselineChipId]
                          ).includes(chip.id);
                          return (
                            <Pressable
                              key={chip.id}
                              onPress={() => handleChipPress(group.id, chip.id)}
                              accessibilityRole="button"
                              accessibilityState={{ selected: active }}
                              style={({ pressed }) => [
                                styles.quickChip,
                                {
                                  backgroundColor: active
                                    ? colors.brandPrimarySoft
                                    : colors.bgSubtle,
                                  borderColor: active
                                    ? colors.brandPrimary
                                    : colors.borderSubtle,
                                  transform: [{ scale: pressed ? 0.95 : 1 }],
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.quickChipText,
                                  {
                                    color: active
                                      ? colors.brandPrimary
                                      : colors.textSecondary,
                                    fontWeight: active ? '600' : '500',
                                  },
                                ]}
                              >
                                {t(`review.quickChips.chips.${chip.id}`)}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ))}
                  <Text
                    style={[
                      styles.quickChipsHint,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t('review.quickChips.hint')}
                  </Text>
                </GlassCard>
              </BentoEntrance>
            )}

            <View style={styles.noteWrap}>
              {noteOpen ? (
                <View style={styles.noteOpenBlock}>
                  {(userNote.length > 100 || userNote.includes('\n')) && (
                    <Pressable
                      onPress={() => {
                        hapticSelection();
                        setNoteExpanded((prev) => !prev);
                      }}
                      accessibilityRole="button"
                      style={styles.noteToggleRow}
                    >
                      <Text
                        style={[
                          styles.noteToggleText,
                          { color: colors.brandPrimary },
                        ]}
                      >
                        {noteExpanded
                          ? t('review.noteCollapse')
                          : t('review.noteExpand')}
                      </Text>
                    </Pressable>
                  )}
                  <TextInput
                    value={userNote}
                    onChangeText={(text) => {
                      invalidateSnapshot();
                      setUserNote(text);
                    }}
                    placeholder={t('review.notePlaceholder')}
                    placeholderTextColor={colors.textSecondary}
                    multiline
                    maxLength={MAX_MANUAL_NOTE_LENGTH}
                    textAlignVertical="top"
                    style={[
                      styles.noteTextArea,
                      noteExpanded && styles.noteTextAreaExpanded,
                      {
                        backgroundColor: colors.bgSurface,
                        color: colors.textPrimary,
                        borderColor: colors.borderSubtle,
                      },
                    ]}
                  />
                </View>
              ) : (
                <Pressable
                  onPress={() => {
                    hapticSelection();
                    setNoteOpen(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('review.noteLabel')}
                  style={({ pressed }) => [
                    styles.noteAddPill,
                    {
                      backgroundColor: colors.bgSurface,
                      borderColor: colors.borderSubtle,
                      transform: [{ scale: pressed ? 0.96 : 1 }],
                    },
                  ]}
                >
                  <Plus size={14} color={colors.textSecondary} />
                  <Text
                    style={[
                      styles.noteAddPillText,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t('review.noteLabel')}
                  </Text>
                </Pressable>
              )}
            </View>

            <View style={styles.itemsHeader}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
                {t('review.itemsTitle')}
              </Text>
            </View>

            {isRefining && (
              <AiScanningOverlay
                mode="text"
                compact
                stageLabel={t('review.refining')}
              />
            )}

            <View style={styles.itemsList}>
              {items.map((item, index) => (
                <BentoEntrance
                  key={`${index}-${item.id ?? 'draft'}`}
                  index={2 + index}
                >
                  <GlassCard variant="solid" radius={16}>
                    <FoodItemRow
                      item={item}
                      unitSystem={unitSystem}
                      variant="compact"
                      expanded={expandedItemIndex === index}
                      onToggleExpand={() =>
                        setExpandedItemIndex((prev) =>
                          prev === index ? null : index
                        )
                      }
                      onChange={(updated) => handleUpdateItem(index, updated)}
                      onDelete={() => handleDeleteItem(index)}
                      canDelete={items.length > 1}
                    />
                  </GlassCard>
                </BentoEntrance>
              ))}
            </View>

            <Pressable
              onPress={() => {
                hapticSelection();
                handleAddItem();
              }}
              accessibilityRole="button"
              accessibilityLabel={t('review.addItem')}
              style={({ pressed }) => [
                styles.addItemDashedBtn,
                {
                  borderColor: colors.glassBorder,
                  transform: [{ scale: pressed ? 0.98 : 1 }],
                },
              ]}
            >
              <Plus size={15} color={colors.textSecondary} />
              <Text
                style={[styles.addItemDashedText, { color: colors.textSecondary }]}
              >
                {t('review.addItem')}
              </Text>
            </Pressable>
          </ScrollView>

          <LiquidGlassSurface
            radius={RADII.pill}
            fallbackBg={colors.glassSurfaceStrong}
            fallbackBorder={colors.glassBorder}
            style={styles.floatingFooterWrap}
            contentStyle={styles.stickyFooter}
          >
            {validationError && (
              <Text style={[styles.errorText, { color: colors.statusOver }]}>
                {validationError}
              </Text>
            )}

            <Pressable
              onPress={() => {
                hapticMedium();
                void handleSaveMeal();
              }}
              disabled={isSaving}
              style={({ pressed }) => [
                styles.saveBtnWrap,
                {
                  backgroundColor: colors.ctaBg,
                  opacity: pressed || isSaving ? 0.88 : 1,
                  transform: [{ scale: pressed && !isSaving ? 0.97 : 1 }],
                },
              ]}
            >
              <View style={styles.saveBtn}>
                {isSaving ? (
                  <ActivityIndicator size="small" color={colors.ctaInk} />
                ) : (
                  <Check size={17} color={colors.ctaInk} />
                )}
                <Text
                  style={[
                    styles.saveBtnText,
                    tabularNums(),
                    { color: colors.ctaInk },
                  ]}
                >
                  {isSaving
                    ? t('review.saving')
                    : `${t('review.saveMeal')} · ${targetTotalCalories.toLocaleString()} ${t('common.kcal')}`}
                </Text>
              </View>
            </Pressable>
          </LiquidGlassSurface>
        </KeyboardAvoidingView>

        {!isLabelDraft && (
          <Modal
            visible={refineSheetOpen}
            transparent
            animationType="slide"
            onRequestClose={() => setRefineSheetOpen(false)}
          >
            <KeyboardAvoidingView
              style={styles.modalRoot}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <Pressable
                style={styles.modalBackdrop}
                onPress={() => setRefineSheetOpen(false)}
              />
              <View style={styles.sheetContainer}>
                <GlassCard
                  variant="glass"
                  strong
                  radius={26}
                  contentStyle={styles.sheetCard}
                >
                  <View
                    style={[
                      styles.sheetHandle,
                      { backgroundColor: colors.borderSubtle },
                    ]}
                  />
                  <View style={styles.sheetHeaderRow}>
                    <View style={styles.sheetTitleCol}>
                      <Text
                        style={[
                          styles.sheetTitle,
                          { color: colors.textPrimary },
                        ]}
                      >
                        {t('review.refineBtn')}
                      </Text>
                      <Text
                        style={[
                          styles.sheetSubtitle,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {t('review.refineSheetSubtitle')}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('common.cancel')}
                      onPress={() => setRefineSheetOpen(false)}
                      style={[
                        styles.sheetCloseBtn,
                        {
                          backgroundColor: colors.glassInner,
                          borderColor: colors.glassBorder,
                        },
                      ]}
                    >
                      <X size={16} color={colors.textSecondary} />
                    </Pressable>
                  </View>

                  <View
                    style={[
                      styles.refineNoticeBox,
                      { backgroundColor: colors.statusWarningSoft },
                    ]}
                  >
                    <Text
                      style={[
                        styles.refineDisclosureText,
                        { color: colors.statusWarning },
                      ]}
                    >
                      {draft.aiImageBase64
                        ? t('review.refinePhotoAttachNotice')
                        : t('review.refineTextOnlyNotice')}
                    </Text>
                  </View>

                  {bannerError && (
                    <StatusBanner
                      kind={bannerError.kind}
                      detail={bannerError.detail}
                      canRetry={
                        !quotaExhausted &&
                        hasValidAiConsent &&
                        !isRefining &&
                        refineInstruction.trim().length > 0
                      }
                      onRetry={
                        !quotaExhausted &&
                        hasValidAiConsent &&
                        !isRefining &&
                        refineInstruction.trim().length > 0
                          ? () => void executeRefine()
                          : undefined
                      }
                      onDismiss={() => setBannerError(null)}
                    />
                  )}

                  <TextInput
                    value={refineInstruction}
                    onChangeText={setRefineInstruction}
                    placeholder={t('review.refinePlaceholder')}
                    placeholderTextColor={colors.textSecondary}
                    editable={!isRefining && !quotaExhausted}
                    multiline
                    style={[
                      styles.refineSheetInput,
                      {
                        backgroundColor: colors.bgSurface,
                        color: colors.textPrimary,
                        borderColor: colors.borderSubtle,
                      },
                    ]}
                  />

                  <Pressable
                    onPress={() => {
                      hapticMedium();
                      handleRefine();
                    }}
                    disabled={
                      isRefining ||
                      quotaExhausted ||
                      refineInstruction.trim().length === 0
                    }
                    accessibilityRole="button"
                    accessibilityLabel={t('review.refineSubmitBtn')}
                    style={({ pressed }) => [
                      styles.saveBtnWrap,
                      {
                        backgroundColor: colors.ctaBg,
                        opacity:
                          isRefining ||
                          quotaExhausted ||
                          refineInstruction.trim().length === 0
                            ? 0.45
                            : pressed
                              ? 0.88
                              : 1,
                        transform: [{ scale: pressed && !isRefining ? 0.97 : 1 }],
                      },
                    ]}
                  >
                    <View style={styles.saveBtn}>
                      {isRefining ? (
                        <ActivityIndicator size="small" color={colors.ctaInk} />
                      ) : (
                        <Text
                          style={[
                            styles.saveBtnText,
                            { color: colors.ctaInk },
                          ]}
                        >
                          {t('review.refineSubmitBtn')}
                        </Text>
                      )}
                    </View>
                  </Pressable>

                  {refineSnapshot && (
                    <Pressable
                      onPress={() => {
                        setRefineSheetOpen(false);
                        handleRestoreSnapshot();
                      }}
                      accessibilityRole="button"
                      style={[
                        styles.restoreSheetBtn,
                        {
                          backgroundColor: colors.bgSubtle,
                        },
                      ]}
                    >
                      <RotateCcw size={14} color={colors.textPrimary} />
                      <Text
                        style={[
                          styles.restoreSheetBtnText,
                          tabularNums(),
                          { color: colors.textPrimary },
                        ]}
                      >
                        {t('review.restorePrevious', {
                          kcal: refineSnapshot.totalCalories,
                        })}
                      </Text>
                    </Pressable>
                  )}
                </GlassCard>
              </View>
            </KeyboardAvoidingView>
          </Modal>
        )}

        {pickerMode && (
          <MealDateTimePicker
            mode={pickerMode}
            value={pickerValueFromState({ dateKey, timeText })}
            maximumDate={pickerMaximumDate(pickerMode, { dateKey, timeText })}
            locale={locale}
            title={t(
              pickerMode === 'date'
                ? 'mealDetail.pickDate'
                : 'mealDetail.pickTime',
            )}
            confirmLabel={t('common.confirm')}
            cancelLabel={t('common.cancel')}
            onCancel={() => setPickerMode(null)}
            onConfirm={(selected) => {
              const next = applyPickerConfirm(pickerMode, selected, {
                dateKey,
                timeText,
              });
              setPickerMode(null);
              if (next) {
                invalidateSnapshot();
                hapticSelection();
                setValidationError(null);
                setDateKey(next.dateKey);
                setTimeText(next.timeText);
              }
            }}
          />
        )}
      </SafeAreaView>

      <Modal
        visible={discardModalVisible}
        transparent
        animationType="fade"
        presentationStyle="overFullScreen"
        statusBarTranslucent
        onRequestClose={() => setDiscardModalVisible(false)}
      >
        <View style={styles.discardBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            tabIndex={-1}
            accessible={false}
            onPress={() => setDiscardModalVisible(false)}
          />
          <View style={styles.discardCardWrap}>
            <View
              style={[
                styles.discardCard,
                {
                  backgroundColor: colors.bgSurface,
                  borderColor: colors.glassBorder,
                },
              ]}
            >
              <Text style={[styles.discardTitle, { color: colors.textPrimary }]}>
                {t('review.discardTitle')}
              </Text>
              <Text
                style={[styles.discardBody, { color: colors.textSecondary }]}
              >
                {t('review.discardBody')}
              </Text>
              <View style={styles.discardActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('review.discardConfirm')}
                  onPress={() => void confirmDiscard()}
                  style={({ pressed }) => [
                    styles.discardConfirmBtn,
                    {
                      backgroundColor: colors.statusOverSoft,
                      transform: [{ scale: pressed ? 0.97 : 1 }],
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.discardConfirmText,
                      { color: colors.statusOver },
                    ]}
                  >
                    {t('review.discardConfirm')}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('common.cancel')}
                  onPress={() => setDiscardModalVisible(false)}
                  style={({ pressed }) => [
                    styles.discardCancelBtn,
                    {
                      backgroundColor: colors.bgSubtle,
                      transform: [{ scale: pressed ? 0.97 : 1 }],
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.discardCancelText,
                      { color: colors.textPrimary },
                    ]}
                  >
                    {t('common.cancel')}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      <AiConsentModal
        visible={consentModalVisible}
        providerName={providerDisplayName}
        providerRouteId={aiPrivacyConfig.providerRouteId}
        isVerifiedConfig={isAiAvailableForCurrentBackend}
        isSubmitting={consentSubmitting}
        onAgree={handleConsentAgree}
        onManual={handleConsentDismiss}
        onDismiss={handleConsentDismiss}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  discardBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.42)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
  },
  discardCardWrap: {
    width: '100%',
    maxWidth: 340,
  },
  discardCard: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  discardTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  discardBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  discardActions: {
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  discardConfirmBtn: {
    borderRadius: RADII.md,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardConfirmText: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  discardCancelBtn: {
    borderRadius: RADII.md,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardCancelText: {
    fontSize: 14,
    fontWeight: '600',
  },
  root: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: SPACING.xs,
    paddingBottom: SPACING.sm,
  },
  headerBackPill: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  headerRefinePill: {
    minHeight: 34,
    paddingHorizontal: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerRefineText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  headerSpacer: {
    width: 40,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 14,
    paddingBottom: 18,
  },
  summaryCard: {
    padding: 16,
    gap: 12,
  },
  photoCard: {
    height: 148,
    borderRadius: 14,
    overflow: 'hidden',
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  summaryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  summaryTitleInput: {
    flex: 1,
    minWidth: 120,
    fontSize: 19,
    fontWeight: '600',
    letterSpacing: -0.3,
    paddingVertical: 2,
  },
  sourcePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    flexShrink: 0,
  },
  sourcePillText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  confidenceBanner: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  confidenceText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  summaryDivider: {
    height: StyleSheet.hairlineWidth,
  },
  summaryKcalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  summaryKcalLeft: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  summaryKcalVal: {
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.9,
    lineHeight: 34,
  },
  summaryKcalUnit: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  summaryMacrosInline: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  summaryExtraLine: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: -4,
  },
  dateTimeGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  dtPill: {
    flex: 1,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    minWidth: 0,
  },
  dtTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  dtLabel: {
    fontSize: 11,
    fontWeight: '500',
  },
  dtValue: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  restoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  restoreBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  card: {
    padding: 15,
    gap: 8,
  },
  label: {
    fontSize: 12,
    fontWeight: '500',
  },
  noteWrap: {
    alignItems: 'flex-start',
  },
  noteAddPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  noteAddPillText: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  noteOpenBlock: {
    width: '100%',
    gap: 6,
  },
  noteToggleRow: {
    alignSelf: 'flex-end',
  },
  noteToggleText: {
    fontSize: 12,
    fontWeight: '600',
  },
  noteTextArea: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontWeight: '400',
    fontSize: 14,
    lineHeight: 20,
    minHeight: 68,
    maxHeight: 120,
  },
  noteTextAreaExpanded: {
    minHeight: 160,
    maxHeight: 320,
  },
  itemsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  itemsList: {
    gap: 8,
  },
  addItemDashedBtn: {
    width: '100%',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  addItemDashedText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 13,
    fontWeight: '500',
    paddingHorizontal: 6,
  },
  floatingFooterWrap: {
    marginHorizontal: 14,
    marginBottom: 8,
  },
  stickyFooter: {
    padding: 6,
    gap: 6,
  },
  saveBtnWrap: {
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  saveBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 18,
    borderRadius: RADII.pill,
  },
  saveBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(8, 16, 28, 0.42)',
  },
  sheetContainer: {
    paddingHorizontal: 10,
    paddingBottom: Platform.OS === 'ios' ? 24 : 12,
    maxHeight: '82%',
  },
  sheetCard: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 18,
    gap: 12,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: RADII.pill,
    alignSelf: 'center',
    marginBottom: 4,
    opacity: 0.7,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  sheetTitleCol: {
    flex: 1,
    gap: 2,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  sheetSubtitle: {
    fontSize: 12,
    lineHeight: 17,
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refineNoticeBox: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  refineDisclosureText: {
    fontSize: 12,
    lineHeight: 17,
  },
  refineSheetInput: {
    minHeight: 72,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  restoreSheetBtn: {
    minHeight: 42,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  restoreSheetBtnText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  labelBasisText: {
    fontSize: 14,
    fontWeight: '700',
  },
  labelPortionDisplayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    marginTop: SPACING.sm,
    marginBottom: SPACING.xs,
  },
  labelPortionPercent: {
    fontSize: 34,
    fontWeight: '800',
    minWidth: 96,
  },
  labelPortionAmount: {
    fontSize: 17,
    fontWeight: '700',
  },
  labelPortionKcal: {
    fontSize: 12.5,
    marginTop: 2,
  },
  assumptionText: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  quickChipGroup: {
    marginTop: SPACING.sm,
  },
  quickChipGroupLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  quickChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  quickChip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    borderWidth: 1.5,
  },
  quickChipText: {
    fontSize: 13.5,
  },
  quickChipsHint: {
    fontSize: 11.5,
    marginTop: SPACING.sm,
  },
});
