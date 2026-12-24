import React, { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING } from '../theme/tokens';
import {
  buildCalendarMonth,
  calendarDraftToDate,
  canGoNextMonth,
  clampDraftToMaximum,
  dateToDateKey,
  formatMonthTitle,
  pickerLocale,
  shiftMonth,
  weekdayLabels,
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
 * Separate date and time pickers for meal detail.
 * Date: custom mini calendar in its own modal card (month arrows, future
 * days disabled), explicit cancel/confirm.
 * Time: native spinner wheel — iOS in a modal card with cancel/confirm,
 * Android native dialog. AM/PM (is24Hour=false, en-US locale) so the
 * wheel shows exactly two day periods.
 * Cancel/backdrop discard the draft; confirm writes it (clamped to
 * maximumDate). Mount only while open so the draft resets from `value`.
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
  const [draftDateKey, setDraftDateKey] = useState(() => dateToDateKey(value));
  const [viewMonth, setViewMonth] = useState(() => ({
    year: value.getFullYear(),
    monthIndex: value.getMonth(),
  }));

  if (mode === 'time' && Platform.OS === 'android') {
    return (
      <DateTimePicker
        value={value}
        mode="time"
        display="default"
        is24Hour={false}
        locale={pickerLocale('time', locale)}
        maximumDate={maximumDate}
        onChange={(event: DateTimePickerEvent, selected?: Date) => {
          if (event.type === 'set' && selected) {
            onConfirm(clampDraftToMaximum(selected, maximumDate));
          } else {
            onCancel();
          }
        }}
      />
    );
  }

  const cells =
    mode === 'date'
      ? buildCalendarMonth(viewMonth.year, viewMonth.monthIndex, draftDateKey)
      : [];
  const nextEnabled = canGoNextMonth(viewMonth.year, viewMonth.monthIndex);

  const confirm = () => {
    if (mode === 'date') {
      onConfirm(calendarDraftToDate(draftDateKey, value));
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

          {mode === 'date' ? (
            <View>
              <View style={styles.monthHeader}>
                <Text style={[styles.monthTitle, { color: colors.textPrimary }]}>
                  {formatMonthTitle(viewMonth.year, viewMonth.monthIndex, locale)}
                </Text>
                <View style={styles.monthArrows}>
                  <Pressable
                    onPress={() =>
                      setViewMonth((m) => shiftMonth(m.year, m.monthIndex, -1))
                    }
                    accessibilityRole="button"
                    accessibilityLabel="previous month"
                    hitSlop={8}
                    style={styles.arrowBtn}
                  >
                    <ChevronLeft size={20} color={colors.textSecondary} />
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      nextEnabled &&
                      setViewMonth((m) => shiftMonth(m.year, m.monthIndex, 1))
                    }
                    accessibilityRole="button"
                    accessibilityLabel="next month"
                    accessibilityState={{ disabled: !nextEnabled }}
                    hitSlop={8}
                    style={[styles.arrowBtn, { opacity: nextEnabled ? 1 : 0.3 }]}
                  >
                    <ChevronRight size={20} color={colors.textSecondary} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.weekRow}>
                {weekdayLabels(locale).map((label, i) => (
                  <Text
                    key={`${label}-${i}`}
                    style={[styles.weekLabel, { color: colors.textSecondary }]}
                  >
                    {label}
                  </Text>
                ))}
              </View>

              <View style={styles.grid}>
                {cells.map((cell, i) =>
                  cell === null ? (
                    <View key={`pad-${i}`} style={styles.cell} />
                  ) : (
                    <Pressable
                      key={cell.dateKey}
                      disabled={cell.disabled}
                      onPress={() => setDraftDateKey(cell.dateKey)}
                      accessibilityRole="button"
                      accessibilityState={{
                        selected: cell.isSelected,
                        disabled: cell.disabled,
                      }}
                      accessibilityLabel={cell.dateKey}
                      style={styles.cell}
                    >
                      <View
                        style={[
                          styles.dayCircle,
                          cell.isSelected && {
                            backgroundColor: colors.brandPrimary,
                          },
                          !cell.isSelected &&
                            cell.isToday && {
                              borderWidth: 1.5,
                              borderColor: colors.brandPrimary,
                            },
                        ]}
                      >
                        <Text
                          style={[
                            styles.dayText,
                            {
                              color: cell.isSelected
                                ? colors.textInverse
                                : colors.textPrimary,
                              opacity: cell.disabled ? 0.3 : 1,
                              fontWeight:
                                cell.isSelected || cell.isToday ? '700' : '400',
                            },
                          ]}
                        >
                          {cell.day}
                        </Text>
                      </View>
                    </Pressable>
                  ),
                )}
              </View>
            </View>
          ) : (
            <DateTimePicker
              value={draft}
              mode="time"
              display="spinner"
              is24Hour={false}
              locale={pickerLocale('time', locale)}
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
  monthHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  monthTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  monthArrows: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  arrowBtn: {
    padding: 4,
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  weekLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    width: `${100 / 7}%`,
    alignItems: 'center',
    paddingVertical: 3,
  },
  dayCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: {
    fontSize: 15,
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
