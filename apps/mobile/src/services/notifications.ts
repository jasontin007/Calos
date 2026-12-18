import { Platform } from 'react-native';
import {
  AndroidImportance,
  SchedulableTriggerInputTypes,
  cancelAllScheduledNotificationsAsync,
  cancelScheduledNotificationAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import type { Locale, ReminderMealType, ReminderSetting } from '@calos/shared';
import type { DbClient } from '../db/client';
import {
  getAllReminders,
  upsertReminder,
} from '../db/repositories/reminderRepo';
import en from '../i18n/en.json';
import zhTW from '../i18n/zh-TW.json';

export const MEAL_REMINDER_CHANNEL_ID = 'calos-meal-reminders';

let handlerConfigured = false;
let channelConfigured = false;

export function configureNotificationHandler(): void {
  if (handlerConfigured) {
    return;
  }
  try {
    setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    handlerConfigured = true;
  } catch {
    // Ignore unsupported environment setup errors
  }
}

export async function ensureAndroidNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android' || channelConfigured) {
    return;
  }

  await setNotificationChannelAsync(MEAL_REMINDER_CHANNEL_ID, {
    name: 'Meal Reminders',
    description: 'Daily local reminders to log breakfast, lunch, and dinner',
    importance: AndroidImportance.DEFAULT,
    sound: 'default',
    enableVibrate: true,
    showBadge: false,
  });
  channelConfigured = true;
}

// Configure handler on import in React Native runtime without breaking Node tests
if (typeof navigator !== 'undefined' && navigator.product === 'ReactNative') {
  configureNotificationHandler();
}

export function getReminderCopy(
  mealType: ReminderMealType,
  locale: Locale
): { title: string; body: string } {
  const dict = locale === 'zh-TW' ? zhTW.notifications : en.notifications;
  switch (mealType) {
    case 'breakfast':
      return { title: dict.breakfastTitle, body: dict.breakfastBody };
    case 'lunch':
      return { title: dict.lunchTitle, body: dict.lunchBody };
    case 'dinner':
      return { title: dict.dinnerTitle, body: dict.dinnerBody };
  }
}

export async function requestNotificationPermissions(): Promise<boolean> {
  try {
    configureNotificationHandler();
    const existing = await getPermissionsAsync();
    if (existing.status === 'granted') {
      return true;
    }
    const requested = await requestPermissionsAsync();
    return requested.status === 'granted';
  } catch {
    return false;
  }
}

export async function cancelMealReminder(
  notificationId: string | null | undefined
): Promise<void> {
  if (!notificationId) {
    return;
  }
  try {
    await cancelScheduledNotificationAsync(notificationId);
  } catch {
    // Ignore missing/already-cancelled notification IDs
  }
}

export async function scheduleMealReminder(
  setting: ReminderSetting,
  locale: Locale
): Promise<string> {
  configureNotificationHandler();

  if (setting.notificationId) {
    await cancelMealReminder(setting.notificationId);
  }

  await ensureAndroidNotificationChannel();

  const { title, body } = getReminderCopy(setting.mealType, locale);

  const notificationId = await scheduleNotificationAsync({
    content: {
      title,
      body,
      sound: 'default',
      data: {
        mealType: setting.mealType,
      },
    },
    trigger: {
      type: SchedulableTriggerInputTypes.DAILY,
      hour: setting.hour,
      minute: setting.minute,
      ...(Platform.OS === 'android'
        ? { channelId: MEAL_REMINDER_CHANNEL_ID }
        : {}),
    },
  });

  return notificationId;
}

export async function rescheduleAllEnabledReminders(
  db: DbClient,
  locale: Locale
): Promise<ReminderSetting[]> {
  configureNotificationHandler();
  const reminders = await getAllReminders(db);
  const hasAnyEnabled = reminders.some((r) => r.enabled);
  const granted = hasAnyEnabled ? await requestNotificationPermissions() : false;

  try {
    await cancelAllScheduledNotificationsAsync();
  } catch {
    // Fall back to per-id cancel below if cancelAll is unavailable
    await Promise.all(reminders.map((r) => cancelMealReminder(r.notificationId)));
  }

  const updated: ReminderSetting[] = [];
  for (const reminder of reminders) {
    if (!reminder.enabled || !granted) {
      const cleared: ReminderSetting = {
        ...reminder,
        enabled: reminder.enabled && granted,
        notificationId: null,
      };
      await upsertReminder(db, cleared);
      updated.push(cleared);
      continue;
    }

    const newId = await scheduleMealReminder(
      { ...reminder, notificationId: null },
      locale
    );
    const saved: ReminderSetting = {
      ...reminder,
      enabled: true,
      notificationId: newId,
    };
    await upsertReminder(db, saved);
    updated.push(saved);
  }

  return updated;
}
