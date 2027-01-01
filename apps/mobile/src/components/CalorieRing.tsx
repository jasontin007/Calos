import React, { useEffect, useId, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  LinearGradient as SvgLinearGradient,
  Stop,
} from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { isCompliantDay } from '@calos/shared';
import { hapticLight, hapticSuccess } from '../services/haptics';
import { useToastStore } from '../store/useToastStore';
import { computeCubicBezierProgress } from '../theme/motion';
import { useTheme } from '../theme/ThemeProvider';
import {
  MOTION_DURATION,
  MOTION_SPRING_FLOW,
  SPACING,
  TYPOGRAPHY,
  tabularNums,
} from '../theme/tokens';
import { RollingNumber } from './RollingNumber';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
export const GOAL_ACHIEVED_TOAST_KEY = 'calorie-ring:goal-achieved';

export interface CalorieRingProps {
  consumed: number;
  target: number;
  dateKey?: string;
  activeDateKey?: string;
  size?: number;
  strokeWidth?: number;
  layout?: 'horizontal' | 'vertical';
}

/**
 * Animated dual-tone OKLCH calorie ring with Flagship calm horizontal layout,
 * odometer numeric rolling, tap-to-replay sweep, over-target red fade, and
 * a one-time celebration ripple when crossing into the compliant band.
 */
