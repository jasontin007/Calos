import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import {
  useFocusEffect,
  useLocalSearchParams,
  usePreventRemove,
  useRouter,
} from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Heart,
  Plus,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  computeMealTotals,
  computeScaledItemValues,
  type FoodAnalysisResponse,
  type Meal,
  type MealItemDraft,
  type MealSourceType,
  type MealType,
} from '@calos/shared';
import { AiConsentModal } from '../../components/AiConsentModal';
import { AiScanningOverlay } from '../../components/AiScanningOverlay';
import { AmbientGlassBackdrop } from '../../components/AmbientGlassBackdrop';
import { BentoEntrance } from '../../components/BentoEntrance';
import { DeleteMealConfirmModal } from '../../components/DeleteMealConfirmModal';
import { FoodItemRow } from '../../components/FoodItemRow';
import { GlassCard } from '../../components/GlassCard';
import {
  LiquidGlassContainer,
  LiquidGlassSurface,
} from '../../components/LiquidGlassSurface';
import { MealDateTimePicker } from '../../components/MealDateTimePicker';
import { SlidingSegmentedControl } from '../../components/SlidingSegmentedControl';
import {
  StatusBanner,
  type StatusBannerKind,
} from '../../components/StatusBanner';
import { generateUuidV4 } from '../../db/client';
import {
  createMeal,
  getMealById,
  toggleFavorite,
  updateMeal,
} from '../../db/repositories/mealsRepo';
import {
  getProviderDisplayName,
  isAnyQuotaExhausted,
} from '../../services/ai-consent';
import {
  ApiClientError,
  analyzeRefine,
  extractQuotaErrorScope,
  resolveRefineSourceKind,
} from '../../services/api-client';
import { InFlightRequestGuard } from '../../services/capture-manual';
import {
  hapticMedium,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../../services/haptics';
import {
  checkThumbnailExists,
  readThumbnailBase64,
  resolveThumbnailUri,
  saveMealThumbnail,
} from '../../services/image-service';
import {
  applyPickerConfirm,
  formatTime12Hour,
  isFutureMealDateTime,
  pickerMaximumDate,
  pickerValueFromState,
  type MealPickerMode,
} from '../../services/meal-datetime-picker';
import { getLocalDateKey, useAppStore } from '../../store/useAppStore';
import { useMealDeleteStore } from '../../store/useMealDeleteStore';
import { useToastStore } from '../../store/useToastStore';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, tabularNums } from '../../theme/tokens';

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
    return '12:00';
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

