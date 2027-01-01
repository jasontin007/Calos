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
  Line,
  Rect,
  Text as SvgText,
} from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import type { DailyCalorieSummary } from '@calos/shared';
import { hapticSelection } from '../services/haptics';
import {
  isOverCalorieTarget,
} from '../services/trend-charts';
import { useTheme } from '../theme/ThemeProvider';
import {
  MOTION_SPRING_FLOW,
  RADII,
  SPACING,
  TYPOGRAPHY,
  tabularNums,
} from '../theme/tokens';
import { GlassCard } from './GlassCard';
import { SlidingSegmentedControl } from './SlidingSegmentedControl';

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
      withSpring(targetHeight, MOTION_SPRING_FLOW)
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
  const animateKey = `${rangeDays}-${endDateKey}`;
  const targetLabel = `${t('trends.targetLine')} ${targetCalories.toLocaleString()}`;

  return (
    <GlassCard variant="solid" radius={20} contentStyle={styles.card}>
      <View style={styles.headerRow}>
        <Text style={[TYPOGRAPHY.sectionTitle, { color: colors.textPrimary }]}>
          {t('trends.chartDailyTitle')}
        </Text>

        {selectedBar && (
          <Text
            style={[
              styles.calloutText,
              tabularNums(),
              { color: colors.textSecondary },
            ]}
          >
            {selectedBar.shortLabel} ·{' '}
            {selectedBar.calories > 0
              ? `${Math.round(selectedBar.calories).toLocaleString()} ${t('common.kcal')}`
              : t('trends.unlogged')}
          </Text>
        )}
      </View>

      {showHeaderToggle && onChangeRange && (
        <SlidingSegmentedControl
          variant="pill"
          useGradient={false}
          value={String(rangeDays) as '7' | '30'}
          options={[
            { value: '7', label: t('trends.range7d') },
            { value: '30', label: t('trends.range30d') },
          ]}
          onChange={(next) => {
            const days: TrendRangeDays = next === '30' ? 30 : 7;
            if (days !== rangeDays) {
              hapticSelection();
              onChangeRange(days);
            }
          }}
          style={{
            alignSelf: 'flex-start',
            backgroundColor: colors.bgSubtle,
            borderColor: colors.borderSubtle,
          }}
        />
      )}

      <View onLayout={handleLayout} style={styles.chartWrapper}>
        <Svg width={chartWidth} height={svgHeight}>
          {/* Animated Pill Bars */}
          {bars.map((bar, idx) => {
            const ratio = Math.min(bar.calories / maxCalories, 1);
            const barHeight =
              bar.calories > 0 ? Math.max(8, ratio * plotHeight) : 4;
            const x = paddingLeft + idx * slotWidth + (slotWidth - barWidth) / 2;
            const isSelected = idx === safeSelectedIdx;

            let fillColor = colors.macroTrack;
            let fillOpacity = isSelected ? 1 : 0.65;
            if (bar.calories > 0) {
              fillColor = isOverCalorieTarget(bar.calories, targetCalories)
                ? colors.statusOver
                : colors.ringStart;
              fillOpacity = isSelected ? 1 : 0.58;
            }

            const showLabel =
              rangeDays === 7 ||
              idx === 0 ||
              idx === bars.length - 1 ||
              (idx % 6 === 0 && bars.length - 1 - idx >= 4);

            return (
              <React.Fragment key={bar.dateKey}>
                <AnimatedTrendBar
                  x={x}
                  width={barWidth}
                  baselineY={baselineY}
                  targetHeight={barHeight}
                  rx={Math.min(6, barWidth / 2)}
                  fill={fillColor}
                  opacity={fillOpacity}
                  delayMs={Math.min(idx * (rangeDays === 7 ? 18 : 8), 160)}
                  animateKey={animateKey}
                  reducedMotion={Boolean(reducedMotion)}
                />
                {showLabel && (
                  <SvgText
                    x={
                      rangeDays === 30 && idx === 0
                        ? paddingLeft
                        : rangeDays === 30 && idx === bars.length - 1
                          ? paddingLeft + plotWidth
                          : x + barWidth / 2
                    }
                    y={svgHeight - 6}
                    fontSize={10}
                    fontWeight={isSelected ? '600' : '500'}
                    fill={isSelected ? colors.textPrimary : colors.textSecondary}
                    textAnchor={
                      rangeDays === 30 && idx === 0
                        ? 'start'
                        : rangeDays === 30 && idx === bars.length - 1
                          ? 'end'
                          : 'middle'
                    }
                  >
                    {bar.shortLabel}
                  </SvgText>
                )}
              </React.Fragment>
            );
          })}

          {/* Subtle dashed target line */}
          <Line
            x1={paddingLeft}
            y1={targetY}
            x2={paddingLeft + plotWidth}
            y2={targetY}
            stroke={colors.textSecondary}
            strokeWidth={1}
            strokeDasharray="4,4"
            opacity={0.55}
          />
          <SvgText
            x={paddingLeft + plotWidth}
            y={Math.max(11, targetY - 5)}
            fontSize={10.5}
            fontWeight="500"
            fill={colors.textSecondary}
            textAnchor="end"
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
    padding: 16,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: SPACING.sm,
  },
  calloutText: {
    fontSize: 12,
    fontWeight: '500',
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
