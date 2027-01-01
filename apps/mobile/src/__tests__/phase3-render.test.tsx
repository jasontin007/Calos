import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DailyCalorieSummary,
  StreakResult,
  UserProfile,
  WeightLog,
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
      hairlineWidth: 0.5,
      absoluteFill: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      },
      absoluteFillObject: {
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
    Switch: ({ value }: { value?: boolean }) =>
      React.createElement('input', {
        type: 'checkbox',
        'data-rn': 'Switch',
        defaultChecked: Boolean(value),
      }),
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
    navigate: vi.fn(),
  }),
  useFocusEffect: (cb: () => void) => {
    React.useEffect(() => cb(), [cb]);
  },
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

vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
  cancelAllScheduledNotificationsAsync: vi.fn(async () => {}),
  cancelScheduledNotificationAsync: vi.fn(async () => {}),
  getPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  scheduleNotificationAsync: vi.fn(async () => 'notif-1'),
  setNotificationChannelAsync: vi.fn(async () => {}),
  setNotificationHandler: vi.fn(),
}));

vi.mock('expo-document-picker', () => ({
  getDocumentAsync: vi.fn(async () => ({ canceled: true })),
}));

vi.mock('expo-sharing', () => ({
  isAvailableAsync: vi.fn(async () => true),
  shareAsync: vi.fn(async () => {}),
}));

vi.mock('react-native-svg', () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('svg', {}, children),
  Circle: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('circle', {}, children),
  Defs: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('defs', {}, children),
  Line: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('line', {}, children),
  LinearGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('linearGradient', {}, children),
  Path: ({ d }: { d?: string }) => React.createElement('path', { d }),
  RadialGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('radialGradient', {}, children),
  Rect: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('rect', {}, children),
  Stop: () => React.createElement('stop', {}),
  Text: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('text', {}, children),
}));

