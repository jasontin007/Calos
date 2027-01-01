import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { isCompliantDay, type DailyCalorieSummary } from '@calos/shared';
import { hapticSelection } from '../services/haptics';
import { useTheme } from '../theme/ThemeProvider';
import {
  MOTION_SPRING_SNAP,
  RADII,
  TYPOGRAPHY,
  tabularNums,
  type ThemeColors,
} from '../theme/tokens';

export interface WeekStripProps {
  selectedDateKey: string;
  todayKey: string;
  summariesByDate: ReadonlyMap<string, DailyCalorieSummary>;
  targetCalories: number;
  onSelectDateKey: (dateKey: string) => void;
  locale: string;
}

const WEEKDAYS_ZH = ['一', '二', '三', '四', '五', '六', '日'] as const;
const WEEKDAYS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function parseUtcDate(dateKey: string): Date {
  const parts = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  }
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
}

function formatUtcDateKey(dt: Date): string {
  const yyyy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const dt = parseUtcDate(dateKey);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatUtcDateKey(dt);
}

/** Resolves week-strip status dot color strictly from day compliance state. */
export function resolveWeekDayDotColor(params: {
  hasMeals: boolean;
  isOver: boolean;
  isCompliant: boolean;
  colors: Pick<
    ThemeColors,
    'borderSubtle' | 'statusOver' | 'brandPrimary' | 'brandSecondary'
  >;
}): string {
  const { hasMeals, isOver, isCompliant, colors } = params;
  if (!hasMeals) {
    return colors.borderSubtle;
  }
  if (isOver) {
    return colors.statusOver;
  }
  if (isCompliant) {
    return colors.brandPrimary;
  }
  return colors.brandSecondary;
}

/**
 * Single-row Mon–Sun Liquid Glass week strip matching Direction A.
 * Supports horizontal swipe left/right to page between weeks.
 */
