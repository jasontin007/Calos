import React, { useEffect, useRef, useState } from 'react';
import {
  Dimensions,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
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
import Svg, { Circle } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { Copy, Heart, Trash2 } from 'lucide-react-native';
import type { Meal } from '@calos/shared';
import { hapticLight, hapticMedium } from '../services/haptics';
import {
  SWIPE_ACTION_WIDTH,
  SWIPE_ACTIVE_OFFSET_X,
  SWIPE_FAIL_OFFSET_Y,
  SWIPE_OPEN_WIDTH,
  clampSwipeX,
  resolveSwipeOpen,
} from '../services/meal-swipe';
import {
  checkThumbnailExists,
  resolveThumbnailUri,
} from '../services/image-service';
import { useTheme } from '../theme/ThemeProvider';
import {
  MOTION_SPRING_SNAP,
  RADII,
  SPACING,
  TYPOGRAPHY,
  tabularNums,
} from '../theme/tokens';
import { DeleteMealConfirmModal } from './DeleteMealConfirmModal';
import { GlassCard } from './GlassCard';
import { LiquidGlassSurface } from './LiquidGlassSurface';
import { MealCategoryIcon } from './MealCategoryIcon';

export interface MealCardProps {
  meal: Meal;
  onPress: () => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
  /** Swipe-revealed copy action (UX Quick Wins #3). */
  onCopy?: () => void;
  /**
   * Controlled swipe-open state so the list keeps only one card open
   * at a time. Omit for uncontrolled (single-card) use.
   */
  isSwipeOpen?: boolean;
  onSwipeOpenChange?: (open: boolean) => void;
  /** Fired when a swipe starts on a closed card (close any other). */
  onSwipeStart?: () => void;
}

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
 * Solid list MealCard (UX Quick Wins #1) with Bento press spring,
 * favorite heart bounce + halo ripple, and swipe-left to reveal
 * copy / delete actions (#3, two 72px buttons, gesture-handler Pan;
 * horizontal activation offset + vertical fail offset split the
 * swipe from list scrolling).
 */
export function MealCard({
  meal,
  onPress,
  onToggleFavorite,
  onDelete,
  onCopy,
  isSwipeOpen,
  onSwipeOpenChange,
  onSwipeStart,
}: MealCardProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();

  const resolvedUri = resolveThumbnailUri(meal.photoLocalUri);
  const [imageValid, setImageValid] = useState<boolean>(Boolean(resolvedUri));
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<{
    top: number;
    right: number;
  } | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const moreBtnRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const deletingRef = useRef(false);
  const [internalSwipeOpen, setInternalSwipeOpen] = useState(false);
  const swipeOpen = isSwipeOpen ?? internalSwipeOpen;
  const openWidth = onCopy ? SWIPE_OPEN_WIDTH : SWIPE_ACTION_WIDTH;
  const swipeOpenRef = useRef(swipeOpen);
  swipeOpenRef.current = swipeOpen;

  const setSwipeOpen = (open: boolean) => {
    if (isSwipeOpen === undefined) {
      setInternalSwipeOpen(open);
    }
    onSwipeOpenChange?.(open);
  };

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

  // Parent-driven open/close (e.g. another card opened): spring to
  // match. Skipped while this card is being deleted.
  useEffect(() => {
    if (deletingRef.current) {
      return;
    }
    translateX.value = withSpring(
      swipeOpen ? -openWidth : 0,
      MOTION_SPRING_SNAP
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swipeOpen]);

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

  const handleSwipeSettle = (open: boolean) => {
    if (open && !swipeOpenRef.current) {
      hapticLight();
    }
    setSwipeOpen(open);
  };

  const panGesture = usePanGesture({
    // Horizontal/vertical split: activate only after clear sideways
    // travel, fail if the finger moves vertically first (scroll).
    activeOffsetX: [-SWIPE_ACTIVE_OFFSET_X, SWIPE_ACTIVE_OFFSET_X],
    failOffsetY: [-SWIPE_FAIL_OFFSET_Y, SWIPE_FAIL_OFFSET_Y],
    onBegin: () => {
      'worklet';
      dragStartX.value = translateX.value;
      if (onSwipeStart) {
        scheduleOnRN(onSwipeStart);
      }
    },
    onUpdate: (event) => {
      'worklet';
      translateX.value = clampSwipeX(dragStartX.value + event.translationX, openWidth);
    },
    onDeactivate: (event) => {
      'worklet';
      if (event.canceled) {
        translateX.value = withSpring(0, MOTION_SPRING_SNAP);
        scheduleOnRN(handleSwipeSettle, false);
        return;
      }
      const open = resolveSwipeOpen(translateX.value, event.velocityX, openWidth);
      translateX.value = withSpring(
        open ? -openWidth : 0,
        MOTION_SPRING_SNAP
      );
      scheduleOnRN(handleSwipeSettle, open);
    },
  });

  const handleOpenMenu = () => {
    hapticLight();
    const win =
      typeof Dimensions?.get === 'function'
        ? Dimensions.get('window')
        : { width: 390, height: 844 };
    const menuHeight = onCopy ? 178 : 134;
    if (typeof moreBtnRef.current?.measureInWindow === 'function') {
      moreBtnRef.current.measureInWindow((x, y, width, height) => {
        const belowTop = y + height + 6;
        const top =
          belowTop + menuHeight > win.height - 20
            ? Math.max(16, y - menuHeight - 6)
            : belowTop;
        const right = Math.max(
          12,
          Math.min(win.width - 188, win.width - (x + width))
        );
        setMenuAnchor({ top, right });
        setMenuOpen(true);
      });
      return;
    }
    setMenuAnchor({ top: 120, right: 16 });
    setMenuOpen(true);
  };

  const handleRequestDeleteFromSwipe = () => {
    setSwipeOpen(false);
    translateX.value = withSpring(0, MOTION_SPRING_SNAP);
    setDeleteConfirmOpen(true);
  };

  const handleCopyPress = () => {
    setSwipeOpen(false);
    translateX.value = withSpring(0, MOTION_SPRING_SNAP);
    onCopy?.();
  };

  const handleHeartPress = () => {
    hapticMedium();
    const becomingFav = !meal.isFavorite;
    if (!reducedMotion) {
      heartScale.value = withSequence(
        withSpring(1.22, MOTION_SPRING_SNAP),
        withSpring(1, MOTION_SPRING_SNAP)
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
    const progress = Math.min(1, Math.abs(translateX.value) / openWidth);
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
        pointerEvents={swipeOpen ? 'auto' : 'none'}
        aria-hidden={!swipeOpen || undefined}
        accessibilityElementsHidden={!swipeOpen}
        importantForAccessibility={swipeOpen ? 'auto' : 'no-hide-descendants'}
        style={[styles.actionsBehind, { width: openWidth }, deleteActionStyle]}
      >
        {onCopy && (
          <Pressable
            onPress={handleCopyPress}
            disabled={!swipeOpen}
            accessible={swipeOpen}
            tabIndex={swipeOpen ? 0 : -1}
            aria-hidden={!swipeOpen || undefined}
            accessibilityRole="button"
            accessibilityLabel={t('today.copyMeal', { title: meal.title })}
            style={[
              styles.actionBtn,
              styles.copyActionBtn,
              { backgroundColor: colors.brandPrimary },
            ]}
          >
            <Copy size={18} color={colors.textInverse} />
            <Text style={[styles.actionLabel, { color: colors.textInverse }]}>
              {t('common.copy')}
            </Text>
          </Pressable>
        )}
        <Pressable
          onPress={handleRequestDeleteFromSwipe}
          disabled={!swipeOpen}
          accessible={swipeOpen}
          tabIndex={swipeOpen ? 0 : -1}
          aria-hidden={!swipeOpen || undefined}
          accessibilityRole="button"
          accessibilityLabel={t('today.deleteMealAction', {
            title: meal.title,
          })}
          style={[
            styles.actionBtn,
            onCopy ? styles.deleteActionBtn : styles.singleActionBtn,
            { backgroundColor: colors.statusOver },
          ]}
        >
          <Trash2 size={18} color={colors.textInverse} />
          <Text style={[styles.actionLabel, { color: colors.textInverse }]}>
            {t('common.delete')}
          </Text>
        </Pressable>
      </Animated.View>

      <GestureDetector gesture={panGesture}>
        <Animated.View style={cardSwipeStyle}>
          <GlassCard variant="solid" radius={18} contentStyle={styles.cardContent}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${meal.title} ${Math.round(meal.totalCalories).toLocaleString()} ${t('common.kcal')}`}
              onPress={() => {
                if (translateX.value < -20) {
                  setSwipeOpen(false);
                  translateX.value = withSpring(0, MOTION_SPRING_SNAP);
                  return;
                }
                onPress();
              }}
              onPressIn={() => {
                if (!reducedMotion) {
                  cardScale.value = withSpring(0.97, MOTION_SPRING_SNAP);
                }
              }}
              onPressOut={() => {
                if (!reducedMotion) {
                  cardScale.value = withSpring(1, MOTION_SPRING_SNAP);
                }
              }}
              style={styles.cardMainPress}
            >
              <View
                style={[
                  styles.thumbContainer,
                  { backgroundColor: colors.bgSubtle },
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
                  <MealCategoryIcon
                    title={meal.title}
                    size={18}
                    color={colors.textSecondary}
                  />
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
                    styles.metaLine,
                    tabularNums(),
                    { color: colors.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {timeStr ? `${timeStr} · ` : ''}
                  {t(`today.${meal.mealType}`)}
                </Text>

                <Text
                  style={[
                    styles.macroLine,
                    tabularNums(),
                    { color: colors.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {t('common.proteinShort')} {Math.round(meal.totalProteinG)}g ·{' '}
                  {t('common.carbsShort')} {Math.round(meal.totalCarbsG)}g ·{' '}
                  {t('common.fatShort')} {Math.round(meal.totalFatG)}g
                </Text>
              </View>

              <View style={styles.kcalCol}>
                <Text
                  style={[
                    styles.kcalValue,
                    tabularNums(),
                    { color: colors.textPrimary },
                  ]}
                >
                  {Math.round(meal.totalCalories).toLocaleString()}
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
            </Pressable>

            <View style={styles.rightCluster}>
              <Pressable
                hitSlop={6}
                onPress={(e) => {
                  e?.stopPropagation?.();
                  handleHeartPress();
                }}
                accessibilityRole="button"
                accessibilityLabel={
                  meal.isFavorite
                    ? t('favorites.unfavoriteMealAction', {
                        title: meal.title,
                      })
                    : t('favorites.favoriteMealAction', {
                        title: meal.title,
                      })
                }
                accessibilityState={{ selected: meal.isFavorite }}
                style={styles.iconBtn}
              >
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.heartRipple,
                    { borderColor: colors.macroFat },
                    rippleAnimStyle,
                  ]}
                />
                <Animated.View style={heartAnimStyle}>
                  <Heart
                    size={16}
                    color={
                      meal.isFavorite
                        ? colors.macroFat
                        : colors.textSecondary
                    }
                    fill={meal.isFavorite ? colors.macroFat : 'transparent'}
                  />
                </Animated.View>
              </Pressable>

              <View ref={moreBtnRef} collapsable={false}>
                <Pressable
                  hitSlop={6}
                  onPress={(e) => {
                    e?.stopPropagation?.();
                    handleOpenMenu();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${meal.title} ${t('today.moreActions')}`}
                  accessibilityState={{ expanded: menuOpen }}
                  aria-expanded={menuOpen}
                  style={({ pressed }) => [
                    styles.iconBtn,
                    { transform: [{ scale: pressed ? 0.92 : 1 }] },
                  ]}
                >
                  <Svg width={16} height={16} viewBox="0 0 24 24">
                    <Circle cx={5} cy={12} r={1.8} fill={colors.textSecondary} />
                    <Circle cx={12} cy={12} r={1.8} fill={colors.textSecondary} />
                    <Circle cx={19} cy={12} r={1.8} fill={colors.textSecondary} />
                  </Svg>
                </Pressable>
              </View>
            </View>
          </GlassCard>
        </Animated.View>
      </GestureDetector>

      {menuOpen && (
        <Modal
          visible={menuOpen}
          transparent
          animationType="fade"
          presentationStyle="overFullScreen"
          statusBarTranslucent
          onRequestClose={() => setMenuOpen(false)}
        >
          <View style={styles.menuBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              tabIndex={-1}
              accessible={false}
              onPress={() => setMenuOpen(false)}
            />
            <View
              style={[
                styles.menuWrap,
                {
                  top: menuAnchor?.top ?? 120,
                  right: menuAnchor?.right ?? 16,
                },
              ]}
            >
              <LiquidGlassSurface
                radius={RADII.lg}
                fallbackBg={colors.bgSurface}
                fallbackBorder={colors.glassBorder}
                contentStyle={styles.menuCard}
              >
                {onCopy && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setMenuOpen(false);
                      onCopy();
                    }}
                    style={({ pressed }) => [
                      styles.menuItem,
                      {
                        backgroundColor: colors.bgSubtle,
                        transform: [{ scale: pressed ? 0.98 : 1 }],
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.menuItemText,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {t('today.copyThisMeal')}
                    </Text>
                  </Pressable>
                )}

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setMenuOpen(false);
                    onPress();
                  }}
                  style={({ pressed }) => [
                    styles.menuItem,
                    {
                      backgroundColor: colors.bgSubtle,
                      transform: [{ scale: pressed ? 0.98 : 1 }],
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.menuItemText,
                      { color: colors.textPrimary },
                    ]}
                  >
                    {t('common.edit')}
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setMenuOpen(false);
                    setDeleteConfirmOpen(true);
                  }}
                  style={({ pressed }) => [
                    styles.menuItem,
                    {
                      backgroundColor: colors.statusOverSoft,
                      transform: [{ scale: pressed ? 0.98 : 1 }],
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.menuItemText,
                      { color: colors.statusOver },
                    ]}
                  >
                    {t('common.delete')}
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => setMenuOpen(false)}
                  style={({ pressed }) => [
                    styles.menuCancel,
                    { transform: [{ scale: pressed ? 0.98 : 1 }] },
                  ]}
                >
                  <Text
                    style={[
                      styles.menuCancelText,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t('common.cancel')}
                  </Text>
                </Pressable>
              </LiquidGlassSurface>
            </View>
          </View>
        </Modal>
      )}

      <DeleteMealConfirmModal
        visible={deleteConfirmOpen}
        mealTitle={meal.title}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => {
          setDeleteConfirmOpen(false);
          triggerCollapseAndDelete();
        }}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  swipeShell: {
    position: 'relative',
    justifyContent: 'center',
  },
  actionsBehind: {
    position: 'absolute',
    right: 0,
    top: 2,
    bottom: 2,
    flexDirection: 'row',
  },
  actionBtn: {
    width: SWIPE_ACTION_WIDTH,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  copyActionBtn: {
    borderTopLeftRadius: RADII.lg,
    borderBottomLeftRadius: RADII.lg,
  },
  deleteActionBtn: {
    borderTopRightRadius: RADII.lg,
    borderBottomRightRadius: RADII.lg,
  },
  singleActionBtn: {
    borderRadius: RADII.lg,
  },
  actionLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  cardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    gap: 4,
  },
  cardMainPress: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minWidth: 0,
  },
  thumbContainer: {
    width: 40,
    height: 40,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  contentCol: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  title: {
    flexShrink: 1,
  },
  metaLine: {
    fontSize: 11.5,
    fontWeight: '500',
    lineHeight: 15,
  },
  macroLine: {
    fontSize: 11.5,
    fontWeight: '500',
    lineHeight: 15,
    opacity: 0.88,
  },
  rightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 0,
    flexShrink: 0,
  },
  kcalCol: {
    alignItems: 'flex-end',
    marginRight: 4,
  },
  kcalValue: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 19,
  },
  kcalUnit: {
    fontSize: 11.5,
    fontWeight: '500',
    lineHeight: 14,
  },
  iconBtn: {
    width: 30,
    height: 32,
    borderRadius: RADII.pill,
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
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.14)',
  },
  menuWrap: {
    position: 'absolute',
    width: 176,
  },
  menuCard: {
    padding: 6,
    gap: 4,
  },
  menuItem: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  menuItemText: {
    fontSize: 14,
    fontWeight: '500',
  },
  menuCancel: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  menuCancelText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
});
