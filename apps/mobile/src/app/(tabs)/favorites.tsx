import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { Heart, Plus, Search, X } from 'lucide-react-native';
import type { Meal } from '@calos/shared';
import { AmbientGlassBackdrop } from '../../components/AmbientGlassBackdrop';
import { BentoEntrance } from '../../components/BentoEntrance';
import { GlassCard } from '../../components/GlassCard';
import { MealCategoryIcon } from '../../components/MealCategoryIcon';
import {
  getFavoriteMeals,
  toggleFavorite,
} from '../../db/repositories/mealsRepo';
import { logFavoriteMeal } from '../../services/favorite-log';
import {
  hapticLight,
  hapticMedium,
  hapticSuccess,
  hapticWarning,
} from '../../services/haptics';
import {
  checkThumbnailExists,
  resolveThumbnailUri,
  saveMealThumbnail,
} from '../../services/image-service';
import { getLocalDateKey, useAppStore } from '../../store/useAppStore';
import { useTabBarStore } from '../../store/useTabBarStore';
import { useToastStore } from '../../store/useToastStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  RADII,
  SPACING,
  TYPOGRAPHY,
  tabularNums,
} from '../../theme/tokens';

function FavoriteThumbnail({
  relativePath,
  title,
}: {
  relativePath: string | null;
  title: string;
}) {
  const { colors } = useTheme();
  const uri = resolveThumbnailUri(relativePath);
  const [valid, setValid] = useState(Boolean(uri));

  useEffect(() => {
    let cancelled = false;
    if (!relativePath || !uri) {
      setValid(false);
      return;
    }
    setValid(true);
    void checkThumbnailExists(relativePath).then((exists) => {
      if (!cancelled) {
        setValid(exists);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [relativePath, uri]);

  return (
    <View
      style={[
        styles.thumbBox,
        { backgroundColor: colors.bgSubtle },
      ]}
    >
      {valid && uri ? (
        <Image
          source={{ uri }}
          style={styles.thumbImg}
          resizeMode="cover"
          onError={() => setValid(false)}
        />
      ) : (
        <MealCategoryIcon
          title={title}
          size={17}
          color={colors.textSecondary}
        />
      )}
    </View>
  );
}

export default function FavoritesScreen() {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const router = useRouter();

  const db = useAppStore((s) => s.db);
  const dataVersion = useAppStore((s) => s.dataVersion);
  const bumpDataVersion = useAppStore((s) => s.bumpDataVersion);
  const setSelectedDateKey = useAppStore((s) => s.setSelectedDateKey);
  const reportTabBarScroll = useTabBarStore((s) => s.reportScroll);
  const expandTabBar = useTabBarStore((s) => s.expand);
  const showToast = useToastStore((s) => s.showToast);

  const [query, setQuery] = useState('');
  const [favorites, setFavorites] = useState<Meal[]>([]);
  const [loading, setLoading] = useState(true);
  const hasLoadedRef = useRef(false);
  // Meal ids currently being logged: disables that card's button and
  // (via the ref mirror) synchronously blocks double-taps.
  const [loggingIds, setLoggingIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const loggingIdsRef = useRef<Set<string>>(new Set());

  useFocusEffect(
    useCallback(() => {
      expandTabBar();
    }, [expandTabBar])
  );

  useEffect(() => {
    if (!db) {
      return;
    }
    let cancelled = false;
    if (!hasLoadedRef.current) {
      setLoading(true);
    }
    void getFavoriteMeals(db, query)
      .then((rows) => {
        if (!cancelled) {
          hasLoadedRef.current = true;
          setFavorites(rows);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          hasLoadedRef.current = true;
          setFavorites([]);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [db, query, dataVersion]);

  const handleUnfavorite = useCallback(
    async (mealId: string) => {
      if (!db) {
        return;
      }
      hapticMedium();
      setFavorites((prev) => prev.filter((m) => m.id !== mealId));
      await toggleFavorite(db, mealId, false);
      showToast({
        message: t('today.favoriteRemoved'),
        tone: 'default',
        durationMs: 1800,
      });
      bumpDataVersion();
    },
    [db, bumpDataVersion, showToast, t]
  );

  // UX Quick Wins #6: one tap logs the favorite into today at the
  // current time, with original portions. Purely local — no review
  // page and no AI call, so no quota is consumed. Card body still
  // opens the meal detail as before.
  const handleLogAgain = useCallback(
    async (meal: Meal) => {
      if (!db || loggingIdsRef.current.has(meal.id)) {
        return;
      }
      loggingIdsRef.current.add(meal.id);
      setLoggingIds(new Set(loggingIdsRef.current));
      try {
        await logFavoriteMeal(db, meal, {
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
          message: t('favorites.loggedToast'),
          tone: 'success',
          durationMs: 2600,
          actionLabel: t('favorites.viewToday'),
          onAction: () => {
            setSelectedDateKey(getLocalDateKey());
            router.push('/(tabs)' as never);
          },
        });
      } catch {
        hapticWarning();
        showToast({
          message: t('favorites.logFailedToast'),
          tone: 'warning',
          durationMs: 2600,
        });
      } finally {
        loggingIdsRef.current.delete(meal.id);
        setLoggingIds(new Set(loggingIdsRef.current));
      }
    },
    [db, bumpDataVersion, setSelectedDateKey, showToast, router, t]
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <AmbientGlassBackdrop />
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <BentoEntrance index={0}>
          <View style={styles.topSection}>
            <Text
              style={[
                TYPOGRAPHY.pageTitle,
                styles.pageTitle,
                { color: colors.textPrimary },
              ]}
            >
              {t('favorites.title')}
            </Text>

            <GlassCard variant="solid" radius={12} contentStyle={styles.searchBox}>
              <Search size={16} color={colors.textSecondary} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={t('favorites.searchPlaceholder')}
                placeholderTextColor={colors.textSecondary}
                style={[styles.searchInput, { color: colors.textPrimary }]}
              />
              {query.length > 0 && (
                <Pressable
                  hitSlop={8}
                  onPress={() => {
                    hapticLight();
                    setQuery('');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('common.cancel')}
                >
                  <X size={16} color={colors.textSecondary} />
                </Pressable>
              )}
            </GlassCard>
          </View>
        </BentoEntrance>

        {/* Search above stays pinned: it lives outside this ScrollView,
            so it never scrolls away (UX Quick Wins #6). */}
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={(e) => reportTabBarScroll(e.nativeEvent.contentOffset.y)}
        >
          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="small" color={colors.brandPrimary} />
            </View>
          ) : favorites.length === 0 ? (
            <BentoEntrance index={1}>
              <GlassCard variant="solid" radius={18} contentStyle={styles.emptyCard}>
                {query.trim().length > 0 ? (
                  <Text
                    style={[styles.emptyTitle, { color: colors.textSecondary }]}
                  >
                    {t('favorites.noSearchResults', { query: query.trim() })}
                  </Text>
                ) : (
                  <>
                    <Text
                      style={[styles.emptyTitle, { color: colors.textPrimary }]}
                    >
                      {t('favorites.emptyTitle')}
                    </Text>
                    <Text
                      style={[
                        styles.emptySubtitle,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t('favorites.emptySubtitle')}
                    </Text>
                  </>
                )}
              </GlassCard>
            </BentoEntrance>
          ) : (
            <View style={styles.list}>
              {favorites.map((meal, idx) => (
                <BentoEntrance key={meal.id} index={1 + idx}>
                  <GlassCard
                    variant="solid"
                    radius={16}
                    contentStyle={styles.favRow}
                  >
                    <FavoriteThumbnail
                      relativePath={meal.photoLocalUri}
                      title={meal.title}
                    />

                    <Pressable
                      onPress={() => router.push(`/meal/${meal.id}` as never)}
                      style={styles.infoCol}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.cardTitle,
                          { color: colors.textPrimary },
                        ]}
                        numberOfLines={1}
                      >
                        {meal.title}
                      </Text>
                      <Text
                        style={[
                          styles.favMeta,
                          tabularNums(),
                          { color: colors.textSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {Math.round(meal.totalCalories).toLocaleString()}{' '}
                        {t('common.kcal')} · {t(`today.${meal.mealType}`)}
                      </Text>
                    </Pressable>

                    <Pressable
                      hitSlop={6}
                      onPress={() => void handleUnfavorite(meal.id)}
                      style={({ pressed }) => [
                        styles.heartBtn,
                        { transform: [{ scale: pressed ? 0.88 : 1 }] },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={t('favorites.unfavoriteMealAction', {
                        title: meal.title,
                      })}
                    >
                      <Heart
                        size={16}
                        color={colors.macroFat}
                        fill={colors.macroFat}
                      />
                    </Pressable>

                    <Pressable
                      disabled={loggingIds.has(meal.id)}
                      onPress={() => void handleLogAgain(meal)}
                      accessibilityRole="button"
                      accessibilityLabel={t('favorites.logMealAction', {
                        title: meal.title,
                      })}
                      accessibilityState={{
                        disabled: loggingIds.has(meal.id),
                      }}
                      style={({ pressed }) => [
                        styles.quickPlusBtn,
                        {
                          backgroundColor: colors.bgSubtle,
                          opacity: loggingIds.has(meal.id)
                            ? 0.55
                            : pressed
                              ? 0.84
                              : 1,
                          transform: [{ scale: pressed ? 0.92 : 1 }],
                        },
                      ]}
                    >
                      {loggingIds.has(meal.id) ? (
                        <ActivityIndicator
                          size="small"
                          color={colors.textPrimary}
                        />
                      ) : (
                        <Plus size={17} color={colors.textPrimary} />
                      )}
                    </Pressable>
                  </GlassCard>
                </BentoEntrance>
              ))}
            </View>
          )}
        </ScrollView>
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
  topSection: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 6,
    gap: 12,
  },
  pageTitle: {
    paddingHorizontal: 2,
  },
  searchBox: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: SPACING.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 6,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 126,
  },
  centerBox: {
    paddingVertical: SPACING.xxl,
    alignItems: 'center',
  },
  emptyCard: {
    padding: 22,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  list: {
    gap: 8,
  },
  favRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 12,
    gap: 12,
  },
  thumbBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  infoCol: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  favMeta: {
    fontSize: 12,
    fontWeight: '500',
  },
  heartBtn: {
    width: 30,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickPlusBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