export function WeekStrip({
  selectedDateKey,
  todayKey,
  summariesByDate,
  targetCalories,
  onSelectDateKey,
  locale,
}: WeekStripProps) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const shiftX = useSharedValue(0);
  const pillX = useSharedValue(0);
  const pillW = useSharedValue(0);
  const pillH = useSharedValue(0);
  const pillOpacity = useSharedValue(0);
  const [slotLayouts, setSlotLayouts] = useState<
    Record<number, { x: number; width: number; height: number }>
  >({});
  const hasPositionedRef = useRef(false);
  const prevWeekStartRef = useRef<string | null>(null);

  const isZh = locale.startsWith('zh');
  const weekdays = isZh ? WEEKDAYS_ZH : WEEKDAYS_EN;

  const weekDays = useMemo(() => {
    const anchor = parseUtcDate(selectedDateKey);
    const utcDay = anchor.getUTCDay(); // 0=Sun..6=Sat
    const mondayOffset = utcDay === 0 ? -6 : 1 - utcDay;
    const monday = new Date(anchor.getTime());
    monday.setUTCDate(anchor.getUTCDate() + mondayOffset);

    return Array.from({ length: 7 }, (_, index) => {
      const dt = new Date(monday.getTime());
      dt.setUTCDate(monday.getUTCDate() + index);
      return {
        dateKey: formatUtcDateKey(dt),
        dayNumber: dt.getUTCDate(),
        weekdayLabel: weekdays[index],
      };
    });
  }, [selectedDateKey, weekdays]);

  const weekStartKey = weekDays[0]?.dateKey ?? '';
  const selectedIndex = weekDays.findIndex(
    (day) => day.dateKey === selectedDateKey
  );
  const activeSlot = selectedIndex >= 0 ? slotLayouts[selectedIndex] : undefined;
  const selectedSummary = summariesByDate.get(selectedDateKey);
  const selectedIsOver = Boolean(
    selectedSummary &&
      selectedSummary.mealCount > 0 &&
      targetCalories > 0 &&
      selectedSummary.totalCalories > targetCalories * 1.1
  );
  const selectedBg = selectedIsOver ? colors.statusOver : colors.ctaBg;
  const selectedInk = selectedIsOver ? colors.textInverse : colors.ctaInk;

  useEffect(() => {
    if (!activeSlot || activeSlot.width <= 0 || activeSlot.height <= 0) {
      return;
    }

    cancelAnimation(pillX);
    cancelAnimation(pillW);
    cancelAnimation(pillH);
    cancelAnimation(pillOpacity);

    const weekChanged = prevWeekStartRef.current !== weekStartKey;
    prevWeekStartRef.current = weekStartKey;

    if (!hasPositionedRef.current || weekChanged || reducedMotion) {
      hasPositionedRef.current = true;
      pillX.value = activeSlot.x;
      pillW.value = activeSlot.width;
      pillH.value = activeSlot.height;
      pillOpacity.value = 1;
      return;
    }

    pillX.value = withSpring(activeSlot.x, MOTION_SPRING_SNAP);
    pillW.value = withSpring(activeSlot.width, MOTION_SPRING_SNAP);
    pillH.value = withSpring(activeSlot.height, MOTION_SPRING_SNAP);
    pillOpacity.value = withTiming(1, { duration: 140 });
  }, [
    activeSlot,
    weekStartKey,
    reducedMotion,
    pillX,
    pillW,
    pillH,
    pillOpacity,
  ]);

  useEffect(() => {
    return () => {
      cancelAnimation(pillX);
      cancelAnimation(pillW);
      cancelAnimation(pillH);
      cancelAnimation(pillOpacity);
    };
  }, [pillX, pillW, pillH, pillOpacity]);

  const slidingPillStyle = useAnimatedStyle(() => ({
    opacity: pillOpacity.value,
    width: pillW.value,
    height: pillH.value,
    transform: [{ translateX: pillX.value }],
  }));

  const handleDayLayout = (index: number, event: LayoutChangeEvent) => {
    const { x, width, height } = event.nativeEvent.layout;
    setSlotLayouts((prev) => {
      const existing = prev[index];
      if (
        existing &&
        Math.abs(existing.x - x) < 1 &&
        Math.abs(existing.width - width) < 1 &&
        Math.abs(existing.height - height) < 1
      ) {
        return prev;
      }
      return { ...prev, [index]: { x, width, height } };
    });
  };

  const handleShiftWeek = useCallback(
    (deltaWeeks: number) => {
      const shifted = shiftDateKey(selectedDateKey, deltaWeeks * 7);
      if (deltaWeeks > 0) {
        if (selectedDateKey >= todayKey) {
          return;
        }
        hapticSelection();
        onSelectDateKey(shifted > todayKey ? todayKey : shifted);
        return;
      }
      hapticSelection();
      onSelectDateKey(shifted);
    },
    [selectedDateKey, todayKey, onSelectDateKey]
  );

  const swipeGesture = usePanGesture({
    activeOffsetX: [-22, 22],
    failOffsetY: [-14, 14],
    onUpdate: (event) => {
      'worklet';
      if (!reducedMotion) {
        shiftX.value = Math.max(-24, Math.min(24, event.translationX * 0.25));
      }
    },
    onDeactivate: (event) => {
      'worklet';
      shiftX.value = withSpring(0, MOTION_SPRING_SNAP);
      if (event.canceled) {
        return;
      }
      if (event.translationX < -46 || event.velocityX < -380) {
        scheduleOnRN(handleShiftWeek, 1);
      } else if (event.translationX > 46 || event.velocityX > 380) {
        scheduleOnRN(handleShiftWeek, -1);
      }
    },
  });

  const panAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shiftX.value }],
  }));

  return (
    <GestureDetector gesture={swipeGesture}>
      <Animated.View style={panAnimStyle}>
        <View style={styles.container}>
          <View style={styles.daysRow}>
            {activeSlot && (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.slidingDayPill,
                  {
                    backgroundColor: selectedBg,
                  },
                  slidingPillStyle,
                ]}
              />
            )}

            {weekDays.map((day, index) => {
              const isSelected = day.dateKey === selectedDateKey;
              const isToday = day.dateKey === todayKey;
              const isFuture = day.dateKey > todayKey;
              const summary = summariesByDate.get(day.dateKey);
              const hasMeals = Boolean(summary && summary.mealCount > 0);
              const isOver = Boolean(
                hasMeals &&
                  summary &&
                  targetCalories > 0 &&
                  summary.totalCalories > targetCalories * 1.1
              );
              const isCompliant = isCompliantDay(summary, targetCalories);

              const dotColor = resolveWeekDayDotColor({
                hasMeals,
                isOver,
                isCompliant,
                colors,
              });

              const dayBg = isOver ? colors.statusOver : colors.ctaBg;
              const dayInk = isOver ? colors.textInverse : colors.ctaInk;

              return (
                <Pressable
                  key={day.dateKey}
                  disabled={isFuture}
                  onLayout={(event) => handleDayLayout(index, event)}
                  onPress={() => {
                    if (!isFuture && !isSelected) {
                      hapticSelection();
                      onSelectDateKey(day.dateKey);
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected, disabled: isFuture }}
                  style={({ pressed }) => [
                    styles.dayPill,
                    !isSelected && {
                      backgroundColor: isToday ? colors.glassInner : 'transparent',
                      borderColor: isToday
                        ? colors.borderSubtle
                        : 'transparent',
                    },
                    isSelected && {
                      borderColor: 'transparent',
                      backgroundColor: activeSlot ? 'transparent' : dayBg,
                    },
                    {
                      opacity: isFuture ? 0.36 : 1,
                      transform: [{ scale: pressed && !isFuture ? 0.94 : 1 }],
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.micro,
                      styles.weekdayText,
                      {
                        color: isSelected ? dayInk : colors.textSecondary,
                        opacity: 1,
                      },
                    ]}
                  >
                    {day.weekdayLabel}
                  </Text>
                  <Text
                    style={[
                      styles.dayNumberText,
                      tabularNums(),
                      {
                        color: isSelected ? selectedInk : colors.textPrimary,
                        fontWeight: isSelected || isToday ? '800' : '600',
                      },
                    ]}
                  >
                    {day.dayNumber}
                  </Text>
                  <View
                    style={[
                      styles.dotHalo,
                      isSelected && styles.dotHaloSelected,
                    ]}
                  >
                    <View
                      style={[
                        styles.statusDot,
                        { backgroundColor: isSelected ? dayInk : dotColor },
                      ]}
                    />
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 2,
  },
  daysRow: {
    flexDirection: 'row',
    gap: 3,
    position: 'relative',
  },
  slidingDayPill: {
    position: 'absolute',
    left: 0,
    top: 0,
    borderRadius: 15,
    overflow: 'hidden',
    zIndex: 0,
  },
  dayPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 15,
    borderWidth: 1,
    gap: 4,
    overflow: 'hidden',
    zIndex: 1,
  },
  weekdayText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 14,
  },
  dayNumberText: {
    fontSize: 15.5,
    lineHeight: 18,
  },
  dotHalo: {
    width: 8,
    height: 8,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotHaloSelected: {
    backgroundColor: 'transparent',
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: RADII.pill,
  },
});
