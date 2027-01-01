import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hapticSelection } from '../services/haptics';
import { useToastStore, type ToastMessage } from '../store/useToastStore';
import { resolveEaseOut } from '../theme/motion';
import { useTheme } from '../theme/ThemeProvider';
import { MOTION_SPRING_SNAP, RADII, SPACING } from '../theme/tokens';
import {
  LiquidGlassSurface,
  useLiquidGlassState,
} from './LiquidGlassSurface';

/** Global floating Liquid Glass toast rendered above the Option A tab bar. */
export function GlassToastHost() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const glassState = useLiquidGlassState();
  const nativeGlass = glassState.liquidGlassEnabled;
  const toast = useToastStore((s) => s.toast);
  const actionToasts = useToastStore((s) => s.actionToasts);
  const dismissToast = useToastStore((s) => s.dismissToast);

  const liveToasts = useMemo<ToastMessage[]>(() => {
    if (!toast) {
      return actionToasts;
    }
    if (actionToasts.some((entry) => entry.id === toast.id)) {
      return actionToasts;
    }
    return [...actionToasts, toast];
  }, [toast, actionToasts]);

  const liveKey = liveToasts.map((entry) => entry.id).join(',');
  const [renderedToasts, setRenderedToasts] = useState<ToastMessage[]>(liveToasts);
  const renderedToastsRef = useRef<ToastMessage[]>(liveToasts);
  const lastLiveKeyRef = useRef<string>(liveKey);
  const handledActionToastIdsRef = useRef<Set<number>>(new Set());
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opacity = useSharedValue(liveToasts.length > 0 ? 1 : 0);
  const translateY = useSharedValue(liveToasts.length > 0 ? 0 : 12);

  useEffect(() => {
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }

    if (liveToasts.length > 0) {
      const wasEmpty = renderedToastsRef.current.length === 0;
      renderedToastsRef.current = liveToasts;
      setRenderedToasts(liveToasts);
      if (lastLiveKeyRef.current === liveKey) {
        return;
      }
      lastLiveKeyRef.current = liveKey;
      if (!wasEmpty) {
        cancelAnimation(opacity);
        cancelAnimation(translateY);
        opacity.value = 1;
        translateY.value = 0;
        return;
      }
      cancelAnimation(opacity);
      cancelAnimation(translateY);

      if (reducedMotion) {
        translateY.value = 0;
        opacity.value = withTiming(1, { duration: 140 });
        return;
      }

      opacity.value = 0;
      translateY.value = 14;
      opacity.value = withTiming(1, { duration: 180, easing: resolveEaseOut() });
      translateY.value = withSpring(0, MOTION_SPRING_SNAP);
      return;
    }

    if (renderedToastsRef.current.length > 0) {
      lastLiveKeyRef.current = '';
      cancelAnimation(opacity);
      cancelAnimation(translateY);
      const exitDurationMs = reducedMotion ? 120 : 180;
      opacity.value = withTiming(0, {
        duration: exitDurationMs,
        easing: resolveEaseOut(),
      });
      if (!reducedMotion) {
        translateY.value = withTiming(12, {
          duration: exitDurationMs,
          easing: resolveEaseOut(),
        });
      }
      exitTimerRef.current = setTimeout(() => {
        exitTimerRef.current = null;
        renderedToastsRef.current = [];
        setRenderedToasts([]);
      }, exitDurationMs + 20);
    }
  }, [liveToasts, liveKey, reducedMotion, opacity, translateY]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      cancelAnimation(opacity);
      cancelAnimation(translateY);
    };
  }, [opacity, translateY]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  const visibleToasts = liveToasts.length > 0 ? liveToasts : renderedToasts;
  if (visibleToasts.length === 0) {
    return null;
  }

  const isExiting = liveToasts.length === 0;
  const toastTextColor = nativeGlass ? colors.textPrimary : colors.lgToastInk;
  const actionTextColor = nativeGlass
    ? colors.lgToastNativeActionInk
    : colors.lgToastActionInk;
  const actionBgColor = nativeGlass
    ? colors.brandPrimarySoft
    : colors.lgToastActionBg;
  const actionBorderColor = nativeGlass
    ? colors.lgToastNativeActionInk
    : colors.lgToastActionBorder;

  return (
    <Animated.View
      pointerEvents={isExiting ? 'none' : 'box-none'}
      aria-hidden={isExiting || undefined}
      accessibilityElementsHidden={isExiting}
      importantForAccessibility={isExiting ? 'no-hide-descendants' : 'auto'}
      style={[
        styles.hostWrapper,
        { bottom: Math.max(insets.bottom, 12) + 84 },
        animStyle,
      ]}
    >
      {visibleToasts.map((item) => {
        const dotColor =
          item.tone === 'success'
            ? nativeGlass
              ? colors.brandPrimary
              : colors.lgToastActionInk
            : item.tone === 'warning'
              ? nativeGlass
                ? colors.statusOver
                : isDark
                  ? '#DC2626'
                  : '#F87171'
              : nativeGlass
                ? colors.brandSecondary
                : colors.lgToastActionInk;

        return (
          <LiquidGlassSurface
            key={item.id}
            glassState={glassState}
            radius={RADII.pill}
            fallbackBg={colors.lgToastBg}
            opaqueFallbackBg={colors.lgToastOpaqueBg}
            fallbackBorder={colors.glassBorder}
            contentStyle={styles.pillContent}
          >
            <View style={styles.leftRow}>
              <View style={[styles.toneDot, { backgroundColor: dotColor }]} />
              <Text
                numberOfLines={1}
                style={[styles.messageText, { color: toastTextColor }]}
              >
                {item.message}
              </Text>
            </View>

            {item.actionLabel && item.onAction && (
              <Pressable
                disabled={isExiting}
                accessible={!isExiting}
                accessibilityState={{ disabled: isExiting }}
                onPress={() => {
                  if (isExiting) {
                    return;
                  }
                  const state = useToastStore.getState();
                  const currentItem =
                    state.actionToasts.find((entry) => entry.id === item.id) ??
                    (state.toast?.id === item.id ? state.toast : null);
                  if (
                    !currentItem ||
                    handledActionToastIdsRef.current.has(item.id)
                  ) {
                    return;
                  }
                  handledActionToastIdsRef.current.add(item.id);
                  hapticSelection();
                  const cb = currentItem.onAction;
                  dismissToast(currentItem.id);
                  cb?.();
                }}
                hitSlop={8}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.actionBtn,
                  {
                    backgroundColor: actionBgColor,
                    borderColor:
                      pressed && !isExiting
                        ? actionTextColor
                        : actionBorderColor,
                    transform: [{ scale: pressed && !isExiting ? 0.97 : 1 }],
                  },
                ]}
              >
                <Text style={[styles.actionText, { color: actionTextColor }]}>
                  {item.actionLabel}
                </Text>
              </Pressable>
            )}
          </LiquidGlassSurface>
        );
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  hostWrapper: {
    position: 'absolute',
    left: SPACING.lg,
    right: SPACING.lg,
    alignItems: 'center',
    gap: SPACING.xs + 2,
    zIndex: 100,
  },
  pillContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm + 2,
    minWidth: 200,
    maxWidth: '100%',
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flexShrink: 1,
  },
  toneDot: {
    width: 8,
    height: 8,
    borderRadius: RADII.pill,
  },
  messageText: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  actionBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  actionText: {
    fontSize: 12,
    fontWeight: '800',
  },
});
