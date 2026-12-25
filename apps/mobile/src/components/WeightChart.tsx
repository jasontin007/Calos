import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Line,
  Path,
  Text as SvgText,
} from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import {
  kgToLb,
  round1,
  type UnitSystem,
  type WeightLog,
} from '@calos/shared';
import { hapticSelection } from '../services/haptics';
import { computeWeightMovingAverage } from '../services/trend-charts';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY, tabularNums } from '../theme/tokens';

export interface WeightChartProps {
  logs: ReadonlyArray<WeightLog>;
  unitSystem: UnitSystem;
  targetWeightKg?: number | null;
  title?: string;
  headerRight?: React.ReactNode;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function approxPathLength(
  coords: ReadonlyArray<{ x: number; y: number }>
): number {
  let len = 0;
  for (let i = 1; i < coords.length; i += 1) {
    len += Math.hypot(
      coords[i].x - coords[i - 1].x,
      coords[i].y - coords[i - 1].y
    );
  }
  return Math.max(1, Math.round(len * 1.15));
}

/**
 * Builds a smooth Catmull-Rom cubic Bezier SVG path clamped vertically within
 * `[minY, maxY]` so spline overshoots never escape the chart plot area.
 */
export function buildSmoothBezierPath(
  coords: ReadonlyArray<{ x: number; y: number }>,
  minY: number,
  maxY: number
): string {
  if (coords.length < 2) {
    return '';
  }
  if (coords.length === 2) {
    return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)} L ${coords[1].x.toFixed(1)} ${coords[1].y.toFixed(1)}`;
  }

  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clamp(p1.y + (p2.y - p0.y) / 6, minY, maxY);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clamp(p2.y - (p3.y - p1.y) / 6, minY, maxY);

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function WeightChart({
  logs,
  unitSystem,
  targetWeightKg,
  title,
  headerRight,
}: WeightChartProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const [chartWidth, setChartWidth] = useState(300);

  const handleLayout = (event: LayoutChangeEvent) => {
    const w = Math.floor(event.nativeEvent.layout.width);
    if (w > 120 && w !== chartWidth) {
      setChartWidth(w);
    }
  };

  const unitLabel = unitSystem === 'imperial' ? t('common.lb') : t('common.kg');

  const points = useMemo(() => {
    const sorted = [...logs].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    return sorted.map((entry) => {
      const value =
        unitSystem === 'imperial'
          ? round1(kgToLb(entry.weightKg))
          : round1(entry.weightKg);
      const [, mm, dd] = entry.dateKey.split('-');
      return {
        id: entry.id,
        dateKey: entry.dateKey,
        shortDate: `${Number(mm)}/${Number(dd)}`,
        value,
      };
    });
  }, [logs, unitSystem]);

  // 7-day moving average over recorded days only (UX Quick Wins #4);
  // averages stay null below 3 points so no line is drawn.
  const movingAverages = useMemo(
    () => computeWeightMovingAverage(points),
    [points]
  );
  const averageByDateKey = useMemo(
    () =>
      new Map(movingAverages.map((entry) => [entry.dateKey, entry.average])),
    [movingAverages]
  );
  const hasMovingAverage = movingAverages.some(
    (entry) => entry.average !== null
  );
  const latestAverage = useMemo(() => {
    for (let i = movingAverages.length - 1; i >= 0; i -= 1) {
      const average = movingAverages[i].average;
      if (average !== null) {
        return average;
      }
    }
    return null;
  }, [movingAverages]);

  const [selectedIdx, setSelectedIdx] = useState<number>(() =>
    Math.max(0, points.length - 1)
  );

  useEffect(() => {
    setSelectedIdx(Math.max(0, points.length - 1));
  }, [points.length]);

  const targetValue =
    targetWeightKg && targetWeightKg > 0
      ? unitSystem === 'imperial'
        ? round1(kgToLb(targetWeightKg))
        : round1(targetWeightKg)
      : null;

  const { coords, yMin, yMax, svgHeight, paddingTop, paddingBottom, paddingLeft, plotWidth, plotHeight, curvePath, primaryPath, approxLength } =
    useMemo(() => {
      const svgH = 112;
      const padT = 12;
      const padB = 20;
      const padL = 8;
      const padR = 8;
      const plotW = Math.max(100, chartWidth - padL - padR);
      const plotH = svgH - padT - padB;

      if (points.length === 0) {
        return {
          coords: [] as Array<(typeof points)[number] & { x: number; y: number }>,
          yMin: 0,
          yMax: 100,
          svgHeight: svgH,
          paddingTop: padT,
          paddingBottom: padB,
          paddingLeft: padL,
          plotWidth: plotW,
          plotHeight: plotH,
          curvePath: '',
          primaryPath: '',
          approxLength: 1,
        };
      }

      const values = points.map((p) => p.value);
      for (const entry of movingAverages) {
        if (entry.average !== null) {
          values.push(entry.average);
        }
      }
      if (targetValue !== null) {
        values.push(targetValue);
      }
      const rawMin = Math.min(...values);
      const rawMax = Math.max(...values);
      const rawSpan = rawMax - rawMin;
      const pad = Math.max(rawSpan * 0.15, 0.5);
      const minBound = rawMin - pad;
      const maxBound = rawMax + pad;
      const span = maxBound - minBound;

      const mapped = points.map((pt, idx) => {
        const x =
          points.length === 1
            ? padL + plotW / 2
            : padL + (idx / (points.length - 1)) * plotW;
        const y = padT + plotH * (1 - (pt.value - minBound) / span);
        const average = averageByDateKey.get(pt.dateKey) ?? null;
        const averageY =
          average === null
            ? null
            : padT + plotH * (1 - (average - minBound) / span);
        return { ...pt, x, y, average, averageY };
      });

      const bezier = buildSmoothBezierPath(mapped, padT, padT + plotH);
      const averageCoords = mapped
        .filter((pt) => pt.averageY !== null)
        .map((pt) => ({ x: pt.x, y: pt.averageY as number }));
      const averageBezier =
        averageCoords.length >= 2
          ? buildSmoothBezierPath(averageCoords, padT, padT + plotH)
          : '';
      // The draw-in animation follows the emphasised line: the yellow
      // moving average when present, otherwise the daily line.
      const primaryCoords =
        averageCoords.length >= 2 ? averageCoords : mapped;
      const safeLen = approxPathLength(primaryCoords);

      return {
        coords: mapped,
        yMin: minBound,
        yMax: maxBound,
        svgHeight: svgH,
        paddingTop: padT,
        paddingBottom: padB,
        paddingLeft: padL,
        plotWidth: plotW,
        plotHeight: plotH,
        curvePath: bezier,
        primaryPath: averageBezier || bezier,
        approxLength: safeLen,
      };
    }, [points, movingAverages, averageByDateKey, targetValue, chartWidth]);

  const drawProgressSv = useSharedValue(reducedMotion ? 1 : 0);

  useEffect(() => {
    cancelAnimation(drawProgressSv);
    if (reducedMotion || coords.length < 2) {
      drawProgressSv.value = 1;
      return () => cancelAnimation(drawProgressSv);
    }
    drawProgressSv.value = 0;
    drawProgressSv.value = withTiming(1, {
      duration: 820,
      easing: Easing.out(Easing.cubic),
    });
    return () => cancelAnimation(drawProgressSv);
  }, [primaryPath, approxLength, coords.length, reducedMotion, drawProgressSv]);

  const animatedPathProps = useAnimatedProps(() => ({
    strokeDashoffset: Math.max(0, approxLength * (1 - drawProgressSv.value)),
  }));

  if (points.length === 0) {
    return (
      <View style={styles.wrapper}>
        {(title || headerRight) && (
          <View style={styles.summaryRow}>
            <Text style={[TYPOGRAPHY.caption, { color: colors.textSecondary }]}>
              {title ?? t('trends.weightSmoothTitle')}
            </Text>
            {headerRight}
          </View>
        )}
        <View
          style={[
            styles.emptyBox,
            {
              backgroundColor: colors.bgSubtle,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            {t('trends.noWeightData')}
          </Text>
        </View>
      </View>
    );
  }

  const ySpan = yMax - yMin;
  const toY = (val: number) =>
    paddingTop + plotHeight * (1 - (val - yMin) / ySpan);

  const safeSelectedIdx = Math.min(
    Math.max(0, selectedIdx),
    coords.length - 1
  );
  const activePoint = coords[safeSelectedIdx];
  const first = coords[0];
  const delta =
    coords.length >= 2 ? round1(activePoint.value - first.value) : null;

  return (
    <View style={styles.wrapper}>
      <View style={styles.summaryRow}>
        <View style={styles.summaryTitleCol}>
          <Text style={[TYPOGRAPHY.caption, { color: colors.textSecondary }]}>
            {title ?? t('trends.weightSmoothTitle')}
          </Text>
          <View style={styles.summaryLeft}>
            <Text
              style={[
                styles.latestValue,
                tabularNums(),
                { color: colors.textPrimary },
              ]}
            >
              {activePoint.value.toFixed(1)} {unitLabel}
            </Text>
            {safeSelectedIdx !== coords.length - 1 && (
              <View
                style={[
                  styles.dateBadge,
                  {
                    backgroundColor: colors.bgSubtle,
                    borderColor: colors.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.dateBadgeText,
                    tabularNums(),
                    { color: colors.textSecondary },
                  ]}
                >
                  {activePoint.shortDate}
                </Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.summaryRightRow}>
          {delta !== null && (
            <View
              style={[
                styles.deltaPill,
                {
                  backgroundColor:
                    delta <= 0
                      ? colors.glassActivePill
                      : colors.statusWarningSoft,
                },
              ]}
            >
              <Text
                style={[
                  styles.deltaText,
                  tabularNums(),
                  {
                    color:
                      delta === 0
                        ? colors.textSecondary
                        : delta < 0
                          ? colors.brandPrimary
                          : colors.macroCarbs,
                  },
                ]}
              >
                {delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)}{' '}
                {unitLabel}
              </Text>
            </View>
          )}
          {headerRight}
        </View>
      </View>

      <View onLayout={handleLayout} style={styles.chartBox}>
        <Svg width={chartWidth} height={svgHeight}>
          {targetValue !== null && (
            <Line
              x1={paddingLeft}
              y1={toY(targetValue)}
              x2={paddingLeft + plotWidth}
              y2={toY(targetValue)}
              stroke={colors.brandPrimary}
              strokeWidth={1}
              strokeDasharray="4,4"
              opacity={0.45}
            />
          )}

          {/* Daily readings: thin grey line under the average */}
          {hasMovingAverage && coords.length >= 2 && curvePath.length > 0 && (
            <Path
              d={curvePath}
              fill="none"
              stroke={colors.textSecondary}
              strokeWidth={1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              opacity={0.8}
            />
          )}

          {/* 7-day moving average: thick yellow line; without enough
              points this animates the daily grey line instead. */}
          {coords.length >= 2 && primaryPath.length > 0 && (
            <AnimatedPath
              d={primaryPath}
              fill="none"
              stroke={
                hasMovingAverage
                  ? colors.statusWarning
                  : colors.textSecondary
              }
              strokeWidth={hasMovingAverage ? 3 : 1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              opacity={hasMovingAverage ? 1 : 0.8}
              strokeDasharray={`${approxLength} ${approxLength}`}
              animatedProps={animatedPathProps}
            />
          )}

          {coords.map((pt, idx) => {
            const isSelected = idx === safeSelectedIdx;
            const isLast = idx === coords.length - 1;
            const showDate =
              coords.length <= 4 ||
              idx === 0 ||
              isLast ||
              idx === Math.floor(coords.length / 2);

            return (
              <React.Fragment key={pt.id}>
                {(isSelected || isLast || coords.length <= 5) && (
                  <Circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected ? 5.5 : 3.5}
                    fill="#FFFFFF"
                    stroke={colors.textSecondary}
                    strokeWidth={isSelected ? 2.8 : 2}
                  />
                )}
                {showDate && (
                  <SvgText
                    x={pt.x}
                    y={svgHeight - 3}
                    fontSize={10.5}
                    fontWeight={isSelected ? '700' : '500'}
                    fill={
                      isSelected ? colors.textPrimary : colors.textSecondary
                    }
                    textAnchor="middle"
                  >
                    {pt.shortDate}
                  </SvgText>
                )}
              </React.Fragment>
            );
          })}
        </Svg>

        {/* Point Tap Hit Targets */}
        <View pointerEvents="box-none" style={styles.hitOverlay}>
          {coords.map((pt, idx) => (
            <Pressable
              key={pt.id}
              onPress={() => {
                hapticSelection();
                setSelectedIdx(idx);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${pt.shortDate} ${pt.value.toFixed(1)} ${unitLabel}`}
              style={[
                styles.dotHitTarget,
                {
                  left: pt.x - 14,
                  top: pt.y - 14,
                },
              ]}
            />
          ))}
        </View>
      </View>

      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <Svg width={18} height={8}>
            <Line
              x1={0}
              y1={4}
              x2={18}
              y2={4}
              stroke={colors.textSecondary}
              strokeWidth={1.5}
              opacity={0.8}
            />
          </Svg>
          <Text style={[styles.legendText, { color: colors.textSecondary }]}>
            {t('trends.weightDailyLegend')}
          </Text>
        </View>

        {hasMovingAverage && latestAverage !== null && (
          <View style={styles.legendItem}>
            <Svg width={18} height={8}>
              <Line
                x1={0}
                y1={4}
                x2={18}
                y2={4}
                stroke={colors.statusWarning}
                strokeWidth={3}
                strokeLinecap="round"
              />
            </Svg>
            <Text
              style={[
                styles.legendText,
                tabularNums(),
                { color: colors.textSecondary },
              ]}
            >
              {t('trends.weightMovingAverageLegend')}{' '}
              {latestAverage.toFixed(1)} {unitLabel}
            </Text>
          </View>
        )}

        {targetValue !== null && (
          <View style={styles.legendItem}>
            <Svg width={18} height={8}>
              <Line
                x1={0}
                y1={4}
                x2={18}
                y2={4}
                stroke={colors.brandPrimary}
                strokeWidth={1.5}
                strokeDasharray="4,3"
                opacity={0.75}
              />
            </Svg>
            <Text
              style={[
                styles.legendText,
                tabularNums(),
                { color: colors.textSecondary },
              ]}
            >
              {t('trends.targetWeightLine')}: {targetValue.toFixed(1)}{' '}
              {unitLabel}
            </Text>
          </View>
        )}
      </View>

      {!hasMovingAverage && (
        <Text style={[styles.hintText, { color: colors.textSecondary }]}>
          {t('trends.weightMovingAverageHint')}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: SPACING.xs,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  summaryTitleCol: {
    gap: 2,
  },
  summaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  summaryRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  latestValue: {
    fontSize: 25,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  dateBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  dateBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  deltaPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
  },
  deltaText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  chartBox: {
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
  dotHitTarget: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: RADII.pill,
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    flexWrap: 'wrap',
    gap: SPACING.md,
  },
  hintText: {
    fontSize: 11.5,
    fontWeight: '500',
    lineHeight: 16,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '500',
  },
  emptyBox: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING.lg,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
});
