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
import type { UserProfile } from '@calos/shared';

const {
  glassState,
  sharedValueWrites,
  accessibilityListeners,
  isReduceTransparencyMock,
} = vi.hoisted(() => ({
  glassState: {
    nativeGlassAvailable: false,
    reduceTransparency: false,
    reduceTransparencyRejects: false,
  },
  sharedValueWrites: [] as unknown[],
  accessibilityListeners: new Set<(enabled: boolean) => void>(),
  isReduceTransparencyMock: vi.fn(async () => false),
}));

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

vi.mock('expo-glass-effect', () => ({
  GlassView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-expo': 'GlassView' }, children),
  GlassContainer: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-expo': 'GlassContainer' }, children),
  isLiquidGlassAvailable: () => glassState.nativeGlassAvailable,
  isGlassEffectAPIAvailable: () => glassState.nativeGlassAvailable,
}));

const capturedPressables: Array<{
  role?: string;
  label?: string;
  disabled?: boolean;
  accessibilityState?: Record<string, unknown>;
  onPress?: () => void;
  textContent: string;
  style?: Record<string, unknown>;
  pressedStyle?: Record<string, unknown>;
}> = [];

const capturedTexts: Array<{
  textContent: string;
  numberOfLines?: number;
  style?: Record<string, unknown>;
}> = [];

const capturedViews: Array<{
  style: Record<string, unknown>;
}> = [];

function flattenStyleObj(style: unknown): Record<string, unknown> {
  if (!style) {
    return {};
  }
  if (Array.isArray(style)) {
    return Object.assign({}, ...style.map((item) => flattenStyleObj(item)));
  }
  return typeof style === 'object' ? (style as Record<string, unknown>) : {};
}

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join(' ');
  }
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode };
    return extractText(props.children);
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
        numberOfLines,
      } = props;
      const resolvedStyle =
        typeof style === 'function'
          ? (style as (s: { pressed: boolean }) => unknown)({ pressed: false })
          : style;
      const flatStyle = flattenStyleObj(resolvedStyle);
      const resolvedPressedStyle =
        typeof style === 'function'
          ? (style as (s: { pressed: boolean }) => unknown)({ pressed: true })
          : style;
      const flatPressedStyle = flattenStyleObj(resolvedPressedStyle);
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
          disabled: Boolean(disabled),
          accessibilityState: accessibilityState as
            | Record<string, unknown>
            | undefined,
          onPress:
            typeof onPress === 'function' ? (onPress as () => void) : undefined,
          textContent: extractText(resolvedChildren).trim(),
          style: flatStyle,
          pressedStyle: flatPressedStyle,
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
      if (name === 'View') {
        capturedViews.push({ style: flatStyle });
      }

      return React.createElement(
        tag,
        {
          'data-rn': name,
          ...(accessibilityRole ? { role: String(accessibilityRole) } : {}),
          ...(accessibilityLabel ? { 'aria-label': String(accessibilityLabel) } : {}),
          ...(disabled ? { disabled: true } : {}),
          ...(typeof numberOfLines === 'number'
            ? { 'data-lines': String(numberOfLines) }
            : {}),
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
    AccessibilityInfo: {
      isReduceTransparencyEnabled: () => isReduceTransparencyMock(),
      addEventListener: (
        event: string,
        handler: (enabled: boolean) => void
      ) => {
        if (event === 'reduceTransparencyChanged') {
          accessibilityListeners.add(handler);
        }
        return {
          remove: () => {
            accessibilityListeners.delete(handler);
          },
        };
      },
    },
    StyleSheet: {
      create: <T extends Record<string, unknown>>(styles: T): T => styles,
      hairlineWidth: 0.5,
      absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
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
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? React.createElement('div', { 'data-rn': 'Modal' }, children) : null,
    Switch: createPrimitive('input', 'Switch'),
    TextInput: ({ value, placeholder }: { value?: string; placeholder?: string }) =>
      React.createElement('input', { defaultValue: value, placeholder }),
    Image: createPrimitive('img', 'Image'),
    ActivityIndicator: createPrimitive('div', 'ActivityIndicator'),
  };
});

vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'AnimatedView' }, children);
  const Animated = {
    View: AnimatedView,
    createAnimatedComponent: <P extends Record<string, unknown>>(
      Comp: React.ComponentType<P>
    ) => {
      return function AnimatedWrapped(props: P) {
        return React.createElement(Comp, props);
      };
    },
  };
  return {
    default: Animated,
    Easing: {
      bezier: () => (v: number) => v,
      out: () => (v: number) => v,
      cubic: (v: number) => v,
      quad: (v: number) => v,
    },
    cancelAnimation: vi.fn(),
    useAnimatedProps: (fn: () => Record<string, unknown>) => fn(),
    useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
    useReducedMotion: () => false,
    useSharedValue: <T,>(initial: T) => {
      const ref = React.useRef<{ value: T } | null>(null);
      if (!ref.current) {
        let current = initial;
        ref.current = {
          get value() {
            return current;
          },
          set value(next: T) {
            current = next;
            sharedValueWrites.push(next);
          },
        };
      }
      return ref.current;
    },
    withDelay: (_d: number, v: unknown) => v,
    withSpring: (v: unknown) => v,
    withTiming: (v: unknown) => v,
  };
});

let capturedPanGestureConfig: Record<string, unknown> | null = null;

