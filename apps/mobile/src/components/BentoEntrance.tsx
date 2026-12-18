import React, { useEffect, useRef } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { BENTO_SPRING } from '../theme/tokens';

export interface BentoEntranceProps {
  children: React.ReactNode;
  index?: number;
  delayStepMs?: number;
  triggerKey?: string | number;
  subtleOnUpdate?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Staggered Bento spring entrance wrapper that respects Reduced Motion.
 */
export function BentoEntrance({
  children,
  index = 0,
  delayStepMs = 55,
  triggerKey,
  subtleOnUpdate = false,
  style,
}: BentoEntranceProps) {
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(reducedMotion ? 0 : 16);
  const scale = useSharedValue(reducedMotion ? 1 : 0.95);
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
    cancelAnimation(scale);

    const delayMs = Math.min(360, Math.max(0, indexRef.current) * delayStepMsRef.current);

    if (reducedMotion) {
      opacity.value = isUpdate && subtleOnUpdate ? 0.8 : 0;
      translateY.value = 0;
      scale.value = 1;
      opacity.value = withTiming(1, { duration: 160 });
      return;
    }

    if (isUpdate && subtleOnUpdate) {
      opacity.value = 0.72;
      translateY.value = 8;
      scale.value = 0.97;
      opacity.value = withTiming(1, { duration: 200 });
      translateY.value = withSpring(0, BENTO_SPRING);
      scale.value = withSpring(1, BENTO_SPRING);
      return;
    }

    opacity.value = 0;
    translateY.value = 16;
    scale.value = 0.95;

    opacity.value = withDelay(delayMs, withTiming(1, { duration: 240 }));
    translateY.value = withDelay(delayMs, withSpring(0, BENTO_SPRING));
    scale.value = withDelay(delayMs, withSpring(1, BENTO_SPRING));
  }, [triggerKey, reducedMotion, subtleOnUpdate, opacity, translateY, scale]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));

  return <Animated.View style={[style, animStyle]}>{children}</Animated.View>;
}
