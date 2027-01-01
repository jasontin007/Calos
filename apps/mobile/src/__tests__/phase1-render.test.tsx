import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DailyCalorieSummary, Meal, UserProfile } from '@calos/shared';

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
        typeof style === 'function' ? (style as (s: { pressed: boolean }) => unknown)({ pressed: false }) : style;
      void resolvedStyle;
      const resolvedChildren =
        typeof children === 'function'
          ? (children as (s: { pressed: boolean }) => React.ReactNode)({ pressed: false })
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
      absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      flatten: (style: unknown) =>
        Array.isArray(style)
          ? Object.assign({}, ...style.filter(Boolean))
          : (style ?? {}),
    },
    AppState: {
      addEventListener: vi.fn(() => ({ remove: vi.fn() })),
    },
    useColorScheme: () => 'light',
    View: createPrimitive('div', 'View'),
    Text: createPrimitive('span', 'Text'),
    Pressable: createPrimitive('button', 'Pressable'),
    ScrollView: createPrimitive('div', 'ScrollView'),
    Image: createPrimitive('img', 'Image'),
    ActivityIndicator: createPrimitive('div', 'ActivityIndicator'),
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? React.createElement('div', { 'data-rn': 'Modal' }, children) : null,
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

vi.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'GestureHandlerRootView' }, children),
  GestureDetector: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'GestureDetector' }, children),
  usePanGesture: (config: unknown) => config,
}));

vi.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => unknown, ...args: unknown[]) =>
    fn(...args),
}));

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'SafeAreaProvider' }, children),
  SafeAreaView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'SafeAreaView' }, children),
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

vi.mock('expo-router', () => {
  const MockStack = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-router': 'Stack' }, children);
  MockStack.Screen = ({ name }: { name: string }) =>
    React.createElement('div', { 'data-stack-screen': name });

  const MockTabs = ({
    children,
    tabBar,
  }: {
    children?: React.ReactNode;
    tabBar?: (props: unknown) => React.ReactNode;
  }) => {
    const routes = React.Children.toArray(children)
      .filter(React.isValidElement)
      .map((child, idx) => {
        const props = child.props as {
          name?: string;
          options?: Record<string, unknown>;
        };
        const name = props.name ?? `tab-${idx}`;
        return {
          key: `${name}-key`,
          name,
          options: props.options ?? {},
        };
      });

    const descriptors = Object.fromEntries(
      routes.map((r) => [r.key, { options: r.options }])
    );

    const renderedTabBar = tabBar
      ? tabBar({
          state: {
            index: 0,
            routes: routes.map(({ key, name }) => ({ key, name })),
          },
          descriptors,
          emitter: { emit: () => ({ defaultPrevented: false }) },
          navigateToTab: vi.fn(),
        })
      : null;

    return React.createElement(
      'div',
      { 'data-router': 'Tabs' },
      renderedTabBar,
      children
    );
  };
  MockTabs.Screen = ({ name }: { name: string }) =>
    React.createElement('div', { 'data-tab-screen': name });

  return {
    Stack: MockStack,
    Tabs: MockTabs,
    useRouter: () => ({
      push: vi.fn(),
      replace: vi.fn(),
      back: vi.fn(),
    }),
    useSegments: () => ['(tabs)'],
    useFocusEffect: (cb: () => void) => {
      React.useEffect(() => cb(), [cb]);
    },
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
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
  impactAsync: vi.fn(async () => {}),
  selectionAsync: vi.fn(async () => {}),
  notificationAsync: vi.fn(async () => {}),
}));