vi.mock('lucide-react-native', () => {
  const createIcon = (name: string) => {
    return function MockIcon() {
      return React.createElement('svg', { 'data-icon': name });
    };
  };
  return {
    ArrowLeft: createIcon('ArrowLeft'),
    Award: createIcon('Award'),
    Bell: createIcon('Bell'),
    ChevronDown: createIcon('ChevronDown'),
    ChevronLeft: createIcon('ChevronLeft'),
    ChevronRight: createIcon('ChevronRight'),
    Database: createIcon('Database'),
    ExternalLink: createIcon('ExternalLink'),
    Flame: createIcon('Flame'),
    Globe: createIcon('Globe'),
    Heart: createIcon('Heart'),
    Info: createIcon('Info'),
    Moon: createIcon('Moon'),
    PieChart: createIcon('PieChart'),
    Plus: createIcon('Plus'),
    Ruler: createIcon('Ruler'),
    Scale: createIcon('Scale'),
    Search: createIcon('Search'),
    ShieldCheck: createIcon('ShieldCheck'),
    Sliders: createIcon('Sliders'),
    ScanBarcode: createIcon('ScanBarcode'),
    Sparkles: createIcon('Sparkles'),
    Sun: createIcon('Sun'),
    Sunrise: createIcon('Sunrise'),
    Target: createIcon('Target'),
    Utensils: createIcon('Utensils'),
    Wrench: createIcon('Wrench'),
    X: createIcon('X'),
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

import { CalendarHeatmap } from '../components/CalendarHeatmap';
import { DisclaimerBox } from '../components/DisclaimerBox';
import { StreakCard } from '../components/StreakCard';
import { TrendChart } from '../components/TrendChart';
import { WeightChart, buildSmoothBezierPath } from '../components/WeightChart';
import FavoritesScreen from '../app/(tabs)/favorites';
import SettingsScreen from '../app/(tabs)/settings';
import TrendsScreen from '../app/(tabs)/trends';
import OnboardingScreen from '../app/onboarding';
import { useAppStore } from '../store/useAppStore';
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

const MOCK_SUMMARIES: DailyCalorieSummary[] = [
  { dateKey: '2026-12-15', totalCalories: 1920, mealCount: 3 },
  { dateKey: '2026-12-16', totalCalories: 2350, mealCount: 4 },
  { dateKey: '2026-12-17', totalCalories: 1850, mealCount: 3 },
];

const MOCK_STREAK: StreakResult = {
  currentStreak: 5,
  longestStreak: 12,
  todayStatus: 'on_target',
  compliantDates: ['2026-12-15', '2026-12-17'],
};

const MOCK_WEIGHT_LOGS: WeightLog[] = [
  {
    id: 'w-1',
    dateKey: '2026-12-10',
    weightKg: 71.2,
    note: null,
    recordedAt: '2026-12-10T08:00:00.000Z',
  },
  {
    id: 'w-2',
    dateKey: '2026-12-14',
    weightKg: 70.4,
    note: null,
    recordedAt: '2026-12-14T08:00:00.000Z',
  },
  {
    id: 'w-3',
    dateKey: '2026-12-17',
    weightKg: 69.8,
    note: 'Morning weigh-in',
    recordedAt: '2026-12-17T08:00:00.000Z',
  },
];

describe('Phase 3 React 19.3.0 Trends, Favorites, Settings & Onboarding verification', () => {
  beforeEach(() => {
    useToastStore.getState().dismissToast();
    useAppStore.setState({
      db: null,
      profile: MOCK_PROFILE,
      deviceId: 'device-phase3-test',
      selectedDateKey: '2026-12-17',
      dataVersion: 0,
      isInitialized: true,
    });
  });

  afterEach(() => {
    useToastStore.getState().dismissToast();
  });

  it('builds clamped smooth Bezier paths across edge cases', () => {
    expect(buildSmoothBezierPath([], 20, 140)).toBe('');
    expect(buildSmoothBezierPath([{ x: 10, y: 50 }], 20, 140)).toBe('');
    expect(
      buildSmoothBezierPath(
        [
          { x: 10, y: 50 },
          { x: 90, y: 70 },
        ],
        20,
        140
      )
    ).toBe('M 10.0 50.0 L 90.0 70.0');

    const curve = buildSmoothBezierPath(
      [
        { x: 40, y: 20 },
        { x: 100, y: 140 },
        { x: 160, y: 20 },
        { x: 220, y: 140 },
      ],
      20,
      140
    );
    expect(curve).toContain('M 40.0 20.0 C');
    // Verify control point Y coordinates stay strictly clamped within [20, 140]
    const yValues = Array.from(curve.matchAll(/\s(\d+\.\d+)/g)).map((m) =>
      Number.parseFloat(m[1])
    );
    for (let i = 0; i < yValues.length; i += 2) {
      const y = yValues[i + 1];
      if (Number.isFinite(y)) {
        expect(y).toBeGreaterThanOrEqual(20);
        expect(y).toBeLessThanOrEqual(140);
      }
    }
  });

  it('renders StreakCard, CalendarHeatmap, TrendChart, WeightChart, and DisclaimerBox cleanly', () => {
    const lightMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <StreakCard streak={MOCK_STREAK} />
        <CalendarHeatmap
          year={2026}
          month={12}
          dailySummaries={MOCK_SUMMARIES}
          targetCalories={2000}
          selectedDateKey="2026-12-17"
          todayDateKey="2026-12-17"
          onChangeMonth={() => {}}
          onSelectDateKey={() => {}}
          onViewInToday={() => {}}
        />
        <TrendChart
          dailySummaries={MOCK_SUMMARIES}
          targetCalories={2000}
          endDateKey="2026-12-17"
          rangeDays={7}
          onChangeRange={() => {}}
        />
        <TrendChart
          dailySummaries={MOCK_SUMMARIES}
          targetCalories={2000}
          endDateKey="2026-12-17"
          rangeDays={30}
          onChangeRange={() => {}}
        />
        <WeightChart
          logs={MOCK_WEIGHT_LOGS}
          unitSystem="metric"
          targetWeightKg={68}
        />
        <WeightChart logs={[]} unitSystem="imperial" targetWeightKg={null} />
        <DisclaimerBox />
      </ThemeProvider>
    );

    const darkMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="dark">
        <StreakCard streak={MOCK_STREAK} />
        <TrendChart
          dailySummaries={MOCK_SUMMARIES}
          targetCalories={2000}
          endDateKey="2026-12-17"
          rangeDays={7}
          onChangeRange={() => {}}
        />
        <WeightChart
          logs={MOCK_WEIGHT_LOGS}
          unitSystem="metric"
          targetWeightKg={68}
        />
      </ThemeProvider>
    );

    expect(lightMarkup).toContain('trends.streakCard');
    expect(lightMarkup).toContain('12');
    expect(lightMarkup).toContain('trends.calendarTitle');
    expect(lightMarkup).toContain('trends.chartDailyTitle');
    expect(lightMarkup).toContain('69.8 common.kg');
    expect(lightMarkup).toContain('trends.noWeightData');
    expect(lightMarkup).toContain('settings.disclaimerTitle');
    expect(darkMarkup).toContain('trends.streakCard');
  });

  it('renders TrendsScreen, FavoritesScreen, SettingsScreen, and OnboardingScreen cleanly', () => {
    const markup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <TrendsScreen />
        <FavoritesScreen />
        <SettingsScreen />
        <OnboardingScreen />
      </ThemeProvider>
    );

    expect(markup).toContain('trends.title');
    expect(markup).toContain('trends.kpiAvgLabel');
    expect(markup).toContain('trends.kpiCompliantLabel');
    expect(markup).toContain('favorites.title');
    expect(markup).toContain('settings.title');
    expect(markup).toContain('settings.groupNutrition');
    expect(markup).toContain('settings.rowDailyCalories');
    expect(markup).toContain('settings.connectionDefault');
    expect(markup).not.toContain('settings.advancedCollapsed');
    expect(markup).toContain('onboarding.welcomeTitle');
  });
});
