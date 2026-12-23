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
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Heart, Moon, Plus, Search, Sparkles, Sun, Sunrise, X } from 'lucide-react-native';
import type { Meal, MealItemDraft } from '@calos/shared';
import { AmbientGlassBackdrop } from '../../components/AmbientGlassBackdrop';
import { BentoEntrance } from '../../components/BentoEntrance';
import { GlassCard } from '../../components/GlassCard';
import {
  getFavoriteMeals,
  toggleFavorite,
} from '../../db/repositories/mealsRepo';
import {
  hapticLight,
  hapticMedium,
  hapticSelection,
} from '../../services/haptics';
import {
  checkThumbnailExists,
  resolveThumbnailUri,
} from '../../services/image-service';
import { useAppStore } from '../../store/useAppStore';
import {
  buildEatenAtIso,
  suggestMealTypeForDate,
  useReviewDraftStore,
} from '../../store/useReviewDraftStore';
import { useToastStore } from '../../store/useToastStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  RADII,
  SPACING,
  TYPOGRAPHY,
  getMealTypeAccent,
  tabularNums,
} from '../../theme/tokens';

function FavoriteThumbnail({
  relativePath,
  mealType,
}: {
  relativePath: string | null;
  mealType: string;
}) {
  const { colors, isDark } = useTheme();
  const mealAccent = getMealTypeAccent(mealType, isDark);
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
        valid && uri
          ? {
              backgroundColor: colors.glassInner,
              borderColor: colors.glassBorder,
            }
          : {
              backgroundColor: mealAccent.tint,
              borderColor: colors.glassBorder,
            },
      ]}
    >
      {valid && uri ? (
        <Image
          source={{ uri }}
          style={styles.thumbImg}
          resizeMode="cover"
          onError={() => setValid(false)}
        />
      ) : mealType === 'breakfast' ? (
        <Sunrise size={22} color={mealAccent.accent} />
      ) : mealType === 'lunch' ? (
        <Sun size={22} color={mealAccent.accent} />
      ) : mealType === 'dinner' ? (
        <Moon size={21} color={mealAccent.accent} />
      ) : (
        <Sparkles size={21} color={mealAccent.accent} />
      )}
    </View>
  );
}

