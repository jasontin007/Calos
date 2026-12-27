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
  Easing,
  Extrapolation,
  cancelAnimation,
  interpolate,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Flame, Plus, Utensils } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  calculateStreak,
  type DailyCalorieSummary,
  type Meal,
} from '@calos/shared';
import { AmbientGlassBackdrop } from '../../components/AmbientGlassBackdrop';
import { BentoEntrance } from '../../components/BentoEntrance';
import { CalorieRing } from '../../components/CalorieRing';
import { FrequentMealsRow } from '../../components/FrequentMealsRow';
import { GlassCard } from '../../components/GlassCard';
import { MacroProgressBar } from '../../components/MacroProgressBar';
import { MealCard } from '../../components/MealCard';
import { WeekStrip } from '../../components/WeekStrip';
import {
  getDailySummaries,
  getMealById,
  getMealsByDate,
  getSoftDeletedMeals,
  purgeSoftDeletedMeals,
  restoreMeal,
  softDeleteMeal,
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
  deleteThumbnail,
  resolveThumbnailUri,
  saveMealThumbnail,
} from '../../services/image-service';
import {
  UNDO_DELETE_WINDOW_MS,
  softDeleteCutoffIso,
  softDeleteRemainingMs,
} from '../../services/soft-delete';
import { getLocalDateKey, useAppStore } from '../../store/useAppStore';
import { useToastStore } from '../../store/useToastStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  BENTO_SPRING_SNAPPY,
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
  const showToast = useToastStore((s) => s.showToast);

  const [meals, setMeals] = useState<Meal[]>([]);
  const [dailySummaries, setDailySummaries] = useState<DailyNutritionSummary[]>(
    []
  );
  const [loading, setLoading] = useState(true);
  const [loadedDateKey, setLoadedDateKey] = useState<string | null>(null);
  const [todayKey, setTodayKey] = useState(() => getLocalDateKey());
  const [stickyVisible, setStickyVisible] = useState(false);
  const [pendingDeleteMap, setPendingDeleteMap] = useState<
    Record<string, Meal>
  >({});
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
  const suppressFrequentReloadRef = useRef(0);
  // Invalidates in-flight frequent loads when a local card update
  // (log / undo / hide) lands first, so a stale query result cannot
  // resurrect a hidden card or re-sort the row after a log.
  const frequentLoadSeqRef = useRef(0);

  const pendingDeletesRef = useRef<
    Map<string, { meal: Meal; timer: ReturnType<typeof setTimeout> }>
  >(new Map());
  const committingDeletesRef = useRef<Set<string>>(new Set());
  const scrollRef = useRef<Animated.ScrollView | null>(null);

  const scrollY = useSharedValue(0);
  const heroShiftX = useSharedValue(0);
  const emptyFloatY = useSharedValue(0);
  const flamePulse = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(emptyFloatY);
      emptyFloatY.value = 0;
      return;
    }
    emptyFloatY.value = withRepeat(
      withTiming(-6, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
      -1,
      true
    );
    return () => {
      cancelAnimation(emptyFloatY);
    };
  }, [reducedMotion, emptyFloatY]);

  useFocusEffect(
    useCallback(() => {
      const latest = getLocalDateKey();
      setTodayKey((prev) => (prev === latest ? prev : latest));
    }, [])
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
    try {
      const purged = await purgeSoftDeletedMeals(
        db,
        softDeleteCutoffIso(new Date())
      );
      for (const ref of purged) {
        await deleteThumbnail(ref.photoLocalUri);
        const pending = pendingDeletesRef.current.get(ref.id);
        if (pending) {
          clearTimeout(pending.timer);
          pendingDeletesRef.current.delete(ref.id);
        }
      }
      if (purged.length > 0) {
        setPendingDeleteMap((prev) => {
          const next = { ...prev };
          for (const ref of purged) {
            delete next[ref.id];
          }
          return next;
        });
        bumpDataVersion();
      }
      const remaining = await getSoftDeletedMeals(db);
      const nextRemainingMs = remaining
        .map((ref) => softDeleteRemainingMs(ref.deletedAt, new Date()))
        .filter((ms) => ms > 0)
        .sort((a, b) => a - b)[0];
      if (nextRemainingMs !== undefined) {
        setTimeout(() => {
          void sweepSoftDeleted();
        }, nextRemainingMs + 50);
      }
    } catch {
      // A failed sweep retries on next focus; rows stay hidden.
    }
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
        const fresh = await getFrequentMeals(db);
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
    if (suppressFrequentReloadRef.current > 0) {
      suppressFrequentReloadRef.current -= 1;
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
          const filtered = rows.filter(
            (row) =>
              !pendingDeletesRef.current.has(row.id) &&
              !committingDeletesRef.current.has(row.id)
          );
          setMeals(filtered);
          setDailySummaries(summaries);
          setLoadedDateKey(selectedDateKey);
          setLoading(false);
          setPendingDeleteMap((prev) => {
            const keys = Object.keys(prev);
            if (keys.length === 0) {
              return prev;
            }
            let changed = false;
            const next: Record<string, Meal> = {};
            for (const id of keys) {
              if (
                pendingDeletesRef.current.has(id) ||
                committingDeletesRef.current.has(id)
              ) {
                next[id] = prev[id];
              } else {
                changed = true;
              }
            }
            return changed ? next : prev;
          });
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
    const pendingList = Object.values(pendingDeleteMap);
    if (pendingList.length === 0) {
      return dailySummaries;
    }

    const deltas = new Map<string, { cal: number; count: number }>();
    for (const meal of pendingList) {
      const prev = deltas.get(meal.dateKey) ?? { cal: 0, count: 0 };
      deltas.set(meal.dateKey, {
        cal: prev.cal + meal.totalCalories,
        count: prev.count + 1,
      });
    }

    return dailySummaries.map((row) => {
      const delta = deltas.get(row.dateKey);
      if (!delta) {
        return row;
      }
      return {
        ...row,
        totalCalories: Math.max(0, row.totalCalories - delta.cal),
        mealCount: Math.max(0, row.mealCount - delta.count),
      };
    });
  }, [dailySummaries, pendingDeleteMap]);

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

  useEffect(() => {
    if (reducedMotion || streak.currentStreak <= 0) {
      cancelAnimation(flamePulse);
      flamePulse.value = 0;
      return;
    }
    flamePulse.value = withRepeat(
      withTiming(1, { duration: 1050, easing: Easing.inOut(Easing.sin) }),
      -1,
      true
    );
    return () => {
      cancelAnimation(flamePulse);
    };
  }, [reducedMotion, streak.currentStreak, flamePulse]);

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

  const handleUndoDelete = useCallback(
    async (mealId: string) => {
      const pending = pendingDeletesRef.current.get(mealId);
      if (!db || !pending) {
        return;
      }
      clearTimeout(pending.timer);
      pendingDeletesRef.current.delete(mealId);

      // The row (and thumbnail) were never removed, so clearing the
      // soft-delete stamp restores the meal exactly as it was.
      let restored = false;
      try {
        restored = await restoreMeal(db, mealId);
      } catch {
        restored = false;
      }
      setPendingDeleteMap((prev) => {
        const next = { ...prev };
        delete next[mealId];
        return next;
      });
      if (!restored) {
        // Already purged (window expired) — nothing to bring back.
        bumpDataVersion();
        return;
      }
      // The restored meal counts toward Frequent again right away.
      void loadFrequent('preserve');

      if (pending.meal.dateKey === selectedDateKey) {
        setMeals((prev) => {
          if (prev.some((m) => m.id === mealId)) {
            return prev;
          }
          return [...prev, pending.meal].sort((a, b) =>
            a.eatenAt.localeCompare(b.eatenAt)
          );
        });
      }

      hapticSuccess();
      showToast({
        message: t('today.mealRestored'),
        tone: 'success',
        durationMs: 1800,
      });
    },
    [db, bumpDataVersion, loadFrequent, selectedDateKey, showToast, t]
  );

  const handleDeleteMeal = useCallback(
    (meal: Meal) => {
      if (!db || pendingDeletesRef.current.has(meal.id)) {
        return;
      }
      setOpenMealId((prev) => (prev === meal.id ? null : prev));

      // Instant UI removal; DB row is only soft-deleted until the
      // 5s undo window expires, then purged with its thumbnail.
      setMeals((prev) => prev.filter((m) => m.id !== meal.id));
      setPendingDeleteMap((prev) => ({ ...prev, [meal.id]: meal }));
      hapticWarning();

      const timer = setTimeout(() => {
        const entry = pendingDeletesRef.current.get(meal.id);
        if (!entry) {
          return;
        }
        pendingDeletesRef.current.delete(meal.id);
        committingDeletesRef.current.add(meal.id);
        void (async () => {
          try {
            const purged = await purgeSoftDeletedMeals(
              db,
              softDeleteCutoffIso(new Date())
            );
            for (const ref of purged) {
              await deleteThumbnail(ref.photoLocalUri);
            }
          } finally {
            committingDeletesRef.current.delete(meal.id);
            bumpDataVersion();
          }
        })();
      }, UNDO_DELETE_DELAY_MS);

      pendingDeletesRef.current.set(meal.id, { meal, timer });

      showToast({
        message: t('today.mealDeleted', { title: meal.title }),
        tone: 'warning',
        actionLabel: t('common.undo'),
        durationMs: UNDO_DELETE_DELAY_MS,
        onAction: () => void handleUndoDelete(meal.id),
      });

      void softDeleteMeal(db, meal.id).then(
        (ok) => {
          if (ok) {
            // Soft-deleted meals stop counting toward Frequent now,
            // not only when the undo window purges the row.
            void loadFrequent('preserve');
          }
          if (!ok && pendingDeletesRef.current.has(meal.id)) {
            // Already gone (e.g. deleted elsewhere): settle as purged.
            clearTimeout(timer);
            pendingDeletesRef.current.delete(meal.id);
            bumpDataVersion();
          }
        },
        () => {
          // Soft delete failed: roll the optimistic removal back.
          if (!pendingDeletesRef.current.has(meal.id)) {
            return;
          }
          clearTimeout(timer);
          pendingDeletesRef.current.delete(meal.id);
          setPendingDeleteMap((prev) => {
            const next = { ...prev };
            delete next[meal.id];
            return next;
          });
          if (meal.dateKey === selectedDateKey) {
            setMeals((prev) =>
              prev.some((m) => m.id === meal.id)
                ? prev
                : [...prev, meal].sort((a, b) =>
                    a.eatenAt.localeCompare(b.eatenAt)
                  )
            );
          }
          showToast({
            message: t('today.deleteFailed'),
            tone: 'warning',
            durationMs: 2600,
          });
        }
      );
    },
    [
      db,
      bumpDataVersion,
      handleUndoDelete,
      loadFrequent,
      selectedDateKey,
      showToast,
      t,
    ]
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
  // kept, hard purge after the 5s window) and the card reverts to
  // its pre-log snapshot in place.
  const handleUndoFrequentLog = useCallback(
    (clone: Meal, previousCard: FrequentMeal) => {
      if (!db || pendingDeletesRef.current.has(clone.id)) {
        return;
      }
      frequentLoadSeqRef.current += 1;
      setMeals((prev) => prev.filter((m) => m.id !== clone.id));
      setPendingDeleteMap((prev) => ({ ...prev, [clone.id]: clone }));
      setFrequentCards((prev) =>
        prev.map((card) => (card.key === previousCard.key ? previousCard : card))
      );
      hapticWarning();

      const timer = setTimeout(() => {
        const entry = pendingDeletesRef.current.get(clone.id);
        if (!entry) {
          return;
        }
        pendingDeletesRef.current.delete(clone.id);
        committingDeletesRef.current.add(clone.id);
        void (async () => {
          try {
            const purged = await purgeSoftDeletedMeals(
              db,
              softDeleteCutoffIso(new Date())
            );
            for (const ref of purged) {
              await deleteThumbnail(ref.photoLocalUri);
            }
          } finally {
            committingDeletesRef.current.delete(clone.id);
            bumpDataVersion();
          }
        })();
      }, UNDO_DELETE_DELAY_MS);

      pendingDeletesRef.current.set(clone.id, { meal: clone, timer });

      // Totals/list refresh from the DB (the pending-delete filter
      // hides the clone meanwhile); the frequent row was already
      // reverted locally and must not re-sort.
      suppressFrequentReloadRef.current += 1;
      bumpDataVersion();

      void softDeleteMeal(db, clone.id).then(
        (ok) => {
          if (!ok && pendingDeletesRef.current.has(clone.id)) {
            clearTimeout(timer);
            pendingDeletesRef.current.delete(clone.id);
            bumpDataVersion();
          }
        },
        () => {
          // Soft delete failed: the log stands, roll the undo back.
          if (!pendingDeletesRef.current.has(clone.id)) {
            return;
          }
          clearTimeout(timer);
          pendingDeletesRef.current.delete(clone.id);
          setPendingDeleteMap((prev) => {
            const next = { ...prev };
            delete next[clone.id];
            return next;
          });
          setMeals((prev) =>
            prev.some((m) => m.id === clone.id)
              ? prev
              : [...prev, clone].sort((a, b) =>
                  a.eatenAt.localeCompare(b.eatenAt)
                )
          );
          setFrequentCards((prev) =>
            prev.map((card) =>
              card.key === previousCard.key
                ? {
                    ...previousCard,
                    count: previousCard.count + 1,
                    lastEatenAt: clone.eatenAt,
                    lastDateKey: clone.dateKey,
                    latestMealId: clone.id,
                  }
                : card
            )
          );
          showToast({
            message: t('today.deleteFailed'),
            tone: 'warning',
            durationMs: 2600,
          });
        }
      );
    },
    [db, bumpDataVersion, showToast, t]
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
        const source = await getMealById(db, card.latestMealId);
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
        setFrequentCards((prev) =>
          prev.map((entry) =>
            entry.key === card.key
              ? {
                  ...entry,
                  count: entry.count + 1,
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
        suppressFrequentReloadRef.current += 1;
        bumpDataVersion();
        hapticSuccess();
        showToast({
          message: t('frequent.loggedToast', {
            title: clone.title,
            kcal: Math.round(clone.totalCalories),
          }),
          tone: 'success',
          actionLabel: t('common.undo'),
          durationMs: UNDO_DELETE_DELAY_MS,
          onAction: () => handleUndoFrequentLog(clone, card),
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

  const handleSwipeDateShift = useCallback(
    (deltaDays: number) => {
      hapticSelection();
      setSelectedDateKey(shiftDateKey(selectedDateKey, deltaDays));
    },
    [selectedDateKey, setSelectedDateKey]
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
      heroShiftX.value = withSpring(0, BENTO_SPRING_SNAPPY);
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

  const emptyIconStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: emptyFloatY.value }],
  }));

  const flameStyle = useAnimatedStyle(() => {
    const scale = interpolate(flamePulse.value, [0, 1], [1, 1.12]);
    const rotateDeg = interpolate(flamePulse.value, [0, 1], [-2, 3]);
    return {
      transform: [{ scale }, { rotate: `${rotateDeg}deg` }],
    };
  });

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
            strong
            blurOnAndroid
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
                        setSelectedDateKey(todayKey);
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

              <GlassCard
                radius={RADII.pill}
                contentStyle={styles.streakPillContent}
              >
                <Animated.View style={flameStyle}>
                  <Flame size={16} color={colors.brandPrimary} />
                </Animated.View>
                <Text
                  style={[
                    styles.streakText,
                    tabularNums(),
                    { color: colors.textPrimary },
                  ]}
                >
                  {t('today.streakBadge', { count: streak.currentStreak })}
                </Text>
              </GlassCard>
            </View>
          </BentoEntrance>

          <BentoEntrance index={1}>
            <WeekStrip
              selectedDateKey={selectedDateKey}
              todayKey={todayKey}
              summariesByDate={summariesByDate}
              targetCalories={targetCalories}
              onSelectDateKey={setSelectedDateKey}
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
                  variant="hero"
                  radius={RADII.xxl}
                  contentStyle={styles.heroContent}
                >
                  <CalorieRing
                    consumed={totals.calories}
                    target={targetCalories}
                    dateKey={loadedDateKey ?? selectedDateKey}
                    layout="horizontal"
                  />

                  <View style={styles.macrosGrid}>
                    <MacroProgressBar
                      variant="tile"
                      label={t('common.protein')}
                      consumed={totals.protein}
                      target={profile.targetProteinG}
                      color={colors.macroProtein}
                      delayMs={70}
                      animateKey={loadedDateKey ?? selectedDateKey}
                    />
                    <MacroProgressBar
                      variant="tile"
                      label={t('common.carbs')}
                      consumed={totals.carbs}
                      target={profile.targetCarbsG}
                      color={colors.macroCarbs}
                      delayMs={150}
                      animateKey={loadedDateKey ?? selectedDateKey}
                    />
                    <MacroProgressBar
                      variant="tile"
                      label={t('common.fat')}
                      consumed={totals.fat}
                      target={profile.targetFatG}
                      color={colors.macroFat}
                      delayMs={230}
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
                <Animated.View
                  style={[
                    styles.emptyIconCircle,
                    { backgroundColor: colors.brandPrimarySoft },
                    emptyIconStyle,
                  ]}
                >
                  <Utensils size={26} color={colors.brandPrimary} />
                </Animated.View>
                <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                  {t('today.emptyTitle')}
                </Text>
                <Text
                  style={[
                    styles.emptySubtitle,
                    { color: colors.textSecondary },
                  ]}
                >
                  {t('today.emptySubtitle')}
                </Text>
                <Pressable
                  onPress={() => {
                    hapticMedium();
                    router.push('/capture' as never);
                  }}
                  style={({ pressed }) => [
                    styles.emptyCtaWrap,
                    { opacity: pressed ? 0.88 : 1 },
                  ]}
                >
                  <LinearGradient
                    colors={[colors.brandPrimary, colors.brandSecondary]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.emptyCta}
                  >
                    <Plus size={18} color={colors.textInverse} />
                    <Text
                      style={[
                        styles.emptyCtaText,
                        { color: colors.textInverse },
                      ]}
                    >
                      {t('today.addFirstMeal')}
                    </Text>
                  </LinearGradient>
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
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    tabularNums(),
                    { color: colors.textSecondary },
                  ]}
                >
                  {t('today.mealsCount', { count: sortedMeals.length })}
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
    paddingHorizontal: 12,
    paddingTop: 6,
    gap: 10,
    paddingBottom: 126,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
    fontWeight: '700',
  },
  pageTitle: {
    marginTop: 1,
  },
  streakPillContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  streakText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  heroContent: {
    padding: 14,
    gap: 11,
  },
  labelTotalsText: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 8,
  },
  macrosGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  loadingBox: {
    paddingVertical: SPACING.xxl,
    alignItems: 'center',
  },
  emptyContent: {
    padding: SPACING.xxl,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  emptyIconCircle: {
    width: 58,
    height: 58,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  emptyCtaWrap: {
    marginTop: SPACING.md,
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  emptyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    borderRadius: RADII.pill,
  },
  emptyCtaText: {
    fontSize: 15,
    fontWeight: '700',
  },
  mealsSection: {
    marginTop: 2,
    gap: 9,
  },
  mealsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 3,
  },
  mealsList: {
    gap: 9,
  },
});
