import React, { useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { RADII } from '../theme/tokens';

export interface LabelPortionSliderProps {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  accessibilityLabel?: string;
  /** Common values shown as tick marks (light magnet handled by caller). */
  snapPoints?: number[];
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
}: LabelPortionSliderProps) {
  const { colors } = useTheme();
  const [trackWidth, setTrackWidth] = useState(0);
  const trackWidthRef = useRef(0);

  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;

  const valueFromX = (x: number): number => {
    const width = trackWidthRef.current;
    if (width <= 0) {
      return value;
    }
    const clampedRatio = Math.min(1, Math.max(0, x / width));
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
          onChange(valueFromX(event.nativeEvent.locationX));
        },
        onPanResponderMove: (event) => {
          onChange(valueFromX(event.nativeEvent.locationX));
        },
      }),
    // valueFromX reads refs/props captured per render; recreate when the
    // range or callback changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [min, max, step, onChange, value]
  );

  const handleLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    trackWidthRef.current = width;
    setTrackWidth(width);
  };

  return (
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
              width: trackWidth > 0 ? Math.max(0, ratio * trackWidth) : 0,
            },
          ]}
        />
      </View>
      {trackWidth > 0 &&
        snapPoints
          .filter((point) => point >= min && point <= max)
          .map((point) => {
            const tickRatio = max > min ? (point - min) / (max - min) : 0;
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
                    left: Math.max(0, tickRatio * trackWidth - 2),
                  },
                ]}
              />
            );
          })}
      <View
        pointerEvents="none"
        style={[
          styles.thumb,
          {
            backgroundColor: colors.brandPrimary,
            borderColor: colors.textInverse,
            left: trackWidth > 0 ? Math.max(0, ratio * trackWidth - 11) : 0,
          },
        ]}
      />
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
  thumb: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: RADII.pill,
    borderWidth: 2,
    top: 7,
  },
});
