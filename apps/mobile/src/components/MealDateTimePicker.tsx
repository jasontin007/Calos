import React, { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING } from '../theme/tokens';
import {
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
 * Native date/time picker.
 * iOS: modal card — inline mini calendar for date, spinner wheel for time,
 * with explicit cancel/confirm (cancel leaves the value untouched).
 * Android: native dialog, whose OK/Cancel map to confirm/cancel.
 * Mount only while open so the draft resets from `value` each time.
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
            onConfirm(selected);
          } else {
            onCancel();
          }
        }}
      />
    );
  }

  return (
    <Modal transparent animationType="fade" onRequestClose={onCancel}>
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
            maximumDate={maximumDate}
            locale={pickerLocale(mode, locale)}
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
              onPress={() => onConfirm(draft)}
              accessibilityRole="button"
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
    padding: SPACING.lg,
  },
  card: {
    width: '100%',
    maxWidth: 380,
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