export function CalorieRing({
  consumed,
  target,
  dateKey,
  activeDateKey,
  size,
  strokeWidth,
  layout = 'horizontal',
}: CalorieRingProps) {
  const effectiveSelectedDateKey = activeDateKey ?? dateKey;
  const isHorizontal = layout === 'horizontal';
  const resolvedSize = size ?? (isHorizontal ? 112 : 186);
  const resolvedStroke = strokeWidth ?? (isHorizontal ? 9 : 14);
  const { colors } = useTheme();
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const showToast = useToastStore((s) => s.showToast);
  const dismissToastByKey = useToastStore((s) => s.dismissToastByKey);
  const rawGradientId = useId();
  const gradientId = `calorieRingGrad-${rawGradientId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const safeTarget = Math.max(1, target);
  const safeConsumed = Math.max(0, consumed);
  const isOver = safeConsumed > safeTarget;
  const remaining = Math.round(Math.max(0, safeTarget - safeConsumed));
  const overBy = Math.round(Math.max(0, safeConsumed - safeTarget));
  const rawPct = Math.round((safeConsumed / safeTarget) * 100);
  const progress = Math.min(1, safeConsumed / safeTarget);
  const targetDisplayVal = isOver ? overBy : remaining;

  const radius = (resolvedSize - resolvedStroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = resolvedSize / 2;
  const targetDashoffset = circumference * (1 - progress);

  const dashOffsetSv = useSharedValue(circumference);
  const overOpacitySv = useSharedValue(isOver ? 1 : 0);
  const rippleScaleSv = useSharedValue(0.92);
  const rippleOpacitySv = useSharedValue(0);

  const [replayCount, setReplayCount] = useState(0);
  const lastHandledReplayRef = useRef(0);
  const [webDashOffset, setWebDashOffset] = useState(targetDashoffset);
  const webDashOffsetRef = useRef(targetDashoffset);

  const prevComplianceRef = useRef<{
    dateKey: string | undefined;
    compliant: boolean;
    consumed: number;
  } | null>(null);
  const latestRingStateRef = useRef<{
    mounted: boolean;
    dateKey: string | undefined;
    selectedDateKey: string | undefined;
    consumed: number;
    target: number;
  }>({
    mounted: false,
    dateKey,
    selectedDateKey: effectiveSelectedDateKey,
    consumed: safeConsumed,
    target: safeTarget,
  });
  latestRingStateRef.current = {
    mounted: latestRingStateRef.current.mounted,
    dateKey,
    selectedDateKey: effectiveSelectedDateKey,
    consumed: safeConsumed,
    target: safeTarget,
  };

  useEffect(() => {
    if (effectiveSelectedDateKey !== dateKey) {
      dismissToastByKey(GOAL_ACHIEVED_TOAST_KEY);
    }
  }, [effectiveSelectedDateKey, dateKey, dismissToastByKey]);

  useEffect(() => {
    latestRingStateRef.current.mounted = true;
    return () => {
      latestRingStateRef.current.mounted = false;
      dismissToastByKey(GOAL_ACHIEVED_TOAST_KEY);
    };
  }, [dismissToastByKey]);

  useEffect(() => {
    const isReplay = replayCount !== lastHandledReplayRef.current;
    lastHandledReplayRef.current = replayCount;
    if (Platform.OS === 'web') {
      if (
        reducedMotion ||
        (!isReplay && Math.abs(webDashOffsetRef.current - targetDashoffset) < 0.1)
      ) {
        webDashOffsetRef.current = targetDashoffset;
        setWebDashOffset(targetDashoffset);
        return;
      }

      const startOffset = isReplay ? circumference : webDashOffsetRef.current;
      webDashOffsetRef.current = startOffset;
      const startTime = Date.now();
      let rafId = 0;

      const tick = () => {
        const tNorm = Math.min(1, (Date.now() - startTime) / MOTION_DURATION.ring);
        const eased = computeCubicBezierProgress(tNorm);
        const nextOffset = startOffset + (targetDashoffset - startOffset) * eased;
        webDashOffsetRef.current = nextOffset;
        setWebDashOffset(nextOffset);
        if (tNorm < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          webDashOffsetRef.current = targetDashoffset;
          setWebDashOffset(targetDashoffset);
        }
      };

      rafId = requestAnimationFrame(tick);
      return () => {
        if (rafId) {
          cancelAnimationFrame(rafId);
        }
      };
    }

    cancelAnimation(dashOffsetSv);
    if (reducedMotion) {
      dashOffsetSv.value = withTiming(targetDashoffset, { duration: 180 });
    } else {
      if (isReplay) {
        dashOffsetSv.value = circumference;
      }
      dashOffsetSv.value = withSpring(targetDashoffset, MOTION_SPRING_FLOW);
    }
  }, [targetDashoffset, circumference, reducedMotion, dashOffsetSv, replayCount]);

  useEffect(() => {
    overOpacitySv.value = withTiming(isOver ? 1 : 0, { duration: 260 });
  }, [isOver, overOpacitySv]);

  useEffect(() => {
    if (effectiveSelectedDateKey !== dateKey) {
      dismissToastByKey(GOAL_ACHIEVED_TOAST_KEY);
      return;
    }

    const nowCompliant = isCompliantDay(
      {
        totalCalories: safeConsumed,
        mealCount: safeConsumed > 0 ? 1 : 0,
      },
      safeTarget
    );

    const prev = prevComplianceRef.current;
    if (!prev || prev.dateKey !== dateKey) {
      if (prev && prev.dateKey !== dateKey) {
        dismissToastByKey(GOAL_ACHIEVED_TOAST_KEY);
      }
      prevComplianceRef.current = {
        dateKey,
        compliant: nowCompliant,
        consumed: safeConsumed,
      };
      return;
    }

    if (!prev.compliant && nowCompliant && safeConsumed > prev.consumed) {
      prevComplianceRef.current = {
        dateKey,
        compliant: true,
        consumed: safeConsumed,
      };
      const celebrationDateKey = dateKey;
      hapticSuccess();
      showToast({
        key: GOAL_ACHIEVED_TOAST_KEY,
        message: t('today.goalAchieved'),
        tone: 'success',
        durationMs: 2600,
        shouldDisplay: () => {
          const latest = latestRingStateRef.current;
          if (
            !latest.mounted ||
            latest.dateKey !== celebrationDateKey ||
            latest.selectedDateKey !== celebrationDateKey ||
            latest.selectedDateKey !== latest.dateKey
          ) {
            return false;
          }
          return isCompliantDay(
            {
              totalCalories: latest.consumed,
              mealCount: latest.consumed > 0 ? 1 : 0,
            },
            latest.target
          );
        },
      });

      if (!reducedMotion) {
        cancelAnimation(rippleScaleSv);
        cancelAnimation(rippleOpacitySv);
        rippleScaleSv.value = 0.92;
        rippleOpacitySv.value = 0.85;
        rippleScaleSv.value = withTiming(1.24, {
          duration: 720,
          easing: Easing.out(Easing.cubic),
        });
        rippleOpacitySv.value = withTiming(0, {
          duration: 720,
          easing: Easing.out(Easing.quad),
        });
      }
    } else {
      if (!nowCompliant) {
        dismissToastByKey(GOAL_ACHIEVED_TOAST_KEY);
      }
      prevComplianceRef.current = {
        dateKey,
        compliant: nowCompliant,
        consumed: safeConsumed,
      };
    }
  }, [
    safeConsumed,
    safeTarget,
    dateKey,
    effectiveSelectedDateKey,
    reducedMotion,
    rippleScaleSv,
    rippleOpacitySv,
    showToast,
    dismissToastByKey,
    t,
  ]);

  const animatedProgressProps = useAnimatedProps(() => {
    const clamped = Math.max(0, Math.min(circumference, dashOffsetSv.value));
    return {
      strokeDashoffset: clamped,
      strokeOpacity: clamped >= circumference - 0.5 ? 0 : 1,
    };
  });

  const overOverlayStyle = useAnimatedStyle(() => ({
    opacity: overOpacitySv.value,
  }));

  const rippleStyle = useAnimatedStyle(() => ({
    opacity: rippleOpacitySv.value,
    transform: [{ scale: rippleScaleSv.value }],
  }));

  const handleReplay = () => {
    if (reducedMotion || progress <= 0) {
      return;
    }
    hapticLight();
    setReplayCount((prev) => prev + 1);
  };

  const activeColor = isOver ? colors.statusOver : colors.textPrimary;
  const pctLabel = `${Math.min(999, Math.max(0, rawPct))}%`;

  return (
    <View
      style={[
        styles.container,
        isHorizontal ? styles.containerHorizontal : styles.containerVertical,
      ]}
    >
      <Pressable
        onPress={handleReplay}
        accessibilityRole="button"
        accessibilityLabel={`${Math.round(safeConsumed)} / ${Math.round(safeTarget)} ${t('common.kcal')}`}
        style={({ pressed }) => [
          styles.ringWrapper,
          {
            width: resolvedSize,
            height: resolvedSize,
            transform: [{ scale: pressed && !reducedMotion ? 0.97 : 1 }],
          },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.celebrateRipple,
            {
              width: resolvedSize,
              height: resolvedSize,
              borderRadius: resolvedSize / 2,
              borderColor: colors.ringStart,
            },
            rippleStyle,
          ]}
        />

        <Svg width={resolvedSize} height={resolvedSize}>
          <Defs>
            <SvgLinearGradient
              id={gradientId}
              x1="0%"
              y1="0%"
              x2="100%"
              y2="100%"
            >
              <Stop offset="0%" stopColor={colors.ringStart} />
              <Stop offset="100%" stopColor={colors.ringEnd} />
            </SvgLinearGradient>
          </Defs>

          <Circle
            cx={center}
            cy={center}
            r={radius}
            stroke={colors.macroTrack}
            strokeWidth={resolvedStroke}
            fill="none"
          />
          {Platform.OS === 'web' ? (
            <Circle
              cx={center}
              cy={center}
              r={radius}
              stroke={`url(#${gradientId})`}
              strokeWidth={resolvedStroke}
              fill="none"
              strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={Math.max(0, Math.min(circumference, webDashOffset))}
              strokeOpacity={webDashOffset >= circumference - 0.5 ? 0 : 1}
              strokeLinecap="round"
              transform={`rotate(-90, ${center}, ${center})`}
            />
          ) : (
            <AnimatedCircle
              cx={center}
              cy={center}
              r={radius}
              stroke={`url(#${gradientId})`}
              strokeWidth={resolvedStroke}
              fill="none"
              strokeDasharray={`${circumference} ${circumference}`}
              animatedProps={animatedProgressProps}
              strokeLinecap="round"
              transform={`rotate(-90, ${center}, ${center})`}
            />
          )}
        </Svg>

        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, overOverlayStyle]}
        >
          <Svg width={resolvedSize} height={resolvedSize}>
            <Circle
              cx={center}
              cy={center}
              r={radius}
              stroke={colors.statusOver}
              strokeWidth={resolvedStroke}
              fill="none"
              strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={0}
              strokeLinecap="round"
              transform={`rotate(-90, ${center}, ${center})`}
            />
          </Svg>
        </Animated.View>

        <View style={styles.centerContent}>
          <Text
            style={[
              styles.ringPct,
              tabularNums(),
              { color: isOver ? colors.statusOver : colors.textPrimary },
            ]}
          >
            {pctLabel}
          </Text>
          <Text
            style={[
              styles.ringPctSub,
              { color: colors.textSecondary },
            ]}
          >
            {isOver ? t('today.ringOver') : t('today.ringDone')}
          </Text>
        </View>
      </Pressable>

      <View style={isHorizontal ? styles.statsColumn : styles.statsCentered}>
        <Text
          style={[
            TYPOGRAPHY.caption,
            { color: isOver ? colors.statusOver : colors.textSecondary },
          ]}
          numberOfLines={1}
        >
          {isOver ? t('today.overBy') : t('today.remaining')}
        </Text>

        <View style={styles.heroValueRow}>
          <RollingNumber
            value={targetDisplayVal}
            format={(v) => Math.round(v).toLocaleString('en-US')}
            instantKey={isOver ? 'over' : 'remaining'}
            durationMs={MOTION_DURATION.number}
            style={[
              isHorizontal ? TYPOGRAPHY.heroNumber : styles.mainValueVertical,
              { color: activeColor },
            ]}
          />
          <Text
            style={[
              TYPOGRAPHY.caption,
              styles.heroUnit,
              { color: colors.textSecondary },
            ]}
          >
            {t('common.kcal')}
          </Text>
        </View>

        <View style={[styles.metaDivider, { backgroundColor: colors.borderSubtle }]} />

        <View style={isHorizontal ? styles.metaWrap : styles.metaRow}>
          <Text
            style={[
              styles.metaLine,
              tabularNums(),
              { color: colors.textSecondary },
            ]}
          >
            {t('today.consumed')}{' '}
            <Text style={[styles.metaStrong, { color: isOver ? colors.statusOver : colors.textPrimary }]}>
              {Math.round(safeConsumed).toLocaleString()}
            </Text>
            {' /'}
          </Text>
          <Text
            style={[
              styles.metaLine,
              tabularNums(),
              { color: colors.textSecondary },
            ]}
          >
            {t('today.target')}{' '}
            {Math.round(safeTarget).toLocaleString()} {t('common.kcal')}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  containerHorizontal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  containerVertical: {
    alignItems: 'center',
    gap: SPACING.md,
  },
  ringWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  celebrateRipple: {
    position: 'absolute',
    borderWidth: 3,
  },
  centerContent: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
  },
  ringPct: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.5,
    lineHeight: 22,
  },
  ringPctSub: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '500',
    lineHeight: 13,
  },
  mainValueVertical: {
    fontSize: 36,
    fontWeight: '700',
    letterSpacing: -1.2,
    lineHeight: 40,
  },
  statsColumn: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  statsCentered: {
    alignItems: 'center',
    width: '100%',
    gap: 4,
  },
  heroValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 5,
  },
  heroUnit: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  metaDivider: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
    marginVertical: 6,
  },
  metaWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 6,
    rowGap: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  metaLine: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  metaStrong: {
    fontWeight: '600',
  },
});
