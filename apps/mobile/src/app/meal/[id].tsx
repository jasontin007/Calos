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
import { LinearGradient } from 'expo-linear-gradient';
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
  Clock,
  Heart,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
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
import { FoodItemRow } from '../../components/FoodItemRow';
import { GlassCard } from '../../components/GlassCard';
import { MealDateTimePicker } from '../../components/MealDateTimePicker';
import {
  StatusBanner,
  type StatusBannerKind,
} from '../../components/StatusBanner';
import {
  deleteMeal,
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
  deleteThumbnail,
  readThumbnailBase64,
  resolveThumbnailUri,
} from '../../services/image-service';
import {
  applyPickerConfirm,
  formatTime12Hour,
  pickerMaximumDate,
  pickerValueFromState,
  type MealPickerMode,
} from '../../services/meal-datetime-picker';
import { getLocalDateKey, useAppStore } from '../../store/useAppStore';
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
  const { colors, isDark } = useTheme();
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
  const bumpDataVersion = useAppStore((s) => s.bumpDataVersion);
  const showToast = useToastStore((s) => s.showToast);

  const [meal, setMeal] = useState<Meal | null>(initialMeal ?? null);
  const [loading, setLoading] = useState(initialMeal === undefined);
  const [saving, setSaving] = useState(false);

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
        setConsentSubmitting(false);
        setIsRefining(false);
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
  const [editingTitle, setEditingTitle] = useState(false);
  const [showDateTime, setShowDateTime] = useState(false);
  const [pickerMode, setPickerMode] = useState<MealPickerMode | null>(null);
  const [noteEditing, setNoteEditing] = useState(false);
  const [expandedItemIndex, setExpandedItemIndex] = useState<number | null>(null);
  const initialSnapshotRef = useRef<string | null>(null);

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
  usePreventRemove(isDirty && !allowLeave, ({ repeat }) => {
    if (allowLeaveRef.current) {
      repeat();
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
    await toggleFavorite(db, meal.id, next);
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
      setBannerError(null);
      setRefineNote(null);
      setIsRefining(true);

      try {
        const defaultPortion = locale === 'zh-TW' ? '1 份' : '1 serving';
        const currentMealPayload: FoodAnalysisResponse = {
          resultType: 'food',
          status: 'ok',
          sourceKind: resolveRefineSourceKind(
            meal.sourceType,
            Boolean(meal.photoLocalUri)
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

        const imageBase64 = meal.photoLocalUri
          ? await readThumbnailBase64(meal.photoLocalUri)
          : null;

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
      meal,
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
    if (!meal || !deviceId || isRefining || saving || quotaExhausted) {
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
    meal,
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

  const handleSaveChanges = useCallback(async () => {
    if (!db || !meal || saving || isRefining) {
      return;
    }

    if (items.length === 0) {
      setValidationError(t('review.emptyItemsError'));
      return;
    }

    const sanitizedItems = items.map((item, idx) => ({
      ...item,
      name: item.name.trim(),
      portionLabel: item.portionLabel.trim(),
      sortOrder: idx,
    }));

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
    const finalTitle = title.trim() || meal.title;

    refineGuardRef.current.cancel();
    setConsentSubmitting(false);
    setConsentModalVisible(false);
    setSaving(true);
    setValidationError(null);
    try {
      await updateMeal(db, {
        id: meal.id,
        dateKey: validDateKey,
        eatenAt,
        mealType,
        title: finalTitle,
        userNote: userNote.trim() || null,
        isFavorite,
        items: sanitizedItems,
      });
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
      setSaving(false);
    }
  }, [
    db,
    meal,
    saving,
    items,
    dateKey,
    timeText,
    title,
    mealType,
    userNote,
    isFavorite,
    bumpDataVersion,
    showToast,
    router,
    t,
    isRefining,
    markAllowLeave,
  ]);

  const handleDeleteMeal = useCallback(() => {
    if (!meal) {
      return;
    }
    hapticWarning();
    Alert.alert(
      t('mealDetail.deleteConfirmTitle'),
      t('mealDetail.deleteConfirmBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => {
            if (!db) {
              return;
            }
            void (async () => {
              await deleteMeal(db, meal.id);
              await deleteThumbnail(meal.photoLocalUri);
              bumpDataVersion();
              markAllowLeave();
              router.back();
            })();
          },
        },
      ]
    );
  }, [db, meal, bumpDataVersion, router, t, markAllowLeave]);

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
                router.back();
              }}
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
                contentStyle={styles.headerPillBtn}
              >
                <ArrowLeft size={20} color={colors.textPrimary} />
              </GlassCard>
            </Pressable>

            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
              {t('mealDetail.title')}
            </Text>

            <View style={styles.headerRight}>
              <Pressable
                onPress={() => void handleToggleFavorite()}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={
                  isFavorite
                    ? t('today.favoriteRemoved')
                    : t('today.favoriteAdded')
                }
                style={({ pressed }) => ({
                  transform: [{ scale: pressed ? 0.92 : 1 }],
                })}
              >
                <GlassCard
                  strong
                  blurOnAndroid
                  radius={RADII.pill}
                  contentStyle={styles.headerPillBtn}
                >
                  <Heart
                    size={19}
                    color={isFavorite ? colors.statusOver : colors.textSecondary}
                    fill={isFavorite ? colors.statusOver : 'transparent'}
                  />
                </GlassCard>
              </Pressable>
              <Pressable
                onPress={handleDeleteMeal}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('mealDetail.deleteMeal')}
                style={({ pressed }) => ({
                  transform: [{ scale: pressed ? 0.92 : 1 }],
                })}
              >
                <GlassCard
                  strong
                  blurOnAndroid
                  radius={RADII.pill}
                  contentStyle={styles.headerPillBtn}
                >
                  <Trash2 size={18} color={colors.statusOver} />
                </GlassCard>
              </Pressable>
            </View>
          </View>

          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <BentoEntrance index={0}>
              <View
                style={[
                  styles.heroCard,
                  { borderColor: colors.glassBorder },
                ]}
              >
                {thumbValid && resolvedThumbUri ? (
                  <>
                    <Image
                      source={{ uri: resolvedThumbUri }}
                      style={StyleSheet.absoluteFill}
                      resizeMode="cover"
                      onError={() => setThumbValid(false)}
                    />
                    <LinearGradient
                      colors={[
                        'rgba(4, 18, 24, 0.55)',
                        'rgba(4, 18, 24, 0.82)',
                      ]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 0, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                  </>
                ) : (
                  <LinearGradient
                    colors={
                      isDark
                        ? ['rgba(16, 185, 129, 0.28)', 'rgba(14, 116, 144, 0.30)']
                        : ['rgba(16, 185, 129, 0.20)', 'rgba(14, 165, 233, 0.20)']
                    }
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={StyleSheet.absoluteFill}
                  />
                )}
                <View style={styles.heroContent}>
                  {editingTitle ? (
                    <TextInput
                      value={title}
                      onChangeText={setTitle}
                      onBlur={() => setEditingTitle(false)}
                      autoFocus
                      returnKeyType="done"
                      onSubmitEditing={() => setEditingTitle(false)}
                      placeholder={t('review.mealTitleLabel')}
                      placeholderTextColor={
                        thumbValid ? 'rgba(255,255,255,0.6)' : colors.textSecondary
                      }
                      style={[
                        styles.heroTitleInput,
                        {
                          color: thumbValid ? '#FFFFFF' : colors.textPrimary,
                          borderBottomColor: colors.brandPrimary,
                        },
                      ]}
                    />
                  ) : (
                    <Pressable
                      onPress={() => {
                        hapticSelection();
                        setEditingTitle(true);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={t('review.mealTitleLabel')}
                      style={styles.heroTitleRow}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.heroTitle,
                          {
                            color: thumbValid
                              ? '#A7F3D0'
                              : colors.brandPrimary,
                          },
                        ]}
                      >
                        {title.trim() || meal.title}
                      </Text>
                      <Pencil
                        size={12}
                        color={
                          thumbValid ? 'rgba(255,255,255,0.65)' : colors.textSecondary
                        }
                      />
                    </Pressable>
                  )}

                  <View style={styles.heroKcalRow}>
                    <Text
                      style={[
                        styles.heroKcalVal,
                        tabularNums(),
                        { color: thumbValid ? '#FFFFFF' : colors.textPrimary },
                      ]}
                    >
                      {Math.round(totals.totalCalories)}
                    </Text>
                    <Text
                      style={[
                        styles.heroKcalUnit,
                        {
                          color: thumbValid
                            ? 'rgba(255,255,255,0.7)'
                            : colors.textSecondary,
                        },
                      ]}
                    >
                      {t('common.kcal')}
                    </Text>
                  </View>

                  <Pressable
                    onPress={() => {
                      hapticSelection();
                      setShowDateTime((prev) => !prev);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('mealDetail.loggedAt')}
                    style={styles.heroMetaRow}
                  >
                    <Text
                      style={[
                        styles.heroMeta,
                        tabularNums(),
                        {
                          color: thumbValid
                            ? 'rgba(255,255,255,0.85)'
                            : colors.textSecondary,
                        },
                      ]}
                    >
                      {t(`today.${mealType}`)} · {metaDateLabel} {formatTime12Hour(timeText, locale)}
                    </Text>
                    <Pencil
                      size={11}
                      color={
                        thumbValid ? 'rgba(255,255,255,0.6)' : colors.textSecondary
                      }
                    />
                  </Pressable>

                  <View style={styles.macroTilesRow}>
                    {(
                      [
                        ['common.protein', totals.totalProteinG, colors.macroProtein],
                        ['common.carbs', totals.totalCarbsG, colors.macroCarbs],
                        ['common.fat', totals.totalFatG, colors.macroFat],
                      ] as const
                    ).map(([labelKey, value, color]) => (
                      <View
                        key={labelKey}
                        style={[
                          styles.macroTile,
                          {
                            backgroundColor: thumbValid
                              ? 'rgba(255,255,255,0.10)'
                              : colors.glassInner,
                            borderColor: thumbValid
                              ? 'rgba(255,255,255,0.16)'
                              : colors.glassBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.macroTileVal,
                            tabularNums(),
                            { color },
                          ]}
                        >
                          {value}g
                        </Text>
                        <Text
                          style={[
                            styles.macroTileLbl,
                            {
                              color: thumbValid
                                ? 'rgba(255,255,255,0.75)'
                                : colors.textSecondary,
                            },
                          ]}
                        >
                          {t(labelKey)}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {(totals.totalSugarG !== null ||
                    totals.totalSodiumMg !== null) && (
                    <Text
                      style={[
                        styles.heroSource,
                        {
                          color: thumbValid
                            ? 'rgba(255,255,255,0.85)'
                            : colors.textSecondary,
                        },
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

                  <Text
                    style={[
                      styles.heroSource,
                      {
                        color: thumbValid
                          ? 'rgba(255,255,255,0.55)'
                          : colors.textSecondary,
                      },
                    ]}
                  >
                    {t(mapSourceBadgeKey(meal.sourceType))}
                    {meal.photoLocalUri && !thumbValid
                      ? ` · ${t('mealDetail.missingPhoto')}`
                      : ''}
                  </Text>
                </View>
              </View>
            </BentoEntrance>

            <BentoEntrance index={1}>
              <View style={styles.mealTypesRow}>
                {MEAL_TYPES.map((mt) => {
                  const active = mealType === mt;
                  return (
                    <Pressable
                      key={mt}
                      onPress={() => {
                        hapticSelection();
                        setMealType(mt);
                      }}
                      style={({ pressed }) => [
                        styles.mealTypeChip,
                        {
                          backgroundColor: active
                            ? colors.brandPrimary
                            : colors.glassSurface,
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

              {showDateTime && (
                <View style={[styles.dateTimeGrid, styles.dateTimeExpanded]}>
                  <View style={styles.dateTimeCol}>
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
              )}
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
                  { opacity: pressed ? 0.7 : 1 },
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


            {isRefining && (
              <AiScanningOverlay
                mode="text"
                compact
                stageLabel={t('review.refining')}
              />
            )}

            <BentoEntrance index={2}>
              <GlassCard radius={RADII.xl} contentStyle={styles.itemsCard}>
                {items.map((item, index) => (
                  <View
                    key={`${index}-${item.id ?? 'item'}`}
                    style={
                      index > 0
                        ? [
                            styles.itemDivider,
                            { borderTopColor: colors.glassBorder },
                          ]
                        : undefined
                    }
                  >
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
                  </View>
                ))}
              </GlassCard>
            </BentoEntrance>

            {noteEditing ? (
              <TextInput
                value={userNote}
                onChangeText={setUserNote}
                onBlur={() => setNoteEditing(false)}
                autoFocus
                multiline
                placeholder={t('trends.notePlaceholder')}
                placeholderTextColor={colors.textSecondary}
                style={[
                  styles.noteInput,
                  {
                    backgroundColor: colors.glassInner,
                    color: colors.textPrimary,
                    borderColor: colors.glassBorder,
                  },
                ]}
              />
            ) : userNote.trim().length > 0 ? (
              <Pressable
                onPress={() => setNoteEditing(true)}
                accessibilityRole="button"
                accessibilityLabel={t('mealDetail.addNote')}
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
                style={styles.addNoteRow}
              >
                <Plus size={14} color={colors.textSecondary} />
                <Text
                  style={[styles.addNoteText, { color: colors.textSecondary }]}
                >
                  {t('mealDetail.addNote')}
                </Text>
              </Pressable>
            )}

            <BentoEntrance index={3 + items.length}>
              <GlassCard radius={RADII.xl} contentStyle={styles.card}>

                {bannerError && (
                  <StatusBanner
                    kind={bannerError.kind}
                    detail={bannerError.detail}
                    canRetry={
                      !quotaExhausted &&
                      hasValidAiConsent &&
                      !isRefining &&
                      !saving &&
                      refineInstruction.trim().length > 0
                    }
                    onRetry={
                      !quotaExhausted &&
                      hasValidAiConsent &&
                      !isRefining &&
                      !saving &&
                      refineInstruction.trim().length > 0
                        ? () => void executeRefine()
                        : undefined
                    }
                    onDismiss={() => setBannerError(null)}
                  />
                )}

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

                <Text
                  style={[
                    styles.refineDisclosureText,
                    { color: colors.textSecondary },
                  ]}
                >
                  {meal.photoLocalUri
                    ? t('review.refineSavedPhotoAttachNotice')
                    : t('review.refineTextOnlyNotice')}
                </Text>

                <View style={styles.refineRow}>
                  <TextInput
                    value={refineInstruction}
                    onChangeText={setRefineInstruction}
                    placeholder={t('review.refinePlaceholder')}
                    placeholderTextColor={colors.textSecondary}
                    editable={!isRefining && !saving && !quotaExhausted}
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
                      saving ||
                      quotaExhausted ||
                      refineInstruction.trim().length === 0
                    }
                    style={({ pressed }) => [
                      styles.refineBtn,
                      {
                        backgroundColor:
                          refineInstruction.trim().length > 0 &&
                          !isRefining &&
                          !saving &&
                          !quotaExhausted
                            ? colors.brandPrimarySoft
                            : colors.glassInner,
                        borderColor:
                          refineInstruction.trim().length > 0 &&
                          !isRefining &&
                          !saving &&
                          !quotaExhausted
                            ? colors.brandPrimary
                            : colors.glassBorder,
                        opacity: pressed ? 0.85 : 1,
                        transform: [{ scale: pressed ? 0.95 : 1 }],
                      },
                    ]}
                  >
                    {isRefining ? (
                      <ActivityIndicator
                        size="small"
                        color={colors.brandPrimary}
                      />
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
              </GlassCard>
            </BentoEntrance>

          </ScrollView>

          {(isDirty || validationError) && (
          <View
            style={[
              styles.footer,
              {
                backgroundColor: colors.glassSurfaceStrong,
                borderTopColor: colors.glassBorder,
              },
            ]}
          >
            {validationError && (
              <Text style={[styles.errorText, { color: colors.statusOver }]}>
                {validationError}
              </Text>
            )}

            <Pressable
              onPress={() => {
                hapticMedium();
                void handleSaveChanges();
              }}
              disabled={saving || isRefining}
              style={({ pressed }) => [
                styles.saveBtnWrap,
                {
                  opacity: pressed || saving || isRefining ? 0.85 : 1,
                  transform: [
                    { scale: pressed && !saving && !isRefining ? 0.97 : 1 },
                  ],
                },
              ]}
            >
              <LinearGradient
                colors={[colors.brandPrimary, colors.brandSecondary]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.saveBtn}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={colors.textInverse} />
                ) : (
                  <Check size={18} color={colors.textInverse} />
                )}
                <Text style={[styles.saveBtnText, { color: colors.textInverse }]}>
                  {saving ? t('review.saving') : t('mealDetail.saveChanges')}
                </Text>
              </LinearGradient>
            </Pressable>
          </View>
          )}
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

export default function MealDetailScreen() {
  return <MealDetailScreenContent />;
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
    paddingHorizontal: 12,
    paddingTop: SPACING.xs,
    paddingBottom: SPACING.sm,
  },
  headerPillBtn: {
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
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
    paddingBottom: SPACING.xxxl,
  },
  heroKcalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SPACING.xs,
  },
  heroKcalVal: {
    fontSize: 52,
    fontWeight: '900',
    lineHeight: 58,
    letterSpacing: -1.5,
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
  noteInput: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontSize: 14,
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
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.lg,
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
    fontSize: 16,
    fontWeight: '700',
  },
  addItemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
  },
  addItemText: {
    fontSize: 12,
    fontWeight: '700',
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
  },
  refineNoteBox: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.xs + 3,
  },
  refineNoteText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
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
  footer: {
    padding: SPACING.md,
    borderTopWidth: 1,
    gap: SPACING.sm,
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
  heroCard: {
    borderRadius: RADII.xxl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  heroContent: {
    padding: SPACING.xl,
    gap: SPACING.sm,
  },
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  heroTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  heroTitleInput: {
    fontSize: 15,
    fontWeight: '700',
    borderBottomWidth: 1,
    paddingVertical: 2,
    alignSelf: 'stretch',
  },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  heroMeta: {
    fontSize: 14,
    fontWeight: '500',
  },
  heroSource: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  dateTimeExpanded: {
    marginTop: SPACING.sm,
  },
  itemsCard: {
    paddingVertical: SPACING.xs,
  },
  itemDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  addNoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: SPACING.xs,
    paddingHorizontal: 2,
  },
  addNoteText: {
    fontSize: 14,
    fontWeight: '500',
  },
  noteText: {
    fontSize: 14,
    lineHeight: 20,
    paddingHorizontal: 2,
  },
});
