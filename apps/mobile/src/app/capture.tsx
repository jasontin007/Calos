import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import {
  launchImageLibraryAsync,
  requestMediaLibraryPermissionsAsync,
} from 'expo-image-picker';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Camera,
  Image as ImageIcon,
  PenLine,
  RotateCcw,
  Sparkles,
  Zap,
  ZapOff,
} from 'lucide-react-native';
import type {
  FoodAnalysisResponse,
  LabelAnalysisResponse,
  MealItemDraft,
} from '@calos/shared';
import { AiConsentModal } from '../components/AiConsentModal';
import { AiScanningOverlay } from '../components/AiScanningOverlay';
import { AmbientGlassBackdrop } from '../components/AmbientGlassBackdrop';
import { BentoEntrance } from '../components/BentoEntrance';
import { GlassCard } from '../components/GlassCard';
import { LiquidGlassSurface } from '../components/LiquidGlassSurface';
import { StatusBanner, type StatusBannerKind } from '../components/StatusBanner';
import {
  ApiClientError,
  analyzePhoto,
  analyzeText,
  extractQuotaErrorScope,
} from '../services/api-client';
import {
  getProviderDisplayName,
  isAnyQuotaExhausted,
} from '../services/ai-consent';
import {
  buildManualFallbackDraft,
  InFlightRequestGuard,
} from '../services/capture-manual';
import {
  buildLabelItemDraft,
  defaultLabelPortionValue,
} from '../services/label-portion';
import {
  hapticLight,
  hapticMedium,
  hapticSelection,
} from '../services/haptics';
import {
  cleanupTempImage,
  prepareAiUploadImage,
} from '../services/image-service';
import { clampDateKeyToToday } from '../services/meal-datetime-picker';
import { useAppStore } from '../store/useAppStore';
import {
  buildEatenAtIso,
  useReviewDraftStore,
} from '../store/useReviewDraftStore';
import { useToastStore } from '../store/useToastStore';
import { useTheme } from '../theme/ThemeProvider';
import { MOTION_SPRING_SNAP, RADII, SPACING } from '../theme/tokens';

type CaptureMode = 'photo' | 'text';

const CAPTURE_MODES: readonly CaptureMode[] = ['photo', 'text'];

function mapApiErrorToBannerKind(error: ApiClientError): StatusBannerKind {
  switch (error.code) {
    case 'OFFLINE':
      return 'offline';
    case 'TIMEOUT':
      return 'timeout';
    case 'QUOTA_EXCEEDED':
      return extractQuotaErrorScope(error) === 'global'
        ? 'global_quota_exceeded'
        : 'quota_exceeded';
    case 'CONSENT_MISMATCH':
      return 'consent_mismatch';
    case 'RATE_LIMITED':
      return 'rate_limited';
    case 'PAYLOAD_TOO_LARGE':
      return 'payload_too_large';
    default:
      return 'server_error';
  }
}

function hasQuickChip(current: string, chip: string): boolean {
  const needle = chip.trim().toLowerCase();
  if (!needle) {
    return false;
  }
  return current.toLowerCase().includes(needle);
}

