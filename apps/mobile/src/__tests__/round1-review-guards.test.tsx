import React from 'react';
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

const { alertSpy, routerBackSpy, routerReplaceSpy, routerPushSpy } = vi.hoisted(
  () => ({
    alertSpy: vi.fn(),
    routerBackSpy: vi.fn(),
    routerReplaceSpy: vi.fn(),
    routerPushSpy: vi.fn(),
  })
);

vi.mock('expo-router', () => ({
  useRouter: () => ({
    push: routerPushSpy,
    back: routerBackSpy,
    replace: routerReplaceSpy,
  }),
  useLocalSearchParams: () => ({ id: 'deleted-meal-1' }),
  useFocusEffect: () => {},
  usePreventRemove: vi.fn(),
}));

const capturedPressables: Array<{
  role?: string;
  label?: string;
  textContent: string;
  onPress?: () => void;
}> = [];

const capturedTextInputs: Array<{
  value?: string;
  placeholder?: string;
  onChangeText?: (text: string) => void;
}> = [];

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
        disabled,
        accessibilityRole,
        accessibilityLabel,
        onPress,
      } = props;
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

      if (name === 'Pressable') {
        capturedPressables.push({
          role: accessibilityRole ? String(accessibilityRole) : undefined,
          label: accessibilityLabel ? String(accessibilityLabel) : undefined,
          textContent: extractText(resolvedChildren).trim(),
          onPress:
            typeof onPress === 'function' ? (onPress as () => void) : undefined,
        });
      }

      return React.createElement(
        tag,
        {
          'data-rn': name,
          ...(disabled ? { disabled: true } : {}),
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
    PanResponder: { create: () => ({ panHandlers: {} }) },
    AccessibilityInfo: {
      isReduceTransparencyEnabled: async () => false,
      addEventListener: () => ({ remove: () => {} }),
    },
    StyleSheet: {
      create: <T extends Record<string, unknown>>(styles: T): T => styles,
      hairlineWidth: 0.5,
      absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      flatten: (style: unknown) =>
        Array.isArray(style)
          ? Object.assign({}, ...style.filter(Boolean))
          : (style ?? {}),
    },
    Alert: { alert: alertSpy },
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
      onChangeText?: (text: string) => void;
    }) => {
      capturedTextInputs.push(props);
      return React.createElement('input', {
        'data-value': props.value ?? '',
        defaultValue: props.value,
        placeholder: props.placeholder,
      });
    },
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? React.createElement('div', { 'data-rn': 'Modal' }, children) : null,
  };
});

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'SafeAreaView' }, children),
}));

vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-rn': 'AnimatedView' }, children);
  return {
    default: { View: AnimatedView },
    Easing: {
      inOut: () => (v: number) => v,
      out: () => (v: number) => v,
      sin: (v: number) => v,
      cubic: (v: number) => v,
      quad: (v: number) => v,
    },
    Extrapolation: { CLAMP: 'clamp' },
    interpolate: (v: number) => v,
    cancelAnimation: vi.fn(),
    useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
    useReducedMotion: () => true,
    useSharedValue: <T,>(initial: T) => React.useRef({ value: initial }).current,
    withDelay: (_d: number, v: unknown) => v,
    withRepeat: (v: unknown) => v,
    withSequence: (...values: unknown[]) => values[values.length - 1],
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

vi.mock('@react-native-community/datetimepicker', () => ({
  default: () => React.createElement('div', { 'data-rn': 'DateTimePicker' }),
}));

vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn() }));
vi.mock('expo-crypto', () => {
  let counter = 0;
  return {
    randomUUID: () => {
      counter += 1;
      return `22222222-2222-4222-8222-${String(counter).padStart(12, '0')}`;
    },
  };
});
vi.mock('expo-file-system', () => ({
  Paths: { document: { uri: 'file:///docs/' }, cache: { uri: 'file:///cache/' } },
  File: class {},
  Directory: class {},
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
  Rect: () => React.createElement('rect'),
  Line: () => React.createElement('line'),
  Defs: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('defs', {}, children),
  LinearGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('linearGradient', {}, children),
  RadialGradient: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('radialGradient', {}, children),
  Stop: () => React.createElement('stop'),
  Text: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('text', {}, children),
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
  const names = [
    'AlertCircle', 'AlertTriangle', 'ArrowLeft', 'Ban', 'Calendar', 'Check',
    'ChevronDown', 'ChevronLeft', 'ChevronRight', 'ChevronUp', 'Clock',
    'ExternalLink', 'Heart', 'Minus', 'Pencil', 'Plus', 'RefreshCw',
    'RotateCcw', 'ShieldAlert', 'ShieldCheck', 'Sparkles', 'Trash2',
    'WifiOff', 'X',
  ];
  return Object.fromEntries(names.map((n) => [n, icon(n)]));
});
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: vi.fn() },
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'zh-TW' },
  }),
}));
vi.mock('../services/image-service', () => ({
  cleanupTempImage: vi.fn(async () => {}),
  resolveThumbnailUri: (uri: string | null) => uri,
  saveMealThumbnail: vi.fn(async () => null),
  checkThumbnailExists: vi.fn(async () => false),
  deleteThumbnail: vi.fn(async () => {}),
  readThumbnailBase64: vi.fn(async () => null),
}));

