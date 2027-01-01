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
import { computeCubicBezierProgress } from '../theme/motion';
import {
  MOTION_BEZIER_OUT,
  MOTION_SPRING_FLOW,
  MOTION_SPRING_SNAP,
} from '../theme/tokens';

const { withRepeatSpy, withTimingSpy, withSpringSpy, motionState } = vi.hoisted(
  () => ({
    withRepeatSpy: vi.fn((value: unknown) => value),
    withTimingSpy: vi.fn((value: unknown) => value),
    withSpringSpy: vi.fn((value: unknown) => value),
    motionState: { reducedMotion: false },
  })
);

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

interface CapturedElement {
  name: string;
  props: Record<string, unknown>;
  flatStyle: Record<string, unknown>;
  getLiveStyle: () => Record<string, unknown>;
  text: string;
  hostNode: NodeStubLike | null;
}

const ANIMATED_STYLE_SYMBOL = Symbol('animatedStyleFn');

interface NodeStubLike {
  nodeType: number;
  tagName: string;
  nodeName: string;
  childNodes: NodeStubLike[];
  parentNode: NodeStubLike | null;
  style: Record<string, unknown>;
  attributes: Record<string, string>;
  ownerDocument: unknown;
  nodeValue?: string;
  textContent: string;
  measureLayout?: (
    relativeToNativeNode: unknown,
    onSuccess: (x: number, y: number, width: number, height: number) => void,
    onFail?: () => void
  ) => void;
}

function flattenStyle(style: unknown): Record<string, unknown> {
  if (!style) {
    return {};
  }
  if (Array.isArray(style)) {
    return style.reduce<Record<string, unknown>>(
      (acc, item) => Object.assign(acc, flattenStyle(item)),
      {}
    );
  }
  if (typeof style === 'object') {
    const obj = style as Record<string, unknown> & {
      [ANIMATED_STYLE_SYMBOL]?: () => Record<string, unknown>;
    };
    const getter = obj[ANIMATED_STYLE_SYMBOL];
    if (typeof getter === 'function') {
      return flattenStyle(getter());
    }
    return { ...obj };
  }
  return {};
}

function extractTextContent(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextContent).join('');
  }
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode };
    return extractTextContent(props.children);
  }
  return '';
}

const capturedElements: CapturedElement[] = [];
const capturedPressables: Array<{
  label?: string;
  selected?: boolean;
  disabled?: boolean;
  accessible?: boolean;
  onPress?: () => void;
  onLayout?: (e: {
    nativeEvent: {
      layout: { x: number; y: number; width: number; height: number };
    };
  }) => void;
  hostNode: NodeStubLike | null;
}> = [];
const capturedAnimatedViews: CapturedElement[] = [];
const nodeRegistry = new WeakMap<NodeStubLike, CapturedElement>();

function assignRef<T>(ref: React.Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') {
    ref(value);
  } else if (ref && typeof ref === 'object') {
    (ref as React.MutableRefObject<T | null>).current = value;
  }
}

vi.mock('react-native', () => {
  const createPrimitive = (tag: string, name: string) => {
    const Comp = React.forwardRef<NodeStubLike, Record<string, unknown>>(
      function MockRnPrimitive(props, forwardedRef) {
        const {
          children,
          style,
          accessibilityLabel,
          accessibilityState,
          accessibilityElementsHidden,
          importantForAccessibility,
          accessible,
          pointerEvents,
          disabled,
          onPress,
          onLayout,
          'aria-hidden': ariaHidden,
        } = props;
        const resolvedStyle =
          typeof style === 'function'
            ? (style as (s: { pressed: boolean }) => unknown)({ pressed: false })
            : style;
        const flatStyle = flattenStyle(resolvedStyle);
        const resolvedChildren =
          typeof children === 'function'
            ? (children as (s: { pressed: boolean }) => React.ReactNode)({
                pressed: false,
              })
            : (children as React.ReactNode);
        const text = extractTextContent(resolvedChildren);

        const record: CapturedElement = {
          name,
          props: {
            accessibilityLabel,
            accessibilityState,
            accessibilityElementsHidden,
            importantForAccessibility,
            accessible,
            pointerEvents,
            disabled,
            onPress,
            onLayout,
            'aria-hidden': ariaHidden,
          },
          flatStyle,
          getLiveStyle: () => flattenStyle(resolvedStyle),
          text,
          hostNode: null,
        };
        capturedElements.push(record);

        if (name === 'Pressable') {
          const state = accessibilityState as { selected?: boolean } | undefined;
          capturedPressables.push({
            label: accessibilityLabel ? String(accessibilityLabel) : undefined,
            selected: state?.selected,
            disabled: Boolean(disabled),
            accessible: accessible as boolean | undefined,
            onPress:
              typeof onPress === 'function'
                ? (onPress as () => void)
                : undefined,
            onLayout:
              typeof onLayout === 'function'
                ? (onLayout as (e: {
                    nativeEvent: {
                      layout: {
                        x: number;
                        y: number;
                        width: number;
                        height: number;
                      };
                    };
                  }) => void)
                : undefined,
            hostNode: null,
          });
        }
        const pressableRecord =
          name === 'Pressable'
            ? capturedPressables[capturedPressables.length - 1]
            : null;

        const handleRef = (node: NodeStubLike | null) => {
          record.hostNode = node;
          if (pressableRecord) {
            pressableRecord.hostNode = node;
          }
          if (node && typeof node === 'object') {
            nodeRegistry.set(node, record);
          }
          assignRef(forwardedRef, node);
        };

        return React.createElement(
          tag,
          {
            ref: handleRef,
            'data-rn': name,
            ...(accessibilityLabel
              ? { 'aria-label': String(accessibilityLabel) }
              : {}),
            ...(ariaHidden ? { 'aria-hidden': String(ariaHidden) } : {}),
            ...(disabled !== undefined ? { disabled: Boolean(disabled) } : {}),
            ...(pointerEvents
              ? { 'data-pointer-events': String(pointerEvents) }
              : {}),
          },
          resolvedChildren
        );
      }
    );
    return Comp;
  };

  return {
    Platform: {
      OS: 'web',
      select: <T,>(spec: { ios?: T; web?: T; default?: T }): T | undefined =>
        spec.web ?? spec.default,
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
      flatten: flattenStyle,
    },
    useColorScheme: () => 'light',
    View: createPrimitive('div', 'View'),
    Text: createPrimitive('span', 'Text'),
    Pressable: createPrimitive('button', 'Pressable'),
  };
});

