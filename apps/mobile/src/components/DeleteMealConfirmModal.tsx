import React, { useCallback, useEffect, useRef } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { resolveEaseOut } from '../theme/motion';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING } from '../theme/tokens';

const HOLD_DURATION_MS = 800;

export interface DeleteMealConfirmModalProps {
  visible: boolean;
  mealTitle: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DeleteMealConfirmModal({
  visible,
  mealTitle,
  onConfirm,
  onCancel,
}: DeleteMealConfirmModalProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();

  const holdProgress = useSharedValue(0);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmedRef = useRef(false);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearHoldTimer();
    confirmedRef.current = false;
    cancelAnimation(holdProgress);
    holdProgress.value = 0;
  }, [visible, clearHoldTimer, holdProgress]);

  useEffect(() => {
    return () => {
      clearHoldTimer();
      cancelAnimation(holdProgress);
    };
  }, [clearHoldTimer, holdProgress]);

  const confirmOnce = useCallback(() => {
    if (confirmedRef.current) {
      return;
    }
    confirmedRef.current = true;
    clearHoldTimer();
    cancelAnimation(holdProgress);
    holdProgress.value = 1;
    onConfirm();
  }, [clearHoldTimer, holdProgress, onConfirm]);

  const handleHoldStart = useCallback(() => {
    if (confirmedRef.current) {
      return;
    }
    clearHoldTimer();
    cancelAnimation(holdProgress);
    if (reducedMotion) {
      holdProgress.value = 1;
    } else {
      holdProgress.value = withTiming(1, {
        duration: HOLD_DURATION_MS,
        easing: Easing.linear,
      });
    }
    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      confirmOnce();
    }, HOLD_DURATION_MS);
  }, [clearHoldTimer, confirmOnce, holdProgress, reducedMotion]);

  const handleHoldEnd = useCallback(() => {
    if (confirmedRef.current) {
      return;
    }
    clearHoldTimer();
    cancelAnimation(holdProgress);
    if (reducedMotion) {
      holdProgress.value = 0;
    } else {
      holdProgress.value = withTiming(0, {
        duration: 150,
        easing: resolveEaseOut(),
      });
    }
  }, [clearHoldTimer, holdProgress, reducedMotion]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${Math.max(0, Math.min(1, holdProgress.value)) * 100}%`,
  }));

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          tabIndex={-1}
          accessible={false}
          onPress={onCancel}
        />
        <View style={styles.cardWrap}>
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.bgSurface,
                borderColor: colors.glassBorder,
              },
            ]}
          >
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {t('today.deleteConfirmTitle')}
            </Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>
              {t('today.deleteConfirmWithUndoBody', { title: mealTitle })}
            </Text>

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('today.holdToDelete')}
                onPressIn={handleHoldStart}
                onPressOut={handleHoldEnd}
                style={[
                  styles.holdBtn,
                  {
                    backgroundColor: colors.bgSurface,
                    borderColor: colors.statusOver,
                  },
                ]}
              >
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.holdFill,
                    { backgroundColor: colors.statusOverSoft },
                    fillStyle,
                  ]}
                />
                <Text
                  style={[styles.holdBtnText, { color: colors.statusOver }]}
                >
                  {t('today.holdToDelete')}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('today.directDeleteAccessible')}
                onPress={confirmOnce}
                style={({ pressed }) => [
                  styles.directBtn,
                  {
                    backgroundColor: colors.bgSurface,
                    borderColor: colors.statusOver,
                    transform: [{ scale: pressed ? 0.97 : 1 }],
                  },
                ]}
              >
                <Text
                  style={[styles.directBtnText, { color: colors.statusOver }]}
                >
                  {t('today.directDeleteAccessible')}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.cancel')}
                onPress={onCancel}
                style={({ pressed }) => [
                  styles.cancelBtn,
                  {
                    backgroundColor: colors.bgSubtle,
                    transform: [{ scale: pressed ? 0.97 : 1 }],
                  },
                ]}
              >
                <Text
                  style={[styles.cancelBtnText, { color: colors.textPrimary }]}
                >
                  {t('common.cancel')}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.42)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
  },
  cardWrap: {
    width: '100%',
    maxWidth: 340,
  },
  card: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  holdBtn: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: RADII.md,
    borderWidth: 1.5,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
  },
  holdFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
  },
  holdBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  directBtn: {
    borderRadius: RADII.md,
    borderWidth: 1,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
  },
  directBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  cancelBtn: {
    borderRadius: RADII.md,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
