import React, { useEffect, useRef } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { resolveEaseOut } from '../theme/motion';

export interface BentoEntranceProps {
  children: React.ReactNode;
  index?: number;
  delayStepMs?: number;
  triggerKey?: string | number;
  subtleOnUpdate?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Calm fade-rise entrance wrapper that respects Reduced Motion.
 */
export function BentoEntrance({
  children,
  index = 0,
  delayStepMs = 30,
  triggerKey,
  subtleOnUpdate = false,
  style,
}: BentoEntranceProps) {
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(reducedMotion ? 0 : 6);
  const indexRef = useRef(index);
  indexRef.current = index;
  const delayStepMsRef = useRef(delayStepMs);
  delayStepMsRef.current = delayStepMs;
  const hasMountedRef = useRef(false);
  const prevTriggerKeyRef = useRef(triggerKey);

  useEffect(() => {
    const isUpdate =
      hasMountedRef.current && prevTriggerKeyRef.current !== triggerKey;
    hasMountedRef.current = true;
    prevTriggerKeyRef.current = triggerKey;

    cancelAnimation(opacity);
    cancelAnimation(translateY);

    const delayMs = Math.min(120, Math.max(0, indexRef.current) * delayStepMsRef.current);
    const easing = resolveEaseOut();

    if (reducedMotion) {
      opacity.value = isUpdate && subtleOnUpdate ? 0.85 : 0;
      translateY.value = 0;
      opacity.value = withTiming(1, { duration: 140 });
      return;
    }

    if (isUpdate && subtleOnUpdate) {
      opacity.value = 0.85;
      translateY.value = 0;
      opacity.value = withTiming(1, { duration: 140, easing });
      return;
    }

    opacity.value = 0;
    translateY.value = 6;

    opacity.value = withDelay(delayMs, withTiming(1, { duration: 180, easing }));
    translateY.value = withDelay(delayMs, withTiming(0, { duration: 200, easing }));
  }, [triggerKey, reducedMotion, subtleOnUpdate, opacity, translateY]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={[style, animStyle]}>{children}</Animated.View>;
}
