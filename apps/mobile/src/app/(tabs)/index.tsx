import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Flame, Plus } from 'lucide-react-native';
import {
  calculateStreak,
  type DailyCalorieSummary,
  type Meal,
} from '@calos/shared';
import { AmbientGlassBackdrop } from '../../components/AmbientGlassBackdrop';
import { BentoEntrance } from '../../components/BentoEntrance';
import {
  CalorieRing,
  GOAL_ACHIEVED_TOAST_KEY,
} from '../../components/CalorieRing';
import { FrequentMealsRow } from '../../components/FrequentMealsRow';
import { GlassCard } from '../../components/GlassCard';
import { MacroProgressBar } from '../../components/MacroProgressBar';
import { MealCard } from '../../components/MealCard';
import { WeekStrip } from '../../components/WeekStrip';
import {
  getDailySummaries,
  getMealById,
  getMealsByDate,
  toggleFavorite,
  type DailyNutritionSummary,
} from '../../db/repositories/mealsRepo';
import {
  hapticMedium,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../../services/haptics';
import { copyMealToNow, logFrequentMeal } from '../../services/favorite-log';
import {
  getFrequentMeals,
  hideFrequentMeal,
  unhideFrequentMeal,
  mergeFrequentMealsPreservingOrder,
  type FrequentMeal,
} from '../../services/frequent-meals';
import {
  resolveThumbnailUri,
  saveMealThumbnail,
} from '../../services/image-service';
import { UNDO_DELETE_WINDOW_MS } from '../../services/soft-delete';
import { getLocalDateKey, useAppStore } from '../../store/useAppStore';
import { useMealDeleteStore } from '../../store/useMealDeleteStore';
import { useTabBarStore } from '../../store/useTabBarStore';
import { useToastStore } from '../../store/useToastStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  MOTION_SPRING_SNAP,
  RADII,
  SPACING,
  TYPOGRAPHY,
  tabularNums,
} from '../../theme/tokens';

const UNDO_DELETE_DELAY_MS = UNDO_DELETE_WINDOW_MS;

const WEEKDAY_NAMES_ZH = [
  '星期日',
  '星期一',
  '星期二',
  '星期三',
  '星期四',
  '星期五',
  '星期六',
] as const;

const WEEKDAY_NAMES_EN = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
] as const;