import { MealDetailScreenContent } from '../app/meal/[id]';
import ReviewScreen from '../app/review';
import { runMigrations } from '../db/migrations';
import en from '../i18n/en.json';
import zhTw from '../i18n/zh-TW.json';
import {
  createMeal,
  getAllMealsWithItems,
  getMealById,
  softDeleteMeal,
} from '../db/repositories/mealsRepo';
import { buildManualFallbackDraft } from '../services/capture-manual';
import { dateToDateKey } from '../services/meal-datetime-picker';
import { useAppStore } from '../store/useAppStore';
import { useReviewDraftStore } from '../store/useReviewDraftStore';
import { useToastStore } from '../store/useToastStore';
import { ThemeProvider } from '../theme/ThemeProvider';
import { createInMemoryTestDb, type TestDbHandle } from './sqlite-test-adapter';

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
  if (node.nodeType === 3) return node.nodeValue ?? node.textContent;
  if (node.nodeType !== 1) return '';
  const valAttr = node.attributes['data-value']
    ? ` data-value="${node.attributes['data-value']}"`
    : '';
  if (node.childNodes.length === 0 && node.textContent) {
    return `<${node.tagName.toLowerCase()}${valAttr}>${node.textContent}</${node.tagName.toLowerCase()}>`;
  }
  return `<${node.tagName.toLowerCase()}${valAttr}>${node.childNodes.map(serializeNode).join('')}</${node.tagName.toLowerCase()}>`;
}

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
  targetCalories: 2000,
  targetProteinG: 140,
  targetCarbsG: 220,
  targetFatG: 65,
  isManualOverride: false,
  unitSystem: 'metric',
  locale: 'zh-TW',
  themeMode: 'light',
  onboardingCompleted: true,
  updatedAt: '2026-12-30T00:00:00.000Z',
};

