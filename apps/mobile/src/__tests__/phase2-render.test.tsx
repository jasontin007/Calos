import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MealItemDraft, UserProfile } from '@calos/shared';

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

  return {
    ...actual,
    create,
  };
});

vi.mock('react-native', () => {
  const createPrimitive = (tag: string, name: string) => {
    return function MockRnPrimitive(props: Record<string, unknown>) {
      const { children, style } = props;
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
      return React.createElement(tag, { 'data-rn': name }, resolvedChildren);
    };
  };

  return {
    Platform: {
      OS: 'ios',
      select: <T,>(spec: { ios?: T; android?: T; default?: T }): T | undefined =>
        spec.ios ?? spec.default,
    },
    PanResponder: {
      create: () => ({ panHandlers: {} }),
    },
    StyleSheet: {
      create: <T extends Record<string, unknown>>(styles: T): T => styles,
      absoluteFill: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      },
      flatten: (style: unknown) =>
        Array.isArray(style)
          ? Object.assign({}, ...style.filter(Boolean))
          : (style ?? {}),
    },
    Alert: {
      alert: vi.fn(),
    },
    AppState: {
      addEventListener: vi.fn(() => ({ remove: vi.fn() })),
    },
    useColorScheme: () => 'light',
    View: createPrimitive('div', 'View'),
    Text: createPrimitive('span', 'Text'),
    Pressable: createPrimitive('button', 'Pressable'),
    ScrollView: createPrimitive('div', 'ScrollView'),
    KeyboardAvoidingView: createPrimitive('div', 'KeyboardAvoidingView'),
    Modal: ({
      visible,
      children,
    }: {
      visible?: boolean;
      children?: React.ReactNode;
    }) =>
      visible
        ? React.createElement('div', { 'data-rn': 'Modal' }, children)
        : null,
    TextInput: ({
      value,
      placeholder,
    }: {
      value?: string;
      placeholder?: string;
    }) =>
      React.createElement('input', {
        'data-rn': 'TextInput',
        defaultValue: value,
        placeholder,
      }),
    Image: createPrimitive('img', 'Image'),
    ActivityIndicator: createPrimitive('div', 'ActivityIndicator'),
  };
});

vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'AnimatedView' }, children);
  const AnimatedScrollView = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'AnimatedScrollView' }, children);

  const Animated = {
    View: AnimatedView,
    ScrollView: AnimatedScrollView,
    createAnimatedComponent: <P extends Record<string, unknown>>(
      Comp: React.ComponentType<P>
    ) => {
      return function AnimatedWrapped(props: P & { animatedProps?: unknown }) {
        return React.createElement(Comp, props);
      };
    },
  };

  return {
    default: Animated,
    Easing: {
      inOut: () => (v: number) => v,
      out: () => (v: number) => v,
      sin: (v: number) => v,
      cubic: (v: number) => v,
      quad: (v: number) => v,
    },
    Extrapolation: { CLAMP: 'clamp' },
    cancelAnimation: vi.fn(),
    interpolate: (v: number) => v,
    useAnimatedProps: (fn: () => Record<string, unknown>) => fn(),
    useAnimatedReaction: vi.fn(),
    useAnimatedScrollHandler: (handlers: unknown) => handlers,
    useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
    useReducedMotion: () => false,
    useSharedValue: <T,>(initial: T) => React.useRef({ value: initial }).current,
    withDelay: (_delay: number, value: unknown) => value,
    withRepeat: (value: unknown) => value,
    withSequence: (...values: unknown[]) => values[values.length - 1],
    withSpring: (value: unknown) => value,
    withTiming: (value: unknown) => value,
  };
});

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'SafeAreaProvider' }, children),
  SafeAreaView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'SafeAreaView' }, children),
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

vi.mock('expo-router', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
  }),
  useFocusEffect: (cb: () => void) => {
    React.useEffect(() => cb(), [cb]);
  },
}));

vi.mock('expo-camera', () => ({
  CameraView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-expo': 'CameraView' }, children),
  useCameraPermissions: () => [
    { granted: true },
    vi.fn(async () => ({ granted: true })),
  ],
}));

vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: vi.fn(async () => ({ canceled: true })),
  requestMediaLibraryPermissionsAsync: vi.fn(async () => ({ granted: true })),
}));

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
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
  impactAsync: vi.fn(async () => {}),
  selectionAsync: vi.fn(async () => {}),
  notificationAsync: vi.fn(async () => {}),
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: {} },
}));

vi.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: vi.fn() },
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
}));

vi.mock('react-native-svg', () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('svg', {}, children),
  Circle: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('circle', {}, children),
  Defs: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('defs', {}, children),
  LinearGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('linearGradient', {}, children),
  RadialGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('radialGradient', {}, children),
  Stop: () => React.createElement('stop', {}),
}));