function formatHeaderEyebrowDate(dateKey: string, locale: string): string {
  const parts = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return dateKey;
  }
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (locale.startsWith('zh')) {
    return `${m}月${d}日 · ${WEEKDAY_NAMES_ZH[dt.getUTCDay()]}`;
  }
  const monthShort = dt.toLocaleDateString('en-US', {
    month: 'short',
    timeZone: 'UTC',
  });
  return `${monthShort} ${d} · ${WEEKDAY_NAMES_EN[dt.getUTCDay()]}`;
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const parts = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return getLocalDateKey();
  }
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yyyy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export default function TodayScreen() {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();

  const db = useAppStore((s) => s.db);
  const profile = useAppStore((s) => s.profile);
  const selectedDateKey = useAppStore((s) => s.selectedDateKey);
  const dataVersion = useAppStore((s) => s.dataVersion);
  const setSelectedDateKey = useAppStore((s) => s.setSelectedDateKey);
  const bumpDataVersion = useAppStore((s) => s.bumpDataVersion);
  const reportTabBarScroll = useTabBarStore((s) => s.reportScroll);
  const expandTabBar = useTabBarStore((s) => s.expand);
  const showToast = useToastStore((s) => s.showToast);

  const [meals, setMeals] = useState<Meal[]>([]);
  const [dailySummaries, setDailySummaries] = useState<DailyNutritionSummary[]>(
    []
  );
  const [loading, setLoading] = useState(true);
  const [loadedDateKey, setLoadedDateKey] = useState<string | null>(null);
  const [todayKey, setTodayKey] = useState(() => getLocalDateKey());
  const [stickyVisible, setStickyVisible] = useState(false);
  const inFlightDeleteMap = useMealDeleteStore((s) => s.inFlightDeleteMap);
  // Only one meal card swipe-open at a time (UX Quick Wins #3).
  const [openMealId, setOpenMealId] = useState<string | null>(null);
  const copyingIdsRef = useRef<Set<string>>(new Set());
  // Frequent row: cards keep their on-screen order after a one-tap
  // log (count +1 in place); a full re-rank happens on next focus.
  const [frequentCards, setFrequentCards] = useState<FrequentMeal[]>([]);
  const [frequentLoaded, setFrequentLoaded] = useState(false);
  const frequentLoadedRef = useRef(false);
  const [loggingFrequentKeys, setLoggingFrequentKeys] =
    useState<ReadonlySet<string>>(() => new Set());
  const loggingFrequentKeysRef = useRef<Set<string>>(new Set());
  // dataVersion bumps caused by a frequent log/undo already updated
  // the cards locally; skip the reload they would trigger so the
  // row does not re-sort under the user's finger.
  const suppressFrequentForVersionRef = useRef<number | null>(null);
  // Invalidates in-flight frequent loads when a local card update
  // (log / undo / hide) lands first, so a stale query result cannot
  // resurrect a hidden card or re-sort the row after a log.
  const frequentLoadSeqRef = useRef(0);
  const prevSelectedDateKeyRef = useRef(selectedDateKey);
  const scrollRef = useRef<Animated.ScrollView | null>(null);

  useEffect(() => {
    if (prevSelectedDateKeyRef.current !== selectedDateKey) {
      prevSelectedDateKeyRef.current = selectedDateKey;
      useToastStore.getState().dismissToastByKey(GOAL_ACHIEVED_TOAST_KEY);
    }
  }, [selectedDateKey]);

  const scrollY = useSharedValue(0);
  const lastReportedScrollY = useSharedValue(0);
  const heroShiftX = useSharedValue(0);

  useFocusEffect(
    useCallback(() => {
      expandTabBar();
      const latest = getLocalDateKey();
      setTodayKey((prev) => (prev === latest ? prev : latest));
    }, [expandTabBar])
  );

  // Soft-delete sweep (UX Quick Wins #3): hard-delete meals whose
  // 5s undo window already expired — including after an app restart
  // or a long backgrounding inside the window — and schedule the
  // next purge for any meal still inside its window. Soft-deleted
  // rows are hidden by every read query meanwhile, and their
  // thumbnails are only removed here, at purge time.
  const sweepSoftDeleted = useCallback(async () => {
    if (!db) {
      return;
    }
    await useMealDeleteStore.getState().sweepExpiredSoftDeletes({
      db,
      bumpDataVersion,
    });
  }, [db, bumpDataVersion]);

  useFocusEffect(
    useCallback(() => {
      void sweepSoftDeleted();
    }, [sweepSoftDeleted])
  );

  // Frequent row loading. 'ranked' is the full count/recency sort,
  // applied when Today gains focus; 'preserve' refreshes counts and
  // latest-meal data after edits elsewhere on this screen without
  // moving cards the user is looking at.
  const loadFrequent = useCallback(
    async (mode: 'ranked' | 'preserve') => {
      if (!db) {
        return;
      }
      const seq = frequentLoadSeqRef.current + 1;
      frequentLoadSeqRef.current = seq;
      try {
        const excludeIds = useMealDeleteStore.getState().getHiddenMealIds();
        const fresh = await getFrequentMeals(db, new Date(), excludeIds);
        if (seq !== frequentLoadSeqRef.current) {
          return;
        }
        setFrequentCards((prev) =>
          mode === 'ranked' || !frequentLoadedRef.current
            ? fresh
            : mergeFrequentMealsPreservingOrder(prev, fresh)
        );
      } catch {
        // Keep whatever is on screen; first load falls to empty hint.
      } finally {
        frequentLoadedRef.current = true;
        setFrequentLoaded(true);
      }
    },
    [db]
  );

  useFocusEffect(
    useCallback(() => {
      void loadFrequent('ranked');
    }, [loadFrequent])
  );

  useEffect(() => {
    if (suppressFrequentForVersionRef.current === dataVersion) {
      suppressFrequentForVersionRef.current = null;
      return;
    }
    if (!frequentLoadedRef.current) {
      return;
    }
    void loadFrequent('preserve');
  }, [dataVersion, loadFrequent]);

  const yesterdayKey = shiftDateKey(todayKey, -1);

  useEffect(() => {
    if (!db) {
      return;
    }
    let cancelled = false;
    void Promise.all([
      getMealsByDate(db, selectedDateKey),
      getDailySummaries(db),
    ])
      .then(([rows, summaries]) => {
        if (!cancelled) {
          const isPending = useMealDeleteStore.getState().isPendingOrCommitting;
          const filtered = rows.filter((row) => !isPending(row.id));
          setMeals(filtered);
          setDailySummaries(summaries);
          setLoadedDateKey(selectedDateKey);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMeals([]);
          setLoadedDateKey(selectedDateKey);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [db, selectedDateKey, dataVersion]);

  const adjustedSummaries = useMemo<DailyCalorieSummary[]>(() => {
    const inFlightList = Object.values(inFlightDeleteMap);
    if (inFlightList.length === 0) {
      return dailySummaries;
    }

    const deltas = new Map<string, { cal: number; count: number }>();
    for (const meal of inFlightList) {
      const prev = deltas.get(meal.dateKey) ?? { cal: 0, count: 0 };
      deltas.set(meal.dateKey, {
        cal: prev.cal + meal.totalCalories,
        count: prev.count + 1,
      });
    }

    return dailySummaries
      .map((row) => {
        const delta = deltas.get(row.dateKey);
        if (!delta) {
          return row;
        }
        return {
          ...row,
          totalCalories: Math.max(0, row.totalCalories - delta.cal),
          mealCount: Math.max(0, row.mealCount - delta.count),
        };
      })
      .filter((row) => row.mealCount > 0);
  }, [dailySummaries, inFlightDeleteMap]);

  const summariesByDate = useMemo(() => {
    const map = new Map<string, DailyCalorieSummary>();
    for (const row of adjustedSummaries) {
      map.set(row.dateKey, row);
    }
    return map;
  }, [adjustedSummaries]);

  const streak = useMemo(() => {
    return calculateStreak({
      dailySummaries: adjustedSummaries,
      targetCalories: profile?.targetCalories ?? 2000,
      todayDateKey: todayKey,
    });
  }, [adjustedSummaries, profile?.targetCalories, todayKey]);

  const totals = useMemo(() => {
    let calories = 0;
    let protein = 0;
    let carbs = 0;
    let fat = 0;
    // Sugar/sodium: sum of known (label) meals only; null when none known,
    // unknown meals are never counted as 0.
    let sugar: number | null = null;
    let sodium: number | null = null;
    let sugarKnown = 0;
    let sodiumKnown = 0;
    for (const meal of meals) {
      calories += meal.totalCalories;
      protein += meal.totalProteinG;
      carbs += meal.totalCarbsG;
      fat += meal.totalFatG;
      if (meal.totalSugarG !== null && meal.totalSugarG !== undefined) {
        sugar = (sugar ?? 0) + meal.totalSugarG;
        sugarKnown += 1;
      }
      if (meal.totalSodiumMg !== null && meal.totalSodiumMg !== undefined) {
        sodium = (sodium ?? 0) + meal.totalSodiumMg;
        sodiumKnown += 1;
      }
    }
    return {
      calories,
      protein,
      carbs,
      fat,
      sugar: sugar === null ? null : Math.round(sugar * 10) / 10,
      sodium: sodium === null ? null : Math.round(sodium),
      sugarKnown,
      sodiumKnown,
    };
  }, [meals]);

  const sortedMeals = useMemo(() => {
    return [...meals].sort((a, b) => a.eatenAt.localeCompare(b.eatenAt));
  }, [meals]);

  const dateEyebrowLabel = useMemo(() => {
    return formatHeaderEyebrowDate(selectedDateKey, profile?.locale ?? 'zh-TW');
  }, [selectedDateKey, profile?.locale]);

  const dateDisplayLabel = useMemo(() => {
    if (selectedDateKey === todayKey) {
      return `${t('common.today')} · ${selectedDateKey}`;
    }
    if (selectedDateKey === yesterdayKey) {
      return `${t('common.yesterday')} · ${selectedDateKey}`;
    }
    return selectedDateKey;
  }, [selectedDateKey, todayKey, yesterdayKey, t]);

  const handleToggleFavorite = useCallback(
    async (meal: Meal) => {
      if (!db) {
        return;
      }
      const nextFav = !meal.isFavorite;
      setMeals((prev) =>
        prev.map((m) => (m.id === meal.id ? { ...m, isFavorite: nextFav } : m))
      );
      await toggleFavorite(db, meal.id);
      showToast({
        message: nextFav
          ? t('today.favoriteAdded')
          : t('today.favoriteRemoved'),
        tone: nextFav ? 'success' : 'default',
        durationMs: 1800,
      });
      bumpDataVersion();
    },
    [db, bumpDataVersion, showToast, t]
  );

  const handleDeleteMeal = useCallback(
    (meal: Meal) => {
      if (!db || useMealDeleteStore.getState().isPendingOrCommitting(meal.id)) {
        return;
      }
      setOpenMealId((prev) => (prev === meal.id ? null : prev));
      setMeals((prev) => prev.filter((m) => m.id !== meal.id));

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
        onAfterSoftDelete: () => {
          void loadFrequent('preserve');
        },
        onAfterRestore: (restoredMeal) => {
          void loadFrequent('preserve');
          if (restoredMeal.dateKey === selectedDateKey) {
            setMeals((prev) =>
              prev.some((m) => m.id === restoredMeal.id)
                ? prev
                : [...prev, restoredMeal].sort((a, b) =>
                    a.eatenAt.localeCompare(b.eatenAt)
                  )
            );
          }
        },
        onRollback: () => {
          if (meal.dateKey === selectedDateKey) {
            setMeals((prev) =>
              prev.some((m) => m.id === meal.id)
                ? prev
                : [...prev, meal].sort((a, b) =>
                    a.eatenAt.localeCompare(b.eatenAt)
                  )
            );
          }
        },
      });
    },
    [db, bumpDataVersion, loadFrequent, selectedDateKey, t]
  );

  // Swipe copy (UX Quick Wins #3): duplicate at the current time,
  // original portions + copied thumbnail, no AI quota.
  const handleCopyMeal = useCallback(
    async (meal: Meal) => {
      if (!db || copyingIdsRef.current.has(meal.id)) {
        return;
      }
      copyingIdsRef.current.add(meal.id);
      setOpenMealId((prev) => (prev === meal.id ? null : prev));
      try {
        await copyMealToNow(db, meal, {
          copyPhoto: async (sourceRelativePath, newMealId) => {
            const resolved = resolveThumbnailUri(sourceRelativePath);
            return resolved
              ? saveMealThumbnail(resolved, newMealId)
              : null;
          },
        });
        bumpDataVersion();
        hapticSuccess();
        showToast({
          message: t('today.mealCopied', { title: meal.title }),
          tone: 'success',
          durationMs: 2200,
        });
      } catch {
        hapticWarning();
        showToast({
          message: t('today.copyFailed'),
          tone: 'warning',
          durationMs: 2600,
        });
      } finally {
        copyingIdsRef.current.delete(meal.id);
      }
    },
    [db, bumpDataVersion, showToast, t]
  );

  // Frequent undo: the just-logged clone goes through the same
  // soft-delete mechanism as swipe delete (hidden now, thumbnail
  // kept, hard purge after the 5s window) and the card recomputes
  // from valid records in place so chained undos never leave stale ids.
  const handleUndoFrequentLog = useCallback(
    (clone: Meal) => {
      if (!db || useMealDeleteStore.getState().isPendingOrCommitting(clone.id)) {
        return;
      }
      suppressFrequentForVersionRef.current = null;
      setMeals((prev) => prev.filter((m) => m.id !== clone.id));

      useMealDeleteStore.getState().scheduleSoftDelete({
        db,
        meal: clone,
        silent: true,
        failedMessage: t('today.deleteFailed'),
        bumpDataVersion,
        onAfterSoftDelete: () => {
          void loadFrequent('preserve');
        },
        onRollback: () => {
          if (clone.dateKey === selectedDateKey) {
            setMeals((prev) =>
              prev.some((m) => m.id === clone.id)
                ? prev
                : [...prev, clone].sort((a, b) =>
                    a.eatenAt.localeCompare(b.eatenAt)
                  )
            );
          }
          void loadFrequent('preserve');
        },
      });
      void loadFrequent('preserve');
    },
    [db, bumpDataVersion, loadFrequent, selectedDateKey, t]
  );

  // Frequent one-tap log: clone the group's most recent meal into
  // today at the current time. No page jump, no AI quota; the card
  // updates in place (count +1, last: today) without re-sorting.
  const handleLogFrequent = useCallback(
    async (card: FrequentMeal) => {
      if (!db || loggingFrequentKeysRef.current.has(card.key)) {
        return;
      }
      frequentLoadSeqRef.current += 1;
      loggingFrequentKeysRef.current.add(card.key);
      setLoggingFrequentKeys(new Set(loggingFrequentKeysRef.current));
      try {
        const isHidden = useMealDeleteStore.getState().isPendingOrCommitting;
        let latestCard: FrequentMeal | undefined;
        let source = isHidden(card.latestMealId)
          ? null
          : await getMealById(db, card.latestMealId);
        if (!source) {
          const excludeIds = useMealDeleteStore.getState().getHiddenMealIds();
          const refreshed = await getFrequentMeals(db, new Date(), excludeIds);
          latestCard = refreshed.find((entry) => entry.key === card.key);
          if (latestCard) {
            source = await getMealById(db, latestCard.latestMealId);
          }
        }
        if (!source) {
          throw new Error('frequent source meal missing');
        }
        const clone = await logFrequentMeal(db, source, {
          copyPhoto: async (sourceRelativePath, newMealId) => {
            const resolved = resolveThumbnailUri(sourceRelativePath);
            return resolved
              ? saveMealThumbnail(resolved, newMealId)
              : null;
          },
        });
        const baseCard = latestCard ?? card;
        frequentLoadSeqRef.current += 1;
        setFrequentCards((prev) =>
          prev.map((entry) =>
            entry.key === card.key
              ? {
                  ...entry,
                  count: baseCard.count + 1,
                  lastEatenAt: clone.eatenAt,
                  lastDateKey: clone.dateKey,
                  latestMealId: clone.id,
                  title: clone.title,
                  totalCalories: clone.totalCalories,
                  photoLocalUri: clone.photoLocalUri,
                  mealType: clone.mealType,
                  // isFavorite stays as shown: the clone itself is
                  // not favorited, but the meal it came from may be.
                }
              : entry
          )
        );
        suppressFrequentForVersionRef.current =
          useAppStore.getState().dataVersion + 1;
        bumpDataVersion();
        hapticSuccess();
        showToast({
          key: `frequent-log:${clone.id}`,
          message: t('frequent.loggedToast', {
            title: clone.title,
            kcal: Math.round(clone.totalCalories),
          }),
          tone: 'success',
          actionLabel: t('common.undo'),
          durationMs: UNDO_DELETE_DELAY_MS,
          onAction: () => handleUndoFrequentLog(clone),
        });
      } catch {
        hapticWarning();
        showToast({
          message: t('frequent.logFailed'),
          tone: 'warning',
          durationMs: 2600,
        });
      } finally {
        loggingFrequentKeysRef.current.delete(card.key);
        setLoggingFrequentKeys(new Set(loggingFrequentKeysRef.current));
      }
    },
    [db, bumpDataVersion, handleUndoFrequentLog, showToast, t]
  );

  const handleAddFrequentFavorite = useCallback(
    async (card: FrequentMeal) => {
      if (!db) {
        return;
      }
      try {
        const updated = await toggleFavorite(db, card.latestMealId, true);
        if (!updated) {
          throw new Error('frequent source meal missing');
        }
        setFrequentCards((prev) =>
          prev.map((entry) =>
            entry.key === card.key ? { ...entry, isFavorite: true } : entry
          )
        );
        hapticSuccess();
        showToast({
          message: t('today.favoriteAdded'),
          tone: 'success',
          durationMs: 1800,
        });
        bumpDataVersion();
      } catch {
        hapticWarning();
        showToast({
          message: t('frequent.favoriteFailed'),
          tone: 'warning',
          durationMs: 2600,
        });
      }
    },
    [db, bumpDataVersion, showToast, t]
  );

  // Undo a frequent hide within the toast window: drop the key
  // from the hidden list and put the card back where it was.
  const handleUndoHideFrequent = useCallback(
    async (card: FrequentMeal, index: number) => {
      if (!db) {
        return;
      }
      frequentLoadSeqRef.current += 1;
      try {
        await unhideFrequentMeal(db, card.key);
        setFrequentCards((prev) => {
          if (prev.some((entry) => entry.key === card.key)) {
            return prev;
          }
          const next = [...prev];
          next.splice(Math.min(index, next.length), 0, card);
          return next;
        });
        hapticSuccess();
      } catch {
        hapticWarning();
        showToast({
          message: t('frequent.unhideFailed'),
          tone: 'warning',
          durationMs: 2600,
        });
      }
    },
    [db, showToast, t]
  );

  const handleHideFrequent = useCallback(
    async (card: FrequentMeal) => {
      if (!db) {
        return;
      }
      frequentLoadSeqRef.current += 1;
      const index = frequentCards.findIndex((entry) => entry.key === card.key);
      try {
        await hideFrequentMeal(db, card.key);
        setFrequentCards((prev) =>
          prev.filter((entry) => entry.key !== card.key)
        );
        hapticSuccess();
        showToast({
          message: t('frequent.hiddenToast'),
          tone: 'success',
          actionLabel: t('common.undo'),
          durationMs: UNDO_DELETE_DELAY_MS,
          onAction: () =>
            void handleUndoHideFrequent(card, index < 0 ? 0 : index),
        });
      } catch {
        hapticWarning();
        showToast({
          message: t('frequent.hideFailed'),
          tone: 'warning',
          durationMs: 2600,
        });
      }
    },
    [db, frequentCards, handleUndoHideFrequent, showToast, t]
  );

  const handleSelectDateKey = useCallback(
    (nextKey: string) => {
      if (nextKey !== selectedDateKey) {
        useToastStore.getState().dismissToastByKey(GOAL_ACHIEVED_TOAST_KEY);
      }
      setSelectedDateKey(nextKey);
    },
    [selectedDateKey, setSelectedDateKey]
  );

  const handleSwipeDateShift = useCallback(
    (deltaDays: number) => {
      const nextKey = shiftDateKey(selectedDateKey, deltaDays);
      if (deltaDays > 0 && nextKey > todayKey) {
        if (selectedDateKey >= todayKey) {
          return;
        }
        hapticSelection();
        handleSelectDateKey(todayKey);
        return;
      }
      hapticSelection();
      handleSelectDateKey(nextKey);
    },
    [selectedDateKey, todayKey, handleSelectDateKey]
  );

  const heroSwipeGesture = usePanGesture({
    activeOffsetX: [-24, 24],
    failOffsetY: [-16, 16],
    onUpdate: (event) => {
      'worklet';
      if (!reducedMotion) {
        heroShiftX.value = Math.max(
          -28,
          Math.min(28, event.translationX * 0.25)
        );
      }
    },
    onDeactivate: (event) => {
      'worklet';
      heroShiftX.value = withSpring(0, MOTION_SPRING_SNAP);
      if (event.canceled) {
        return;
      }
      if (event.translationX < -52 || event.velocityX < -420) {
        scheduleOnRN(handleSwipeDateShift, 1);
      } else if (event.translationX > 52 || event.velocityX > 420) {
        scheduleOnRN(handleSwipeDateShift, -1);
      }
    },
  });

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });

  useAnimatedReaction(
    () => scrollY.value > 210,
    (isVisible, prevVisible) => {
      if (isVisible !== prevVisible) {
        scheduleOnRN(setStickyVisible, isVisible);
      }
    }
  );

  useAnimatedReaction(
    () => scrollY.value,
    (y) => {
      const shouldReportTop = y <= 24 && lastReportedScrollY.value > 24;
      const shouldReportDelta = Math.abs(y - lastReportedScrollY.value) >= 12;
      if (shouldReportTop || shouldReportDelta) {
        lastReportedScrollY.value = y;
        scheduleOnRN(reportTabBarScroll, y);
      }
    }
  );

  const stickyHeaderStyle = useAnimatedStyle(() => {
    const opacity = interpolate(
      scrollY.value,
      [175, 225],
      [0, 1],
      Extrapolation.CLAMP
    );
    const translateY = interpolate(
      scrollY.value,
      [175, 225],
      [-14, 0],
      Extrapolation.CLAMP
    );
    return {
      opacity,
      transform: [{ translateY }],
    };
  });

  const heroPanStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: heroShiftX.value }],
  }));

  if (!profile) {
    return null;
  }

  const targetCalories = Math.max(1, profile.targetCalories);
  const isOver = totals.calories > targetCalories;
  const stickyKcalValue = Math.round(
    isOver
      ? totals.calories - targetCalories
      : Math.max(0, targetCalories - totals.calories)
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <AmbientGlassBackdrop />

      {/* Collapsible Sticky Glass Header on Scroll */}
      <Animated.View
        pointerEvents={stickyVisible ? 'auto' : 'none'}
        style={[
          styles.stickyContainer,
          { top: insets.top + 6 },
          stickyHeaderStyle,
        ]}
      >
        <Pressable
          onPress={() => {
            hapticSelection();
            scrollRef.current?.scrollTo({ y: 0, animated: true });
          }}
        >
          <GlassCard
            variant="glass"
            strong
            radius={RADII.pill}
            contentStyle={styles.stickyContent}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.stickyDateText,
                tabularNums(),
                { color: colors.textPrimary },
              ]}
            >
              {dateDisplayLabel}
            </Text>
            <View
              style={[
                styles.stickyKcalPill,
                {
                  backgroundColor: isOver
                    ? colors.statusOverSoft
                    : colors.brandPrimarySoft,
                },
              ]}
            >
              <Text
                style={[
                  styles.stickyKcalText,
                  tabularNums(),
                  { color: isOver ? colors.statusOver : colors.brandPrimary },
                ]}
              >
                {isOver ? t('today.overBy') : t('today.remaining')}{' '}
                {stickyKcalValue} {t('common.kcal')}
              </Text>
            </View>
          </GlassCard>
        </Pressable>
      </Animated.View>

      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <Animated.ScrollView
          ref={scrollRef}
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          contentContainerStyle={styles.container}
          showsVerticalScrollIndicator={false}
        >
          <BentoEntrance index={0}>
            <View style={styles.headerRow}>
              <View style={styles.headerTitleCol}>
                <View style={styles.eyebrowRow}>
                  <Text
                    style={[
                      TYPOGRAPHY.eyebrow,
                      tabularNums(),
                      { color: colors.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {dateEyebrowLabel}
                  </Text>
                  {selectedDateKey !== todayKey && (
                    <Pressable
                      hitSlop={8}
                      onPress={() => {
                        hapticSelection();
                        handleSelectDateKey(todayKey);
                      }}
                      style={[
                        styles.backTodayPill,
                        { backgroundColor: colors.glassActivePill },
                      ]}
                    >
                      <Text
                        style={[
                          styles.backTodayText,
                          { color: colors.brandPrimary },
                        ]}
                      >
                        {t('today.backToToday')}
                      </Text>
                    </Pressable>
                  )}
                </View>
                <Text
                  style={[
                    TYPOGRAPHY.pageTitle,
                    styles.pageTitle,
                    { color: colors.textPrimary },
                  ]}
                >
                  {t('today.title')}
                </Text>
              </View>

              {streak.currentStreak > 0 && (
                <View
                  style={[
                    styles.streakPill,
                    { backgroundColor: colors.brandPrimarySoft },
                  ]}
                >
                  <Flame size={13} color={colors.brandPrimary} />
                  <Text
                    style={[
                      styles.streakText,
                      tabularNums(),
                      { color: colors.brandPrimary },
                    ]}
                  >
                    {t('today.streakBadge', { count: streak.currentStreak })}
                  </Text>
                </View>
              )}
            </View>
          </BentoEntrance>

          <BentoEntrance index={1}>
            <WeekStrip
              selectedDateKey={selectedDateKey}
              todayKey={todayKey}
              summariesByDate={summariesByDate}
              targetCalories={targetCalories}
              onSelectDateKey={handleSelectDateKey}
              locale={profile.locale}
            />
          </BentoEntrance>

          <BentoEntrance
            index={2}
            triggerKey={loadedDateKey ?? selectedDateKey}
            subtleOnUpdate
          >
            <GestureDetector gesture={heroSwipeGesture}>
              <Animated.View style={heroPanStyle}>
                <GlassCard
                  variant="solid"
                  radius={RADII.xxl}
                  contentStyle={styles.heroContent}
                >
                  <CalorieRing
                    consumed={totals.calories}
                    target={targetCalories}
                    dateKey={loadedDateKey ?? selectedDateKey}
                    activeDateKey={selectedDateKey}
                    layout="horizontal"
                  />

                  <View
                    style={[
                      styles.heroSectionDivider,
                      { backgroundColor: colors.borderSubtle },
                    ]}
                  />

                  <View style={styles.macrosGrid}>
                    <MacroProgressBar
                      variant="tile"
                      label={t('common.protein')}
                      consumed={totals.protein}
                      target={profile.targetProteinG}
                      color={colors.macroProtein}
                      delayMs={0}
                      animateKey={loadedDateKey ?? selectedDateKey}
                    />
                    <MacroProgressBar
                      variant="tile"
                      label={t('common.carbs')}
                      consumed={totals.carbs}
                      target={profile.targetCarbsG}
                      color={colors.macroCarbs}
                      delayMs={35}
                      animateKey={loadedDateKey ?? selectedDateKey}
                    />
                    <MacroProgressBar
                      variant="tile"
                      label={t('common.fat')}
                      consumed={totals.fat}
                      target={profile.targetFatG}
                      color={colors.macroFat}
                      delayMs={70}
                      animateKey={loadedDateKey ?? selectedDateKey}
                    />
                  </View>

                  {(totals.sugar !== null || totals.sodium !== null) && (
                    <Text
                      style={[
                        styles.labelTotalsText,
                        tabularNums(),
                        { color: colors.textSecondary },
                      ]}
                    >
                      {[
                        totals.sugar !== null
                          ? `${t('common.sugar')} ${totals.sugar}g`
                          : null,
                        totals.sodium !== null
                          ? `${t('common.sodium')} ${totals.sodium}mg`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      {meals.length > 0 &&
                      Math.max(totals.sugarKnown, totals.sodiumKnown) <
                        meals.length
                        ? ` ${t('common.labelDataCoverage', {
                            known: Math.max(
                              totals.sugarKnown,
                              totals.sodiumKnown
                            ),
                            total: meals.length,
                          })}`
                        : ''}
                    </Text>
                  )}
                </GlassCard>
              </Animated.View>
            </GestureDetector>
          </BentoEntrance>

          {selectedDateKey === todayKey && frequentLoaded && (
            <BentoEntrance index={3}>
              <FrequentMealsRow
                cards={frequentCards}
                loaded={frequentLoaded}
                todayKey={todayKey}
                yesterdayKey={yesterdayKey}
                locale={profile.locale}
                loggingKeys={loggingFrequentKeys}
                onLog={(card) => void handleLogFrequent(card)}
                onAddFavorite={(card) =>
                  void handleAddFrequentFavorite(card)
                }
                onHide={(card) => void handleHideFrequent(card)}
              />
            </BentoEntrance>
          )}

          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="small" color={colors.brandPrimary} />
            </View>
          ) : meals.length === 0 ? (
            <BentoEntrance
              index={0}
              triggerKey={loadedDateKey ?? selectedDateKey}
              subtleOnUpdate
            >
              <GlassCard variant="solid" radius={18} contentStyle={styles.emptyContent}>
                <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>
                  {t('today.emptyTitle')}
                </Text>
                <Pressable
                  onPress={() => {
                    hapticMedium();
                    router.push('/capture' as never);
                  }}
                  style={({ pressed }) => [
                    styles.emptyCtaWrap,
                    {
                      backgroundColor: colors.ctaBg,
                      opacity: pressed ? 0.88 : 1,
                      transform: [{ scale: pressed ? 0.97 : 1 }],
                    },
                  ]}
                >
                  <View style={styles.emptyCta}>
                    <Plus size={16} color={colors.ctaInk} />
                    <Text
                      style={[
                        styles.emptyCtaText,
                        { color: colors.ctaInk },
                      ]}
                    >
                      {t('today.addFirstMeal')}
                    </Text>
                  </View>
                </Pressable>
              </GlassCard>
            </BentoEntrance>
          ) : (
            <View style={styles.mealsSection}>
              <View style={styles.mealsHeaderRow}>
                <Text
                  style={[
                    TYPOGRAPHY.sectionTitle,
                    { color: colors.textPrimary },
                  ]}
                >
                  {t('today.mealsHeading')}
                </Text>
              </View>

              <View style={styles.mealsList}>
                {sortedMeals.map((meal, itemIndex) => (
                  <BentoEntrance
                    key={meal.id}
                    index={3 + itemIndex}
                    triggerKey={loadedDateKey ?? selectedDateKey}
                  >
                    <MealCard
                      meal={meal}
                      onPress={() =>
                        router.push(`/meal/${meal.id}` as never)
                      }
                      onToggleFavorite={() =>
                        void handleToggleFavorite(meal)
                      }
                      onDelete={() => handleDeleteMeal(meal)}
                      onCopy={() => void handleCopyMeal(meal)}
                      isSwipeOpen={openMealId === meal.id}
                      onSwipeOpenChange={(open) =>
                        setOpenMealId((prev) =>
                          open ? meal.id : prev === meal.id ? null : prev
                        )
                      }
                      onSwipeStart={() =>
                        setOpenMealId((prev) =>
                          prev === meal.id ? prev : null
                        )
                      }
                    />
                  </BentoEntrance>
                ))}
              </View>
            </View>
          )}
        </Animated.ScrollView>
      </SafeAreaView>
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
  stickyContainer: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 30,
  },
  stickyContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  stickyDateText: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  stickyKcalPill: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  stickyKcalText: {
    fontSize: 12,
    fontWeight: '700',
  },
  container: {
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 14,
    paddingBottom: 126,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingHorizontal: 2,
  },
  headerTitleCol: {
    flex: 1,
    gap: 2,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  backTodayPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  backTodayText: {
    fontSize: 11,
    fontWeight: '600',
  },
  pageTitle: {
    marginTop: 1,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
  },
  streakText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  heroContent: {
    padding: 20,
    gap: 14,
  },
  heroSectionDivider: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
  },
  labelTotalsText: {
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 2,
  },
  macrosGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
  },
  loadingBox: {
    paddingVertical: SPACING.xxl,
    alignItems: 'center',
  },
  emptyContent: {
    paddingHorizontal: 18,
    paddingVertical: 20,
    alignItems: 'center',
    gap: 12,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '500',
    textAlign: 'center',
  },
  emptyCtaWrap: {
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  emptyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: RADII.pill,
  },
  emptyCtaText: {
    fontSize: 14,
    fontWeight: '600',
  },
  mealsSection: {
    marginTop: 2,
    gap: 10,
  },
  mealsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  mealsList: {
    gap: 8,
  },
});
