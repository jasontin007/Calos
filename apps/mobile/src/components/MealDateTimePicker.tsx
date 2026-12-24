import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING } from '../theme/tokens';
import {
  buildCalendarMonth,
  canGoNextMonth,
  dateFromTimeWheel,
  dateToDateKey,
  dateToTimeHHmm,
  dayPeriodLabels,
  formatMonthTitle,
  formatTime12Hour,
  sheetDraftChanged,
  sheetDraftToDate,
  shiftMonth,
  timeWheelFromDate,
  weekdayLabels,
  wheelIndexFromOffset,
  wheelOffsetForIndex,
  type DayPeriod,
  type TimeWheelValue,
} from '../services/meal-datetime-picker';

export interface MealDateTimePickerProps {
  /** Initial value when the sheet opens. */
  value: Date;
  locale: string;
  title: string;
  timeLabel: string;
  saveLabel: string;
  /** Called with the confirmed value; never called on cancel. */
  onConfirm: (selected: Date) => void;
  onCancel: () => void;
}

const WHEEL_ITEM_HEIGHT = 40;
const WHEEL_VISIBLE_ROWS = 5;
const WHEEL_HEIGHT = WHEEL_ITEM_HEIGHT * WHEEL_VISIBLE_ROWS;
const WHEEL_PAD = WHEEL_ITEM_HEIGHT * Math.floor(WHEEL_VISIBLE_ROWS / 2);

interface WheelColumnProps {
  labels: string[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  flex: number;
  accessibilityLabel: string;
}

/**
 * One iOS-spinner-style wheel column: snap scrolling, the centred row is
 * the draft value and updates live while scrolling.
 */
function WheelColumn({
  labels,
  selectedIndex,
  onSelect,
  flex,
  accessibilityLabel,
}: WheelColumnProps) {
  const { colors } = useTheme();
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const initialIndex = useRef(selectedIndex).current;

  useEffect(() => {
    scrollRef.current?.scrollTo({
      y: wheelOffsetForIndex(initialIndex, WHEEL_ITEM_HEIGHT),
      animated: false,
    });
  }, [initialIndex]);

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = wheelIndexFromOffset(
      event.nativeEvent.contentOffset.y,
      WHEEL_ITEM_HEIGHT,
      labels.length,
    );
    if (index !== selectedIndex) {
      onSelect(index);
    }
  };

