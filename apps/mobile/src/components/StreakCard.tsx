import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Award, Flame } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import type { StreakResult } from '@calos/shared';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING, tabularNums } from '../theme/tokens';
import { GlassCard } from './GlassCard';

export interface StreakCardProps {
  streak: StreakResult;
}

export function StreakCard({ streak }: StreakCardProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const flamePulse = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion || streak.currentStreak <= 0) {
      cancelAnimation(flamePulse);
      flamePulse.value = 0;
      return;
    }
    flamePulse.value = withRepeat(
      withTiming(1, { duration: 1050, easing: Easing.inOut(Easing.sin) }),
      -1,
      true
    );
    return () => {
      cancelAnimation(flamePulse);
    };
  }, [reducedMotion, streak.currentStreak, flamePulse]);

  const flameStyle = useAnimatedStyle(() => {
    const scale = interpolate(flamePulse.value, [0, 1], [1, 1.13]);
    const rotateDeg = interpolate(flamePulse.value, [0, 1], [-2, 3]);
    return {
      transform: [{ scale }, { rotate: `${rotateDeg}deg` }],
    };
  });

  const statusConfig = (() => {
    switch (streak.todayStatus) {
      case 'on_target':
        return {
          bg: colors.brandPrimarySoft,
          fg: colors.brandPrimary,
          label: t('trends.todayStatusOnTarget'),
        };
      case 'over':
        return {
          bg: colors.statusOverSoft,
          fg: colors.statusOver,
          label: t('trends.todayStatusOver'),
        };
      case 'under_or_empty':
      default:
        return {
          bg: colors.glassInner,
          fg: colors.textSecondary,
          label: t('trends.todayStatusUnder'),
        };
    }
  })();

  return (
    <GlassCard radius={RADII.xxl} contentStyle={styles.card}>
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
        {t('trends.streakCard')}
      </Text>

      <View style={styles.metricsRow}>
        <View
          style={[
            styles.metricBox,
            {
              backgroundColor: colors.glassInner,
              borderColor: colors.glassBorder,
            },
          ]}
        >
          <View style={styles.metricHeader}>
            <Animated.View style={flameStyle}>
              <Flame size={18} color={colors.brandPrimary} />
            </Animated.View>
            <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>
              {t('trends.currentStreak')}
            </Text>
          </View>
          <View style={styles.valueRow}>
            <Text
              style={[
                styles.metricValue,
                tabularNums(),
                { color: colors.brandPrimary },
              ]}
            >
              {streak.currentStreak}
            </Text>
            <Text style={[styles.daysUnit, { color: colors.textSecondary }]}>
              {t('trends.daysUnit')}
            </Text>
          </View>
        </View>

        <View
          style={[
            styles.metricBox,
            {
              backgroundColor: colors.glassInner,
              borderColor: colors.glassBorder,
            },
          ]}
        >
          <View style={styles.metricHeader}>
            <Award size={18} color={colors.macroCarbs} />
            <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>
              {t('trends.longestStreak')}
            </Text>
          </View>
          <View style={styles.valueRow}>
            <Text
              style={[
                styles.metricValue,
                tabularNums(),
                { color: colors.textPrimary },
              ]}
            >
              {streak.longestStreak}
            </Text>
            <Text style={[styles.daysUnit, { color: colors.textSecondary }]}>
              {t('trends.daysUnit')}
            </Text>
          </View>
        </View>
      </View>

      <View
        style={[
          styles.statusBadge,
          {
            backgroundColor: statusConfig.bg,
            borderColor: colors.glassBorder,
          },
        ]}
      >
        <Text style={[styles.statusText, { color: statusConfig.fg }]}>
          {statusConfig.label}
        </Text>
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  metricsRow: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  metricBox: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  metricHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  metricLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SPACING.xs,
  },
  metricValue: {
    fontSize: 28,
    fontWeight: '800',
  },
  daysUnit: {
    fontSize: 13,
    fontWeight: '500',
  },
  statusBadge: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
