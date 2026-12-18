import React, { useCallback, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  calculateNutritionTargets,
  cmToFtIn,
  ftInToCm,
  kgToLb,
  lbToKg,
  round1,
  type ActivityLevel,
  type Gender,
  type GoalType,
  type Locale,
  type UnitSystem,
} from '@calos/shared';
import { AmbientGlassBackdrop } from '../components/AmbientGlassBackdrop';
import { BentoEntrance } from '../components/BentoEntrance';
import { DisclaimerBox } from '../components/DisclaimerBox';
import { GlassCard } from '../components/GlassCard';
import { setAppLocale } from '../i18n';
import {
  hapticMedium,
  hapticSelection,
  hapticSuccess,
} from '../services/haptics';
import { useAppStore } from '../store/useAppStore';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING, tabularNums } from '../theme/tokens';

const TOTAL_STEPS = 4;
const WEEKLY_RATES_KG = [0.25, 0.5, 0.75, 1.0] as const;

export default function OnboardingScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const profile = useAppStore((s) => s.profile);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const [step, setStep] = useState<number>(1);

  // Step 1
  const [locale, setLocale] = useState<Locale>(profile?.locale ?? 'zh-TW');
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(
    profile?.unitSystem ?? 'metric'
  );

  // Step 2
  const [gender, setGender] = useState<Gender>(profile?.gender ?? 'male');
  const [ageStr, setAgeStr] = useState<string>(String(profile?.age ?? 28));
  const initialFtIn = cmToFtIn(profile?.heightCm ?? 170);
  const [heightCmStr, setHeightCmStr] = useState<string>(
    String(Math.round(profile?.heightCm ?? 170))
  );
  const [heightFtStr, setHeightFtStr] = useState<string>(
    String(initialFtIn.feet)
  );
  const [heightInStr, setHeightInStr] = useState<string>(
    String(initialFtIn.inches)
  );
  const [weightStr, setWeightStr] = useState<string>(
    unitSystem === 'imperial'
      ? String(round1(kgToLb(profile?.weightKg ?? 68)))
      : String(round1(profile?.weightKg ?? 68))
  );

  // Step 3
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(
    profile?.activityLevel ?? 'moderate'
  );
  const [goalType, setGoalType] = useState<GoalType>(
    profile?.goalType ?? 'maintain'
  );
  const [targetWeightStr, setTargetWeightStr] = useState<string>(
    profile?.targetWeightKg !== null && profile?.targetWeightKg !== undefined
      ? unitSystem === 'imperial'
        ? String(round1(kgToLb(profile.targetWeightKg)))
        : String(round1(profile.targetWeightKg))
      : ''
  );
  const [weeklyRateKg, setWeeklyRateKg] = useState<number>(
    profile?.weeklyRateKg ?? 0.5
  );

  // Step 4
  const [isManualOverride, setIsManualOverride] = useState<boolean>(
    profile?.isManualOverride ?? false
  );
  const [manualCaloriesStr, setManualCaloriesStr] = useState<string>(
    String(profile?.targetCalories ?? 2000)
  );
  const [manualProteinStr, setManualProteinStr] = useState<string>(
    String(profile?.targetProteinG ?? 125)
  );
  const [manualCarbsStr, setManualCarbsStr] = useState<string>(
    String(profile?.targetCarbsG ?? 225)
  );
  const [manualFatStr, setManualFatStr] = useState<string>(
    String(profile?.targetFatG ?? 67)
  );

  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useFocusEffect(
    useCallback(() => {
      const currentProfile = useAppStore.getState().profile;
      setStep(1);
      setValidationError(null);
      setIsSaving(false);

      if (!currentProfile) {
        return;
      }

      const nextUnit = currentProfile.unitSystem;
      const ftIn = cmToFtIn(currentProfile.heightCm);

      setLocale(currentProfile.locale);
      void setAppLocale(currentProfile.locale);
      setUnitSystem(nextUnit);

      setGender(currentProfile.gender);
      setAgeStr(String(currentProfile.age));
      setHeightCmStr(String(Math.round(currentProfile.heightCm)));
      setHeightFtStr(String(ftIn.feet));
      setHeightInStr(String(ftIn.inches));
      setWeightStr(
        nextUnit === 'imperial'
          ? String(round1(kgToLb(currentProfile.weightKg)))
          : String(round1(currentProfile.weightKg))
      );

      setActivityLevel(currentProfile.activityLevel);
      setGoalType(currentProfile.goalType);
      setTargetWeightStr(
        currentProfile.targetWeightKg !== null
          ? nextUnit === 'imperial'
            ? String(round1(kgToLb(currentProfile.targetWeightKg)))
            : String(round1(currentProfile.targetWeightKg))
          : ''
      );
      setWeeklyRateKg(currentProfile.weeklyRateKg);

      setIsManualOverride(currentProfile.isManualOverride);
      setManualCaloriesStr(String(currentProfile.targetCalories));
      setManualProteinStr(String(currentProfile.targetProteinG));
      setManualCarbsStr(String(currentProfile.targetCarbsG));
      setManualFatStr(String(currentProfile.targetFatG));
    }, [])
  );

  const parsedBody = useMemo(() => {
    const age = Number.parseInt(ageStr, 10);
    const heightCm =
      unitSystem === 'imperial'
        ? ftInToCm(
            Number.parseFloat(heightFtStr) || 0,
            Number.parseFloat(heightInStr) || 0
          )
        : Number.parseFloat(heightCmStr);
    const rawWeight = Number.parseFloat(weightStr);
    const weightKg =
      unitSystem === 'imperial' ? lbToKg(rawWeight) : rawWeight;

    const rawTargetWeight = Number.parseFloat(targetWeightStr);
    const targetWeightKg =
      targetWeightStr.trim().length > 0 && Number.isFinite(rawTargetWeight) && rawTargetWeight > 0
        ? unitSystem === 'imperial'
          ? lbToKg(rawTargetWeight)
          : rawTargetWeight
        : null;

    const valid =
      Number.isInteger(age) &&
      age >= 10 &&
      age <= 120 &&
      Number.isFinite(heightCm) &&
      heightCm >= 80 &&
      heightCm <= 260 &&
      Number.isFinite(weightKg) &&
      weightKg >= 20 &&
      weightKg <= 400;

    return { age, heightCm, weightKg, targetWeightKg, valid };
  }, [
    ageStr,
    heightCmStr,
    heightFtStr,
    heightInStr,
    weightStr,
    targetWeightStr,
    unitSystem,
  ]);

  const calculated = useMemo(() => {
    const safeAge = parsedBody.valid ? parsedBody.age : 28;
    const safeHeight = parsedBody.valid ? parsedBody.heightCm : 170;
    const safeWeight = parsedBody.valid ? parsedBody.weightKg : 68;
    return calculateNutritionTargets({
      gender,
      age: safeAge,
      heightCm: safeHeight,
      weightKg: safeWeight,
      activityLevel,
      goalType,
      weeklyRateKg,
    });
  }, [parsedBody, gender, activityLevel, goalType, weeklyRateKg]);

  const handleSelectLocale = async (nextLocale: Locale) => {
    setLocale(nextLocale);
    await setAppLocale(nextLocale);
  };

  const handleSelectUnitSystem = (nextUnit: UnitSystem) => {
    if (nextUnit === unitSystem) {
      return;
    }
    if (nextUnit === 'imperial') {
      const cm = Number.parseFloat(heightCmStr) || 170;
      const { feet, inches } = cmToFtIn(cm);
      setHeightFtStr(String(feet));
      setHeightInStr(String(inches));

      const kg = Number.parseFloat(weightStr) || 68;
      setWeightStr(String(round1(kgToLb(kg))));

      if (targetWeightStr.trim().length > 0) {
        const tKg = Number.parseFloat(targetWeightStr);
        if (Number.isFinite(tKg) && tKg > 0) {
          setTargetWeightStr(String(round1(kgToLb(tKg))));
        }
      }
    } else {
      const cm = ftInToCm(
        Number.parseFloat(heightFtStr) || 5,
        Number.parseFloat(heightInStr) || 7
      );
      setHeightCmStr(String(Math.round(cm)));

      const lb = Number.parseFloat(weightStr) || 150;
      setWeightStr(String(round1(lbToKg(lb))));

      if (targetWeightStr.trim().length > 0) {
        const tLb = Number.parseFloat(targetWeightStr);
        if (Number.isFinite(tLb) && tLb > 0) {
          setTargetWeightStr(String(round1(lbToKg(tLb))));
        }
      }
    }
    setUnitSystem(nextUnit);
  };

  const handleToggleManualOverride = (enabled: boolean) => {
    setIsManualOverride(enabled);
    if (enabled) {
      setManualCaloriesStr(String(calculated.targetCalories));
      setManualProteinStr(String(calculated.targetProteinG));
      setManualCarbsStr(String(calculated.targetCarbsG));
      setManualFatStr(String(calculated.targetFatG));
    }
  };

  const handleNext = () => {
    setValidationError(null);
    if (step === 2 && !parsedBody.valid) {
      setValidationError(t('onboarding.invalidBodyStats'));
      return;
    }
    if (step === 3 && !isManualOverride) {
      setManualCaloriesStr(String(calculated.targetCalories));
      setManualProteinStr(String(calculated.targetProteinG));
      setManualCarbsStr(String(calculated.targetCarbsG));
      setManualFatStr(String(calculated.targetFatG));
    }
    setStep((prev) => Math.min(TOTAL_STEPS, prev + 1));
  };

  const handleFinish = async () => {
    setValidationError(null);
    if (!parsedBody.valid) {
      setValidationError(t('onboarding.invalidBodyStats'));
      return;
    }

    let finalTargets = {
      targetCalories: calculated.targetCalories,
      targetProteinG: calculated.targetProteinG,
      targetCarbsG: calculated.targetCarbsG,
      targetFatG: calculated.targetFatG,
    };

    if (isManualOverride) {
      const cal = Number.parseInt(manualCaloriesStr, 10);
      const p = Number.parseInt(manualProteinStr, 10);
      const c = Number.parseInt(manualCarbsStr, 10);
      const f = Number.parseInt(manualFatStr, 10);
      if (
        !Number.isFinite(cal) ||
        cal <= 0 ||
        !Number.isFinite(p) ||
        p < 0 ||
        !Number.isFinite(c) ||
        c < 0 ||
        !Number.isFinite(f) ||
        f < 0
      ) {
        setValidationError(t('errors.invalidNumber'));
        return;
      }
      finalTargets = {
        targetCalories: cal,
        targetProteinG: p,
        targetCarbsG: c,
        targetFatG: f,
      };
    }

    setIsSaving(true);
    try {
      await updateSettings({
        gender,
        age: parsedBody.age,
        heightCm: round1(parsedBody.heightCm),
        weightKg: round1(parsedBody.weightKg),
        targetWeightKg:
          parsedBody.targetWeightKg !== null
            ? round1(parsedBody.targetWeightKg)
            : null,
        activityLevel,
        goalType,
        weeklyRateKg,
        ...finalTargets,
        isManualOverride,
        locale,
        unitSystem,
        onboardingCompleted: true,
      });
      hapticSuccess();
      router.replace('/(tabs)');
    } finally {
      setIsSaving(false);
    }
  };

  const activityOptions: Array<{ key: ActivityLevel; label: string }> = [
    { key: 'sedentary', label: t('onboarding.activitySedentary') },
    { key: 'light', label: t('onboarding.activityLight') },
    { key: 'moderate', label: t('onboarding.activityModerate') },
    { key: 'active', label: t('onboarding.activityActive') },
    { key: 'very_active', label: t('onboarding.activityVeryActive') },
  ];

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <AmbientGlassBackdrop />
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.header}>
            <Text style={[styles.stepText, { color: colors.textSecondary }]}>
              {t('onboarding.stepLabel', { current: step, total: TOTAL_STEPS })}
            </Text>
            <View style={styles.progressTrack}>
              {[1, 2, 3, 4].map((idx) => (
                <View
                  key={idx}
                  style={[
                    styles.progressSegment,
                    {
                      backgroundColor:
                        idx <= step ? colors.brandPrimary : colors.glassBorder,
                    },
                  ]}
                />
              ))}
            </View>
          </View>

          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {step === 1 && (
              <BentoEntrance key={1} index={0}>
                <View style={styles.stepContainer}>
                  <Text style={[styles.title, { color: colors.textPrimary }]}>
                    {t('onboarding.welcomeTitle')}
                  </Text>
                  <Text
                    style={[styles.subtitle, { color: colors.textSecondary }]}
                  >
                    {t('onboarding.welcomeSubtitle')}
                  </Text>

                  <GlassCard radius={RADII.xxl} contentStyle={styles.card}>
                    <Text style={[styles.label, { color: colors.textPrimary }]}>
                      {t('onboarding.languageLabel')}
                    </Text>
                    <View style={styles.rowGap}>
                      {(['zh-TW', 'en'] as const).map((item) => {
                        const active = locale === item;
                        return (
                          <Pressable
                            key={item}
                            style={({ pressed }) => [
                              styles.choiceChip,
                              styles.flex,
                              {
                                backgroundColor: active
                                  ? colors.brandPrimary
                                  : colors.glassInner,
                                borderColor: active
                                  ? colors.brandPrimary
                                  : colors.glassBorder,
                                transform: [{ scale: pressed ? 0.96 : 1 }],
                              },
                            ]}
                            onPress={() => {
                              hapticSelection();
                              void handleSelectLocale(item);
                            }}
                          >
                            <Text
                              style={[
                                styles.choiceText,
                                {
                                  color: active
                                    ? colors.textInverse
                                    : colors.textPrimary,
                                },
                              ]}
                            >
                              {item === 'zh-TW' ? '繁體中文' : 'English'}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <Text
                      style={[
                        styles.label,
                        styles.topSpacer,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {t('onboarding.unitSystemLabel')}
                    </Text>
                    <View style={styles.colGap}>
                      {(['metric', 'imperial'] as const).map((unit) => {
                        const active = unitSystem === unit;
                        return (
                          <Pressable
                            key={unit}
                            style={({ pressed }) => [
                              styles.optionRow,
                              {
                                backgroundColor: active
                                  ? colors.brandPrimary
                                  : colors.glassInner,
                                borderColor: active
                                  ? colors.brandPrimary
                                  : colors.glassBorder,
                                transform: [{ scale: pressed ? 0.98 : 1 }],
                              },
                            ]}
                            onPress={() => {
                              hapticSelection();
                              handleSelectUnitSystem(unit);
                            }}
                          >
                            <Text
                              style={[
                                styles.choiceText,
                                {
                                  color: active
                                    ? colors.textInverse
                                    : colors.textPrimary,
                                },
                              ]}
                            >
                              {unit === 'metric'
                                ? t('onboarding.metricDesc')
                                : t('onboarding.imperialDesc')}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </GlassCard>
                </View>
              </BentoEntrance>
            )}

            {step === 2 && (
              <BentoEntrance key={2} index={0}>
                <View style={styles.stepContainer}>
                  <Text style={[styles.title, { color: colors.textPrimary }]}>
                    {t('onboarding.bodyStatsTitle')}
                  </Text>
                  <Text
                    style={[styles.subtitle, { color: colors.textSecondary }]}
                  >
                    {t('onboarding.bodyStatsSubtitle')}
                  </Text>

                  <GlassCard radius={RADII.xxl} contentStyle={styles.card}>
                    <Text style={[styles.label, { color: colors.textPrimary }]}>
                      {t('onboarding.genderLabel')}
                    </Text>
                    <View style={styles.wrapRow}>
                      {(
                        [
                          { key: 'male', label: t('onboarding.genderMale') },
                          { key: 'female', label: t('onboarding.genderFemale') },
                          { key: 'other', label: t('onboarding.genderOther') },
                        ] as const
                      ).map((g) => {
                        const active = gender === g.key;
                        return (
                          <Pressable
                            key={g.key}
                            style={({ pressed }) => [
                              styles.choiceChip,
                              {
                                backgroundColor: active
                                  ? colors.brandPrimary
                                  : colors.glassInner,
                                borderColor: active
                                  ? colors.brandPrimary
                                  : colors.glassBorder,
                                transform: [{ scale: pressed ? 0.96 : 1 }],
                              },
                            ]}
                            onPress={() => {
                              hapticSelection();
                              setGender(g.key);
                            }}
                          >
                            <Text
                              style={[
                                styles.choiceText,
                                {
                                  color: active
                                    ? colors.textInverse
                                    : colors.textPrimary,
                                },
                              ]}
                            >
                              {g.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <Text
                      style={[
                        styles.label,
                        styles.topSpacer,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {t('onboarding.ageLabel')}
                    </Text>
                    <TextInput
                      value={ageStr}
                      onChangeText={setAgeStr}
                      keyboardType="number-pad"
                      style={[
                        styles.input,
                        tabularNums(),
                        {
                          backgroundColor: colors.glassInner,
                          color: colors.textPrimary,
                          borderColor: colors.glassBorder,
                        },
                      ]}
                    />

                    <Text
                      style={[
                        styles.label,
                        styles.topSpacer,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {t('onboarding.heightLabel')} (
                      {unitSystem === 'metric'
                        ? t('common.cm')
                        : `${t('common.ft')} / ${t('common.in')}`}
                      )
                    </Text>
                    {unitSystem === 'metric' ? (
                      <TextInput
                        value={heightCmStr}
                        onChangeText={setHeightCmStr}
                        keyboardType="decimal-pad"
                        style={[
                          styles.input,
                          tabularNums(),
                          {
                            backgroundColor: colors.glassInner,
                            color: colors.textPrimary,
                            borderColor: colors.glassBorder,
                          },
                        ]}
                      />
                    ) : (
                      <View style={styles.rowGap}>
                        <View style={styles.flex}>
                          <TextInput
                            value={heightFtStr}
                            onChangeText={setHeightFtStr}
                            keyboardType="number-pad"
                            placeholder={t('common.ft')}
                            placeholderTextColor={colors.textSecondary}
                            style={[
                              styles.input,
                              tabularNums(),
                              {
                                backgroundColor: colors.glassInner,
                                color: colors.textPrimary,
                                borderColor: colors.glassBorder,
                              },
                            ]}
                          />
                        </View>
                        <View style={styles.flex}>
                          <TextInput
                            value={heightInStr}
                            onChangeText={setHeightInStr}
                            keyboardType="number-pad"
                            placeholder={t('common.in')}
                            placeholderTextColor={colors.textSecondary}
                            style={[
                              styles.input,
                              tabularNums(),
                              {
                                backgroundColor: colors.glassInner,
                                color: colors.textPrimary,
                                borderColor: colors.glassBorder,
                              },
                            ]}
                          />
                        </View>
                      </View>
                    )}

                    <Text
                      style={[
                        styles.label,
                        styles.topSpacer,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {t('onboarding.weightLabel')} (
                      {unitSystem === 'metric' ? t('common.kg') : t('common.lb')}
                      )
                    </Text>
                    <TextInput
                      value={weightStr}
                      onChangeText={setWeightStr}
                      keyboardType="decimal-pad"
                      style={[
                        styles.input,
                        tabularNums(),
                        {
                          backgroundColor: colors.glassInner,
                          color: colors.textPrimary,
                          borderColor: colors.glassBorder,
                        },
                      ]}
                    />
                  </GlassCard>
                </View>
              </BentoEntrance>
            )}

            {step === 3 && (
              <BentoEntrance key={3} index={0}>
                <View style={styles.stepContainer}>
                  <Text style={[styles.title, { color: colors.textPrimary }]}>
                    {t('onboarding.goalTitle')}
                  </Text>
                  <Text
                    style={[styles.subtitle, { color: colors.textSecondary }]}
                  >
                    {t('onboarding.goalSubtitle')}
                  </Text>

                  <GlassCard radius={RADII.xxl} contentStyle={styles.card}>
                    <Text style={[styles.label, { color: colors.textPrimary }]}>
                      {t('onboarding.activityLabel')}
                    </Text>
                    <View style={styles.colGap}>
                      {activityOptions.map((opt) => {
                        const active = activityLevel === opt.key;
                        return (
                          <Pressable
                            key={opt.key}
                            style={({ pressed }) => [
                              styles.optionRow,
                              {
                                backgroundColor: active
                                  ? colors.brandPrimary
                                  : colors.glassInner,
                                borderColor: active
                                  ? colors.brandPrimary
                                  : colors.glassBorder,
                                transform: [{ scale: pressed ? 0.98 : 1 }],
                              },
                            ]}
                            onPress={() => {
                              hapticSelection();
                              setActivityLevel(opt.key);
                            }}
                          >
                            <Text
                              style={[
                                styles.choiceText,
                                {
                                  color: active
                                    ? colors.textInverse
                                    : colors.textPrimary,
                                },
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <Text
                      style={[
                        styles.label,
                        styles.topSpacer,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {t('onboarding.goalTypeLabel')}
                    </Text>
                    <View style={styles.wrapRow}>
                      {(
                        [
                          { key: 'lose', label: t('onboarding.goalLose') },
                          {
                            key: 'maintain',
                            label: t('onboarding.goalMaintain'),
                          },
                          { key: 'gain', label: t('onboarding.goalGain') },
                        ] as const
                      ).map((g) => {
                        const active = goalType === g.key;
                        return (
                          <Pressable
                            key={g.key}
                            style={({ pressed }) => [
                              styles.choiceChip,
                              {
                                backgroundColor: active
                                  ? colors.brandPrimary
                                  : colors.glassInner,
                                borderColor: active
                                  ? colors.brandPrimary
                                  : colors.glassBorder,
                                transform: [{ scale: pressed ? 0.96 : 1 }],
                              },
                            ]}
                            onPress={() => {
                              hapticSelection();
                              setGoalType(g.key);
                            }}
                          >
                            <Text
                              style={[
                                styles.choiceText,
                                {
                                  color: active
                                    ? colors.textInverse
                                    : colors.textPrimary,
                                },
                              ]}
                            >
                              {g.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    {goalType !== 'maintain' && (
                      <>
                        <Text
                          style={[
                            styles.label,
                            styles.topSpacer,
                            { color: colors.textPrimary },
                          ]}
                        >
                          {t('onboarding.weeklyRateLabel')}
                        </Text>
                        <View style={styles.colGap}>
                          {[
                            WEEKLY_RATES_KG.slice(0, 2),
                            WEEKLY_RATES_KG.slice(2, 4),
                          ].map((rowRates, rowIdx) => (
                            <View key={rowIdx} style={styles.rowGap}>
                              {rowRates.map((rate) => {
                                const active = weeklyRateKg === rate;
                                const displayRate =
                                  unitSystem === 'imperial'
                                    ? `${round1(kgToLb(rate))} ${t('common.lb')}`
                                    : `${rate} ${t('common.kg')}`;
                                return (
                                  <Pressable
                                    key={rate}
                                    style={({ pressed }) => [
                                      styles.choiceChip,
                                      styles.flex,
                                      {
                                        backgroundColor: active
                                          ? colors.brandPrimary
                                          : colors.glassInner,
                                        borderColor: active
                                          ? colors.brandPrimary
                                          : colors.glassBorder,
                                        transform: [
                                          { scale: pressed ? 0.96 : 1 },
                                        ],
                                      },
                                    ]}
                                    onPress={() => {
                                      hapticSelection();
                                      setWeeklyRateKg(rate);
                                    }}
                                  >
                                    <Text
                                      numberOfLines={1}
                                      style={[
                                        styles.choiceText,
                                        tabularNums(),
                                        {
                                          color: active
                                            ? colors.textInverse
                                            : colors.textPrimary,
                                        },
                                      ]}
                                    >
                                      {displayRate}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                          ))}
                        </View>
                      </>
                    )}

                    <Text
                      style={[
                        styles.label,
                        styles.topSpacer,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {t('onboarding.targetWeightLabel')} (
                      {unitSystem === 'metric' ? t('common.kg') : t('common.lb')}
                      )
                    </Text>
                    <TextInput
                      value={targetWeightStr}
                      onChangeText={setTargetWeightStr}
                      keyboardType="decimal-pad"
                      placeholder={t('common.optional')}
                      placeholderTextColor={colors.textSecondary}
                      style={[
                        styles.input,
                        tabularNums(),
                        {
                          backgroundColor: colors.glassInner,
                          color: colors.textPrimary,
                          borderColor: colors.glassBorder,
                        },
                      ]}
                    />
                  </GlassCard>
                </View>
              </BentoEntrance>
            )}

            {step === 4 && (
              <BentoEntrance key={4} index={0}>
                <View style={styles.stepContainer}>
                  <Text style={[styles.title, { color: colors.textPrimary }]}>
                    {t('onboarding.previewTitle')}
                  </Text>
                  <Text
                    style={[styles.subtitle, { color: colors.textSecondary }]}
                  >
                    {t('onboarding.previewSubtitle')}
                  </Text>

                  <GlassCard radius={RADII.xxl} contentStyle={styles.card}>
                    <View style={styles.statRow}>
                      <Text
                        style={[
                          styles.statLabel,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {t('onboarding.bmrLabel')}
                      </Text>
                      <Text
                        style={[
                          styles.statValue,
                          tabularNums(),
                          { color: colors.textPrimary },
                        ]}
                      >
                        {calculated.bmr} {t('common.kcal')}
                      </Text>
                    </View>

                    <View style={styles.statRow}>
                      <Text
                        style={[
                          styles.statLabel,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {t('onboarding.tdeeLabel')}
                      </Text>
                      <Text
                        style={[
                          styles.statValue,
                          tabularNums(),
                          { color: colors.textPrimary },
                        ]}
                      >
                        {calculated.tdee} {t('common.kcal')}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.divider,
                        { backgroundColor: colors.glassBorder },
                      ]}
                    />

                    <View style={styles.targetHero}>
                      <Text
                        style={[
                          styles.statLabel,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {t('onboarding.targetCaloriesLabel')}
                      </Text>
                      <Text
                        style={[
                          styles.heroCalories,
                          tabularNums(),
                          { color: colors.brandPrimary },
                        ]}
                      >
                        {isManualOverride
                          ? manualCaloriesStr
                          : calculated.targetCalories}{' '}
                        {t('common.kcal')}
                      </Text>
                    </View>

                    {calculated.floorApplied && !isManualOverride && (
                      <View
                        style={[
                          styles.noticeBox,
                          { backgroundColor: colors.statusWarningSoft },
                        ]}
                      >
                        <Text
                          style={[
                            styles.noticeText,
                            { color: colors.statusWarning },
                          ]}
                        >
                          {t('onboarding.floorNotice')}
                        </Text>
                      </View>
                    )}

                    <View style={styles.macroGrid}>
                      <View
                        style={[
                          styles.macroCell,
                          {
                            backgroundColor: colors.glassInner,
                            borderColor: colors.glassBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.macroTitle,
                            { color: colors.macroProtein },
                          ]}
                        >
                          {t('common.protein')}
                        </Text>
                        <Text
                          style={[
                            styles.macroValue,
                            tabularNums(),
                            { color: colors.textPrimary },
                          ]}
                        >
                          {isManualOverride
                            ? manualProteinStr
                            : calculated.targetProteinG}
                          {t('common.grams')}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.macroCell,
                          {
                            backgroundColor: colors.glassInner,
                            borderColor: colors.glassBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.macroTitle,
                            { color: colors.macroCarbs },
                          ]}
                        >
                          {t('common.carbs')}
                        </Text>
                        <Text
                          style={[
                            styles.macroValue,
                            tabularNums(),
                            { color: colors.textPrimary },
                          ]}
                        >
                          {isManualOverride
                            ? manualCarbsStr
                            : calculated.targetCarbsG}
                          {t('common.grams')}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.macroCell,
                          {
                            backgroundColor: colors.glassInner,
                            borderColor: colors.glassBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.macroTitle, { color: colors.macroFat }]}
                        >
                          {t('common.fat')}
                        </Text>
                        <Text
                          style={[
                            styles.macroValue,
                            tabularNums(),
                            { color: colors.textPrimary },
                          ]}
                        >
                          {isManualOverride
                            ? manualFatStr
                            : calculated.targetFatG}
                          {t('common.grams')}
                        </Text>
                      </View>
                    </View>

                    <View
                      style={[
                        styles.divider,
                        { backgroundColor: colors.glassBorder },
                      ]}
                    />

                    <View style={styles.switchRow}>
                      <Text
                        style={[
                          styles.label,
                          styles.noMargin,
                          { color: colors.textPrimary },
                        ]}
                      >
                        {t('onboarding.manualOverrideLabel')}
                      </Text>
                      <Switch
                        value={isManualOverride}
                        onValueChange={(val) => {
                          hapticSelection();
                          handleToggleManualOverride(val);
                        }}
                        trackColor={{
                          false: colors.borderSubtle,
                          true: colors.brandPrimary,
                        }}
                      />
                    </View>

                    {isManualOverride && (
                      <View style={styles.colGap}>
                        <View style={styles.rowGap}>
                          <View style={styles.flex}>
                            <Text
                              style={[
                                styles.smallLabel,
                                { color: colors.textSecondary },
                              ]}
                            >
                              {t('common.calories')} ({t('common.kcal')})
                            </Text>
                            <TextInput
                              value={manualCaloriesStr}
                              onChangeText={setManualCaloriesStr}
                              keyboardType="number-pad"
                              style={[
                                styles.input,
                                tabularNums(),
                                {
                                  backgroundColor: colors.glassInner,
                                  color: colors.textPrimary,
                                  borderColor: colors.glassBorder,
                                },
                              ]}
                            />
                          </View>
                          <View style={styles.flex}>
                            <Text
                              style={[
                                styles.smallLabel,
                                { color: colors.textSecondary },
                              ]}
                            >
                              {t('common.protein')} ({t('common.grams')})
                            </Text>
                            <TextInput
                              value={manualProteinStr}
                              onChangeText={setManualProteinStr}
                              keyboardType="number-pad"
                              style={[
                                styles.input,
                                tabularNums(),
                                {
                                  backgroundColor: colors.glassInner,
                                  color: colors.textPrimary,
                                  borderColor: colors.glassBorder,
                                },
                              ]}
                            />
                          </View>
                        </View>
                        <View style={styles.rowGap}>
                          <View style={styles.flex}>
                            <Text
                              style={[
                                styles.smallLabel,
                                { color: colors.textSecondary },
                              ]}
                            >
                              {t('common.carbs')} ({t('common.grams')})
                            </Text>
                            <TextInput
                              value={manualCarbsStr}
                              onChangeText={setManualCarbsStr}
                              keyboardType="number-pad"
                              style={[
                                styles.input,
                                tabularNums(),
                                {
                                  backgroundColor: colors.glassInner,
                                  color: colors.textPrimary,
                                  borderColor: colors.glassBorder,
                                },
                              ]}
                            />
                          </View>
                          <View style={styles.flex}>
                            <Text
                              style={[
                                styles.smallLabel,
                                { color: colors.textSecondary },
                              ]}
                            >
                              {t('common.fat')} ({t('common.grams')})
                            </Text>
                            <TextInput
                              value={manualFatStr}
                              onChangeText={setManualFatStr}
                              keyboardType="number-pad"
                              style={[
                                styles.input,
                                tabularNums(),
                                {
                                  backgroundColor: colors.glassInner,
                                  color: colors.textPrimary,
                                  borderColor: colors.glassBorder,
                                },
                              ]}
                            />
                          </View>
                        </View>
                      </View>
                    )}
                  </GlassCard>

                  <DisclaimerBox
                    title={t('onboarding.disclaimerTitle')}
                    body={t('onboarding.disclaimerBody')}
                  />
                </View>
              </BentoEntrance>
            )}

            {validationError && (
              <Text style={[styles.errorText, { color: colors.statusOver }]}>
                {validationError}
              </Text>
            )}
          </ScrollView>

          <View
            style={[
              styles.footer,
              {
                backgroundColor: colors.glassSurfaceStrong,
                borderTopColor: colors.glassBorder,
              },
            ]}
          >
            {step > 1 ? (
              <Pressable
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    backgroundColor: colors.glassInner,
                    borderColor: colors.glassBorder,
                    transform: [{ scale: pressed ? 0.97 : 1 }],
                  },
                ]}
                onPress={() => {
                  hapticSelection();
                  setValidationError(null);
                  setStep((prev) => Math.max(1, prev - 1));
                }}
              >
                <Text
                  style={[
                    styles.secondaryBtnText,
                    { color: colors.textPrimary },
                  ]}
                >
                  {t('common.back')}
                </Text>
              </Pressable>
            ) : (
              <View style={styles.flex} />
            )}

            {step < TOTAL_STEPS ? (
              <Pressable
                style={({ pressed }) => [
                  styles.primaryBtnWrap,
                  {
                    opacity: pressed ? 0.9 : 1,
                    transform: [{ scale: pressed ? 0.97 : 1 }],
                  },
                ]}
                onPress={() => {
                  hapticMedium();
                  handleNext();
                }}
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
                    {t('common.next')}
                  </Text>
                </LinearGradient>
              </Pressable>
            ) : (
              <Pressable
                style={({ pressed }) => [
                  styles.primaryBtnWrap,
                  {
                    opacity: isSaving ? 0.6 : pressed ? 0.9 : 1,
                    transform: [{ scale: pressed && !isSaving ? 0.97 : 1 }],
                  },
                ]}
                disabled={isSaving}
                onPress={() => void handleFinish()}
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
                    {t('onboarding.startTracking')}
                  </Text>
                </LinearGradient>
              </Pressable>
            )}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  header: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  stepText: {
    fontSize: 13,
    fontWeight: '600',
  },
  progressTrack: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  progressSegment: {
    flex: 1,
    height: 4,
    borderRadius: RADII.pill,
  },
  scrollContent: {
    paddingHorizontal: SPACING.xl,
    paddingBottom: SPACING.xxxl,
  },
  stepContainer: {
    gap: SPACING.md,
    paddingTop: SPACING.md,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
  },
  card: {
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  noMargin: {
    marginBottom: 0,
  },
  smallLabel: {
    fontSize: 12,
    fontWeight: '500',
    marginBottom: SPACING.xs,
  },
  topSpacer: {
    marginTop: SPACING.md,
  },
  rowGap: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  colGap: {
    gap: SPACING.sm,
  },
  choiceChip: {
    minWidth: 88,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionRow: {
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  choiceText: {
    fontSize: 14,
    fontWeight: '600',
  },
  input: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    fontSize: 16,
    fontWeight: '500',
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
  },
  statLabel: {
    fontSize: 14,
  },
  statValue: {
    fontSize: 15,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    marginVertical: SPACING.sm,
  },
  targetHero: {
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    gap: SPACING.xs,
  },
  heroCalories: {
    fontSize: 32,
    fontWeight: '800',
  },
  noticeBox: {
    borderRadius: RADII.md,
    padding: SPACING.md,
  },
  noticeText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  macroGrid: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  macroCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: SPACING.sm + 2,
    paddingHorizontal: SPACING.xs,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: 2,
  },
  macroTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  macroValue: {
    fontSize: 16,
    fontWeight: '800',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  errorText: {
    marginTop: SPACING.md,
    fontSize: 14,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    gap: SPACING.md,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    borderTopWidth: 1,
  },
  secondaryBtn: {
    flex: 1,
    borderRadius: RADII.pill,
    borderWidth: 1,
    paddingVertical: SPACING.md + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  primaryBtnWrap: {
    flex: 2,
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  primaryBtn: {
    borderRadius: RADII.pill,
    paddingVertical: SPACING.md + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
