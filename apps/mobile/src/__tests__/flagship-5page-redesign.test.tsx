import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { Meal, UserProfile } from '@calos/shared';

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

const {
  routerBackSpy,
  routerReplaceSpy,
  routerPushSpy,
  weekStripPropsLog,
  imageServiceMocks,
  focusCallbacks,
} = vi.hoisted(() => ({
  routerBackSpy: vi.fn(),
  routerReplaceSpy: vi.fn(),
  routerPushSpy: vi.fn(),
  focusCallbacks: new Set<() => void>(),
  weekStripPropsLog: [] as Array<{
    selectedDateKey: string;
    summariesByDate: ReadonlyMap<
      string,
      { dateKey: string; totalCalories: number; mealCount: number }
    >;
  }>,
  imageServiceMocks: {
    checkThumbnailExists: vi.fn(async () => true),
    readThumbnailBase64: vi.fn(
      async (): Promise<string | null> => 'SAVED_PHOTO_BASE64'
    ),
    resolveThumbnailUri: vi.fn((p: string | null | undefined) =>
      p ? `file:///doc/${p}` : null
    ),
    saveMealThumbnail: vi.fn(
      async (_u: string, id: string) => `thumbnails/${id}.jpg`
    ),
    deleteThumbnail: vi.fn(async () => {}),
    cleanupTempImage: vi.fn(async () => {}),
  },
}));

const capturedPressables: Array<{
  role?: string;
  label?: string;
  accessibilityState?: Record<string, unknown>;
  ariaExpanded?: boolean;
  ariaHidden?: boolean;
  tabIndex?: number;
  disabled?: boolean;
  textContent: string;
  style?: Record<string, unknown>;
  pressedStyle?: Record<string, unknown>;
  onPress?: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
}> = [];

const capturedTextInputs: Array<{
  value?: string;
  placeholder?: string;
  accessibilityLabel?: string;
  onChangeText?: (text: string) => void;
}> = [];

const capturedTexts: Array<{
  textContent: string;
  numberOfLines?: number;
  style?: Record<string, unknown>;
}> = [];

function flattenStyleObj(style: unknown): Record<string, unknown> {
  if (!style) return {};
  if (Array.isArray(style)) {
    return Object.assign({}, ...style.map((item) => flattenStyleObj(item)));
  }
  return typeof style === 'object' ? (style as Record<string, unknown>) : {};
}

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join(' ');
  if (React.isValidElement(node)) {
    return extractText((node.props as { children?: React.ReactNode }).children);
  }
  return '';
}

vi.mock('react-native', () => {
  const createPrimitive = (tag: string, name: string) => {
    return function MockRnPrimitive(props: Record<string, unknown>) {
      const {
        children,
        style,
        accessibilityRole,
        accessibilityLabel,
        accessibilityState,
        disabled,
        onPress,
        onPressIn,
        onPressOut,
        numberOfLines,
      } = props;
      const flatStyle = flattenStyleObj(
        typeof style === 'function'
          ? (style as (s: { pressed: boolean }) => unknown)({ pressed: false })
          : style
      );
      const flatPressedStyle = flattenStyleObj(
        typeof style === 'function'
          ? (style as (s: { pressed: boolean }) => unknown)({ pressed: true })
          : style
      );
      const resolvedChildren =
        typeof children === 'function'
          ? (children as (s: { pressed: boolean }) => React.ReactNode)({
              pressed: false,
            })
          : (children as React.ReactNode);

      if (name === 'Pressable') {
        capturedPressables.push({
          role: accessibilityRole ? String(accessibilityRole) : undefined,
          label: accessibilityLabel ? String(accessibilityLabel) : undefined,
          accessibilityState: accessibilityState as
            | Record<string, unknown>
            | undefined,
          ariaExpanded:
            typeof props['aria-expanded'] === 'boolean'
              ? props['aria-expanded']
              : undefined,
          ariaHidden:
            typeof props['aria-hidden'] === 'boolean'
              ? props['aria-hidden']
              : undefined,
          tabIndex:
            typeof props.tabIndex === 'number' ? props.tabIndex : undefined,
          disabled: typeof disabled === 'boolean' ? disabled : undefined,
          textContent: extractText(resolvedChildren).trim(),
          style: flatStyle,
          pressedStyle: flatPressedStyle,
          onPress:
            typeof onPress === 'function' ? (onPress as () => void) : undefined,
          onPressIn:
            typeof onPressIn === 'function'
              ? (onPressIn as () => void)
              : undefined,
          onPressOut:
            typeof onPressOut === 'function'
              ? (onPressOut as () => void)
              : undefined,
        });
      }
      if (name === 'Text') {
        capturedTexts.push({
          textContent: extractText(resolvedChildren).trim(),
          numberOfLines:
            typeof numberOfLines === 'number' ? numberOfLines : undefined,
          style: flatStyle,
        });
      }
      return React.createElement(
        tag,
        {
          'data-rn': name,
          ...(accessibilityLabel
            ? { 'aria-label': String(accessibilityLabel) }
            : {}),
          ...(disabled ? { disabled: true } : {}),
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
    Dimensions: {
      get: () => ({ width: 390, height: 844 }),
    },
    PanResponder: {
      create: () => ({ panHandlers: {} }),
    },
    AccessibilityInfo: {
      isReduceTransparencyEnabled: async () => false,
      addEventListener: () => ({ remove: () => {} }),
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
      flatten: (style: unknown) =>
        Array.isArray(style)
          ? Object.assign({}, ...style.filter(Boolean))
          : (style ?? {}),
    },
    Alert: { alert: vi.fn() },
    Linking: { openURL: vi.fn(async () => {}) },
    useColorScheme: () => 'light',
    View: createPrimitive('div', 'View'),
    Text: createPrimitive('span', 'Text'),
    Pressable: createPrimitive('button', 'Pressable'),
    ScrollView: createPrimitive('div', 'ScrollView'),
    KeyboardAvoidingView: createPrimitive('div', 'KeyboardAvoidingView'),
    Image: createPrimitive('img', 'Image'),
    ActivityIndicator: createPrimitive('div', 'ActivityIndicator'),
    Switch: createPrimitive('input', 'Switch'),
    TextInput: (props: {
      value?: string;
      placeholder?: string;
      accessibilityLabel?: string;
      onChangeText?: (text: string) => void;
    }) => {
      capturedTextInputs.push(props);
      return React.createElement('input', {
        defaultValue: props.value,
        placeholder: props.placeholder,
        ...(props.accessibilityLabel
          ? { 'aria-label': props.accessibilityLabel }
          : {}),
      });
    },
    Modal: ({
      visible,
      children,
    }: {
      visible?: boolean;
      children?: React.ReactNode;
    }) =>
      visible ? React.createElement('div', { 'data-rn': 'Modal' }, children) : null,
  };
});

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'SafeAreaView' }, children),
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'AnimatedView' }, children);
  return {
    default: {
      View: AnimatedView,
      ScrollView: AnimatedView,
      createAnimatedComponent: <P extends Record<string, unknown>>(
        Comp: React.ComponentType<P>
      ) => Comp,
    },
    Easing: {
      out: () => (v: number) => v,
      inOut: () => (v: number) => v,
      sin: (v: number) => v,
      cubic: (v: number) => v,
      quad: (v: number) => v,
    },
    Extrapolation: { CLAMP: 'clamp' },
    interpolate: (v: number) => v,
    cancelAnimation: vi.fn(),
    useAnimatedProps: (fn: () => Record<string, unknown>) => fn(),
    useAnimatedReaction: vi.fn(),
    useAnimatedScrollHandler: () => () => {},
    useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
    useReducedMotion: () => true,
    useSharedValue: <T,>(initial: T) => React.useRef({ value: initial }).current,
    withDelay: (_d: number, v: unknown) => v,
    withRepeat: (v: unknown) => v,
    withSequence: (...vals: unknown[]) => vals[vals.length - 1],
    withSpring: (v: unknown) => v,
    withTiming: (v: unknown) => v,
  };
});

vi.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', {}, children),
  usePanGesture: () => ({}),
}));
vi.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => unknown, ...args: unknown[]) =>
    fn(...args),
}));
vi.mock('expo-router', () => ({
  useRouter: () => ({
    push: routerPushSpy,
    back: routerBackSpy,
    replace: routerReplaceSpy,
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => ({ id: 'm1' }),
  useFocusEffect: (cb: () => void | (() => void)) => {
    React.useEffect(() => {
      const wrapped = () => {
        cb();
      };
      focusCallbacks.add(wrapped);
      return () => {
        focusCallbacks.delete(wrapped);
      };
    }, [cb]);
  },
  usePreventRemove: () => {},
}));
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn() }));
vi.mock('expo-crypto', () => {
  let c = 0;
  return {
    randomUUID: () => {
      c += 1;
      return `33333333-3333-4333-8333-${String(c).padStart(12, '0')}`;
    },
  };
});
vi.mock('expo-blur', () => ({
  BlurView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', {}, children),
}));
vi.mock('expo-linear-gradient', () => ({
  LinearGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', {}, children),
}));
vi.mock('expo-glass-effect', () => ({
  GlassView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', {}, children),
  GlassContainer: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', {}, children),
  isLiquidGlassAvailable: () => false,
  isGlassEffectAPIAvailable: () => false,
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
vi.mock('expo-constants', () => ({ default: { expoConfig: {} } }));
vi.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: vi.fn() },
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
}));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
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
vi.mock('@react-native-community/datetimepicker', () => ({
  default: () => React.createElement('div', {}),
}));
vi.mock('react-native-svg', () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('svg', {}, children),
  Circle: ({ cx, cy, r }: { cx?: number; cy?: number; r?: number }) =>
    React.createElement('circle', { cx, cy, r }),
  Defs: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('defs', {}, children),
  Line: () => React.createElement('line'),
  LinearGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('linearGradient', {}, children),
  Path: ({ d }: { d?: string }) => React.createElement('path', { d }),
  RadialGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('radialGradient', {}, children),
  Rect: () => React.createElement('rect'),
  Stop: () => React.createElement('stop'),
  Text: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('text', {}, children),
}));
vi.mock('lucide-react-native', () => {
  const icon = (name: string) => () =>
    React.createElement('svg', { 'data-icon': name });
  const names = [
    'AlertCircle', 'AlertTriangle', 'ArrowLeft', 'Ban', 'Calendar',
    'CameraOff', 'Check', 'ChevronDown', 'ChevronLeft', 'ChevronRight',
    'ChevronUp', 'Clock', 'Copy', 'ExternalLink', 'EyeOff', 'Flame',
    'Heart', 'Minus', 'Pencil', 'PenLine', 'Plus', 'RefreshCw',
    'RotateCcw', 'Search', 'ShieldAlert', 'ShieldCheck', 'Trash2',
    'WifiOff', 'X',
  ];
  return Object.fromEntries(names.map((n) => [n, icon(n)]));
});
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: vi.fn() },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts && 'count' in opts ? `${key}:${String(opts.count)}` : key,
    i18n: { language: 'zh-TW', changeLanguage: vi.fn(async () => {}) },
  }),
}));

