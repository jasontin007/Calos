import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Defs,
  Line,
  LinearGradient as SvgLinearGradient,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { LinearGradient } from 'expo-linear-gradient';
import type { DailyCalorieSummary } from '@calos/shared';
import { hapticSelection } from '../services/haptics';
import {
  isOverCalorieTarget,
  targetLineLabelLayout,
} from '../services/trend-charts';
import { useTheme } from '../theme/ThemeProvider';
import {
  BENTO_SPRING_CLAMPED,
  RADII,
  SPACING,
  TYPOGRAPHY,
  tabularNums,
} from '../theme/tokens';
import { GlassCard } from './GlassCard';

export type TrendRangeDays = 7 | 30;

export interface TrendChartProps {
  dailySummaries: ReadonlyArray<DailyCalorieSummary>;
  targetCalories: number;
  endDateKey: string;
  rangeDays: TrendRangeDays;
  onChangeRange?: (days: TrendRangeDays) => void;
  showHeaderToggle?: boolean;
  locale?: string;
}

const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'] as const;
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const AnimatedRect = Animated.createAnimatedComponent(Rect);

const MS_PER_DAY = 86_400_000;

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d) + deltaDays * MS_PER_DAY;
  const dt = new Date(utc);
  const yr = String(dt.getUTCFullYear()).padStart(4, '0');
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dy = String(dt.getUTCDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
}

interface AnimatedTrendBarProps {
  x: number;
  width: number;
  baselineY: number;
  targetHeight: number;
  rx: number;
  fill: string;
  opacity: number;
  delayMs: number;
  animateKey: string;
  reducedMotion: boolean;
}

function AnimatedTrendBar({
  x,
  width,
  baselineY,
  targetHeight,
  rx,
  fill,
  opacity,
  delayMs,
  animateKey,
  reducedMotion,
}: AnimatedTrendBarProps) {
  const heightSv = useSharedValue(reducedMotion ? targetHeight : 0);

  useEffect(() => {
    cancelAnimation(heightSv);
    if (reducedMotion) {
      heightSv.value = withTiming(targetHeight, { duration: 140 });
      return () => cancelAnimation(heightSv);
    }
    heightSv.value = 0;
    heightSv.value = withDelay(
      delayMs,
      withSpring(targetHeight, BENTO_SPRING_CLAMPED)
    );
    return () => cancelAnimation(heightSv);
  }, [targetHeight, delayMs, animateKey, reducedMotion, heightSv]);

  const animatedProps = useAnimatedProps(() => {
    const h = Math.max(0, heightSv.value);
    return {
      y: baselineY - h,
      height: h,
    };
  });

  return (
    <AnimatedRect
      x={x}
      y={baselineY}
      width={width}
      height={0}
      rx={rx}
      fill={fill}
      opacity={opacity}
      animatedProps={animatedProps}
    />
  );
}

