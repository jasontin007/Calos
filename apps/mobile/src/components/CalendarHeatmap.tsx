import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { isCompliantDay, type DailyCalorieSummary } from '@calos/shared';
import { hapticSelection } from '../services/haptics';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING, tabularNums } from '../theme/tokens';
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

const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'] as const;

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
    const firstDayWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    const cells: Array<{
      key: string;
      day: number | null;
      dateKey: string | null;
    }> = [];

    for (let i = 0; i < firstDayWeekday; i += 1) {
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
    <GlassCard radius={RADII.xxl} contentStyle={styles.card}>
      <View style={styles.headerRow}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          {t('trends.calendarTitle')}
        </Text>
        <View style={styles.monthControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            onPress={handlePrevMonth}
            style={({ pressed }) => [
              styles.navBtn,
              {
                backgroundColor: colors.glassInner,
                borderColor: colors.glassBorder,
                transform: [{ scale: pressed ? 0.92 : 1 }],
              },
            ]}
          >
            <ChevronLeft size={18} color={colors.textPrimary} />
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
            style={({ pressed }) => [
              styles.navBtn,
              {
                backgroundColor: colors.glassInner,
                borderColor: colors.glassBorder,
                transform: [{ scale: pressed ? 0.92 : 1 }],
              },
            ]}
          >
            <ChevronRight size={18} color={colors.textPrimary} />
          </Pressable>
        </View>
      </View>

      <View style={styles.weekdayRow}>
        {weekdays.map((wd) => (
          <View key={wd} style={styles.dayCell}>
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
                return <View key={cell.key} style={styles.dayCell} />;
              }

              const dateKey = cell.dateKey;
              const summary = summaryMap.get(dateKey);
              const status = getDayStatus(summary, targetCalories);
              const isSelected = dateKey === selectedDateKey;
              const isToday = dateKey === todayDateKey;

              const dotColor =
                status === 'on_target'
                  ? colors.brandPrimary
                  : status === 'over'
                    ? colors.statusOver
                    : colors.borderSubtle;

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
                    styles.dayCell,
                    styles.dayButton,
                    isSelected && {
                      backgroundColor: colors.glassSurfaceStrong,
                      borderColor: colors.brandPrimary,
                      borderWidth: 1.5,
                    },
                    !isSelected &&
                      isToday && {
                        borderColor: colors.brandSecondary,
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
                        color: isSelected
                          ? colors.brandPrimary
                          : colors.textPrimary,
                        fontWeight: isSelected || isToday ? '700' : '500',
                      },
                    ]}
                  >
                    {cell.day}
                  </Text>
                  <View style={[styles.dot, { backgroundColor: dotColor }]} />
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <View
        style={[
          styles.selectedBar,
          { backgroundColor: colors.glassInner, borderColor: colors.glassBorder },
        ]}
      >
        <View style={styles.selectedInfo}>
          <Text
            style={[
              styles.selectedDateText,
              tabularNums(),
              { color: colors.textPrimary },
            ]}
          >
            {selectedDateKey}
          </Text>
          <Text
            style={[
              styles.selectedStatsText,
              tabularNums(),
              { color: colors.textSecondary },
            ]}
          >
            {selectedSummary
              ? `${Math.round(selectedSummary.totalCalories)} / ${targetCalories} ${t('common.kcal')} · ${t('today.mealsCount', { count: selectedSummary.mealCount })}`
              : `0 / ${targetCalories} ${t('common.kcal')}`}
          </Text>
        </View>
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
                backgroundColor: colors.brandPrimarySoft,
                borderColor: colors.brandPrimary,
                opacity: pressed ? 0.8 : 1,
                transform: [{ scale: pressed ? 0.95 : 1 }],
              },
            ]}
          >
            <Text style={[styles.viewTodayText, { color: colors.brandPrimary }]}>
              {t('trends.viewInToday')}
            </Text>
          </Pressable>
        )}
      </View>

      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View
            style={[styles.legendDot, { backgroundColor: colors.brandPrimary }]}
          />
          <Text style={[styles.legendText, { color: colors.textSecondary }]}>
            {t('trends.legendOnTarget')}
          </Text>
        </View>
        <View style={styles.legendItem}>
          <View
            style={[styles.legendDot, { backgroundColor: colors.statusOver }]}
          />
          <Text style={[styles.legendText, { color: colors.textSecondary }]}>
            {t('trends.legendOver')}
          </Text>
        </View>
        <View style={styles.legendItem}>
          <View
            style={[styles.legendDot, { backgroundColor: colors.borderSubtle }]}
          />
          <Text style={[styles.legendText, { color: colors.textSecondary }]}>
            {t('trends.legendEmpty')}
          </Text>
        </View>
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    flexShrink: 1,
  },
  monthControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  navBtn: {
    width: 30,
    height: 30,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabel: {
    fontSize: 13,
    fontWeight: '600',
    minWidth: 100,
    textAlign: 'center',
  },
  weekdayRow: {
    flexDirection: 'row',
  },
  grid: {
    gap: 4,
  },
  weekRow: {
    flexDirection: 'row',
  },
  dayCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
  },
  dayButton: {
    borderRadius: RADII.md,
    paddingVertical: 4,
    gap: 3,
  },
  weekdayText: {
    fontSize: 11,
    fontWeight: '600',
  },
  dayNumber: {
    fontSize: 13,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  selectedBar: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  selectedInfo: {
    flexShrink: 1,
    gap: 2,
  },
  selectedDateText: {
    fontSize: 13,
    fontWeight: '700',
  },
  selectedStatsText: {
    fontSize: 12,
    fontWeight: '500',
  },
  viewTodayBtn: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 1,
    flexShrink: 0,
  },
  viewTodayText: {
    fontSize: 12,
    fontWeight: '600',
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: SPACING.lg,
    flexWrap: 'wrap',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '500',
  },
});