vi.mock('../services/image-service', () => imageServiceMocks);
vi.mock('../components/WeekStrip', async () => {
  const actual = await vi.importActual<typeof import('../components/WeekStrip')>(
    '../components/WeekStrip'
  );
  return {
    ...actual,
    WeekStrip: (props: Parameters<typeof actual.WeekStrip>[0]) => {
      weekStripPropsLog.push({
        selectedDateKey: props.selectedDateKey,
        summariesByDate: props.summariesByDate,
      });
      return actual.WeekStrip(props);
    },
  };
});

import FavoritesScreen from '../app/(tabs)/favorites';
import TodayScreen from '../app/(tabs)/index';
import SettingsScreen from '../app/(tabs)/settings';
import TrendsScreen from '../app/(tabs)/trends';
import { MealDetailScreenContent } from '../app/meal/[id]';
import ReviewScreen from '../app/review';
import { CalendarHeatmap } from '../components/CalendarHeatmap';
import { CalorieRing } from '../components/CalorieRing';
import { FoodItemRow } from '../components/FoodItemRow';
import { FrequentMealsRow } from '../components/FrequentMealsRow';
import { GlassToastHost } from '../components/GlassToastHost';
import { resolveMealIconKind } from '../components/MealCategoryIcon';
import { MealCard } from '../components/MealCard';
import { WeekStrip } from '../components/WeekStrip';
import { WeightChart } from '../components/WeightChart';
import { runMigrations } from '../db/migrations';
import {
  createMeal,
  getMealById,
  getMealsByDate,
  getSoftDeletedMeals,
} from '../db/repositories/mealsRepo';
import type { DbClient } from '../db/client';
import en from '../i18n/en.json';
import zhTW from '../i18n/zh-TW.json';
import {
  DEFAULT_API_BASE_URL,
  useAppStore,
} from '../store/useAppStore';
import {
  CURRENT_AI_DISCLOSURE_VERSION,
} from '@calos/shared';
import { resolveAiPrivacyConfig } from '../services/ai-consent';
import {
  resetMealDeleteStore,
  useMealDeleteStore,
} from '../store/useMealDeleteStore';
import { useReviewDraftStore } from '../store/useReviewDraftStore';
import { useToastStore } from '../store/useToastStore';
import { ThemeProvider } from '../theme/ThemeProvider';
import { DARK_COLORS, LIGHT_COLORS, TYPOGRAPHY } from '../theme/tokens';
import { createInMemoryTestDb } from './sqlite-test-adapter';