export default function FavoritesScreen() {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const router = useRouter();

  const db = useAppStore((s) => s.db);
  const selectedDateKey = useAppStore((s) => s.selectedDateKey);
  const dataVersion = useAppStore((s) => s.dataVersion);
  const bumpDataVersion = useAppStore((s) => s.bumpDataVersion);
  const setDraft = useReviewDraftStore((s) => s.setDraft);
  const showToast = useToastStore((s) => s.showToast);

  const [query, setQuery] = useState('');
  const [favorites, setFavorites] = useState<Meal[]>([]);
  const [loading, setLoading] = useState(true);
  const hasLoadedRef = useRef(false);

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

  const handleLogAgain = useCallback(
    (meal: Meal) => {
      hapticSelection();
      const now = new Date();
      const eatenAt = buildEatenAtIso(selectedDateKey, now);
      const items: MealItemDraft[] = meal.items.map((item, idx) => ({
        name: item.name,
        portionLabel: item.portionLabel,
        estimatedGrams: item.estimatedGrams,
        quantityMultiplier: item.quantityMultiplier,
        baseCalories: item.baseCalories,
        baseProteinG: item.baseProteinG,
        baseCarbsG: item.baseCarbsG,
        baseFatG: item.baseFatG,
        baseSugarG: item.baseSugarG,
        baseSodiumMg: item.baseSodiumMg,
        sortOrder: idx,
      }));

      setDraft({
        mealTitle: meal.title,
        mealType: suggestMealTypeForDate(now),
        dateKey: selectedDateKey,
        eatenAt,
        sourceType: 'favorite_clone',
        aiConfidence: null,
        userNote: meal.userNote,
        tempPhotoUri: null,
        aiImageBase64: null,
        aiImageMimeType: null,
        existingPhotoRelativeUri: meal.photoLocalUri,
        items,
      });

      router.push('/review' as never);
    },
    [selectedDateKey, setDraft, router]
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <AmbientGlassBackdrop />
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <BentoEntrance index={0}>
          <View style={styles.topSection}>
            <View style={styles.headerBlock}>
              <Text
                style={[TYPOGRAPHY.eyebrow, { color: colors.textSecondary }]}
              >
                {t('favorites.eyebrow')}
              </Text>
              <Text
                style={[TYPOGRAPHY.pageTitle, { color: colors.textPrimary }]}
              >
                {t('favorites.title')}
              </Text>
            </View>

            <GlassCard radius={RADII.pill} contentStyle={styles.searchBox}>
              <Search size={18} color={colors.textSecondary} />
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

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="small" color={colors.brandPrimary} />
            </View>
          ) : favorites.length === 0 ? (
            <BentoEntrance index={1}>
              <GlassCard radius={RADII.xxl} contentStyle={styles.emptyCard}>
                <View
                  style={[
                    styles.emptyIconCircle,
                    { backgroundColor: colors.statusOverSoft },
                  ]}
                >
                  <Heart size={24} color={colors.statusOver} />
                </View>
                {query.trim().length > 0 ? (
                  <Text
                    style={[styles.emptyTitle, { color: colors.textPrimary }]}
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
                  <GlassCard radius={18} contentStyle={styles.card}>
                    <Pressable
                      onPress={() => router.push(`/meal/${meal.id}` as never)}
                      style={styles.cardMainRow}
                    >
                      <FavoriteThumbnail
                        relativePath={meal.photoLocalUri}
                        mealType={meal.mealType}
                      />

                      <View style={styles.infoCol}>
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
                            TYPOGRAPHY.caption,
                            tabularNums(),
                            { color: colors.textSecondary },
                          ]}
                          numberOfLines={1}
                        >
                          {t('favorites.itemsCount', {
                            count: meal.items.length,
                          })}{' '}
                          · {t('common.proteinShort')}{' '}
                          {Math.round(meal.totalProteinG)}g ·{' '}
                          {t('common.carbsShort')}{' '}
                          {Math.round(meal.totalCarbsG)}g ·{' '}
                          {t('common.fatShort')} {Math.round(meal.totalFatG)}g
                        </Text>
                      </View>

                      <View style={styles.rightCluster}>
                        <View style={styles.kcalCol}>
                          <Text
                            style={[
                              styles.kcalNum,
                              tabularNums(),
                              { color: colors.textPrimary },
                            ]}
                          >
                            {Math.round(meal.totalCalories)}
                          </Text>
                          <Text
                            style={[
                              styles.kcalUnit,
                              { color: colors.textSecondary },
                            ]}
                          >
                            {t('common.kcal')}
                          </Text>
                        </View>

                        <Pressable
                          hitSlop={8}
                          onPress={() => void handleUnfavorite(meal.id)}
                          style={({ pressed }) => [
                            styles.heartBtn,
                            { transform: [{ scale: pressed ? 0.88 : 1 }] },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={t('today.favoriteRemoved')}
                        >
                          <Heart
                            size={20}
                            color={colors.statusOver}
                            fill={colors.statusOver}
                          />
                        </Pressable>
                      </View>
                    </Pressable>

                    <Pressable
                      onPress={() => handleLogAgain(meal)}
                      style={({ pressed }) => [
                        styles.logAgainBtnWrap,
                        {
                          opacity: pressed ? 0.9 : 1,
                          transform: [{ scale: pressed ? 0.97 : 1 }],
                        },
                      ]}
                    >
                      <LinearGradient
                        colors={[colors.brandPrimary, colors.brandSecondary]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.logAgainBtn}
                      >
                        <Plus size={16} color={colors.textInverse} />
                        <Text
                          style={[
                            styles.logAgainText,
                            { color: colors.textInverse },
                          ]}
                        >
                          {t('favorites.logAgain')}
                        </Text>
                      </LinearGradient>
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
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 6,
    gap: 10,
  },
  headerBlock: {
    gap: 2,
    paddingHorizontal: 2,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: SPACING.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 2,
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 126,
  },
  centerBox: {
    paddingVertical: SPACING.xxl,
    alignItems: 'center',
  },
  emptyCard: {
    padding: SPACING.xxl,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  list: {
    gap: 10,
  },
  card: {
    padding: 13,
    gap: 11,
  },
  cardMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  thumbBox: {
    width: 48,
    height: 48,
    borderRadius: 15,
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
    gap: 3,
    minWidth: 0,
  },
  rightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 0,
  },
  kcalCol: {
    alignItems: 'flex-end',
  },
  kcalNum: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.4,
    lineHeight: 21,
  },
  kcalUnit: {
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 13,
  },
  macroText: {
    fontSize: 12,
    fontWeight: '600',
  },
  heartBtn: {
    padding: 4,
  },
  logAgainBtnWrap: {
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  logAgainBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: SPACING.sm + 3,
    borderRadius: RADII.pill,
  },
  logAgainText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