vi.mock('react-native-reanimated', () => {
  const AnimatedView = React.forwardRef<NodeStubLike, Record<string, unknown>>(
    function MockAnimatedView(props, forwardedRef) {
      const {
        children,
        style,
        pointerEvents,
        accessibilityElementsHidden,
        importantForAccessibility,
        'aria-hidden': ariaHidden,
      } = props;
      const flatStyle = flattenStyle(style);
      const record: CapturedElement = {
        name: 'AnimatedView',
        props: {
          pointerEvents,
          accessibilityElementsHidden,
          importantForAccessibility,
          'aria-hidden': ariaHidden,
        },
        flatStyle,
        getLiveStyle: () => flattenStyle(style),
        text: extractTextContent(children as React.ReactNode),
        hostNode: null,
      };
      capturedAnimatedViews.push(record);
      return React.createElement(
        'div',
        {
          ref: (node: NodeStubLike | null) => {
            record.hostNode = node;
            assignRef(forwardedRef, node);
          },
          'data-rn': 'AnimatedView',
          ...(pointerEvents
            ? { 'data-pointer-events': String(pointerEvents) }
            : {}),
          ...(ariaHidden ? { 'aria-hidden': String(ariaHidden) } : {}),
        },
        children as React.ReactNode
      );
    }
  );
  const Animated = {
    View: AnimatedView,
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
      bezier: () => (v: number) => v,
      out: () => (v: number) => v,
      cubic: (v: number) => v,
      quad: (v: number) => v,
    },
    cancelAnimation: vi.fn(),
    useAnimatedProps: (fn: () => Record<string, unknown>) => fn(),
    useAnimatedStyle: (fn: () => Record<string, unknown>) => {
      const initial = fn();
      Object.defineProperty(initial, ANIMATED_STYLE_SYMBOL, {
        value: fn,
        enumerable: false,
      });
      return initial;
    },
    useReducedMotion: () => motionState.reducedMotion,
    useSharedValue: <T,>(initial: T) => React.useRef({ value: initial }).current,
    withRepeat: withRepeatSpy,
    withSpring: withSpringSpy,
    withTiming: withTimingSpy,
  };
});

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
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

const circlePropsCaptured: Array<Record<string, unknown>> = [];

vi.mock('react-native-svg', () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('svg', {}, children),
  Circle: (props: Record<string, unknown>) => {
    circlePropsCaptured.push(props);
    return React.createElement('circle', {
      'data-transform': props.transform ? String(props.transform) : '',
      'data-dashoffset':
        props.strokeDashoffset !== undefined
          ? String(props.strokeDashoffset)
          : '',
    });
  },
  Defs: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('defs', {}, children),
  LinearGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('linearGradient', {}, children),
  RadialGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('radialGradient', {}, children),
  Stop: () => React.createElement('stop', {}),
}));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: vi.fn() },
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

import { AmbientGlassBackdrop } from '../components/AmbientGlassBackdrop';
import { CalorieRing } from '../components/CalorieRing';
import { GlassToastHost } from '../components/GlassToastHost';
import {
  RollingNumber,
  tokenizeRollingValue,
} from '../components/RollingNumber';
import { SlidingSegmentedControl } from '../components/SlidingSegmentedControl';
import { useToastStore } from '../store/useToastStore';
import { ThemeProvider } from '../theme/ThemeProvider';

