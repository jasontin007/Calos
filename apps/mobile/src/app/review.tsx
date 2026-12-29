import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Calendar,
  Check,
  Clock,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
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
import { MealDateTimePicker } from '../components/MealDateTimePicker';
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
  const reducedMotion = useReducedMotion();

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
  const [isRefining, setIsRefining] = useState(false);
  const [consentModalVisible, setConsentModalVisible] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);
  const [noteExpanded, setNoteExpanded] = useState(false);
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
    setItems(draft.items);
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
  const [displayCalories, setDisplayCalories] = useState(targetTotalCalories);
  const displayCaloriesRef = useRef(targetTotalCalories);

  useEffect(() => {
    if (reducedMotion) {
      displayCaloriesRef.current = targetTotalCalories;
      setDisplayCalories(targetTotalCalories);
      return;
    }

    const startVal = displayCaloriesRef.current;
    if (startVal === targetTotalCalories) {
      return;
    }

    const startTime = Date.now();
    const durationMs = 380;
    let rafId = 0;

    const tick = () => {
      const elapsed = Date.now() - startTime;
      const tNorm = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - tNorm, 3);
      const nextVal = Math.round(
        startVal + (targetTotalCalories - startVal) * eased
      );
      displayCaloriesRef.current = nextVal;
      setDisplayCalories(nextVal);
      if (tNorm < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        displayCaloriesRef.current = targetTotalCalories;
        setDisplayCalories(targetTotalCalories);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [targetTotalCalories, reducedMotion]);

  const handleDiscard = useCallback(() => {
    hapticSelection();
    Alert.alert(t('review.discardTitle'), t('review.discardBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('review.discardConfirm'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            refineGuardRef.current.cancel();
            setConsentSubmitting(false);
            setIsRefining(false);
            setConsentModalVisible(false);
            savedOrDiscardedRef.current = true;
            await cleanupTempImage(draft.tempPhotoUri);
            draft.clearDraft();
            router.back();
          })();
        },
      },
    ]);
  }, [draft, router, t]);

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
  }, [locale, invalidateSnapshot]);

  const executeRefine = useCallback(
    async (existingPendingSeq?: number) => {
      const latest = useAppStore.getState();
      if (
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
    if (!deviceId || isRefining || quotaExhausted) {
      return;
    }
    if (refineInstruction.trim().length === 0) {
      return;
    }
    if (!hasValidAiConsent) {
      setConsentModalVisible(true);
      return;
    }
    void executeRefine();
  }, [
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
    if (!aiConfidence) {
      return null;
    }
    switch (aiConfidence) {
      case 'high':
        return {
          label: t('review.confidenceHigh'),
          bg: colors.brandPrimarySoft,
          fg: colors.brandPrimary,
        };
      case 'medium':
        return {
          label: t('review.confidenceMedium'),
          bg: colors.bgSubtle,
          fg: colors.textSecondary,
        };
      case 'low':
        return {
          label: t('review.confidenceLow'),
          bg: colors.statusWarningSoft,
          fg: colors.statusWarning,
        };
    }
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
              <GlassCard
                strong
                blurOnAndroid
                radius={RADII.pill}
                contentStyle={styles.headerBackPill}
              >
                <ArrowLeft size={20} color={colors.textPrimary} />
              </GlassCard>
            </Pressable>
            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
              {t('review.title')}
            </Text>
            <View style={styles.headerSpacer} />
          </View>

          {/* Sticky summary (UX Quick Wins #2): always visible above
              the scroll area, values update live with chips / portion
              / edits. Shown in label mode too (no AI refine there). */}
          <View
            style={[
              styles.stickySummary,
              {
                backgroundColor: colors.glassSurfaceStrong,
                borderColor: colors.glassBorder,
              },
            ]}
          >
            <View style={styles.stickySummaryTopRow}>
              <Text
                numberOfLines={1}
                style={[
                  styles.stickySummaryTitle,
                  { color: colors.textPrimary },
                ]}
              >
                {mealTitle.trim() ||
                  items[0]?.name ||
                  t('review.mealTitleLabel')}
              </Text>
              <View
                style={[
                  styles.stickyCategoryPill,
                  { backgroundColor: colors.brandPrimarySoft },
                ]}
              >
                <Text
                  style={[
                    styles.stickyCategoryText,
                    { color: colors.brandPrimary },
                  ]}
                >
                  {t(`review.categories.${aiCategory}`)}
                </Text>
              </View>
            </View>
            <View style={styles.stickySummaryBottomRow}>
              <View style={styles.stickyKcalRow}>
                <Text
                  style={[
                    styles.stickyKcalVal,
                    tabularNums(),
                    { color: colors.brandPrimary },
                  ]}
                >
                  {displayCalories}
                </Text>
                <Text
                  style={[
                    styles.stickyKcalUnit,
                    { color: colors.textSecondary },
                  ]}
                >
                  {t('common.kcal')}
                </Text>
              </View>
              <Text
                style={[
                  styles.stickyMacros,
                  tabularNums(),
                  { color: colors.textSecondary },
                ]}
                numberOfLines={1}
              >
                {t('common.protein')}{' '}
                <Text style={{ color: colors.macroProtein }}>
                  {totals.totalProteinG}g
                </Text>
                {'  '}
                {t('common.carbs')}{' '}
                <Text style={{ color: colors.macroCarbs }}>
                  {totals.totalCarbsG}g
                </Text>
                {'  '}
                {t('common.fat')}{' '}
                <Text style={{ color: colors.macroFat }}>
                  {totals.totalFatG}g
                </Text>
              </Text>
            </View>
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
          </View>

          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <BentoEntrance index={0}>
              <View style={styles.topSectionGap}>
                {previewUri && !previewFailed && (
                  <View
                    style={[
                      styles.photoCard,
                      {
                        backgroundColor: colors.glassSurface,
                        borderColor: colors.glassBorder,
                      },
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

                <View style={styles.badgesRow}>
                  <GlassCard radius={RADII.pill} contentStyle={styles.badgePill}>
                    <Text
                      style={[styles.badgeText, { color: colors.textSecondary }]}
                    >
                      {t(mapSourceBadgeKey(draft.sourceType))}
                    </Text>
                  </GlassCard>

                  {confidenceBadge && (
                    <View
                      style={[
                        styles.confidenceBadge,
                        {
                          backgroundColor: confidenceBadge.bg,
                          borderColor:
                            aiConfidence === 'high'
                              ? colors.brandPrimary
                              : colors.glassBorder,
                        },
                      ]}
                    >
                      {aiConfidence === 'high' && (
                        <Sparkles size={12} color={confidenceBadge.fg} />
                      )}
                      <Text
                        style={[
                          styles.badgeText,
                          { color: confidenceBadge.fg },
                        ]}
                      >
                        {confidenceBadge.label}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </BentoEntrance>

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

            <BentoEntrance index={1}>
              <GlassCard
                variant="hero"
                radius={RADII.xxl}
                contentStyle={styles.heroTotalsCard}
              >
                <View style={styles.heroKcalRow}>
                  <Text
                    style={[
                      styles.heroKcalVal,
                      tabularNums(),
                      { color: colors.brandPrimary },
                    ]}
                  >
                    {displayCalories}
                  </Text>
                  <Text
                    style={[styles.heroKcalUnit, { color: colors.textSecondary }]}
                  >
                    {t('common.kcal')}
                  </Text>
                </View>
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

                <View style={styles.macroTilesRow}>
                  <View
                    style={[
                      styles.macroTile,
                      {
                        backgroundColor: colors.glassInner,
                        borderColor: colors.glassBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.macroTileLbl, { color: colors.textSecondary }]}
                    >
                      {t('common.protein')}
                    </Text>
                    <Text
                      style={[
                        styles.macroTileVal,
                        tabularNums(),
                        { color: colors.macroProtein },
                      ]}
                    >
                      {totals.totalProteinG}g
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.macroTile,
                      {
                        backgroundColor: colors.glassInner,
                        borderColor: colors.glassBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.macroTileLbl, { color: colors.textSecondary }]}
                    >
                      {t('common.carbs')}
                    </Text>
                    <Text
                      style={[
                        styles.macroTileVal,
                        tabularNums(),
                        { color: colors.macroCarbs },
                      ]}
                    >
                      {totals.totalCarbsG}g
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.macroTile,
                      {
                        backgroundColor: colors.glassInner,
                        borderColor: colors.glassBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.macroTileLbl, { color: colors.textSecondary }]}
                    >
                      {t('common.fat')}
                    </Text>
                    <Text
                      style={[
                        styles.macroTileVal,
                        tabularNums(),
                        { color: colors.macroFat },
                      ]}
                    >
                      {totals.totalFatG}g
                    </Text>
                  </View>
                </View>

                {(totals.totalSugarG !== null ||
                  totals.totalSodiumMg !== null) && (
                  <View style={styles.macroTilesRow}>
                    {totals.totalSugarG !== null && (
                      <View
                        style={[
                          styles.macroTile,
                          {
                            backgroundColor: colors.glassInner,
                            borderColor: colors.glassBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.macroTileLbl,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {t('common.sugar')}
                        </Text>
                        <Text
                          style={[
                            styles.macroTileVal,
                            tabularNums(),
                            { color: colors.textPrimary },
                          ]}
                        >
                          {totals.totalSugarG}g
                        </Text>
                      </View>
                    )}
                    {totals.totalSodiumMg !== null && (
                      <View
                        style={[
                          styles.macroTile,
                          {
                            backgroundColor: colors.glassInner,
                            borderColor: colors.glassBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.macroTileLbl,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {t('common.sodium')}
                        </Text>
                        <Text
                          style={[
                            styles.macroTileVal,
                            tabularNums(),
                            { color: colors.textPrimary },
                          ]}
                        >
                          {totals.totalSodiumMg}mg
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </GlassCard>
            </BentoEntrance>

            {draft.label && draft.label.status === 'ok' && (
              <BentoEntrance index={2}>
                <GlassCard radius={RADII.xl} contentStyle={styles.card}>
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
              <BentoEntrance index={2}>
                <GlassCard radius={RADII.xl} contentStyle={styles.card}>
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
                                    : colors.glassInner,
                                  borderColor: active
                                    ? colors.brandPrimary
                                    : colors.glassBorder,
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
                                    fontWeight: active ? '700' : '400',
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

            <BentoEntrance index={3}>
              <GlassCard radius={RADII.xl} contentStyle={styles.card}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>
                  {t('review.mealTitleLabel')}
                </Text>
                <TextInput
                  value={mealTitle}
                  onChangeText={(text) => {
                    invalidateSnapshot();
                    setMealTitle(text);
                  }}
                  placeholder={t('review.mealTitleLabel')}
                  placeholderTextColor={colors.textSecondary}
                  style={[
                    styles.titleInput,
                    {
                      backgroundColor: colors.glassInner,
                      color: colors.textPrimary,
                      borderColor: colors.glassBorder,
                    },
                  ]}
                />

                <View style={styles.dateTimeGrid}>
                  <View style={styles.dateTimeCol}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>
                      {t('review.dateLabel')}
                    </Text>
                    <View
                      style={[
                        styles.stepperBox,
                        {
                          backgroundColor: colors.glassInner,
                          borderColor: colors.glassBorder,
                        },
                      ]}
                    >
                      <Calendar size={14} color={colors.brandPrimary} />
                      <Pressable
                        onPress={() => {
                          hapticSelection();
                          setPickerMode('date');
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={t('mealDetail.pickDate')}
                        style={styles.dateInput}
                      >
                        <Text
                          style={[
                            styles.dateTimeValue,
                            tabularNums(),
                            { color: colors.textPrimary },
                          ]}
                        >
                          {dateKey}
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.dateTimeCol}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>
                      {t('review.timeLabel')}
                    </Text>
                    <View
                      style={[
                        styles.stepperBox,
                        {
                          backgroundColor: colors.glassInner,
                          borderColor: colors.glassBorder,
                        },
                      ]}
                    >
                      <Clock size={14} color={colors.brandPrimary} />
                      <Pressable
                        onPress={() => {
                          hapticSelection();
                          setPickerMode('time');
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={t('mealDetail.pickTime')}
                        style={styles.timeInput}
                      >
                        <Text
                          style={[
                            styles.dateTimeValue,
                            tabularNums(),
                            { color: colors.textPrimary },
                          ]}
                        >
                          {formatTime12Hour(timeText, locale)}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                </View>

                <Text style={[styles.label, { color: colors.textSecondary }]}>
                  {t('review.mealTypeLabel')}
                </Text>
                <View style={styles.mealTypesRow}>
                  {MEAL_TYPES.map((mt) => {
                    const active = mealType === mt;
                    return (
                      <Pressable
                        key={mt}
                        onPress={() => {
                          invalidateSnapshot();
                          hapticSelection();
                          setMealType(mt);
                        }}
                        style={({ pressed }) => [
                          styles.mealTypeChip,
                          {
                            backgroundColor: active
                              ? colors.brandPrimary
                              : colors.glassInner,
                            borderColor: active
                              ? colors.brandPrimary
                              : colors.glassBorder,
                            transform: [{ scale: pressed ? 0.95 : 1 }],
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.mealTypeText,
                            {
                              color: active
                                ? colors.textInverse
                                : colors.textSecondary,
                            },
                          ]}
                        >
                          {t(`today.${mt}`)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.noteHeaderRow}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>
                    {t('review.noteLabel')}
                  </Text>
                  {(userNote.length > 100 || userNote.includes('\n')) && (
                    <Pressable
                      onPress={() => {
                        hapticSelection();
                        setNoteExpanded((prev) => !prev);
                      }}
                      accessibilityRole="button"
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
                </View>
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
                    styles.titleInput,
                    styles.noteTextArea,
                    noteExpanded && styles.noteTextAreaExpanded,
                    {
                      backgroundColor: colors.glassInner,
                      color: colors.textPrimary,
                      borderColor: colors.glassBorder,
                    },
                  ]}
                />
              </GlassCard>
            </BentoEntrance>

            <View style={styles.itemsHeader}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
                {t('review.itemsTitle')}
              </Text>
              <Pressable
                onPress={() => {
                  hapticSelection();
                  handleAddItem();
                }}
                style={({ pressed }) => [
                  styles.addItemBtn,
                  {
                    backgroundColor: colors.brandPrimarySoft,
                    borderColor: colors.brandPrimary,
                    transform: [{ scale: pressed ? 0.95 : 1 }],
                  },
                ]}
              >
                <Plus size={14} color={colors.brandPrimary} />
                <Text
                  style={[styles.addItemText, { color: colors.brandPrimary }]}
                >
                  {t('review.addItem')}
                </Text>
              </Pressable>
            </View>

            <View style={styles.itemsHintRow}>
              <Pencil size={12} color={colors.textSecondary} />
              <Text
                style={[styles.itemsHintText, { color: colors.textSecondary }]}
              >
                {t('review.itemsEditableHint')}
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
                  index={3 + index}
                >
                  <FoodItemRow
                    item={item}
                    unitSystem={unitSystem}
                    onChange={(updated) => handleUpdateItem(index, updated)}
                    onDelete={() => handleDeleteItem(index)}
                    canDelete={items.length > 1}
                  />
                </BentoEntrance>
              ))}
            </View>
          </ScrollView>

          <View
            style={[
              styles.stickyFooter,
              {
                backgroundColor: colors.glassSurfaceStrong,
                borderTopColor: colors.glassBorder,
              },
            ]}
          >
            {!draft.label && (
            <>
              <Text
                style={[styles.refineDisclosureText, { color: colors.textSecondary }]}
              >
                {draft.aiImageBase64
                  ? t('review.refinePhotoAttachNotice')
                  : t('review.refineTextOnlyNotice')}
              </Text>
              <View style={styles.refineRow}>
              <TextInput
                value={refineInstruction}
                onChangeText={setRefineInstruction}
                placeholder={t('review.refinePlaceholder')}
                placeholderTextColor={colors.textSecondary}
                editable={!isRefining && !quotaExhausted}
                style={[
                  styles.refineInput,
                  {
                    backgroundColor: colors.glassInner,
                    color: colors.textPrimary,
                    borderColor: colors.glassBorder,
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
                style={({ pressed }) => [
                  styles.refineBtn,
                  {
                    backgroundColor:
                      refineInstruction.trim().length > 0 &&
                      !isRefining &&
                      !quotaExhausted
                        ? colors.brandPrimarySoft
                        : colors.glassInner,
                    borderColor:
                      refineInstruction.trim().length > 0 &&
                      !isRefining &&
                      !quotaExhausted
                        ? colors.brandPrimary
                        : colors.glassBorder,
                    opacity: pressed ? 0.85 : 1,
                    transform: [{ scale: pressed ? 0.95 : 1 }],
                  },
                ]}
              >
                {isRefining ? (
                  <ActivityIndicator size="small" color={colors.brandPrimary} />
                ) : (
                  <>
                    <Sparkles size={15} color={colors.brandPrimary} />
                    <Text
                      style={[
                        styles.refineBtnText,
                        { color: colors.brandPrimary },
                      ]}
                    >
                      {t('review.refineBtn')}
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
            </>
            )}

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
                  opacity: pressed || isSaving ? 0.88 : 1,
                  transform: [{ scale: pressed && !isSaving ? 0.97 : 1 }],
                },
              ]}
            >
              <LinearGradient
                colors={[colors.brandPrimary, colors.brandSecondary]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.saveBtn}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={colors.textInverse} />
                ) : (
                  <Check size={18} color={colors.textInverse} />
                )}
                <Text style={[styles.saveBtnText, { color: colors.textInverse }]}>
                  {isSaving
                    ? t('review.saving')
                    : `${t('review.saveMeal')} · +${targetTotalCalories} ${t('common.kcal')}`}
                </Text>
              </LinearGradient>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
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
    paddingHorizontal: 12,
    paddingTop: SPACING.xs,
    paddingBottom: SPACING.sm,
  },
  headerBackPill: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  headerSpacer: {
    width: 40,
  },
  stickySummary: {
    marginHorizontal: 12,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADII.xl,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    gap: 2,
  },
  stickySummaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  stickySummaryTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
  },
  stickyCategoryPill: {
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  stickyCategoryText: {
    fontSize: 11,
    fontWeight: '700',
  },
  stickySummaryBottomRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  stickyKcalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  stickyKcalVal: {
    fontSize: 26,
    fontWeight: '900',
    lineHeight: 30,
  },
  stickyKcalUnit: {
    fontSize: 12,
    fontWeight: '700',
  },
  stickyMacros: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  restoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  restoreBtnText: {
    fontSize: 13,
    fontWeight: '800',
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  topSectionGap: {
    gap: SPACING.sm + 2,
  },
  photoCard: {
    height: 184,
    borderRadius: RADII.xxl,
    overflow: 'hidden',
    borderWidth: 1,
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs + 2,
  },
  badgePill: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
  },
  confidenceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  heroTotalsCard: {
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  heroKcalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  heroKcalVal: {
    fontSize: 36,
    fontWeight: '900',
    lineHeight: 42,
  },
  heroKcalUnit: {
    fontSize: 14,
    fontWeight: '700',
  },
  macroTilesRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  macroTile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: SPACING.sm + 2,
    paddingHorizontal: SPACING.xs,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: 2,
  },
  macroTileLbl: {
    fontSize: 11,
    fontWeight: '600',
  },
  macroTileVal: {
    fontSize: 16,
    fontWeight: '800',
  },
  card: {
    padding: SPACING.md + 2,
    gap: SPACING.sm,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
  titleInput: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    fontSize: 16,
    fontWeight: '700',
  },
  noteHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING.xs,
  },
  noteToggleText: {
    fontSize: 12,
    fontWeight: '700',
  },
  noteTextArea: {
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
  dateTimeGrid: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  dateTimeCol: {
    flex: 1,
    gap: 4,
  },
  stepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 6,
    paddingVertical: 6,
    gap: 4,
  },
  dateInput: {
    flex: 1,
    paddingVertical: 4,
  },
  timeInput: {
    flex: 1,
    paddingVertical: 4,
  },
  dateTimeValue: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  mealTypesRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  mealTypeChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  mealTypeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  itemsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING.xs,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  addItemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  addItemText: {
    fontSize: 12,
    fontWeight: '700',
  },
  itemsHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: -4,
  },
  itemsHintText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
  },
  itemsList: {
    gap: SPACING.sm,
  },
  stickyFooter: {
    borderTopWidth: 1,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  refineDisclosureText: {
    fontSize: 11,
    lineHeight: 16,
  },
  refineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  refineInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontSize: 13,
  },
  refineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  refineBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  saveBtnWrap: {
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingVertical: SPACING.md + 3,
    borderRadius: RADII.pill,
  },
  saveBtnText: {
    fontSize: 16,
    fontWeight: '700',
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
