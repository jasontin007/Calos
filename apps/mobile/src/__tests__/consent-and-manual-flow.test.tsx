import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AI_CONSENT_ROUTE_HEADER,
  AI_DISCLOSURE_VERSION_HEADER,
  CURRENT_AI_DISCLOSURE_VERSION,
  PRIVACY_CONTACT_EMAIL,
  PUBLIC_PRIVACY_POLICY_URL,
  type FoodAnalysisResponse,
  type UserProfile,
} from '@calos/shared';

vi.mock('zustand', async () => {
  const actual = await vi.importActual<typeof import('zustand')>('zustand');
  const create = ((createState?: unknown) => {
    const build = (fn: import('zustand').StateCreator<unknown>) => {
      const store = actual.createStore<unknown>()(fn);
      store.getInitialState = store.getState;
      const useBoundStore = (selector?: (state: unknown) => unknown) =>
        actual.useStore(store, selector as (state: unknown) => unknown);
      return Object.assign(useBoundStore, store);
    };
    return createState
      ? build(createState as import('zustand').StateCreator<unknown>)
      : build;
  }) as typeof actual.create;

  return { ...actual, create };
});

const { alertSpy, linkingOpenUrlSpy } = vi.hoisted(() => ({
  alertSpy: vi.fn(),
  linkingOpenUrlSpy: vi.fn(async (_url: string) => {}),
}));

const capturedPressables: Array<{
  label?: string;
  disabled?: boolean;
  onPress?: () => void;
}> = [];

vi.mock('react-native', () => {
  const createPrimitive = (tag: string, name: string) => {
    return function MockRnPrimitive(props: Record<string, unknown>) {
      const { children, style, disabled, accessibilityLabel, onPress } = props;
      if (name === 'Pressable') {
        capturedPressables.push({
          label: accessibilityLabel ? String(accessibilityLabel) : undefined,
          disabled: Boolean(disabled),
          onPress: typeof onPress === 'function' ? (onPress as () => void) : undefined,
        });
      }
      const resolvedStyle =
        typeof style === 'function'
          ? (style as (s: { pressed: boolean }) => unknown)({ pressed: false })
          : style;
      void resolvedStyle;
      const resolvedChildren =
        typeof children === 'function'
          ? (children as (s: { pressed: boolean }) => React.ReactNode)({
              pressed: false,
            })
          : (children as React.ReactNode);
      return React.createElement(
        tag,
        {
          'data-rn': name,
          ...(disabled !== undefined ? { disabled: Boolean(disabled) } : {}),
          ...(accessibilityLabel ? { 'aria-label': String(accessibilityLabel) } : {}),
        },
        resolvedChildren
      );
    };
  };

  return {
    Platform: {
      OS: 'ios',
      select: <T,>(spec: { ios?: T; android?: T; default?: T }): T | undefined =>
        spec.ios ?? spec.default,
    },
    StyleSheet: {
      create: <T extends Record<string, unknown>>(styles: T): T => styles,
      absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      flatten: (style: unknown) =>
        Array.isArray(style)
          ? Object.assign({}, ...style.filter(Boolean))
          : (style ?? {}),
    },
    Alert: { alert: alertSpy },
    Linking: { openURL: linkingOpenUrlSpy },
    useColorScheme: () => 'light',
    View: createPrimitive('div', 'View'),
    Text: createPrimitive('span', 'Text'),
    Pressable: createPrimitive('button', 'Pressable'),
    ScrollView: createPrimitive('div', 'ScrollView'),
    ActivityIndicator: createPrimitive('div', 'ActivityIndicator'),
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? React.createElement('div', { 'data-rn': 'Modal' }, children) : null,
  };
});

vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'AnimatedView' }, children);
  return {
    default: { View: AnimatedView },
    Easing: { out: () => (v: number) => v, cubic: (v: number) => v },
    cancelAnimation: vi.fn(),
    useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
    useReducedMotion: () => true,
    useSharedValue: <T,>(initial: T) => React.useRef({ value: initial }).current,
    withDelay: (_d: number, v: unknown) => v,
    withSpring: (v: unknown) => v,
    withTiming: (v: unknown) => v,
  };
});

vi.mock('expo-blur', () => ({
  BlurView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-expo': 'BlurView' }, children),
}));

vi.mock('expo-linear-gradient', () => ({
  LinearGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-expo': 'LinearGradient' }, children),
}));

vi.mock('expo-haptics', () => ({
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  impactAsync: vi.fn(async () => {}),
  selectionAsync: vi.fn(async () => {}),
  notificationAsync: vi.fn(async () => {}),
}));