vi.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'GestureDetector' }, children),
  usePanGesture: (config: Record<string, unknown>) => {
    capturedPanGestureConfig = config;
    return config;
  },
}));

vi.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => unknown, ...args: unknown[]) =>
    fn(...args),
}));

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'SafeAreaView' }, children),
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

vi.mock('expo-router', () => {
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
        return { key: `${name}-key`, name, options: props.options ?? {} };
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
    return React.createElement('div', { 'data-router': 'Tabs' }, renderedTabBar, children);
  };
  MockTabs.Screen = ({ name }: { name: string }) =>
    React.createElement('div', { 'data-tab-screen': name });

  return {
    Tabs: MockTabs,
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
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
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  impactAsync: vi.fn(async () => {}),
  selectionAsync: vi.fn(async () => {}),
  notificationAsync: vi.fn(async () => {}),
}));

vi.mock('expo-constants', () => ({ default: { expoConfig: {} } }));
vi.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: vi.fn() },
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
}));
vi.mock('react-native-svg', () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('svg', {}, children),
  Circle: () => React.createElement('circle'),
  Path: () => React.createElement('path'),
  Defs: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('defs', {}, children),
  LinearGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('linearGradient', {}, children),
  RadialGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('radialGradient', {}, children),
  Stop: () => React.createElement('stop'),
}));

vi.mock('lucide-react-native', () => {
  const icon = (name: string) => () => React.createElement('svg', { 'data-icon': name });
  const names = [
    'BarChart2', 'Bell', 'ChevronRight', 'Database', 'ExternalLink', 'EyeOff',
    'Flame', 'Globe', 'Heart', 'Info', 'PieChart', 'Plus', 'Ruler', 'Scale',
    'Settings', 'ShieldCheck', 'Sparkles', 'Target', 'Wrench', 'X',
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

import TabsLayout from '../app/(tabs)/_layout';
import SettingsScreen from '../app/(tabs)/settings';
import { CalorieRing } from '../components/CalorieRing';
import { FrequentMealsRow } from '../components/FrequentMealsRow';
import { GlassToastHost } from '../components/GlassToastHost';
import {
  LiquidGlassContainer,
  LiquidGlassSurface,
} from '../components/LiquidGlassSurface';
import { WeekStrip } from '../components/WeekStrip';
import { useAppStore } from '../store/useAppStore';
import { useTabBarStore } from '../store/useTabBarStore';
import { useToastStore } from '../store/useToastStore';
import { ThemeProvider } from '../theme/ThemeProvider';
import { DARK_COLORS, LIGHT_COLORS } from '../theme/tokens';

class NodeStub {
  nodeType: number;
  tagName: string;
  nodeName: string;
  childNodes: NodeStub[] = [];
  parentNode: NodeStub | null = null;
  style: Record<string, unknown> = {};
  attributes: Record<string, string> = {};
  ownerDocument: DocumentStub | null = null;
  nodeValue?: string;
  textContent = '';

  constructor(nodeType: number, tagName: string) {
    this.nodeType = nodeType;
    this.tagName = tagName;
    this.nodeName = tagName;
  }
  get firstChild(): NodeStub | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): NodeStub | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling(): NodeStub | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return this.parentNode.childNodes[idx + 1] ?? null;
  }
  appendChild(child: NodeStub) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  insertBefore(child: NodeStub, ref: NodeStub | null) {
    if (!ref) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    const idx = this.childNodes.indexOf(ref);
    if (idx >= 0) this.childNodes.splice(idx, 0, child);
    else this.childNodes.push(child);
    return child;
  }
  removeChild(child: NodeStub) {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) this.childNodes.splice(idx, 1);
    child.parentNode = null;
    return child;
  }
  setAttribute(k: string, v: string) {
    this.attributes[k] = String(v);
  }
  removeAttribute(k: string) {
    delete this.attributes[k];
  }
  addEventListener() {}
  removeEventListener() {}
  dispatchEvent() {
    return true;
  }
}

class HTMLIFrameElementStub extends NodeStub {}

interface DocumentStub extends NodeStub {
  defaultView: typeof globalThis;
  documentElement: NodeStub;
  body: NodeStub;
  createElement: (tag: string) => NodeStub;
  createElementNS: (_ns: string, tag: string) => NodeStub;
  createTextNode: (txt: string) => NodeStub;
  createComment: (txt: string) => NodeStub;
}

function createDocumentStub(): DocumentStub {
  const doc = new NodeStub(9, '#document') as DocumentStub;
  doc.ownerDocument = doc;
  doc.defaultView = globalThis;
  doc.documentElement = new NodeStub(1, 'HTML');
  doc.documentElement.ownerDocument = doc;
  doc.body = new NodeStub(1, 'BODY');
  doc.body.ownerDocument = doc;
  doc.createElement = (tag: string) => {
    const n = new NodeStub(1, tag.toUpperCase());
    n.ownerDocument = doc;
    return n;
  };
  doc.createElementNS = (_ns: string, tag: string) => doc.createElement(tag);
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
  return doc;
}

function serializeNode(node: NodeStub): string {
  if (node.nodeType === 3) {
    return node.nodeValue ?? node.textContent;
  }
  if (node.nodeType !== 1) {
    return '';
  }
  const attrs = Object.entries(node.attributes)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join('');
  const children = node.childNodes.map(serializeNode).join('');
  return `<${node.tagName.toLowerCase()}${attrs}>${children}</${node.tagName.toLowerCase()}>`;
}

