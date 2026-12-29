import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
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
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  ChevronRight,
  Database,
  ExternalLink,
  Globe,
  Info,
  PieChart,
  Ruler,
  Scale,
  ShieldCheck,
  Sparkles,
  Target,
  Wrench,
  X,
} from 'lucide-react-native';
import {
  PRIVACY_CONTACT_EMAIL,
  calculateNutritionTargets,
  cmToFtIn,
  ftInToCm,
  isAppDisclosedAiProviderRouteId,
  kgToLb,
  lbToKg,
  round1,
  type ActivityLevel,
  type Gender,
  type GoalType,
  type Locale,
  type QuotaResponse,
  type ReminderSetting,
  type ThemeMode,
  type UnitSystem,
} from '@calos/shared';
import { AmbientGlassBackdrop } from '../../components/AmbientGlassBackdrop';
import { BentoEntrance } from '../../components/BentoEntrance';
import { DisclaimerBox } from '../../components/DisclaimerBox';
import { GlassCard } from '../../components/GlassCard';
import {
  getAllReminders,
  upsertReminder,
} from '../../db/repositories/reminderRepo';
import { getAppMeta } from '../../db/repositories/profileRepo';
import { ApiClientError, fetchQuota } from '../../services/api-client';
import {
  getProviderDisplayName,
  isQuotaExhaustedActive,
} from '../../services/ai-consent';
import { openPublicPrivacyPolicy } from '../../services/privacy-links';
import {
  exportJsonBackup,
  exportMealsCsv,
  pickAndRestoreJsonBackup,
} from '../../services/backup-service';
import {
  hapticLight,
  hapticMedium,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../../services/haptics';
import {
  cancelMealReminder,
  requestNotificationPermissions,
  rescheduleAllEnabledReminders,
  scheduleMealReminder,
} from '../../services/notifications';
import {
  describeBackupRelative,
  describeQuotaReset,
  isQuotaLow,
} from '../../services/settings-status';
import { DEFAULT_API_BASE_URL, useAppStore } from '../../store/useAppStore';
import { useToastStore } from '../../store/useToastStore';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY, tabularNums } from '../../theme/tokens';

const WEEKLY_RATES_KG = [0.25, 0.5, 0.75, 1.0] as const;

type SettingsSheetKey =
  | 'targets'
  | 'body'
  | 'theme'
  | 'language'
  | 'unit'
  | 'reminders'
  | 'backup'
  | 'aiConsent'
  | 'dev'
  | 'disclaimer'
  | null;

type SettingRowItem = {
  icon: React.ReactNode;
  tint: string;
  label: string;
  value: string;
} & (
  | {
      key: Exclude<SettingsSheetKey, null> | 'macroRatio';
      sheet: Exclude<SettingsSheetKey, null>;
      onPress?: undefined;
    }
  | {
      key: 'privacyPolicy';
      sheet?: undefined;
      onPress: () => void;
    }
);