vi.mock('lucide-react-native', () => {
  const icon = (name: string) => () => React.createElement('svg', { 'data-icon': name });
  return {
    AlertCircle: icon('AlertCircle'),
    AlertTriangle: icon('AlertTriangle'),
    Ban: icon('Ban'),
    CameraOff: icon('CameraOff'),
    ChevronDown: icon('ChevronDown'),
    ChevronUp: icon('ChevronUp'),
    Clock: icon('Clock'),
    ExternalLink: icon('ExternalLink'),
    PenLine: icon('PenLine'),
    RefreshCw: icon('RefreshCw'),
    ShieldAlert: icon('ShieldAlert'),
    ShieldCheck: icon('ShieldCheck'),
    WifiOff: icon('WifiOff'),
  };
});

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: vi.fn() },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts && 'provider' in opts ? `${key}:${String(opts.provider)}` : key,
  }),
}));

vi.mock('../i18n', () => ({
  setAppLocale: vi.fn(async () => {}),
}));

import { AiConsentModal } from '../components/AiConsentModal';
import { StatusBanner } from '../components/StatusBanner';
import { runMigrations } from '../db/migrations';
import {
  createMeal,
  getMealById,
  getMealsByDate,
  updateMeal,
} from '../db/repositories/mealsRepo';
import { setAppMeta } from '../db/repositories/profileRepo';
import {
  AI_CONSENT_META_KEY,
  getActiveQuotaBlock,
  getProviderDisplayName,
  isAiPrivacyConfigVerifiedForBackend,
  isAnyQuotaExhausted,
  isConsentValidForTarget,
  isQuotaExhaustedActive,
  loadAiConsent,
  parseAiConsentRecord,
  resolveAiPrivacyConfig,
  saveAiConsentGranted,
  saveAiConsentRevoked,
  type VerifiedAiPrivacyConfig,
} from '../services/ai-consent';
import {
  ApiClientError,
  analyzeLabel,
  analyzePhoto,
  analyzeRefine,
  analyzeText,
  fetchQuota,
} from '../services/api-client';
import {
  buildManualFallbackDraft,
  InFlightRequestGuard,
  MAX_MANUAL_NOTE_LENGTH,
  resolveManualNoteForMode,
} from '../services/capture-manual';
import { applyPickerConfirm } from '../services/meal-datetime-picker';
import { useAppStore } from '../store/useAppStore';
import { ThemeProvider } from '../theme/ThemeProvider';
import { createInMemoryTestDb, type TestDbHandle } from './sqlite-test-adapter';

const BACKEND_A = 'https://calos-a.example.run.app';
const BACKEND_B = 'https://calos-b.example.run.app';

