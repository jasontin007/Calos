import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../theme/ThemeProvider';
import {
  BENTO_SPRING,
  BENTO_SPRING_CLAMPED,
  RADII,
  SPACING,
  TYPOGRAPHY,
  tabularNums,
} from '../theme/tokens';

export interface MacroProgressBarProps {
  label: string;
  consumed: number;
  target: number;
  color: string;
  delayMs?: number;
  animateKey?: string | number;
  variant?: 'row' | 'tile';
}

/**
 * Animated macro nutrient progress bar with sequential Bento spring fill.
 * Supports full-width 'row' and compact 3-column Bento 'tile' layouts.
 */
export function MacroProgressBar({
  label,
  consumed,
  target,
  color,
  delayMs = 0,
  animateKey,
  variant = 'row',
}: MacroProgressBarProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();

  const [trackWidth, setTrackWidth] = useState(0);
  const trackWidthSv = useSharedValue(0);
  const fillWidth = useSharedValue(0);
  const prevAnimateKeyRef = useRef<string | number | undefined>(animateKey);
  const prevTargetWidthRef = useRef(0);

  const safeConsumed = Math.max(0, Math.round(consumed));
  const safeTarget = Math.max(1, Math.round(target));
  const ratio = Math.min(1, safeConsumed / safeTarget);
  const pct = Math.min(999, Math.round((safeConsumed / safeTarget) * 100));
  const isOver = safeConsumed > safeTarget;

  const handleTrackLayout = (event: LayoutChangeEvent) => {
    const w = Math.floor(event.nativeEvent.layout.width);
    if (w > 0 && w !== trackWidth) {
      setTrackWidth(w);
      trackWidthSv.value = w;
    }
  };

  useEffect(() => {
    if (trackWidth <= 0) {
      return;
    }
    const targetWidth = Math.round(trackWidth * ratio);
    const prevTargetWidth = prevTargetWidthRef.current;
    prevTargetWidthRef.current = targetWidth;

    const keyChanged = prevAnimateKeyRef.current !== animateKey;
    prevAnimateKeyRef.current = animateKey;

    cancelAnimation(fillWidth);

    if (reducedMotion) {
      fillWidth.value = withTiming(targetWidth, { duration: 160 });
      return;
    }

    const isSteepDropNearZero =
      !keyChanged &&
      targetWidth < prevTargetWidth &&
      (targetWidth === 0 || targetWidth <= (prevTargetWidth - targetWidth) * 0.16);
    const springConfig =
      targetWidth === 0 || targetWidth >= trackWidth || isSteepDropNearZero
        ? BENTO_SPRING_CLAMPED
        : BENTO_SPRING;

    if (keyChanged) {
      if (targetWidth > 0) {
        fillWidth.value = 0;
        fillWidth.value = withDelay(
          delayMs,
          withSpring(targetWidth, springConfig)
        );
      } else {
        fillWidth.value = withSpring(0, BENTO_SPRING_CLAMPED);
      }
    } else {
      fillWidth.value = withSpring(targetWidth, springConfig);
    }
  }, [trackWidth, ratio, delayMs, animateKey, reducedMotion, fillWidth]);

  const fillStyle = useAnimatedStyle(() => ({
    width: Math.max(0, Math.min(trackWidthSv.value, fillWidth.value)),
  }));

  const accentColor = isOver ? colors.statusOver : color;

  if (variant === 'tile') {
    return (
      <View
        style={[
          styles.tileContainer,
          {
            backgroundColor: colors.glassInner,
            borderColor: colors.glassBorder,
          },
        ]}
      >
        <View style={styles.tileTopRow}>
          <Text
            style={[TYPOGRAPHY.micro, { color: colors.textSecondary }]}
            numberOfLines={1}
          >
            {label}
          </Text>
          <Text
            style={[
              TYPOGRAPHY.micro,
              tabularNums(),
              { color: accentColor },
            ]}
          >
            {pct}%
          </Text>
        </View>

        <View style={styles.tileValueRow}>
          <Text
            style={[
              styles.tileValueMain,
              tabularNums(),
              { color: isOver ? colors.statusOver : colors.textPrimary },
            ]}
            numberOfLines={1}
          >
            {safeConsumed}
          </Text>
          <Text
            style={[
              styles.tileValueSub,
              tabularNums(),
              { color: colors.textSecondary },
            ]}
            numberOfLines={1}
          >
            /{safeTarget}
            {t('common.grams')}
          </Text>
        </View>

        <View
          onLayout={handleTrackLayout}
          style={[styles.tileTrack, { backgroundColor: colors.macroTrack }]}
        >
          <Animated.View
            style={[styles.fill, { backgroundColor: accentColor }, fillStyle]}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.labelRow}>
          <View style={[styles.dot, { backgroundColor: color }]} />
          <Text
            style={[styles.label, { color: colors.textPrimary }]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </View>
        <Text
          style={[
            styles.valueText,
            tabularNums(),
            { color: isOver ? colors.statusOver : colors.textSecondary },
          ]}
        >
          {safeConsumed} / {safeTarget} {t('common.grams')}
        </Text>
      </View>

      <View
        onLayout={handleTrackLayout}
        style={[styles.track, { backgroundColor: colors.macroTrack }]}
      >
        <Animated.View
          style={[
            styles.fill,
            { backgroundColor: accentColor },
            fillStyle,
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.xs,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    flexShrink: 1,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: RADII.pill,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
  valueText: {
    fontSize: 12,
    fontWeight: '600',
  },
  track: {
    height: 7,
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: RADII.pill,
  },
  tileContainer: {
    flex: 1,
    borderRadius: 15,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 4,
  },
  tileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  tileValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
  },
  tileValueMain: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.35,
  },
  tileValueSub: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  tileTrack: {
    height: 6,
    borderRadius: RADII.pill,
    overflow: 'hidden',
    marginTop: 2,
  },
});
