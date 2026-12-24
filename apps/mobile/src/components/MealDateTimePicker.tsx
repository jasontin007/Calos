import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING } from '../theme/tokens';
import {
  clampDraftToMaximum,
  dateFromTimeWheel,
  dayPeriodLabels,
  pickerLocale,
  timeWheelFromDate,
  wheelIndexFromOffset,
  wheelOffsetForIndex,
  type DayPeriod,
  type MealPickerMode,
  type TimeWheelValue,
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
 * Used on both platforms for a consistent feel.
 */
function TimeWheel({
  value,
  locale,
  onChange,
}: {
  value: TimeWheelValue;
  locale: string;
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
        colors={[colors.bgSurface, 'transparent']}
        style={[styles.wheelFade, styles.wheelFadeTop]}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['transparent', colors.bgSurface]}
        style={[styles.wheelFade, styles.wheelFadeBottom]}
      />
    </View>
  );
}

/**
 * Date/time picker.
 * Date: native — iOS modal inline mini calendar, Android native dialog.
 * Time: custom 上午/下午 wheel in a modal card on both platforms, with
 * explicit cancel/confirm (cancel leaves the value untouched; confirm
 * clamps to maximumDate so today cannot pick a future time).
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
  const [wheel, setWheel] = useState<TimeWheelValue>(() => timeWheelFromDate(value));

  if (Platform.OS === 'android' && mode === 'date') {
    return (
      <DateTimePicker
        value={value}
        mode="date"
        display="default"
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

  const confirm = () => {
    const selected =
      mode === 'time' ? dateFromTimeWheel(value, wheel) : draft;
    onConfirm(clampDraftToMaximum(selected, maximumDate));
  };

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
          {mode === 'time' ? (
            <TimeWheel value={wheel} locale={locale} onChange={setWheel} />
          ) : (
            <DateTimePicker
              value={draft}
              mode="date"
              display="inline"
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
          )}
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
              onPress={confirm}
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