function relativeLuminance(hex: string): number {
  const parts = hex.slice(1).match(/../g);
  if (!parts || parts.length !== 3) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const [r, g, b] = parts.map((pair) => {
    const c = Number.parseInt(pair, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

type RgbaTuple = [number, number, number, number];

function parseRgba(color: string): RgbaTuple {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    const parts = trimmed.slice(1).match(/../g);
    if (!parts || parts.length !== 3) {
      throw new Error(`Invalid hex color: ${color}`);
    }
    return [
      Number.parseInt(parts[0], 16),
      Number.parseInt(parts[1], 16),
      Number.parseInt(parts[2], 16),
      1,
    ];
  }
  const match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([0-9.]+)\s*)?\)$/i.exec(
    trimmed
  );
  if (!match) {
    throw new Error(`Unsupported color format: ${color}`);
  }
  return [
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10),
    Number.parseInt(match[3], 10),
    match[4] !== undefined ? Number.parseFloat(match[4]) : 1,
  ];
}

function compositeColor(fg: string, bgRgb: [number, number, number]): [number, number, number] {
  const [r, g, b, a] = parseRgba(fg);
  return [
    r * a + bgRgb[0] * (1 - a),
    g * a + bgRgb[1] * (1 - a),
    b * a + bgRgb[2] * (1 - a),
  ];
}

function compositeColorWithOpacity(
  fg: string,
  bgRgb: [number, number, number],
  opacity = 1
): [number, number, number] {
  const [r, g, b, a] = parseRgba(fg);
  const effA = a * opacity;
  return [
    r * effA + bgRgb[0] * (1 - effA),
    g * effA + bgRgb[1] * (1 - effA),
    b * effA + bgRgb[2] * (1 - effA),
  ];
}