class NodeStub implements NodeStubLike {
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
    if (!this.parentNode) {
      return null;
    }
    const idx = this.parentNode.childNodes.indexOf(this);
    return this.parentNode.childNodes[idx + 1] ?? null;
  }
  appendChild(child: NodeStub) {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  insertBefore(child: NodeStub, ref: NodeStub | null) {
    if (!ref) {
      return this.appendChild(child);
    }
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    child.parentNode = this;
    const idx = this.childNodes.indexOf(ref);
    if (idx >= 0) {
      this.childNodes.splice(idx, 0, child);
    } else {
      this.childNodes.push(child);
    }
    return child;
  }
  removeChild(child: NodeStub) {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
    }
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

function clearCaptures() {
  capturedElements.length = 0;
  capturedPressables.length = 0;
  capturedAnimatedViews.length = 0;
}

function getTranslateY(style: Record<string, unknown>): number | undefined {
  const transform = style.transform;
  if (!Array.isArray(transform)) {
    return undefined;
  }
  for (const item of transform) {
    if (
      item &&
      typeof item === 'object' &&
      'translateY' in item &&
      typeof (item as { translateY?: unknown }).translateY === 'number'
    ) {
      return (item as { translateY: number }).translateY;
    }
  }
  return undefined;
}

function getTranslateX(style: Record<string, unknown>): number | undefined {
  const transform = style.transform;
  if (!Array.isArray(transform)) {
    return undefined;
  }
  for (const item of transform) {
    if (
      item &&
      typeof item === 'object' &&
      'translateX' in item &&
      typeof (item as { translateX?: unknown }).translateX === 'number'
    ) {
      return (item as { translateX: number }).translateX;
    }
  }
  return undefined;
}

describe('Calos Option B Vault motion effects', () => {
  let doc: DocumentStub;
  let createRootFn: typeof import('react-dom/client').createRoot;
  const savedGlobals: Record<string, unknown> = {};
  const pendingRafIds = new Set<ReturnType<typeof setTimeout>>();

  beforeAll(async () => {
    for (const key of [
      'window',
      'document',
      'Node',
      'Element',
      'HTMLElement',
      'HTMLIFrameElement',
      'IS_REACT_ACT_ENVIRONMENT',
      'requestAnimationFrame',
      'cancelAnimationFrame',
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
    g.requestAnimationFrame = (cb: () => void) => {
      const id = setTimeout(() => {
        pendingRafIds.delete(id);
        cb();
      }, 0);
      pendingRafIds.add(id);
      return id;
    };
    g.cancelAnimationFrame = (id: ReturnType<typeof setTimeout>) => {
      pendingRafIds.delete(id);
      clearTimeout(id);
    };

    const rdc = await import('react-dom/client');
    createRootFn = rdc.createRoot;
  });

  afterAll(() => {
    for (const id of pendingRafIds) {
      clearTimeout(id);
    }
    pendingRafIds.clear();
    const g = globalThis as Record<string, unknown>;
    for (const [key, val] of Object.entries(savedGlobals)) {
      if (val === undefined) {
        delete g[key];
      } else {
        g[key] = val;
      }
    }
  });

  beforeEach(() => {
    motionState.reducedMotion = false;
    withRepeatSpy.mockClear();
    withTimingSpy.mockClear();
    withSpringSpy.mockClear();
    circlePropsCaptured.length = 0;
    clearCaptures();
    useToastStore.getState().dismissToast();
  });

  afterEach(() => {
    for (const id of pendingRafIds) {
      clearTimeout(id);
    }
    pendingRafIds.clear();
    vi.useRealTimers();
    useToastStore.getState().dismissToast();
  });

  function mountWithRoot(initialElement: React.ReactElement) {
    const container = doc.createElement('div');
    const root = createRootFn(container);
    React.act(() => {
      root.render(initialElement);
    });
    return {
      update(nextElement: React.ReactElement) {
        React.act(() => {
          root.render(nextElement);
        });
      },
      unmount() {
        React.act(() => {
          root.unmount();
        });
      },
    };
  }

  it('uses clamped springs and standard out-cubic bezier curve', () => {
    expect(MOTION_SPRING_SNAP.overshootClamping).toBe(true);
    expect(MOTION_SPRING_FLOW.overshootClamping).toBe(true);
    expect(MOTION_BEZIER_OUT).toEqual([0.22, 1, 0.36, 1]);

    expect(computeCubicBezierProgress(-0.2)).toBe(0);
    expect(computeCubicBezierProgress(0)).toBe(0);
    expect(computeCubicBezierProgress(1)).toBe(1);
    expect(computeCubicBezierProgress(1.5)).toBe(1);

    const p25 = computeCubicBezierProgress(0.25);
    const p50 = computeCubicBezierProgress(0.5);
    const p75 = computeCubicBezierProgress(0.75);
    expect(p25).toBeGreaterThan(0.45);
    expect(p50).toBeGreaterThan(p25);
    expect(p75).toBeGreaterThan(p50);
    expect(p75).toBeLessThan(1);
  });

  it('tokenizes rolling numbers with stable right-aligned digit keys', () => {
    const t975 = tokenizeRollingValue('975');
    const t1025 = tokenizeRollingValue('1025');
    expect(t975.map((tok) => tok.key)).toEqual(['d-2', 'd-1', 'd-0']);
    expect(t1025.map((tok) => tok.key)).toEqual(['d-3', 'd-2', 'd-1', 'd-0']);

    const tComma = tokenizeRollingValue('1,517');
    expect(tComma).toEqual([
      { kind: 'digit', key: 'd-3', digit: 1 },
      { kind: 'static', key: 's-0', char: ',' },
      { kind: 'digit', key: 'd-2', digit: 5 },
      { kind: 'digit', key: 'd-1', digit: 1 },
      { kind: 'digit', key: 'd-0', digit: 7 },
    ]);

    expect(tokenizeRollingValue('0')).toEqual([
      { kind: 'digit', key: 'd-0', digit: 0 },
    ]);

    expect(tokenizeRollingValue('-50')).toEqual([
      { kind: 'static', key: 's-0', char: '-' },
      { kind: 'digit', key: 'd-1', digit: 5 },
      { kind: 'digit', key: 'd-0', digit: 0 },
    ]);
  });

  it('renders RollingNumber cleanly with custom format and accessibility label', () => {
    const markup = renderToStaticMarkup(
      <RollingNumber
        value={1517}
        format={(v) => Math.round(v).toLocaleString('en-US')}
        accessibilityLabel="1517 kcal remaining"
      />
    );
    expect(markup).toContain('1,517');
    expect(markup).not.toContain('NaN');
  });

  it('renders CalorieRing without SVG origin/rotation props on Web and handles over-target state', () => {
    const normalMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={650} target={2492} dateKey="2026-12-30" />
      </ThemeProvider>
    );
    expect(normalMarkup).toContain('1,842');
    expect(normalMarkup).toContain('today.remaining');

    const overMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="dark">
        <CalorieRing consumed={2592} target={2492} dateKey="2026-12-30" />
      </ThemeProvider>
    );
    expect(overMarkup).toContain('100');
    expect(overMarkup).toContain('today.overBy');

    const zeroMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={0} target={2492} dateKey="2026-12-30" />
      </ThemeProvider>
    );
    expect(zeroMarkup).toContain('2492');

    const hasLegacyOrigin = circlePropsCaptured.some(
      (props) => 'origin' in props || 'rotation' in props
    );
    expect(hasLegacyOrigin).toBe(false);

    const hasRotateTransform = circlePropsCaptured.some(
      (props) =>
        typeof props.transform === 'string' &&
        props.transform.startsWith('rotate(-90,')
    );
    expect(hasRotateTransform).toBe(true);

    const uniqueGradStrokes = new Set(
      circlePropsCaptured
        .map((props) => props.stroke)
        .filter((s): s is string => typeof s === 'string' && s.startsWith('url(#'))
    );
    expect(uniqueGradStrokes.size).toBe(1);

    circlePropsCaptured.length = 0;
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={500} target={2000} dateKey="2026-12-30" />
        <CalorieRing consumed={1000} target={2000} dateKey="2026-12-30" />
        <CalorieRing consumed={2200} target={2000} dateKey="2026-12-30" />
      </ThemeProvider>
    );
    const siblingGradStrokes = new Set(
      circlePropsCaptured
        .map((props) => props.stroke)
        .filter((s): s is string => typeof s === 'string' && s.startsWith('url(#'))
    );
    expect(siblingGradStrokes.size).toBe(3);
  });

  it('renders SlidingSegmentedControl with active state and triggers onChange', () => {
    const onChange = vi.fn();
    const markup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SlidingSegmentedControl
          variant="chip"
          value="lunch"
          options={[
            { value: 'breakfast', label: 'Breakfast' },
            { value: 'lunch', label: 'Lunch' },
            { value: 'dinner', label: 'Dinner' },
          ]}
          onChange={onChange}
        />
      </ThemeProvider>
    );

    expect(markup).toContain('Breakfast');
    expect(markup).toContain('Lunch');
    expect(markup).toContain('Dinner');

    const lunchBtn = capturedPressables.find((p) => p.label === 'Lunch');
    const dinnerBtn = capturedPressables.find((p) => p.label === 'Dinner');
    expect(lunchBtn?.selected).toBe(true);
    expect(dinnerBtn?.selected).toBe(false);

    dinnerBtn?.onPress?.();
    expect(onChange).toHaveBeenCalledWith('dinner');
  });

  it('keeps AmbientGlassBackdrop static with zero infinite repeat loops', () => {
    const markup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <AmbientGlassBackdrop />
      </ThemeProvider>
    );
    expect(markup.match(/<radialGradient/g)?.length).toBe(3);
    expect(withRepeatSpy).not.toHaveBeenCalled();
  });

  it('renders GlassToastHost for active and empty states cleanly', () => {
    const emptyMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <GlassToastHost />
      </ThemeProvider>
    );
    expect(emptyMarkup).toBe('');

    useToastStore.getState().showToast({
      message: 'Saved lunch',
      tone: 'success',
      durationMs: 2000,
    });
    const activeMarkup = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <GlassToastHost />
      </ThemeProvider>
    );
    expect(activeMarkup).toContain('Saved lunch');
  });

  it('blocks duplicate GlassToastHost action callbacks and disables hit/a11y during exit fade-out', () => {
    vi.useFakeTimers();
    const actionSpy = vi.fn();

    const mounted = mountWithRoot(
      <ThemeProvider themeMode="light">
        <GlassToastHost />
      </ThemeProvider>
    );

    React.act(() => {
      useToastStore.getState().showToast({
        message: 'Added to favorites',
        tone: 'success',
        actionLabel: 'View today',
        onAction: actionSpy,
        durationMs: 2000,
      });
    });

    const initialBtn = capturedPressables[capturedPressables.length - 1];
    const staleOnPress = initialBtn.onPress;
    expect(staleOnPress).toBeDefined();
    expect(initialBtn.disabled).toBe(false);

    clearCaptures();
    React.act(() => {
      staleOnPress?.();
    });

    expect(actionSpy).toHaveBeenCalledTimes(1);
    expect(useToastStore.getState().toast).toBeNull();

    const exitingHost = capturedAnimatedViews[capturedAnimatedViews.length - 1];
    expect(exitingHost.props.pointerEvents).toBe('none');
    expect(exitingHost.props.accessibilityElementsHidden).toBe(true);
    expect(exitingHost.props.importantForAccessibility).toBe(
      'no-hide-descendants'
    );

    const exitingBtn = capturedPressables[capturedPressables.length - 1];
    expect(exitingBtn.disabled).toBe(true);
    expect(exitingBtn.accessible).toBe(false);

    React.act(() => {
      exitingBtn.onPress?.();
      staleOnPress?.();
    });
    expect(actionSpy).toHaveBeenCalledTimes(1);

    clearCaptures();
    React.act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(capturedAnimatedViews.length).toBe(0);

    mounted.unmount();
  });

  it('cancels stale GlassToastHost exit timer when a new toast arrives mid-fade', () => {
    vi.useFakeTimers();
    const actionA = vi.fn();
    const actionB = vi.fn();

    const mounted = mountWithRoot(
      <ThemeProvider themeMode="light">
        <GlassToastHost />
      </ThemeProvider>
    );

    React.act(() => {
      useToastStore.getState().showToast({
        message: 'Toast A',
        actionLabel: 'Run A',
        onAction: actionA,
        durationMs: 2000,
      });
    });

    React.act(() => {
      useToastStore.getState().dismissToast();
      vi.advanceTimersByTime(80);
    });

    clearCaptures();
    React.act(() => {
      useToastStore.getState().showToast({
        message: 'Toast B',
        actionLabel: 'Run B',
        onAction: actionB,
        durationMs: 2000,
      });
    });

    React.act(() => {
      vi.advanceTimersByTime(220);
    });

    expect(useToastStore.getState().toast?.message).toBe('Toast B');
    const hostB = capturedAnimatedViews[capturedAnimatedViews.length - 1];
    expect(hostB.props.pointerEvents).toBe('box-none');
    const btnB = capturedPressables[capturedPressables.length - 1];
    expect(btnB.disabled).toBe(false);

    React.act(() => {
      btnB.onPress?.();
    });
    expect(actionA).not.toHaveBeenCalled();
    expect(actionB).toHaveBeenCalledTimes(1);

    mounted.unmount();
  });

  it('renders two concurrent action toasts and fires each callback independently', () => {
    vi.useFakeTimers();
    const actionA = vi.fn();
    const actionB = vi.fn();

    const mounted = mountWithRoot(
      <ThemeProvider themeMode="light">
        <GlassToastHost />
      </ThemeProvider>
    );

    clearCaptures();
    React.act(() => {
      useToastStore.getState().showToast({
        key: 'meal-delete:a',
        message: 'Deleted A',
        tone: 'warning',
        actionLabel: 'Undo A',
        onAction: actionA,
        durationMs: 5000,
      });
      useToastStore.getState().showToast({
        key: 'meal-delete:b',
        message: 'Deleted B',
        tone: 'warning',
        actionLabel: 'Undo B',
        onAction: actionB,
        durationMs: 5000,
      });
    });

    const texts = capturedElements
      .filter((el) => el.name === 'Text')
      .map((el) => el.text);
    expect(texts).toContain('Deleted A');
    expect(texts).toContain('Deleted B');

    const btnA = [...capturedPressables]
      .reverse()
      .find((p) => p.onPress && capturedElements.some((el) => el.hostNode === p.hostNode && el.text === 'Undo A'));
    const btnB = [...capturedPressables]
      .reverse()
      .find((p) => p.onPress && capturedElements.some((el) => el.hostNode === p.hostNode && el.text === 'Undo B'));
    expect(btnA).toBeDefined();
    expect(btnB).toBeDefined();

    React.act(() => {
      btnB!.onPress!();
    });
    expect(actionB).toHaveBeenCalledTimes(1);
    expect(actionA).not.toHaveBeenCalled();
    expect(useToastStore.getState().toast?.message).toBe('Deleted A');

    React.act(() => {
      btnA!.onPress!();
    });
    expect(actionA).toHaveBeenCalledTimes(1);
    expect(useToastStore.getState().actionToasts).toHaveLength(0);

    mounted.unmount();
  });

  it('keeps original unscaled lineHeight on RollingNumber digit and static Text at 150% Dynamic Type', () => {
    const mounted = mountWithRoot(
      <RollingNumber
        value={-1234}
        format={(v) => v.toLocaleString('en-US')}
        style={{ fontSize: 34, lineHeight: 38 }}
      />
    );

    const ghost = capturedElements.find(
      (el) => el.name === 'Text' && el.text === '0' && typeof el.props.onLayout === 'function'
    );
    expect(ghost).toBeDefined();

    clearCaptures();
    React.act(() => {
      (
        ghost!.props.onLayout as (e: {
          nativeEvent: { layout: { height: number } };
        }) => void
      )({ nativeEvent: { layout: { height: 57 } } });
    });

    const textEls = capturedElements.filter(
      (el) => el.name === 'Text' && el.text !== '0'
    );
    const minusEl = textEls.find((el) => el.text === '-');
    const commaEl = textEls.find((el) => el.text === ',');
    const digitTexts = capturedElements.filter(
      (el) =>
        el.name === 'Text' &&
        /^[0-9]$/.test(el.text) &&
        typeof el.props.onLayout !== 'function'
    );

    expect(minusEl).toBeDefined();
    expect(commaEl).toBeDefined();
    expect(digitTexts.length).toBe(40);

    for (const el of [minusEl!, commaEl!, ...digitTexts]) {
      expect(el.flatStyle.lineHeight).toBe(38);
      expect(el.flatStyle.height).toBeUndefined();
    }

    const slotViews = capturedElements.filter(
      (el) => el.name === 'View' && el.flatStyle.height === 57
    );
    expect(slotViews.length).toBeGreaterThanOrEqual(46);

    const stripOffsets = capturedAnimatedViews.map((v) =>
      getTranslateY(v.flatStyle)
    );
    expect(stripOffsets).toEqual([-1 * 57, -2 * 57, -3 * 57, -4 * 57]);

    mounted.unmount();
  });

  it('remounts RollingNumber cleanly on CalorieRing cross-boundary jump (123 remaining -> 456 over), rolls 999 -> 1,000, and respects reducedMotion', () => {
    const mounted = mountWithRoot(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={1877} target={2000} dateKey="2026-12-30" />
      </ThemeProvider>
    );

    const ghost = capturedElements.find(
      (el) => el.name === 'Text' && el.text === '0' && typeof el.props.onLayout === 'function'
    );
    expect(ghost).toBeDefined();

    clearCaptures();
    React.act(() => {
      (
        ghost!.props.onLayout as (e: {
          nativeEvent: { layout: { height: number } };
        }) => void
      )({ nativeEvent: { layout: { height: 38 } } });
    });

    const initialDigitStrips = capturedAnimatedViews
      .filter((v) => getTranslateY(v.flatStyle) !== undefined)
      .map((v) => getTranslateY(v.flatStyle));
    expect(initialDigitStrips).toEqual([-1 * 38, -2 * 38, -3 * 38]);

    withTimingSpy.mockClear();
    clearCaptures();
    // Capture first committed render offsets during cross-boundary switch.
    mounted.update(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={2456} target={2000} dateKey="2026-12-30" />
      </ThemeProvider>
    );
    const renderWaveOffsets = capturedAnimatedViews
      .filter((v) => getTranslateY(v.flatStyle) !== undefined)
      .map((v) => getTranslateY(v.flatStyle));

    expect(renderWaveOffsets.slice(0, 3)).toEqual([
      -4 * 38,
      -5 * 38,
      -6 * 38,
    ]);
    const digitRollCalls = withTimingSpy.mock.calls.filter(
      (call) => typeof call[0] === 'number' && call[0] <= -38
    );
    expect(digitRollCalls.length).toBe(0);
    mounted.unmount();

    // 999 -> 1,000 under same instantKey rolls existing d-2/d-1/d-0 while mounting d-3 directly.
    clearCaptures();
    const commaMount = mountWithRoot(
      <RollingNumber
        value={999}
        instantKey="remaining"
        format={(v) => v.toLocaleString('en-US')}
        style={{ fontSize: 34, lineHeight: 38 }}
      />
    );
    const commaGhost = capturedElements.find(
      (el) => el.name === 'Text' && el.text === '0' && typeof el.props.onLayout === 'function'
    );
    React.act(() => {
      (
        commaGhost!.props.onLayout as (e: {
          nativeEvent: { layout: { height: number } };
        }) => void
      )({ nativeEvent: { layout: { height: 38 } } });
    });

    withTimingSpy.mockClear();
    clearCaptures();
    commaMount.update(
      <RollingNumber
        value={1000}
        instantKey="remaining"
        format={(v) => v.toLocaleString('en-US')}
        style={{ fontSize: 34, lineHeight: 38 }}
      />
    );
    // Only the 3 existing digits (9 -> 0) should animate with withTiming; leading '1' mounts directly.
    expect(withTimingSpy).toHaveBeenCalledTimes(3);
    for (const call of withTimingSpy.mock.calls) {
      expect(call[0]).toBe(-0);
    }
    const stripAfter1000 = capturedAnimatedViews
      .filter((v) => getTranslateY(v.getLiveStyle()) !== undefined)
      .map((v) => getTranslateY(v.getLiveStyle()));
    expect(stripAfter1000).toEqual([-1 * 38, -0, -0, -0]);
    const commaChar = capturedElements.find(
      (el) => el.name === 'Text' && el.text === ','
    );
    expect(commaChar?.flatStyle.lineHeight).toBe(38);
    commaMount.unmount();

    // reducedMotion skips digit strips completely.
    motionState.reducedMotion = true;
    clearCaptures();
    const reducedMount = mountWithRoot(
      <RollingNumber
        value={1842}
        format={(v) => v.toLocaleString('en-US')}
        style={{ fontSize: 34, lineHeight: 38 }}
      />
    );
    expect(capturedAnimatedViews.length).toBe(0);
    const plainText = capturedElements.find(
      (el) => el.name === 'Text' && el.text === '1,842'
    );
    expect(plainText).toBeDefined();
    reducedMount.unmount();
  });

  it('remeasures SlidingSegmentedControl options when container narrows and wraps without option resize', () => {
    const options = [
      { value: 'breakfast', label: 'Breakfast' },
      { value: 'lunch', label: 'Lunch' },
      { value: 'dinner', label: 'Dinner' },
      { value: 'snack', label: 'Snack' },
    ] as const;

    const coords: Record<
      string,
      { x: number; y: number; width: number; height: number }
    > = {
      breakfast: { x: 0, y: 0, width: 64, height: 34 },
      lunch: { x: 70, y: 0, width: 64, height: 34 },
      dinner: { x: 140, y: 0, width: 64, height: 34 },
      snack: { x: 210, y: 0, width: 64, height: 34 },
    };

    const mounted = mountWithRoot(
      <ThemeProvider themeMode="light">
        <SlidingSegmentedControl
          variant="chip"
          value="snack"
          options={options}
          onChange={vi.fn()}
        />
      </ThemeProvider>
    );

    const containerView = capturedElements.find(
      (el) => el.name === 'View' && typeof el.props.onLayout === 'function'
    );
    expect(containerView).toBeDefined();
    const optionButtons = new Map<string, (typeof capturedPressables)[number]>();
    for (const opt of options) {
      const btn = capturedPressables.find((p) => p.label === opt.label);
      expect(btn?.hostNode).toBeTruthy();
      btn!.hostNode!.measureLayout = (_rel, onSuccess) => {
        const c = coords[opt.value];
        onSuccess(c.x, c.y, c.width, c.height);
      };
      optionButtons.set(opt.value, btn!);
    }

    clearCaptures();
    React.act(() => {
      for (const opt of options) {
        optionButtons.get(opt.value)?.onLayout?.({
          nativeEvent: { layout: coords[opt.value] },
        });
      }
      (
        containerView!.props.onLayout as (e: {
          nativeEvent: { layout: { width: number; height: number } };
        }) => void
      )({ nativeEvent: { layout: { width: 320, height: 34 } } });
    });

    const runnerRow1 = capturedAnimatedViews[capturedAnimatedViews.length - 1];
    const row1Style = runnerRow1.getLiveStyle();
    expect(getTranslateX(row1Style)).toBe(210);
    expect(getTranslateY(row1Style)).toBe(0);
    expect(row1Style.width).toBe(64);
    expect(row1Style.height).toBe(34);

    // Simulate viewport narrowing: Snack wraps to row 2 with identical width/height,
    // so only container onLayout fires.
    coords.snack = { x: 0, y: 40, width: 64, height: 34 };
    withSpringSpy.mockClear();
    clearCaptures();
    React.act(() => {
      (
        containerView!.props.onLayout as (e: {
          nativeEvent: { layout: { width: number; height: number } };
        }) => void
      )({ nativeEvent: { layout: { width: 220, height: 74 } } });
    });

    const runnerRow2 = capturedAnimatedViews[capturedAnimatedViews.length - 1];
    const row2Style = runnerRow2.getLiveStyle();
    expect(getTranslateX(row2Style)).toBe(0);
    expect(getTranslateY(row2Style)).toBe(40);
    expect(row2Style.width).toBe(64);
    expect(row2Style.height).toBe(34);
    expect(withSpringSpy).not.toHaveBeenCalled();

    // Switching selection animates smoothly with spring.
    clearCaptures();
    withSpringSpy.mockClear();
    mounted.update(
      <ThemeProvider themeMode="light">
        <SlidingSegmentedControl
          variant="chip"
          value="lunch"
          options={options}
          onChange={vi.fn()}
        />
      </ThemeProvider>
    );
    expect(withSpringSpy).toHaveBeenCalled();
    const runnerLunch = capturedAnimatedViews[capturedAnimatedViews.length - 1];
    const lunchStyle = runnerLunch.getLiveStyle();
    expect(getTranslateX(lunchStyle)).toBe(70);
    expect(getTranslateY(lunchStyle)).toBe(0);

    mounted.unmount();
  });

  it('drops stale queued goal-achieved toasts on over-target, date switch, and warning+active-dismiss while replaying when still compliant', () => {
    vi.useFakeTimers();

    // (a) 1200 -> 1800 (90%, queues goalAchieved) -> 2400 (120%) -> expire both action toasts => no replay
    const mounted = mountWithRoot(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={1200} target={2000} dateKey="2026-12-30" />
        <GlassToastHost />
      </ThemeProvider>
    );

    React.act(() => {
      useToastStore.getState().showToast({
        key: 'meal-delete:1',
        message: 'Deleted 1',
        tone: 'warning',
        actionLabel: 'Undo',
        onAction: vi.fn(),
        durationMs: 5000,
      });
    });
    mounted.update(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={1800} target={2000} dateKey="2026-12-30" />
        <GlassToastHost />
      </ThemeProvider>
    );
    React.act(() => {
      vi.advanceTimersByTime(1300);
      useToastStore.getState().showToast({
        key: 'meal-delete:2',
        message: 'Deleted 2',
        tone: 'warning',
        actionLabel: 'Undo',
        onAction: vi.fn(),
        durationMs: 5000,
      });
    });
    mounted.update(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={2400} target={2000} dateKey="2026-12-30" />
        <GlassToastHost />
      </ThemeProvider>
    );

    clearCaptures();
    React.act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(useToastStore.getState().toast).toBeNull();
    expect(
      capturedElements.some(
        (el) => el.name === 'Text' && el.text === 'today.goalAchieved'
      )
    ).toBe(false);
    mounted.unmount();

    // (b) Date switch invalidates queued celebration
    const dateMount = mountWithRoot(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={1200} target={2000} dateKey="2026-12-30" />
        <GlassToastHost />
      </ThemeProvider>
    );
    React.act(() => {
      useToastStore.getState().showToast({
        key: 'meal-delete:date',
        message: 'Deleted date',
        tone: 'warning',
        actionLabel: 'Undo',
        onAction: vi.fn(),
        durationMs: 5000,
      });
    });
    dateMount.update(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={1800} target={2000} dateKey="2026-12-30" />
        <GlassToastHost />
      </ThemeProvider>
    );
    dateMount.update(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={1800} target={2000} dateKey="2026-12-29" />
        <GlassToastHost />
      </ThemeProvider>
    );
    React.act(() => {
      vi.advanceTimersByTime(5100);
    });
    expect(useToastStore.getState().toast).toBeNull();
    dateMount.unmount();

    // (c) Still compliant on same date (1200 -> 1800 -> 1900) => replays goalAchieved
    const validMount = mountWithRoot(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={1200} target={2000} dateKey="2026-12-30" />
        <GlassToastHost />
      </ThemeProvider>
    );
    React.act(() => {
      useToastStore.getState().showToast({
        key: 'meal-delete:valid',
        message: 'Deleted valid',
        tone: 'warning',
        actionLabel: 'Undo',
        onAction: vi.fn(),
        durationMs: 5000,
      });
    });
    validMount.update(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={1800} target={2000} dateKey="2026-12-30" />
        <GlassToastHost />
      </ThemeProvider>
    );
    validMount.update(
      <ThemeProvider themeMode="light">
        <CalorieRing consumed={1900} target={2000} dateKey="2026-12-30" />
        <GlassToastHost />
      </ThemeProvider>
    );
    React.act(() => {
      vi.advanceTimersByTime(5100);
    });
    expect(useToastStore.getState().toast?.message).toBe('today.goalAchieved');
    React.act(() => {
      vi.advanceTimersByTime(2700);
    });
    expect(useToastStore.getState().toast).toBeNull();
    validMount.unmount();

    // (d) Action toast -> queued goalAchieved -> transient warning -> active dismiss (by id and by key) => never replays
    for (const dismissMode of ['id', 'key'] as const) {
      const warnMount = mountWithRoot(
        <ThemeProvider themeMode="light">
          <CalorieRing consumed={1200} target={2000} dateKey="2026-12-30" />
          <GlassToastHost />
        </ThemeProvider>
      );
      React.act(() => {
        useToastStore.getState().showToast({
          key: `meal-delete:warn-${dismissMode}`,
          message: 'Deleted warn',
          tone: 'success',
          actionLabel: 'Undo',
          onAction: vi.fn(),
          durationMs: 5000,
        });
      });
      const actionId = useToastStore.getState().actionToasts[0]!.id;
      warnMount.update(
        <ThemeProvider themeMode="light">
          <CalorieRing consumed={1800} target={2000} dateKey="2026-12-30" />
          <GlassToastHost />
        </ThemeProvider>
      );
      React.act(() => {
        useToastStore.getState().showToast({
          message: 'Temporary warning',
          tone: 'warning',
          durationMs: 2600,
        });
        if (dismissMode === 'id') {
          useToastStore.getState().dismissToast(actionId);
        } else {
          useToastStore
            .getState()
            .dismissToastByKey(`meal-delete:warn-${dismissMode}`);
        }
        vi.advanceTimersByTime(3000);
      });
      expect(useToastStore.getState().toast).toBeNull();
      warnMount.unmount();
    }
  });
});