function toggleQuickChip(current: string, chip: string): string {
  const needle = chip.trim().toLowerCase();
  if (!needle) {
    return current;
  }
  const tokens = current
    .split(/[,，]/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const existingIdx = tokens.findIndex((part) => part.toLowerCase() === needle);
  if (existingIdx >= 0) {
    tokens.splice(existingIdx, 1);
    return tokens.join(', ');
  }
  if (hasQuickChip(current, chip)) {
    return current
      .replace(new RegExp(chip.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '')
      .replace(/[,，]\s*[,，]+/g, ', ')
      .replace(/^\s*[,，]\s*|\s*[,，]\s*$/g, '')
      .trim();
  }
  return tokens.length === 0 ? chip : `${tokens.join(', ')}, ${chip}`;
}

export default function CaptureScreen() {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const router = useRouter();
  const reducedMotion = useReducedMotion();

  const profile = useAppStore((s) => s.profile);
  const deviceId = useAppStore((s) => s.deviceId);
  const apiBaseUrl = useAppStore((s) => s.apiBaseUrl);
  const aiPrivacyConfig = useAppStore((s) => s.aiPrivacyConfig);
  const hasValidAiConsent = useAppStore((s) => s.hasValidAiConsent);
  const isAiAvailableForCurrentBackend = useAppStore(
    (s) => s.isAiAvailableForCurrentBackend
  );
  const grantAiConsent = useAppStore((s) => s.grantAiConsent);
  const revokeAiConsent = useAppStore((s) => s.revokeAiConsent);
  const deviceQuotaExhaustedResetAt = useAppStore(
    (s) => s.deviceQuotaExhaustedResetAt
  );
  const globalQuotaExhaustedResetAt = useAppStore(
    (s) => s.globalQuotaExhaustedResetAt
  );
  const markDeviceQuotaExhausted = useAppStore(
    (s) => s.markDeviceQuotaExhausted
  );
  const markGlobalQuotaExhausted = useAppStore(
    (s) => s.markGlobalQuotaExhausted
  );
  const selectedDateKey = useAppStore((s) => s.selectedDateKey);
  const setDraft = useReviewDraftStore((s) => s.setDraft);

  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const requestGuardRef = useRef(new InFlightRequestGuard());
  const manualNavLockRef = useRef(false);

  const [mode, setMode] = useState<CaptureMode>('photo');
  const [flash, setFlash] = useState<'off' | 'on'>('off');
  const [capturedUri, setCapturedUri] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [textInput, setTextInput] = useState('');
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [segmentPillWidth, setSegmentPillWidth] = useState(0);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [consentModalVisible, setConsentModalVisible] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);
  const [bannerError, setBannerError] = useState<{
    kind: StatusBannerKind;
    detail?: string | null;
  } | null>(null);

  const quotaExhausted = isAnyQuotaExhausted(
    deviceQuotaExhaustedResetAt,
    globalQuotaExhaustedResetAt
  );

  useFocusEffect(
    useCallback(() => {
      manualNavLockRef.current = false;
      return () => {
        requestGuardRef.current.cancel();
        setConsentSubmitting(false);
        setIsAnalyzing(false);
      };
    }, [])
  );

  useEffect(() => {
    return () => {
      requestGuardRef.current.cancel();
    };
  }, []);

  useEffect(() => {
    if (!hasValidAiConsent) {
      requestGuardRef.current.cancel();
      setConsentSubmitting(false);
      setIsAnalyzing(false);
    }
  }, [hasValidAiConsent, apiBaseUrl]);

  const segmentXSv = useSharedValue(0);
  const shutterScaleSv = useSharedValue(1);
  const shutterFlashSv = useSharedValue(0);

  useEffect(() => {
    if (segmentPillWidth <= 0) {
      return;
    }
    const targetX = CAPTURE_MODES.indexOf(mode) * segmentPillWidth;
    if (reducedMotion) {
      segmentXSv.value = withTiming(targetX, { duration: 120 });
    } else {
      segmentXSv.value = withSpring(targetX, MOTION_SPRING_SNAP);
    }
  }, [mode, segmentPillWidth, reducedMotion, segmentXSv]);

  useEffect(() => {
    return () => {
      cancelAnimation(segmentXSv);
      cancelAnimation(shutterScaleSv);
      cancelAnimation(shutterFlashSv);
    };
  }, [segmentXSv, shutterScaleSv, shutterFlashSv]);

  const handleSegmentLayout = (event: LayoutChangeEvent) => {
    const innerWidth = Math.max(0, Math.floor(event.nativeEvent.layout.width) - 8);
    const nextPillWidth = Math.floor(innerWidth / CAPTURE_MODES.length);
    if (nextPillWidth > 0 && nextPillWidth !== segmentPillWidth) {
      setSegmentPillWidth(nextPillWidth);
      segmentXSv.value = CAPTURE_MODES.indexOf(mode) * nextPillWidth;
    }
  };

  const segmentIndicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: segmentXSv.value }],
  }));

  const shutterScaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: shutterScaleSv.value }],
  }));

  const shutterFlashStyle = useAnimatedStyle(() => ({
    opacity: shutterFlashSv.value,
  }));

  const locale = profile?.locale ?? 'zh-TW';

  const quickChips = [
    t('capture.quickChips.skinless'),
    t('capture.quickChips.lessSugar'),
    t('capture.quickChips.halfPortion'),
    t('capture.quickChips.noRice'),
  ];

  const handleClose = useCallback(() => {
    hapticSelection();
    requestGuardRef.current.cancel();
    setConsentSubmitting(false);
    setIsAnalyzing(false);
    setConsentModalVisible(false);
    router.back();
  }, [router]);

  const handleTakePhoto = useCallback(async () => {
    if (!cameraRef.current || !isCameraReady || isAnalyzing) {
      return;
    }
    hapticMedium();
    setBannerError(null);
    if (!reducedMotion) {
      shutterFlashSv.value = 0.75;
      shutterFlashSv.value = withTiming(0, {
        duration: 240,
        easing: Easing.out(Easing.cubic),
      });
    }
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.85,
      });
      if (photo?.uri) {
        setCapturedUri(photo.uri);
      }
    } catch {
      setBannerError({ kind: 'server_error' });
    }
  }, [isCameraReady, isAnalyzing, reducedMotion, shutterFlashSv]);

  const handlePickFromAlbum = useCallback(async () => {
    if (isAnalyzing) {
      return;
    }
    hapticLight();
    setBannerError(null);
    try {
      const perm = await requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        return;
      }
      const result = await launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      });
      if (!result.canceled && result.assets && result.assets[0]?.uri) {
        setCapturedUri(result.assets[0].uri);
      }
    } catch {
      setBannerError({ kind: 'server_error' });
    }
  }, [isAnalyzing]);

  const handleManualFallback = useCallback(() => {
    if (manualNavLockRef.current) {
      return;
    }
    manualNavLockRef.current = true;
    hapticSelection();
    // Invalidate any pending consent write or slow in-flight AI request so a
    // delayed write or late response cannot start/overwrite the manual draft.
    requestGuardRef.current.cancel();
    setConsentSubmitting(false);
    setIsAnalyzing(false);
    setConsentModalVisible(false);

    setDraft(
      buildManualFallbackDraft({
        mode,
        photoNote: note,
        textInput,
        selectedDateKey,
        locale,
      })
    );
    router.push('/review' as never);
  }, [mode, note, textInput, selectedDateKey, setDraft, locale, router]);

  const navigateToReviewWithAnalysis = useCallback(
    (
      response: FoodAnalysisResponse,
      options: {
        tempPhotoUri: string | null;
        aiImageBase64: string | null;
        aiImageMimeType: 'image/jpeg' | null;
        userNote: string | null;
      }
    ) => {
      const items: MealItemDraft[] = response.items.map((item, idx) => ({
        name: item.name,
        portionLabel: item.portionLabel,
        estimatedGrams: item.estimatedGrams,
        quantityMultiplier: 1,
        baseCalories: item.calories,
        baseProteinG: item.proteinG,
        baseCarbsG: item.carbsG,
        baseFatG: item.fatG,
        baseSugarG: item.sugarG,
        baseSodiumMg: item.sodiumMg,
        sortOrder: idx,
      }));

      const now = new Date();
      const safeDateKey = clampDateKeyToToday(selectedDateKey, now);
      const eatenAt = buildEatenAtIso(safeDateKey, now);

      setDraft({
        mealTitle: response.mealTitle,
        mealType: response.suggestedMealType,
        dateKey: safeDateKey,
        eatenAt,
        sourceType: response.sourceKind,
        aiConfidence: response.confidence,
        aiCategory: response.category,
        aiAssumption: response.assumption ?? null,
        userNote: options.userNote,
        tempPhotoUri: options.tempPhotoUri,
        aiImageBase64: options.aiImageBase64,
        aiImageMimeType: options.aiImageMimeType,
        items,
      });

      router.push('/review' as never);
    },
    [selectedDateKey, setDraft, router]
  );

  const navigateToReviewWithLabel = useCallback(
    (
      label: LabelAnalysisResponse,
      options: {
        tempPhotoUri: string | null;
        aiImageBase64: string | null;
        aiImageMimeType: 'image/jpeg' | null;
        userNote: string | null;
      }
    ) => {
      const item = buildLabelItemDraft(
        label,
        defaultLabelPortionValue(label),
        locale
      );
      if (!item) {
        return;
      }
      const now = new Date();
      const safeDateKey = clampDateKeyToToday(selectedDateKey, now);
      const eatenAt = buildEatenAtIso(safeDateKey, now);
      setDraft({
        mealTitle: item.name,
        mealType: label.suggestedMealType,
        dateKey: safeDateKey,
        eatenAt,
        sourceType: 'photo_label',
        aiConfidence: label.confidence,
        aiCategory: 'packaged',
        aiAssumption: null,
        label,
        userNote: options.userNote,
        tempPhotoUri: options.tempPhotoUri,
        aiImageBase64: options.aiImageBase64,
        aiImageMimeType: options.aiImageMimeType,
        items: [item],
      });
      router.push('/review' as never);
    },
    [selectedDateKey, setDraft, router, locale]
  );

  const executeAnalyze = useCallback(
    async (existingPendingSeq?: number) => {
      const latest = useAppStore.getState();
      const latestQuotaExhausted = isAnyQuotaExhausted(
        latest.deviceQuotaExhaustedResetAt,
        latest.globalQuotaExhaustedResetAt
      );
      if (
        !latest.deviceId ||
        isAnalyzing ||
        latestQuotaExhausted ||
        !latest.hasValidAiConsent
      ) {
        return;
      }

      setBannerError(null);

      if (mode === 'photo') {
        if (!capturedUri) {
          return;
        }
        const started = requestGuardRef.current.begin(existingPendingSeq);
        if (!started) {
          return;
        }
        const { seq, signal } = started;
        setIsAnalyzing(true);
        let preparedTempUri: string | null = null;
        try {
          const prepared = await prepareAiUploadImage(capturedUri);
          preparedTempUri = prepared.tempUri;

          const liveBeforeFetch = useAppStore.getState();
          if (
            !requestGuardRef.current.isCurrent(seq) ||
            !liveBeforeFetch.hasValidAiConsent ||
            isAnyQuotaExhausted(
              liveBeforeFetch.deviceQuotaExhaustedResetAt,
              liveBeforeFetch.globalQuotaExhaustedResetAt
            )
          ) {
            await cleanupTempImage(preparedTempUri);
            return;
          }

          const trimmedNote = note.trim();
          const payload = {
            imageBase64: prepared.base64,
            mimeType: prepared.mimeType,
            note: trimmedNote.length > 0 ? trimmedNote : undefined,
            locale,
          };

          const response = await analyzePhoto(
            {
              apiBaseUrl: liveBeforeFetch.apiBaseUrl,
              deviceId: liveBeforeFetch.deviceId!,
              aiConsentGranted: liveBeforeFetch.hasValidAiConsent,
              aiProviderRouteId: liveBeforeFetch.aiPrivacyConfig.providerRouteId,
              aiDisclosureVersion:
                liveBeforeFetch.aiPrivacyConfig.disclosureVersion,
              signal,
            },
            payload
          );

          if (
            !requestGuardRef.current.isCurrent(seq) ||
            !useAppStore.getState().hasValidAiConsent
          ) {
            await cleanupTempImage(preparedTempUri);
            return;
          }

          if (response.resultType === 'label') {
            if (response.status === 'unclear') {
              await cleanupTempImage(preparedTempUri);
              setBannerError({
                kind: 'label_unclear',
                detail: response.notes ?? null,
              });
              return;
            }
            navigateToReviewWithLabel(response, {
              tempPhotoUri: prepared.tempUri,
              aiImageBase64: prepared.base64,
              aiImageMimeType: prepared.mimeType,
              userNote: trimmedNote.length > 0 ? trimmedNote : null,
            });
            return;
          }

          if (response.status === 'not_food') {
            await cleanupTempImage(preparedTempUri);
            setBannerError({ kind: 'not_food', detail: response.notes ?? null });
            return;
          }
          if (response.status === 'unclear') {
            await cleanupTempImage(preparedTempUri);
            setBannerError({ kind: 'unclear', detail: response.notes ?? null });
            return;
          }

          navigateToReviewWithAnalysis(response, {
            tempPhotoUri: prepared.tempUri,
            aiImageBase64: prepared.base64,
            aiImageMimeType: prepared.mimeType,
            userNote: trimmedNote.length > 0 ? trimmedNote : null,
          });
        } catch (error) {
          if (preparedTempUri) {
            await cleanupTempImage(preparedTempUri);
          }
          if (!requestGuardRef.current.isCurrent(seq)) {
            return;
          }
          if (error instanceof ApiClientError) {
            if (error.code === 'CONSENT_REQUIRED') {
              setConsentModalVisible(true);
              return;
            }
            if (error.code === 'CONSENT_MISMATCH') {
              void revokeAiConsent();
              setBannerError({ kind: 'consent_mismatch', detail: null });
              return;
            }
            if (error.code === 'QUOTA_EXCEEDED') {
              if (extractQuotaErrorScope(error) === 'global') {
                markGlobalQuotaExhausted(error.resetAt);
              } else {
                markDeviceQuotaExhausted(error.resetAt);
              }
            }
            const detail = error.resetAt
              ? t('settings.quotaResetAt', { resetAt: error.resetAt })
              : null;
            setBannerError({
              kind: mapApiErrorToBannerKind(error),
              detail,
            });
          } else {
            setBannerError({ kind: 'server_error' });
          }
        } finally {
          if (requestGuardRef.current.isCurrent(seq)) {
            requestGuardRef.current.finish(seq);
            setIsAnalyzing(false);
          }
        }
        return;
      }

      // Text AI mode
      const trimmedText = textInput.trim();
      if (!trimmedText) {
        return;
      }

      const started = requestGuardRef.current.begin(existingPendingSeq);
      if (!started) {
        return;
      }
      const { seq, signal } = started;
      setIsAnalyzing(true);
      try {
        const liveBeforeFetch = useAppStore.getState();
        if (
          !liveBeforeFetch.hasValidAiConsent ||
          isAnyQuotaExhausted(
            liveBeforeFetch.deviceQuotaExhaustedResetAt,
            liveBeforeFetch.globalQuotaExhaustedResetAt
          )
        ) {
          return;
        }

        const response = await analyzeText(
          {
            apiBaseUrl: liveBeforeFetch.apiBaseUrl,
            deviceId: liveBeforeFetch.deviceId!,
            aiConsentGranted: liveBeforeFetch.hasValidAiConsent,
            aiProviderRouteId: liveBeforeFetch.aiPrivacyConfig.providerRouteId,
            aiDisclosureVersion:
              liveBeforeFetch.aiPrivacyConfig.disclosureVersion,
            signal,
          },
          {
            text: trimmedText,
            locale,
          }
        );

        if (
          !requestGuardRef.current.isCurrent(seq) ||
          !useAppStore.getState().hasValidAiConsent
        ) {
          return;
        }

        if (response.status === 'not_food') {
          setBannerError({ kind: 'not_food', detail: response.notes ?? null });
          return;
        }
        if (response.status === 'unclear') {
          setBannerError({ kind: 'unclear', detail: response.notes ?? null });
          return;
        }

        navigateToReviewWithAnalysis(response, {
          tempPhotoUri: null,
          aiImageBase64: null,
          aiImageMimeType: null,
          userNote: trimmedText,
        });
      } catch (error) {
        if (!requestGuardRef.current.isCurrent(seq)) {
          return;
        }
        if (error instanceof ApiClientError) {
          if (error.code === 'CONSENT_REQUIRED') {
            setConsentModalVisible(true);
            return;
          }
          if (error.code === 'CONSENT_MISMATCH') {
            void revokeAiConsent();
            setBannerError({ kind: 'consent_mismatch', detail: null });
            return;
          }
          if (error.code === 'QUOTA_EXCEEDED') {
            if (extractQuotaErrorScope(error) === 'global') {
              markGlobalQuotaExhausted(error.resetAt);
            } else {
              markDeviceQuotaExhausted(error.resetAt);
            }
          }
          const detail = error.resetAt
            ? t('settings.quotaResetAt', { resetAt: error.resetAt })
            : error.code === 'TIMEOUT' || error.code === 'OFFLINE'
              ? t('capture.errors.textPreservedHint')
              : null;
          setBannerError({
            kind: mapApiErrorToBannerKind(error),
            detail,
          });
        } else {
          setBannerError({
            kind: 'server_error',
            detail: t('capture.errors.textPreservedHint'),
          });
        }
      } finally {
        if (requestGuardRef.current.isCurrent(seq)) {
          requestGuardRef.current.finish(seq);
          setIsAnalyzing(false);
        }
      }
    },
    [
      isAnalyzing,
      mode,
      capturedUri,
      note,
      locale,
      textInput,
      t,
      revokeAiConsent,
      markDeviceQuotaExhausted,
      markGlobalQuotaExhausted,
      navigateToReviewWithAnalysis,
      navigateToReviewWithLabel,
    ]
  );

  const handleAnalyze = useCallback(() => {
    if (!deviceId || isAnalyzing || quotaExhausted) {
      return;
    }
    if (mode === 'photo' && !capturedUri) {
      return;
    }
    if (mode === 'text' && textInput.trim().length === 0) {
      return;
    }
    if (!hasValidAiConsent) {
      setConsentModalVisible(true);
      return;
    }
    void executeAnalyze();
  }, [
    deviceId,
    isAnalyzing,
    quotaExhausted,
    mode,
    capturedUri,
    textInput,
    hasValidAiConsent,
    executeAnalyze,
  ]);

  const handleConsentAgree = useCallback(async () => {
    if (requestGuardRef.current.isConsentWriteInFlight()) {
      return;
    }
    setConsentSubmitting(true);
    let grantFailedWhileActive = false;
    try {
      const approved = await requestGuardRef.current.runConsentThenAction({
        grantConsent: async (opts) => {
          const ok = await grantAiConsent(opts);
          if (!ok && !opts?.signal?.aborted) {
            grantFailedWhileActive = true;
          }
          return ok;
        },
        isStillAllowed: () => {
          const latest = useAppStore.getState();
          return (
            latest.hasValidAiConsent &&
            !isAnyQuotaExhausted(
              latest.deviceQuotaExhaustedResetAt,
              latest.globalQuotaExhaustedResetAt
            )
          );
        },
        onApproved: async (pendingSeq) => {
          setConsentModalVisible(false);
          await executeAnalyze(pendingSeq);
        },
      });
      if (!approved && grantFailedWhileActive) {
        setConsentModalVisible(false);
        useToastStore.getState().showToast({
          message: t('errors.generic'),
          tone: 'warning',
          durationMs: 2800,
        });
      }
    } finally {
      setConsentSubmitting(false);
    }
  }, [grantAiConsent, executeAnalyze, t]);

  const handleConsentDismiss = useCallback(() => {
    requestGuardRef.current.cancel();
    setConsentSubmitting(false);
    setConsentModalVisible(false);
  }, []);

  const providerDisplayName = getProviderDisplayName(aiPrivacyConfig, locale);

  const hasAnalyzeInput =
    mode === 'text' ? textInput.trim().length > 0 : Boolean(capturedUri);
  const canAnalyze = !isAnalyzing && !quotaExhausted && hasAnalyzeInput;
  const manualFallbackLabel =
    mode === 'text' && textInput.trim().length > 0
      ? t('capture.manualFallbackKeepText')
      : t('capture.manualFallback');

  return (
    <View style={[styles.root, { backgroundColor: colors.bgCanvas }]}>
      <AmbientGlassBackdrop />
      <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.header}>
            <Pressable
              onPress={handleClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t('common.back')}
              style={({ pressed }) => ({
                transform: [{ scale: pressed ? 0.92 : 1 }],
              })}
            >
              <LiquidGlassSurface
                interactive
                radius={RADII.pill}
                fallbackBg={colors.lgOrbBg}
                fallbackBorder={colors.glassBorder}
                contentStyle={styles.headerIconPill}
              >
                <ArrowLeft size={20} color={colors.textPrimary} />
              </LiquidGlassSurface>
            </Pressable>

            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
              {t('capture.title')}
            </Text>

            <Pressable
              onPress={handleManualFallback}
              hitSlop={8}
              style={({ pressed }) => ({
                transform: [{ scale: pressed ? 0.95 : 1 }],
              })}
            >
              <GlassCard radius={RADII.pill} contentStyle={styles.manualBtn}>
                <PenLine size={13} color={colors.textPrimary} />
                <Text
                  style={[styles.manualBtnText, { color: colors.textPrimary }]}
                >
                  {t('review.manualBadge')}
                </Text>
              </GlassCard>
            </Pressable>
          </View>

          {!isAnalyzing && (
            <View style={styles.segmentWrapper}>
              <GlassCard
                radius={RADII.pill}
                contentStyle={styles.segmentContainer}
              >
                <View
                  onLayout={handleSegmentLayout}
                  style={styles.segmentTrack}
                >
                  {segmentPillWidth > 0 && (
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.segmentActivePill,
                        { width: segmentPillWidth },
                        segmentIndicatorStyle,
                      ]}
                    >
                      <LinearGradient
                        colors={[colors.brandPrimary, colors.brandSecondary]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={StyleSheet.absoluteFill}
                      />
                    </Animated.View>
                  )}

                  {CAPTURE_MODES.map((captureMode) => {
                    const active = mode === captureMode;
                    const ModeIcon =
                      captureMode === 'photo' ? Camera : Sparkles;
                    const labelKey =
                      captureMode === 'photo'
                        ? 'capture.modePhoto'
                        : 'capture.modeText';
                    return (
                      <Pressable
                        key={captureMode}
                        onPress={() => {
                          if (mode !== captureMode) {
                            hapticSelection();
                            requestGuardRef.current.cancel();
                            setConsentSubmitting(false);
                            setMode(captureMode);
                            setBannerError(null);
                          }
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        style={styles.segmentBtn}
                      >
                        <ModeIcon
                          size={16}
                          color={
                            active
                              ? colors.textInverse
                              : colors.textSecondary
                          }
                        />
                        <Text
                          style={[
                            styles.segmentText,
                            {
                              color: active
                                ? colors.textInverse
                                : colors.textSecondary,
                            },
                          ]}
                        >
                          {t(labelKey)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </GlassCard>
            </View>
          )}

          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {isAnalyzing ? (
              <BentoEntrance index={0}>
                <AiScanningOverlay
                  mode={mode}
                  photoUri={capturedUri}
                  textPreview={textInput.trim()}
                />
              </BentoEntrance>
            ) : (
              <>
                {bannerError && (
                  <StatusBanner
                    kind={bannerError.kind}
                    detail={bannerError.detail}
                    onManualFallback={handleManualFallback}
                    manualLabel={manualFallbackLabel}
                    canRetry={canAnalyze && hasValidAiConsent && !quotaExhausted}
                    onRetry={
                      canAnalyze && hasValidAiConsent && !quotaExhausted
                        ? () => void executeAnalyze()
                        : undefined
                    }
                    onDismiss={() => setBannerError(null)}
                  />
                )}

                {mode !== 'text' ? (
                  <View style={styles.sectionGap}>
                    {capturedUri ? (
                      <BentoEntrance index={0}>
                        <View
                          style={[
                            styles.previewBox,
                            {
                              backgroundColor: colors.glassSurface,
                              borderColor: colors.glassBorder,
                            },
                          ]}
                        >
                          <Image
                            source={{ uri: capturedUri }}
                            style={styles.previewImage}
                            resizeMode="cover"
                          />
                          <View
                            pointerEvents="none"
                            style={[
                              styles.cornerBracket,
                              styles.cornerTL,
                              { borderColor: colors.brandPrimary },
                            ]}
                          />
                          <View
                            pointerEvents="none"
                            style={[
                              styles.cornerBracket,
                              styles.cornerTR,
                              { borderColor: colors.brandPrimary },
                            ]}
                          />
                          <View
                            pointerEvents="none"
                            style={[
                              styles.cornerBracket,
                              styles.cornerBL,
                              { borderColor: colors.brandPrimary },
                            ]}
                          />
                          <View
                            pointerEvents="none"
                            style={[
                              styles.cornerBracket,
                              styles.cornerBR,
                              { borderColor: colors.brandPrimary },
                            ]}
                          />
                          <View style={styles.previewActionsOverlay}>
                            <Pressable
                              onPress={() => {
                                hapticLight();
                                setCapturedUri(null);
                                setBannerError(null);
                              }}
                              style={({ pressed }) => ({
                                transform: [{ scale: pressed ? 0.94 : 1 }],
                              })}
                            >
                              <GlassCard
                                strong
                                blurOnAndroid
                                radius={RADII.pill}
                                contentStyle={styles.overlayPill}
                              >
                                <RotateCcw
                                  size={15}
                                  color={colors.textPrimary}
                                />
                                <Text
                                  style={[
                                    styles.overlayPillText,
                                    { color: colors.textPrimary },
                                  ]}
                                >
                                  {t('capture.takePhoto')}
                                </Text>
                              </GlassCard>
                            </Pressable>

                            <Pressable
                              onPress={() => void handlePickFromAlbum()}
                              style={({ pressed }) => ({
                                transform: [{ scale: pressed ? 0.94 : 1 }],
                              })}
                            >
                              <GlassCard
                                strong
                                blurOnAndroid
                                radius={RADII.pill}
                                contentStyle={styles.overlayPill}
                              >
                                <ImageIcon
                                  size={15}
                                  color={colors.textPrimary}
                                />
                                <Text
                                  style={[
                                    styles.overlayPillText,
                                    { color: colors.textPrimary },
                                  ]}
                                >
                                  {t('capture.chooseAlbum')}
                                </Text>
                              </GlassCard>
                            </Pressable>
                          </View>
                        </View>
                      </BentoEntrance>
                    ) : permission?.granted ? (
                      <BentoEntrance index={0}>
                        <View
                          style={[
                            styles.cameraWrapper,
                            { borderColor: colors.glassBorder },
                          ]}
                        >
                          <CameraView
                            ref={cameraRef}
                            style={styles.camera}
                            facing="back"
                            flash={flash}
                            onCameraReady={() => setIsCameraReady(true)}
                          />
                          <View
                            pointerEvents="none"
                            style={[
                              styles.cornerBracket,
                              styles.cornerTL,
                              { borderColor: colors.brandPrimary },
                            ]}
                          />
                          <View
                            pointerEvents="none"
                            style={[
                              styles.cornerBracket,
                              styles.cornerTR,
                              { borderColor: colors.brandPrimary },
                            ]}
                          />
                          <View
                            pointerEvents="none"
                            style={[
                              styles.cornerBracket,
                              styles.cornerBL,
                              { borderColor: colors.brandPrimary },
                            ]}
                          />
                          <View
                            pointerEvents="none"
                            style={[
                              styles.cornerBracket,
                              styles.cornerBR,
                              { borderColor: colors.brandPrimary },
                            ]}
                          />
                          <Animated.View
                            pointerEvents="none"
                            style={[
                              StyleSheet.absoluteFill,
                              styles.shutterFlashOverlay,
                              shutterFlashStyle,
                            ]}
                          />

                          <View style={styles.cameraTopControls}>
                            <Pressable
                              onPress={() => {
                                hapticSelection();
                                setFlash((prev) =>
                                  prev === 'off' ? 'on' : 'off'
                                );
                              }}
                              style={({ pressed }) => [
                                styles.flashBtn,
                                {
                                  backgroundColor: 'rgba(15, 23, 42, 0.56)',
                                  borderColor: 'rgba(255, 255, 255, 0.24)',
                                  transform: [{ scale: pressed ? 0.94 : 1 }],
                                },
                              ]}
                            >
                              {flash === 'on' ? (
                                <Zap size={15} color="#FBBF24" />
                              ) : (
                                <ZapOff size={15} color="#FFFFFF" />
                              )}
                              <Text style={styles.flashText}>
                                {flash === 'on'
                                  ? t('capture.flashOn')
                                  : t('capture.flashOff')}
                              </Text>
                            </Pressable>
                          </View>

                          <View style={styles.cameraBottomBar}>
                            <Pressable
                              onPress={() => void handlePickFromAlbum()}
                              style={({ pressed }) => [
                                styles.albumCircleBtn,
                                {
                                  backgroundColor: 'rgba(15, 23, 42, 0.56)',
                                  borderColor: 'rgba(255, 255, 255, 0.24)',
                                  transform: [{ scale: pressed ? 0.92 : 1 }],
                                },
                              ]}
                              accessibilityRole="button"
                              accessibilityLabel={t('capture.chooseAlbum')}
                            >
                              <ImageIcon size={20} color="#FFFFFF" />
                            </Pressable>

                            <Animated.View style={shutterScaleStyle}>
                              <Pressable
                                onPress={() => void handleTakePhoto()}
                                onPressIn={() => {
                                  if (!reducedMotion && isCameraReady) {
                                    shutterScaleSv.value = withSpring(
                                      0.88,
                                      MOTION_SPRING_SNAP
                                    );
                                  }
                                }}
                                onPressOut={() => {
                                  if (!reducedMotion) {
                                    shutterScaleSv.value = withSpring(
                                      1,
                                      MOTION_SPRING_SNAP
                                    );
                                  }
                                }}
                                disabled={!isCameraReady}
                                style={[
                                  styles.shutterOuter,
                                  { opacity: !isCameraReady ? 0.6 : 1 },
                                ]}
                                accessibilityRole="button"
                                accessibilityLabel={t('capture.takePhoto')}
                              >
                                <View style={styles.shutterInner} />
                              </Pressable>
                            </Animated.View>

                            <View style={styles.cameraSpacer} />
                          </View>
                        </View>
                      </BentoEntrance>
                    ) : (
                      <BentoEntrance index={0}>
                        <GlassCard
                          radius={RADII.xxl}
                          contentStyle={styles.permissionCard}
                        >
                          <View
                            style={[
                              styles.permissionIconOrb,
                              { backgroundColor: colors.brandPrimarySoft },
                            ]}
                          >
                            <Camera size={28} color={colors.brandPrimary} />
                          </View>
                          <Text
                            style={[
                              styles.permissionTitle,
                              { color: colors.textPrimary },
                            ]}
                          >
                            {t('capture.permissionTitle')}
                          </Text>
                          <Text
                            style={[
                              styles.permissionBody,
                              { color: colors.textSecondary },
                            ]}
                          >
                            {t('capture.permissionBody')}
                          </Text>
                          <View style={styles.permissionActions}>
                            <Pressable
                              onPress={() => {
                                hapticSelection();
                                void requestPermission();
                              }}
                              style={({ pressed }) => [
                                styles.primaryBtnWrap,
                                {
                                  opacity: pressed ? 0.9 : 1,
                                  transform: [{ scale: pressed ? 0.96 : 1 }],
                                },
                              ]}
                            >
                              <LinearGradient
                                colors={[
                                  colors.brandPrimary,
                                  colors.brandSecondary,
                                ]}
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
                                  {t('capture.grantPermission')}
                                </Text>
                              </LinearGradient>
                            </Pressable>

                            <Pressable
                              onPress={() => void handlePickFromAlbum()}
                              style={({ pressed }) => [
                                styles.secondaryBtn,
                                {
                                  backgroundColor: colors.glassInner,
                                  borderColor: colors.glassBorder,
                                  transform: [{ scale: pressed ? 0.96 : 1 }],
                                },
                              ]}
                            >
                              <ImageIcon size={16} color={colors.textPrimary} />
                              <Text
                                style={[
                                  styles.secondaryBtnText,
                                  { color: colors.textPrimary },
                                ]}
                              >
                                {t('capture.chooseAlbum')}
                              </Text>
                            </Pressable>
                          </View>
                        </GlassCard>
                      </BentoEntrance>
                    )}

                    <BentoEntrance index={1}>
                      <GlassCard radius={RADII.xl} contentStyle={styles.noteCard}>
                        <Text
                          style={[
                            styles.labelHintText,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {t('capture.photoHint')}
                        </Text>
                        <TextInput
                          value={note}
                          onChangeText={setNote}
                          placeholder={t('capture.notePlaceholder')}
                          placeholderTextColor={colors.textSecondary}
                          maxLength={500}
                          style={[
                            styles.noteInput,
                            {
                              backgroundColor: colors.glassInner,
                              borderColor: colors.glassBorder,
                              color: colors.textPrimary,
                            },
                          ]}
                        />

                        <View style={styles.chipsWrap}>
                          {quickChips.map((chip) => {
                            const active = hasQuickChip(note, chip);
                            return (
                              <Pressable
                                key={chip}
                                onPress={() => {
                                  hapticSelection();
                                  setNote((prev) => toggleQuickChip(prev, chip));
                                }}
                                style={({ pressed }) => [
                                  styles.quickChip,
                                  {
                                    backgroundColor: active
                                      ? colors.brandSecondary
                                      : colors.glassInner,
                                    borderColor: active
                                      ? colors.brandSecondary
                                      : colors.glassBorder,
                                    transform: [{ scale: pressed ? 0.94 : 1 }],
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.quickChipText,
                                    {
                                      color: active
                                        ? colors.textInverse
                                        : colors.textPrimary,
                                    },
                                  ]}
                                >
                                  {active ? `✓ ${chip}` : `+ ${chip}`}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </GlassCard>
                    </BentoEntrance>
                  </View>
                ) : (
                  <View style={styles.sectionGap}>
                    <BentoEntrance index={0}>
                      <GlassCard radius={RADII.xl} contentStyle={styles.noteCard}>
                        <TextInput
                          value={textInput}
                          onChangeText={setTextInput}
                          placeholder={t('capture.textPlaceholder')}
                          placeholderTextColor={colors.textSecondary}
                          multiline
                          numberOfLines={5}
                          maxLength={1000}
                          textAlignVertical="top"
                          style={[
                            styles.textAreaInput,
                            {
                              backgroundColor: colors.glassInner,
                              borderColor: colors.glassBorder,
                              color: colors.textPrimary,
                            },
                          ]}
                        />

                        <View style={styles.chipsWrap}>
                          {quickChips.map((chip) => {
                            const active = hasQuickChip(textInput, chip);
                            return (
                              <Pressable
                                key={chip}
                                onPress={() => {
                                  hapticSelection();
                                  setTextInput((prev) =>
                                    toggleQuickChip(prev, chip)
                                  );
                                }}
                                style={({ pressed }) => [
                                  styles.quickChip,
                                  {
                                    backgroundColor: active
                                      ? colors.brandSecondary
                                      : colors.glassInner,
                                    borderColor: active
                                      ? colors.brandSecondary
                                      : colors.glassBorder,
                                    transform: [{ scale: pressed ? 0.94 : 1 }],
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.quickChipText,
                                    {
                                      color: active
                                        ? colors.textInverse
                                        : colors.textPrimary,
                                    },
                                  ]}
                                >
                                  {active ? `✓ ${chip}` : `+ ${chip}`}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </GlassCard>
                    </BentoEntrance>
                  </View>
                )}
              </>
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
            <Pressable
              onPress={() => {
                hapticMedium();
                void handleAnalyze();
              }}
              disabled={!canAnalyze}
              style={({ pressed }) => [
                styles.analyzeCtaWrap,
                {
                  opacity: pressed && canAnalyze ? 0.9 : 1,
                  transform: [{ scale: pressed && canAnalyze ? 0.97 : 1 }],
                },
              ]}
            >
              {canAnalyze ? (
                <LinearGradient
                  colors={[colors.brandPrimary, colors.brandSecondary]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.analyzeCta}
                >
                  <Sparkles size={18} color={colors.textInverse} />
                  <Text
                    style={[
                      styles.analyzeCtaText,
                      { color: colors.textInverse },
                    ]}
                  >
                    {t('capture.analyzeBtn')}
                  </Text>
                </LinearGradient>
              ) : (
                <View
                  style={[
                    styles.analyzeCta,
                    styles.analyzeCtaDisabled,
                    {
                      backgroundColor: colors.glassInner,
                      borderColor: colors.glassBorder,
                    },
                  ]}
                >
                  <Sparkles size={18} color={colors.textSecondary} />
                  <Text
                    style={[
                      styles.analyzeCtaText,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {isAnalyzing
                      ? t('capture.analyzing')
                      : quotaExhausted
                        ? t('capture.quotaExhaustedCta')
                        : t('capture.analyzeBtn')}
                  </Text>
                </View>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <AiConsentModal
        visible={consentModalVisible}
        providerName={providerDisplayName}
        providerRouteId={aiPrivacyConfig.providerRouteId}
        isVerifiedConfig={isAiAvailableForCurrentBackend}
        isSubmitting={consentSubmitting}
        onAgree={handleConsentAgree}
        onManual={handleManualFallback}
        onDismiss={handleConsentDismiss}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.xs,
    paddingBottom: SPACING.sm,
  },
  headerIconPill: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  manualBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
  },
  manualBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  segmentWrapper: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.xs,
  },
  segmentContainer: {
    padding: 0,
  },
  segmentTrack: {
    flexDirection: 'row',
    padding: 4,
    position: 'relative',
    alignItems: 'center',
  },
  segmentActivePill: {
    position: 'absolute',
    left: 4,
    top: 4,
    bottom: 4,
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: SPACING.sm + 1,
    zIndex: 1,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  sectionGap: {
    gap: SPACING.md,
  },
  cameraWrapper: {
    height: 340,
    borderRadius: RADII.xxl,
    overflow: 'hidden',
    borderWidth: 1,
    position: 'relative',
  },
  camera: {
    flex: 1,
  },
  cornerBracket: {
    position: 'absolute',
    width: 20,
    height: 20,
  },
  cornerTL: {
    top: 14,
    left: 14,
    borderTopWidth: 2.5,
    borderLeftWidth: 2.5,
    borderTopLeftRadius: 6,
  },
  cornerTR: {
    top: 14,
    right: 14,
    borderTopWidth: 2.5,
    borderRightWidth: 2.5,
    borderTopRightRadius: 6,
  },
  cornerBL: {
    bottom: 14,
    left: 14,
    borderBottomWidth: 2.5,
    borderLeftWidth: 2.5,
    borderBottomLeftRadius: 6,
  },
  cornerBR: {
    bottom: 14,
    right: 14,
    borderBottomWidth: 2.5,
    borderRightWidth: 2.5,
    borderBottomRightRadius: 6,
  },
  shutterFlashOverlay: {
    backgroundColor: '#FFFFFF',
  },
  cameraTopControls: {
    position: 'absolute',
    top: SPACING.md,
    right: SPACING.md,
  },
  flashBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  flashText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  cameraBottomBar: {
    position: 'absolute',
    bottom: SPACING.lg,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: SPACING.xl,
  },
  albumCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOuter: {
    width: 70,
    height: 70,
    borderRadius: RADII.pill,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  shutterInner: {
    width: 54,
    height: 54,
    borderRadius: RADII.pill,
    backgroundColor: '#FFFFFF',
  },
  cameraSpacer: {
    width: 44,
  },
  previewBox: {
    height: 300,
    borderRadius: RADII.xxl,
    overflow: 'hidden',
    borderWidth: 1,
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  previewActionsOverlay: {
    position: 'absolute',
    bottom: SPACING.md,
    left: SPACING.md,
    right: SPACING.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  overlayPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  overlayPillText: {
    fontSize: 13,
    fontWeight: '700',
  },
  permissionCard: {
    padding: SPACING.xl,
    alignItems: 'center',
    gap: SPACING.md,
  },
  permissionIconOrb: {
    width: 56,
    height: 56,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionTitle: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  permissionBody: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  permissionActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  primaryBtnWrap: {
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  primaryBtn: {
    paddingHorizontal: SPACING.lg + 4,
    paddingVertical: SPACING.md,
    borderRadius: RADII.pill,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  labelHintText: {
    fontSize: 13,
    lineHeight: 18,
  },
  noteCard: {
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  noteInput: {
    fontSize: 14,
    minHeight: 42,
    borderRadius: RADII.md,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  textAreaInput: {
    fontSize: 15,
    minHeight: 132,
    lineHeight: 22,
    borderRadius: RADII.md,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 2,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs + 2,
  },
  quickChip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  quickChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  footer: {
    padding: SPACING.lg,
    borderTopWidth: 1,
  },
  analyzeCtaWrap: {
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  analyzeCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.md + 3,
    borderRadius: RADII.pill,
  },
  analyzeCtaDisabled: {
    borderWidth: 1,
  },
  analyzeCtaText: {
    fontSize: 16,
    fontWeight: '700',
  },
});
