import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { MOTION_SPRING_SNAP, RADII, tabularNums } from '../theme/tokens';
import {
  SLIDER_THUMB_RADIUS,
  sliderCenterX,
  sliderRatioForValue,
  sliderRatioFromX,
  sliderTickLabelLeft,
} from '../services/slider-geometry';

const TICK_LABEL_WIDTH = 44;

export interface LabelPortionSliderProps {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  accessibilityLabel?: string;
  /** Common values shown as tick marks (light magnet handled by caller). */
  snapPoints?: number[];
  /** Text labels under tick marks, positioned by value ratio. */
  tickLabels?: { value: number; label: string; active?: boolean }[];
}

/**
 * Minimal portion slider built on PanResponder so it works in Expo Go
 * without adding a native dependency. Values snap to `step`.
 */
export function LabelPortionSlider({
  value,
  min,
  max,
  step,
  onChange,
  accessibilityLabel,
  snapPoints = [],
  tickLabels = [],
}: LabelPortionSliderProps) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const trackWidthRef = useRef(0);
  const thumbScale = useSharedValue(1);

  useEffect(() => {
    return () => {
      cancelAnimation(thumbScale);
    };
  }, [thumbScale]);

  const thumbAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: thumbScale.value }],
  }));

  const ratio = sliderRatioForValue(value, min, max);

  const valueFromX = (x: number): number => {
    const width = trackWidthRef.current;
    if (width <= 0) {
      return value;
    }
    const clampedRatio = sliderRatioFromX(x, width);
    const raw = min + clampedRatio * (max - min);
    const snapped = Math.round(raw / step) * step;
    return Math.round(Math.min(max, Math.max(min, snapped)) * 100) / 100;
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => {
          if (!reducedMotion) {
            cancelAnimation(thumbScale);
            thumbScale.value = withSpring(1.18, MOTION_SPRING_SNAP);
          }
          onChange(valueFromX(event.nativeEvent.locationX));
        },
        onPanResponderMove: (event) => {
          onChange(valueFromX(event.nativeEvent.locationX));
        },
        onPanResponderRelease: () => {
          cancelAnimation(thumbScale);
          thumbScale.value = withSpring(1, MOTION_SPRING_SNAP);
        },
        onPanResponderTerminate: () => {
          cancelAnimation(thumbScale);
          thumbScale.value = withSpring(1, MOTION_SPRING_SNAP);
        },
      }),
    // valueFromX reads refs/props captured per render; recreate when the
    // range or callback changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [min, max, step, onChange, value, reducedMotion, thumbScale]
  );

  const handleLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    trackWidthRef.current = width;
    setTrackWidth(width);
  };

  return (
    <View>
    <View
      style={styles.touchArea}
      onLayout={handleLayout}
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min, max, now: value }}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'increment') {
          onChange(Math.min(max, Math.round((value + step) * 100) / 100));
        } else if (event.nativeEvent.actionName === 'decrement') {
          onChange(Math.max(min, Math.round((value - step) * 100) / 100));
        }
      }}
      {...panResponder.panHandlers}
    >
      <View
        pointerEvents="none"
        style={[styles.track, { backgroundColor: colors.glassInner, borderColor: colors.glassBorder }]}
      >
        <View
          style={[
            styles.fill,
            {
              backgroundColor: colors.brandPrimary,
              width: trackWidth > 0 ? sliderCenterX(ratio, trackWidth) : 0,
            },
          ]}
        />
      </View>
      {trackWidth > 0 &&
        snapPoints
          .filter((point) => point >= min && point <= max)
          .map((point) => {
            const tickRatio = sliderRatioForValue(point, min, max);
            const active = value === point;
            return (
              <View
                key={point}
                pointerEvents="none"
                style={[
                  styles.tick,
                  {
                    backgroundColor: active
                      ? colors.brandPrimary
                      : colors.textSecondary,
                    left: sliderCenterX(tickRatio, trackWidth) - 2,
                  },
                ]}
              />
            );
          })}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.thumb,
          {
            backgroundColor: colors.brandPrimary,
            borderColor: colors.textInverse,
            left:
              trackWidth > 0
                ? sliderCenterX(ratio, trackWidth) - SLIDER_THUMB_RADIUS
                : 0,
          },
          thumbAnimStyle,
        ]}
      />
    </View>
    {tickLabels.length > 0 && (
      <View style={styles.tickLabels} pointerEvents="none">
        {tickLabels
            .filter((item) => item.value >= min && item.value <= max)
            .map((item) => (
              <Text
                key={item.value}
                style={[
                  styles.tickLabel,
                  tabularNums(),
                  {
                    width: TICK_LABEL_WIDTH,
                    // Before layout, approximate with %; once measured,
                    // exact px centred on the tick (thumb-inset aware).
                    left:
                      trackWidth > 0
                        ? sliderTickLabelLeft(
                            item.value,
                            min,
                            max,
                            trackWidth,
                            TICK_LABEL_WIDTH
                          )
                        : (`${sliderRatioForValue(item.value, min, max) * 100}%` as const),
                    marginLeft: trackWidth > 0 ? 0 : -TICK_LABEL_WIDTH / 2,
                    color: item.active
                      ? colors.brandPrimary
                      : colors.textSecondary,
                  },
                ]}
              >
                {item.label}
              </Text>
            ))}
      </View>
    )}
    </View>
  );
}

const styles = StyleSheet.create({
  touchArea: {
    height: 36,
    justifyContent: 'center',
    position: 'relative',
  },
  track: {
    height: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: RADII.pill,
  },
  tick: {
    position: 'absolute',
    width: 4,
    height: 12,
    borderRadius: 2,
    top: 12,
    opacity: 0.55,
  },
  tickLabels: {
    position: 'relative',
    height: 16,
  },
  tickLabel: {
    position: 'absolute',
    top: 0,
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  thumb: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: RADII.pill,
    borderWidth: 2,
    top: 7,
  },
});
