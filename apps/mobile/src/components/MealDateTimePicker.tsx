import React, { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING } from '../theme/tokens';
import {
  calendarDraftToDate,
  clampDraftToMaximum,
  dateToDateKey,
  pickerLocale,
  type MealPickerMode,
} from '../services/meal-datetime-picker';

export interface MealDateTimePickerProps {
  mode: MealPickerMode;
  /** Initial value when the picker opens. */
  value: Date;
  maximumDate?: Date;
  locale: string;
  title: string;
  confirmLabel: string;
  cancelLabel: string;
  /** Called with the confirmed value; never called on cancel. */
  onConfirm: (selected: Date) => void;
  onCancel: () => void;
}

/**
 * Separate native date and time pickers for meal detail.
 * Date: iOS native inline calendar (tapping the month/year header opens
 * the native year/month selector), Android native date dialog.
 * Time: native spinner wheel — iOS in a modal card with cancel/confirm,
 * Android native dialog. AM/PM (is24Hour=false, en-US locale) so the
 * wheel shows exactly two day periods.
 * iOS pickers sit in a centered fade-in modal card; cancel/backdrop
 * discard the draft, confirm writes it (clamped to maximumDate, today
 * for dates). Mount only while open so the draft resets from `value`.
 */
export function MealDateTimePicker({
  mode,
  value,
  maximumDate,
  locale,
  title,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: MealDateTimePickerProps) {
  const { colors, isDark } = useTheme();
  const [draft, setDraft] = useState<Date>(value);

  if (Platform.OS === 'android') {
    return (
      <DateTimePicker
        value={value}
        mode={mode}
        display="default"
        is24Hour={false}
        locale={pickerLocale(mode, locale)}
        maximumDate={maximumDate}
        onChange={(event: DateTimePickerEvent, selected?: Date) => {
          if (event.type === 'set' && selected) {
            onConfirm(
              mode === 'date'
                ? calendarDraftToDate(dateToDateKey(selected), value)
                : clampDraftToMaximum(selected, maximumDate),
            );
          } else {
            onCancel();
          }
        }}
      />
    );
  }

  const confirm = () => {
    if (mode === 'date') {
      // Keep the meal's time of day; only the calendar day changes.
      onConfirm(calendarDraftToDate(dateToDateKey(draft), value));
    } else {
      onConfirm(clampDraftToMaximum(draft, maximumDate));
    }
  };

  return (
    <Modal
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <Pressable style={styles.backdrop} onPress={onCancel}>
        <Pressable
          style={[
            styles.card,
            { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle },
          ]}
          onPress={() => {}}
        >
          <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>

          <DateTimePicker
            value={draft}
            mode={mode}
            display={mode === 'date' ? 'inline' : 'spinner'}
            is24Hour={false}
            locale={pickerLocale(mode, locale)}
            maximumDate={maximumDate}
            themeVariant={isDark ? 'dark' : 'light'}
            accentColor={colors.brandPrimary}
            onChange={(_event: DateTimePickerEvent, selected?: Date) => {
              if (selected) {
                setDraft(selected);
              }
            }}
            style={styles.picker}
          />

          <View style={styles.actions}>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              accessibilityLabel={cancelLabel}
              style={({ pressed }) => [
                styles.actionBtn,
                { backgroundColor: colors.bgSubtle, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={[styles.actionText, { color: colors.textSecondary }]}>
                {cancelLabel}
              </Text>
            </Pressable>
            <Pressable
              onPress={confirm}
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
              style={({ pressed }) => [
                styles.actionBtn,
                { backgroundColor: colors.brandPrimary, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Text style={[styles.actionText, { color: colors.textInverse }]}>
                {confirmLabel}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xl,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    alignSelf: 'center',
    borderRadius: RADII.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  picker: {
    alignSelf: 'center',
    width: '100%',
  },
  actions: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  actionBtn: {
    flex: 1,
    borderRadius: RADII.lg,
    paddingVertical: 12,
    alignItems: 'center',
  },
  actionText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
