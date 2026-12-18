import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

function canTriggerHaptics(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

/** Trigger a subtle light impact haptic for date switches and toggles. */
export function hapticLight(): void {
  if (!canTriggerHaptics()) {
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** Trigger a medium impact haptic for primary actions and favorites. */
export function hapticMedium(): void {
  if (!canTriggerHaptics()) {
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
}

/** Trigger a selection tick haptic for week strip pills and tabs. */
export function hapticSelection(): void {
  if (!canTriggerHaptics()) {
    return;
  }
  void Haptics.selectionAsync().catch(() => {});
}

/** Trigger a success notification haptic when reaching daily goal or restoring. */
export function hapticSuccess(): void {
  if (!canTriggerHaptics()) {
    return;
  }
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
    () => {}
  );
}

/** Trigger a warning notification haptic on destructive actions like swipe delete. */
export function hapticWarning(): void {
  if (!canTriggerHaptics()) {
    return;
  }
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
    () => {}
  );
}
