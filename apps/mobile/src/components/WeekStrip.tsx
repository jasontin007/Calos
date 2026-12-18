import React, { useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { LinearGradient } from 'expo-linear-gradient';
import { isCompliantDay, type DailyCalorieSummary } from '@calos/shared';
import { hapticSelection } from '../services/haptics';
import { useTheme } from '../theme/ThemeProvider';
import {
  BENTO_SPRING_SNAPPY,
  RADII,
  TYPOGRAPHY,
  tabularNums,
  type ThemeColors,
} from '../theme/tokens';
import { GlassCard } from './GlassCard';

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

  const handleShiftWeek = useCallback(
    (deltaWeeks: number) => {
      hapticSelection();
      onSelectDateKey(shiftDateKey(selectedDateKey, deltaWeeks * 7));
    },
    [selectedDateKey, onSelectDateKey]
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
      shiftX.value = withSpring(0, BENTO_SPRING_SNAPPY);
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
        <GlassCard radius={20} contentStyle={styles.container}>
          <View style={styles.daysRow}>
            {weekDays.map((day) => {
              const isSelected = day.dateKey === selectedDateKey;
              const isToday = day.dateKey === todayKey;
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

              const selectedGrad: readonly [string, string] = isOver
                ? [colors.statusOver, '#FB923C']
                : [colors.brandPrimary, colors.brandSecondary];

              return (
                <Pressable
                  key={day.dateKey}
                  onPress={() => {
                    if (!isSelected) {
                      hapticSelection();
                      onSelectDateKey(day.dateKey);
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityState={isSelected ? { selected: true } : {}}
                  style={({ pressed }) => [
                    styles.dayPill,
                    !isSelected && {
                      backgroundColor: isToday ? colors.glassInner : 'transparent',
                      borderColor: isToday
                        ? colors.brandSecondary
                        : 'transparent',
                    },
                    isSelected && {
                      borderColor: 'transparent',
                      shadowColor: isOver
                        ? colors.statusOver
                        : colors.brandPrimary,
                      shadowOffset: { width: 0, height: 4 },
                      shadowOpacity: 0.3,
                      shadowRadius: 10,
                      elevation: 2,
                    },
                    {
                      transform: [{ scale: pressed ? 0.93 : 1 }],
                    },
                  ]}
                >
                  {isSelected && (
                    <LinearGradient
                      colors={selectedGrad}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={[StyleSheet.absoluteFill, styles.dayPillGrad]}
                    />
                  )}
                  <Text
                    style={[
                      TYPOGRAPHY.micro,
                      styles.weekdayText,
                      {
                        color: isSelected
                          ? 'rgba(255, 255, 255, 0.9)'
                          : colors.textSecondary,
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
                        color: isSelected ? '#FFFFFF' : colors.textPrimary,
                        fontWeight: isSelected || isToday ? '800' : '700',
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
                      style={[styles.statusDot, { backgroundColor: dotColor }]}
                    />
                  </View>
                </Pressable>
              );
            })}
          </View>
        </GlassCard>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 6,
  },
  daysRow: {
    flexDirection: 'row',
    gap: 3,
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
  },
  dayPillGrad: {
    borderRadius: 15,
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
    width: 10,
    height: 10,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotHaloSelected: {
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: RADII.pill,
  },
});