export default function SettingsScreen() {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();

  const db = useAppStore((s) => s.db);
  const profile = useAppStore((s) => s.profile);
  const deviceId = useAppStore((s) => s.deviceId);
  const apiBaseUrl = useAppStore((s) => s.apiBaseUrl);
  const aiPrivacyConfig = useAppStore((s) => s.aiPrivacyConfig);
  const hasValidAiConsent = useAppStore((s) => s.hasValidAiConsent);
  const aiConsentRevokePendingSave = useAppStore(
    (s) => s.aiConsentRevokePendingSave
  );
  const isAiAvailableForCurrentBackend = useAppStore(
    (s) => s.isAiAvailableForCurrentBackend
  );
  const globalQuotaExhaustedResetAt = useAppStore(
    (s) => s.globalQuotaExhaustedResetAt
  );
  const revokeAiConsent = useAppStore((s) => s.revokeAiConsent);
  const syncQuotaFromResponse = useAppStore((s) => s.syncQuotaFromResponse);
  const dataVersion = useAppStore((s) => s.dataVersion);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const reloadProfile = useAppStore((s) => s.reloadProfile);
  const bumpDataVersion = useAppStore((s) => s.bumpDataVersion);
  const setApiBaseUrl = useAppStore((s) => s.setApiBaseUrl);

  const [activeSheet, setActiveSheet] = useState<SettingsSheetKey>(null);

  // Target manual override inputs
  const [manualCaloriesStr, setManualCaloriesStr] = useState(
    String(profile?.targetCalories ?? 2000)
  );
  const [manualProteinStr, setManualProteinStr] = useState(
    String(profile?.targetProteinG ?? 125)
  );
  const [manualCarbsStr, setManualCarbsStr] = useState(
    String(profile?.targetCarbsG ?? 225)
  );
  const [manualFatStr, setManualFatStr] = useState(
    String(profile?.targetFatG ?? 67)
  );

  // Body stats editor state
  const [editGender, setEditGender] = useState<Gender>(
    profile?.gender ?? 'male'
  );
  const [editAgeStr, setEditAgeStr] = useState(String(profile?.age ?? 28));
  const [editHeightCmStr, setEditHeightCmStr] = useState(
    String(Math.round(profile?.heightCm ?? 170))
  );
  const [editHeightFtStr, setEditHeightFtStr] = useState(
    String(cmToFtIn(profile?.heightCm ?? 170).feet)
  );
  const [editHeightInStr, setEditHeightInStr] = useState(
    String(cmToFtIn(profile?.heightCm ?? 170).inches)
  );
  const [editWeightStr, setEditWeightStr] = useState(
    profile?.unitSystem === 'imperial'
      ? String(round1(kgToLb(profile?.weightKg ?? 68)))
      : String(round1(profile?.weightKg ?? 68))
  );
  const [editActivity, setEditActivity] = useState<ActivityLevel>(
    profile?.activityLevel ?? 'moderate'
  );
  const [editGoal, setEditGoal] = useState<GoalType>(
    profile?.goalType ?? 'maintain'
  );
  const [editWeeklyRate, setEditWeeklyRate] = useState<number>(
    profile?.weeklyRateKg ?? 0.5
  );

  // Dev API URL & Quota
  const [apiUrlDraft, setApiUrlDraft] = useState(apiBaseUrl);
  const [quota, setQuota] = useState<QuotaResponse | null>(null);
  const [quotaLoading, setQuotaLoading] = useState(false);
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const quotaInFlightRef = useRef(false);
  const quotaFetchSeqRef = useRef(0);

  // Reminders & Backup state
  const [reminders, setReminders] = useState<ReminderSetting[]>([]);
  const [reminderBusyKey, setReminderBusyKey] = useState<string | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState<
    'json' | 'restore' | 'csv' | null
  >(null);
  const showGlobalToast = useToastStore((s) => s.showToast);

  useEffect(() => {
    setApiUrlDraft(apiBaseUrl);
  }, [apiBaseUrl]);

  useEffect(() => {
    if (!profile) {
      return;
    }
    setManualCaloriesStr(String(profile.targetCalories));
    setManualProteinStr(String(profile.targetProteinG));
    setManualCarbsStr(String(profile.targetCarbsG));
    setManualFatStr(String(profile.targetFatG));

    setEditGender(profile.gender);
    setEditAgeStr(String(profile.age));
    setEditHeightCmStr(String(Math.round(profile.heightCm)));
    const ftIn = cmToFtIn(profile.heightCm);
    setEditHeightFtStr(String(ftIn.feet));
    setEditHeightInStr(String(ftIn.inches));
    setEditWeightStr(
      profile.unitSystem === 'imperial'
        ? String(round1(kgToLb(profile.weightKg)))
        : String(round1(profile.weightKg))
    );
    setEditActivity(profile.activityLevel);
    setEditGoal(profile.goalType);
    setEditWeeklyRate(profile.weeklyRateKg);
  }, [profile]);

  useEffect(() => {
    if (!db) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const [reminderRows, backupMeta] = await Promise.all([
        getAllReminders(db),
        getAppMeta(db, 'last_backup_at'),
      ]);
      if (!cancelled) {
        setReminders(reminderRows);
        setLastBackupAt(backupMeta);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db, dataVersion]);

  const showToast = (msg: string, tone: 'success' | 'warning' = 'success') => {
    if (tone === 'warning') {
      hapticWarning();
    } else {
      hapticSuccess();
    }
    showGlobalToast({
      message: msg,
      tone,
      durationMs: 2200,
    });
  };

  const currentStats = useMemo(() => {
    if (!profile) {
      return null;
    }
    return calculateNutritionTargets({
      gender: profile.gender,
      age: profile.age,
      heightCm: profile.heightCm,
      weightKg: profile.weightKg,
      activityLevel: profile.activityLevel,
      goalType: profile.goalType,
      weeklyRateKg: profile.weeklyRateKg,
    });
  }, [profile]);

  const handleFetchQuota = useCallback(
    async (baseUrlOverride?: string) => {
      const latest = useAppStore.getState();
      // Zero network requests before consent, after withdrawal, or after URL change.
      if (!latest.hasValidAiConsent) {
        setQuota(null);
        setQuotaError(null);
        setQuotaLoading(false);
        return;
      }
      if (!latest.deviceId || quotaInFlightRef.current) {
        return;
      }
      const seq = ++quotaFetchSeqRef.current;
      quotaInFlightRef.current = true;
      setQuotaLoading(true);
      setQuotaError(null);
      try {
        const baseUrl = (baseUrlOverride ?? latest.apiBaseUrl).replace(/\/+$/, '');
        const parsed = await fetchQuota({
          apiBaseUrl: baseUrl,
          deviceId: latest.deviceId,
          aiConsentGranted: latest.hasValidAiConsent,
          aiProviderRouteId: latest.aiPrivacyConfig.providerRouteId,
          aiDisclosureVersion: latest.aiPrivacyConfig.disclosureVersion,
          timeoutMs: 8_000,
        });
        if (seq !== quotaFetchSeqRef.current || !useAppStore.getState().hasValidAiConsent) {
          return;
        }
        setQuota(parsed);
        // Sync device and authoritative global quota states separately:
        // device remaining > 0 must NEVER clear an active global cap.
        syncQuotaFromResponse(parsed);
      } catch (err) {
        if (seq !== quotaFetchSeqRef.current) {
          return;
        }
        if (err instanceof ApiClientError && err.code === 'CONSENT_MISMATCH') {
          void revokeAiConsent();
          setQuota(null);
          setQuotaError(t('consent.mismatchError'));
        } else {
          // Status card shows '—' on failure instead of a stale figure.
          setQuota(null);
          setQuotaError(t('settings.quotaError'));
        }
      } finally {
        if (seq === quotaFetchSeqRef.current) {
          quotaInFlightRef.current = false;
          setQuotaLoading(false);
        }
      }
    },
    [syncQuotaFromResponse, revokeAiConsent, t]
  );

  // Only query today's quota after explicit AI consent. Before consent or
  // after withdrawal, keep quota blank with zero device-ID transmissions.
  useFocusEffect(
    useCallback(() => {
      if (!hasValidAiConsent) {
        setQuota(null);
        setQuotaError(null);
        return;
      }
      void handleFetchQuota();
    }, [handleFetchQuota, hasValidAiConsent])
  );

  if (!profile) {
    return null;
  }

  const handleLocaleChange = async (locale: Locale) => {
    await updateSettings({ locale });
    if (db && reminders.some((r) => r.enabled)) {
      try {
        const updated = await rescheduleAllEnabledReminders(db, locale);
        setReminders(updated);
      } catch {
        // Ignore notification reschedule failures on unsupported platforms
      }
    }
    showToast(t('settings.savedNotice'));
  };

  const handleUnitChange = async (unitSystem: UnitSystem) => {
    await updateSettings({ unitSystem });
    showToast(t('settings.savedNotice'));
  };

  const handleThemeChange = async (themeMode: ThemeMode) => {
    await updateSettings({ themeMode });
    showToast(t('settings.savedNotice'));
  };

  const handleToggleManualOverride = async (next: boolean) => {
    if (!next && currentStats) {
      await updateSettings({
        isManualOverride: false,
        targetCalories: currentStats.targetCalories,
        targetProteinG: currentStats.targetProteinG,
        targetCarbsG: currentStats.targetCarbsG,
        targetFatG: currentStats.targetFatG,
      });
      showToast(t('settings.savedNotice'));
    } else {
      await updateSettings({ isManualOverride: next });
    }
  };

  const handleSaveManualTargets = async () => {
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
      showToast(t('errors.invalidNumber'), 'warning');
      return;
    }
    await updateSettings({
      isManualOverride: true,
      targetCalories: cal,
      targetProteinG: p,
      targetCarbsG: c,
      targetFatG: f,
    });
    setActiveSheet(null);
    showToast(t('settings.savedNotice'));
  };

  const handleRerunOnboarding = async () => {
    setActiveSheet(null);
    await updateSettings({ onboardingCompleted: false });
  };

  const handleRecalculateAndSave = async () => {
    const age = Number.parseInt(editAgeStr, 10);
    const heightCm =
      profile.unitSystem === 'imperial'
        ? ftInToCm(
            Number.parseFloat(editHeightFtStr) || 0,
            Number.parseFloat(editHeightInStr) || 0
          )
        : Number.parseFloat(editHeightCmStr);
    const rawWeight = Number.parseFloat(editWeightStr);
    const weightKg =
      profile.unitSystem === 'imperial' ? lbToKg(rawWeight) : rawWeight;

    if (
      !Number.isInteger(age) ||
      age < 10 ||
      age > 120 ||
      !Number.isFinite(heightCm) ||
      heightCm < 80 ||
      heightCm > 260 ||
      !Number.isFinite(weightKg) ||
      weightKg < 20 ||
      weightKg > 400
    ) {
      showToast(t('onboarding.invalidBodyStats'), 'warning');
      return;
    }

    const targets = calculateNutritionTargets({
      gender: editGender,
      age,
      heightCm: round1(heightCm),
      weightKg: round1(weightKg),
      activityLevel: editActivity,
      goalType: editGoal,
      weeklyRateKg: editWeeklyRate,
    });

    await updateSettings({
      gender: editGender,
      age,
      heightCm: round1(heightCm),
      weightKg: round1(weightKg),
      activityLevel: editActivity,
      goalType: editGoal,
      weeklyRateKg: editWeeklyRate,
      isManualOverride: false,
      targetCalories: targets.targetCalories,
      targetProteinG: targets.targetProteinG,
      targetCarbsG: targets.targetCarbsG,
      targetFatG: targets.targetFatG,
    });
    setActiveSheet(null);
    showToast(t('settings.savedNotice'));
  };

  const handleToggleReminder = async (
    setting: ReminderSetting,
    nextEnabled: boolean
  ) => {
    if (!db || reminderBusyKey) {
      return;
    }
    setReminderBusyKey(setting.mealType);
    try {
      if (!nextEnabled) {
        await cancelMealReminder(setting.notificationId);
        const updated = await upsertReminder(db, {
          ...setting,
          enabled: false,
          notificationId: null,
        });
        setReminders((prev) =>
          prev.map((r) => (r.mealType === updated.mealType ? updated : r))
        );
        showToast(t('settings.savedNotice'));
        return;
      }

      const granted = await requestNotificationPermissions();
      if (!granted) {
        const disabled = await upsertReminder(db, {
          ...setting,
          enabled: false,
          notificationId: null,
        });
        setReminders((prev) =>
          prev.map((r) => (r.mealType === disabled.mealType ? disabled : r))
        );
        showToast(t('settings.permissionDenied'), 'warning');
        return;
      }

      const notificationId = await scheduleMealReminder(
        setting,
        profile.locale
      );
      const updated = await upsertReminder(db, {
        ...setting,
        enabled: true,
        notificationId,
      });
      setReminders((prev) =>
        prev.map((r) => (r.mealType === updated.mealType ? updated : r))
      );
      showToast(t('settings.savedNotice'));
    } catch {
      showToast(t('errors.generic'), 'warning');
    } finally {
      setReminderBusyKey(null);
    }
  };

  const handleAdjustReminderTime = async (
    setting: ReminderSetting,
    deltaHour: number,
    deltaMinute: number
  ) => {
    if (!db || reminderBusyKey) {
      return;
    }
    hapticLight();
    const nextHour = (setting.hour + deltaHour + 24) % 24;
    const nextMinute = (setting.minute + deltaMinute + 60) % 60;
    const nextSetting: ReminderSetting = {
      ...setting,
      hour: nextHour,
      minute: nextMinute,
    };

    setReminderBusyKey(setting.mealType);
    try {
      if (nextSetting.enabled) {
        const granted = await requestNotificationPermissions();
        if (!granted) {
          showToast(t('settings.permissionDenied'), 'warning');
          return;
        }
        const notificationId = await scheduleMealReminder(
          nextSetting,
          profile.locale
        );
        nextSetting.notificationId = notificationId;
      }
      const updated = await upsertReminder(db, nextSetting);
      setReminders((prev) =>
        prev.map((r) => (r.mealType === updated.mealType ? updated : r))
      );
      showToast(t('settings.savedNotice'));
    } catch {
      showToast(t('errors.generic'), 'warning');
    } finally {
      setReminderBusyKey(null);
    }
  };

  const handleExportJson = async () => {
    if (!db || backupBusy) {
      return;
    }
    setBackupBusy('json');
    try {
      const { exportedAt } = await exportJsonBackup(db);
      setLastBackupAt(exportedAt);
      showToast(t('settings.savedNotice'));
    } catch {
      showToast(t('settings.exportError'), 'warning');
    } finally {
      setBackupBusy(null);
    }
  };

  const runRestoreJson = async () => {
    if (!db || backupBusy) {
      return;
    }
    setBackupBusy('restore');
    try {
      const result = await pickAndRestoreJsonBackup(db, profile.locale);
      if (result.canceled) {
        return;
      }
      await reloadProfile();
      bumpDataVersion();
      setReminders(result.reminderSettings);
      showToast(t('settings.restoreSuccess'));
    } catch {
      showToast(t('settings.restoreError'), 'warning');
    } finally {
      setBackupBusy(null);
    }
  };

  const handleRestoreJsonPress = () => {
    if (backupBusy) {
      return;
    }
    Alert.alert(
      t('settings.restoreConfirmTitle'),
      t('settings.restoreConfirmBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.confirm'),
          style: 'destructive',
          onPress: () => {
            void runRestoreJson();
          },
        },
      ]
    );
  };

  const handleExportCsv = async () => {
    if (!db || backupBusy) {
      return;
    }
    setBackupBusy('csv');
    try {
      await exportMealsCsv(db);
      showToast(t('settings.savedNotice'));
    } catch {
      showToast(t('settings.exportError'), 'warning');
    } finally {
      setBackupBusy(null);
    }
  };

  const handleSaveApiUrl = async () => {
    quotaFetchSeqRef.current += 1;
    quotaInFlightRef.current = false;
    setQuota(null);
    setQuotaError(null);
    await setApiBaseUrl(apiUrlDraft);
    showToast(t('settings.apiUrlSaved'));
    // Re-read latest store state after URL change: changing URL invalidates
    // prior consent so zero X-Device-Id / quota requests are sent to the new URL.
    const latest = useAppStore.getState();
    if (latest.hasValidAiConsent) {
      void handleFetchQuota(latest.apiBaseUrl);
    }
  };

  const handleResetApiUrl = async () => {
    quotaFetchSeqRef.current += 1;
    quotaInFlightRef.current = false;
    setQuota(null);
    setQuotaError(null);
    setApiUrlDraft(DEFAULT_API_BASE_URL);
    await setApiBaseUrl(null);
    showToast(t('settings.apiUrlSaved'));
    const latest = useAppStore.getState();
    if (latest.hasValidAiConsent) {
      void handleFetchQuota(latest.apiBaseUrl);
    }
  };

  const handleWithdrawAiConsent = async () => {
    quotaFetchSeqRef.current += 1;
    quotaInFlightRef.current = false;
    const persisted = await revokeAiConsent();
    setQuota(null);
    setQuotaError(null);
    if (persisted) {
      showToast(t('consent.withdrawnToast'));
    } else {
      showToast(t('consent.withdrawSaveFailedToast'), 'warning');
    }
  };

  const providerDisplayName = getProviderDisplayName(
    aiPrivacyConfig,
    profile.locale
  );
  const hasVerifiedRouteDisclosure =
    isAiAvailableForCurrentBackend &&
    isAppDisclosedAiProviderRouteId(aiPrivacyConfig.providerRouteId) &&
    Boolean(providerDisplayName);
  const globalQuotaExhausted = isQuotaExhaustedActive(
    globalQuotaExhaustedResetAt
  );

  const activityOptions: Array<{ key: ActivityLevel; label: string }> = [
    { key: 'sedentary', label: t('onboarding.activitySedentary') },
    { key: 'light', label: t('onboarding.activityLight') },
    { key: 'moderate', label: t('onboarding.activityModerate') },
    { key: 'active', label: t('onboarding.activityActive') },
    { key: 'very_active', label: t('onboarding.activityVeryActive') },
  ];

  // Computed macro percentage readout matching Demo A ("26% · 44% · 30%")
  const totalMacroKcal = Math.max(
    1,
    profile.targetProteinG * 4 +
      profile.targetCarbsG * 4 +
      profile.targetFatG * 9
  );
  const pPct = Math.round(((profile.targetProteinG * 4) / totalMacroKcal) * 100);
  const cPct = Math.round(((profile.targetCarbsG * 4) / totalMacroKcal) * 100);
  const fPct = Math.max(0, 100 - pPct - cPct);

  const displayWeight =
    profile.unitSystem === 'imperial'
      ? `${round1(kgToLb(profile.weightKg))} ${t('common.lb')}`
      : `${round1(profile.weightKg)} ${t('common.kg')}`;

  const themeDisplayLabel =
    profile.themeMode === 'light'
      ? t('settings.themeLight')
      : profile.themeMode === 'dark'
        ? t('settings.themeDark')
        : t('settings.themeSystem');

  const anyReminderEnabled = reminders.some((r) => r.enabled);
  const dividerColor = isDark
    ? 'rgba(255, 255, 255, 0.08)'
    : 'rgba(15, 23, 42, 0.06)';

  // Status card (UX Quick Wins #5): last backup + today's AI quota.
  const backupRelative = describeBackupRelative(lastBackupAt);
  const backupRelativeLabel =
    backupRelative.kind === 'never'
      ? t('settings.neverBackedUp')
      : backupRelative.kind === 'today'
        ? t('settings.backupToday', { time: backupRelative.time })
        : backupRelative.kind === 'yesterday'
          ? t('settings.backupYesterday', { time: backupRelative.time })
          : backupRelative.kind === 'daysAgo'
            ? t('settings.backupDaysAgo', {
                days: backupRelative.days,
                time: backupRelative.time,
              })
            : t('settings.backupOnDate', {
                date: backupRelative.date,
                time: backupRelative.time,
              });
  const quotaReset = quota ? describeQuotaReset(quota.resetAt) : null;
  const quotaResetLabel = quotaReset
    ? quotaReset.kind === 'today'
      ? t('settings.quotaResetToday', { time: quotaReset.time })
      : quotaReset.kind === 'tomorrow'
        ? t('settings.quotaResetTomorrow', { time: quotaReset.time })
        : t('settings.quotaResetOn', {
            date: quotaReset.date,
            time: quotaReset.time,
          })
    : null;

  const handleOpenPrivacyPolicy = async () => {
    const opened = await openPublicPrivacyPolicy();
    if (!opened) {
      Alert.alert(
        t('consent.privacyPolicyLink'),
        t('consent.privacyPolicyOpenFailed')
      );
    }
  };

  const groups: Array<{ title: string; rows: SettingRowItem[] }> = [
    {
      title: t('settings.groupNutrition'),
      rows: [
        {
          key: 'targets',
          sheet: 'targets',
          icon: <Target size={17} color="#10B981" />,
          tint: 'rgba(16, 185, 129, 0.16)',
          label: t('settings.rowDailyCalories'),
          value: `${profile.targetCalories.toLocaleString()} ${t('common.kcal')}`,
        },
        {
          key: 'macroRatio',
          sheet: 'targets',
          icon: <PieChart size={17} color="#0EA5E9" />,
          tint: 'rgba(14, 165, 233, 0.16)',
          label: t('settings.rowMacroRatio'),
          value: `${pPct}% · ${cPct}% · ${fPct}%`,
        },
        {
          key: 'body',
          sheet: 'body',
          icon: <Scale size={17} color="#8B5CF6" />,
          tint: 'rgba(139, 92, 246, 0.16)',
          label: t('settings.rowBodyStats'),
          value: displayWeight,
        },
      ],
    },
    {
      title: t('settings.groupAppearance'),
      rows: [
        {
          key: 'theme',
          sheet: 'theme',
          icon: <Sparkles size={17} color="#F59E0B" />,
          tint: 'rgba(245, 158, 11, 0.16)',
          label: t('settings.rowTheme'),
          value: themeDisplayLabel,
        },
        {
          key: 'language',
          sheet: 'language',
          icon: <Globe size={17} color="#06B6D4" />,
          tint: 'rgba(6, 182, 212, 0.16)',
          label: t('settings.rowLanguage'),
          value: profile.locale === 'zh-TW' ? '繁體中文' : 'English',
        },
        {
          key: 'unit',
          sheet: 'unit',
          icon: <Ruler size={17} color="#10B981" />,
          tint: 'rgba(16, 185, 129, 0.14)',
          label: t('settings.rowUnitSystem'),
          value:
            profile.unitSystem === 'imperial'
              ? `${t('common.lb')} / ${t('common.ft')}`
              : `${t('common.kg')} / ${t('common.cm')}`,
        },
        {
          key: 'reminders',
          sheet: 'reminders',
          icon: <Bell size={17} color="#EC4899" />,
          tint: 'rgba(236, 72, 153, 0.15)',
          label: t('settings.rowReminders'),
          value: anyReminderEnabled
            ? t('settings.statusEnabled')
            : t('settings.statusDisabled'),
        },
      ],
    },
    {
      title: t('settings.groupDataAdvanced'),
      rows: [
        {
          key: 'backup',
          sheet: 'backup',
          icon: <Database size={17} color="#6366F1" />,
          tint: 'rgba(99, 102, 241, 0.15)',
          label: t('settings.rowBackup'),
          value: 'JSON · CSV',
        },
        {
          key: 'aiConsent',
          sheet: 'aiConsent',
          icon: <ShieldCheck size={17} color="#10B981" />,
          tint: 'rgba(16, 185, 129, 0.15)',
          label: t('consent.settingsRowLabel'),
          value: aiConsentRevokePendingSave
            ? t('consent.statusWithdrawPending')
            : hasValidAiConsent
              ? t('consent.statusGranted', { provider: providerDisplayName ?? '' })
              : isAiAvailableForCurrentBackend
                ? t('consent.statusNotGranted')
                : t('consent.statusProviderUnknown'),
        },
        {
          key: 'privacyPolicy',
          icon: <ExternalLink size={17} color="#0EA5E9" />,
          tint: 'rgba(14, 165, 233, 0.14)',
          label: t('consent.privacyPolicyRowLabel'),
          value: t('settings.statusView'),
          onPress: () => {
            void handleOpenPrivacyPolicy();
          },
        },
        {
          key: 'dev',
          sheet: 'dev',
          icon: <Wrench size={17} color={colors.textSecondary} />,
          tint: 'rgba(100, 116, 139, 0.16)',
          label: t('settings.rowDevSettings'),
          value: t('settings.advancedCollapsed'),
        },
        {
          key: 'disclaimer',
          sheet: 'disclaimer',
          icon: <Info size={17} color={colors.textSecondary} />,
          tint: 'rgba(100, 116, 139, 0.14)',
          label: t('settings.rowDisclaimer'),
          value: t('settings.statusView'),
        },
      ],
    },
  ];

  const sheetTitle = (() => {
    switch (activeSheet) {
      case 'targets':
        return t('settings.targetsSection');
      case 'body':
        return t('settings.rowBodyStats');
      case 'theme':
        return t('settings.rowTheme');
      case 'language':
        return t('settings.rowLanguage');
      case 'unit':
        return t('settings.rowUnitSystem');
      case 'reminders':
        return t('settings.remindersSection');
      case 'backup':
        return t('settings.backupSection');
      case 'aiConsent':
        return t('consent.withdrawTitle');
      case 'dev':
        return t('settings.aiQuotaSection');
      case 'disclaimer':
        return t('settings.disclaimerSection');
      default:
        return '';
    }
  })();

  const renderSheetBody = () => {
    switch (activeSheet) {
      case 'targets':
        return (
          <View style={styles.sheetStack}>
            <View style={styles.targetsSummaryRow}>
              {[
                {
                  val: String(profile.targetCalories),
                  lbl: t('common.kcal'),
                  color: colors.brandPrimary,
                },
                {
                  val: `${profile.targetProteinG}g`,
                  lbl: t('common.protein'),
                  color: colors.macroProtein,
                },
                {
                  val: `${profile.targetCarbsG}g`,
                  lbl: t('common.carbs'),
                  color: colors.macroCarbs,
                },
                {
                  val: `${profile.targetFatG}g`,
                  lbl: t('common.fat'),
                  color: colors.macroFat,
                },
              ].map((b) => (
                <View
                  key={b.lbl}
                  style={[
                    styles.targetBox,
                    {
                      backgroundColor: colors.glassInner,
                      borderColor: colors.glassBorder,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.targetVal,
                      tabularNums(),
                      { color: b.color },
                    ]}
                  >
                    {b.val}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.micro,
                      { color: colors.textSecondary, marginTop: 2 },
                    ]}
                  >
                    {b.lbl}
                  </Text>
                </View>
              ))}
            </View>

            <View style={styles.switchRow}>
              <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>
                {t('settings.manualOverrideToggle')}
              </Text>
              <Switch
                value={profile.isManualOverride}
                onValueChange={(val) => {
                  hapticSelection();
                  void handleToggleManualOverride(val);
                }}
                trackColor={{
                  false: colors.borderSubtle,
                  true: colors.brandPrimary,
                }}
              />
            </View>

            {profile.isManualOverride && (
              <View style={styles.sheetStack}>
                <View style={styles.rowGap}>
                  <View style={styles.flex}>
                    <Text
                      style={[
                        styles.smallLabel,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t('common.calories')}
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
                      {t('common.protein')} (g)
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
                      {t('common.carbs')} (g)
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
                      {t('common.fat')} (g)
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
                    void handleSaveManualTargets();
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
                      {t('settings.saveManualTargetsBtn')}
                    </Text>
                  </LinearGradient>
                </Pressable>
              </View>
            )}
          </View>
        );

      case 'body':
        return (
          <View style={styles.sheetStack}>
            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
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
                const active = editGender === g.key;
                return (
                  <Pressable
                    key={g.key}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active
                          ? colors.brandPrimary
                          : colors.glassInner,
                        borderColor: active
                          ? colors.brandPrimary
                          : colors.glassBorder,
                      },
                    ]}
                    onPress={() => {
                      hapticSelection();
                      setEditGender(g.key);
                    }}
                  >
                    <Text
                      style={[
                        styles.chipText,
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

            <View style={styles.rowGap}>
              <View style={styles.flex}>
                <Text
                  style={[styles.smallLabel, { color: colors.textSecondary }]}
                >
                  {t('onboarding.ageLabel')}
                </Text>
                <TextInput
                  value={editAgeStr}
                  onChangeText={setEditAgeStr}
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
                  style={[styles.smallLabel, { color: colors.textSecondary }]}
                >
                  {t('onboarding.weightLabel')} (
                  {profile.unitSystem === 'imperial'
                    ? t('common.lb')
                    : t('common.kg')}
                  )
                </Text>
                <TextInput
                  value={editWeightStr}
                  onChangeText={setEditWeightStr}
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
              </View>
            </View>

            {profile.unitSystem === 'imperial' ? (
              <View style={styles.rowGap}>
                <View style={styles.flex}>
                  <Text
                    style={[styles.smallLabel, { color: colors.textSecondary }]}
                  >
                    {t('onboarding.heightLabel')} ({t('common.ft')})
                  </Text>
                  <TextInput
                    value={editHeightFtStr}
                    onChangeText={setEditHeightFtStr}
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
                    style={[styles.smallLabel, { color: colors.textSecondary }]}
                  >
                    {t('onboarding.heightLabel')} ({t('common.in')})
                  </Text>
                  <TextInput
                    value={editHeightInStr}
                    onChangeText={setEditHeightInStr}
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
                </View>
              </View>
            ) : (
              <View>
                <Text
                  style={[styles.smallLabel, { color: colors.textSecondary }]}
                >
                  {t('onboarding.heightLabel')} ({t('common.cm')})
                </Text>
                <TextInput
                  value={editHeightCmStr}
                  onChangeText={setEditHeightCmStr}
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
              </View>
            )}

            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
              {t('onboarding.activityLabel')}
            </Text>
            <View style={styles.sheetStackTight}>
              {activityOptions.map((opt) => {
                const active = editActivity === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    style={[
                      styles.listOption,
                      {
                        backgroundColor: active
                          ? colors.glassActivePill
                          : colors.glassInner,
                        borderColor: active
                          ? colors.brandPrimary
                          : colors.glassBorder,
                      },
                    ]}
                    onPress={() => {
                      hapticSelection();
                      setEditActivity(opt.key);
                    }}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        {
                          color: active
                            ? colors.brandPrimary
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

            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
              {t('onboarding.goalTypeLabel')}
            </Text>
            <View style={styles.wrapRow}>
              {(
                [
                  { key: 'lose', label: t('onboarding.goalLose') },
                  { key: 'maintain', label: t('onboarding.goalMaintain') },
                  { key: 'gain', label: t('onboarding.goalGain') },
                ] as const
              ).map((g) => {
                const active = editGoal === g.key;
                return (
                  <Pressable
                    key={g.key}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active
                          ? colors.brandPrimary
                          : colors.glassInner,
                        borderColor: active
                          ? colors.brandPrimary
                          : colors.glassBorder,
                      },
                    ]}
                    onPress={() => {
                      hapticSelection();
                      setEditGoal(g.key);
                    }}
                  >
                    <Text
                      style={[
                        styles.chipText,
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

            {editGoal !== 'maintain' && (
              <>
                <Text
                  style={[styles.smallLabel, { color: colors.textSecondary }]}
                >
                  {t('onboarding.weeklyRateLabel')}
                </Text>
                <View style={styles.wrapRow}>
                  {WEEKLY_RATES_KG.map((rate) => {
                    const active = editWeeklyRate === rate;
                    const label =
                      profile.unitSystem === 'imperial'
                        ? `${round1(kgToLb(rate))} ${t('common.lb')}`
                        : `${rate} ${t('common.kg')}`;
                    return (
                      <Pressable
                        key={rate}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active
                              ? colors.brandPrimary
                              : colors.glassInner,
                            borderColor: active
                              ? colors.brandPrimary
                              : colors.glassBorder,
                          },
                        ]}
                        onPress={() => {
                          hapticSelection();
                          setEditWeeklyRate(rate);
                        }}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            tabularNums(),
                            {
                              color: active
                                ? colors.textInverse
                                : colors.textPrimary,
                            },
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            )}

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
                void handleRecalculateAndSave();
              }}
            >
              <LinearGradient
                colors={[colors.brandPrimary, colors.brandSecondary]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.primaryBtn}
              >
                <Text
                  style={[styles.primaryBtnText, { color: colors.textInverse }]}
                >
                  {t('settings.applyRecalcBtn')}
                </Text>
              </LinearGradient>
            </Pressable>

            <Pressable
              style={[
                styles.outlineBtn,
                {
                  borderColor: colors.glassBorder,
                  backgroundColor: colors.glassInner,
                },
              ]}
              onPress={() => {
                hapticSelection();
                void handleRerunOnboarding();
              }}
            >
              <Text
                style={[styles.outlineBtnText, { color: colors.textPrimary }]}
              >
                {t('settings.rerunOnboardingBtn')}
              </Text>
            </Pressable>
          </View>
        );

      case 'theme':
        return (
          <View style={styles.sheetStackTight}>
            {(
              [
                { key: 'system', label: t('settings.themeSystem') },
                { key: 'light', label: t('settings.themeLight') },
                { key: 'dark', label: t('settings.themeDark') },
              ] as const
            ).map((item) => {
              const active = profile.themeMode === item.key;
              return (
                <Pressable
                  key={item.key}
                  style={[
                    styles.listOption,
                    {
                      backgroundColor: active
                        ? colors.glassActivePill
                        : colors.glassInner,
                      borderColor: active
                        ? colors.brandPrimary
                        : colors.glassBorder,
                    },
                  ]}
                  onPress={() => {
                    hapticSelection();
                    void handleThemeChange(item.key);
                  }}
                >
                  <Text
                    style={[
                      styles.rowLabel,
                      {
                        color: active
                          ? colors.brandPrimary
                          : colors.textPrimary,
                      },
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        );

      case 'language':
        return (
          <View style={styles.sheetStackTight}>
            {(
              [
                { key: 'zh-TW', label: '繁體中文' },
                { key: 'en', label: 'English' },
              ] as const
            ).map((item) => {
              const active = profile.locale === item.key;
              return (
                <Pressable
                  key={item.key}
                  style={[
                    styles.listOption,
                    {
                      backgroundColor: active
                        ? colors.glassActivePill
                        : colors.glassInner,
                      borderColor: active
                        ? colors.brandPrimary
                        : colors.glassBorder,
                    },
                  ]}
                  onPress={() => {
                    hapticSelection();
                    void handleLocaleChange(item.key);
                  }}
                >
                  <Text
                    style={[
                      styles.rowLabel,
                      {
                        color: active
                          ? colors.brandPrimary
                          : colors.textPrimary,
                      },
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        );

      case 'unit':
        return (
          <View style={styles.sheetStackTight}>
            {(
              [
                { key: 'metric', label: t('settings.metric') },
                { key: 'imperial', label: t('settings.imperial') },
              ] as const
            ).map((item) => {
              const active = profile.unitSystem === item.key;
              return (
                <Pressable
                  key={item.key}
                  style={[
                    styles.listOption,
                    {
                      backgroundColor: active
                        ? colors.glassActivePill
                        : colors.glassInner,
                      borderColor: active
                        ? colors.brandPrimary
                        : colors.glassBorder,
                    },
                  ]}
                  onPress={() => {
                    hapticSelection();
                    void handleUnitChange(item.key);
                  }}
                >
                  <Text
                    style={[
                      styles.rowLabel,
                      {
                        color: active
                          ? colors.brandPrimary
                          : colors.textPrimary,
                      },
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        );

      case 'reminders':
        return (
          <View style={styles.sheetStack}>
            {reminders.map((r) => {
              const isBusy = reminderBusyKey === r.mealType;
              return (
                <View
                  key={r.mealType}
                  style={[
                    styles.reminderBlock,
                    {
                      backgroundColor: colors.glassInner,
                      borderColor: colors.glassBorder,
                    },
                  ]}
                >
                  <View style={styles.switchRow}>
                    <Text
                      style={[styles.rowLabel, { color: colors.textPrimary }]}
                    >
                      {t(`settings.${r.mealType}Reminder`)}
                    </Text>
                    <Switch
                      value={r.enabled}
                      disabled={isBusy}
                      onValueChange={(val) => {
                        hapticSelection();
                        void handleToggleReminder(r, val);
                      }}
                      trackColor={{
                        false: colors.borderSubtle,
                        true: colors.brandPrimary,
                      }}
                    />
                  </View>
                  <View style={styles.reminderTimeRow}>
                    <Text
                      style={[
                        styles.smallLabel,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t('settings.reminderTime')}
                    </Text>
                    <View style={styles.stepperGroup}>
                      {(
                        [
                          { lbl: '-1h', dh: -1, dm: 0 },
                          { lbl: '-5m', dh: 0, dm: -5 },
                        ] as const
                      ).map((btn) => (
                        <Pressable
                          key={btn.lbl}
                          disabled={isBusy}
                          onPress={() =>
                            void handleAdjustReminderTime(r, btn.dh, btn.dm)
                          }
                          style={[
                            styles.stepBtn,
                            {
                              backgroundColor: colors.glassSurfaceStrong,
                              borderColor: colors.glassBorder,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.stepBtnText,
                              { color: colors.textPrimary },
                            ]}
                          >
                            {btn.lbl}
                          </Text>
                        </Pressable>
                      ))}
                      <Text
                        style={[
                          styles.reminderClock,
                          tabularNums(),
                          { color: colors.textPrimary },
                        ]}
                      >
                        {String(r.hour).padStart(2, '0')}:
                        {String(r.minute).padStart(2, '0')}
                      </Text>
                      {(
                        [
                          { lbl: '+5m', dh: 0, dm: 5 },
                          { lbl: '+1h', dh: 1, dm: 0 },
                        ] as const
                      ).map((btn) => (
                        <Pressable
                          key={btn.lbl}
                          disabled={isBusy}
                          onPress={() =>
                            void handleAdjustReminderTime(r, btn.dh, btn.dm)
                          }
                          style={[
                            styles.stepBtn,
                            {
                              backgroundColor: colors.glassSurfaceStrong,
                              borderColor: colors.glassBorder,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.stepBtnText,
                              { color: colors.textPrimary },
                            ]}
                          >
                            {btn.lbl}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        );

      case 'backup':
        return (
          <View style={styles.sheetStack}>
            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
              {lastBackupAt
                ? t('settings.lastBackup', {
                    date: new Date(lastBackupAt).toLocaleString(),
                  })
                : t('settings.neverBackedUp')}
            </Text>

            <Pressable
              disabled={backupBusy !== null}
              style={({ pressed }) => [
                styles.primaryBtnWrap,
                {
                  opacity: backupBusy !== null ? 0.6 : pressed ? 0.9 : 1,
                },
              ]}
              onPress={() => {
                hapticMedium();
                void handleExportJson();
              }}
            >
              <LinearGradient
                colors={[colors.brandPrimary, colors.brandSecondary]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.primaryBtn}
              >
                {backupBusy === 'json' ? (
                  <ActivityIndicator size="small" color={colors.textInverse} />
                ) : (
                  <Text
                    style={[
                      styles.primaryBtnText,
                      { color: colors.textInverse },
                    ]}
                  >
                    {t('settings.exportJsonBtn')}
                  </Text>
                )}
              </LinearGradient>
            </Pressable>

            <Pressable
              disabled={backupBusy !== null}
              style={[
                styles.outlineBtn,
                {
                  borderColor: colors.glassBorder,
                  backgroundColor: colors.glassInner,
                },
              ]}
              onPress={() => {
                hapticSelection();
                handleRestoreJsonPress();
              }}
            >
              {backupBusy === 'restore' ? (
                <ActivityIndicator size="small" color={colors.textPrimary} />
              ) : (
                <Text
                  style={[styles.outlineBtnText, { color: colors.textPrimary }]}
                >
                  {t('settings.restoreJsonBtn')}
                </Text>
              )}
            </Pressable>

            <Pressable
              disabled={backupBusy !== null}
              style={[
                styles.outlineBtn,
                {
                  borderColor: colors.glassBorder,
                  backgroundColor: colors.glassInner,
                },
              ]}
              onPress={() => {
                hapticSelection();
                void handleExportCsv();
              }}
            >
              {backupBusy === 'csv' ? (
                <ActivityIndicator size="small" color={colors.textPrimary} />
              ) : (
                <Text
                  style={[styles.outlineBtnText, { color: colors.textPrimary }]}
                >
                  {t('settings.exportCsvBtn')}
                </Text>
              )}
            </Pressable>
          </View>
        );

      case 'aiConsent':
        return (
          <View style={styles.sheetStack}>
            <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>
              {aiConsentRevokePendingSave
                ? t('consent.statusWithdrawPending')
                : hasValidAiConsent && hasVerifiedRouteDisclosure
                  ? t('consent.statusGranted', { provider: providerDisplayName ?? '' })
                  : hasVerifiedRouteDisclosure
                    ? t('consent.statusNotGranted')
                    : t('consent.statusProviderUnknown')}
            </Text>
            {aiConsentRevokePendingSave && (
              <Text style={[styles.smallLabel, { color: colors.statusOver }]}>
                {t('consent.withdrawSaveFailedBanner')}
              </Text>
            )}
            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
              • {t('consent.detailPurpose')}
            </Text>
            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
              • {t('consent.detailData')}
            </Text>
            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
              • {t('consent.detailRefineData')}
            </Text>
            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
              •{' '}
              {hasVerifiedRouteDisclosure && providerDisplayName
                ? t('consent.detailProviderKnown', {
                    provider: providerDisplayName,
                  })
                : t('consent.detailProviderUnknown')}
            </Text>
            <Text
              style={[
                styles.smallLabel,
                {
                  color: hasVerifiedRouteDisclosure
                    ? colors.textSecondary
                    : colors.statusWarning,
                },
              ]}
            >
              •{' '}
              {hasVerifiedRouteDisclosure
                ? t('consent.detailRetentionVerified')
                : t('consent.detailUnverifiedTerms')}
            </Text>
            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
              • {t('consent.detailLocalManual')}
            </Text>
            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
              • {t('consent.contactEmailLabel', { email: PRIVACY_CONTACT_EMAIL })}
            </Text>

            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t('consent.privacyPolicyLink')}
              style={[
                styles.outlineBtn,
                {
                  borderColor: colors.glassBorder,
                  backgroundColor: colors.glassInner,
                  flexDirection: 'row',
                  gap: 6,
                  marginTop: SPACING.xs,
                },
              ]}
              onPress={() => {
                hapticLight();
                void handleOpenPrivacyPolicy();
              }}
            >
              <Text
                style={[styles.outlineBtnText, { color: colors.brandPrimary }]}
              >
                {t('consent.privacyPolicyLink')}
              </Text>
              <ExternalLink size={15} color={colors.brandPrimary} />
            </Pressable>

            {(hasValidAiConsent || aiConsentRevokePendingSave) && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  aiConsentRevokePendingSave
                    ? t('consent.retryWithdrawBtn')
                    : t('consent.withdrawBtn')
                }
                style={[
                  styles.outlineBtn,
                  {
                    borderColor: colors.statusOver,
                    backgroundColor: colors.glassInner,
                    marginTop: SPACING.xs,
                  },
                ]}
                onPress={() => {
                  hapticWarning();
                  void handleWithdrawAiConsent();
                }}
              >
                <Text
                  style={[styles.outlineBtnText, { color: colors.statusOver }]}
                >
                  {aiConsentRevokePendingSave
                    ? t('consent.retryWithdrawBtn')
                    : t('consent.withdrawBtn')}
                </Text>
              </Pressable>
            )}
          </View>
        );

      case 'dev':
        return (
          <View style={styles.sheetStack}>
            <View style={styles.quotaHeaderRow}>
              <View style={styles.flex}>
                {!hasValidAiConsent ? (
                  <Text
                    style={[styles.mutedText, { color: colors.textSecondary }]}
                  >
                    {t('consent.settingsQuotaDisabled')}
                  </Text>
                ) : quotaLoading ? (
                  <ActivityIndicator
                    size="small"
                    color={colors.brandPrimary}
                    style={{ alignSelf: 'flex-start' }}
                  />
                ) : quota ? (
                  <>
                    <Text
                      style={[
                        styles.rowLabel,
                        tabularNums(),
                        { color: colors.textPrimary },
                      ]}
                    >
                      {t('settings.quotaRemaining', {
                        remaining: quota.remaining,
                        dailyLimit: quota.dailyLimit,
                      })}
                    </Text>
                    {globalQuotaExhausted && (
                      <Text
                        style={[
                          styles.smallLabel,
                          { color: colors.statusOver },
                        ]}
                      >
                        {t('settings.globalQuotaExhaustedNotice')}
                      </Text>
                    )}
                    <Text
                      style={[
                        styles.smallLabel,
                        tabularNums(),
                        { color: colors.textSecondary },
                      ]}
                    >
                      {quotaResetLabel ?? quota.resetAt}
                    </Text>
                  </>
                ) : (
                  <Text
                    style={[styles.mutedText, { color: colors.textSecondary }]}
                  >
                    {quotaError ?? t('settings.quotaUnknown')}
                  </Text>
                )}
              </View>

              <Pressable
                disabled={!hasValidAiConsent}
                style={[
                  styles.smallOutlineBtn,
                  {
                    borderColor: colors.glassBorder,
                    backgroundColor: colors.glassInner,
                    opacity: hasValidAiConsent ? 1 : 0.45,
                  },
                ]}
                onPress={() => {
                  if (!hasValidAiConsent) {
                    return;
                  }
                  hapticLight();
                  void handleFetchQuota();
                }}
              >
                <Text style={[styles.chipText, { color: colors.textPrimary }]}>
                  {t('settings.checkQuotaBtn')}
                </Text>
              </Pressable>
            </View>

            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
              {t('settings.deviceIdLabel')}
            </Text>
            <Text
              selectable
              style={[
                styles.monoText,
                {
                  color: colors.textSecondary,
                  backgroundColor: colors.glassInner,
                  borderColor: colors.glassBorder,
                },
              ]}
            >
              {deviceId ?? '-'}
            </Text>

            <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>
              {t('settings.apiBaseUrlLabel')}
            </Text>
            <TextInput
              value={apiUrlDraft}
              onChangeText={setApiUrlDraft}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={t('settings.apiBaseUrlPlaceholder')}
              placeholderTextColor={colors.textSecondary}
              style={[
                styles.input,
                {
                  backgroundColor: colors.glassInner,
                  color: colors.textPrimary,
                  borderColor: colors.glassBorder,
                },
              ]}
            />

            <View style={styles.rowGap}>
              <Pressable
                style={[styles.smallPrimaryBtnWrap, styles.flex]}
                onPress={() => {
                  hapticMedium();
                  void handleSaveApiUrl();
                }}
              >
                <LinearGradient
                  colors={[colors.brandPrimary, colors.brandSecondary]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.smallPrimaryBtn}
                >
                  <Text
                    style={[
                      styles.primaryBtnText,
                      { color: colors.textInverse },
                    ]}
                  >
                    {t('settings.saveApiUrlBtn')}
                  </Text>
                </LinearGradient>
              </Pressable>

              <Pressable
                style={[
                  styles.smallOutlineBtn,
                  styles.flex,
                  {
                    borderColor: colors.glassBorder,
                    backgroundColor: colors.glassInner,
                  },
                ]}
                onPress={() => {
                  hapticLight();
                  void handleResetApiUrl();
                }}
              >
                <Text style={[styles.chipText, { color: colors.textPrimary }]}>
                  {t('settings.resetApiUrlBtn')}
                </Text>
              </Pressable>
            </View>
          </View>
        );

      case 'disclaimer':
        return <DisclaimerBox />;

      default:
        return null;
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <AmbientGlassBackdrop />
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <ScrollView
          contentContainerStyle={styles.container}
          showsVerticalScrollIndicator={false}
        >
          <BentoEntrance index={0}>
            <View style={styles.headerBlock}>
              <Text
                style={[TYPOGRAPHY.eyebrow, { color: colors.textSecondary }]}
              >
                {t('settings.eyebrow')}
              </Text>
              <Text
                style={[TYPOGRAPHY.pageTitle, { color: colors.textPrimary }]}
              >
                {t('settings.title')}
              </Text>
            </View>
          </BentoEntrance>

          {/* Status card: last backup + today's AI quota (UX Quick Wins #5) */}
          <BentoEntrance index={1}>
            <GlassCard variant="solid" radius={18} contentStyle={styles.statusCard}>
              <View style={styles.statusRow}>
                <View style={styles.statusCol}>
                  <Text
                    style={[
                      styles.smallLabel,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t('settings.statusLastBackup')}
                  </Text>
                  <Text
                    style={[
                      styles.statusValue,
                      tabularNums(),
                      {
                        color:
                          backupRelative.kind === 'never'
                            ? colors.statusWarning
                            : colors.textPrimary,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {backupRelativeLabel}
                  </Text>
                  {backupRelative.kind === 'never' && (
                    <Text
                      style={[
                        styles.statusHint,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t('settings.neverBackedUpHint')}
                    </Text>
                  )}
                </View>

                <View
                  style={[
                    styles.statusDivider,
                    { backgroundColor: dividerColor },
                  ]}
                />

                <View style={styles.statusCol}>
                  <Text
                    style={[
                      styles.smallLabel,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t('settings.statusQuotaToday')}
                  </Text>
                  <Text
                    style={[
                      styles.statusValue,
                      tabularNums(),
                      {
                        color:
                          hasValidAiConsent &&
                          (globalQuotaExhausted ||
                            (quota && isQuotaLow(quota.remaining)))
                            ? colors.statusWarning
                            : colors.textPrimary,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {!hasValidAiConsent
                      ? t('consent.settingsQuotaCardOff')
                      : globalQuotaExhausted
                        ? t('consent.settingsQuotaCardGlobalFull')
                        : quota
                          ? t('settings.quotaRemainingShort', {
                              remaining: quota.remaining,
                              dailyLimit: quota.dailyLimit,
                            })
                          : '—'}
                  </Text>
                  {!hasValidAiConsent ? (
                    <Text
                      style={[
                        styles.statusHint,
                        { color: colors.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {t('consent.settingsQuotaCardOffHint')}
                    </Text>
                  ) : quotaResetLabel ? (
                    <Text
                      style={[
                        styles.statusHint,
                        tabularNums(),
                        { color: colors.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {quotaResetLabel}
                    </Text>
                  ) : (
                    <Text
                      style={[
                        styles.statusHint,
                        { color: colors.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {t('consent.settingsQuotaHint')}
                    </Text>
                  )}
                </View>
              </View>

              <Pressable
                disabled={backupBusy !== null}
                accessibilityRole="button"
                accessibilityLabel={t('settings.backupNowBtn')}
                style={({ pressed }) => [
                  styles.primaryBtnWrap,
                  {
                    opacity: backupBusy !== null ? 0.6 : pressed ? 0.9 : 1,
                    transform: [{ scale: pressed ? 0.97 : 1 }],
                  },
                ]}
                onPress={() => {
                  hapticMedium();
                  void handleExportJson();
                }}
              >
                <LinearGradient
                  colors={[colors.brandPrimary, colors.brandSecondary]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.primaryBtn}
                >
                  {backupBusy === 'json' ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.textInverse}
                    />
                  ) : (
                    <Text
                      style={[
                        styles.primaryBtnText,
                        { color: colors.textInverse },
                      ]}
                    >
                      {t('settings.backupNowBtn')}
                    </Text>
                  )}
                </LinearGradient>
              </Pressable>
            </GlassCard>
          </BentoEntrance>

          {/* Compact Profile Header matching Direction A Demo */}
          <BentoEntrance index={2}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                hapticSelection();
                setActiveSheet('body');
              }}
              style={({ pressed }) => ({
                transform: [{ scale: pressed ? 0.985 : 1 }],
              })}
            >
              <GlassCard
                variant="hero"
                radius={20}
                contentStyle={styles.profileBanner}
              >
                <LinearGradient
                  colors={[colors.brandPrimary, colors.brandSecondary]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.profileAvatar}
                >
                  <Text style={styles.profileAvatarText}>C</Text>
                </LinearGradient>
                <View style={styles.profileInfoCol}>
                  <Text
                    style={[
                      styles.profileTitle,
                      { color: colors.textPrimary },
                    ]}
                    numberOfLines={1}
                  >
                    {profile.goalType === 'lose'
                      ? t('onboarding.goalLose')
                      : profile.goalType === 'gain'
                        ? t('onboarding.goalGain')
                        : t('onboarding.goalMaintain')}
                  </Text>
                  {currentStats && (
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        tabularNums(),
                        { color: colors.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {t('settings.profileSummary', {
                        bmr: currentStats.bmr,
                        tdee: currentStats.tdee,
                      })}
                    </Text>
                  )}
                </View>
                <ChevronRight size={19} color={colors.textSecondary} />
              </GlassCard>
            </Pressable>
          </BentoEntrance>

          {/* Unsaved AI consent withdrawal warning & persistent retry entry */}
          {aiConsentRevokePendingSave && (
            <BentoEntrance index={2}>
              <GlassCard
                variant="solid"
                radius={18}
                contentStyle={[styles.sheetStack, { padding: SPACING.md }]}
              >
                <Text style={[styles.smallLabel, { color: colors.statusOver }]}>
                  {t('consent.withdrawSaveFailedBanner')}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('consent.retryWithdrawBtn')}
                  style={[
                    styles.outlineBtn,
                    {
                      borderColor: colors.statusOver,
                      backgroundColor: colors.glassInner,
                    },
                  ]}
                  onPress={() => {
                    hapticWarning();
                    void handleWithdrawAiConsent();
                  }}
                >
                  <Text
                    style={[styles.outlineBtnText, { color: colors.statusOver }]}
                  >
                    {t('consent.retryWithdrawBtn')}
                  </Text>
                </Pressable>
              </GlassCard>
            </BentoEntrance>
          )}

          {/* iOS grouped rows on solid cards (UX Quick Wins #1) */}
          {groups.map((group, groupIdx) => (
            <BentoEntrance key={group.title} index={3 + groupIdx}>
              <View style={styles.groupBlock}>
                <Text
                  style={[
                    styles.groupHeaderLabel,
                    { color: colors.textSecondary },
                  ]}
                >
                  {group.title}
                </Text>
                <GlassCard variant="solid" radius={18} contentStyle={styles.groupCard}>
                  {group.rows.map((row, rowIdx) => (
                    <Pressable
                      key={row.key}
                      accessibilityRole={row.onPress ? 'link' : 'button'}
                      accessibilityLabel={row.onPress ? row.label : undefined}
                      onPress={() => {
                        hapticSelection();
                        if (row.onPress) {
                          row.onPress();
                        } else {
                          setActiveSheet(row.sheet);
                        }
                      }}
                      style={({ pressed }) => [
                        styles.settingRow,
                        rowIdx > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: dividerColor,
                        },
                        {
                          opacity: pressed ? 0.72 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.rowIconBadge,
                          { backgroundColor: row.tint },
                        ]}
                      >
                        {row.icon}
                      </View>
                      <Text
                        style={[
                          styles.settingRowLabel,
                          { color: colors.textPrimary },
                        ]}
                        numberOfLines={1}
                      >
                        {row.label}
                      </Text>
                      <Text
                        style={[
                          styles.settingRowValue,
                          tabularNums(),
                          { color: colors.textSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {row.value}
                      </Text>
                      {row.onPress ? (
                        <ExternalLink
                          size={16}
                          color={colors.textSecondary}
                          style={styles.rowChevron}
                        />
                      ) : (
                        <ChevronRight
                          size={17}
                          color={colors.textSecondary}
                          style={styles.rowChevron}
                        />
                      )}
                    </Pressable>
                  ))}
                </GlassCard>
              </View>
            </BentoEntrance>
          ))}
        </ScrollView>
      </SafeAreaView>

      {/* Aurora Liquid Glass Bottom Sheet Modal for Editing Any Row */}
      <Modal
        visible={activeSheet !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveSheet(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalRoot}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => {
              hapticLight();
              setActiveSheet(null);
            }}
          />
          <View style={styles.sheetContainer}>
            <GlassCard
              strong
              blurOnAndroid
              radius={26}
              contentStyle={styles.sheetCard}
            >
              <View
                style={[
                  styles.sheetHandle,
                  { backgroundColor: colors.borderSubtle },
                ]}
              />
              <View style={styles.sheetHeaderRow}>
                <Text
                  style={[
                    styles.sheetTitle,
                    { color: colors.textPrimary },
                  ]}
                >
                  {sheetTitle}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('common.done')}
                  onPress={() => {
                    hapticLight();
                    setActiveSheet(null);
                  }}
                  style={[
                    styles.sheetCloseBtn,
                    {
                      backgroundColor: colors.glassInner,
                      borderColor: colors.glassBorder,
                    },
                  ]}
                >
                  <X size={16} color={colors.textSecondary} />
                </Pressable>
              </View>

              <ScrollView
                style={styles.sheetScroll}
                contentContainerStyle={styles.sheetScrollContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {renderSheetBody()}
              </ScrollView>
            </GlassCard>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
    gap: 12,
    paddingBottom: 126,
  },
  headerBlock: {
    gap: 2,
    paddingHorizontal: 2,
  },
  statusCard: {
    paddingHorizontal: 15,
    paddingVertical: 14,
    gap: 12,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 14,
  },
  statusCol: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  statusDivider: {
    width: StyleSheet.hairlineWidth,
  },
  statusValue: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  statusHint: {
    fontSize: 12,
    lineHeight: 16,
  },
  profileBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    paddingVertical: 14,
    gap: 13,
  },
  profileAvatar: {
    width: 50,
    height: 50,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  profileAvatarText: {
    fontSize: 20,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  profileInfoCol: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  profileTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.25,
  },
  groupBlock: {
    gap: 7,
  },
  groupHeaderLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    paddingHorizontal: 6,
  },
  groupCard: {
    paddingVertical: 0,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 14,
    gap: 12,
  },
  rowIconBadge: {
    width: 33,
    height: 33,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  settingRowLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  settingRowValue: {
    fontSize: 13.5,
    fontWeight: '600',
    maxWidth: 150,
  },
  rowChevron: {
    opacity: 0.65,
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(8, 16, 28, 0.42)',
  },
  sheetContainer: {
    paddingHorizontal: 10,
    paddingBottom: Platform.OS === 'ios' ? 24 : 12,
    maxHeight: '86%',
  },
  sheetCard: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 18,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: RADII.pill,
    alignSelf: 'center',
    marginBottom: 12,
    opacity: 0.7,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.35,
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    maxHeight: 520,
  },
  sheetScrollContent: {
    paddingBottom: 8,
  },
  sheetStack: {
    gap: SPACING.sm + 2,
  },
  sheetStackTight: {
    gap: SPACING.sm,
  },
  mutedText: {
    fontSize: 13,
    lineHeight: 19,
  },
  targetsSummaryRow: {
    flexDirection: 'row',
    gap: 6,
  },
  targetBox: {
    alignItems: 'center',
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 9,
    paddingHorizontal: 4,
  },
  targetVal: {
    fontSize: 15,
    fontWeight: '800',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  rowLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  smallLabel: {
    fontSize: 12,
    fontWeight: '600',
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
  chip: {
    minWidth: 78,
    paddingVertical: 9,
    paddingHorizontal: 13,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listOption: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  primaryBtnWrap: {
    borderRadius: RADII.pill,
    overflow: 'hidden',
    marginTop: 4,
  },
  primaryBtn: {
    borderRadius: RADII.pill,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallPrimaryBtnWrap: {
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  smallPrimaryBtn: {
    borderRadius: RADII.pill,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  outlineBtn: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallOutlineBtn: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  reminderBlock: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  reminderTimeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepBtn: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  stepBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  reminderClock: {
    fontSize: 15,
    fontWeight: '700',
    minWidth: 48,
    textAlign: 'center',
  },
  quotaHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  monoText: {
    fontSize: 12,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    fontFamily: 'monospace',
  },
});
