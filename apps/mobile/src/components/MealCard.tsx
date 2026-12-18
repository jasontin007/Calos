import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useTranslation } from 'react-i18next';
import { Heart, Moon, Sparkles, Sun, Sunrise, Trash2 } from 'lucide-react-native';
import type { Meal } from '@calos/shared';
import { hapticLight, hapticMedium } from '../services/haptics';
import {
  checkThumbnailExists,
  resolveThumbnailUri,
} from '../services/image-service';
import { useTheme } from '../theme/ThemeProvider';
import {
  BENTO_SPRING,
  BENTO_SPRING_SNAPPY,
  RADII,
  SPACING,
  TYPOGRAPHY,
  getMealTypeAccent,
  tabularNums,
} from '../theme/tokens';
import { GlassCard } from './GlassCard';

export interface MealCardProps {
  meal: Meal;
  onPress: () => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
}

const SWIPE_ACTION_WIDTH = 82;
const SWIPE_OPEN_THRESHOLD = -40;
const SWIPE_AUTO_DELETE_THRESHOLD = -148;

function formatTimeFromIso(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Frosted glass MealCard with Bento press spring, favorite heart bounce + halo
 * ripple, and horizontal swipe-to-delete gesture.
 */
export function MealCard({
  meal,
  onPress,
  onToggleFavorite,
  onDelete,
}: MealCardProps) {
  const { colors, isDark } = useTheme();
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const mealAccent = getMealTypeAccent(meal.mealType, isDark);

  const resolvedUri = resolveThumbnailUri(meal.photoLocalUri);
  const [imageValid, setImageValid] = useState<boolean>(Boolean(resolvedUri));
  const deletingRef = useRef(false);

  const translateX = useSharedValue(0);
  const dragStartX = useSharedValue(0);
  const cardScale = useSharedValue(1);
  const rowOpacity = useSharedValue(1);
  const rowScaleY = useSharedValue(1);

  const heartScale = useSharedValue(1);
  const rippleScale = useSharedValue(0.5);
  const rippleOpacity = useSharedValue(0);

  useEffect(() => {
    let cancelled = false;
    if (!meal.photoLocalUri || !resolvedUri) {
      setImageValid(false);
      return;
    }

    setImageValid(true);
    void checkThumbnailExists(meal.photoLocalUri).then((exists) => {
      if (!cancelled) {
        setImageValid(exists);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [meal.photoLocalUri, resolvedUri]);

  const triggerCollapseAndDelete = () => {
    if (deletingRef.current) {
      return;
    }
    deletingRef.current = true;
    cancelAnimation(rowOpacity);
    cancelAnimation(rowScaleY);
    cancelAnimation(translateX);
    if (reducedMotion) {
      onDelete();
      return;
    }
    rowOpacity.value = withTiming(0, { duration: 190 });
    rowScaleY.value = withTiming(0.84, { duration: 190 });
    translateX.value = withTiming(
      -260,
      { duration: 200, easing: Easing.out(Easing.cubic) },
      (finished) => {
        if (finished) {
          scheduleOnRN(onDelete);
        }
      }
    );
  };

  const panGesture = usePanGesture({
    activeOffsetX: [-14, 14],
    failOffsetY: [-12, 12],
    onBegin: () => {
      'worklet';
      dragStartX.value = translateX.value;
    },
    onUpdate: (event) => {
      'worklet';
      const nextX = dragStartX.value + event.translationX;
      translateX.value = Math.max(-164, Math.min(0, nextX));
    },
    onDeactivate: (event) => {
      'worklet';
      if (
        event.translationX < SWIPE_AUTO_DELETE_THRESHOLD ||
        translateX.value < SWIPE_AUTO_DELETE_THRESHOLD
      ) {
        scheduleOnRN(triggerCollapseAndDelete);
        return;
      }

      if (translateX.value < SWIPE_OPEN_THRESHOLD) {
        translateX.value = withSpring(-SWIPE_ACTION_WIDTH, BENTO_SPRING_SNAPPY);
        scheduleOnRN(hapticLight);
      } else {
        translateX.value = withSpring(0, BENTO_SPRING_SNAPPY);
      }
    },
  });

  const handleHeartPress = () => {
    hapticMedium();
    const becomingFav = !meal.isFavorite;
    if (!reducedMotion) {
      heartScale.value = withSequence(
        withSpring(1.38, BENTO_SPRING_SNAPPY),
        withSpring(1, BENTO_SPRING)
      );
      if (becomingFav) {
        rippleScale.value = 0.5;
        rippleOpacity.value = 0.85;
        rippleScale.value = withTiming(2.1, {
          duration: 420,
          easing: Easing.out(Easing.cubic),
        });
        rippleOpacity.value = withTiming(0, { duration: 420 });
      }
    }
    onToggleFavorite();
  };

  const rowAnimStyle = useAnimatedStyle(() => ({
    opacity: rowOpacity.value,
    transform: [{ scaleY: rowScaleY.value }],
  }));

  const cardSwipeStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { scale: cardScale.value },
    ],
  }));

  const deleteActionStyle = useAnimatedStyle(() => {
    const progress = Math.min(1, Math.abs(translateX.value) / SWIPE_ACTION_WIDTH);
    return {
      opacity: progress,
      transform: [{ scale: 0.85 + 0.15 * progress }],
    };
  });

  const heartAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: heartScale.value }],
  }));

  const rippleAnimStyle = useAnimatedStyle(() => ({
    opacity: rippleOpacity.value,
    transform: [{ scale: rippleScale.value }],
  }));

  const timeStr = formatTimeFromIso(meal.eatenAt);

  return (
    <Animated.View style={[styles.swipeShell, rowAnimStyle]}>
      <Animated.View
        style={[
          styles.deleteBehind,
          { backgroundColor: colors.statusOver },
          deleteActionStyle,
        ]}
      >
        <Pressable
          onPress={triggerCollapseAndDelete}
          accessibilityRole="button"
          accessibilityLabel={t('common.delete')}
          style={styles.deleteBtn}
        >
          <Trash2 size={18} color={colors.textInverse} />
          <Text style={[styles.deleteLabel, { color: colors.textInverse }]}>
            {t('common.delete')}
          </Text>
        </Pressable>
      </Animated.View>

      <GestureDetector gesture={panGesture}>
        <Animated.View style={cardSwipeStyle}>
          <Pressable
            onPress={() => {
              if (translateX.value < -20) {
                translateX.value = withSpring(0, BENTO_SPRING_SNAPPY);
                return;
              }
              onPress();
            }}
            onPressIn={() => {
              if (!reducedMotion) {
                cardScale.value = withSpring(0.97, BENTO_SPRING_SNAPPY);
              }
            }}
            onPressOut={() => {
              if (!reducedMotion) {
                cardScale.value = withSpring(1, BENTO_SPRING_SNAPPY);
              }
            }}
          >
            <GlassCard radius={20} contentStyle={styles.cardContent}>
              <View
                style={[
                  styles.thumbContainer,
                  imageValid && resolvedUri
                    ? {
                        backgroundColor: colors.glassInner,
                        borderColor: colors.glassBorder,
                        borderWidth: 1,
                      }
                    : {
                        backgroundColor: mealAccent.tint,
                        borderWidth: 0,
                      },
                ]}
              >
                {imageValid && resolvedUri ? (
                  <Image
                    source={{ uri: resolvedUri }}
                    style={styles.thumbImage}
                    resizeMode="cover"
                    onError={() => setImageValid(false)}
                  />
                ) : (
                  <View style={styles.placeholderBox}>
                    {meal.mealType === 'breakfast' ? (
                      <Sunrise size={22} color={mealAccent.accent} />
                    ) : meal.mealType === 'lunch' ? (
                      <Sun size={22} color={mealAccent.accent} />
                    ) : meal.mealType === 'dinner' ? (
                      <Moon size={21} color={mealAccent.accent} />
                    ) : (
                      <Sparkles size={21} color={mealAccent.accent} />
                    )}
                  </View>
                )}
              </View>

              <View style={styles.contentCol}>
                <Text
                  style={[
                    TYPOGRAPHY.cardTitle,
                    styles.title,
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
                  {timeStr ? `${timeStr} · ` : ''}
                  {t('common.proteinShort')} {Math.round(meal.totalProteinG)}g ·{' '}
                  {t('common.carbsShort')} {Math.round(meal.totalCarbsG)}g ·{' '}
                  {t('common.fatShort')} {Math.round(meal.totalFatG)}g
                </Text>
              </View>

              <View style={styles.rightCluster}>
                <View style={styles.kcalCol}>
                  <Text
                    style={[
                      styles.kcalValue,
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
                  hitSlop={10}
                  onPress={(e) => {
                    e.stopPropagation();
                    handleHeartPress();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={
                    meal.isFavorite
                      ? t('today.favoriteRemoved')
                      : t('today.favoriteAdded')
                  }
                  style={styles.iconBtn}
                >
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.heartRipple,
                      { borderColor: colors.statusOver },
                      rippleAnimStyle,
                    ]}
                  />
                  <Animated.View style={heartAnimStyle}>
                    <Heart
                      size={20}
                      color={
                        meal.isFavorite
                          ? colors.statusOver
                          : colors.textSecondary
                      }
                      fill={meal.isFavorite ? colors.statusOver : 'transparent'}
                    />
                  </Animated.View>
                </Pressable>
              </View>
            </GlassCard>
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  swipeShell: {
    position: 'relative',
    justifyContent: 'center',
  },
  deleteBehind: {
    position: 'absolute',
    right: 0,
    top: 2,
    bottom: 2,
    width: SWIPE_ACTION_WIDTH,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtn: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  deleteLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  cardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 13,
    gap: 12,
  },
  thumbContainer: {
    width: 48,
    height: 48,
    borderRadius: 15,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  placeholderBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  contentCol: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  title: {
    flexShrink: 1,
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
  kcalValue: {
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
  iconBtn: {
    padding: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heartRipple: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: RADII.pill,
    borderWidth: 2,
  },
});