export function MealDetailScreenContent({
  initialMeal,
}: {
  initialMeal?: Meal | null;
} = {}) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const router = useRouter();
  const [allowLeave, setAllowLeave] = useState(false);
  const allowLeaveRef = useRef(false);
  const markAllowLeave = useCallback(() => {
    allowLeaveRef.current = true;
    setAllowLeave(true);
  }, []);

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
  const dataVersion = useAppStore((s) => s.dataVersion);
  const setSelectedDateKey = useAppStore((s) => s.setSelectedDateKey);
  const bumpDataVersion = useAppStore((s) => s.bumpDataVersion);
  const showToast = useToastStore((s) => s.showToast);

  const [meal, setMeal] = useState<Meal | null>(initialMeal ?? null);
  const [loading, setLoading] = useState(initialMeal === undefined);
  const [saving, setSaving] = useState(false);
  const [originalMealMissing, setOriginalMealMissing] = useState(false);
  const saveLockRef = useRef(false);

  const [title, setTitle] = useState(initialMeal?.title ?? '');
  const [dateKey, setDateKey] = useState(initialMeal?.dateKey ?? '');
  const [timeText, setTimeText] = useState(
    initialMeal ? extractTimeHHmm(initialMeal.eatenAt) : '12:00'
  );
  const [mealType, setMealType] = useState<MealType>(
    initialMeal?.mealType ?? 'lunch'
  );
  const [userNote, setUserNote] = useState(initialMeal?.userNote ?? '');
  const [isFavorite, setIsFavorite] = useState(initialMeal?.isFavorite ?? false);
  const [items, setItems] = useState<MealItemDraft[]>(() =>
    initialMeal
      ? initialMeal.items.map((it) => ({
          id: it.id,
          name: it.name,
          portionLabel: it.portionLabel,
          estimatedGrams: it.estimatedGrams,
          quantityMultiplier: it.quantityMultiplier,
          baseCalories: it.baseCalories,
          baseProteinG: it.baseProteinG,
          baseCarbsG: it.baseCarbsG,
          baseFatG: it.baseFatG,
          baseSugarG: it.baseSugarG,
          baseSodiumMg: it.baseSodiumMg,
          sortOrder: it.sortOrder,
        }))
      : []
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const [refineInstruction, setRefineInstruction] = useState('');
  const [refineSheetOpen, setRefineSheetOpen] = useState(false);
  const [refinePhotoState, setRefinePhotoState] = useState<
    'none' | 'checking' | 'ready' | 'unavailable'
  >('none');
  const [photoFallbackReconfirm, setPhotoFallbackReconfirm] = useState(false);
  const refinePhotoCheckSeqRef = useRef(0);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [discardModalVisible, setDiscardModalVisible] = useState(false);
  const pendingLeaveRepeatRef = useRef<(() => void) | null>(null);
  const [isRefining, setIsRefining] = useState(false);
  const [consentModalVisible, setConsentModalVisible] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);
  const refineGuardRef = useRef(new InFlightRequestGuard());
  const quotaExhausted = isAnyQuotaExhausted(
    deviceQuotaExhaustedResetAt,
    globalQuotaExhaustedResetAt
  );
  const [bannerError, setBannerError] = useState<{
    kind: StatusBannerKind;
    detail?: string | null;
  } | null>(null);
  const [refineNote, setRefineNote] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      return () => {
        refineGuardRef.current.cancel();
        refinePhotoCheckSeqRef.current += 1;
        setConsentSubmitting(false);
        setIsRefining(false);
        setRefineSheetOpen(false);
        setPhotoFallbackReconfirm(false);
        setConsentModalVisible(false);
      };
    }, [])
  );

  useEffect(() => {
    return () => {
      refineGuardRef.current.cancel();
    };
  }, []);

  useEffect(() => {
    if (!hasValidAiConsent) {
      refineGuardRef.current.cancel();
      setConsentSubmitting(false);
      setIsRefining(false);
    }
  }, [hasValidAiConsent, apiBaseUrl]);

  const [thumbValid, setThumbValid] = useState(false);
  const [pickerMode, setPickerMode] = useState<MealPickerMode | null>(null);
  const [noteEditing, setNoteEditing] = useState(false);
  const [expandedItemIndex, setExpandedItemIndex] = useState<number | null>(null);
  const initialSnapshotRef = useRef<string | null>(
    initialMeal
      ? JSON.stringify({
          title: initialMeal.title,
          dateKey: initialMeal.dateKey,
          timeText: extractTimeHHmm(initialMeal.eatenAt),
          mealType: initialMeal.mealType,
          userNote: initialMeal.userNote ?? '',
          items: initialMeal.items.map((it) => ({
            id: it.id,
            name: it.name,
            portionLabel: it.portionLabel,
            estimatedGrams: it.estimatedGrams,
            quantityMultiplier: it.quantityMultiplier,
            baseCalories: it.baseCalories,
            baseProteinG: it.baseProteinG,
            baseCarbsG: it.baseCarbsG,
            baseFatG: it.baseFatG,
            baseSugarG: it.baseSugarG,
            baseSodiumMg: it.baseSodiumMg,
            sortOrder: it.sortOrder,
          })),
        })
      : null
  );

  const locale = profile?.locale ?? 'zh-TW';
  const unitSystem = profile?.unitSystem ?? 'metric';

  useEffect(() => {
    if (!db || !id) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void getMealById(db, id)
      .then((found) => {
        if (cancelled) {
          return;
        }
        setMeal(found);
        setOriginalMealMissing(false);
        if (found) {
          setTitle(found.title);
          setDateKey(found.dateKey);
          setTimeText(extractTimeHHmm(found.eatenAt));
          setMealType(found.mealType);
          setUserNote(found.userNote ?? '');
          setIsFavorite(found.isFavorite);
          const loadedItems = found.items.map((it) => ({
              id: it.id,
              name: it.name,
              portionLabel: it.portionLabel,
              estimatedGrams: it.estimatedGrams,
              quantityMultiplier: it.quantityMultiplier,
              baseCalories: it.baseCalories,
              baseProteinG: it.baseProteinG,
              baseCarbsG: it.baseCarbsG,
              baseFatG: it.baseFatG,
              baseSugarG: it.baseSugarG,
              baseSodiumMg: it.baseSodiumMg,
              sortOrder: it.sortOrder,
            }));
          setItems(loadedItems);
          initialSnapshotRef.current = JSON.stringify({
            title: found.title,
            dateKey: found.dateKey,
            timeText: extractTimeHHmm(found.eatenAt),
            mealType: found.mealType,
            userNote: found.userNote ?? '',
            items: loadedItems,
          });
        }
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setMeal(null);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [db, id]);

  useEffect(() => {
    if (!db || !meal?.id || dataVersion === 0) {
      return;
    }
    let cancelled = false;
    void getMealById(db, meal.id)
      .then((found) => {
        if (cancelled) {
          return;
        }
        setOriginalMealMissing(found === null);
      })
      .catch(() => {
        // Keep current state on transient read errors.
      });
    return () => {
      cancelled = true;
    };
  }, [db, meal?.id, dataVersion]);

  const resolvedThumbUri = useMemo(
    () => resolveThumbnailUri(meal?.photoLocalUri),
    [meal?.photoLocalUri]
  );

  useEffect(() => {
    let cancelled = false;
    if (!meal?.photoLocalUri || !resolvedThumbUri) {
      setThumbValid(false);
      return;
    }
    setThumbValid(true);
    void checkThumbnailExists(meal.photoLocalUri).then((exists) => {
      if (!cancelled) {
        setThumbValid(exists);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [meal?.photoLocalUri, resolvedThumbUri]);

  const totals = useMemo(() => computeMealTotals(items), [items]);

  const isDirty = useMemo(() => {
    if (!meal || initialSnapshotRef.current === null) {
      return false;
    }
    return (
      JSON.stringify({ title, dateKey, timeText, mealType, userNote, items }) !==
      initialSnapshotRef.current
    );
  }, [meal, title, dateKey, timeText, mealType, userNote, items]);

  // Warn before leaving with unsaved edits (back button, swipe-back, Android back).
  // usePreventRemove is the native-stack-safe mechanism; beforeRemove
  // preventDefault is not reliable there.
  const isLabelMeal = meal?.sourceType === 'photo_label';
  const canAttachSavedPhoto = Boolean(
    meal?.photoLocalUri && refinePhotoState === 'ready'
  );

  const navigateBackSafe = useCallback(() => {
    if (typeof router.canGoBack === 'function' ? router.canGoBack() : true) {
      router.back();
    } else {
      router.replace('/(tabs)' as never);
    }
  }, [router]);

  const openRefineDrawer = useCallback(() => {
    if (isLabelMeal) {
      return;
    }
    setPhotoFallbackReconfirm(false);
    setRefineSheetOpen(true);
    if (!meal?.photoLocalUri || !resolvedThumbUri) {
      refinePhotoCheckSeqRef.current += 1;
      setRefinePhotoState('none');
      return;
    }
    const seq = refinePhotoCheckSeqRef.current + 1;
    refinePhotoCheckSeqRef.current = seq;
    setRefinePhotoState('checking');
    void readThumbnailBase64(meal.photoLocalUri).then(
      (b64) => {
        if (seq === refinePhotoCheckSeqRef.current) {
          setRefinePhotoState(b64 ? 'ready' : 'unavailable');
        }
      },
      () => {
        if (seq === refinePhotoCheckSeqRef.current) {
          setRefinePhotoState('unavailable');
        }
      }
    );
  }, [isLabelMeal, meal?.photoLocalUri, resolvedThumbUri]);

  usePreventRemove(isDirty && !allowLeave, ({ repeat }) => {
    if (allowLeaveRef.current) {
      repeat();
      return;
    }
    if (Platform.OS === 'web') {
      pendingLeaveRepeatRef.current = repeat;
      setDiscardModalVisible(true);
      return;
    }
    Alert.alert(t('mealDetail.discardTitle'), t('mealDetail.discardBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('mealDetail.discardConfirm'),
        style: 'destructive',
        onPress: () => {
          markAllowLeave();
          repeat();
        },
      },
    ]);
  });

  const metaDateLabel = useMemo(() => {
    if (!isValidCalendarDateKey(dateKey)) {
      return dateKey;
    }
    const [y, m, d] = dateKey.split('-').map((n) => Number.parseInt(n, 10));
    const dt = new Date(y, m - 1, d);
    try {
      return new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
      }).format(dt);
    } catch {
      return dateKey;
    }
  }, [dateKey, locale]);

  const handleToggleFavorite = useCallback(async () => {
    if (!db || !meal) {
      return;
    }
    hapticMedium();
    const next = !isFavorite;
    setIsFavorite(next);
    const updated = await toggleFavorite(db, meal.id, next);
    if (!updated) {
      setIsFavorite(!next);
      setOriginalMealMissing(true);
      hapticWarning();
      setValidationError(null);
      return;
    }
    showToast({
      message: next ? t('today.favoriteAdded') : t('today.favoriteRemoved'),
      tone: next ? 'success' : 'default',
      durationMs: 1800,
    });
    bumpDataVersion();
  }, [db, meal, isFavorite, bumpDataVersion, showToast, t]);

  const handleUpdateItem = useCallback((index: number, updated: MealItemDraft) => {
    refineGuardRef.current.cancel();
    setIsRefining(false);
    setItems((prev) => prev.map((it, i) => (i === index ? updated : it)));
    setValidationError(null);
  }, []);

  const handleDeleteItem = useCallback((index: number) => {
    refineGuardRef.current.cancel();
    setIsRefining(false);
    setItems((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleAddItem = useCallback(() => {
    refineGuardRef.current.cancel();
    setIsRefining(false);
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
  }, [locale, items.length]);

  const executeRefine = useCallback(
    async (existingPendingSeq?: number) => {
      const latest = useAppStore.getState();
      if (
        !meal ||
        meal.sourceType === 'photo_label' ||
        refinePhotoState === 'checking' ||
        !latest.deviceId ||
        isRefining ||
        saving ||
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
      const promisedPhoto = canAttachSavedPhoto;
      setBannerError(null);
      setRefineNote(null);
      setPhotoFallbackReconfirm(false);
      setIsRefining(true);

      try {
        let imageBase64: string | null = null;
        if (promisedPhoto && meal.photoLocalUri) {
          imageBase64 = await readThumbnailBase64(meal.photoLocalUri);
          if (!refineGuardRef.current.isCurrent(seq)) {
            return;
          }
          if (!imageBase64) {
            setRefinePhotoState('unavailable');
            setThumbValid(false);
            setPhotoFallbackReconfirm(true);
            setRefineSheetOpen(true);
            return;
          }
        }

        const defaultPortion = locale === 'zh-TW' ? '1 份' : '1 serving';
        const currentMealPayload: FoodAnalysisResponse = {
          resultType: 'food',
          status: 'ok',
          sourceKind: resolveRefineSourceKind(
            meal.sourceType,
            Boolean(imageBase64)
          ),
          mealTitle:
            title.trim() ||
            meal.title ||
            (locale === 'zh-TW' ? '我的餐點' : 'My Meal'),
          suggestedMealType: mealType,
          confidence: meal.aiConfidence ?? 'medium',
          category: 'other',
          items: items.map((item) => {
            const scaled = computeScaledItemValues(item);
            return {
              name: item.name.trim() || 'Food',
              portionLabel: item.portionLabel.trim() || defaultPortion,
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
          !liveBeforeFetch.hasValidAiConsent ||
          isAnyQuotaExhausted(
            liveBeforeFetch.deviceQuotaExhaustedResetAt,
            liveBeforeFetch.globalQuotaExhaustedResetAt
          )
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
            imageBase64: imageBase64 ?? undefined,
            mimeType: imageBase64 ? 'image/jpeg' : undefined,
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

        if (refined.mealTitle.trim().length > 0) {
          setTitle(refined.mealTitle.trim());
        }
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
        setValidationError(null);
        setRefineNote(refined.notes?.trim() ? refined.notes.trim() : null);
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
      meal,
      canAttachSavedPhoto,
      refinePhotoState,
      isRefining,
      saving,
      refineInstruction,
      locale,
      title,
      mealType,
      items,
      totals,
      revokeAiConsent,
      markDeviceQuotaExhausted,
      markGlobalQuotaExhausted,
      showToast,
      t,
    ]
  );

  const handleRefine = useCallback(() => {
    if (
      !meal ||
      meal.sourceType === 'photo_label' ||
      refinePhotoState === 'checking' ||
      !deviceId ||
      isRefining ||
      saving ||
      quotaExhausted
    ) {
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
    meal,
    refinePhotoState,
    deviceId,
    isRefining,
    saving,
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

  const validateDraftForSave = useCallback(() => {
    if (!meal) {
      return null;
    }

    if (items.length === 0) {
      setValidationError(t('review.emptyItemsError'));
      return null;
    }

    const sanitizedItems = items.map((item, idx) => ({
      ...item,
      name: item.name.trim(),
      portionLabel: item.portionLabel.trim(),
      sortOrder: idx,
    }));

    if (sanitizedItems.some((item) => item.name.length === 0)) {
      setValidationError(t('review.emptyItemNameError'));
      return null;
    }

    if (sanitizedItems.some((item) => item.portionLabel.length === 0)) {
      setValidationError(t('review.emptyPortionError'));
      return null;
    }

    const trimmedDateKey = dateKey.trim();
    const trimmedTime = timeText.trim();
    if (!isValidCalendarDateKey(trimmedDateKey) || !isValidTimeHHmm(trimmedTime)) {
      setValidationError(t('review.invalidDateTimeError'));
      return null;
    }

    if (isFutureMealDateTime({ dateKey: trimmedDateKey, timeText: trimmedTime })) {
      setValidationError(t('review.futureDateTimeError'));
      return null;
    }

    const validDateKey = trimmedDateKey;
    const eatenAt = combineDateKeyAndTime(validDateKey, trimmedTime);
    const finalTitle = title.trim() || meal.title;

    return {
      sanitizedItems,
      validDateKey,
      eatenAt,
      finalTitle,
    };
  }, [meal, items, dateKey, timeText, title, t]);

  const handleSaveAsNewMeal = useCallback(async () => {
    if (!db || !meal || isRefining || saveLockRef.current) {
      return;
    }

    const validated = validateDraftForSave();
    if (!validated) {
      return;
    }

    saveLockRef.current = true;
    refineGuardRef.current.cancel();
    setConsentSubmitting(false);
    setConsentModalVisible(false);
    setSaving(true);
    setValidationError(null);
    try {
      const newMealId = generateUuidV4();
      let copiedPhotoLocalUri: string | null = null;
      if (meal.photoLocalUri) {
        const resolved = resolveThumbnailUri(meal.photoLocalUri);
        if (resolved) {
          try {
            copiedPhotoLocalUri = await saveMealThumbnail(resolved, newMealId);
          } catch {
            copiedPhotoLocalUri = null;
          }
        }
      }

      await createMeal(db, {
        id: newMealId,
        dateKey: validated.validDateKey,
        eatenAt: validated.eatenAt,
        mealType,
        sourceType: meal.sourceType,
        title: validated.finalTitle,
        userNote: userNote.trim() || null,
        photoLocalUri: copiedPhotoLocalUri,
        aiConfidence: meal.aiConfidence,
        isFavorite,
        items: validated.sanitizedItems.map(({ id: _oldId, ...rest }) => rest),
      });

      setSelectedDateKey(validated.validDateKey);
      bumpDataVersion();
      hapticSuccess();
      showToast({
        message: t('mealDetail.savedAsNewToast'),
        tone: 'success',
        durationMs: 2200,
      });
      markAllowLeave();
      router.back();
    } catch {
      setValidationError(t('errors.generic'));
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  }, [
    db,
    meal,
    isRefining,
    validateDraftForSave,
    mealType,
    userNote,
    isFavorite,
    setSelectedDateKey,
    bumpDataVersion,
    showToast,
    router,
    t,
    markAllowLeave,
  ]);

  const handleSaveChanges = useCallback(async () => {
    if (!db || !meal || isRefining || saveLockRef.current) {
      return;
    }

    const validated = validateDraftForSave();
    if (!validated) {
      return;
    }

    saveLockRef.current = true;
    refineGuardRef.current.cancel();
    setConsentSubmitting(false);
    setConsentModalVisible(false);
    setSaving(true);
    setValidationError(null);
    let releasedBeforeAlert = false;
    try {
      const updated = await updateMeal(db, {
        id: meal.id,
        dateKey: validated.validDateKey,
        eatenAt: validated.eatenAt,
        mealType,
        title: validated.finalTitle,
        userNote: userNote.trim() || null,
        isFavorite,
        items: validated.sanitizedItems,
      });
      if (!updated) {
        setOriginalMealMissing(true);
        setValidationError(null);
        hapticWarning();
        saveLockRef.current = false;
        setSaving(false);
        releasedBeforeAlert = true;
        Alert.alert(
          t('mealDetail.originalRemovedTitle'),
          t('mealDetail.originalRemovedBody'),
          [
            { text: t('common.cancel'), style: 'cancel' },
            {
              text: t('mealDetail.saveAsNewMeal'),
              onPress: () => {
                void handleSaveAsNewMeal();
              },
            },
          ]
        );
        return;
      }
      setSelectedDateKey(validated.validDateKey);
      bumpDataVersion();
      hapticSuccess();
      showToast({
        message: t('review.savedToast'),
        tone: 'success',
        durationMs: 2000,
      });
      markAllowLeave();
      router.back();
    } catch {
      setValidationError(t('errors.generic'));
    } finally {
      if (!releasedBeforeAlert) {
        saveLockRef.current = false;
        setSaving(false);
      }
    }
  }, [
    db,
    meal,
    isRefining,
    validateDraftForSave,
    mealType,
    userNote,
    isFavorite,
    handleSaveAsNewMeal,
    setSelectedDateKey,
    bumpDataVersion,
    showToast,
    router,
    t,
    markAllowLeave,
  ]);

  const handleDeleteMeal = useCallback(() => {
    if (!meal) {
      return;
    }
    hapticWarning();
    setDeleteConfirmOpen(true);
  }, [meal]);

  const confirmDeleteMeal = useCallback(() => {
    if (!meal || !db) {
      setDeleteConfirmOpen(false);
      return;
    }
    setDeleteConfirmOpen(false);
    useMealDeleteStore.getState().scheduleSoftDelete({
      db,
      meal,
      deletedMessage: t('today.mealDeleted', { title: meal.title }),
      restoredMessage: t('today.mealRestored'),
      failedMessage: t('today.deleteFailed'),
      restoreFailedMessage: t('today.restoreFailed'),
      undoLabel: t('common.undo'),
      retryLabel: t('common.retry'),
      bumpDataVersion,
    });
    markAllowLeave();
    navigateBackSafe();
  }, [db, meal, bumpDataVersion, markAllowLeave, navigateBackSafe, t]);

  if (loading) {
    return (
      <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
        <AmbientGlassBackdrop />
        <SafeAreaView edges={['top', 'bottom']} style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.brandPrimary} />
        </SafeAreaView>
      </View>
    );
  }

  if (!meal) {
    return (
      <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
        <AmbientGlassBackdrop />
        <SafeAreaView edges={['top', 'bottom']} style={styles.centerContainer}>
          <Text style={[styles.notFoundText, { color: colors.textSecondary }]}>
            {t('mealDetail.notFound')}
          </Text>
          <Pressable
            onPress={() => {
              hapticSelection();
              router.back();
            }}
            style={[styles.backPill, { backgroundColor: colors.brandPrimary }]}
          >
            <Text style={[styles.backPillText, { color: colors.textInverse }]}>
              {t('common.back')}
            </Text>
          </Pressable>
        </SafeAreaView>
      </View>
    );
  }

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
              onPress={() => {
                hapticSelection();
                if (Platform.OS === 'web' && isDirty && !allowLeave) {
                  pendingLeaveRepeatRef.current = null;
                  setDiscardModalVisible(true);
                  return;
                }
                navigateBackSafe();
              }}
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
                contentStyle={styles.headerPillBtn}
              >
                <ArrowLeft size={18} color={colors.textPrimary} />
              </LiquidGlassSurface>
            </Pressable>

            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
              {t('mealDetail.title')}
            </Text>

            <LiquidGlassContainer spacing={6} style={styles.headerRight}>
              {!isLabelMeal && (
                <Pressable
                  onPress={() => {
                    hapticSelection();
                    openRefineDrawer();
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
              )}
              <Pressable
                onPress={() => void handleToggleFavorite()}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={
                  isFavorite
                    ? t('favorites.unfavoriteMealAction', { title: meal.title })
                    : t('favorites.favoriteMealAction', { title: meal.title })
                }
                accessibilityState={{ selected: isFavorite }}
                style={({ pressed }) => ({
                  transform: [{ scale: pressed ? 0.92 : 1 }],
                })}
              >
                <LiquidGlassSurface
                  interactive
                  radius={RADII.pill}
                  fallbackBg={colors.lgOrbBg}
                  fallbackBorder={colors.glassBorder}
                  contentStyle={styles.headerPillBtn}
                >
                  <Heart
                    size={16}
                    color={isFavorite ? colors.macroFat : colors.textSecondary}
                    fill={isFavorite ? colors.macroFat : 'transparent'}
                  />
                </LiquidGlassSurface>
              </Pressable>
              <Pressable
                onPress={handleDeleteMeal}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={t('mealDetail.deleteMeal')}
                style={({ pressed }) => ({
                  transform: [{ scale: pressed ? 0.92 : 1 }],
                })}
              >
                <LiquidGlassSurface
                  interactive
                  radius={RADII.pill}
                  fallbackBg={colors.lgOrbBg}
                  fallbackBorder={colors.glassBorder}
                  contentStyle={styles.headerPillBtn}
                >
                  <Trash2 size={16} color={colors.statusOver} />
                </LiquidGlassSurface>
              </Pressable>
            </LiquidGlassContainer>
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
                  !isLabelMeal &&
                  !quotaExhausted &&
                  hasValidAiConsent &&
                  !isRefining &&
                  !saving &&
                  refineInstruction.trim().length > 0
                }
                onRetry={
                  !isLabelMeal &&
                  !quotaExhausted &&
                  hasValidAiConsent &&
                  !isRefining &&
                  !saving &&
                  refineInstruction.trim().length > 0
                    ? openRefineDrawer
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
                {thumbValid && resolvedThumbUri && (
                  <View
                    style={[
                      styles.photoBanner,
                      { backgroundColor: colors.bgSubtle },
                    ]}
                  >
                    <Image
                      source={{ uri: resolvedThumbUri }}
                      style={styles.photoBannerImg}
                      resizeMode="cover"
                      onError={() => setThumbValid(false)}
                    />
                  </View>
                )}

                <View style={styles.summaryTitleRow}>
                  <TextInput
                    value={title}
                    onChangeText={setTitle}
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
                      {t(mapSourceBadgeKey(meal.sourceType))}
                    </Text>
                  </View>
                </View>

                <View
                  style={[
                    styles.summaryDivider,
                    { backgroundColor: colors.borderSubtle },
                  ]}
                />

                <View style={styles.summaryKcalRow}>
                  <View style={styles.heroKcalRow}>
                    <Text
                      style={[
                        styles.summaryKcalVal,
                        tabularNums(),
                        { color: colors.textPrimary },
                      ]}
                    >
                      {Math.round(totals.totalCalories).toLocaleString()}
                    </Text>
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
                  totals.totalSodiumMg !== null ||
                  (meal.photoLocalUri && !thumbValid)) && (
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
                      meal.photoLocalUri && !thumbValid
                        ? t('mealDetail.missingPhoto')
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                )}

                <SlidingSegmentedControl
                  variant="segmented"
                  value={mealType}
                  options={MEAL_TYPES.map((mt) => ({
                    value: mt,
                    label: t(`today.${mt}`),
                  }))}
                  onChange={(mt) => {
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
                        style={[styles.dtLabel, { color: colors.textSecondary }]}
                        numberOfLines={1}
                      >
                        {t('review.dateLabel')} · {metaDateLabel}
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
                        style={[styles.dtLabel, { color: colors.textSecondary }]}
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

            {refineNote && (
              <View
                style={[
                  styles.refineNoteBox,
                  {
                    backgroundColor: colors.brandPrimarySoft,
                    borderColor: colors.brandPrimary,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.refineNoteText,
                    { color: colors.brandPrimary },
                  ]}
                >
                  {refineNote}
                </Text>
              </View>
            )}

            <View style={styles.noteWrap}>
              {noteEditing ? (
                <TextInput
                  value={userNote}
                  onChangeText={setUserNote}
                  onBlur={() => setNoteEditing(false)}
                  autoFocus
                  multiline
                  placeholder={t('review.notePlaceholder')}
                  placeholderTextColor={colors.textSecondary}
                  style={[
                    styles.noteInput,
                    {
                      backgroundColor: colors.bgSurface,
                      color: colors.textPrimary,
                      borderColor: colors.borderSubtle,
                    },
                  ]}
                />
              ) : userNote.trim().length > 0 ? (
                <Pressable
                  onPress={() => setNoteEditing(true)}
                  accessibilityRole="button"
                  accessibilityLabel={t('mealDetail.addNote')}
                  style={[
                    styles.noteDisplayCard,
                    {
                      backgroundColor: colors.bgSurface,
                      borderColor: colors.borderSubtle,
                    },
                  ]}
                >
                  <Text
                    style={[styles.noteText, { color: colors.textSecondary }]}
                  >
                    {userNote}
                  </Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => {
                    hapticSelection();
                    setNoteEditing(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('mealDetail.addNote')}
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
                      styles.addNoteText,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t('mealDetail.addNote')}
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
                  key={`${index}-${item.id ?? 'item'}`}
                  index={1 + index}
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
                style={[
                  styles.addItemDashedText,
                  { color: colors.textSecondary },
                ]}
              >
                {t('review.addItem')}
              </Text>
            </Pressable>
          </ScrollView>

          {(isDirty || validationError || originalMealMissing) && (
          <LiquidGlassSurface
            radius={24}
            fallbackBg={colors.glassSurfaceStrong}
            fallbackBorder={colors.glassBorder}
            style={styles.floatingFooterWrap}
            contentStyle={styles.footer}
          >
            {(validationError || originalMealMissing) && (
              <Text style={[styles.errorText, { color: colors.statusOver }]}>
                {validationError ??
                  t(
                    isDirty
                      ? 'mealDetail.originalRemovedFooterHint'
                      : 'mealDetail.originalRemovedCleanFooterHint'
                  )}
              </Text>
            )}

            <Pressable
              onPress={() => {
                hapticMedium();
                if (originalMealMissing) {
                  void handleSaveAsNewMeal();
                } else {
                  void handleSaveChanges();
                }
              }}
              disabled={saving || isRefining}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.saveBtnWrap,
                {
                  backgroundColor: colors.ctaBg,
                  opacity: pressed || saving || isRefining ? 0.85 : 1,
                  transform: [
                    { scale: pressed && !saving && !isRefining ? 0.97 : 1 },
                  ],
                },
              ]}
            >
              <View style={styles.saveBtn}>
                {saving ? (
                  <ActivityIndicator size="small" color={colors.ctaInk} />
                ) : (
                  <Check size={17} color={colors.ctaInk} />
                )}
                <Text style={[styles.saveBtnText, { color: colors.ctaInk }]}>
                  {saving
                    ? t('review.saving')
                    : originalMealMissing
                      ? t('mealDetail.saveAsNewMeal')
                      : t('mealDetail.saveChanges')}
                </Text>
              </View>
            </Pressable>

            {originalMealMissing && (
              <Pressable
                onPress={() => {
                  hapticSelection();
                  markAllowLeave();
                  router.back();
                }}
                disabled={saving}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.discardDraftBtn,
                  {
                    backgroundColor: colors.bgSubtle,
                    opacity: saving ? 0.65 : 1,
                    transform: [{ scale: pressed && !saving ? 0.97 : 1 }],
                  },
                ]}
              >
                <Text
                  style={[
                    styles.discardDraftBtnText,
                    { color: colors.textSecondary },
                  ]}
                >
                  {isDirty ? t('mealDetail.discardConfirm') : t('common.back')}
                </Text>
              </Pressable>
            )}
          </LiquidGlassSurface>
          )}
        </KeyboardAvoidingView>

        {!isLabelMeal && (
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
                    {refinePhotoState === 'checking'
                      ? t('review.refineCheckingPhoto')
                      : canAttachSavedPhoto
                        ? t('review.refineSavedPhotoAttachNotice')
                        : t('review.refineTextOnlyNotice')}
                  </Text>
                  {photoFallbackReconfirm && (
                    <Text
                      style={[
                        styles.refineDisclosureText,
                        styles.refineReconfirmText,
                        { color: colors.statusWarning },
                      ]}
                    >
                      {t('review.refinePhotoReadFailedReconfirm')}
                    </Text>
                  )}
                </View>

                {bannerError && (
                  <StatusBanner
                    kind={bannerError.kind}
                    detail={bannerError.detail}
                    canRetry={
                      !quotaExhausted &&
                      hasValidAiConsent &&
                      refinePhotoState !== 'checking' &&
                      !isRefining &&
                      !saving &&
                      refineInstruction.trim().length > 0
                    }
                    onRetry={
                      !quotaExhausted &&
                      hasValidAiConsent &&
                      refinePhotoState !== 'checking' &&
                      !isRefining &&
                      !saving &&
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
                  editable={!isRefining && !saving && !quotaExhausted}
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
                    refinePhotoState === 'checking' ||
                    isRefining ||
                    saving ||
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
                        refinePhotoState === 'checking' ||
                        isRefining ||
                        saving ||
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
                        style={[styles.saveBtnText, { color: colors.ctaInk }]}
                      >
                        {t('review.refineSubmitBtn')}
                      </Text>
                    )}
                  </View>
                </Pressable>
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
                hapticSelection();
                setValidationError(null);
                setDateKey(next.dateKey);
                setTimeText(next.timeText);
              }
            }}
          />
        )}
      </SafeAreaView>

      <DeleteMealConfirmModal
        visible={deleteConfirmOpen}
        mealTitle={meal.title}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={confirmDeleteMeal}
      />

      <Modal
        visible={discardModalVisible}
        transparent
        animationType="fade"
        presentationStyle="overFullScreen"
        statusBarTranslucent
        onRequestClose={() => {
          pendingLeaveRepeatRef.current = null;
          setDiscardModalVisible(false);
        }}
      >
        <View style={styles.discardBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            tabIndex={-1}
            accessible={false}
            onPress={() => {
              pendingLeaveRepeatRef.current = null;
              setDiscardModalVisible(false);
            }}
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
                {t('mealDetail.discardTitle')}
              </Text>
              <Text
                style={[styles.discardBody, { color: colors.textSecondary }]}
              >
                {t('mealDetail.discardBody')}
              </Text>
              <View style={styles.discardActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('mealDetail.discardConfirm')}
                  onPress={() => {
                    const repeat = pendingLeaveRepeatRef.current;
                    pendingLeaveRepeatRef.current = null;
                    setDiscardModalVisible(false);
                    markAllowLeave();
                    if (repeat) {
                      repeat();
                    } else {
                      navigateBackSafe();
                    }
                  }}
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
                    {t('mealDetail.discardConfirm')}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('common.cancel')}
                  onPress={() => {
                    pendingLeaveRepeatRef.current = null;
                    setDiscardModalVisible(false);
                  }}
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

export default function MealDetailScreen() {
  return <MealDetailScreenContent />;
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
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xxl,
    gap: SPACING.md,
  },
  notFoundText: {
    fontSize: 16,
    fontWeight: '600',
  },
  backPill: {
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    borderRadius: RADII.pill,
  },
  backPillText: {
    fontSize: 15,
    fontWeight: '700',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: SPACING.xs,
    paddingBottom: SPACING.sm,
    gap: 8,
  },
  headerPillBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerRefinePill: {
    minHeight: 34,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerRefineText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 14,
    paddingBottom: 24,
  },
  summaryCard: {
    padding: 16,
    gap: 12,
  },
  photoBanner: {
    height: 148,
    borderRadius: 14,
    overflow: 'hidden',
  },
  photoBannerImg: {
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
  heroKcalRow: {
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
  noteDisplayCard: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  noteInput: {
    width: '100%',
    minHeight: 68,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  addNoteText: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  noteText: {
    fontSize: 14,
    lineHeight: 20,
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
  },
  refineNoteBox: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  refineNoteText: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 17,
  },
  floatingFooterWrap: {
    marginHorizontal: 14,
    marginBottom: 8,
  },
  footer: {
    padding: 10,
    gap: 8,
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
  discardDraftBtn: {
    borderRadius: RADII.pill,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardDraftBtnText: {
    fontSize: 14,
    fontWeight: '500',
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
  refineReconfirmText: {
    marginTop: 6,
    fontWeight: '600',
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
});
