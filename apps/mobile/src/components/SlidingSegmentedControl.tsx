import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { MOTION_SPRING_SNAP, RADII } from '../theme/tokens';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  accessibilityLabel?: string;
}

export interface SlidingSegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  variant?: 'pill' | 'chip' | 'segmented';
  useGradient?: boolean;
  style?: StyleProp<ViewStyle>;
}

interface SlotLayout {
  x: number;
  y: number;
  width: number;
  height: number;
}

type MeasurableHost = React.ComponentRef<typeof View> & {
  measureLayout?: (
    relativeToNativeNode: unknown,
    onSuccess: (x: number, y: number, width: number, height: number) => void,
    onFail?: () => void
  ) => void;
};

export function SlidingSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  variant = 'chip',
  useGradient = false,
  style,
}: SlidingSegmentedControlProps<T>) {
  const { colors, isDark } = useTheme();
  const reducedMotion = useReducedMotion();

  const [slots, setSlots] = useState<Record<string, SlotLayout>>({});
  const containerRef = useRef<MeasurableHost | null>(null);
  const optionRefs = useRef<Record<string, MeasurableHost | null>>({});
  const containerSizeRef = useRef<{ width: number; height: number } | null>(
    null
  );
  const isMountedRef = useRef(true);
  const hasPositionedRef = useRef(false);
  const prevValueRef = useRef<T>(value);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const updateSlot = useCallback((optValue: string, next: SlotLayout) => {
    if (next.width <= 0 || next.height <= 0) {
      return;
    }
    setSlots((prev) => {
      const existing = prev[optValue];
      if (
        existing &&
        Math.abs(existing.x - next.x) < 0.5 &&
        Math.abs(existing.y - next.y) < 0.5 &&
        Math.abs(existing.width - next.width) < 0.5 &&
        Math.abs(existing.height - next.height) < 0.5
      ) {
        return prev;
      }
      return { ...prev, [optValue]: next };
    });
  }, []);

  const remeasureAllOptions = useCallback(() => {
    const containerNode = containerRef.current;
    if (!containerNode) {
      return;
    }
    for (const opt of options) {
      const optionNode = optionRefs.current[opt.value];
      if (typeof optionNode?.measureLayout === 'function') {
        optionNode.measureLayout(
          containerNode,
          (x, y, width, height) => {
            if (isMountedRef.current) {
              updateSlot(opt.value, { x, y, width, height });
            }
          },
          () => {}
        );
      }
    }
  }, [options, updateSlot]);

  const optionsSignature = options
    .map((opt) => `${opt.value}:${opt.label}`)
    .join('|');

  useEffect(() => {
    remeasureAllOptions();
  }, [optionsSignature, remeasureAllOptions]);

  const runnerX = useSharedValue(0);
  const runnerY = useSharedValue(0);
  const runnerW = useSharedValue(0);
  const runnerH = useSharedValue(0);
  const runnerOpacity = useSharedValue(0);

  const activeSlot = slots[value];

  useEffect(() => {
    if (!activeSlot || activeSlot.width <= 0 || activeSlot.height <= 0) {
      return;
    }

    const selectionChanged = prevValueRef.current !== value;
    prevValueRef.current = value;

    cancelAnimation(runnerX);
    cancelAnimation(runnerY);
    cancelAnimation(runnerW);
    cancelAnimation(runnerH);
    cancelAnimation(runnerOpacity);

    if (!hasPositionedRef.current || reducedMotion || !selectionChanged) {
      hasPositionedRef.current = true;
      runnerX.value = activeSlot.x;
      runnerY.value = activeSlot.y;
      runnerW.value = activeSlot.width;
      runnerH.value = activeSlot.height;
      runnerOpacity.value = 1;
      return;
    }

    runnerX.value = withSpring(activeSlot.x, MOTION_SPRING_SNAP);
    runnerY.value = withSpring(activeSlot.y, MOTION_SPRING_SNAP);
    runnerW.value = withSpring(activeSlot.width, MOTION_SPRING_SNAP);
    runnerH.value = withSpring(activeSlot.height, MOTION_SPRING_SNAP);
    runnerOpacity.value = withTiming(1, { duration: 140 });
  }, [
    activeSlot,
    value,
    reducedMotion,
    runnerX,
    runnerY,
    runnerW,
    runnerH,
    runnerOpacity,
  ]);

  useEffect(() => {
    return () => {
      cancelAnimation(runnerX);
      cancelAnimation(runnerY);
      cancelAnimation(runnerW);
      cancelAnimation(runnerH);
      cancelAnimation(runnerOpacity);
    };
  }, [runnerX, runnerY, runnerW, runnerH, runnerOpacity]);

  const runnerStyle = useAnimatedStyle(() => ({
    opacity: runnerOpacity.value,
    width: runnerW.value,
    height: runnerH.value,
    transform: [{ translateX: runnerX.value }, { translateY: runnerY.value }],
  }));

  const handleContainerLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width <= 0 || height <= 0) {
      return;
    }
    const prev = containerSizeRef.current;
    if (
      !prev ||
      Math.abs(prev.width - width) >= 0.5 ||
      Math.abs(prev.height - height) >= 0.5
    ) {
      containerSizeRef.current = { width, height };
      remeasureAllOptions();
    }
  };

  const handleOptionLayout = (optValue: T, event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    updateSlot(optValue, { x, y, width, height });
  };

  const isPill = variant === 'pill';
  const isSegmented = variant === 'segmented';
  const showGradientRunner = useGradient && !isSegmented;

  return (
    <View
      ref={containerRef}
      onLayout={handleContainerLayout}
      style={[
        isSegmented
          ? styles.segmentedContainer
          : isPill
            ? styles.pillContainer
            : styles.chipContainer,
        isSegmented
          ? { backgroundColor: colors.bgSubtle }
          : isPill
            ? {
                backgroundColor: colors.glassInner,
                borderColor: colors.glassBorder,
              }
            : null,
        style,
      ]}
    >
      {activeSlot && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.runner,
            isSegmented
              ? styles.segmentedRadius
              : isPill
                ? styles.pillRadius
                : styles.chipRadius,
            isSegmented
              ? [
                  styles.segmentedRunnerShadow,
                  {
                    backgroundColor: isDark ? '#2C3545' : colors.bgSurface,
                    borderColor: colors.lgLensBorder,
                    shadowColor: colors.glassShadow,
                  },
                ]
              : !showGradientRunner && {
                  backgroundColor: colors.brandPrimary,
                },
            runnerStyle,
          ]}
        >
          {showGradientRunner && (
            <LinearGradient
              colors={[colors.brandPrimary, colors.brandSecondary]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[
                StyleSheet.absoluteFill,
                isPill ? styles.pillRadius : styles.chipRadius,
              ]}
            />
          )}
        </Animated.View>
      )}

      {options.map((opt) => {
        const active = opt.value === value;
        const showFallbackBg = active && !activeSlot;
        return (
          <Pressable
            key={opt.value}
            ref={(node) => {
              optionRefs.current[opt.value] = node as MeasurableHost | null;
            }}
            onLayout={(event) => handleOptionLayout(opt.value, event)}
            onPress={() => onChange(opt.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={opt.accessibilityLabel ?? opt.label}
            style={({ pressed }) => [
              isSegmented
                ? styles.segmentedOption
                : isPill
                  ? styles.pillOption
                  : styles.chipOption,
              !isPill &&
                !isSegmented &&
                !active && {
                  backgroundColor: colors.glassInner,
                  borderColor: colors.glassBorder,
                },
              !isPill &&
                !isSegmented &&
                active && {
                  borderColor: activeSlot ? 'transparent' : colors.brandPrimary,
                },
              showFallbackBg &&
                (isSegmented
                  ? {
                      backgroundColor: isDark ? '#2C3545' : colors.bgSurface,
                      borderWidth: 1,
                      borderColor: colors.lgLensBorder,
                    }
                  : !showGradientRunner && {
                      backgroundColor: colors.brandPrimary,
                    }),
              {
                opacity: pressed ? 0.85 : 1,
                transform: [{ scale: pressed ? 0.96 : 1 }],
              },
            ]}
          >
            {showFallbackBg && showGradientRunner && (
              <LinearGradient
                colors={[colors.brandPrimary, colors.brandSecondary]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[
                  StyleSheet.absoluteFill,
                  isPill ? styles.pillRadius : styles.chipRadius,
                ]}
              />
            )}
            <Text
              style={[
                isSegmented
                  ? [
                      styles.segmentedText,
                      {
                        fontWeight: active ? '600' : '500',
                        color: active
                          ? colors.textPrimary
                          : colors.textSecondary,
                      },
                    ]
                  : [
                      isPill ? styles.pillText : styles.chipText,
                      {
                        color: active
                          ? showGradientRunner
                            ? '#FFFFFF'
                            : colors.textInverse
                          : colors.textSecondary,
                      },
                    ],
              ]}
              numberOfLines={1}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  pillContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    borderRadius: RADII.xl,
    borderWidth: 1,
    padding: 4,
    gap: 2,
    position: 'relative',
  },
  chipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    position: 'relative',
  },
  runner: {
    position: 'absolute',
    left: 0,
    top: 0,
    overflow: 'hidden',
    zIndex: 0,
  },
  pillRadius: {
    borderRadius: RADII.pill,
  },
  chipRadius: {
    borderRadius: RADII.md,
  },
  pillOption: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    overflow: 'hidden',
    zIndex: 1,
  },
  chipOption: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.md,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 1,
  },
  segmentedContainer: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    borderRadius: 12,
    padding: 3,
    position: 'relative',
  },
  segmentedRadius: {
    borderRadius: 9,
  },
  segmentedRunnerShadow: {
    borderWidth: 1,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 1,
    shadowRadius: 4,
    elevation: 1,
  },
  segmentedOption: {
    flex: 1,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: 9,
    overflow: 'hidden',
    zIndex: 1,
  },
  segmentedText: {
    fontSize: 12.5,
  },
  pillText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