const TEST_PROFILE: UserProfile = {
  id: 1,
  gender: 'male',
  age: 30,
  heightCm: 175,
  weightKg: 70,
  targetWeightKg: null,
  activityLevel: 'moderate',
  goalType: 'maintain',
  weeklyRateKg: 0.5,
  targetCalories: 2200,
  targetProteinG: 140,
  targetCarbsG: 250,
  targetFatG: 70,
  isManualOverride: false,
  unitSystem: 'metric',
  locale: 'zh-TW',
  themeMode: 'light',
  onboardingCompleted: true,
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const VERIFIED_CONFIG_A: VerifiedAiPrivacyConfig = resolveAiPrivacyConfig({
  EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: BACKEND_A,
  EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
  EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
  EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
});

const SAMPLE_MEAL: FoodAnalysisResponse = {
  resultType: 'food',
  status: 'ok',
  sourceKind: 'text_ai',
  mealTitle: '叉燒飯',
  suggestedMealType: 'lunch',
  confidence: 'medium',
  category: 'rice_noodle',
  items: [
    {
      name: '叉燒飯',
      portionLabel: '1 碟',
      estimatedGrams: 400,
      calories: 650,
      proteinG: 28,
      carbsG: 80,
      fatG: 22,
      sugarG: null,
      sodiumMg: null,
    },
  ],
  totalCalories: 650,
  totalProteinG: 28,
  totalCarbsG: 80,
  totalFatG: 22,
  totalSugarG: null,
  totalSodiumMg: null,
};

describe('Blockers ② & ③: Verified consent binding, arbitrary provider rejection, URL switch & bilingual disclosures', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    capturedPressables.length = 0;
    linkingOpenUrlSpy.mockReset();
    linkingOpenUrlSpy.mockResolvedValue(undefined);
    alertSpy.mockReset();
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
  });

  afterEach(() => {
    handle.close();
    vi.restoreAllMocks();
  });

  it('rejects arbitrary non-empty provider names, unverified account terms, and legacy consent records', async () => {
    // Arbitrary non-empty provider name cannot unlock AI
    const arbitrary = resolveAiPrivacyConfig({
      EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: BACKEND_A,
      EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'Some Arbitrary Provider',
      EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
      EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
    });
    expect(arbitrary.providerRouteId).toBeNull();
    expect(isAiPrivacyConfigVerifiedForBackend(arbitrary, BACKEND_A)).toBe(false);

    // Unverified account terms keeps real AI disabled even for valid OpenRouter route
    const unverifiedTerms = resolveAiPrivacyConfig({
      EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: BACKEND_A,
      EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
      EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
      EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'false',
    });
    expect(isAiPrivacyConfigVerifiedForBackend(unverifiedTerms, BACKEND_A)).toBe(false);

    // Outdated disclosure version keeps real AI disabled
    const oldVersion = resolveAiPrivacyConfig({
      EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: BACKEND_A,
      EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
      EXPO_PUBLIC_AI_DISCLOSURE_VERSION: '2025-01-01-v1',
      EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
    });
    expect(isAiPrivacyConfigVerifiedForBackend(oldVersion, BACKEND_A)).toBe(false);

    // Legacy consent record (missing backendUrl / providerRouteId / disclosureVersion) is rejected
    await setAppMeta(
      handle.client,
      AI_CONSENT_META_KEY,
      JSON.stringify({
        granted: true,
        providerName: 'OpenRouter',
        updatedAt: '2026-12-28T00:00:00.000Z',
      })
    );
    const loadedLegacy = await loadAiConsent(handle.client);
    expect(loadedLegacy).toBeNull();
    expect(isConsentValidForTarget(loadedLegacy, VERIFIED_CONFIG_A, BACKEND_A)).toBe(false);

    // Missing EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL MUST NOT fall back to general EXPO_PUBLIC_API_BASE_URL
    const prevApiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
    process.env.EXPO_PUBLIC_API_BASE_URL = BACKEND_A;
    try {
      const missingVerifiedUrl = resolveAiPrivacyConfig({
        EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
        EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
        EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
      });
      expect(missingVerifiedUrl.verifiedBackendUrl).toBeNull();
      expect(isAiPrivacyConfigVerifiedForBackend(missingVerifiedUrl, BACKEND_A)).toBe(
        false
      );
    } finally {
      if (prevApiBaseUrl === undefined) {
        delete process.env.EXPO_PUBLIC_API_BASE_URL;
      } else {
        process.env.EXPO_PUBLIC_API_BASE_URL = prevApiBaseUrl;
      }
    }

    // Valid consent binds to backendUrl + providerRouteId + disclosureVersion
    const saved = await saveAiConsentGranted(handle.client, {
      backendUrl: `${BACKEND_A}/`,
      providerRouteId: 'openrouter_qwen3_vl_235b',
      disclosureVersion: CURRENT_AI_DISCLOSURE_VERSION,
    });
    expect(isConsentValidForTarget(saved, VERIFIED_CONFIG_A, BACKEND_A)).toBe(true);
    // Changing backend URL invalidates consent immediately
    expect(isConsentValidForTarget(saved, VERIFIED_CONFIG_A, BACKEND_B)).toBe(false);
    // Route without verified app disclosure (google_gemini_api) is disabled in app and refuses consent
    const geminiConfig = resolveAiPrivacyConfig({
      EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: BACKEND_A,
      EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'google_gemini_api',
      EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
      EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
    });
    expect(geminiConfig.providerRouteId).toBeNull();
    expect(getProviderDisplayName(geminiConfig, 'zh-TW')).toBeNull();
    expect(isAiPrivacyConfigVerifiedForBackend(geminiConfig, BACKEND_A)).toBe(false);
    expect(isConsentValidForTarget(saved, geminiConfig, BACKEND_A)).toBe(false);
    await expect(
      saveAiConsentGranted(handle.client, {
        backendUrl: BACKEND_A,
        providerRouteId: 'google_gemini_api',
        disclosureVersion: CURRENT_AI_DISCLOSURE_VERSION,
      })
    ).rejects.toThrow(/verified app disclosure/i);
    expect(
      parseAiConsentRecord(
        JSON.stringify({
          granted: true,
          backendUrl: BACKEND_A,
          providerRouteId: 'google_gemini_api',
          disclosureVersion: CURRENT_AI_DISCLOSURE_VERSION,
          updatedAt: '2026-12-29T00:00:00.000Z',
        })
      )
    ).toBeNull();
    // Outdated stored disclosure version invalidates consent
    expect(
      isConsentValidForTarget(
        parseAiConsentRecord(
          JSON.stringify({ ...saved, disclosureVersion: '2026-01-01-old' })
        ),
        VERIFIED_CONFIG_A,
        BACKEND_A
      )
    ).toBe(false);

    await saveAiConsentRevoked(handle.client);
    expect(
      isConsentValidForTarget(await loadAiConsent(handle.client), VERIFIED_CONFIG_A, BACKEND_A)
    ).toBe(false);
  });

  it('invalidates consent immediately when apiBaseUrl changes from A to B in real useAppStore and sends zero requests to B', async () => {
    const fetchSpy = vi.fn(async () => new Response('{}', { status: 200 }));

    useAppStore.getState().initialize({
      db: handle.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
    });

    const granted = await useAppStore.getState().grantAiConsent();
    expect(granted).toBe(true);
    expect(useAppStore.getState().hasValidAiConsent).toBe(true);

    // Switch backend URL from A -> B
    await useAppStore.getState().setApiBaseUrl(BACKEND_B);
    expect(useAppStore.getState().apiBaseUrl).toBe(BACKEND_B);
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect(useAppStore.getState().isAiAvailableForCurrentBackend).toBe(false);

    // Cannot grant consent on unverified URL B
    expect(await useAppStore.getState().grantAiConsent()).toBe(false);

    // Calling api-client with store state sends ZERO network calls to B
    const state = useAppStore.getState();
    await expect(
      fetchQuota({
        apiBaseUrl: state.apiBaseUrl,
        deviceId: state.deviceId!,
        aiConsentGranted: state.hasValidAiConsent,
        aiProviderRouteId: state.aiPrivacyConfig.providerRouteId,
        aiDisclosureVersion: state.aiPrivacyConfig.disclosureVersion,
        fetchFn: fetchSpy as unknown as typeof fetch,
      })
    ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('guarantees zero network calls when unconsented or missing verified route/version on remote backend, and attaches exact consent headers when consented', async () => {
    const fetchSpy = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            dailyLimit: 10,
            used: 1,
            remaining: 9,
            resetAt: '2026-12-30T00:00:00.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );

    const blockedConfigs = [
      { apiBaseUrl: BACKEND_A, deviceId: 'dev-1', fetchFn: fetchSpy as unknown as typeof fetch },
      {
        apiBaseUrl: BACKEND_A,
        deviceId: 'dev-1',
        aiConsentGranted: true,
        // Missing verified route & disclosure version on remote backend -> fail closed!
        fetchFn: fetchSpy as unknown as typeof fetch,
      },
      {
        apiBaseUrl: BACKEND_A,
        deviceId: 'dev-1',
        aiConsentGranted: true,
        aiProviderRouteId: 'openrouter_qwen3_vl_235b' as const,
        aiDisclosureVersion: 'outdated-v0',
        fetchFn: fetchSpy as unknown as typeof fetch,
      },
      {
        apiBaseUrl: BACKEND_A,
        deviceId: 'dev-1',
        aiConsentGranted: true,
        // Undisclosed app route (google_gemini_api) must be blocked by mobile client too
        aiProviderRouteId: 'google_gemini_api' as const,
        aiDisclosureVersion: CURRENT_AI_DISCLOSURE_VERSION,
        fetchFn: fetchSpy as unknown as typeof fetch,
      },
    ];

    for (const cfg of blockedConfigs) {
      await expect(
        analyzePhoto(cfg, { imageBase64: 'abc', mimeType: 'image/jpeg', locale: 'zh-TW' })
      ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
      await expect(
        analyzeLabel(cfg, { imageBase64: 'abc', mimeType: 'image/jpeg', locale: 'zh-TW' })
      ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
      await expect(
        analyzeText(cfg, { text: '叉燒飯', locale: 'zh-TW' })
      ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
      await expect(
        analyzeRefine(cfg, { currentMeal: SAMPLE_MEAL, instruction: '少飯', locale: 'zh-TW' })
      ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
      await expect(fetchQuota(cfg)).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    }
    expect(fetchSpy).not.toHaveBeenCalled();

    // Valid remote call attaches exact consent route & disclosure version headers
    await fetchQuota({
      apiBaseUrl: BACKEND_A,
      deviceId: 'dev-1',
      aiConsentGranted: true,
      aiProviderRouteId: 'openrouter_qwen3_vl_235b',
      aiDisclosureVersion: CURRENT_AI_DISCLOSURE_VERSION,
      fetchFn: fetchSpy as unknown as typeof fetch,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const callInit = (fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1];
    const headers = callInit.headers as Record<string, string>;
    expect(headers[AI_CONSENT_ROUTE_HEADER]).toBe('openrouter_qwen3_vl_235b');
    expect(headers[AI_DISCLOSURE_VERSION_HEADER]).toBe(CURRENT_AI_DISCLOSURE_VERSION);
  });

  it('verifies bilingual disclosures cover device ID scope, refine photo re-send, safety exception, deletion/withdrawal, and no fake contact info', () => {
    const zh = JSON.parse(
      readFileSync(new URL('../i18n/zh-TW.json', import.meta.url), 'utf8')
    ) as { consent: Record<string, string>; review: Record<string, string> };
    const en = JSON.parse(
      readFileSync(new URL('../i18n/en.json', import.meta.url), 'utf8')
    ) as { consent: Record<string, string>; review: Record<string, string> };

    expect(zh.consent.bodyWithProvider).toContain('唔扣每日 AI 分析次數');
    expect(zh.consent.detailData).toContain('不轉交 AI 供應商');
    expect(zh.consent.detailData).toContain('Upstash Redis');
    expect(zh.consent.detailData).toContain('不會扣減每日 AI 分析次數');
    expect(zh.consent.detailProviderKnown).not.toContain('→ {{provider}}');
    expect(zh.consent.detailRefineData).toContain('現有餐點明細');
    expect(zh.consent.detailRefineData).toContain('草稿相片');
    expect(zh.consent.detailRetentionVerified).toContain('CSAM');
    expect(zh.consent.detailLocalManual).toContain('5 秒復原');
    expect(zh.review.refinePhotoAttachNotice).toContain('草稿相片');
    expect(zh.review.refineSavedPhotoAttachNotice).toContain('已儲存嘅相片');

    expect(en.consent.bodyWithProvider).toContain(
      'without deducting from your daily AI analysis quota'
    );
    expect(en.consent.detailData).toContain('never sent to AI providers');
    expect(en.consent.detailData).toContain('Upstash Redis');
    expect(en.consent.detailData).toContain(
      'without deducting from your daily AI analysis quota'
    );
    expect(en.consent.detailProviderKnown).not.toContain('→ {{provider}}');
    expect(en.consent.detailRefineData).toContain('draft photo');
    expect(en.consent.detailRefineData).toContain('saved meal photo');
    expect(en.consent.detailRetentionVerified).toContain('CSAM');
    expect(en.consent.detailLocalManual).toContain('5-second undo');
    expect(en.review.refinePhotoAttachNotice).toContain('draft photo');
    expect(en.review.refineSavedPhotoAttachNotice).toContain('saved photo');

    const policyDraft = readFileSync(
      new URL('../../../../docs/PRIVACY_POLICY_DRAFT.md', import.meta.url),
      'utf8'
    );
    const policyHtml = readFileSync(
      new URL('../../../../docs/privacy/index.html', import.meta.url),
      'utf8'
    );
    for (const text of [
      zh.consent.detailRetentionVerified,
      en.consent.detailRetentionVerified,
      policyDraft,
      policyHtml,
    ]) {
      expect(text).toContain('CSAM');
      expect(text).not.toContain('illegal-content');
      expect(text).not.toContain('illegal content');
      expect(text).not.toContain('違法內容');
      expect(text).not.toContain('real-time CSAM');
      expect(text).not.toContain('即時 CSAM');
    }
    for (const doc of [policyDraft, policyHtml]) {
      expect(doc).toContain(CURRENT_AI_DISCLOSURE_VERSION);
      expect(doc).toContain(PUBLIC_PRIVACY_POLICY_URL);
      expect(doc).toContain(PRIVACY_CONTACT_EMAIL);
      expect(doc).toContain('Upstash');
      expect(doc).toContain('OpenRouter');
      expect(doc).toContain('DeepInfra');
      expect(doc).toContain('Parasail');
      expect(doc).toContain('qwen/qwen3-vl-235b-a22b-instruct');
      expect(doc).toContain('CSAM');
      expect(doc).not.toContain('TODO');
      expect(doc).not.toContain('Verification status notice');
      expect(doc).not.toContain('example.com');
    }
  });

  it('opens public privacy policy URL from AiConsentModal and alerts cleanly on open failure', async () => {
    const verifiedLabel = getProviderDisplayName(VERIFIED_CONFIG_A, 'zh-TW');
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <AiConsentModal
          visible
          providerName={verifiedLabel}
          isVerifiedConfig
          onAgree={() => {}}
          onManual={() => {}}
        />
      </ThemeProvider>
    );

    const policyBtn = capturedPressables.find((p) => p.label === 'consent.privacyPolicyLink');
    expect(policyBtn?.onPress).toBeTypeOf('function');
    policyBtn!.onPress!();
    await new Promise((r) => setTimeout(r, 0));
    expect(linkingOpenUrlSpy).toHaveBeenCalledWith(PUBLIC_PRIVACY_POLICY_URL);
    expect(alertSpy).not.toHaveBeenCalled();

    linkingOpenUrlSpy.mockRejectedValueOnce(new Error('No browser available'));
    policyBtn!.onPress!();
    await new Promise((r) => setTimeout(r, 0));
    expect(alertSpy).toHaveBeenCalledWith(
      'consent.privacyPolicyLink',
      'consent.privacyPolicyOpenFailed'
    );
  });

  it('renders AiConsentModal with single-flight double-tap protection and disables Agree when unverified', async () => {
    let resolveAgree!: () => void;
    const onAgree = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAgree = resolve;
        })
    );
    const onManual = vi.fn();

    const verifiedLabel = getProviderDisplayName(VERIFIED_CONFIG_A, 'zh-TW');
    const knownMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <AiConsentModal
          visible
          providerName={verifiedLabel}
          isVerifiedConfig
          onAgree={onAgree}
          onManual={onManual}
        />
      </ThemeProvider>
    );
    expect(knownMarkup).toContain('consent.title');
    expect(knownMarkup).toContain('consent.agreeAndAnalyze');
    expect(knownMarkup).not.toContain('disabled=""');

    // Rapid double-tap on captured real Agree button only fires onAgree ONCE
    const agreeBtn = capturedPressables.find((p) => p.label === 'consent.agreeAndAnalyze');
    expect(agreeBtn?.onPress).toBeTypeOf('function');
    agreeBtn!.onPress!();
    agreeBtn!.onPress!();
    agreeBtn!.onPress!();
    expect(onAgree).toHaveBeenCalledTimes(1);
    resolveAgree();

    // Unverified config disables Agree button (no false promise)
    const unverifiedMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="dark">
        <AiConsentModal
          visible
          providerName={verifiedLabel}
          providerRouteId="openrouter_qwen3_vl_235b"
          isVerifiedConfig={false}
          onAgree={() => {}}
          onManual={() => {}}
        />
      </ThemeProvider>
    );
    expect(unverifiedMarkup).toContain('consent.bodyUnknownProvider');
    expect(unverifiedMarkup).toContain('disabled=""');

    // Undisclosed route (google_gemini_api) disables Agree even if caller passes isVerifiedConfig=true,
    // never renders OpenRouter-specific terms, and keeps Manual Entry enabled
    const geminiModalMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <AiConsentModal
          visible
          providerName="Google Gemini API"
          providerRouteId="google_gemini_api"
          isVerifiedConfig
          onAgree={() => {}}
          onManual={() => {}}
        />
      </ThemeProvider>
    );
    expect(geminiModalMarkup).toContain('consent.bodyUnknownProvider');
    expect(geminiModalMarkup).not.toContain('consent.bodyWithProvider');
    expect(geminiModalMarkup).not.toContain('consent.detailRetentionVerified');
    expect(geminiModalMarkup).not.toContain('consent.detailProviderKnown');
    expect(geminiModalMarkup).toContain('consent.manualEntry');
    expect(geminiModalMarkup).toContain('disabled=""');
  });
});