vi.mock('lucide-react-native', () => {
  const createIcon = (name: string) => {
    return function MockIcon() {
      return React.createElement('svg', { 'data-icon': name });
    };
  };
  return {
    AlertCircle: createIcon('AlertCircle'),
    AlertTriangle: createIcon('AlertTriangle'),
    ArrowLeft: createIcon('ArrowLeft'),
    Ban: createIcon('Ban'),
    Calendar: createIcon('Calendar'),
    Camera: createIcon('Camera'),
    CameraOff: createIcon('CameraOff'),
    Check: createIcon('Check'),
    ChevronDown: createIcon('ChevronDown'),
    ChevronLeft: createIcon('ChevronLeft'),
    ChevronRight: createIcon('ChevronRight'),
    ChevronUp: createIcon('ChevronUp'),
    Clock: createIcon('Clock'),
    ExternalLink: createIcon('ExternalLink'),
    Image: createIcon('Image'),
    Minus: createIcon('Minus'),
    PenLine: createIcon('PenLine'),
    Pencil: createIcon('Pencil'),
    Plus: createIcon('Plus'),
    RefreshCw: createIcon('RefreshCw'),
    RotateCcw: createIcon('RotateCcw'),
    ScanBarcode: createIcon('ScanBarcode'),
    ShieldAlert: createIcon('ShieldAlert'),
    ShieldCheck: createIcon('ShieldCheck'),
    Sparkles: createIcon('Sparkles'),
    Trash2: createIcon('Trash2'),
    WifiOff: createIcon('WifiOff'),
    X: createIcon('X'),
    Zap: createIcon('Zap'),
    ZapOff: createIcon('ZapOff'),
  };
});

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: vi.fn() },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts && 'count' in opts ? `${key}:${String(opts.count)}` : key,
    i18n: { language: 'en', changeLanguage: vi.fn(async () => {}) },
  }),
}));

import { AiScanningOverlay } from '../components/AiScanningOverlay';
import { FoodItemRow } from '../components/FoodItemRow';
import { StatusBanner } from '../components/StatusBanner';
import CaptureScreen from '../app/capture';
import ReviewScreen from '../app/review';
import { useAppStore } from '../store/useAppStore';
import { useReviewDraftStore } from '../store/useReviewDraftStore';
import { useToastStore } from '../store/useToastStore';
import { ThemeProvider } from '../theme/ThemeProvider';

const MOCK_PROFILE: UserProfile = {
  id: 1,
  gender: 'male',
  age: 28,
  heightCm: 175,
  weightKg: 70,
  targetWeightKg: 68,
  activityLevel: 'moderate',
  goalType: 'lose',
  weeklyRateKg: 0.5,
  targetCalories: 2000,
  targetProteinG: 140,
  targetCarbsG: 210,
  targetFatG: 65,
  isManualOverride: false,
  locale: 'en',
  unitSystem: 'metric',
  themeMode: 'light',
  onboardingCompleted: true,
  updatedAt: '2026-12-17T00:00:00.000Z',
};

const MOCK_DRAFT_ITEM: MealItemDraft = {
  id: 'draft-item-1',
  name: 'Grilled Chicken Bento',
  portionLabel: '1 bowl',
  estimatedGrams: 350,
  quantityMultiplier: 1,
  baseCalories: 620,
  baseProteinG: 42,
  baseCarbsG: 68,
  baseFatG: 18,
  sortOrder: 0,
};