describe('Round-1 review guards: deleted-meal draft preservation & future-meal save block', () => {
  let handle: TestDbHandle;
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

  beforeEach(async () => {
    alertSpy.mockReset();
    routerBackSpy.mockReset();
    routerReplaceSpy.mockReset();
    routerPushSpy.mockReset();
    capturedPressables.length = 0;
    capturedTextInputs.length = 0;
    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
    useReviewDraftStore.getState().clearDraft();
    useToastStore.getState().dismissToast();
    useAppStore.setState({
      db: handle.client,
      profile: TEST_PROFILE,
      deviceId: 'device-round1',
      selectedDateKey: dateToDateKey(new Date()),
      dataVersion: 0,
      isInitialized: true,
    });
  });

  afterEach(() => {
    handle.close();
    useToastStore.getState().dismissToast();
    useReviewDraftStore.getState().clearDraft();
  });

  async function mount(element: React.ReactElement) {
    const container = doc.createElement('div');
    const root = createRootFn(container);
    await React.act(async () => {
      root.render(element);
      await Promise.resolve();
      await Promise.resolve();
    });
    return {
      container,
      async flush() {
        await React.act(async () => {
          await Promise.resolve();
          await Promise.resolve();
          await new Promise((r) => setTimeout(r, 0));
        });
      },
      unmount() {
        React.act(() => {
          root.unmount();
        });
      },
    };
  }

  it('preserves edits when original meal is soft-deleted, warns instead of reporting success, and lets user save as a new meal', async () => {
    const now = new Date();
    const pastIso = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    const pastDateKey = dateToDateKey(new Date(now.getTime() - 60 * 60 * 1000));

    await createMeal(handle.client, {
      id: 'deleted-meal-1',
      dateKey: pastDateKey,
      eatenAt: pastIso,
      mealType: 'lunch',
      sourceType: 'manual',
      title: '原本雞腿飯',
      userNote: null,
      photoLocalUri: null,
      aiConfidence: null,
      isFavorite: false,
      items: [
        {
          name: '雞腿飯',
          portionLabel: '1 份',
          estimatedGrams: 350,
          quantityMultiplier: 1,
          baseCalories: 500,
          baseProteinG: 30,
          baseCarbsG: 60,
          baseFatG: 15,
          sortOrder: 0,
        },
      ],
    });
    const loaded = await getMealById(handle.client, 'deleted-meal-1');
    expect(loaded).not.toBeNull();

    const mounted = await mount(
      <ThemeProvider themeMode="light">
        <MealDetailScreenContent initialMeal={loaded} />
      </ThemeProvider>
    );
    try {
      await mounted.flush();

      // Inline title editor is directly rendered (no tap-to-reveal pencil needed)
      const titleInput = capturedTextInputs.find((i) => i.value === '原本雞腿飯');
      expect(titleInput?.onChangeText).toBeDefined();
      await React.act(async () => {
        titleInput!.onChangeText!('修改後雞腿飯');
      });

      // Simulate Undo removing the original meal in SQLite before Save Changes
      expect(await softDeleteMeal(handle.client, 'deleted-meal-1')).toBe(true);

      const saveBtn = capturedPressables.find((p) =>
        p.textContent.includes('mealDetail.saveChanges')
      );
      expect(saveBtn?.onPress).toBeDefined();
      await React.act(async () => {
        saveBtn!.onPress!();
        await Promise.resolve();
        await Promise.resolve();
      });

      // Must NOT report saved or navigate away
      expect(routerBackSpy).not.toHaveBeenCalled();
      expect(useToastStore.getState().toast?.message).not.toBe('review.savedToast');
      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(alertSpy.mock.calls[0]?.[0]).toBe('mealDetail.originalRemovedTitle');
      expect(alertSpy.mock.calls[0]?.[1]).toBe('mealDetail.originalRemovedBody');

      const html = serializeNode(mounted.container);
      expect(html).toContain('mealDetail.originalRemovedFooterHint');
      expect(html).toContain('mealDetail.saveAsNewMeal');
      expect(html).toContain('mealDetail.discardConfirm');
      expect(html).toContain('修改後雞腿飯');

      // User chooses "Save as New Meal" from the Alert -> new row persisted with edited title
      const buttons = alertSpy.mock.calls[0]?.[2] as Array<{
        text: string;
        onPress?: () => void;
      }>;
      const saveAsNewAction = buttons.find(
        (b) => b.text === 'mealDetail.saveAsNewMeal'
      );
      expect(saveAsNewAction?.onPress).toBeTypeOf('function');

      await React.act(async () => {
        saveAsNewAction!.onPress!();
        await new Promise((r) => setTimeout(r, 10));
      });

      const allMeals = await getAllMealsWithItems(handle.client);
      expect(allMeals).toHaveLength(1);
      expect(allMeals[0]?.id).not.toBe('deleted-meal-1');
      expect(allMeals[0]?.title).toBe('修改後雞腿飯');
      expect(useToastStore.getState().toast?.message).toBe(
        'mealDetail.savedAsNewToast'
      );
      expect(routerBackSpy).toHaveBeenCalledTimes(1);
    } finally {
      mounted.unmount();
    }
  });

  it('blocks saving a future meal date/time in ReviewScreen and MealDetailScreen without writing to SQLite', async () => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const tomorrowKey = dateToDateKey(tomorrow);

    // 1) ReviewScreen blocks tomorrow
    useReviewDraftStore.getState().setDraft({
      mealTitle: '未來午餐',
      mealType: 'lunch',
      dateKey: tomorrowKey,
      eatenAt: tomorrow.toISOString(),
      sourceType: 'manual',
      aiConfidence: null,
      userNote: '備註保留',
      tempPhotoUri: null,
      aiImageBase64: null,
      aiImageMimeType: null,
      items: [
        {
          name: '沙律',
          portionLabel: '1 份',
          estimatedGrams: 200,
          quantityMultiplier: 1,
          baseCalories: 250,
          baseProteinG: 12,
          baseCarbsG: 20,
          baseFatG: 10,
          sortOrder: 0,
        },
      ],
    });

    const reviewMounted = await mount(
      <ThemeProvider themeMode="light">
        <ReviewScreen />
      </ThemeProvider>
    );
    try {
      await reviewMounted.flush();
      const reviewSaveBtn = capturedPressables.find((p) =>
        p.textContent.includes('review.saveMeal')
      );
      expect(reviewSaveBtn?.onPress).toBeDefined();
      await React.act(async () => {
        reviewSaveBtn!.onPress!();
        await Promise.resolve();
      });

      expect(serializeNode(reviewMounted.container)).toContain(
        'review.futureDateTimeError'
      );
      expect(routerReplaceSpy).not.toHaveBeenCalled();
      expect(await getAllMealsWithItems(handle.client)).toHaveLength(0);
    } finally {
      reviewMounted.unmount();
    }

    // 2) MealDetailScreen blocks future dateKey
    const pastDate = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await createMeal(handle.client, {
      id: 'deleted-meal-1',
      dateKey: dateToDateKey(pastDate),
      eatenAt: pastDate.toISOString(),
      mealType: 'lunch',
      sourceType: 'manual',
      title: '原本午餐',
      userNote: null,
      photoLocalUri: null,
      aiConfidence: null,
      isFavorite: false,
      items: [
        {
          name: '原本午餐',
          portionLabel: '1 份',
          estimatedGrams: 300,
          quantityMultiplier: 1,
          baseCalories: 400,
          baseProteinG: 20,
          baseCarbsG: 50,
          baseFatG: 12,
          sortOrder: 0,
        },
      ],
    });
    const existing = await getMealById(handle.client, 'deleted-meal-1');
    expect(existing).not.toBeNull();

    // Update the in-memory row to tomorrow so load effect hydrates a future date
    await handle.client.runAsync(
      'UPDATE meals SET date_key = ?, eaten_at = ? WHERE id = ?;',
      [tomorrowKey, tomorrow.toISOString(), 'deleted-meal-1']
    );
    capturedPressables.length = 0;
    capturedTextInputs.length = 0;
    const futureMounted = await mount(
      <ThemeProvider themeMode="light">
        <MealDetailScreenContent initialMeal={existing} />
      </ThemeProvider>
    );
    try {
      await futureMounted.flush();
      const futureTitleInput = capturedTextInputs.find(
        (i) => i.value === '原本午餐'
      );
      expect(futureTitleInput?.onChangeText).toBeDefined();
      await React.act(async () => {
        futureTitleInput!.onChangeText!('未來餐不可儲存');
      });
      const detailSaveBtn = capturedPressables.find((p) =>
        p.textContent.includes('mealDetail.saveChanges')
      );
      await React.act(async () => {
        detailSaveBtn!.onPress!();
        await Promise.resolve();
      });
      expect(serializeNode(futureMounted.container)).toContain(
        'review.futureDateTimeError'
      );
      expect(routerBackSpy).not.toHaveBeenCalled();
      expect((await getMealById(handle.client, 'deleted-meal-1'))?.title).toBe(
        '原本午餐'
      );
    } finally {
      futureMounted.unmount();
    }
  });

  it('shows clean deleted-meal footer copy when unedited and navigates back without Alert', async () => {
    const now = new Date();
    const pastIso = new Date(now.getTime() - 45 * 60 * 1000).toISOString();
    const pastDateKey = dateToDateKey(new Date(now.getTime() - 45 * 60 * 1000));

    await createMeal(handle.client, {
      id: 'deleted-meal-1',
      dateKey: pastDateKey,
      eatenAt: pastIso,
      mealType: 'lunch',
      sourceType: 'manual',
      title: '未修改雞腿飯',
      userNote: null,
      photoLocalUri: null,
      aiConfidence: null,
      isFavorite: false,
      items: [
        {
          name: '雞腿飯',
          portionLabel: '1 份',
          estimatedGrams: 350,
          quantityMultiplier: 1,
          baseCalories: 500,
          baseProteinG: 30,
          baseCarbsG: 60,
          baseFatG: 15,
          sortOrder: 0,
        },
      ],
    });
    const loaded = await getMealById(handle.client, 'deleted-meal-1');
    expect(loaded).not.toBeNull();

    const mounted = await mount(
      <ThemeProvider themeMode="light">
        <MealDetailScreenContent initialMeal={loaded} />
      </ThemeProvider>
    );
    try {
      await mounted.flush();
      expect(await softDeleteMeal(handle.client, 'deleted-meal-1')).toBe(true);
      await React.act(async () => {
        useAppStore.getState().bumpDataVersion();
        await Promise.resolve();
        await Promise.resolve();
      });
      await mounted.flush();

      const html = serializeNode(mounted.container);
      expect(html).toContain('mealDetail.originalRemovedCleanFooterHint');
      expect(html).toContain('mealDetail.saveAsNewMeal');
      expect(html).toContain('common.back');
      expect(html).not.toContain('mealDetail.originalRemovedFooterHint');
      expect(html).not.toContain('mealDetail.discardConfirm');

      const backBtn = capturedPressables.find(
        (p) => p.textContent === 'common.back'
      );
      expect(backBtn?.onPress).toBeDefined();
      await React.act(async () => {
        backBtn!.onPress!();
      });
      expect(routerBackSpy).toHaveBeenCalledTimes(1);
      expect(alertSpy).not.toHaveBeenCalled();
    } finally {
      mounted.unmount();
    }

    // Bilingual copy alignment checks
    expect(zhTw.mealDetail.originalRemovedCleanFooterHint).toContain(
      zhTw.mealDetail.saveAsNewMeal
    );
    expect(zhTw.mealDetail.originalRemovedCleanFooterHint).toContain(
      zhTw.common.back
    );
    expect(zhTw.mealDetail.originalRemovedCleanFooterHint).not.toContain(
      '你的修改'
    );
    expect(zhTw.mealDetail.originalRemovedCleanFooterHint).not.toContain(
      '放棄變更'
    );

    expect(en.mealDetail.originalRemovedCleanFooterHint).toMatch(/new meal/i);
    expect(en.mealDetail.originalRemovedCleanFooterHint).toMatch(/back/i);
    expect(en.mealDetail.originalRemovedCleanFooterHint).not.toMatch(
      /your edits|discard/i
    );

    expect(zhTw.mealDetail.originalRemovedFooterHint).not.toBe(
      zhTw.mealDetail.originalRemovedCleanFooterHint
    );
    expect(zhTw.mealDetail.originalRemovedFooterHint).not.toBe(
      zhTw.mealDetail.originalRemovedBody
    );
    expect(en.mealDetail.originalRemovedFooterHint).not.toBe(
      en.mealDetail.originalRemovedCleanFooterHint
    );
    expect(en.mealDetail.originalRemovedFooterHint).not.toBe(
      en.mealDetail.originalRemovedBody
    );
  });

  it('buildManualFallbackDraft clamps future selectedDateKey back to today', () => {
    const now = new Date(2026, 11, 31, 7, 11, 0, 0);
    const draft = buildManualFallbackDraft({
      mode: 'text',
      photoNote: '',
      textInput: '測試',
      selectedDateKey: '2027-01-01',
      locale: 'zh-TW',
      now,
    });
    expect(draft.dateKey).toBe('2026-12-31');
    expect(Date.parse(draft.eatenAt)).toBeLessThanOrEqual(now.getTime());
  });
});