describe('Blocker ④: Separate device & global quota exhaustion, settings sync & withdrawal safety, expiry recovery', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
    useAppStore.getState().initialize({
      db: handle.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
    });
  });

  afterEach(() => {
    handle.close();
  });

  it('keeps global quota block active across device-only quota checks and consent withdrawal, and recovers after resetAt', async () => {
    const futureReset = new Date(Date.now() + 3_600_000).toISOString();
    const pastReset = new Date(Date.now() - 60_000).toISOString();

    await useAppStore.getState().grantAiConsent();
    useAppStore.getState().markGlobalQuotaExhausted(futureReset);

    expect(
      getActiveQuotaBlock(
        useAppStore.getState().deviceQuotaExhaustedResetAt,
        useAppStore.getState().globalQuotaExhaustedResetAt
      )
    ).toBe('global');

    // Device-only /quota response showing remaining=9 MUST NOT clear global block
    useAppStore.getState().syncQuotaFromResponse({
      dailyLimit: 10,
      used: 1,
      remaining: 9,
      resetAt: futureReset,
    });
    expect(useAppStore.getState().globalQuotaExhaustedResetAt).toBe(futureReset);
    expect(
      isAnyQuotaExhausted(
        useAppStore.getState().deviceQuotaExhaustedResetAt,
        useAppStore.getState().globalQuotaExhaustedResetAt
      )
    ).toBe(true);

    // Authoritative /quota with globalExhausted=true keeps global block active
    useAppStore.getState().syncQuotaFromResponse({
      dailyLimit: 10,
      used: 1,
      remaining: 9,
      resetAt: futureReset,
      globalDailyLimit: 1,
      globalUsed: 1,
      globalRemaining: 0,
      globalExhausted: true,
    });
    expect(useAppStore.getState().globalQuotaExhaustedResetAt).toBe(futureReset);

    // Withdrawing consent MUST NOT clear device or global quota blocks
    useAppStore.getState().markDeviceQuotaExhausted(futureReset);
    await useAppStore.getState().revokeAiConsent();
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect(useAppStore.getState().deviceQuotaExhaustedResetAt).toBe(futureReset);
    expect(useAppStore.getState().globalQuotaExhaustedResetAt).toBe(futureReset);

    // Authoritative /quota confirming globalRemaining > 0 clears global block
    useAppStore.getState().syncQuotaFromResponse({
      dailyLimit: 10,
      used: 1,
      remaining: 9,
      resetAt: futureReset,
      globalDailyLimit: 100,
      globalUsed: 5,
      globalRemaining: 95,
      globalExhausted: false,
    });
    expect(useAppStore.getState().globalQuotaExhaustedResetAt).toBeNull();
    expect(useAppStore.getState().deviceQuotaExhaustedResetAt).toBeNull();

    // Expiry after resetAt automatically unblocks without needing any network call
    useAppStore.getState().markGlobalQuotaExhausted(pastReset);
    useAppStore.getState().markDeviceQuotaExhausted(pastReset);
    expect(
      isAnyQuotaExhausted(
        useAppStore.getState().deviceQuotaExhaustedResetAt,
        useAppStore.getState().globalQuotaExhaustedResetAt
      )
    ).toBe(false);
    expect(isQuotaExhaustedActive(pastReset)).toBe(false);
  });

  it('suppresses retry button in StatusBanner on quota_exceeded, global_quota_exceeded, and consent_mismatch', () => {
    for (const kind of [
      'quota_exceeded',
      'global_quota_exceeded',
      'consent_mismatch',
    ] as const) {
      const markup = renderToStaticMarkup(
        <ThemeProvider themeMode="light">
          <StatusBanner
            kind={kind}
            detail="2026-12-30T00:00:00.000Z"
            onRetry={() => {}}
            onManualFallback={() => {}}
            manualLabel="capture.manualFallbackKeepText"
          />
        </ThemeProvider>
      );
      expect(markup).not.toContain('common.retry');
      expect(markup).toContain('capture.manualFallbackKeepText');
    }
  });
});

