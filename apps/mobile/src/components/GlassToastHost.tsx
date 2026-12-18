import React, { useEffect } from 'react';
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
import { useToastStore } from '../store/useToastStore';
import { useTheme } from '../theme/ThemeProvider';
import { BENTO_SPRING_SNAPPY, RADII, SPACING } from '../theme/tokens';
import { GlassCard } from './GlassCard';

/** Global floating frosted-glass toast rendered above the capsule Tab Bar. */
export function GlassToastHost() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const toast = useToastStore((s) => s.toast);
  const dismissToast = useToastStore((s) => s.dismissToast);

  const opacity = useSharedValue(0);
  const translateY = useSharedValue(16);

  useEffect(() => {
    cancelAnimation(opacity);
    cancelAnimation(translateY);

    if (!toast) {
      opacity.value = 0;
      translateY.value = 16;
      return;
    }

    if (reducedMotion) {
      opacity.value = withTiming(1, { duration: 140 });
      translateY.value = 0;
      return;
    }

    opacity.value = 0;
    translateY.value = 18;
    opacity.value = withTiming(1, { duration: 200 });
    translateY.value = withSpring(0, BENTO_SPRING_SNAPPY);
  }, [toast, reducedMotion, opacity, translateY]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  if (!toast) {
    return null;
  }

  const dotColor =
    toast.tone === 'success'
      ? colors.brandPrimary
      : toast.tone === 'warning'
        ? colors.statusOver
        : colors.brandSecondary;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.hostWrapper,
        { bottom: Math.max(insets.bottom, 12) + 86 },
        animStyle,
      ]}
    >
      <GlassCard
        strong
        blurOnAndroid
        radius={RADII.pill}
        contentStyle={styles.pillContent}
      >
        <View style={styles.leftRow}>
          <View style={[styles.toneDot, { backgroundColor: dotColor }]} />
          <Text
            numberOfLines={1}
            style={[styles.messageText, { color: colors.textPrimary }]}
          >
            {toast.message}
          </Text>
        </View>

        {toast.actionLabel && toast.onAction && (
          <Pressable
            onPress={() => {
              hapticSelection();
              const cb = toast.onAction;
              dismissToast(toast.id);
              cb?.();
            }}
            hitSlop={8}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.actionBtn,
              {
                backgroundColor: colors.brandPrimarySoft,
                borderColor: colors.brandPrimary,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Text style={[styles.actionText, { color: colors.brandPrimary }]}>
              {toast.actionLabel}
            </Text>
          </Pressable>
        )}
      </GlassCard>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  hostWrapper: {
    position: 'absolute',
    left: SPACING.lg,
    right: SPACING.lg,
    alignItems: 'center',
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
