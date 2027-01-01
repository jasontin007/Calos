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
  MOTION_SPRING_FLOW,
  RADII,
  SPACING,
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
 * Animated macro nutrient progress bar with sequential spring fill.
 * `tile` renders a calm Flagship inline column without nested card boxes.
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

  const safeConsumed = Math.max(0, Math.round(consumed));
  const safeTarget = Math.max(1, Math.round(target));
  const ratio = Math.min(1, safeConsumed / safeTarget);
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
    const keyChanged = prevAnimateKeyRef.current !== animateKey;
    prevAnimateKeyRef.current = animateKey;

    cancelAnimation(fillWidth);

    if (reducedMotion) {
      fillWidth.value = withTiming(targetWidth, { duration: 160 });
      return;
    }

    if (keyChanged) {
      if (targetWidth > 0) {
        fillWidth.value = 0;
        fillWidth.value = withDelay(
          delayMs,
          withSpring(targetWidth, MOTION_SPRING_FLOW)
        );
      } else {
        fillWidth.value = withSpring(0, MOTION_SPRING_FLOW);
      }
    } else {
      fillWidth.value = withSpring(targetWidth, MOTION_SPRING_FLOW);
    }
  }, [trackWidth, ratio, delayMs, animateKey, reducedMotion, fillWidth]);

  const fillStyle = useAnimatedStyle(() => ({
    width: Math.max(0, Math.min(trackWidthSv.value, fillWidth.value)),
  }));

  const accentColor = isOver ? colors.statusOver : color;

  if (variant === 'tile') {
    return (
      <View style={styles.tileContainer}>
        <Text
          style={[styles.tileLabel, { color: colors.textSecondary }]}
          numberOfLines={1}
        >
          {label}
        </Text>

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
    gap: 2,
    minWidth: 0,
  },
  tileLabel: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  tileValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 1,
  },
  tileValueMain: {
    fontSize: 12,
    fontWeight: '600',
  },
  tileValueSub: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  tileTrack: {
    height: 4,
    borderRadius: RADII.pill,
    overflow: 'hidden',
    marginTop: 4,
  },
});
