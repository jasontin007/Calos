import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { isCompliantDay, type DailyCalorieSummary } from '@calos/shared';
import { hapticSelection } from '../services/haptics';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY, tabularNums } from '../theme/tokens';
import { GlassCard } from './GlassCard';

export interface CalendarHeatmapProps {
  year: number;
  month: number; // 1-12
  dailySummaries: ReadonlyArray<DailyCalorieSummary>;
  targetCalories: number;
  selectedDateKey: string;
  todayDateKey: string;
  onChangeMonth: (year: number, month: number) => void;
  onSelectDateKey: (dateKey: string) => void;
  onViewInToday?: (dateKey: string) => void;
}

const WEEKDAYS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const WEEKDAYS_ZH = ['一', '二', '三', '四', '五', '六', '日'] as const;

type DayStatus = 'on_target' | 'over' | 'under_or_empty';

function getDayStatus(
  summary: DailyCalorieSummary | undefined,
  targetCalories: number
): DayStatus {
  if (!summary || summary.mealCount < 1 || targetCalories <= 0) {
    return 'under_or_empty';
  }
  if (isCompliantDay(summary, targetCalories)) {
    return 'on_target';
  }
  if (summary.totalCalories > targetCalories * 1.1) {
    return 'over';
  }
  return 'under_or_empty';
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function CalendarHeatmap({
  year,
  month,
  dailySummaries,
  targetCalories,
  selectedDateKey,
  todayDateKey,
  onChangeMonth,
  onSelectDateKey,
  onViewInToday,
}: CalendarHeatmapProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();

  const isZh = i18n.language === 'zh-TW';
  const weekdays = isZh ? WEEKDAYS_ZH : WEEKDAYS_EN;

  const summaryMap = useMemo(() => {
    const map = new Map<string, DailyCalorieSummary>();
    for (const row of dailySummaries) {
      map.set(row.dateKey, row);
    }
    return map;
  }, [dailySummaries]);

  const calendarCells = useMemo(() => {
    const firstDayOffset =
      (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    const cells: Array<{
      key: string;
      day: number | null;
      dateKey: string | null;
    }> = [];

    for (let i = 0; i < firstDayOffset; i += 1) {
      cells.push({ key: `pad-start-${i}`, day: null, dateKey: null });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateKey = `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
      cells.push({ key: dateKey, day, dateKey });
    }
    while (cells.length % 7 !== 0) {
      cells.push({
        key: `pad-end-${cells.length}`,
        day: null,
        dateKey: null,
      });
    }

    return cells;
  }, [year, month]);

  const weeks = useMemo(() => {
    const rows: typeof calendarCells[] = [];
    for (let i = 0; i < calendarCells.length; i += 7) {
      rows.push(calendarCells.slice(i, i + 7));
    }
    return rows;
  }, [calendarCells]);

  const monthLabel = useMemo(() => {
    if (isZh) {
      return `${year} 年 ${month} 月`;
    }
    const d = new Date(Date.UTC(year, month - 1, 1));
    return d.toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }, [isZh, year, month]);

  const handlePrevMonth = () => {
    hapticSelection();
    if (month === 1) {
      onChangeMonth(year - 1, 12);
    } else {
      onChangeMonth(year, month - 1);
    }
  };

  const handleNextMonth = () => {
    hapticSelection();
    if (month === 12) {
      onChangeMonth(year + 1, 1);
    } else {
      onChangeMonth(year, month + 1);
    }
  };

  const selectedSummary = summaryMap.get(selectedDateKey);

  return (
    <GlassCard variant="solid" radius={20} contentStyle={styles.card}>
      <View style={styles.headerRow}>
        <Text style={[TYPOGRAPHY.sectionTitle, { color: colors.textPrimary }]}>
          {t('trends.calendarTitle')}
        </Text>
        <View style={styles.monthControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            onPress={handlePrevMonth}
            hitSlop={6}
            style={({ pressed }) => [
              styles.navBtn,
              { transform: [{ scale: pressed ? 0.92 : 1 }] },
            ]}
          >
            <ChevronLeft size={16} color={colors.textSecondary} />
          </Pressable>
          <Text
            style={[
              styles.monthLabel,
              tabularNums(),
              { color: colors.textPrimary },
            ]}
          >
            {monthLabel}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            onPress={handleNextMonth}
            hitSlop={6}
            style={({ pressed }) => [
              styles.navBtn,
              { transform: [{ scale: pressed ? 0.92 : 1 }] },
            ]}
          >
            <ChevronRight size={16} color={colors.textSecondary} />
          </Pressable>
        </View>
      </View>

      <View style={styles.weekdayRow}>
        {weekdays.map((wd) => (
          <View key={wd} style={styles.weekdayCell}>
            <Text style={[styles.weekdayText, { color: colors.textSecondary }]}>
              {wd}
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.grid}>
        {weeks.map((week, weekIdx) => (
          <View key={`w-${weekIdx}`} style={styles.weekRow}>
            {week.map((cell) => {
              if (!cell.day || !cell.dateKey) {
                return <View key={cell.key} style={styles.dayCellSpacer} />;
              }

              const dateKey = cell.dateKey;
              const summary = summaryMap.get(dateKey);
              const status = getDayStatus(summary, targetCalories);
              const isSelected = dateKey === selectedDateKey;
              const isToday = dateKey === todayDateKey;

              const cellBg =
                status === 'on_target'
                  ? colors.brandPrimarySoft
                  : status === 'over'
                    ? colors.statusOverSoft
                    : colors.bgSubtle;
              const cellTextColor =
                status === 'on_target'
                  ? colors.brandPrimary
                  : status === 'over'
                    ? colors.statusOver
                    : colors.textSecondary;

              return (
                <Pressable
                  key={cell.key}
                  accessibilityRole="button"
                  accessibilityLabel={dateKey}
                  onPress={() => {
                    hapticSelection();
                    onSelectDateKey(dateKey);
                  }}
                  style={({ pressed }) => [
                    styles.dayButton,
                    { backgroundColor: cellBg },
                    isSelected && {
                      borderColor: colors.textPrimary,
                      borderWidth: 2,
                    },
                    !isSelected &&
                      isToday && {
                        borderColor: colors.brandPrimary,
                        borderWidth: 1,
                      },
                    { transform: [{ scale: pressed ? 0.92 : 1 }] },
                  ]}
                >
                  <Text
                    style={[
                      styles.dayNumber,
                      tabularNums(),
                      {
                        color: cellTextColor,
                        fontWeight:
                          status === 'on_target' ||
                          status === 'over' ||
                          isSelected ||
                          isToday
                            ? '600'
                            : '500',
                      },
                    ]}
                  >
                    {cell.day}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <View
        style={[
          styles.selectedBar,
          { borderTopColor: colors.borderSubtle },
        ]}
      >
        <Text
          style={[
            styles.selectedStatsText,
            tabularNums(),
            { color: colors.textSecondary },
          ]}
          numberOfLines={1}
        >
          {selectedDateKey} ·{' '}
          {selectedSummary
            ? `${Math.round(selectedSummary.totalCalories).toLocaleString()} ${t('common.kcal')}`
            : t('trends.unlogged')}
        </Text>
        {onViewInToday && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              hapticSelection();
              onViewInToday(selectedDateKey);
            }}
            style={({ pressed }) => [
              styles.viewTodayBtn,
              {
                backgroundColor: colors.bgSubtle,
                opacity: pressed ? 0.8 : 1,
                transform: [{ scale: pressed ? 0.95 : 1 }],
              },
            ]}
          >
            <Text style={[styles.viewTodayText, { color: colors.textPrimary }]}>
              {t('trends.viewInToday')}
            </Text>
          </Pressable>
        )}
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  monthControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  navBtn: {
    width: 28,
    height: 28,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabel: {
    fontSize: 13.5,
    fontWeight: '600',
    minWidth: 88,
    textAlign: 'center',
  },
  weekdayRow: {
    flexDirection: 'row',
    gap: 5,
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  grid: {
    gap: 5,
  },
  weekRow: {
    flexDirection: 'row',
    gap: 5,
  },
  dayCellSpacer: {
    flex: 1,
    minHeight: 38,
  },
  dayButton: {
    flex: 1,
    minHeight: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  dayNumber: {
    fontSize: 12.5,
  },
  selectedBar: {
    marginTop: 2,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  selectedStatsText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '500',
    minWidth: 0,
  },
  viewTodayBtn: {
    borderRadius: RADII.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
    flexShrink: 0,
  },
  viewTodayText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
});
