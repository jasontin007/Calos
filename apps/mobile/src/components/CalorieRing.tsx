import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
import { hapticSuccess } from '../services/haptics';
import { useToastStore } from '../store/useToastStore';
import { useTheme } from '../theme/ThemeProvider';
import {
  BENTO_SPRING,
  BENTO_SPRING_CLAMPED,
  RADII,
  SPACING,
  TYPOGRAPHY,
  tabularNums,
} from '../theme/tokens';
import { GlassCard } from './GlassCard';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export interface CalorieRingProps {
  consumed: number;
  target: number;
  dateKey?: string;
  size?: number;
  strokeWidth?: number;
  layout?: 'horizontal' | 'vertical';
}

/**
 * Animated dual-tone Liquid Glass calorie ring with Bento spring arc sweep,
 * rolling numeric counter, and a one-time celebration ripple on goal reach.
 */
export function CalorieRing({
  consumed,
  target,
  dateKey,
  size,
  strokeWidth,
  layout = 'horizontal',
}: CalorieRingProps) {
  const isHorizontal = layout === 'horizontal';
  const resolvedSize = size ?? (isHorizontal ? 154 : 196);
  const resolvedStroke = strokeWidth ?? (isHorizontal ? 13 : 15);
  const { colors } = useTheme();
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const showToast = useToastStore((s) => s.showToast);

  const safeTarget = Math.max(1, target);
  const safeConsumed = Math.max(0, consumed);
  const isOver = safeConsumed > safeTarget;
  const remaining = Math.round(Math.max(0, safeTarget - safeConsumed));
  const overBy = Math.round(Math.max(0, safeConsumed - safeTarget));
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

  const [displayNumber, setDisplayNumber] = useState(targetDisplayVal);
  const displayNumberRef = useRef(targetDisplayVal);
  const prevComplianceRef = useRef<{
    dateKey: string | undefined;
    compliant: boolean;
    consumed: number;
  } | null>(null);

  useEffect(() => {
    cancelAnimation(dashOffsetSv);
    if (reducedMotion) {
      dashOffsetSv.value = withTiming(targetDashoffset, { duration: 180 });
    } else {
      const springConfig =
        progress <= 0 || progress >= 1 ? BENTO_SPRING_CLAMPED : BENTO_SPRING;
      dashOffsetSv.value = withSpring(targetDashoffset, springConfig);
    }
  }, [targetDashoffset, progress, reducedMotion, dashOffsetSv]);

  useEffect(() => {
    overOpacitySv.value = withTiming(isOver ? 1 : 0, { duration: 260 });
  }, [isOver, overOpacitySv]);

  useEffect(() => {
    if (reducedMotion) {
      displayNumberRef.current = targetDisplayVal;
      setDisplayNumber(targetDisplayVal);
      return;
    }

    const startVal = displayNumberRef.current;
    if (startVal === targetDisplayVal) {
      return;
    }

    const startTime = Date.now();
    const durationMs = 460;
    let rafId = 0;

    const tick = () => {
      const elapsed = Date.now() - startTime;
      const tNorm = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - tNorm, 3);
      const nextVal = Math.round(startVal + (targetDisplayVal - startVal) * eased);
      displayNumberRef.current = nextVal;
      setDisplayNumber(nextVal);
      if (tNorm < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        displayNumberRef.current = targetDisplayVal;
        setDisplayNumber(targetDisplayVal);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [targetDisplayVal, reducedMotion]);

  // Goal-achieved ripple celebration on non-compliant -> compliant transition for same date
  useEffect(() => {
    const nowCompliant = isCompliantDay(
      {
        totalCalories: safeConsumed,
        mealCount: safeConsumed > 0 ? 1 : 0,
      },
      safeTarget
    );

    const prev = prevComplianceRef.current;
    if (!prev || prev.dateKey !== dateKey) {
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
      hapticSuccess();
      showToast({
        message: t('today.goalAchieved'),
        tone: 'success',
        durationMs: 2600,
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
    reducedMotion,
    rippleScaleSv,
    rippleOpacitySv,
    showToast,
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

  const activeColor = isOver ? colors.statusOver : colors.textPrimary;

  return (
    <View
      style={[
        styles.container,
        isHorizontal ? styles.containerHorizontal : styles.containerVertical,
      ]}
    >
      <View
        style={[
          styles.ringWrapper,
          { width: resolvedSize, height: resolvedSize },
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
              borderColor: colors.brandPrimary,
            },
            rippleStyle,
          ]}
        />

        <Svg width={resolvedSize} height={resolvedSize}>
          <Defs>
            <SvgLinearGradient
              id="calorieRingGrad"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="100%"
            >
              <Stop offset="0%" stopColor={colors.brandPrimary} />
              <Stop offset="100%" stopColor={colors.brandSecondary} />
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
          <AnimatedCircle
            cx={center}
            cy={center}
            r={radius}
            stroke="url(#calorieRingGrad)"
            strokeWidth={resolvedStroke}
            fill="none"
            strokeDasharray={`${circumference} ${circumference}`}
            animatedProps={animatedProgressProps}
            strokeLinecap="round"
            rotation={-90}
            origin={`${center}, ${center}`}
          />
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
              rotation={-90}
              origin={`${center}, ${center}`}
            />
          </Svg>
        </Animated.View>

        <View style={styles.centerContent}>
          <Text
            style={[
              isHorizontal ? TYPOGRAPHY.heroNumber : styles.mainValueVertical,
              tabularNums(),
              { color: activeColor },
            ]}
          >
            {displayNumber}
          </Text>
          <Text
            style={[
              TYPOGRAPHY.micro,
              styles.statusLabel,
              { color: isOver ? colors.statusOver : colors.textSecondary },
            ]}
            numberOfLines={1}
          >
            {isOver ? t('today.overBy') : t('today.remaining')}{' '}
            {t('common.kcal')}
          </Text>
        </View>
      </View>

      <View
        style={isHorizontal ? styles.statsColumn : styles.statsRow}
      >
        <GlassCard
          variant="soft"
          radius={RADII.lg}
          style={isHorizontal ? styles.kpiCardWrap : styles.kpiCardRowWrap}
          contentStyle={styles.kpiTileContent}
        >
          <Text
            style={[
              TYPOGRAPHY.micro,
              { color: colors.textSecondary },
            ]}
          >
            {t('today.consumed')}
          </Text>
          <View style={styles.kpiValueRow}>
            <Text
              style={[
                TYPOGRAPHY.kpiNumber,
                tabularNums(),
                { color: isOver ? colors.statusOver : colors.textPrimary },
              ]}
            >
              {Math.round(safeConsumed)}
            </Text>
            <Text style={[TYPOGRAPHY.caption, { color: colors.textSecondary }]}>
              {t('common.kcal')}
            </Text>
          </View>
        </GlassCard>

        <GlassCard
          variant="soft"
          radius={RADII.lg}
          style={isHorizontal ? styles.kpiCardWrap : styles.kpiCardRowWrap}
          contentStyle={styles.kpiTileContent}
        >
          <Text
            style={[
              TYPOGRAPHY.micro,
              { color: colors.textSecondary },
            ]}
          >
            {t('today.target')}
          </Text>
          <View style={styles.kpiValueRow}>
            <Text
              style={[
                TYPOGRAPHY.kpiNumber,
                tabularNums(),
                { color: colors.textPrimary },
              ]}
            >
              {Math.round(safeTarget)}
            </Text>
            <Text style={[TYPOGRAPHY.caption, { color: colors.textSecondary }]}>
              {t('common.kcal')}
            </Text>
          </View>
        </GlassCard>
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
    gap: 14,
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
    paddingHorizontal: SPACING.md,
    gap: 2,
  },
  statusLabel: {
    textAlign: 'center',
  },
  mainValueVertical: {
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -1.2,
    lineHeight: 40,
  },
  statsColumn: {
    flex: 1,
    gap: SPACING.sm,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    gap: SPACING.md,
  },
  kpiCardWrap: {
    width: '100%',
  },
  kpiCardRowWrap: {
    flex: 1,
  },
  kpiTileContent: {
    paddingVertical: 11,
    paddingHorizontal: 13,
    gap: 3,
  },
  kpiValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
});