function relativeLuminanceRgb([r, g, b]: [number, number, number]): number {
  const [lr, lg, lb] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrastRatioRgb(
  fg: [number, number, number],
  bg: [number, number, number]
): number {
  const l1 = relativeLuminanceRgb(fg);
  const l2 = relativeLuminanceRgb(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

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
  locale: 'zh-TW',
  unitSystem: 'metric',
  themeMode: 'light',
  onboardingCompleted: true,
  updatedAt: '2026-12-31T00:00:00.000Z',
};

describe('Option A Liquid Glass & Approved Subtractions', () => {
  let doc: DocumentStub;
  let createRootFn: typeof import('react-dom/client').createRoot;
  const savedGlobals: Record<string, unknown> = {};

  beforeAll(async () => {
    for (const key of [
      'window',
      'document',
      'Node',
      'Element',
      'HTMLElement',
      'HTMLIFrameElement',
      'IS_REACT_ACT_ENVIRONMENT',
    ]) {
      savedGlobals[key] = (globalThis as Record<string, unknown>)[key];
    }
    doc = createDocumentStub();
    const g = globalThis as Record<string, unknown>;
    g.window = globalThis;
    g.document = doc;
    g.Node = NodeStub;
    g.Element = NodeStub;
    g.HTMLElement = NodeStub;
    g.HTMLIFrameElement = HTMLIFrameElementStub;
    g.IS_REACT_ACT_ENVIRONMENT = true;
    const rdc = await import('react-dom/client');
    createRootFn = rdc.createRoot;
  });

  afterAll(() => {
    const g = globalThis as Record<string, unknown>;
    for (const [key, val] of Object.entries(savedGlobals)) {
      if (val === undefined) delete g[key];
      else g[key] = val;
    }
  });

  beforeEach(() => {
    capturedPressables.length = 0;
    capturedTexts.length = 0;
    capturedViews.length = 0;
    capturedPanGestureConfig = null;
    sharedValueWrites.length = 0;
    accessibilityListeners.clear();
    glassState.nativeGlassAvailable = false;
    glassState.reduceTransparency = false;
    glassState.reduceTransparencyRejects = false;
    isReduceTransparencyMock.mockReset();
    isReduceTransparencyMock.mockImplementation(async () => {
      if (glassState.reduceTransparencyRejects) {
        throw new Error('accessibility query failed');
      }
      return glassState.reduceTransparency;
    });
    useTabBarStore.getState().reset();
    useToastStore.getState().dismissToast();
    useAppStore.setState({
      db: null,
      profile: MOCK_PROFILE,
      deviceId: 'device-opt-a',
      selectedDateKey: '2026-12-31',
      dataVersion: 0,
      isInitialized: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    useTabBarStore.getState().reset();
    useToastStore.getState().dismissToast();
  });

  function mount(element: React.ReactElement) {
    const container = doc.createElement('div');
    const root = createRootFn(container);
    React.act(() => {
      root.render(element);
    });
    return {
      container,
      update(next: React.ReactElement) {
        React.act(() => {
          root.render(next);
        });
      },
      async flush() {
        await React.act(async () => {
          await Promise.resolve();
          await Promise.resolve();
        });
      },
      unmount() {
        React.act(() => {
          root.unmount();
        });
      },
    };
  }

  it('useTabBarStore minimizes on sustained scroll down and stays expanded when scrolling up after manual expand', () => {
    expect(useTabBarStore.getState().isMinimized).toBe(false);

    // Small scroll near top stays expanded
    useTabBarStore.getState().reportScroll(40);
    expect(useTabBarStore.getState().isMinimized).toBe(false);

    // Sustained scroll down past 76 minimizes
    useTabBarStore.getState().reportScroll(90);
    expect(useTabBarStore.getState().isMinimized).toBe(true);

    // Tiny jitter does not flap open
    useTabBarStore.getState().reportScroll(86);
    expect(useTabBarStore.getState().isMinimized).toBe(true);

    // Clear scroll up expands
    useTabBarStore.getState().reportScroll(60);
    expect(useTabBarStore.getState().isMinimized).toBe(false);

    // Round-1 regression: scroll to 260 -> expand -> scroll UP to 240 must stay expanded
    useTabBarStore.getState().reportScroll(260);
    expect(useTabBarStore.getState().isMinimized).toBe(true);
    useTabBarStore.getState().expand();
    expect(useTabBarStore.getState().isMinimized).toBe(false);
    useTabBarStore.getState().reportScroll(240);
    expect(useTabBarStore.getState().isMinimized).toBe(false);

    // Subsequent clear scroll down past anchor minimizes again
    useTabBarStore.getState().reportScroll(260);
    expect(useTabBarStore.getState().isMinimized).toBe(true);

    // Reaching <=24 expands
    useTabBarStore.getState().reportScroll(10);
    expect(useTabBarStore.getState().isMinimized).toBe(false);
  });

  it('useToastStore protects active Undo toast from passive celebration toast, flushes after expiry, discards on dismiss, and lets warning preempt', () => {
    vi.useFakeTimers();
    const undoSpy = vi.fn();

    useToastStore.getState().showToast({
      message: '已入帳',
      tone: 'success',
      actionLabel: '復原',
      onAction: undoSpy,
      durationMs: 5000,
    });
    const undoToastId = useToastStore.getState().toast?.id;

    // Passive goal-achieved toast must NOT evict Undo toast
    useToastStore.getState().showToast({
      message: '今日達標',
      tone: 'success',
      durationMs: 2600,
    });
    expect(useToastStore.getState().toast?.id).toBe(undoToastId);
    expect(useToastStore.getState().toast?.actionLabel).toBe('復原');

    // After Undo window expires, queued celebration toast displays
    vi.advanceTimersByTime(5000);
    expect(useToastStore.getState().toast?.message).toBe('今日達標');
    vi.advanceTimersByTime(2600);
    expect(useToastStore.getState().toast).toBeNull();

    // If user taps Undo / dismisses, queued celebration toast is discarded
    useToastStore.getState().showToast({
      message: '已入帳',
      tone: 'success',
      actionLabel: '復原',
      onAction: undoSpy,
      durationMs: 5000,
    });
    const secondUndoId = useToastStore.getState().toast?.id;
    useToastStore.getState().showToast({
      message: '今日達標',
      tone: 'success',
      durationMs: 2600,
    });
    useToastStore.getState().dismissToast(secondUndoId);
    expect(useToastStore.getState().toast).toBeNull();
    vi.advanceTimersByTime(8000);
    expect(useToastStore.getState().toast).toBeNull();

    // Warning toast still preempts immediately
    useToastStore.getState().showToast({
      message: '已入帳',
      tone: 'success',
      actionLabel: '復原',
      onAction: undoSpy,
      durationMs: 5000,
    });
    useToastStore.getState().showToast({
      message: '刪除失敗',
      tone: 'warning',
      durationMs: 2600,
    });
    expect(useToastStore.getState().toast?.message).toBe('刪除失敗');
  });

  it('TabsLayout renders 4-tab capsule + detached + orb when expanded, and single active orb + + orb when minimized', () => {
    const expandedHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <TabsLayout />
      </ThemeProvider>
    );
    expect(expandedHtml).toContain('tabs.today');
    expect(expandedHtml).toContain('tabs.trends');
    expect(expandedHtml).toContain('tabs.favorites');
    expect(expandedHtml).toContain('tabs.settings');
    expect(expandedHtml).toContain('data-icon="Plus"');

    useTabBarStore.setState({ isMinimized: true });
    const collapsedHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="dark">
        <TabsLayout />
      </ThemeProvider>
    );
    expect(collapsedHtml).not.toContain('tabs.trends');
    expect(collapsedHtml).not.toContain('tabs.favorites');
    expect(collapsedHtml).not.toContain('tabs.settings');
    expect(collapsedHtml).toContain('data-icon="Flame"');
    expect(collapsedHtml).toContain('data-icon="Plus"');
  });

  it('WeekStrip disables future days, ignores canceled swipe, and never shifts past today', () => {
    const onSelectDateKey = vi.fn();
    capturedPanGestureConfig = null;
    capturedPressables.length = 0;

    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <WeekStrip
          selectedDateKey="2026-12-31"
          todayKey="2026-12-31"
          summariesByDate={new Map()}
          targetCalories={2000}
          onSelectDateKey={onSelectDateKey}
          locale="zh-TW"
        />
      </ThemeProvider>
    );

    // 2026-12-31 is Thursday, so Fri(1), Sat(2), Sun(3) must be disabled
    const disabledBtns = capturedPressables.filter((p) => p.disabled);
    expect(disabledBtns).toHaveLength(3);
    for (const btn of disabledBtns) {
      expect(btn.accessibilityState?.disabled).toBe(true);
      btn.onPress?.();
    }
    expect(onSelectDateKey).not.toHaveBeenCalled();

    // Canceled swipe must not shift week
    const latestPanConfig = capturedPanGestureConfig as Record<string, unknown> | null;
    const onDeactivate = latestPanConfig?.onDeactivate as
      | ((event: {
          translationX: number;
          velocityX: number;
          canceled?: boolean;
        }) => void)
      | undefined;
    expect(onDeactivate).toBeTypeOf('function');
    onDeactivate?.({ translationX: 80, velocityX: 600, canceled: true });
    expect(onSelectDateKey).not.toHaveBeenCalled();

    // Forward swipe from today must not advance into the future
    onDeactivate?.({ translationX: -80, velocityX: -600, canceled: false });
    expect(onSelectDateKey).not.toHaveBeenCalled();

    // Backward swipe moves to previous week
    onDeactivate?.({ translationX: 80, velocityX: 600, canceled: false });
    expect(onSelectDateKey).toHaveBeenCalledWith('2026-12-24');
  });

  it('FrequentMealsRow hides completely when loaded with fewer than 2 logs (Subtraction #1)', () => {
    const emptyMarkup = renderToStaticMarkup(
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
    expect(emptyMarkup).toBe('');

    const populatedMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <FrequentMealsRow
          cards={[
            {
              key: 'chicken-rice',
              title: '雞胸藜麥碗',
              totalCalories: 520,
              count: 3,
              lastDateKey: '2026-12-30',
              lastEatenAt: '2026-12-30T12:30:00.000Z',
              latestMealId: 'm-1',
              mealType: 'lunch',
              photoLocalUri: null,
              isFavorite: false,
            },
          ]}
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
    expect(populatedMarkup).toContain('雞胸藜麥碗');
    expect(populatedMarkup).toContain('frequent.title');
  });

  it('SettingsScreen omits top giant backupNowBtn (Subtraction #2), reads full privacy policy + value, and wraps full AI status without truncation', () => {
    const markup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    expect(markup).not.toContain('settings.backupNowBtn');
    expect(markup).toContain('2,000');
    expect(markup).toContain('settings.rowDailyCalories');

    const policyRow = capturedPressables.find(
      (p) =>
        p.role === 'link' && p.textContent.includes('consent.privacyPolicyRowLabel')
    );
    expect(policyRow).toBeDefined();
    expect(policyRow?.label).toBeUndefined();
    expect(policyRow?.textContent).toContain('settings.statusView');

    const aiConsentRow = capturedPressables.find(
      (p) =>
        p.role === 'button' && p.textContent.includes('consent.settingsRowLabel')
    );
    expect(aiConsentRow).toBeDefined();
    expect(aiConsentRow?.label).toBeUndefined();
    expect(aiConsentRow?.textContent).toContain('consent.statusProviderUnknown');

    const aiStatusText = capturedTexts.find(
      (t) => t.textContent === 'consent.statusProviderUnknown'
    );
    expect(aiStatusText).toBeDefined();
    expect(aiStatusText?.numberOfLines).toBeUndefined();
  });

  it('CalorieRing replays from zero only once after tapping replay, not on subsequent meal updates', () => {
    const size = 112;
    const stroke = 9;
    const circumference = 2 * Math.PI * ((size - stroke) / 2);

    const mounted = mount(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={650} target={2492} dateKey="2026-12-31" />
      </ThemeProvider>
    );
    const replayBtn = capturedPressables.find(
      (p) => p.label === '650 / 2492 common.kcal'
    );
    expect(replayBtn?.role).toBe('button');

    sharedValueWrites.length = 0;
    React.act(() => {
      replayBtn?.onPress?.();
    });
    const resetWritesOnReplay = sharedValueWrites.filter(
      (v) => typeof v === 'number' && Math.abs(v - circumference) < 0.01
    );
    expect(resetWritesOnReplay.length).toBeGreaterThanOrEqual(1);

    // Subsequent meal update must animate smoothly without resetting to circumference
    sharedValueWrites.length = 0;
    mounted.update(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={1000} target={2492} dateKey="2026-12-31" />
      </ThemeProvider>
    );
    const resetWritesAfterUpdate = sharedValueWrites.filter(
      (v) => typeof v === 'number' && Math.abs(v - circumference) < 0.01
    );
    expect(resetWritesAfterUpdate).toHaveLength(0);

    mounted.unmount();
  });

  it('meets WCAG AA (>= 4.5) contrast for light and dark macro tokens on card and canvas surfaces', () => {
    for (const fg of [
      LIGHT_COLORS.macroProtein,
      LIGHT_COLORS.macroCarbs,
      LIGHT_COLORS.macroFat,
    ]) {
      expect(contrastRatio(fg, LIGHT_COLORS.bgSurface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(fg, LIGHT_COLORS.bgCanvas)).toBeGreaterThanOrEqual(4.5);
    }
    for (const fg of [
      DARK_COLORS.macroProtein,
      DARK_COLORS.macroCarbs,
      DARK_COLORS.macroFat,
    ]) {
      expect(contrastRatio(fg, DARK_COLORS.bgSurface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('LiquidGlassSurface and LiquidGlassContainer honor native availability, Reduce Transparency, and query failure fail-safe', async () => {
    const sample = (
      <ThemeProvider themeMode="light">
        <LiquidGlassContainer>
          <LiquidGlassSurface>
            <span>Content</span>
          </LiquidGlassSurface>
        </LiquidGlassContainer>
      </ThemeProvider>
    );

    // 1) Native glass available + reduce transparency off -> GlassContainer + GlassView
    glassState.nativeGlassAvailable = true;
    glassState.reduceTransparency = false;
    const m1 = mount(sample);
    await m1.flush();
    const html1 = serializeNode(m1.container);
    expect(html1).toContain('data-expo="GlassContainer"');
    expect(html1).toContain('data-expo="GlassView"');
    expect(html1).not.toContain('data-expo="BlurView"');
    m1.unmount();

    // 2) Native glass available + reduce transparency on -> solid fallback (no GlassView, no BlurView)
    glassState.nativeGlassAvailable = true;
    glassState.reduceTransparency = true;
    const m2 = mount(sample);
    await m2.flush();
    const html2 = serializeNode(m2.container);
    expect(html2).not.toContain('data-expo="GlassContainer"');
    expect(html2).not.toContain('data-expo="GlassView"');
    expect(html2).not.toContain('data-expo="BlurView"');
    m2.unmount();

    // 3) Native glass available + accessibility query rejects -> fail safe to solid fallback
    glassState.nativeGlassAvailable = true;
    glassState.reduceTransparency = false;
    glassState.reduceTransparencyRejects = true;
    const m3 = mount(sample);
    await m3.flush();
    const html3 = serializeNode(m3.container);
    expect(html3).not.toContain('data-expo="GlassView"');
    expect(html3).not.toContain('data-expo="BlurView"');
    m3.unmount();

    // 4) Native glass unavailable + reduce transparency off -> iOS BlurView fallback
    glassState.nativeGlassAvailable = false;
    glassState.reduceTransparency = false;
    glassState.reduceTransparencyRejects = false;
    const m4 = mount(sample);
    await m4.flush();
    const html4 = serializeNode(m4.container);
    expect(html4).not.toContain('data-expo="GlassView"');
    expect(html4).toContain('data-expo="BlurView"');
    m4.unmount();

    // 5) Native glass unavailable + reduce transparency on -> solid fallback (no BlurView)
    glassState.nativeGlassAvailable = false;
    glassState.reduceTransparency = true;
    const m5 = mount(sample);
    await m5.flush();
    const html5 = serializeNode(m5.container);
    expect(html5).not.toContain('data-expo="GlassView"');
    expect(html5).not.toContain('data-expo="BlurView"');
    m5.unmount();
  });

  it('GlassToastHost renders high-contrast (>= 4.5 WCAG AA) action button and message ink at rest and while pressed across Light/Dark fallback, Reduce Transparency, and native Liquid Glass', async () => {
    const cases: Array<{
      label: string;
      themeMode: 'light' | 'dark';
      nativeGlassAvailable: boolean;
      reduceTransparency: boolean;
      expectedActionInk: string;
      expectedActionBg: string;
      expectedSurfaceBg: string | null;
      backdropColors: string[];
      nativeGlassBackdrops?: string[];
    }> = [
      {
        label: 'light-fallback',
        themeMode: 'light',
        nativeGlassAvailable: false,
        reduceTransparency: false,
        expectedActionInk: LIGHT_COLORS.lgToastActionInk,
        expectedActionBg: LIGHT_COLORS.lgToastActionBg,
        expectedSurfaceBg: LIGHT_COLORS.lgToastBg,
        backdropColors: ['#FFFFFF', LIGHT_COLORS.bgCanvas],
      },
      {
        label: 'light-reduce-transparency',
        themeMode: 'light',
        nativeGlassAvailable: true,
        reduceTransparency: true,
        expectedActionInk: LIGHT_COLORS.lgToastActionInk,
        expectedActionBg: LIGHT_COLORS.lgToastActionBg,
        expectedSurfaceBg: LIGHT_COLORS.lgToastOpaqueBg,
        backdropColors: ['#FFFFFF'],
      },
      {
        label: 'dark-fallback',
        themeMode: 'dark',
        nativeGlassAvailable: false,
        reduceTransparency: false,
        expectedActionInk: DARK_COLORS.lgToastActionInk,
        expectedActionBg: DARK_COLORS.lgToastActionBg,
        expectedSurfaceBg: DARK_COLORS.lgToastBg,
        backdropColors: ['#000000', DARK_COLORS.bgCanvas, DARK_COLORS.bgSurface],
      },
      {
        label: 'dark-reduce-transparency',
        themeMode: 'dark',
        nativeGlassAvailable: true,
        reduceTransparency: true,
        expectedActionInk: DARK_COLORS.lgToastActionInk,
        expectedActionBg: DARK_COLORS.lgToastActionBg,
        expectedSurfaceBg: DARK_COLORS.lgToastOpaqueBg,
        backdropColors: ['#000000'],
      },
      {
        label: 'light-native-glass',
        themeMode: 'light',
        nativeGlassAvailable: true,
        reduceTransparency: false,
        expectedActionInk: LIGHT_COLORS.lgToastNativeActionInk,
        expectedActionBg: LIGHT_COLORS.brandPrimarySoft,
        expectedSurfaceBg: null,
        backdropColors: [LIGHT_COLORS.bgCanvas, LIGHT_COLORS.bgSurface],
        nativeGlassBackdrops: [LIGHT_COLORS.glassSurface],
      },
      {
        label: 'dark-native-glass',
        themeMode: 'dark',
        nativeGlassAvailable: true,
        reduceTransparency: false,
        expectedActionInk: DARK_COLORS.lgToastNativeActionInk,
        expectedActionBg: DARK_COLORS.brandPrimarySoft,
        expectedSurfaceBg: null,
        backdropColors: [DARK_COLORS.bgCanvas, DARK_COLORS.bgSurface],
        nativeGlassBackdrops: [DARK_COLORS.glassSurface],
      },
    ];

    for (const scenario of cases) {
      glassState.nativeGlassAvailable = scenario.nativeGlassAvailable;
      glassState.reduceTransparency = scenario.reduceTransparency;
      glassState.reduceTransparencyRejects = false;
      useToastStore.getState().showToast({
        message: '已刪除「雞腿飯」',
        tone: 'success',
        actionLabel: '復原',
        onAction: vi.fn(),
        durationMs: 5000,
      });

      capturedPressables.length = 0;
      capturedTexts.length = 0;
      capturedViews.length = 0;
      const mounted = mount(
        <ThemeProvider themeMode={scenario.themeMode}>
          <GlassToastHost />
        </ThemeProvider>
      );
      await mounted.flush();

      const html = serializeNode(mounted.container);
      const surfaceViews = capturedViews.filter(
        (v) =>
          typeof v.style.backgroundColor === 'string' &&
          v.style.backgroundColor !== 'transparent' &&
          v.style.width !== 8 &&
          v.style.height !== 1
      );

      const actionBtn = capturedPressables[capturedPressables.length - 1];
      const actionText = capturedTexts
        .filter((item) => item.textContent === '復原')
        .at(-1);
      const messageText = capturedTexts
        .filter((item) => item.textContent === '已刪除「雞腿飯」')
        .at(-1);

      expect(actionText?.style?.color, scenario.label).toBe(
        scenario.expectedActionInk
      );
      expect(actionBtn?.style?.backgroundColor, scenario.label).toBe(
        scenario.expectedActionBg
      );
      expect(typeof messageText?.style?.color, scenario.label).toBe('string');

      const actionFgStr = String(actionText!.style!.color);
      const msgFg = compositeColor(String(messageText!.style!.color), [0, 0, 0]);
      const textOpacity =
        typeof actionText?.style?.opacity === 'number'
          ? actionText.style.opacity
          : 1;

      const effectiveSurfaces: Array<{
        desc: string;
        resolveToastBg: (backdropRgb: [number, number, number]) => [number, number, number];
      }> = [];

      if (scenario.expectedSurfaceBg !== null) {
        expect(surfaceViews, `${scenario.label} surface view`).toHaveLength(1);
        const renderedSurfaceBg = String(surfaceViews[0]!.style.backgroundColor);
        expect(renderedSurfaceBg, scenario.label).toBe(scenario.expectedSurfaceBg);
        effectiveSurfaces.push({
          desc: renderedSurfaceBg,
          resolveToastBg: (backdropRgb) =>
            compositeColor(renderedSurfaceBg, backdropRgb),
        });
      } else {
        expect(html, `${scenario.label} GlassView`).toContain('data-expo="GlassView"');
        expect(surfaceViews, `${scenario.label} fallback surfaces`).toHaveLength(0);
        effectiveSurfaces.push({
          desc: 'native-direct',
          resolveToastBg: (backdropRgb) => backdropRgb,
        });
        for (const tint of scenario.nativeGlassBackdrops ?? []) {
          effectiveSurfaces.push({
            desc: `native-tint(${tint})`,
            resolveToastBg: (backdropRgb) => compositeColor(tint, backdropRgb),
          });
        }
      }

      const pressedStyle = actionBtn?.pressedStyle ?? {};
      const pressedTransforms = Array.isArray(pressedStyle.transform)
        ? (pressedStyle.transform as Array<Record<string, unknown>>)
        : [];
      expect(
        pressedStyle.opacity ?? 1,
        `${scenario.label} pressed opacity`
      ).toBe(1);
      expect(textOpacity, `${scenario.label} text opacity`).toBe(1);
      expect(
        pressedTransforms.some((t) => t.scale === 0.97),
        `${scenario.label} pressed scale(0.97)`
      ).toBe(true);

      const pressStates = [
        { name: 'rest', style: actionBtn?.style ?? {} },
        { name: 'pressed', style: pressedStyle },
      ];

      for (const backdrop of scenario.backdropColors) {
        const backdropRgb = compositeColor(backdrop, [0, 0, 0]);
        for (const surface of effectiveSurfaces) {
          const toastBgRgb = surface.resolveToastBg(backdropRgb);
          expect(
            contrastRatioRgb(msgFg, toastBgRgb),
            `${scenario.label} message on ${surface.desc} over ${backdrop}`
          ).toBeGreaterThanOrEqual(4.5);

          for (const state of pressStates) {
            const btnOpacity =
              typeof state.style.opacity === 'number' ? state.style.opacity : 1;
            const btnBgStr = String(state.style.backgroundColor);
            const pillBgRgb = compositeColorWithOpacity(
              btnBgStr,
              toastBgRgb,
              btnOpacity
            );
            const effectiveActionFg = compositeColorWithOpacity(
              actionFgStr,
              toastBgRgb,
              btnOpacity * textOpacity
            );
            expect(
              contrastRatioRgb(effectiveActionFg, toastBgRgb),
              `${scenario.label} ${state.name} action on ${surface.desc} over ${backdrop}`
            ).toBeGreaterThanOrEqual(4.5);
            expect(
              contrastRatioRgb(effectiveActionFg, pillBgRgb),
              `${scenario.label} ${state.name} action on pill (${btnBgStr}) over ${surface.desc}/${backdrop}`
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
      }

      mounted.unmount();
      useToastStore.getState().dismissToast();
    }
  });

  it('GlassToastHost and LiquidGlassSurface share a single Reduce Transparency state and cannot diverge on query failure', async () => {
    const scenarios = [
      {
        label: 'first-resolves-false-second-would-reject',
        setupMock: () => {
          isReduceTransparencyMock
            .mockReset()
            .mockResolvedValueOnce(false)
            .mockRejectedValueOnce(new Error('second query fail'));
        },
        expectNativeGlass: true,
      },
      {
        label: 'first-rejects-second-would-resolve-false',
        setupMock: () => {
          isReduceTransparencyMock
            .mockReset()
            .mockRejectedValueOnce(new Error('query fail'))
            .mockResolvedValueOnce(false);
        },
        expectNativeGlass: false,
      },
    ];

    for (const s of scenarios) {
      glassState.nativeGlassAvailable = true;
      s.setupMock();
      useToastStore.getState().showToast({
        message: '已刪除「叉燒飯」',
        tone: 'success',
        actionLabel: '復原',
        onAction: vi.fn(),
        durationMs: 5000,
      });

      capturedPressables.length = 0;
      capturedTexts.length = 0;
      capturedViews.length = 0;
      const mounted = mount(
        <ThemeProvider themeMode="dark">
          <GlassToastHost />
        </ThemeProvider>
      );
      await mounted.flush();

      expect(isReduceTransparencyMock, s.label).toHaveBeenCalledTimes(1);
      const html = serializeNode(mounted.container);
      const surfaceViews = capturedViews.filter(
        (v) =>
          typeof v.style.backgroundColor === 'string' &&
          v.style.backgroundColor !== 'transparent' &&
          v.style.width !== 8 &&
          v.style.height !== 1
      );
      const actionBtn = capturedPressables[capturedPressables.length - 1];
      const actionText = capturedTexts
        .filter((item) => item.textContent === '復原')
        .at(-1);
      const messageText = capturedTexts
        .filter((item) => item.textContent === '已刪除「叉燒飯」')
        .at(-1);

      if (s.expectNativeGlass) {
        expect(html, s.label).toContain('data-expo="GlassView"');
        expect(surfaceViews, s.label).toHaveLength(0);
        expect(messageText?.style?.color, s.label).toBe(DARK_COLORS.textPrimary);
        expect(actionText?.style?.color, s.label).toBe(
          DARK_COLORS.lgToastNativeActionInk
        );
      } else {
        expect(html, s.label).not.toContain('data-expo="GlassView"');
        expect(html, s.label).not.toContain('data-expo="BlurView"');
        expect(surfaceViews, s.label).toHaveLength(1);
        const renderedSurfaceBg = String(surfaceViews[0]!.style.backgroundColor);
        expect(renderedSurfaceBg, s.label).toBe(DARK_COLORS.lgToastOpaqueBg);
        expect(messageText?.style?.color, s.label).toBe(DARK_COLORS.lgToastInk);
        expect(actionText?.style?.color, s.label).toBe(
          DARK_COLORS.lgToastActionInk
        );

        const toastBgRgb = compositeColor(renderedSurfaceBg, [0, 0, 0]);
        const msgFg = compositeColor(String(messageText!.style!.color), [0, 0, 0]);
        expect(contrastRatioRgb(msgFg, toastBgRgb), `${s.label} msg`).toBeGreaterThanOrEqual(4.5);

        for (const state of [
          { name: 'rest', style: actionBtn?.style ?? {} },
          { name: 'pressed', style: actionBtn?.pressedStyle ?? {} },
        ]) {
          const btnOpacity =
            typeof state.style.opacity === 'number' ? state.style.opacity : 1;
          const pillBgRgb = compositeColorWithOpacity(
            String(state.style.backgroundColor),
            toastBgRgb,
            btnOpacity
          );
          const actionFg = compositeColorWithOpacity(
            String(actionText!.style!.color),
            toastBgRgb,
            btnOpacity
          );
          expect(
            contrastRatioRgb(actionFg, pillBgRgb),
            `${s.label} ${state.name} action`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }

      mounted.unmount();
      useToastStore.getState().dismissToast();
    }
  });

  it('TabsLayout only locks sliding lens drag on pan activation, not on tap onBegin', () => {
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <TabsLayout />
      </ThemeProvider>
    );
    expect(capturedPanGestureConfig).not.toBeNull();
    expect(capturedPanGestureConfig?.onBegin).toBeUndefined();
    expect(typeof capturedPanGestureConfig?.onActivate).toBe('function');
    expect(typeof capturedPanGestureConfig?.onUpdate).toBe('function');
    expect(typeof capturedPanGestureConfig?.onDeactivate).toBe('function');
    expect(typeof capturedPanGestureConfig?.onFinalize).toBe('function');
  });
});
