import React, { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, {
  type DateTimePickerChangeEvent,
} from '@react-native-community/datetimepicker';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING } from '../theme/tokens';
import {
  calendarDraftToDate,
  clampDraftToMaximum,
  dateToDateKey,
  dateToTimeHHmm,
  pickerLocale,
  pickerValueFromState,
  type MealPickerMode,
} from '../services/meal-datetime-picker';
import { LiquidGlassSurface } from './LiquidGlassSurface';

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
 * Native date and time pickers for meal review and meal detail:
 * - iOS: Apple native inline calendar (tapping the month/year header opens
 *   the native year/month selector) and native AM/PM spinner wheel wrapped
 *   in a Liquid Glass centered fade-in card.
 * - Android: native date/time dialog.
 * - Web: native browser date/time input inside the same centered card so
 *   Expo Web previews work cleanly without console warnings.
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
        onValueChange={(_event: DateTimePickerChangeEvent, selected: Date) => {
          onConfirm(
            mode === 'date'
              ? calendarDraftToDate(dateToDateKey(selected), value)
              : clampDraftToMaximum(selected, maximumDate),
          );
        }}
        onDismiss={onCancel}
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

  const renderWebInput = () => {
    const inputValue =
      mode === 'date' ? dateToDateKey(draft) : dateToTimeHHmm(draft);
    const maxValue = maximumDate
      ? mode === 'date'
        ? dateToDateKey(maximumDate)
        : dateToTimeHHmm(maximumDate)
      : undefined;

    const webStyle: Record<string, string | number> = {
      width: '100%',
      boxSizing: 'border-box',
      borderRadius: 12,
      border: `1px solid ${colors.borderSubtle}`,
      backgroundColor: colors.bgSubtle,
      color: colors.textPrimary,
      colorScheme: isDark ? 'dark' : 'light',
      fontSize: 16,
      fontWeight: 600,
      padding: '12px 14px',
      fontVariantNumeric: 'tabular-nums',
      outline: 'none',
    };

    return React.createElement('input', {
      type: mode,
      value: inputValue,
      max: maxValue,
      'aria-label': title,
      style: webStyle,
      onChange: (event: { target?: { value?: string } }) => {
        const raw = event.target?.value?.trim() ?? '';
        if (!raw) {
          return;
        }
        if (mode === 'date') {
          setDraft(pickerValueFromState({ dateKey: raw, timeText: dateToTimeHHmm(draft) }, value));
        } else {
          setDraft(pickerValueFromState({ dateKey: dateToDateKey(draft), timeText: raw }, value));
        }
      },
    });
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
        <Pressable style={styles.cardWrap} onPress={() => {}}>
          <LiquidGlassSurface
            radius={RADII.xl}
            blurIntensity={64}
            fallbackBg={colors.bgSurface}
            fallbackBorder={colors.glassBorder}
            contentStyle={styles.card}
          >
            <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>

            {Platform.OS === 'web' ? (
              <View style={styles.webInputWrap}>{renderWebInput()}</View>
            ) : (
              <DateTimePicker
                value={draft}
                mode={mode}
                display={mode === 'date' ? 'inline' : 'spinner'}
                is24Hour={false}
                locale={pickerLocale(mode, locale)}
                maximumDate={maximumDate}
                themeVariant={isDark ? 'dark' : 'light'}
                accentColor={colors.brandPrimary}
                onValueChange={(_event: DateTimePickerChangeEvent, selected: Date) => {
                  if (selected) {
                    setDraft(selected);
                  }
                }}
                style={styles.picker}
              />
            )}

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
                  { backgroundColor: colors.ctaBg, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={[styles.actionText, { color: colors.ctaInk }]}>
                  {confirmLabel}
                </Text>
              </Pressable>
            </View>
          </LiquidGlassSurface>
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
  cardWrap: {
    width: '100%',
    maxWidth: 360,
    alignSelf: 'center',
  },
  card: {
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  webInputWrap: {
    paddingVertical: SPACING.xs,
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