vi.mock('expo-status-bar', () => ({
  StatusBar: () => null,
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
  Path: ({ d }: { d?: string }) => React.createElement('path', { d }),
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
    BarChart2: createIcon('BarChart2'),
    ChevronLeft: createIcon('ChevronLeft'),
    ChevronRight: createIcon('ChevronRight'),
    Flame: createIcon('Flame'),
    Heart: createIcon('Heart'),
    Moon: createIcon('Moon'),
    Plus: createIcon('Plus'),
    Settings: createIcon('Settings'),
    ScanBarcode: createIcon('ScanBarcode'),
    Sparkles: createIcon('Sparkles'),
    Sun: createIcon('Sun'),
    Sunrise: createIcon('Sunrise'),
    Trash2: createIcon('Trash2'),
    Utensils: createIcon('Utensils'),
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

import { AmbientGlassBackdrop } from '../components/AmbientGlassBackdrop';
import { BentoEntrance } from '../components/BentoEntrance';
import { CalorieRing } from '../components/CalorieRing';
import { GlassCard } from '../components/GlassCard';
import { GlassToastHost } from '../components/GlassToastHost';
import { MacroProgressBar } from '../components/MacroProgressBar';
import { MealCard } from '../components/MealCard';
import { WeekStrip, resolveWeekDayDotColor } from '../components/WeekStrip';
import RootLayout from '../app/_layout';
import TabsLayout from '../app/(tabs)/_layout';
import TodayScreen from '../app/(tabs)/index';
import type { DbClient } from '../db/client';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';
import { ThemeProvider } from '../theme/ThemeProvider';
import { LIGHT_COLORS } from '../theme/tokens';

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

const MOCK_MEAL: Meal = {
  id: 'meal-1',
  dateKey: '2026-12-17',
  eatenAt: '2026-12-17T08:30:00.000Z',
  mealType: 'breakfast',
  sourceType: 'manual',
  title: 'Oatmeal & Eggs',
  userNote: null,
  photoLocalUri: null,
  totalCalories: 480,
  totalProteinG: 28,
  totalCarbsG: 52,
  totalFatG: 16,
  totalSugarG: null,
  totalSodiumMg: null,
  aiConfidence: null,
  isFavorite: true,
  createdAt: '2026-12-17T08:30:00.000Z',
  updatedAt: '2026-12-17T08:30:00.000Z',
  items: [
    {
      id: 'item-1',
      mealId: 'meal-1',
      name: 'Rolled Oats',
      portionLabel: '1 bowl',
      estimatedGrams: 80,
      quantityMultiplier: 1,
      baseCalories: 480,
      baseProteinG: 28,
      baseCarbsG: 52,
      baseFatG: 16,
      baseSugarG: null,
      baseSodiumMg: null,
      sortOrder: 0,
    },
  ],
};

const MOCK_DB: DbClient = {
  execAsync: async () => {},
  runAsync: async () => ({ lastInsertRowId: 1, changes: 1 }),
  runSync: () => ({ lastInsertRowId: 1, changes: 1 }),
  getFirstAsync: async () => null,
  getAllAsync: async () => [],
  withTransactionAsync: async (fn) => fn(),
  withTransactionSync: (fn) => fn(),
};

describe('Phase 1 React 19.3.0 render & hooks verification', () => {
  beforeEach(() => {
    useToastStore.getState().dismissToast();
    useAppStore.setState({
      db: null,
      profile: null,
      deviceId: null,
      selectedDateKey: '2026-12-17',
      dataVersion: 0,
      isInitialized: false,
    });
  });

  afterEach(() => {
    useToastStore.getState().dismissToast();
  });

  it('renders Phase 1 UI components under ThemeProvider with real React hooks', () => {
    useToastStore.getState().showToast({
      message: 'Meal saved',
      tone: 'success',
      actionLabel: 'Undo',
      onAction: () => {},
      durationMs: 2000,
    });

    const summariesByDate = new Map<string, DailyCalorieSummary>([
      [
        '2026-12-17',
        { dateKey: '2026-12-17', totalCalories: 1850, mealCount: 3 },
      ],
    ]);

    const markup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <AmbientGlassBackdrop />
        <BentoEntrance index={0} triggerKey="2026-12-17">
          <GlassCard strong blurOnAndroid>
            <WeekStrip
              selectedDateKey="2026-12-17"
              todayKey="2026-12-17"
              summariesByDate={summariesByDate}
              targetCalories={2000}
              onSelectDateKey={() => {}}
              locale="en"
            />
            <CalorieRing
              consumed={1420}
              target={2000}
              dateKey="2026-12-17"
            />
            <MacroProgressBar
              label="Protein"
              consumed={95}
              target={140}
              color="#10B981"
              delayMs={80}
              animateKey="2026-12-17"
            />
            <MealCard
              meal={MOCK_MEAL}
              onPress={() => {}}
              onToggleFavorite={() => {}}
              onDelete={() => {}}
            />
          </GlassCard>
        </BentoEntrance>
        <GlassToastHost />
      </ThemeProvider>
    );

    expect(markup.length).toBeGreaterThan(0);
    expect(markup).toContain('Oatmeal &amp; Eggs');
    expect(markup).toContain('480');
    expect(markup).toContain('common.kcal');
    // Flagship monochrome line icon replaces emoji, with meal type & more menu.
    expect(markup).not.toContain('🍳');
    expect(markup).toContain('<path');
    expect(markup).toContain('today.breakfast');
    expect(markup).toContain('Protein');
    expect(markup).toContain('Meal saved');
    expect(markup).toContain('Undo');
  });

  it('renders CalosTabBar via TabsLayout cleanly without dispatcher errors', () => {
    const markup = renderToStaticMarkup(
      <ThemeProvider themeMode="dark">
        <TabsLayout />
      </ThemeProvider>
    );

    expect(markup.length).toBeGreaterThan(0);
    expect(markup).toContain('tabs.today');
    expect(markup).toContain('tabs.trends');
    expect(markup).toContain('tabs.favorites');
    expect(markup).toContain('tabs.settings');
    expect(markup).toContain('data-icon="Plus"');
  });

  it('renders TodayScreen cleanly with initialized profile', () => {
    useAppStore.getState().initialize({
      db: MOCK_DB,
      profile: MOCK_PROFILE,
      deviceId: 'device-test-1',
    });

    const markup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <TodayScreen />
      </ThemeProvider>
    );

    expect(markup.length).toBeGreaterThan(0);
    expect(markup).toContain('today.title');
    // Flagship hides streak badge when streak is 0.
    expect(markup).not.toContain('today.streakBadge');
    expect(markup).toContain('2000');
    expect(markup).toContain('common.kcal');
  });

  it('renders RootLayout in both loading and initialized states', () => {
    const loadingMarkup = renderToStaticMarkup(<RootLayout />);
    expect(loadingMarkup).toContain('common.loading');

    useAppStore.getState().initialize({
      db: MOCK_DB,
      profile: MOCK_PROFILE,
      deviceId: 'device-test-1',
    });

    const readyMarkup = renderToStaticMarkup(<RootLayout />);
    expect(readyMarkup.length).toBeGreaterThan(0);
    expect(readyMarkup).toContain('data-stack-screen="(tabs)"');
    expect(readyMarkup).toContain('data-stack-screen="onboarding"');
  });

  it('keeps unmet WeekStrip dot gray even when selected and renders 0-value CalorieRing and MacroProgressBar cleanly', () => {
    expect(
      resolveWeekDayDotColor({
        hasMeals: false,
        isOver: false,
        isCompliant: false,
        colors: LIGHT_COLORS,
      })
    ).toBe(LIGHT_COLORS.borderSubtle);

    expect(
      resolveWeekDayDotColor({
        hasMeals: true,
        isOver: false,
        isCompliant: false,
        colors: LIGHT_COLORS,
      })
    ).toBe(LIGHT_COLORS.brandSecondary);

    expect(
      resolveWeekDayDotColor({
        hasMeals: true,
        isOver: false,
        isCompliant: true,
        colors: LIGHT_COLORS,
      })
    ).toBe(LIGHT_COLORS.brandPrimary);

    expect(
      resolveWeekDayDotColor({
        hasMeals: true,
        isOver: true,
        isCompliant: false,
        colors: LIGHT_COLORS,
      })
    ).toBe(LIGHT_COLORS.statusOver);

    const zeroMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <BentoEntrance index={2} triggerKey="2026-12-16" subtleOnUpdate>
          <GlassCard variant="hero">
            <CalorieRing consumed={0} target={2000} dateKey="2026-12-16" />
            <MacroProgressBar
              label="Protein"
              consumed={0}
              target={140}
              color="#0EA5E9"
              animateKey="2026-12-16"
            />
            <MacroProgressBar
              variant="tile"
              label="Carbs"
              consumed={55}
              target={210}
              color="#F59E0B"
              animateKey="2026-12-16"
            />
          </GlassCard>
        </BentoEntrance>
      </ThemeProvider>
    );

    expect(zeroMarkup).toContain('2,000');
    expect(zeroMarkup).toContain('0 / 140 common.grams');
    expect(zeroMarkup).toContain('55');
    expect(zeroMarkup).toContain('/210');
    expect(zeroMarkup).not.toContain('26%');
  });
});