export function TrendChart({
  dailySummaries,
  targetCalories,
  endDateKey,
  rangeDays,
  onChangeRange,
  showHeaderToggle = false,
  locale = 'zh-TW',
}: TrendChartProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const [chartWidth, setChartWidth] = useState(300);
  const [selectedIdx, setSelectedIdx] = useState<number>(rangeDays - 1);
  const isZh = locale.startsWith('zh');

  useEffect(() => {
    setSelectedIdx(rangeDays - 1);
  }, [rangeDays, endDateKey]);

  const handleLayout = (event: LayoutChangeEvent) => {
    const w = Math.floor(event.nativeEvent.layout.width);
    if (w > 120 && w !== chartWidth) {
      setChartWidth(w);
    }
  };

  const bars = useMemo(() => {
    const map = new Map<string, DailyCalorieSummary>();
    for (const row of dailySummaries) {
      map.set(row.dateKey, row);
    }

    const result: Array<{
      dateKey: string;
      shortLabel: string;
      axisLabel: string;
      calloutLabel: string;
      calories: number;
      mealCount: number;
    }> = [];

    for (let offset = -(rangeDays - 1); offset <= 0; offset += 1) {
      const dateKey = shiftDateKey(endDateKey, offset);
      const summary = map.get(dateKey);
      const [yy, mm, dd] = dateKey.split('-').map(Number);
      const dt = new Date(Date.UTC(yy, mm - 1, dd));
      const weekday = isZh
        ? WEEKDAYS_ZH[dt.getUTCDay()]
        : WEEKDAYS_EN[dt.getUTCDay()];
      const shortDate = `${mm}/${dd}`;
      result.push({
        dateKey,
        shortLabel: shortDate,
        axisLabel: rangeDays === 7 ? weekday : shortDate,
        calloutLabel:
          rangeDays === 7 ? (isZh ? `週${weekday}` : weekday) : shortDate,
        calories: summary?.totalCalories ?? 0,
        mealCount: summary?.mealCount ?? 0,
      });
    }
    return result;
  }, [dailySummaries, endDateKey, rangeDays, isZh]);

  const maxCalories = useMemo(() => {
    const peak = bars.reduce((max, b) => Math.max(max, b.calories), 0);
    return Math.max(targetCalories * 1.22, peak * 1.12, 500);
  }, [bars, targetCalories]);

  const svgHeight = 186;
  const paddingTop = 26;
  const paddingBottom = 26;
  const paddingLeft = 4;
  const paddingRight = 4;
  const plotWidth = Math.max(100, chartWidth - paddingLeft - paddingRight);
  const plotHeight = svgHeight - paddingTop - paddingBottom;

  const targetY =
    paddingTop + plotHeight * (1 - Math.min(targetCalories / maxCalories, 1));
  const baselineY = paddingTop + plotHeight;

  const slotWidth = plotWidth / Math.max(bars.length, 1);
  const barWidth = Math.max(
    rangeDays === 7 ? 24 : 6,
    Math.min(28, slotWidth * 0.56)
  );

  const safeSelectedIdx = Math.min(
    Math.max(0, selectedIdx),
    Math.max(0, bars.length - 1)
  );
  const selectedBar = bars[safeSelectedIdx];
  const selectedIsOver = Boolean(
    selectedBar && isOverCalorieTarget(selectedBar.calories, targetCalories)
  );
  const animateKey = `${rangeDays}-${endDateKey}`;
  const targetLabel = `${t('trends.targetLine')} ${targetCalories.toLocaleString()}`;
  const targetLabelLayout = targetLineLabelLayout({
    label: targetLabel,
    plotLeft: paddingLeft,
    plotWidth,
    targetY,
  });

  return (
    <GlassCard variant="solid" radius={18} contentStyle={styles.card}>
      <View style={styles.headerRow}>
        <Text style={[TYPOGRAPHY.sectionTitle, { color: colors.textPrimary }]}>
          {t('trends.chartDailyTitle')}
        </Text>

        {selectedBar && (
          <View
            style={[
              styles.calloutPill,
              {
                backgroundColor: selectedIsOver
                  ? colors.statusOverSoft
                  : selectedBar.calories > 0
                    ? colors.glassActivePill
                    : colors.bgSubtle,
              },
            ]}
          >
            <Text
              style={[
                styles.calloutText,
                tabularNums(),
                {
                  color: selectedIsOver
                    ? colors.statusOver
                    : selectedBar.calories > 0
                      ? colors.brandPrimary
                      : colors.textSecondary,
                },
              ]}
            >
              {selectedBar.calloutLabel} · {Math.round(selectedBar.calories)}{' '}
              {t('common.kcal')}
            </Text>
          </View>
        )}
      </View>

      {showHeaderToggle && onChangeRange && (
        <View
          style={[
            styles.toggleGroup,
            {
              backgroundColor: colors.bgSubtle,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          {([7, 30] as const).map((days) => {
            const active = rangeDays === days;
            return (
              <Pressable
                key={days}
                accessibilityRole="button"
                onPress={() => {
                  if (days !== rangeDays) {
                    hapticSelection();
                    onChangeRange(days);
                  }
                }}
                style={({ pressed }) => [
                  styles.toggleBtn,
                  { transform: [{ scale: pressed ? 0.94 : 1 }] },
                ]}
              >
                {active && (
                  <LinearGradient
                    colors={[colors.brandPrimary, colors.brandSecondary]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[StyleSheet.absoluteFill, styles.toggleGrad]}
                  />
                )}
                <Text
                  style={[
                    styles.toggleText,
                    { color: active ? '#FFFFFF' : colors.textSecondary },
                  ]}
                >
                  {days === 7 ? t('trends.range7d') : t('trends.range30d')}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      <View onLayout={handleLayout} style={styles.chartWrapper}>
        <Svg width={chartWidth} height={svgHeight}>
          <Defs>
            <SvgLinearGradient
              id="trendBarGrad"
              x1="0%"
              y1="0%"
              x2="0%"
              y2="100%"
            >
              <Stop offset="0%" stopColor={colors.brandSecondary} />
              <Stop offset="100%" stopColor={colors.brandPrimary} />
            </SvgLinearGradient>
          </Defs>

          {/* Animated Pill Bars */}
          {bars.map((bar, idx) => {
            const ratio = Math.min(bar.calories / maxCalories, 1);
            const barHeight =
              bar.calories > 0 ? Math.max(8, ratio * plotHeight) : 8;
            const x = paddingLeft + idx * slotWidth + (slotWidth - barWidth) / 2;
            const isSelected = idx === safeSelectedIdx;

            let fillColor = colors.macroTrack;
            let fillOpacity = isSelected ? 0.95 : 0.65;
            if (bar.calories > 0) {
              fillColor = isOverCalorieTarget(bar.calories, targetCalories)
                ? colors.statusOver
                : 'url(#trendBarGrad)';
              fillOpacity = isSelected ? 1 : 0.56;
            }

            const showLabel =
              rangeDays === 7 ||
              idx === 0 ||
              idx === bars.length - 1 ||
              (idx % 7 === 0 && bars.length - 1 - idx >= 4);

            return (
              <React.Fragment key={bar.dateKey}>
                <AnimatedTrendBar
                  x={x}
                  width={barWidth}
                  baselineY={baselineY}
                  targetHeight={barHeight}
                  rx={Math.min(barWidth / 2, 12)}
                  fill={fillColor}
                  opacity={fillOpacity}
                  delayMs={Math.min(idx * (rangeDays === 7 ? 38 : 10), 280)}
                  animateKey={animateKey}
                  reducedMotion={Boolean(reducedMotion)}
                />
                {showLabel && (
                  <SvgText
                    x={x + barWidth / 2}
                    y={svgHeight - 5}
                    fontSize={12}
                    fontWeight={isSelected ? '800' : '600'}
                    fill={isSelected ? colors.textPrimary : colors.textSecondary}
                    textAnchor="middle"
                  >
                    {bar.axisLabel}
                  </SvgText>
                )}
              </React.Fragment>
            );
          })}

          {/* Dashed target line above the bars (UX Quick Wins #4) */}
          <Line
            x1={paddingLeft}
            y1={targetY}
            x2={paddingLeft + plotWidth}
            y2={targetY}
            stroke={colors.brandPrimary}
            strokeWidth={1.5}
            strokeDasharray="5,4"
            opacity={0.9}
          />
          {/* Backing pill keeps the label readable over any bar */}
          <Rect
            x={targetLabelLayout.pillX}
            y={targetLabelLayout.pillY}
            width={targetLabelLayout.pillWidth}
            height={targetLabelLayout.pillHeight}
            rx={targetLabelLayout.pillHeight / 2}
            fill={colors.bgSurface}
            opacity={0.88}
            stroke={colors.borderSubtle}
            strokeWidth={0.75}
          />
          <SvgText
            x={targetLabelLayout.textX}
            y={targetLabelLayout.textY}
            fontSize={10.5}
            fontWeight="700"
            fill={colors.brandPrimary}
            textAnchor="start"
          >
            {targetLabel}
          </SvgText>
        </Svg>

        {/* Transparent Touch Columns for Tap Inspection */}
        <View pointerEvents="box-none" style={styles.hitOverlay}>
          {bars.map((bar, idx) => (
            <Pressable
              key={bar.dateKey}
              onPress={() => {
                hapticSelection();
                setSelectedIdx(idx);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${bar.shortLabel} ${Math.round(bar.calories)}`}
              style={[
                styles.hitColumn,
                {
                  left: paddingLeft + idx * slotWidth,
                  width: slotWidth,
                },
              ]}
            />
          ))}
        </View>
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 15,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  calloutPill: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  calloutText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  toggleGroup: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    borderRadius: RADII.pill,
    borderWidth: 1,
    padding: 3,
    gap: 2,
  },
  toggleBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  toggleGrad: {
    borderRadius: RADII.pill,
  },
  toggleText: {
    fontSize: 11,
    fontWeight: '700',
  },
  chartWrapper: {
    width: '100%',
    alignItems: 'center',
    position: 'relative',
  },
  hitOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  hitColumn: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
});