class NodeStub {
  nodeType: number;
  tagName: string;
  nodeName: string;
  childNodes: NodeStub[] = [];
  parentNode: NodeStub | null = null;
  style: Record<string, unknown> = {};
  attributes: Record<string, string> = {};
  ownerDocument: NodeStub | null = null;
  nodeValue?: string;
  textContent = '';
  defaultView?: typeof globalThis;
  documentElement?: NodeStub;
  body?: NodeStub;
  createElement?: (tag: string) => NodeStub;
  createElementNS?: (_ns: string, tag: string) => NodeStub;
  createTextNode?: (txt: string) => NodeStub;
  createComment?: (txt: string) => NodeStub;
  constructor(nodeType: number, tagName: string) {
    this.nodeType = nodeType;
    this.tagName = tagName;
    this.nodeName = tagName;
  }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get nextSibling(): NodeStub | null {
    if (!this.parentNode) return null;
    const i = this.parentNode.childNodes.indexOf(this);
    return this.parentNode.childNodes[i + 1] ?? null;
  }
  appendChild(c: NodeStub) {
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    this.childNodes.push(c);
    return c;
  }
  insertBefore(c: NodeStub, ref: NodeStub | null) {
    if (!ref) return this.appendChild(c);
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    const i = this.childNodes.indexOf(ref);
    if (i >= 0) this.childNodes.splice(i, 0, c);
    else this.childNodes.push(c);
    return c;
  }
  removeChild(c: NodeStub) {
    const i = this.childNodes.indexOf(c);
    if (i >= 0) this.childNodes.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  setAttribute(k: string, v: string) { this.attributes[k] = String(v); }
  removeAttribute(k: string) { delete this.attributes[k]; }
  addEventListener() {}
  removeEventListener() {}
  dispatchEvent() { return true; }
}
class HTMLIFrameElementStub extends NodeStub {}

function serializeNode(n: NodeStub): string {
  if (n.nodeType === 3) return n.nodeValue ?? n.textContent;
  if (n.nodeType !== 1) return '';
  const inner =
    n.childNodes.length > 0
      ? n.childNodes.map(serializeNode).join('')
      : n.textContent;
  return `<${n.tagName.toLowerCase()}>${inner}</${n.tagName.toLowerCase()}>`;
}

const PROFILE: UserProfile = {
  id: 1,
  gender: 'male',
  age: 28,
  heightCm: 175,
  weightKg: 68.4,
  targetWeightKg: 66,
  activityLevel: 'moderate',
  goalType: 'lose',
  weeklyRateKg: 0.5,
  targetCalories: 2492,
  targetProteinG: 156,
  targetCarbsG: 280,
  targetFatG: 83,
  isManualOverride: false,
  locale: 'zh-TW',
  unitSystem: 'metric',
  themeMode: 'light',
  onboardingCompleted: true,
  updatedAt: '2026-12-31T00:00:00.000Z',
};

const SAMPLE_MEAL: Meal = {
  id: 'm-1',
  dateKey: '2026-12-31',
  eatenAt: '2026-12-31T12:40:00.000Z',
  mealType: 'lunch',
  sourceType: 'photo_food',
  title: '慢煮雞胸藜麥碗',
  userNote: null,
  photoLocalUri: null,
  totalCalories: 520,
  totalProteinG: 59,
  totalCarbsG: 44,
  totalFatG: 12,
  totalSugarG: null,
  totalSodiumMg: null,
  aiConfidence: 'high',
  isFavorite: false,
  createdAt: '2026-12-31T12:40:00.000Z',
  updatedAt: '2026-12-31T12:40:00.000Z',
  items: [],
};

describe('Flagship 5-page redesign & 40% copy reduction', () => {
  let doc: NodeStub;
  let createRootFn: typeof import('react-dom/client').createRoot;
  const saved: Record<string, unknown> = {};

  beforeAll(async () => {
    const g = globalThis as Record<string, unknown>;
    for (const k of [
      'window',
      'document',
      'Node',
      'Element',
      'HTMLElement',
      'HTMLIFrameElement',
      'IS_REACT_ACT_ENVIRONMENT',
    ]) {
      saved[k] = g[k];
    }
    doc = new NodeStub(9, '#document');
    doc.ownerDocument = doc;
    doc.defaultView = globalThis;
    doc.documentElement = new NodeStub(1, 'HTML');
    doc.body = new NodeStub(1, 'BODY');
    doc.createElement = (tag: string) => {
      const n = new NodeStub(1, tag.toUpperCase());
      n.ownerDocument = doc;
      return n;
    };
    doc.createElementNS = (_ns: string, tag: string) => doc.createElement!(tag);
    doc.createTextNode = (txt: string) => {
      const n = new NodeStub(3, '#text');
      n.nodeValue = String(txt);
      n.textContent = String(txt);
      n.ownerDocument = doc;
      return n;
    };
    doc.createComment = (txt: string) => {
      const n = new NodeStub(8, '#comment');
      n.nodeValue = String(txt);
      n.ownerDocument = doc;
      return n;
    };
    g.window = globalThis;
    g.document = doc;
    g.Node = NodeStub;
    g.Element = NodeStub;
    g.HTMLElement = NodeStub;
    g.HTMLIFrameElement = HTMLIFrameElementStub;
    g.IS_REACT_ACT_ENVIRONMENT = true;
    createRootFn = (await import('react-dom/client')).createRoot;
  });

  afterAll(() => {
    const g = globalThis as Record<string, unknown>;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
  });

  beforeEach(() => {
    capturedPressables.length = 0;
    capturedTextInputs.length = 0;
    capturedTexts.length = 0;
    weekStripPropsLog.length = 0;
    focusCallbacks.clear();
    imageServiceMocks.checkThumbnailExists.mockReset().mockResolvedValue(true);
    imageServiceMocks.readThumbnailBase64
      .mockReset()
      .mockResolvedValue('SAVED_PHOTO_BASE64');
    routerBackSpy.mockReset();
    routerReplaceSpy.mockReset();
    routerPushSpy.mockReset();
    resetMealDeleteStore();
    useToastStore.getState().dismissToast();
    useReviewDraftStore.getState().clearDraft();
    useAppStore.setState({
      db: null,
      profile: PROFILE,
      deviceId: 'dev-flagship',
      apiBaseUrl: DEFAULT_API_BASE_URL,
      selectedDateKey: '2026-12-31',
      dataVersion: 0,
      isInitialized: true,
    });
  });

  afterEach(() => {
    focusCallbacks.clear();
    resetMealDeleteStore();
    useToastStore.getState().dismissToast();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('uses Flagship typography scale (hero 44 > title 24)', () => {
    expect(TYPOGRAPHY.pageTitle.fontSize).toBe(24);
    expect(TYPOGRAPHY.pageTitle.fontWeight).toBe('700');
    expect(TYPOGRAPHY.heroNumber.fontSize).toBe(44);
    expect(TYPOGRAPHY.heroNumber.fontWeight).toBe('700');
    expect(TYPOGRAPHY.kpiNumber.fontSize).toBe(22);
  });

  it('renders Flagship CalorieRing (112px + ringDone), monochrome MealCard with mealType + more menu, and hides empty FrequentMealsRow', () => {
    expect(resolveMealIconKind('無糖燕麥拿鐵')).toBe('drink');
    expect(resolveMealIconKind('慢煮雞胸藜麥碗')).toBe('protein_bowl');
    expect(resolveMealIconKind('水煮蛋')).toBe('protein_bowl');
    expect(resolveMealIconKind('蝦餃燒賣')).toBe('dim_sum');
    expect(resolveMealIconKind('滑蛋叉燒飯')).toBe('rice_noodle');

    const ringHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={1280} target={2492} dateKey="2026-12-31" />
      </ThemeProvider>
    );
    expect(ringHtml).toContain('today.ringDone');
    expect(ringHtml).toContain('cx="56" cy="56" r="51.5"');

    const cardHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <MealCard
          meal={SAMPLE_MEAL}
          onPress={() => {}}
          onToggleFavorite={() => {}}
          onDelete={() => {}}
          onCopy={() => {}}
        />
      </ThemeProvider>
    );
    expect(cardHtml).toContain('today.lunch');
    expect(cardHtml).toContain('today.moreActions');
    expect(cardHtml).toContain('<path');

    const emptyFreqHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <FrequentMealsRow
          cards={[]}
          loaded
          todayKey="2026-12-31"
          yesterdayKey="2026-12-30"
          locale="zh-TW"
          loggingKeys={new Set()}
          onLog={() => {}}
          onAddFavorite={() => {}}
          onHide={() => {}}
        />
      </ThemeProvider>
    );
    expect(emptyFreqHtml).toBe('');
  });

  it('renders ReviewScreen unified card with collapsible note, hidden AI button on labels, and bottom-sheet AI refine disclosure', async () => {
    useReviewDraftStore.getState().setDraft({
      mealTitle: '滑蛋叉燒飯',
      mealType: 'dinner',
      dateKey: '2026-12-31',
      eatenAt: '2026-12-31T19:05:00.000Z',
      sourceType: 'photo_food',
      aiConfidence: 'high',
      userNote: null,
      tempPhotoUri: null,
      aiImageBase64: 'BASE64',
      aiImageMimeType: 'image/jpeg',
      items: [
        {
          name: '蜜汁叉燒',
          portionLabel: '120g',
          estimatedGrams: 120,
          quantityMultiplier: 1,
          baseCalories: 285,
          baseProteinG: 20,
          baseCarbsG: 13,
          baseFatG: 17,
          sortOrder: 0,
        },
      ],
    });

    capturedPressables.length = 0;
    const container = doc.createElement!('div');
    const root = createRootFn(container);
    await React.act(async () => {
      root.render(
        <ThemeProvider themeMode="dark">
          <ReviewScreen />
        </ThemeProvider>
      );
      await new Promise((r) => setImmediate(r));
    });

    const closed = serializeNode(container);
    expect(closed).toContain('review.noteLabel');
    expect(closed).toContain('review.refineBtn');
    expect(closed).not.toContain('review.refinePhotoAttachNotice');

    const refineBtn = [...capturedPressables]
      .reverse()
      .find((p) => p.label === 'review.refineBtn');
    expect(refineBtn?.onPress).toBeTypeOf('function');
    await React.act(async () => {
      refineBtn!.onPress!();
      await new Promise((r) => setImmediate(r));
    });
    const opened = serializeNode(container);
    expect(opened).toContain('review.refinePhotoAttachNotice');
    await React.act(async () => {
      root.unmount();
      await new Promise((r) => setImmediate(r));
    });

    // Label mode hides AI Refine button
    useReviewDraftStore.getState().setDraft({
      mealTitle: '燕麥餅乾',
      mealType: 'snack',
      dateKey: '2026-12-31',
      eatenAt: '2026-12-31T15:00:00.000Z',
      sourceType: 'photo_label',
      aiConfidence: 'high',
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
          portionLabel: '200g',
          estimatedGrams: 200,
          quantityMultiplier: 1,
          baseCalories: 900,
          baseProteinG: 12,
          baseCarbsG: 130,
          baseFatG: 36,
          sortOrder: 0,
        },
      ],
    });
    const labelHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <ReviewScreen />
      </ThemeProvider>
    );
    expect(labelHtml).not.toContain('review.refineBtn');
  });

  it('renders Trends (no eyebrow, compact weight empty row, Monday-first calendar), Favorites (no eyebrow), and Settings (no eyebrow, no 2-col status card, default connection label, G3 screen-reader rules)', () => {
    const trendsHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <TrendsScreen />
      </ThemeProvider>
    );
    expect(trendsHtml).not.toContain('trends.eyebrow');
    expect(trendsHtml).not.toContain('trends.kpiDelta');
    expect(trendsHtml).not.toContain('trends.kpiStreakSummary');

    const emptyWeightHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <WeightChart logs={[]} unitSystem="metric" />
      </ThemeProvider>
    );
    expect(emptyWeightHtml).toContain('trends.noWeightData');

    const calHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CalendarHeatmap
          year={2026}
          month={12}
          dailySummaries={[]}
          targetCalories={2492}
          selectedDateKey="2026-12-30"
          todayDateKey="2026-12-31"
          onChangeMonth={() => {}}
          onSelectDateKey={() => {}}
        />
      </ThemeProvider>
    );
    // Monday-first: '一' appears before '日'
    expect(calHtml.indexOf('一')).toBeLessThan(calHtml.indexOf('日'));
    expect(calHtml).not.toContain('trends.legendOnTarget');

    const favHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <FavoritesScreen />
      </ThemeProvider>
    );
    expect(favHtml).not.toContain('favorites.eyebrow');

    capturedPressables.length = 0;
    capturedTexts.length = 0;
    const settingsHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    expect(settingsHtml).not.toContain('settings.eyebrow');
    expect(settingsHtml).not.toContain('settings.neverBackedUpHint');
    expect(settingsHtml).not.toContain('settings.statusQuotaToday');
    expect(settingsHtml).not.toContain('settings.advancedCollapsed');
    expect(settingsHtml).toContain('settings.connectionDefault');

    const policyRow = capturedPressables.find(
      (p) => p.role === 'link' && p.textContent.includes('consent.privacyPolicyRowLabel')
    );
    expect(policyRow?.label).toBeUndefined();
    const consentStatus = capturedTexts.find(
      (t) => t.textContent === 'consent.statusProviderUnknown'
    );
    expect(consentStatus?.numberOfLines).toBeUndefined();

    // Custom connection URL switches label to connectionCustom
    useAppStore.setState({ apiBaseUrl: 'https://custom.example.com' });
    const customSettingsHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    expect(customSettingsHtml).toContain('settings.connectionCustom');
  });

  it('keeps concise Flagship copy and verbatim compliance strings in both locales', () => {
    expect(zhTW.today.title).toBe('今日');
    expect(zhTW.review.title).toBe('確認餐點');
    expect(zhTW.trends.title).toBe('趨勢');
    expect(zhTW.favorites.title).toBe('常用');
    expect(zhTW.settings.rowTheme).toBe('外觀');
    expect(zhTW.settings.rowLanguage).toBe('語言');
    expect(zhTW.settings.rowUnitSystem).toBe('單位');
    expect(zhTW.settings.rowDevSettings).toBe('連線設定');
    expect(zhTW.review.refinePhotoAttachNotice).toContain('草稿相片');
    expect(zhTW.review.refineSavedPhotoAttachNotice).toContain('已儲存嘅相片');
    expect(zhTW.consent.detailRetentionVerified).toContain('CSAM');
    expect(en.review.refinePhotoAttachNotice).toContain('draft photo');
    expect(en.consent.detailRetentionVerified).toContain('CSAM');
    expect(zhTW.mealDetail.addNote).toBe('加備註');
    expect(en.mealDetail.addNote).toBe('Add note');
    expect(zhTW.favorites.logMealAction).toContain('{{title}}');
    expect(zhTW.favorites.unfavoriteMealAction).toContain('{{title}}');
    expect(zhTW.favorites.favoriteMealAction).toContain('{{title}}');
    expect(en.favorites.logMealAction).toContain('{{title}}');
  });

  it('reopens the AI refine drawer (showing P2 disclosure) instead of sending immediately when tapping outer Retry on ReviewScreen and MealDetailScreen', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: { code: 'SERVER_ERROR', message: 'fail' } }),
    }));
    vi.stubGlobal('fetch', fetchSpy);

    const verifiedBackend = 'https://calos-retry-test.example.run.app';
    const privacyCfg = resolveAiPrivacyConfig({
      EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: verifiedBackend,
      EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
      EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
      EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
    });

    const handle = createInMemoryTestDb();
    try {
      await runMigrations(handle.client);
      useAppStore.getState().initialize({
        db: handle.client,
        profile: PROFILE,
        deviceId: '33333333-3333-4333-8333-999999999999',
        apiBaseUrlOverride: verifiedBackend,
        aiPrivacyConfig: privacyCfg,
        aiConsent: {
          granted: true,
          backendUrl: verifiedBackend,
          providerRouteId: privacyCfg.providerRouteId,
          disclosureVersion: privacyCfg.disclosureVersion,
          updatedAt: new Date().toISOString(),
        },
      });

      // 1) ReviewScreen with draft photo
      useReviewDraftStore.getState().setDraft({
        mealTitle: '燒味飯',
        mealType: 'lunch',
        dateKey: '2026-12-30',
        eatenAt: '2026-12-30T12:30:00.000Z',
        sourceType: 'photo_food',
        aiConfidence: 'high',
        userNote: null,
        tempPhotoUri: null,
        aiImageBase64: 'DRAFT_IMG',
        aiImageMimeType: 'image/jpeg',
        items: [
          {
            name: '燒味飯',
            portionLabel: '1 盒',
            estimatedGrams: 350,
            quantityMultiplier: 1,
            baseCalories: 650,
            baseProteinG: 30,
            baseCarbsG: 75,
            baseFatG: 24,
            sortOrder: 0,
          },
        ],
      });

      capturedPressables.length = 0;
      capturedTextInputs.length = 0;
      const revContainer = doc.createElement!('div');
      const revRoot = createRootFn(revContainer);
      try {
        await React.act(async () => {
          revRoot.render(
            <ThemeProvider themeMode="light">
              <ReviewScreen />
            </ThemeProvider>
          );
          await new Promise((r) => setImmediate(r));
        });
        const openRevBtn = capturedPressables.find((p) => p.label === 'review.refineBtn');
        await React.act(async () => {
          openRevBtn!.onPress!();
          await new Promise((r) => setImmediate(r));
        });
        const revInput = [...capturedTextInputs]
          .reverse()
          .find((i) => i.placeholder === 'review.refinePlaceholder');
        expect(revInput?.onChangeText).toBeTypeOf('function');
        await React.act(async () => {
          revInput!.onChangeText!('白飯減半');
          await new Promise((r) => setImmediate(r));
        });
        const revSubmit = [...capturedPressables]
          .reverse()
          .find((p) => p.label === 'review.refineSubmitBtn');
        await React.act(async () => {
          revSubmit!.onPress!();
          await new Promise((r) => setTimeout(r, 25));
        });
        expect(fetchSpy).toHaveBeenCalledTimes(1);

        // Close drawer -> outer StatusBanner shows Retry without disclosure
        const revClose = [...capturedPressables]
          .reverse()
          .find((p) => p.label === 'common.cancel');
        await React.act(async () => {
          revClose!.onPress!();
          await new Promise((r) => setImmediate(r));
        });
        expect(serializeNode(revContainer)).toContain('common.retry');
        expect(serializeNode(revContainer)).not.toContain('review.refinePhotoAttachNotice');

        // Tapping outer Retry re-opens drawer with P2 disclosure, zero new fetch calls
        const revOuterRetry = [...capturedPressables]
          .reverse()
          .find((p) => p.textContent.includes('common.retry'));
        await React.act(async () => {
          revOuterRetry!.onPress!();
          await new Promise((r) => setImmediate(r));
        });
        expect(serializeNode(revContainer)).toContain('review.refinePhotoAttachNotice');
        expect(fetchSpy).toHaveBeenCalledTimes(1);
      } finally {
        await React.act(async () => {
          revRoot.unmount();
          await new Promise((r) => setImmediate(r));
        });
      }

      // 2) MealDetailScreenContent (use id 'm1' to match mocked useLocalSearchParams)
      fetchSpy.mockClear();
      await createMeal(handle.client, {
        id: 'm1',
        dateKey: '2026-12-30',
        eatenAt: '2026-12-30T12:30:00.000Z',
        mealType: 'lunch',
        sourceType: 'text_ai',
        title: '雞胸沙律',
        userNote: null,
        photoLocalUri: null,
        aiConfidence: 'high',
        isFavorite: false,
        items: [
          {
            name: '雞胸沙律',
            portionLabel: '1 份',
            estimatedGrams: 250,
            quantityMultiplier: 1,
            baseCalories: 350,
            baseProteinG: 32,
            baseCarbsG: 18,
            baseFatG: 14,
            sortOrder: 0,
          },
        ],
      });
      const meal = await getMealById(handle.client, 'm1');
      capturedPressables.length = 0;
      capturedTextInputs.length = 0;
      const mdContainer = doc.createElement!('div');
      const mdRoot = createRootFn(mdContainer);
      try {
        await React.act(async () => {
          mdRoot.render(
            <ThemeProvider themeMode="light">
              <MealDetailScreenContent initialMeal={meal} />
            </ThemeProvider>
          );
          await new Promise((r) => setImmediate(r));
        });
        const openMdBtn = capturedPressables.find((p) => p.label === 'review.refineBtn');
        await React.act(async () => {
          openMdBtn!.onPress!();
          await new Promise((r) => setImmediate(r));
        });
        const mdInput = [...capturedTextInputs]
          .reverse()
          .find((i) => i.placeholder === 'review.refinePlaceholder');
        await React.act(async () => {
          mdInput!.onChangeText!('走醬');
          await new Promise((r) => setImmediate(r));
        });
        const mdSubmit = [...capturedPressables]
          .reverse()
          .find((p) => p.label === 'review.refineSubmitBtn');
        await React.act(async () => {
          mdSubmit!.onPress!();
          await new Promise((r) => setTimeout(r, 25));
        });
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const mdClose = [...capturedPressables]
          .reverse()
          .find((p) => p.label === 'common.cancel');
        await React.act(async () => {
          mdClose!.onPress!();
          await new Promise((r) => setImmediate(r));
        });
        expect(serializeNode(mdContainer)).not.toContain('review.refineTextOnlyNotice');
        const mdOuterRetry = [...capturedPressables]
          .reverse()
          .find((p) => p.textContent.includes('common.retry'));
        await React.act(async () => {
          mdOuterRetry!.onPress!();
          await new Promise((r) => setImmediate(r));
        });
        expect(serializeNode(mdContainer)).toContain('review.refineTextOnlyNotice');
        expect(fetchSpy).toHaveBeenCalledTimes(1);
      } finally {
        await React.act(async () => {
          mdRoot.unmount();
          await new Promise((r) => setImmediate(r));
        });
      }
    } finally {
      handle.close();
    }
  });

  it('meets WCAG >= 4.5:1 contrast on light & dark interactive status/brand tokens and avoids pressed opacity drops', async () => {
    const parseColor = (c: string): [number, number, number, number] => {
      if (c.startsWith('#')) {
        const n = Number.parseInt(c.slice(1), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
      }
      const m = /rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\s*\)/.exec(c);
      if (!m) throw new Error(`Unsupported color: ${c}`);
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    };
    const composite = (fg: string, bg: string): [number, number, number] => {
      const f = parseColor(fg);
      const b = parseColor(bg);
      return [
        Math.round(f[0] * f[3] + b[0] * (1 - f[3])),
        Math.round(f[1] * f[3] + b[1] * (1 - f[3])),
        Math.round(f[2] * f[3] + b[2] * (1 - f[3])),
      ];
    };
    const lum = (rgb: [number, number, number]) => {
      const v = rgb.map((ch) => {
        const s = ch / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    };
    const ratio = (fg: string, bg: [number, number, number]) => {
      const l1 = lum(composite(fg, `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`));
      const l2 = lum(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const lightWhite = composite(LIGHT_COLORS.bgSurface, LIGHT_COLORS.bgSurface);
    const lightCanvas = composite(LIGHT_COLORS.bgCanvas, LIGHT_COLORS.bgCanvas);
    const lightGlass = composite(LIGHT_COLORS.glassSurfaceStrong, LIGHT_COLORS.bgCanvas);
    expect(ratio(LIGHT_COLORS.statusOver, composite(LIGHT_COLORS.statusOverSoft, LIGHT_COLORS.bgSurface))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(LIGHT_COLORS.statusOver, composite(LIGHT_COLORS.statusOverSoft, LIGHT_COLORS.bgCanvas))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(LIGHT_COLORS.textInverse, composite(LIGHT_COLORS.statusOver, LIGHT_COLORS.statusOver))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(LIGHT_COLORS.statusWarning, composite(LIGHT_COLORS.statusWarningSoft, LIGHT_COLORS.bgSurface))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(LIGHT_COLORS.statusWarning, composite(LIGHT_COLORS.statusWarningSoft, `rgb(${lightGlass.join(',')})`))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(LIGHT_COLORS.brandPrimary, composite(LIGHT_COLORS.brandPrimarySoft, LIGHT_COLORS.bgSurface))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(LIGHT_COLORS.brandPrimary, composite(LIGHT_COLORS.brandPrimarySoft, LIGHT_COLORS.bgCanvas))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(LIGHT_COLORS.textInverse, composite(LIGHT_COLORS.brandPrimary, LIGHT_COLORS.brandPrimary))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(LIGHT_COLORS.brandPrimary, lightWhite)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(LIGHT_COLORS.brandPrimary, lightCanvas)).toBeGreaterThanOrEqual(4.5);

    const darkGlass = composite(DARK_COLORS.glassSurfaceStrong, DARK_COLORS.bgCanvas);
    expect(ratio(DARK_COLORS.statusOver, composite(DARK_COLORS.statusOverSoft, DARK_COLORS.bgSurface))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(DARK_COLORS.statusWarning, composite(DARK_COLORS.statusWarningSoft, `rgb(${darkGlass.join(',')})`))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(DARK_COLORS.brandPrimary, composite(DARK_COLORS.brandPrimarySoft, DARK_COLORS.bgSurface))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(DARK_COLORS.textInverse, composite(DARK_COLORS.brandPrimary, DARK_COLORS.brandPrimary))).toBeGreaterThanOrEqual(4.5);

    // Popover delete item keeps full opacity when pressed
    capturedPressables.length = 0;
    const container = doc.createElement!('div');
    const root = createRootFn(container);
    await React.act(async () => {
      root.render(
        <ThemeProvider themeMode="dark">
          <MealCard
            meal={SAMPLE_MEAL}
            onPress={() => {}}
            onToggleFavorite={() => {}}
            onDelete={() => {}}
            onCopy={() => {}}
          />
        </ThemeProvider>
      );
      await new Promise((r) => setImmediate(r));
    });
    const moreBtn = capturedPressables.find((p) =>
      p.label?.includes('today.moreActions')
    );
    expect(moreBtn?.accessibilityState?.expanded).toBe(false);
    try {
      await React.act(async () => {
        (moreBtn!.onPress as (e?: unknown) => void)({ stopPropagation: () => {} });
        await new Promise((r) => setImmediate(r));
      });
      const moreBtnAfter = [...capturedPressables]
        .reverse()
        .find((p) => p.label?.includes('today.moreActions'));
      expect(moreBtnAfter?.accessibilityState?.expanded).toBe(true);
      const deleteMenuItem = [...capturedPressables]
        .reverse()
        .find((p) => p.textContent === 'common.delete');
      expect(deleteMenuItem?.pressedStyle?.opacity ?? 1).toBe(1);
    } finally {
      await React.act(async () => {
        root.unmount();
        await new Promise((r) => setImmediate(r));
      });
    }
  });

  it('requires hold-to-confirm or assistive direct delete on MealCard popover and swipe delete', async () => {
    vi.useFakeTimers();
    const onDelete = vi.fn();
    capturedPressables.length = 0;
    const container = doc.createElement!('div');
    const root = createRootFn(container);
    await React.act(async () => {
      root.render(
        <ThemeProvider themeMode="light">
          <MealCard
            meal={SAMPLE_MEAL}
            onPress={() => {}}
            onToggleFavorite={() => {}}
            onDelete={onDelete}
            onCopy={() => {}}
          />
        </ThemeProvider>
      );
    });

    try {
      // Swipe delete opens modal without calling onDelete immediately
      const swipeDel = capturedPressables.find((p) =>
        p.label?.includes('today.deleteMealAction')
      );
      expect(swipeDel?.onPress).toBeTypeOf('function');
      await React.act(async () => {
        swipeDel!.onPress!();
      });
      expect(onDelete).not.toHaveBeenCalled();

      // Holding < 800ms cancels
      const holdBtn = [...capturedPressables]
        .reverse()
        .find((p) => p.label === 'today.holdToDelete');
      expect(holdBtn?.onPressIn).toBeTypeOf('function');
      await React.act(async () => {
        holdBtn!.onPressIn!();
        vi.advanceTimersByTime(400);
        holdBtn!.onPressOut!();
        vi.advanceTimersByTime(600);
      });
      expect(onDelete).not.toHaveBeenCalled();

      // Holding full 800ms triggers delete
      await React.act(async () => {
        holdBtn!.onPressIn!();
        vi.advanceTimersByTime(800);
      });
      expect(onDelete).toHaveBeenCalledTimes(1);

      // Popover delete opens modal too and supports direct assistive button (fresh card instance)
      onDelete.mockClear();
      await React.act(async () => {
        root.unmount();
      });
      capturedPressables.length = 0;
      const popContainer = doc.createElement!('div');
      const popRoot = createRootFn(popContainer);
      try {
        await React.act(async () => {
          popRoot.render(
            <ThemeProvider themeMode="light">
              <MealCard
                meal={SAMPLE_MEAL}
                onPress={() => {}}
                onToggleFavorite={() => {}}
                onDelete={onDelete}
                onCopy={() => {}}
              />
            </ThemeProvider>
          );
        });
        const moreBtn = [...capturedPressables]
          .reverse()
          .find((p) => p.label?.includes('today.moreActions'));
        await React.act(async () => {
          (moreBtn!.onPress as (e?: unknown) => void)({ stopPropagation: () => {} });
        });
        const popDel = [...capturedPressables]
          .reverse()
          .find((p) => p.textContent === 'common.delete');
        await React.act(async () => {
          popDel!.onPress!();
        });
        expect(onDelete).not.toHaveBeenCalled();
        const directBtn = [...capturedPressables]
          .reverse()
          .find((p) => p.label === 'today.directDeleteAccessible');
        expect(directBtn?.onPress).toBeTypeOf('function');
        await React.act(async () => {
          directBtn!.onPress!();
        });
        expect(onDelete).toHaveBeenCalledTimes(1);
      } finally {
        await React.act(async () => {
          popRoot.unmount();
        });
      }
    } finally {
      await React.act(async () => {
        root.unmount();
      });
    }
  });

  it('soft-deletes meals from MealDetail with 5s undo, hides AI refine on saved label meals, and reopens drawer on outer retry', async () => {
    const handle = createInMemoryTestDb();
    try {
      await runMigrations(handle.client);
      await createMeal(handle.client, {
        id: 'm1',
        dateKey: '2026-12-30',
        eatenAt: '2026-12-30T15:00:00.000Z',
        mealType: 'snack',
        sourceType: 'photo_label',
        title: '燕麥餅乾',
        userNote: null,
        photoLocalUri: null,
        aiConfidence: 'high',
        isFavorite: false,
        items: [
          {
            name: '燕麥餅乾',
            portionLabel: '100g',
            estimatedGrams: 100,
            quantityMultiplier: 1,
            baseCalories: 450,
            baseProteinG: 6,
            baseCarbsG: 65,
            baseFatG: 18,
            sortOrder: 0,
          },
        ],
      });
      const labelMeal = await getMealById(handle.client, 'm1');
      expect(labelMeal).not.toBeNull();

      useAppStore.setState({ db: handle.client });
      const labelHtml = renderToStaticMarkup(
        <ThemeProvider themeMode="light">
          <MealDetailScreenContent initialMeal={labelMeal} />
        </ThemeProvider>
      );
      expect(labelHtml).toContain('review.labelBadge');
      expect(labelHtml).not.toContain('review.refineBtn');

      // Confirm delete soft-deletes and Undo restores
      capturedPressables.length = 0;
      const container = doc.createElement!('div');
      const root = createRootFn(container);
      try {
        await React.act(async () => {
          root.render(
            <ThemeProvider themeMode="light">
              <MealDetailScreenContent initialMeal={labelMeal} />
            </ThemeProvider>
          );
          await new Promise((r) => setImmediate(r));
        });
        const trashBtn = capturedPressables.find(
          (p) => p.label === 'mealDetail.deleteMeal'
        );
        await React.act(async () => {
          trashBtn!.onPress!();
          await new Promise((r) => setImmediate(r));
        });
        const directDelete = [...capturedPressables]
          .reverse()
          .find((p) => p.label === 'today.directDeleteAccessible');
        expect(directDelete?.onPress).toBeTypeOf('function');
        await React.act(async () => {
          directDelete!.onPress!();
          await new Promise((r) => setTimeout(r, 15));
        });
        // Hidden from normal read during 5s undo window, toast provides Undo
        expect(await getMealById(handle.client, 'm1')).toBeNull();
        const undoToast = useToastStore.getState().toast;
        expect(undoToast?.actionLabel).toBe('common.undo');
        await React.act(async () => {
          undoToast!.onAction!();
          await new Promise((r) => setTimeout(r, 15));
        });
        expect(await getMealById(handle.client, 'm1')).not.toBeNull();
      } finally {
        await React.act(async () => {
          root.unmount();
          await new Promise((r) => setImmediate(r));
        });
      }
    } finally {
      handle.close();
    }
  });

  it('adds comma formatting on CalorieRing, labels all 5 FoodItemRow numeric inputs & accordion state, opens in-app discard modal on Review back, and includes meal title in Favorites a11y labels', async () => {
    const ringHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={650} target={2492} dateKey="2026-12-30" />
      </ThemeProvider>
    );
    expect(ringHtml).toContain('1,842');

    // FoodItemRow expanded labels & expanded state
    capturedPressables.length = 0;
    capturedTextInputs.length = 0;
    const foodItem = {
      id: 'item-1',
      name: '蜜汁叉燒',
      portionLabel: '120g',
      estimatedGrams: 120,
      quantityMultiplier: 1,
      baseCalories: 285,
      baseProteinG: 20,
      baseCarbsG: 13,
      baseFatG: 17,
      sortOrder: 0,
    };
    const collapsedHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <FoodItemRow
          item={foodItem}
          unitSystem="metric"
          variant="compact"
          expanded={false}
          onToggleExpand={() => {}}
          onChange={() => {}}
          onDelete={() => {}}
          canDelete
        />
      </ThemeProvider>
    );
    expect(collapsedHtml).toContain('蜜汁叉燒');
    const collapsedHeader = capturedPressables.find((p) =>
      p.label?.includes('蜜汁叉燒')
    );
    expect(collapsedHeader?.accessibilityState?.expanded).toBe(false);

    capturedPressables.length = 0;
    capturedTextInputs.length = 0;
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <FoodItemRow
          item={foodItem}
          unitSystem="metric"
          variant="compact"
          expanded
          onToggleExpand={() => {}}
          onChange={() => {}}
          onDelete={() => {}}
          canDelete
        />
      </ThemeProvider>
    );
    const expandedHeader = capturedPressables.find((p) =>
      p.label?.includes('蜜汁叉燒')
    );
    expect(expandedHeader?.accessibilityState?.expanded).toBe(true);
    const labels = capturedTextInputs.map((i) => i.accessibilityLabel);
    expect(labels).toContain('蜜汁叉燒 review.calories');
    expect(labels).toContain('蜜汁叉燒 review.grams (common.grams)');
    expect(labels).toContain('蜜汁叉燒 review.protein');
    expect(labels).toContain('蜜汁叉燒 review.carbs');
    expect(labels).toContain('蜜汁叉燒 review.fat');

    // ReviewScreen back button opens in-app discard modal and clears draft on confirm
    useReviewDraftStore.getState().setDraft({
      mealTitle: '測試草稿',
      mealType: 'lunch',
      dateKey: '2026-12-30',
      eatenAt: '2026-12-30T12:00:00.000Z',
      sourceType: 'manual',
      aiConfidence: null,
      userNote: null,
      tempPhotoUri: null,
      aiImageBase64: null,
      aiImageMimeType: null,
      items: [foodItem],
    });
    capturedPressables.length = 0;
    const container = doc.createElement!('div');
    const root = createRootFn(container);
    try {
      await React.act(async () => {
        root.render(
          <ThemeProvider themeMode="light">
            <ReviewScreen />
          </ThemeProvider>
        );
        await new Promise((r) => setImmediate(r));
      });
      const backBtn = capturedPressables.find((p) => p.label === 'common.back');
      expect(backBtn?.onPress).toBeTypeOf('function');
      await React.act(async () => {
        backBtn!.onPress!();
        await new Promise((r) => setImmediate(r));
      });
      expect(serializeNode(container)).toContain('review.discardTitle');
      const discardConfirm = [...capturedPressables]
        .reverse()
        .find((p) => p.label === 'review.discardConfirm');
      await React.act(async () => {
        discardConfirm!.onPress!();
        await new Promise((r) => setTimeout(r, 10));
      });
      expect(routerBackSpy).toHaveBeenCalledTimes(1);
    } finally {
      await React.act(async () => {
        root.unmount();
        await new Promise((r) => setImmediate(r));
      });
    }

    // FavoritesScreen a11y labels include meal title
    const favDb = createInMemoryTestDb();
    try {
      await runMigrations(favDb.client);
      await createMeal(favDb.client, {
        id: 'fav-1',
        dateKey: '2026-12-30',
        eatenAt: '2026-12-30T08:00:00.000Z',
        mealType: 'breakfast',
        sourceType: 'manual',
        title: '無糖豆漿蛋餅',
        userNote: null,
        photoLocalUri: null,
        aiConfidence: null,
        isFavorite: true,
        items: [foodItem],
      });
      useAppStore.setState({ db: favDb.client });
      capturedPressables.length = 0;
      const favContainer = doc.createElement!('div');
      const favRoot = createRootFn(favContainer);
      await React.act(async () => {
        favRoot.render(
          <ThemeProvider themeMode="light">
            <FavoritesScreen />
          </ThemeProvider>
        );
        await new Promise((r) => setTimeout(r, 20));
      });
      const favHtml = serializeNode(favContainer);
      expect(favHtml).toContain('無糖豆漿蛋餅');
      expect(
        capturedPressables.some(
          (p) => p.label === 'favorites.logMealAction'
        )
      ).toBe(true);
    expect(
      capturedPressables.some(
        (p) => p.label === 'favorites.unfavoriteMealAction'
      )
    ).toBe(true);
      await React.act(async () => {
        favRoot.unmount();
        await new Promise((r) => setImmediate(r));
      });
    } finally {
      favDb.close();
    }
  });

  it('keeps both undo toasts alive for back-to-back deletes, protects restore failures from purge, and handles softDeleteMeal=false', async () => {
    vi.useFakeTimers();
    const handle = createInMemoryTestDb();
    try {
      await runMigrations(handle.client);
      const makeTestMeal = async (id: string, title: string, kcal: number) => {
        await createMeal(handle.client, {
          id,
          dateKey: '2026-12-30',
          eatenAt: '2026-12-30T12:00:00.000Z',
          mealType: 'lunch',
          sourceType: 'manual',
          title,
          userNote: null,
          photoLocalUri: null,
          aiConfidence: null,
          isFavorite: false,
          items: [
            {
              name: title,
              portionLabel: '1 份',
              estimatedGrams: 200,
              quantityMultiplier: 1,
              baseCalories: kcal,
              baseProteinG: 20,
              baseCarbsG: 40,
              baseFatG: 10,
              sortOrder: 0,
            },
          ],
        });
        return (await getMealById(handle.client, id))!;
      };

      const mealA = await makeTestMeal('del-a', '叉燒飯', 600);
      const mealB = await makeTestMeal('del-b', '雲吞麵', 450);
      const mealC = await makeTestMeal('del-c', '菜心', 120);
      const bump = vi.fn();

      // Mount GlassToastHost to observe stacked undo pills
      const toastContainer = doc.createElement!('div');
      const toastRoot = createRootFn(toastContainer);
      await React.act(async () => {
        toastRoot.render(
          <ThemeProvider themeMode="light">
            <GlassToastHost />
          </ThemeProvider>
        );
      });

      try {
        // Delete A at t=0
        await React.act(async () => {
          useMealDeleteStore.getState().scheduleSoftDelete({
            db: handle.client,
            meal: mealA,
            deletedMessage: '已刪除 A',
            restoredMessage: '已復原 A',
            failedMessage: '刪除失敗',
            restoreFailedMessage: '復原失敗',
            undoLabel: '復原 A',
            retryLabel: '重試',
            bumpDataVersion: bump,
          });
          await Promise.resolve();
          await Promise.resolve();
        });

        // Advance 1.45s, delete B
        await React.act(async () => {
          vi.advanceTimersByTime(1450);
          useMealDeleteStore.getState().scheduleSoftDelete({
            db: handle.client,
            meal: mealB,
            deletedMessage: '已刪除 B',
            restoredMessage: '已復原 B',
            failedMessage: '刪除失敗',
            restoreFailedMessage: '復原失敗',
            undoLabel: '復原 B',
            retryLabel: '重試',
            bumpDataVersion: bump,
          });
          await Promise.resolve();
          await Promise.resolve();
        });

        const stackedHtml = serializeNode(toastContainer);
        expect(stackedHtml).toContain('已刪除 A');
        expect(stackedHtml).toContain('已刪除 B');
        expect(useToastStore.getState().actionToasts).toHaveLength(2);

        // Undo B -> A remains active as toast & in actionToasts
        const toastB = useToastStore
          .getState()
          .actionToasts.find((t) => t.message === '已刪除 B');
        expect(toastB?.onAction).toBeTypeOf('function');
        await React.act(async () => {
          useToastStore.getState().dismissToast(toastB!.id);
          toastB!.onAction!();
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(await getMealById(handle.client, 'del-b')).not.toBeNull();
        expect(useToastStore.getState().toast?.message).toBe('已刪除 A');
        expect(useToastStore.getState().actionToasts).toHaveLength(1);

        // Undo A -> A is restored
        const toastA = useToastStore.getState().actionToasts[0]!;
        await React.act(async () => {
          useToastStore.getState().dismissToast(toastA.id);
          toastA.onAction!();
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(await getMealById(handle.client, 'del-a')).not.toBeNull();

        // Expiry isolation: delete A at t=0, B at t=1.45s, advance 3.65s (A expires at 5.1s total, B still alive)
        await React.act(async () => {
          resetMealDeleteStore();
          useToastStore.getState().dismissToast();
        });
        await React.act(async () => {
          useMealDeleteStore.getState().scheduleSoftDelete({
            db: handle.client,
            meal: mealA,
            deletedMessage: '已刪除 A2',
            restoredMessage: '已復原 A2',
            failedMessage: '刪除失敗',
            restoreFailedMessage: '復原失敗',
            undoLabel: '復原',
            retryLabel: '重試',
            bumpDataVersion: bump,
          });
          await Promise.resolve();
          await Promise.resolve();
          vi.advanceTimersByTime(1450);
          useMealDeleteStore.getState().scheduleSoftDelete({
            db: handle.client,
            meal: mealB,
            deletedMessage: '已刪除 B2',
            restoredMessage: '已復原 B2',
            failedMessage: '刪除失敗',
            restoreFailedMessage: '復原失敗',
            undoLabel: '復原',
            retryLabel: '重試',
            bumpDataVersion: bump,
          });
          await Promise.resolve();
          await Promise.resolve();
          vi.advanceTimersByTime(3650);
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(
          (await getSoftDeletedMeals(handle.client)).some((r) => r.id === 'del-a')
        ).toBe(false);
        expect(
          (await getSoftDeletedMeals(handle.client)).some((r) => r.id === 'del-b')
        ).toBe(true);
        const toastB2 = useToastStore
          .getState()
          .actionToasts.find((t) => t.message === '已刪除 B2');
        expect(toastB2).toBeDefined();
        await React.act(async () => {
          useToastStore.getState().dismissToast(toastB2!.id);
          toastB2!.onAction!();
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(await getMealById(handle.client, 'del-b')).not.toBeNull();

        // Restore SQL failure protects from purge and allows retry once DB recovers
        await React.act(async () => {
          resetMealDeleteStore();
          useToastStore.getState().dismissToast();
        });
        let failNextRestore = true;
        const flakyDb: DbClient = {
          ...handle.client,
          runAsync: async (sql, params) => {
            if (failNextRestore && sql.includes('SET deleted_at = NULL')) {
              throw new Error('disk busy');
            }
            return handle.client.runAsync(sql, params);
          },
        };
        await React.act(async () => {
          useMealDeleteStore.getState().scheduleSoftDelete({
            db: flakyDb,
            meal: mealC,
            deletedMessage: '已刪除 C',
            restoredMessage: '已復原 C',
            failedMessage: '刪除失敗',
            restoreFailedMessage: '復原失敗',
            undoLabel: '復原',
            retryLabel: '重試',
            bumpDataVersion: bump,
          });
          await Promise.resolve();
          await Promise.resolve();
        });
        const toastC = useToastStore.getState().actionToasts[0]!;
        await React.act(async () => {
          useToastStore.getState().dismissToast(toastC.id);
          toastC.onAction!();
          await Promise.resolve();
          await Promise.resolve();
        });
        const retryToast = useToastStore
          .getState()
          .actionToasts.find((t) => t.message === '復原失敗');
        expect(retryToast?.actionLabel).toBe('重試');

        // Advance time & run sweep while retry-protected -> mealC must NOT be purged
        await React.act(async () => {
          vi.advanceTimersByTime(4000);
          await useMealDeleteStore.getState().sweepExpiredSoftDeletes({
            db: flakyDb,
            bumpDataVersion: bump,
          });
        });
        expect(
          (await getSoftDeletedMeals(handle.client)).some((r) => r.id === 'del-c')
        ).toBe(true);

        // Recover DB and tap retry -> restored
        failNextRestore = false;
        await React.act(async () => {
          useToastStore.getState().dismissToast(retryToast!.id);
          retryToast!.onAction!();
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(await getMealById(handle.client, 'del-c')).not.toBeNull();

        // softDeleteMeal returning false -> zero undo toast and clean maps
        await React.act(async () => {
          resetMealDeleteStore();
          useToastStore.getState().dismissToast();
        });
        const noopDb: DbClient = {
          ...handle.client,
          runAsync: async (sql, params) => {
            if (sql.includes('SET deleted_at = ?')) {
              return { lastInsertRowId: 0, changes: 0 };
            }
            return handle.client.runAsync(sql, params);
          },
        };
        await React.act(async () => {
          useMealDeleteStore.getState().scheduleSoftDelete({
            db: noopDb,
            meal: mealC,
            deletedMessage: '已刪除無效',
            restoredMessage: '已復原',
            failedMessage: '刪除失敗',
            restoreFailedMessage: '復原失敗',
            undoLabel: '復原',
            retryLabel: '重試',
            bumpDataVersion: bump,
          });
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(useToastStore.getState().actionToasts).toHaveLength(0);
        expect(useToastStore.getState().toast).toBeNull();
        expect(Object.keys(useMealDeleteStore.getState().inFlightDeleteMap)).toHaveLength(0);
        expect(Object.keys(useMealDeleteStore.getState().pendingDeleteMap)).toHaveLength(0);
      } finally {
        await React.act(async () => {
          toastRoot.unmount();
        });
      }
    } finally {
      handle.close();
    }
  });

  it('does not double-subtract soft-deleted meals in TodayScreen WeekStrip summaries', async () => {
    const handle = createInMemoryTestDb();
    try {
      await runMigrations(handle.client);
      const insert = async (id: string, title: string, kcal: number) => {
        await createMeal(handle.client, {
          id,
          dateKey: '2026-12-30',
          eatenAt: '2026-12-30T12:00:00.000Z',
          mealType: 'lunch',
          sourceType: 'manual',
          title,
          userNote: null,
          photoLocalUri: null,
          aiConfidence: null,
          isFavorite: false,
          items: [
            {
              name: title,
              portionLabel: '1 份',
              estimatedGrams: 200,
              quantityMultiplier: 1,
              baseCalories: kcal,
              baseProteinG: 20,
              baseCarbsG: 40,
              baseFatG: 10,
              sortOrder: 0,
            },
          ],
        });
      };
      await insert('m-1', '早餐', 500);
      await insert('m-2', '午餐', 1000);
      await insert('m-3', '點心', 450);
      const meal3 = (await getMealById(handle.client, 'm-3'))!;

      useAppStore.setState({
        db: handle.client,
        selectedDateKey: '2026-12-30',
        dataVersion: 0,
      });

      const container = doc.createElement!('div');
      const root = createRootFn(container);
      try {
        await React.act(async () => {
          root.render(
            <ThemeProvider themeMode="light">
              <TodayScreen />
            </ThemeProvider>
          );
          await new Promise((r) => setTimeout(r, 25));
        });
        const before = weekStripPropsLog[weekStripPropsLog.length - 1]
          ?.summariesByDate.get('2026-12-30');
        expect(before).toMatchObject({ totalCalories: 1950, mealCount: 3 });

        await React.act(async () => {
          useMealDeleteStore.getState().scheduleSoftDelete({
            db: handle.client,
            meal: meal3,
            deletedMessage: '已刪除',
            restoredMessage: '已復原',
            failedMessage: '失敗',
            restoreFailedMessage: '復原失敗',
            undoLabel: '復原',
            retryLabel: '重試',
            bumpDataVersion: () => useAppStore.getState().bumpDataVersion(),
          });
          await new Promise((r) => setTimeout(r, 30));
        });

        const after = weekStripPropsLog[weekStripPropsLog.length - 1]
          ?.summariesByDate.get('2026-12-30');
        expect(after).toMatchObject({ totalCalories: 1500, mealCount: 2 });
      } finally {
        await React.act(async () => {
          root.unmount();
        });
      }
    } finally {
      handle.close();
    }
  });

  it('checks saved photo readability before P2 disclosure and pauses for reconfirm if read fails on submit', async () => {
    const fetchSpy = vi.fn(async () => {
      throw new Error('offline');
    });
    vi.stubGlobal('fetch', fetchSpy);

    const handle = createInMemoryTestDb();
    try {
      await runMigrations(handle.client);
      const privacyCfg = resolveAiPrivacyConfig({
        EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: 'https://api.calos.example',
        EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
        EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
        EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
      });
      useAppStore.getState().initialize({
        db: handle.client,
        profile: PROFILE,
        deviceId: '11111111-1111-4111-8111-111111111111',
        apiBaseUrlOverride: 'https://api.calos.example',
        aiPrivacyConfig: privacyCfg,
        aiConsent: {
          granted: true,
          backendUrl: 'https://api.calos.example',
          providerRouteId: privacyCfg.providerRouteId,
          disclosureVersion: privacyCfg.disclosureVersion,
          updatedAt: new Date().toISOString(),
        },
      });

      await createMeal(handle.client, {
        id: 'm1',
        dateKey: '2026-12-30',
        eatenAt: '2026-12-30T12:30:00.000Z',
        mealType: 'lunch',
        sourceType: 'photo_food',
        title: '燒味飯',
        userNote: null,
        photoLocalUri: 'thumbnails/m1.jpg',
        aiConfidence: 'high',
        isFavorite: false,
        items: [
          {
            name: '燒味飯',
            portionLabel: '1 盒',
            estimatedGrams: 350,
            quantityMultiplier: 1,
            baseCalories: 650,
            baseProteinG: 30,
            baseCarbsG: 75,
            baseFatG: 24,
            sortOrder: 0,
          },
        ],
      });
      const meal = (await getMealById(handle.client, 'm1'))!;

      // (a) File exists but readThumbnailBase64 returns null -> immediate text-only notice
      imageServiceMocks.checkThumbnailExists.mockResolvedValue(true);
      imageServiceMocks.readThumbnailBase64.mockResolvedValue(null);
      capturedPressables.length = 0;
      const containerA = doc.createElement!('div');
      const rootA = createRootFn(containerA);
      try {
        await React.act(async () => {
          rootA.render(
            <ThemeProvider themeMode="light">
              <MealDetailScreenContent initialMeal={meal} />
            </ThemeProvider>
          );
          await new Promise((r) => setImmediate(r));
        });
        const openBtn = capturedPressables.find(
          (p) => p.label === 'review.refineBtn'
        );
        await React.act(async () => {
          openBtn!.onPress!();
          await new Promise((r) => setTimeout(r, 15));
        });
        const htmlA = serializeNode(containerA);
        expect(htmlA).toContain('review.refineTextOnlyNotice');
        expect(htmlA).not.toContain('review.refineSavedPhotoAttachNotice');
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        await React.act(async () => {
          rootA.unmount();
        });
      }

      // (b) Photo readable on open, unreadable on submit -> 0 fetch, reconfirm prompt, 2nd submit sends text-only
      imageServiceMocks.checkThumbnailExists.mockResolvedValue(true);
      imageServiceMocks.readThumbnailBase64
        .mockResolvedValueOnce('BASE64_READY')
        .mockResolvedValueOnce(null);
      fetchSpy.mockClear();
      capturedPressables.length = 0;
      capturedTextInputs.length = 0;
      const containerB = doc.createElement!('div');
      const rootB = createRootFn(containerB);
      try {
        await React.act(async () => {
          rootB.render(
            <ThemeProvider themeMode="light">
              <MealDetailScreenContent initialMeal={meal} />
            </ThemeProvider>
          );
          await new Promise((r) => setImmediate(r));
        });
        const openBtn = capturedPressables.find(
          (p) => p.label === 'review.refineBtn'
        );
        await React.act(async () => {
          openBtn!.onPress!();
          await new Promise((r) => setTimeout(r, 15));
        });
        expect(serializeNode(containerB)).toContain(
          'review.refineSavedPhotoAttachNotice'
        );
        const input = [...capturedTextInputs]
          .reverse()
          .find((i) => i.placeholder === 'review.refinePlaceholder');
        await React.act(async () => {
          input!.onChangeText!('白飯減半');
          await new Promise((r) => setImmediate(r));
        });
        const submit1 = [...capturedPressables]
          .reverse()
          .find((p) => p.label === 'review.refineSubmitBtn');
        await React.act(async () => {
          submit1!.onPress!();
          await new Promise((r) => setTimeout(r, 20));
        });
        expect(fetchSpy).not.toHaveBeenCalled();
        const afterFailHtml = serializeNode(containerB);
        expect(afterFailHtml).toContain('review.refineTextOnlyNotice');
        expect(afterFailHtml).toContain('review.refinePhotoReadFailedReconfirm');

        // Second submit sends text-only payload (no imageBase64)
        const submit2 = [...capturedPressables]
          .reverse()
          .find((p) => p.label === 'review.refineSubmitBtn');
        await React.act(async () => {
          submit2!.onPress!();
          await new Promise((r) => setTimeout(r, 20));
        });
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [, init] = fetchSpy.mock.calls[0] as unknown as [
          string,
          RequestInit,
        ];
        const parsed = JSON.parse(String(init.body)) as {
          imageBase64?: string;
        };
        expect(parsed.imageBase64).toBeUndefined();
      } finally {
        await React.act(async () => {
          rootB.unmount();
        });
      }
    } finally {
      handle.close();
    }
  });

  it('hides closed MealCard swipe buttons from focus, emits aria-expanded on MealCard and both FoodItemRow variants, and fixes dark WeekStrip over-target contrast', async () => {
    // MealCard closed vs open swipe focusability
    capturedPressables.length = 0;
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <MealCard
          meal={SAMPLE_MEAL}
          onPress={() => {}}
          onToggleFavorite={() => {}}
          onDelete={() => {}}
          onCopy={() => {}}
        />
      </ThemeProvider>
    );
    const closedCopy = capturedPressables.find((p) =>
      p.label?.includes('today.copyMeal')
    );
    const closedDel = capturedPressables.find((p) =>
      p.label?.includes('today.deleteMealAction')
    );
    const closedMore = capturedPressables.find((p) =>
      p.label?.includes('today.moreActions')
    );
    expect(closedCopy?.disabled).toBe(true);
    expect(closedCopy?.tabIndex).toBe(-1);
    expect(closedCopy?.ariaHidden).toBe(true);
    expect(closedDel?.disabled).toBe(true);
    expect(closedDel?.tabIndex).toBe(-1);
    expect(closedDel?.ariaHidden).toBe(true);
    expect(closedMore?.ariaExpanded).toBe(false);

    capturedPressables.length = 0;
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <MealCard
          meal={SAMPLE_MEAL}
          isSwipeOpen
          onPress={() => {}}
          onToggleFavorite={() => {}}
          onDelete={() => {}}
          onCopy={() => {}}
        />
      </ThemeProvider>
    );
    const openCopy = capturedPressables.find((p) =>
      p.label?.includes('today.copyMeal')
    );
    const openDel = capturedPressables.find((p) =>
      p.label?.includes('today.deleteMealAction')
    );
    expect(openCopy?.disabled).toBe(false);
    expect(openCopy?.tabIndex).toBe(0);
    expect(openDel?.disabled).toBe(false);
    expect(openDel?.tabIndex).toBe(0);

    // FoodItemRow compact & default variants emit aria-expanded
    const foodItem = {
      id: 'fi-a11y',
      name: '叉燒',
      portionLabel: '100g',
      estimatedGrams: 100,
      quantityMultiplier: 1,
      baseCalories: 250,
      baseProteinG: 20,
      baseCarbsG: 10,
      baseFatG: 15,
      sortOrder: 0,
    };
    for (const variant of ['compact', 'card'] as const) {
      for (const expanded of [false, true]) {
        capturedPressables.length = 0;
        renderToStaticMarkup(
          <ThemeProvider themeMode="light">
            <FoodItemRow
              item={foodItem}
              unitSystem="metric"
              variant={variant}
              expanded={expanded}
              onToggleExpand={() => {}}
              onChange={() => {}}
              onDelete={() => {}}
              canDelete
            />
          </ThemeProvider>
        );
        const toggleBtn = capturedPressables.find((p) =>
          variant === 'compact'
            ? p.label?.includes('叉燒')
            : p.label === 'common.edit'
        );
        expect(toggleBtn?.ariaExpanded).toBe(expanded);
      }
    }

    // WeekStrip over-target selected pill uses textInverse with opacity 1 and >= 4.5:1 contrast
    const parseHex = (hex: string): [number, number, number] => {
      const n = Number.parseInt(hex.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const lum = (rgb: [number, number, number]) => {
      const v = rgb.map((ch) => {
        const s = ch / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    };
    const contrast = (fgHex: string, bgHex: string) => {
      const l1 = lum(parseHex(fgHex));
      const l2 = lum(parseHex(bgHex));
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    expect(contrast(LIGHT_COLORS.textInverse, LIGHT_COLORS.statusOver)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(DARK_COLORS.textInverse, DARK_COLORS.statusOver)).toBeGreaterThanOrEqual(4.5);

    capturedTexts.length = 0;
    const overSummaries = new Map([
      ['2026-12-30', { dateKey: '2026-12-30', totalCalories: 3000, mealCount: 2 }],
    ]);
    renderToStaticMarkup(
      <ThemeProvider themeMode="dark">
        <WeekStrip
          selectedDateKey="2026-12-30"
          todayKey="2026-12-31"
          summariesByDate={overSummaries}
          targetCalories={2000}
          onSelectDateKey={() => {}}
          locale="zh-TW"
        />
      </ThemeProvider>
    );
    const selectedDayNum = capturedTexts.find((t) => t.textContent === '30');
    const selectedWeekday = capturedTexts.find((t) => t.textContent === '三');
    expect(selectedDayNum?.style?.color).toBe(DARK_COLORS.textInverse);
    expect(selectedWeekday?.style?.color).toBe(DARK_COLORS.textInverse);
    expect(selectedWeekday?.style?.opacity).toBe(1);
  });

  it('protects slow soft-delete writes from premature focus sweeps until the full post-success 5s undo window ends', async () => {
    vi.useFakeTimers();
    const handle = createInMemoryTestDb();
    try {
      await runMigrations(handle.client);
      const todayKey = '2026-12-30';
      await createMeal(handle.client, {
        id: 'slow-1',
        dateKey: todayKey,
        eatenAt: '2026-12-30T12:00:00.000Z',
        mealType: 'lunch',
        sourceType: 'manual',
        title: '慢寫入午餐',
        userNote: null,
        photoLocalUri: null,
        aiConfidence: null,
        isFavorite: false,
        items: [
          {
            name: '慢寫入午餐',
            portionLabel: '1 份',
            estimatedGrams: 300,
            quantityMultiplier: 1,
            baseCalories: 520,
            baseProteinG: 25,
            baseCarbsG: 60,
            baseFatG: 18,
            sortOrder: 0,
          },
        ],
      });
      await createMeal(handle.client, {
        id: 'slow-2',
        dateKey: todayKey,
        eatenAt: '2026-12-30T18:00:00.000Z',
        mealType: 'dinner',
        sourceType: 'manual',
        title: '慢寫入晚餐',
        userNote: null,
        photoLocalUri: null,
        aiConfidence: null,
        isFavorite: false,
        items: [
          {
            name: '慢寫入晚餐',
            portionLabel: '1 份',
            estimatedGrams: 300,
            quantityMultiplier: 1,
            baseCalories: 610,
            baseProteinG: 30,
            baseCarbsG: 65,
            baseFatG: 20,
            sortOrder: 0,
          },
        ],
      });
      const meal1 = (await getMealById(handle.client, 'slow-1'))!;
      const meal2 = (await getMealById(handle.client, 'slow-2'))!;

      const slowDb: DbClient = {
        ...handle.client,
        runAsync: async (sql, params) => {
          if (sql.includes('SET deleted_at = ?')) {
            await new Promise<void>((resolve) => setTimeout(resolve, 400));
          }
          return handle.client.runAsync(sql, params);
        },
      };

      const triggerFocus = async () => {
        await React.act(async () => {
          for (const cb of [...focusCallbacks]) {
            cb();
          }
          await Promise.resolve();
          await Promise.resolve();
        });
      };

      useAppStore.setState({
        db: slowDb,
        selectedDateKey: todayKey,
        dataVersion: 0,
      });

      const container = doc.createElement!('div');
      const root = createRootFn(container);
      try {
        await React.act(async () => {
          root.render(
            <ThemeProvider themeMode="light">
              <TodayScreen />
              <GlassToastHost />
            </ThemeProvider>
          );
          await Promise.resolve();
          await Promise.resolve();
        });

        // Start slow soft delete at t=0
        await React.act(async () => {
          useMealDeleteStore.getState().scheduleSoftDelete({
            db: slowDb,
            meal: meal1,
            deletedMessage: '已刪除慢寫入',
            restoredMessage: '已復原',
            failedMessage: '刪除失敗',
            restoreFailedMessage: '復原失敗',
            undoLabel: '復原',
            retryLabel: '重試',
            bumpDataVersion: () => useAppStore.getState().bumpDataVersion(),
          });
        });

        // Mid-flight at t=200ms: focus sweep must not touch meal1
        await React.act(async () => {
          await vi.advanceTimersByTimeAsync(200);
        });
        await triggerFocus();
        expect(await getMealById(handle.client, 'slow-1')).not.toBeNull();

        // At t=400ms: softDeleteMeal resolves and Undo toast starts
        await React.act(async () => {
          await vi.advanceTimersByTimeAsync(200);
        });
        expect(useToastStore.getState().actionToasts).toHaveLength(1);

        // Advance 4700ms (total t=5100ms, past deleted_at + 5000ms) and trigger focus sweep
        await React.act(async () => {
          await vi.advanceTimersByTimeAsync(4700);
        });
        await triggerFocus();
        expect(useToastStore.getState().actionToasts).toHaveLength(1);
        expect(
          (await getSoftDeletedMeals(handle.client)).some((r) => r.id === 'slow-1')
        ).toBe(true);
        expect('slow-1' in useMealDeleteStore.getState().pendingDeleteMap).toBe(true);

        // Undo still restores meal1 cleanly
        const undoToast = useToastStore.getState().actionToasts[0]!;
        await React.act(async () => {
          useToastStore.getState().dismissToast(undoToast.id);
          undoToast.onAction!();
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(await getMealById(handle.client, 'slow-1')).not.toBeNull();

        // Repeat slow write without Undo -> clean purge after 400 + 5050 ms
        await React.act(async () => {
          useMealDeleteStore.getState().scheduleSoftDelete({
            db: slowDb,
            meal: meal2,
            deletedMessage: '已刪除慢寫入 2',
            restoredMessage: '已復原',
            failedMessage: '刪除失敗',
            restoreFailedMessage: '復原失敗',
            undoLabel: '復原',
            retryLabel: '重試',
            bumpDataVersion: () => useAppStore.getState().bumpDataVersion(),
          });
          await vi.advanceTimersByTimeAsync(400);
          await vi.advanceTimersByTimeAsync(5050);
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(useToastStore.getState().actionToasts).toHaveLength(0);
        expect(await getSoftDeletedMeals(handle.client)).toHaveLength(0);
        expect(await getMealById(handle.client, 'slow-2')).toBeNull();
      } finally {
        await React.act(async () => {
          root.unmount();
        });
      }
    } finally {
      handle.close();
    }
  });

  it('recomputes frequent card metadata on FIFO and LIFO chained undos while preserving card order and enabling immediate re-log', async () => {
    const runScenario = async (order: 'fifo' | 'lifo') => {
      const handle = createInMemoryTestDb();
      try {
        await runMigrations(handle.client);
        const now = new Date();
        const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const hoursAgoIso = (hours: number) =>
          new Date(now.getTime() - hours * 3600_000).toISOString();
        const seed = async (id: string, title: string, kcal: number, hoursAgo: number) => {
          await createMeal(handle.client, {
            id,
            dateKey: todayKey,
            eatenAt: hoursAgoIso(hoursAgo),
            mealType: 'lunch',
            sourceType: 'manual',
            title,
            userNote: null,
            photoLocalUri: null,
            aiConfidence: null,
            isFavorite: false,
            items: [
              {
                name: title,
                portionLabel: '1 份',
                estimatedGrams: 250,
                quantityMultiplier: 1,
                baseCalories: kcal,
                baseProteinG: 25,
                baseCarbsG: 45,
                baseFatG: 12,
                sortOrder: 0,
              },
            ],
          });
        };

        // Card 1: 雞胸沙律 (3x), Card 2: 叉燒飯 (2x)
        await seed('salad-1', '雞胸沙律', 420, 48);
        await seed('salad-2', '雞胸沙律', 420, 24);
        await seed('salad-3', '雞胸沙律', 420, 12);
        await seed('bbq-1', '叉燒飯', 650, 36);
        await seed('bbq-2', '叉燒飯', 650, 18);

        useAppStore.setState({
          db: handle.client,
          selectedDateKey: todayKey,
          dataVersion: 0,
        });
        resetMealDeleteStore();
        useToastStore.getState().dismissToast();
        focusCallbacks.clear();

        const flush = () => new Promise<void>((r) => setTimeout(r, 25));
        const countCharSiu = async () =>
          (await getMealsByDate(handle.client, todayKey)).filter(
            (m) => m.title === '叉燒飯'
          ).length;

        const container = doc.createElement!('div');
        const root = createRootFn(container);
        try {
          await React.act(async () => {
            root.render(
              <ThemeProvider themeMode="light">
                <TodayScreen />
                <GlassToastHost />
              </ThemeProvider>
            );
            await flush();
          });
          // Load ranked frequent cards via focus effect
          await React.act(async () => {
            for (const cb of [...focusCallbacks]) {
              cb();
            }
            await flush();
          });

          const assertOrder = () => {
            const html = serializeNode(container);
            const saladIdx = html.indexOf('雞胸沙律');
            const bbqIdx = html.indexOf('叉燒飯');
            expect(saladIdx).toBeGreaterThanOrEqual(0);
            expect(bbqIdx).toBeGreaterThan(saladIdx);
          };
          const tapCharSiu = async () => {
            const btn = [...capturedPressables]
              .reverse()
              .find(
                (p) =>
                  p.label?.includes('叉燒飯') &&
                  p.label?.includes('frequent.logNow')
              );
            expect(btn?.onPress).toBeTypeOf('function');
            await React.act(async () => {
              btn!.onPress!();
              await flush();
            });
          };

          assertOrder();
          expect(await countCharSiu()).toBe(2);

          // Double-log 叉燒飯 (clone A then clone B)
          await tapCharSiu();
          await tapCharSiu();
          expect(await countCharSiu()).toBe(4);
          assertOrder();
          const loggedToasts = useToastStore
            .getState()
            .actionToasts.filter((t) => t.key?.startsWith('frequent-log:'));
          expect(loggedToasts).toHaveLength(2);

          const [firstUndo, secondUndo] =
            order === 'fifo'
              ? [loggedToasts[0]!, loggedToasts[1]!]
              : [loggedToasts[1]!, loggedToasts[0]!];

          await React.act(async () => {
            useToastStore.getState().dismissToast(firstUndo.id);
            firstUndo.onAction!();
            await flush();
          });
          await React.act(async () => {
            useToastStore.getState().dismissToast(secondUndo.id);
            secondUndo.onAction!();
            await flush();
          });

          expect(await countCharSiu()).toBe(2);
          assertOrder();

          // Re-log immediately -> succeeds (3 live meals, loggedToast, not logFailed)
          await tapCharSiu();
          expect(await countCharSiu()).toBe(3);
          const latestToast = useToastStore.getState().toast;
          expect(latestToast?.message).toBe('frequent.loggedToast');
          expect(latestToast?.message).not.toBe('frequent.logFailed');
        } finally {
          await React.act(async () => {
            root.unmount();
          });
        }
      } finally {
        resetMealDeleteStore();
        useToastStore.getState().dismissToast();
        handle.close();
      }
    };

    await runScenario('fifo');
    await runScenario('lifo');
  });

  it('does not replay stale goal-achieved toast while TodayScreen waits for a newly selected date to load', async () => {
    const runCase = async (switchDate: boolean) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2027, 0, 1, 12, 0, 0));
      const handle = createInMemoryTestDb();
      try {
        await runMigrations(handle.client);
        const seedMeal = async (id: string, hour: number) => {
          await createMeal(handle.client, {
            id,
            dateKey: '2027-01-01',
            eatenAt: new Date(2027, 0, 1, hour, 0, 0).toISOString(),
            mealType: 'lunch',
            sourceType: 'manual',
            title: '叉燒飯',
            userNote: null,
            photoLocalUri: null,
            aiConfidence: null,
            isFavorite: false,
            items: [
              {
                name: '叉燒飯',
                portionLabel: '1 份',
                estimatedGrams: 300,
                quantityMultiplier: 1,
                baseCalories: 600,
                baseProteinG: 28,
                baseCarbsG: 70,
                baseFatG: 20,
                sortOrder: 0,
              },
            ],
          });
        };
        await seedMeal('ds-1', 8);
        await seedMeal('ds-2', 10);

        const delayedDb: DbClient = {
          ...handle.client,
          getAllAsync: async <T = Record<string, unknown>>(
            sql: string,
            params?: Parameters<DbClient['getAllAsync']>[1]
          ) => {
            if (Array.isArray(params) && params.includes('2026-12-31')) {
              await new Promise<void>((resolve) => setTimeout(resolve, 450));
            }
            return handle.client.getAllAsync<T>(sql, params);
          },
        };

        useAppStore.setState({
          db: delayedDb,
          profile: { ...PROFILE, targetCalories: 2000 },
          selectedDateKey: '2027-01-01',
          dataVersion: 0,
        });
        resetMealDeleteStore();
        useToastStore.getState().dismissToast();
        focusCallbacks.clear();
        capturedPressables.length = 0;

        const container = doc.createElement!('div');
        const root = createRootFn(container);
        try {
          await React.act(async () => {
            root.render(
              <ThemeProvider themeMode="light">
                <TodayScreen />
                <GlassToastHost />
              </ThemeProvider>
            );
            await Promise.resolve();
            await Promise.resolve();
            await vi.advanceTimersByTimeAsync(10);
          });
          await React.act(async () => {
            for (const cb of [...focusCallbacks]) {
              cb();
            }
            await vi.advanceTimersByTimeAsync(10);
          });

          // Tap frequent 叉燒飯 (+600 -> 1800/2000 = 90%, queues today.goalAchieved behind 5s Undo)
          const frequentBtn = [...capturedPressables]
            .reverse()
            .find(
              (p) =>
                p.label?.includes('叉燒飯') &&
                p.label?.includes('frequent.logNow')
            );
          expect(frequentBtn?.onPress).toBeTypeOf('function');
          await React.act(async () => {
            frequentBtn!.onPress!();
            await vi.advanceTimersByTimeAsync(20);
          });
          expect(useToastStore.getState().actionToasts).toHaveLength(1);
          expect(useToastStore.getState().toast?.message).toBe(
            'frequent.loggedToast'
          );

          await React.act(async () => {
            await vi.advanceTimersByTimeAsync(4900);
          });

          if (switchDate) {
            const day31Btn = [...capturedPressables]
              .reverse()
              .find(
                (p) => p.role === 'button' && p.textContent.endsWith('31')
              );
            expect(day31Btn?.onPress).toBeTypeOf('function');
            await React.act(async () => {
              day31Btn!.onPress!();
              await Promise.resolve();
              await Promise.resolve();
            });
            expect(useAppStore.getState().selectedDateKey).toBe('2026-12-31');
            // Switching dates preserves the active Undo toast
            expect(useToastStore.getState().actionToasts).toHaveLength(1);

            // At 5.1s after log (2026-12-31 query still pending for 250ms more): NO stale celebration
            await React.act(async () => {
              await vi.advanceTimersByTimeAsync(200);
            });
            expect(useToastStore.getState().actionToasts).toHaveLength(0);
            expect(useToastStore.getState().toast).toBeNull();
            expect(serializeNode(container)).not.toContain('today.goalAchieved');

            // After 2026-12-31 query resolves at 5.4s: still NO celebration
            await React.act(async () => {
              await vi.advanceTimersByTimeAsync(300);
            });
            expect(useToastStore.getState().toast).toBeNull();
            expect(serializeNode(container)).not.toContain('today.goalAchieved');
          } else {
            // Staying on 2027-01-01 replays today.goalAchieved after Undo expires
            await React.act(async () => {
              await vi.advanceTimersByTimeAsync(200);
            });
            expect(useToastStore.getState().actionToasts).toHaveLength(0);
            expect(useToastStore.getState().toast?.message).toBe(
              'today.goalAchieved'
            );
            expect(serializeNode(container)).toContain('today.goalAchieved');
          }
        } finally {
          await React.act(async () => {
            root.unmount();
          });
        }
      } finally {
        resetMealDeleteStore();
        useToastStore.getState().dismissToast();
        handle.close();
        vi.useRealTimers();
      }
    };

    await runCase(true);
    await runCase(false);
  });
});