describe('Phase 2 React 19.3.0 Capture & Review verification', () => {
  beforeEach(() => {
    useToastStore.getState().dismissToast();
    useReviewDraftStore.getState().clearDraft();
    useAppStore.setState({
      db: null,
      profile: MOCK_PROFILE,
      deviceId: 'device-phase2-test',
      selectedDateKey: '2026-12-17',
      dataVersion: 0,
      isInitialized: true,
    });
  });

  afterEach(() => {
    useToastStore.getState().dismissToast();
    useReviewDraftStore.getState().clearDraft();
  });

  it('renders AiScanningOverlay in photo, text, and compact modes', () => {
    const markup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <AiScanningOverlay
          mode="photo"
          photoUri="file:///tmp/meal.jpg"
        />
        <AiScanningOverlay
          mode="text"
          textPreview="Grilled chicken rice bowl"
        />
        <AiScanningOverlay
          mode="text"
          compact
          stageLabel="Refining with AI…"
        />
      </ThemeProvider>
    );

    expect(markup).toContain('capture.scanStage1');
    expect(markup).toContain('capture.scanEngineHint');
    expect(markup).toContain('Grilled chicken rice bowl');
    expect(markup).toContain('Refining with AI…');
  });

  it('renders CaptureScreen cleanly in light and dark glass themes', () => {
    const lightMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CaptureScreen />
      </ThemeProvider>
    );

    const darkMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="dark">
        <CaptureScreen />
      </ThemeProvider>
    );

    expect(lightMarkup).toContain('capture.title');
    expect(lightMarkup).toContain('capture.modePhoto');
    expect(lightMarkup).not.toContain('capture.modeLabel');
    expect(lightMarkup).toContain('capture.photoHint');
    expect(lightMarkup).toContain('capture.modeText');
    expect(lightMarkup).toContain('capture.quickChips.skinless');
    expect(lightMarkup).toContain('capture.analyzeBtn');
    expect(darkMarkup).toContain('capture.analyzeBtn');
  });

  it('renders ReviewScreen cleanly with populated AI draft', () => {
    useReviewDraftStore.getState().setDraft({
      mealTitle: 'Chicken Avocado Bowl',
      mealType: 'lunch',
      dateKey: '2026-12-17',
      eatenAt: '2026-12-17T12:30:00.000Z',
      sourceType: 'photo_food',
      aiConfidence: 'high',
      userNote: 'no dressing',
      tempPhotoUri: null,
      aiImageBase64: null,
      aiImageMimeType: null,
      items: [MOCK_DRAFT_ITEM],
    });

    const markup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <ReviewScreen />
      </ThemeProvider>
    );

    expect(markup).toContain('review.title');
    expect(markup).toContain('review.photoFoodBadge');
    expect(markup).not.toContain('review.confidenceHigh');
    expect(markup).toContain('620');
    expect(markup).toContain('42g');
    expect(markup).toContain('68g');
    expect(markup).toContain('18g');
    expect(markup).toContain('Grilled Chicken Bento');
    expect(markup).toContain('review.refineBtn');
    expect(markup).toContain('review.saveMeal');
  });

  it('renders ReviewScreen label conversion card with portion chips and sugar/sodium', () => {
    useReviewDraftStore.getState().setDraft({
      mealTitle: '燕麥餅乾',
      mealType: 'snack',
      dateKey: '2026-12-24',
      eatenAt: '2026-12-24T15:00:00.000Z',
      sourceType: 'photo_label',
      aiConfidence: 'high',
      aiCategory: 'packaged',
      label: {
        resultType: 'label',
        status: 'ok',
        sourceKind: 'photo_label',
        productName: '燕麥餅乾',
        basis: 'per_100g',
        servingSize: null,
        servingUnit: null,
        servingsPerPackage: null,
        netContent: 200,
        netContentUnit: 'g',
        calories: 450,
        proteinG: 6,
        carbsG: 65,
        sugarG: 18,
        fatG: 18,
        sodiumMg: 320,
        suggestedMealType: 'snack',
        confidence: 'high',
      },
      userNote: null,
      tempPhotoUri: null,
      aiImageBase64: null,
      aiImageMimeType: null,
      items: [
        {
          name: '燕麥餅乾',
          portionLabel: '整包（200g）',
          estimatedGrams: 200,
          quantityMultiplier: 1,
          baseCalories: 900,
          baseProteinG: 12,
          baseCarbsG: 130,
          baseFatG: 36,
          baseSugarG: 36,
          baseSodiumMg: 640,
          sortOrder: 0,
        },
      ],
    });

    const markup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <ReviewScreen />
      </ThemeProvider>
    );

    expect(markup).toContain('review.labelBadge');
    expect(markup).toContain('review.label.convertedNote');
    expect(markup).toContain('review.label.title');
    expect(markup).toContain('review.label.basisPer100g');
    // Slider-only portion picker: live percent readout, no portion chips.
    expect(markup).toContain('100%');
    expect(markup).toContain('200g');
    expect(markup).not.toContain('review.label.quarter');
    expect(markup).toContain('common.sugar');
    expect(markup).toContain('36g');
    expect(markup).toContain('common.sodium');
    expect(markup).toContain('640mg');
    // Label meals are converted, not AI-refined.
    expect(markup).not.toContain('review.refineBtn');
  });

  it('renders FoodItemRow and StatusBanner cleanly under ThemeProvider', () => {
    const markup = renderToStaticMarkup(
      <ThemeProvider themeMode="dark">
        <StatusBanner
          kind="unclear"
          detail="Too dark"
          onRetry={() => {}}
          onDismiss={() => {}}
        />
        <FoodItemRow
          item={MOCK_DRAFT_ITEM}
          unitSystem="metric"
          onChange={() => {}}
          onDelete={() => {}}
          canDelete
        />
      </ThemeProvider>
    );

    expect(markup).toContain('capture.errors.unclear');
    expect(markup).toContain('Too dark');
    expect(markup).toContain('common.retry');
    expect(markup).toContain('Grilled Chicken Bento');
    expect(markup).toContain('620 common.kcal');
    expect(markup).toContain('0.5x');
    expect(markup).toContain('1.5x');
  });
});
