import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  calculateStreak,
  isCompliantDay,
  kgToLb,
  lbToKg,
  round1,
  type WeightLog,
} from '@calos/shared';
import { Flame, Plus, X } from 'lucide-react-native';
import { AmbientGlassBackdrop } from '../../components/AmbientGlassBackdrop';
import { BentoEntrance } from '../../components/BentoEntrance';
import { CalendarHeatmap } from '../../components/CalendarHeatmap';
import { GlassCard } from '../../components/GlassCard';
import { TrendChart, type TrendRangeDays } from '../../components/TrendChart';
import { WeightChart } from '../../components/WeightChart';
import {
  getDailySummaries,
  type DailyNutritionSummary,
} from '../../db/repositories/mealsRepo';
import {
  getWeightLogs,
  upsertWeightLog,
} from '../../db/repositories/weightRepo';
import {
  hapticMedium,
  hapticSelection,
  hapticSuccess,
} from '../../services/haptics';
import { getLocalDateKey, useAppStore } from '../../store/useAppStore';
import { useToastStore } from '../../store/useToastStore';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY, tabularNums } from '../../theme/tokens';

export default function TrendsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();

  const db = useAppStore((s) => s.db);
  const profile = useAppStore((s) => s.profile);
  const setSelectedDateKey = useAppStore((s) => s.setSelectedDateKey);
  const dataVersion = useAppStore((s) => s.dataVersion);
  const bumpDataVersion = useAppStore((s) => s.bumpDataVersion);
  const showToast = useToastStore((s) => s.showToast);

  const [todayDateKey, setTodayDateKey] = useState(() => getLocalDateKey());
  const [inspectedDateKey, setInspectedDateKey] = useState(() =>
    getLocalDateKey()
  );
  const prevUnitRef = useRef(profile?.unitSystem);
  const [calendarYear, setCalendarYear] = useState(() =>
    Number(getLocalDateKey().slice(0, 4))
  );
  const [calendarMonth, setCalendarMonth] = useState(() =>
    Number(getLocalDateKey().slice(5, 7))
  );
  const [rangeDays, setRangeDays] = useState<TrendRangeDays>(7);

  const [dailySummaries, setDailySummaries] = useState<DailyNutritionSummary[]>(
    []
  );
  const [weightLogs, setWeightLogs] = useState<WeightLog[]>([]);
  const [weightInput, setWeightInput] = useState('');
  const [weightNote, setWeightNote] = useState('');
  const [showWeightEditor, setShowWeightEditor] = useState(false);
  const [isSavingWeight, setIsSavingWeight] = useState(false);
  const [weightFeedback, setWeightFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!db) {
      return;
    }
    const [summaries, weights] = await Promise.all([
      getDailySummaries(db),
      getWeightLogs(db, 90),
    ]);
    setDailySummaries(summaries);
    setWeightLogs(weights);
  }, [db]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  useFocusEffect(
    useCallback(() => {
      const currentToday = getLocalDateKey();
      setTodayDateKey(currentToday);
      void loadData();
    }, [loadData])
  );

  // Pre-fill today's weight if already logged and keep input synced on unitSystem changes
  useEffect(() => {
    if (!profile) {
      return;
    }
    const unitChanged =
      prevUnitRef.current !== undefined &&
      prevUnitRef.current !== profile.unitSystem;
    prevUnitRef.current = profile.unitSystem;

    const todayWeight = weightLogs.find((w) => w.dateKey === todayDateKey);
    if (unitChanged) {
      const latestWeightKg =
        todayWeight?.weightKg ?? weightLogs[0]?.weightKg ?? profile.weightKg;
      const displayVal =
        profile.unitSystem === 'imperial'
          ? round1(kgToLb(latestWeightKg))
          : round1(latestWeightKg);
      setWeightInput(String(displayVal));
      if (todayWeight?.note) {
        setWeightNote(todayWeight.note);
      }
      return;
    }

    if (todayWeight && weightInput.trim().length === 0) {
      const displayVal =
        profile.unitSystem === 'imperial'
          ? round1(kgToLb(todayWeight.weightKg))
          : round1(todayWeight.weightKg);
      setWeightInput(String(displayVal));
      if (todayWeight.note) {
        setWeightNote(todayWeight.note);
      }
    }
    // Intentionally omit weightInput so typing isn't overwritten
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weightLogs, todayDateKey, profile?.unitSystem, profile?.weightKg]);

  const streak = useMemo(() => {
    return calculateStreak({
      dailySummaries,
      targetCalories: profile?.targetCalories ?? 2000,
      todayDateKey,
    });
  }, [dailySummaries, profile?.targetCalories, todayDateKey]);

  const rangeKpi = useMemo(() => {
    const target = profile?.targetCalories ?? 2000;
    const summaryMap = new Map(dailySummaries.map((s) => [s.dateKey, s]));
    const [y, m, d] = todayDateKey.split('-').map(Number);
    const endUtc = Date.UTC(y, m - 1, d);
    let loggedDays = 0;
    let totalKcal = 0;
    let compliantDays = 0;
    let prevLoggedDays = 0;
    let prevTotalKcal = 0;
    let sugarDays = 0;
    let sugarTotal = 0;
    let sodiumDays = 0;
    let sodiumTotal = 0;

    for (let offset = -(rangeDays - 1); offset <= 0; offset += 1) {
      const dt = new Date(endUtc + offset * 86_400_000);
      const dk = `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(
        dt.getUTCMonth() + 1
      ).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      const row = summaryMap.get(dk);
      if (row && row.mealCount > 0) {
        loggedDays += 1;
        totalKcal += row.totalCalories;
        if (isCompliantDay(row, target)) {
          compliantDays += 1;
        }
        // Only days with label data count toward sugar/sodium averages;
        // unknown days are excluded, never averaged in as 0.
        if (row.totalSugarG !== null && row.totalSugarG !== undefined) {
          sugarDays += 1;
          sugarTotal += row.totalSugarG;
        }
        if (row.totalSodiumMg !== null && row.totalSodiumMg !== undefined) {
          sodiumDays += 1;
          sodiumTotal += row.totalSodiumMg;
        }
      }
    }

    for (let offset = -(rangeDays * 2 - 1); offset <= -rangeDays; offset += 1) {
      const dt = new Date(endUtc + offset * 86_400_000);
      const dk = `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(
        dt.getUTCMonth() + 1
      ).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      const row = summaryMap.get(dk);
      if (row && row.mealCount > 0) {
        prevLoggedDays += 1;
        prevTotalKcal += row.totalCalories;
      }
    }

    const avgCalories = loggedDays > 0 ? Math.round(totalKcal / loggedDays) : 0;
    const prevAvg =
      prevLoggedDays > 0 ? Math.round(prevTotalKcal / prevLoggedDays) : null;
    const deltaFromPrev =
      prevAvg !== null && loggedDays > 0 ? avgCalories - prevAvg : null;

    return {
      avgCalories,
      compliantDays,
      loggedDays,
      deltaFromPrev,
      avgSugarG:
        sugarDays > 0 ? Math.round((sugarTotal / sugarDays) * 10) / 10 : null,
      avgSodiumMg:
        sodiumDays > 0 ? Math.round(sodiumTotal / sodiumDays) : null,
    };
  }, [dailySummaries, profile?.targetCalories, todayDateKey, rangeDays]);

  if (!profile) {
    return null;
  }

  const unitLabel =
    profile.unitSystem === 'imperial' ? t('common.lb') : t('common.kg');

  const handleChangeMonth = (nextYear: number, nextMonth: number) => {
    setCalendarYear(nextYear);
    setCalendarMonth(nextMonth);
  };

  const handleSelectDate = (dateKey: string) => {
    setInspectedDateKey(dateKey);
  };

  const handleSaveWeight = async () => {
    if (!db || isSavingWeight) {
      return;
    }
    const parsed = Number.parseFloat(weightInput.trim());
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setWeightFeedback({
        type: 'error',
        message: t('errors.invalidNumber'),
      });
      return;
    }

    const weightKg = round1(
      profile.unitSystem === 'imperial' ? lbToKg(parsed) : parsed
    );
    if (weightKg < 20 || weightKg > 500) {
      setWeightFeedback({
        type: 'error',
        message: t('errors.invalidNumber'),
      });
      return;
    }

    setIsSavingWeight(true);
    setWeightFeedback(null);
    try {
      await upsertWeightLog(db, {
        dateKey: todayDateKey,
        weightKg,
        note: weightNote.trim().length > 0 ? weightNote.trim() : null,
      });
      bumpDataVersion();
      await loadData();
      setWeightFeedback({
        type: 'success',
        message: t('trends.weightSaved'),
      });
      setShowWeightEditor(false);
      hapticSuccess();
      showToast({
        message: t('trends.weightSaved'),
        tone: 'success',
        durationMs: 2000,
      });
    } catch {
      setWeightFeedback({
        type: 'error',
        message: t('errors.generic'),
      });
    } finally {
      setIsSavingWeight(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <AmbientGlassBackdrop />
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={styles.container}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <BentoEntrance index={0}>
              <View style={styles.headerRow}>
                <View style={styles.headerBlock}>
                  <Text
                    style={[
                      TYPOGRAPHY.eyebrow,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t('trends.eyebrow')}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.pageTitle,
                      { color: colors.textPrimary },
                    ]}
                  >
                    {t('trends.title')}
                  </Text>
                </View>

                <GlassCard
                  radius={RADII.pill}
                  contentStyle={styles.rangePillWrap}
                >
                  {([7, 30] as const).map((days) => {
                    const active = rangeDays === days;
                    return (
                      <Pressable
                        key={days}
                        accessibilityRole="button"
                        onPress={() => {
                          if (days !== rangeDays) {
                            hapticSelection();
                            setRangeDays(days);
                          }
                        }}
                        style={({ pressed }) => [
                          styles.rangeBtn,
                          { transform: [{ scale: pressed ? 0.94 : 1 }] },
                        ]}
                      >
                        {active && (
                          <LinearGradient
                            colors={[
                              colors.brandPrimary,
                              colors.brandSecondary,
                            ]}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 1 }}
                            style={[StyleSheet.absoluteFill, styles.rangeGrad]}
                          />
                        )}
                        <Text
                          style={[
                            styles.rangeBtnText,
                            {
                              color: active ? '#FFFFFF' : colors.textSecondary,
                            },
                          ]}
                        >
                          {days === 7
                            ? t('trends.range7d')
                            : t('trends.range30d')}
                        </Text>
                      </Pressable>
                    );
                  })}
                </GlassCard>
              </View>
            </BentoEntrance>

            {/* Direction A Bento KPI Summary Row */}
            <BentoEntrance index={1}>
              <View style={styles.kpiRow}>
                <GlassCard
                  variant="solid"
                  radius={18}
                  style={styles.kpiCard}
                  contentStyle={styles.kpiContent}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.micro,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t('trends.kpiAvgLabel')}
                  </Text>
                  <View style={styles.kpiValRow}>
                    <Text
                      style={[
                        styles.kpiBigNum,
                        tabularNums(),
                        { color: colors.textPrimary },
                      ]}
                    >
                      {rangeKpi.avgCalories.toLocaleString()}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.micro,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t('common.kcal')}
                    </Text>
                  </View>
                  <Text
                    style={[
                      TYPOGRAPHY.micro,
                      tabularNums(),
                      {
                        color:
                          rangeKpi.deltaFromPrev !== null &&
                          rangeKpi.deltaFromPrev > 0
                            ? colors.macroCarbs
                            : colors.brandPrimary,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {rangeKpi.deltaFromPrev !== null &&
                    rangeKpi.deltaFromPrev !== 0
                      ? rangeKpi.deltaFromPrev < 0
                        ? t('trends.kpiDeltaDown', {
                            diff: Math.abs(rangeKpi.deltaFromPrev),
                          })
                        : t('trends.kpiDeltaUp', {
                            diff: rangeKpi.deltaFromPrev,
                          })
                      : t('trends.kpiRangeDays', { days: rangeDays })}
                  </Text>
                </GlassCard>

                <GlassCard
                  variant="solid"
                  radius={18}
                  style={styles.kpiCard}
                  contentStyle={styles.kpiContent}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.micro,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t('trends.kpiCompliantLabel')}
                  </Text>
                  <View style={styles.kpiValRow}>
                    <Text
                      style={[
                        styles.kpiBigNum,
                        tabularNums(),
                        { color: colors.textPrimary },
                      ]}
                    >
                      {rangeKpi.compliantDays} / {rangeDays}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.micro,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t('trends.daysUnit')}
                    </Text>
                  </View>
                  <View style={styles.streakInlineRow}>
                    <Flame size={13} color={colors.brandSecondary} />
                    <Text
                      style={[
                        TYPOGRAPHY.micro,
                        tabularNums(),
                        { color: colors.brandSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {t('trends.kpiStreakSummary', {
                        count: streak.currentStreak,
                      })}
                    </Text>
                  </View>
                </GlassCard>
              </View>
              {(rangeKpi.avgSugarG !== null ||
                rangeKpi.avgSodiumMg !== null) && (
                <Text
                  style={[
                    TYPOGRAPHY.micro,
                    tabularNums(),
                    { color: colors.textSecondary, marginTop: 8 },
                  ]}
                >
                  {t('trends.labelAvgNote')}{' '}
                  {[
                    rangeKpi.avgSugarG !== null
                      ? `${t('common.sugar')} ${rangeKpi.avgSugarG}g`
                      : null,
                    rangeKpi.avgSodiumMg !== null
                      ? `${t('common.sodium')} ${rangeKpi.avgSodiumMg}mg`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              )}
            </BentoEntrance>

            <BentoEntrance index={2}>
              <TrendChart
                dailySummaries={dailySummaries}
                targetCalories={profile.targetCalories}
                endDateKey={todayDateKey}
                rangeDays={rangeDays}
                onChangeRange={setRangeDays}
                locale={profile.locale}
              />
            </BentoEntrance>

            {/* Weight Smooth Trend Card (Expandable Log Form) */}
            <BentoEntrance index={3}>
              <GlassCard variant="solid" radius={18} contentStyle={styles.card}>
                <WeightChart
                  logs={weightLogs}
                  unitSystem={profile.unitSystem}
                  targetWeightKg={profile.targetWeightKg}
                  title={t('trends.weightSmoothTitle')}
                  headerRight={
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        hapticSelection();
                        setShowWeightEditor((prev) => !prev);
                      }}
                      style={({ pressed }) => [
                        styles.logWeightToggleBtn,
                        {
                          backgroundColor: colors.bgSubtle,
                          borderColor: colors.borderSubtle,
                          transform: [{ scale: pressed ? 0.94 : 1 }],
                        },
                      ]}
                    >
                      {showWeightEditor ? (
                        <X size={14} color={colors.textSecondary} />
                      ) : (
                        <Plus size={14} color={colors.brandPrimary} />
                      )}
                      <Text
                        style={[
                          styles.logWeightToggleText,
                          {
                            color: showWeightEditor
                              ? colors.textSecondary
                              : colors.textPrimary,
                          },
                        ]}
                      >
                        {showWeightEditor
                          ? t('common.cancel')
                          : t('trends.logWeightShort')}
                      </Text>
                    </Pressable>
                  }
                />

                {showWeightEditor && (
                  <View
                    style={[
                      styles.weightEditorBox,
                      { borderTopColor: colors.borderSubtle },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t('trends.logWeight')} ({todayDateKey})
                    </Text>

                    <View style={styles.inputRow}>
                      <View style={styles.weightInputWrap}>
                        <TextInput
                          value={weightInput}
                          onChangeText={setWeightInput}
                          keyboardType="decimal-pad"
                          placeholder={`${t('trends.weightPlaceholder')} (${unitLabel})`}
                          placeholderTextColor={colors.textSecondary}
                          style={[
                            styles.input,
                            tabularNums(),
                            {
                              backgroundColor: colors.bgSubtle,
                              color: colors.textPrimary,
                              borderColor: colors.borderSubtle,
                            },
                          ]}
                        />
                      </View>
                      <View
                        style={[
                          styles.unitPill,
                          {
                            backgroundColor: colors.bgSubtle,
                            borderColor: colors.borderSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.unitPillText,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {unitLabel}
                        </Text>
                      </View>
                    </View>

                    <TextInput
                      value={weightNote}
                      onChangeText={setWeightNote}
                      placeholder={t('trends.notePlaceholder')}
                      placeholderTextColor={colors.textSecondary}
                      style={[
                        styles.input,
                        {
                          backgroundColor: colors.bgSubtle,
                          color: colors.textPrimary,
                          borderColor: colors.borderSubtle,
                        },
                      ]}
                    />

                    {weightFeedback && weightFeedback.type === 'error' && (
                      <View
                        style={[
                          styles.feedbackBox,
                          { backgroundColor: colors.statusOverSoft },
                        ]}
                      >
                        <Text
                          style={[
                            styles.feedbackText,
                            { color: colors.statusOver },
                          ]}
                        >
                          {weightFeedback.message}
                        </Text>
                      </View>
                    )}

                    <Pressable
                      accessibilityRole="button"
                      disabled={isSavingWeight}
                      onPress={() => {
                        hapticMedium();
                        void handleSaveWeight();
                      }}
                      style={({ pressed }) => [
                        styles.primaryBtnWrap,
                        {
                          opacity: isSavingWeight ? 0.6 : pressed ? 0.9 : 1,
                          transform: [
                            { scale: pressed && !isSavingWeight ? 0.97 : 1 },
                          ],
                        },
                      ]}
                    >
                      <LinearGradient
                        colors={[colors.brandPrimary, colors.brandSecondary]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.primaryBtn}
                      >
                        <Text
                          style={[
                            styles.primaryBtnText,
                            { color: colors.textInverse },
                          ]}
                        >
                          {t('trends.saveWeight')}
                        </Text>
                      </LinearGradient>
                    </Pressable>
                  </View>
                )}
              </GlassCard>
            </BentoEntrance>

            {/* Monthly Compliance Calendar below fold in matching A style */}
            <BentoEntrance index={4}>
              <CalendarHeatmap
                year={calendarYear}
                month={calendarMonth}
                dailySummaries={dailySummaries}
                targetCalories={profile.targetCalories}
                selectedDateKey={inspectedDateKey}
                todayDateKey={todayDateKey}
                onChangeMonth={handleChangeMonth}
                onSelectDateKey={handleSelectDate}
                onViewInToday={(dateKey) => {
                  setSelectedDateKey(dateKey);
                  router.navigate('/(tabs)');
                }}
              />
            </BentoEntrance>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  container: {
    paddingHorizontal: 12,
    paddingTop: 6,
    gap: 10,
    paddingBottom: 126,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingHorizontal: 2,
  },
  headerBlock: {
    gap: 2,
  },
  rangePillWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 4,
    gap: 2,
  },
  rangeBtn: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  rangeGrad: {
    borderRadius: RADII.pill,
  },
  rangeBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiCard: {
    flex: 1,
  },
  kpiContent: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 4,
  },
  kpiValRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  kpiBigNum: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.7,
    lineHeight: 30,
  },
  streakInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  card: {
    padding: 15,
    gap: SPACING.md,
  },
  logWeightToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  logWeightToggleText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  weightEditorBox: {
    borderTopWidth: 1,
    paddingTop: SPACING.md,
    gap: SPACING.sm,
  },
  subTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  divider: {
    height: 1,
  },
  inputRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    alignItems: 'center',
  },
  weightInputWrap: {
    flex: 1,
  },
  input: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    fontSize: 15,
  },
  unitPill: {
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 3,
    minWidth: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitPillText: {
    fontSize: 14,
    fontWeight: '700',
  },
  feedbackBox: {
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  feedbackText: {
    fontSize: 13,
    fontWeight: '600',
  },
  primaryBtnWrap: {
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  primaryBtn: {
    borderRadius: RADII.pill,
    paddingVertical: SPACING.md + 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