describe('CALOS-REC-01 manual flow, delayed consent guard, and local date/time save', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
  });

  afterEach(() => {
    handle.close();
  });

  it('prevents cross-mode note leakage, preserves blank/CJK+EN/newlines/1000-char limit and selected date', () => {
    expect(resolveManualNoteForMode('text', '少汁', '叉燒飯，少飯，凍檸茶走甜')).toBe(
      '叉燒飯，少飯，凍檸茶走甜'
    );
    expect(resolveManualNoteForMode('photo', '少汁', '叉燒飯')).toBe('少汁');
    expect(resolveManualNoteForMode('text', '少汁', '   \n\t  ')).toBeNull();

    const longMultiline = `Char Siu Rice 叉燒飯\n少飯\n${'a'.repeat(1200)}`;
    const resolved = resolveManualNoteForMode('text', '', longMultiline);
    expect(resolved?.length).toBe(MAX_MANUAL_NOTE_LENGTH);

    const draft = buildManualFallbackDraft({
      mode: 'text',
      photoNote: '舊相片備註',
      textInput: '叉燒飯，少飯\n凍檸茶走甜',
      selectedDateKey: '2026-12-20',
      locale: 'zh-TW',
      now: new Date(2026, 11, 28, 12, 30, 0),
    });
    expect(draft.sourceType).toBe('manual');
    expect(draft.dateKey).toBe('2026-12-20');
    expect(draft.userNote).toBe('叉燒飯，少飯\n凍檸茶走甜');
    expect(draft.items[0]?.baseCalories).toBe(0);
    expect(draft.tempPhotoUri).toBeNull();
  });

  it('cancels pending delayed consent writes and late AI responses when user switches to manual, leaves, or withdraws', async () => {
    const guard = new InFlightRequestGuard();
    let resolveWrite!: (v: boolean) => void;
    const onApproved = vi.fn();

    // Case 1: Double-tap during delayed consent write -> single-flight runs grant once
    const grantConsent = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveWrite = resolve;
        })
    );
    const p1 = guard.runConsentThenAction({
      grantConsent,
      isStillAllowed: () => true,
      onApproved,
    });
    const p2 = guard.runConsentThenAction({
      grantConsent,
      isStillAllowed: () => true,
      onApproved,
    });
    expect(grantConsent).toHaveBeenCalledTimes(1);
    expect(await p2).toBe(false);

    // User switches to manual / leaves page BEFORE delayed write completes
    guard.cancel();
    resolveWrite(true);
    expect(await p1).toBe(false);
    expect(onApproved).not.toHaveBeenCalled();

    // Case 2: Late response after in-flight cancel is ignored
    const started = guard.begin()!;
    guard.cancel();
    expect(started.signal.aborted).toBe(true);
    expect(guard.isCurrent(started.seq)).toBe(false);
  });

  it('saves and updates date, time, and preserved manual note cleanly in local SQLite with zero network calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const now = new Date(2026, 11, 28, 20, 0, 0);

    const initial = { dateKey: '2026-12-28', timeText: '12:00' };
    const afterDate = applyPickerConfirm('date', new Date(2026, 11, 20, 12, 0), initial, now)!;
    const afterTime = applyPickerConfirm('time', new Date(2026, 11, 20, 19, 45), afterDate, now)!;
    expect(afterTime).toEqual({ dateKey: '2026-12-20', timeText: '19:45' });

    const draft = buildManualFallbackDraft({
      mode: 'text',
      photoNote: '不應帶入',
      textInput: '叉燒飯，少飯\n凍檸茶走甜',
      selectedDateKey: afterTime.dateKey,
      locale: 'zh-TW',
      now: new Date(2026, 11, 20, 19, 45, 0),
    });

    const created = await createMeal(handle.client, {
      dateKey: draft.dateKey,
      eatenAt: draft.eatenAt,
      mealType: 'dinner',
      sourceType: draft.sourceType,
      title: '叉燒飯',
      userNote: draft.userNote,
      photoLocalUri: null,
      aiConfidence: null,
      isFavorite: false,
      items: [
        {
          ...draft.items[0]!,
          name: '叉燒飯',
          baseCalories: 580,
          baseProteinG: 26,
          baseCarbsG: 65,
          baseFatG: 20,
        },
      ],
    });

    const saved = await getMealById(handle.client, created.id);
    expect(saved?.dateKey).toBe('2026-12-20');
    expect(saved?.userNote).toBe('叉燒飯，少飯\n凍檸茶走甜');

    const editedDate = applyPickerConfirm('date', new Date(2026, 11, 19, 19, 45), afterTime, now)!;
    const editedTime = applyPickerConfirm('time', new Date(2026, 11, 19, 8, 15), editedDate, now)!;
    await updateMeal(handle.client, {
      id: created.id,
      dateKey: editedTime.dateKey,
      eatenAt: new Date(2026, 11, 19, 8, 15, 0).toISOString(),
      mealType: 'breakfast',
      title: '叉燒飯',
      userNote: '已編輯備註',
      items: saved!.items,
    });

    const movedMeals = await getMealsByDate(handle.client, '2026-12-19');
    expect(movedMeals).toHaveLength(1);
    expect(movedMeals[0]?.userNote).toBe('已編輯備註');
    expect(await getMealsByDate(handle.client, '2026-12-20')).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('allows manual meal logging with zero network calls and zero quota consumption when AI terms are unverified or 10/10 device & 50/50 global quotas are exhausted', async () => {
    const unverifiedConfig = resolveAiPrivacyConfig({
      EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: BACKEND_A,
      EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
      EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
      EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'false',
    });
    const futureReset = new Date(Date.now() + 3_600_000).toISOString();

    useAppStore.getState().initialize({
      db: handle.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: unverifiedConfig,
    });
    useAppStore.getState().syncQuotaFromResponse({
      dailyLimit: 10,
      used: 10,
      remaining: 0,
      resetAt: futureReset,
      globalDailyLimit: 50,
      globalUsed: 50,
      globalRemaining: 0,
      globalExhausted: true,
    });

    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect(
      isAnyQuotaExhausted(
        useAppStore.getState().deviceQuotaExhaustedResetAt,
        useAppStore.getState().globalQuotaExhaustedResetAt
      )
    ).toBe(true);

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const draft = buildManualFallbackDraft({
      mode: 'text',
      photoNote: '',
      textInput: '叉燒飯，少飯走汁',
      selectedDateKey: '2026-12-29',
      locale: 'zh-TW',
      now: new Date(2026, 11, 29, 12, 30, 0),
    });

    const created = await createMeal(handle.client, {
      dateKey: draft.dateKey,
      eatenAt: draft.eatenAt,
      mealType: 'lunch',
      sourceType: draft.sourceType,
      title: '叉燒飯',
      userNote: draft.userNote,
      photoLocalUri: null,
      aiConfidence: null,
      isFavorite: false,
      items: [
        {
          ...draft.items[0]!,
          name: '叉燒飯',
          baseCalories: 600,
          baseProteinG: 28,
          baseCarbsG: 68,
          baseFatG: 20,
        },
      ],
    });

    const saved = await getMealById(handle.client, created.id);
    expect(saved?.sourceType).toBe('manual');
    expect(saved?.totalCalories).toBe(600);
    expect(saved?.userNote).toBe('叉燒飯，少飯走汁');

    await updateMeal(handle.client, {
      id: created.id,
      dateKey: '2026-12-29',
      eatenAt: draft.eatenAt,
      mealType: 'lunch',
      title: '叉燒飯（手動更新）',
      userNote: '走汁少飯',
      items: saved!.items,
    });

    const updated = await getMealsByDate(handle.client, '2026-12-29');
    expect(updated).toHaveLength(1);
    expect(updated[0]?.sourceType).toBe('manual');
    expect(updated[0]?.title).toBe('叉燒飯（手動更新）');
    expect(updated[0]?.userNote).toBe('走汁少飯');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