  return (
    <ScrollView
      ref={scrollRef}
      style={{ flex, height: WHEEL_HEIGHT }}
      contentContainerStyle={{ paddingVertical: WHEEL_PAD }}
      contentOffset={{ x: 0, y: wheelOffsetForIndex(initialIndex, WHEEL_ITEM_HEIGHT) }}
      showsVerticalScrollIndicator={false}
      snapToInterval={WHEEL_ITEM_HEIGHT}
      snapToAlignment="start"
      decelerationRate="fast"
      scrollEventThrottle={16}
      onScroll={handleScroll}
      accessibilityLabel={accessibilityLabel}
    >
      {labels.map((label, index) => {
        const distance = Math.abs(index - selectedIndex);
        const selected = distance === 0;
        return (
          <Pressable
            key={`${label}-${index}`}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() =>
              scrollRef.current?.scrollTo({
                y: wheelOffsetForIndex(index, WHEEL_ITEM_HEIGHT),
                animated: true,
              })
            }
            style={styles.wheelItem}
          >
            <Text
              style={[
                styles.wheelText,
                {
                  color: colors.textPrimary,
                  opacity: selected ? 1 : distance === 1 ? 0.55 : 0.28,
                  fontWeight: selected ? '700' : '400',
                  fontSize: selected ? 21 : 19,
                },
              ]}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/**
 * Custom three-column time wheel （上午/下午 · 1–12 時 · 00–59 分）.
 * The native iOS spinner cannot show exactly 上午/下午： zh locales split
 * the day into several periods （凌晨/清晨/中午/晚上） and en-US shows
 * AM/PM, so the wheel is built here to look native with Chinese labels.
 */
function TimeWheel({
  value,
  locale,
  fadeColor,
  onChange,
}: {
  value: TimeWheelValue;
  locale: string;
  fadeColor: string;
  onChange: (next: TimeWheelValue) => void;
}) {
  const { colors } = useTheme();
  const periodLabels = dayPeriodLabels(locale);
  const hourLabels = Array.from({ length: 12 }, (_, i) => String(i + 1));
  const minuteLabels = Array.from({ length: 60 }, (_, i) =>
    String(i).padStart(2, '0'),
  );

  return (
    <View style={styles.wheelWrap}>
      <View
        pointerEvents="none"
        style={[
          styles.wheelSelectionBand,
          {
            backgroundColor: colors.brandPrimarySoft,
            borderColor: colors.borderSubtle,
          },
        ]}
      />
      <View style={styles.wheelColumns}>
        <WheelColumn
          labels={periodLabels}
          selectedIndex={value.period === 'pm' ? 1 : 0}
          onSelect={(index) =>
            onChange({ ...value, period: (index === 1 ? 'pm' : 'am') as DayPeriod })
          }
          flex={1.2}
          accessibilityLabel={periodLabels.join('/')}
        />
        <WheelColumn
          labels={hourLabels}
          selectedIndex={value.hour12 - 1}
          onSelect={(index) => onChange({ ...value, hour12: index + 1 })}
          flex={1}
          accessibilityLabel="hour"
        />
        <WheelColumn
          labels={minuteLabels}
          selectedIndex={value.minute}
          onSelect={(index) => onChange({ ...value, minute: index })}
          flex={1}
          accessibilityLabel="minute"
        />
      </View>
      <LinearGradient
        pointerEvents="none"
        colors={[fadeColor, 'transparent']}
        style={[styles.wheelFade, styles.wheelFadeTop]}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['transparent', fadeColor]}
        style={[styles.wheelFade, styles.wheelFadeBottom]}
      />
    </View>
  );
}

/**
 * Meal date/time bottom sheet (bookkeeping-app style): mini calendar with
 * month arrows, a time row with a capsule, and tapping the capsule floats
 * the time wheel over the calendar. Draft only — the header button is X
 * (cancel) until something changes, then it becomes Save; backdrop/X
 * discard, Save confirms (clamped so today cannot be in the future).
 * Mount only while open so the draft resets from `value` each time.
 */
export function MealDateTimePicker({
  value,
  locale,
  title,
  timeLabel,
  saveLabel,
  onConfirm,
  onCancel,
}: MealDateTimePickerProps) {
  const { colors } = useTheme();
  const [draftDateKey, setDraftDateKey] = useState(() => dateToDateKey(value));
  const [wheel, setWheel] = useState<TimeWheelValue>(() => timeWheelFromDate(value));
  const [viewMonth, setViewMonth] = useState(() => ({
    year: value.getFullYear(),
    monthIndex: value.getMonth(),
  }));
  const [wheelOpen, setWheelOpen] = useState(false);

  const changed = sheetDraftChanged(value, draftDateKey, wheel);
  const cells = buildCalendarMonth(
    viewMonth.year,
    viewMonth.monthIndex,
    draftDateKey,
  );
  const nextEnabled = canGoNextMonth(viewMonth.year, viewMonth.monthIndex);
  const capsuleText = formatTime12Hour(
    dateToTimeHHmm(dateFromTimeWheel(value, wheel)),
    locale,
  );

  const save = () => onConfirm(sheetDraftToDate(draftDateKey, wheel));

  return (
    <Modal transparent animationType="slide" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel}>
        <Pressable
          style={[
            styles.sheet,
            { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle },
          ]}
          onPress={() => setWheelOpen(false)}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
            {changed ? (
              <Pressable
                onPress={save}
                accessibilityRole="button"
                accessibilityLabel={saveLabel}
                style={({ pressed }) => [
                  styles.saveBtn,
                  { backgroundColor: colors.brandPrimary, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={[styles.saveText, { color: colors.textInverse }]}>
                  {saveLabel}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={onCancel}
                accessibilityRole="button"
                accessibilityLabel="close"
                hitSlop={8}
                style={({ pressed }) => [
                  styles.closeBtn,
                  { backgroundColor: colors.bgSubtle, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <X size={16} color={colors.textSecondary} />
              </Pressable>
            )}
          </View>

          <View style={styles.calendarWrap}>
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
                    onPress={() => { setDraftDateKey(cell.dateKey); setWheelOpen(false); }}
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
                        cell.isSelected && { backgroundColor: colors.brandPrimary },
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
                            fontWeight: cell.isSelected || cell.isToday ? '700' : '400',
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

            {wheelOpen && (
              <Pressable
                style={[
                  styles.wheelOverlay,
                  {
                    backgroundColor: colors.glassSurfaceStrong,
                    borderColor: colors.glassBorder,
                    shadowColor: colors.glassShadow,
                  },
                ]}
                onPress={() => {}}
              >
                <TimeWheel
                  value={wheel}
                  locale={locale}
                  fadeColor={colors.bgSurface}
                  onChange={setWheel}
                />
              </Pressable>
            )}
          </View>

          <View style={[styles.timeRow, { borderTopColor: colors.borderSubtle }]}>
            <Text style={[styles.timeLabel, { color: colors.textPrimary }]}>
              {timeLabel}
            </Text>
            <Pressable
              onPress={() => setWheelOpen((open) => !open)}
              accessibilityRole="button"
              accessibilityLabel={`${timeLabel} ${capsuleText}`}
              accessibilityState={{ expanded: wheelOpen }}
              style={({ pressed }) => [
                styles.capsule,
                {
                  backgroundColor: wheelOpen
                    ? colors.brandPrimarySoft
                    : colors.bgSubtle,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[styles.capsuleText, { color: colors.textPrimary }]}>
                {capsuleText}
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
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.xxl,
    gap: SPACING.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 36,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  saveBtn: {
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  saveText: {
    fontSize: 15,
    fontWeight: '700',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarWrap: {
    position: 'relative',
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
  wheelOverlay: {
    position: 'absolute',
    left: SPACING.lg,
    right: SPACING.lg,
    top: '18%',
    borderRadius: RADII.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 1,
    shadowRadius: 24,
    elevation: 12,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: SPACING.md,
  },
  timeLabel: {
    fontSize: 16,
    fontWeight: '600',
  },
  capsule: {
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  capsuleText: {
    fontSize: 15,
    fontWeight: '700',
  },
  wheelWrap: {
    height: WHEEL_HEIGHT,
    overflow: 'hidden',
  },
  wheelColumns: {
    flexDirection: 'row',
    height: WHEEL_HEIGHT,
  },
  wheelSelectionBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: WHEEL_PAD,
    height: WHEEL_ITEM_HEIGHT,
    borderRadius: RADII.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  wheelItem: {
    height: WHEEL_ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wheelText: {
    textAlign: 'center',
  },
  wheelFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: WHEEL_PAD,
  },
  wheelFadeTop: {
    top: 0,
  },
  wheelFadeBottom: {
    bottom: 0,
  },
});
