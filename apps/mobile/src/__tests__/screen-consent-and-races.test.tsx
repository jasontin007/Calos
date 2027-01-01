import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CURRENT_AI_DISCLOSURE_VERSION,
  PUBLIC_PRIVACY_POLICY_URL,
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
const routerPushSpy = vi.fn();
const routerBackSpy = vi.fn();
const routerReplaceSpy = vi.fn();
const focusCallbacks: Array<() => void | (() => void)> = [];
const focusCleanups: Array<() => void> = [];

function runCapturedFocusEffects() {
  while (focusCallbacks.length > 0) {
    const cb = focusCallbacks.shift()!;
    const cleanup = cb();
    if (typeof cleanup === 'function') {
      focusCleanups.push(cleanup);
    }
  }
}

vi.mock('expo-router', () => ({
  useRouter: () => ({
    push: routerPushSpy,
    back: routerBackSpy,
    replace: routerReplaceSpy,
  }),
  useLocalSearchParams: () => ({ id: 'meal-detail-test-1' }),
  useFocusEffect: (cb: () => void | (() => void)) => {
    focusCallbacks.push(cb);
  },
  usePreventRemove: vi.fn(),
}));

const capturedModalProps: Array<{
  visible: boolean;
  providerName: string | null;
  isVerifiedConfig: boolean;
  isSubmitting?: boolean;
  onAgree: () => void | Promise<void>;
  onManual: () => void;
  onDismiss?: () => void;
}> = [];

const capturedPressables: Array<{
  role?: string;
  label?: string;
  textContent: string;
  disabled?: boolean;
  onPress?: () => void;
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
          disabled: Boolean(disabled),
          onPress: typeof onPress === 'function' ? (onPress as () => void) : undefined,
        });
      }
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
    AccessibilityInfo: {
      isReduceTransparencyEnabled: vi.fn(async () => false),
      addEventListener: vi.fn(() => ({ remove: vi.fn() })),
    },
    PanResponder: {
      create: () => ({ panHandlers: {} }),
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
    Linking: { openURL: linkingOpenUrlSpy },
    useColorScheme: () => 'light',
    View: createPrimitive('div', 'View'),
    Text: createPrimitive('span', 'Text'),
    Pressable: createPrimitive('button', 'Pressable'),
    ScrollView: createPrimitive('div', 'ScrollView'),
    KeyboardAvoidingView: createPrimitive('div', 'KeyboardAvoidingView'),
    Image: createPrimitive('img', 'Image'),
    ActivityIndicator: createPrimitive('div', 'ActivityIndicator'),
    Switch: createPrimitive('input', 'Switch'),
    TextInput: ({ value, placeholder }: { value?: string; placeholder?: string }) =>
      React.createElement('input', { defaultValue: value, placeholder }),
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

vi.mock('expo-camera', () => ({
  CameraView: () => React.createElement('div', { 'data-expo': 'CameraView' }),
  useCameraPermissions: () => [{ granted: false }, vi.fn()],
}));

vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: vi.fn(),
  requestMediaLibraryPermissionsAsync: vi.fn(),
}));

vi.mock('@react-native-community/datetimepicker', () => ({
  default: () => React.createElement('div', { 'data-rn': 'DateTimePicker' }),
}));

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: vi.fn(),
}));

vi.mock('expo-crypto', () => {
  let counter = 0;
  return {
    randomUUID: () => {
      counter += 1;
      const tail = String(counter).padStart(12, '0');
      return `11111111-1111-4111-8111-${tail}`;
    },
  };
});

vi.mock('expo-file-system', () => ({
  Paths: { document: { uri: 'file:///docs/' }, cache: { uri: 'file:///cache/' } },
  File: class {},
  Directory: class {},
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
    'AlertCircle', 'AlertTriangle', 'ArrowLeft', 'Ban', 'Bell', 'Calendar',
    'Camera', 'CameraOff', 'Check', 'ChevronDown', 'ChevronLeft', 'ChevronRight',
    'ChevronUp', 'Clock', 'Database', 'ExternalLink', 'Globe', 'Heart', 'Image', 'Info', 'Minus',
    'Pencil', 'PenLine', 'PieChart', 'Plus', 'RefreshCw', 'RotateCcw', 'Ruler',
    'Scale', 'ShieldAlert', 'ShieldCheck', 'Sparkles', 'Target', 'Trash2',
    'WifiOff', 'Wrench', 'X', 'Zap', 'ZapOff',
  ];
  return Object.fromEntries(names.map((n) => [n, icon(n)]));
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

vi.mock('../services/image-service', () => ({
  cleanupTempImage: vi.fn(async () => {}),
  prepareAiUploadImage: vi.fn(async () => ({
    tempUri: 'file:///tmp/photo.jpg',
    base64: 'AAA',
    mimeType: 'image/jpeg' as const,
  })),
  resolveThumbnailUri: (uri: string | null) => uri,
  saveMealThumbnail: vi.fn(async () => null),
  checkThumbnailExists: vi.fn(async () => true),
  deleteThumbnail: vi.fn(async () => {}),
  readThumbnailBase64: vi.fn(async () => 'SAVED_PHOTO_BASE64'),
}));

vi.mock('../services/backup-service', () => ({
  exportJsonBackup: vi.fn(async () => ({ exportedAt: new Date().toISOString() })),
  exportMealsCsv: vi.fn(async () => {}),
  pickAndRestoreJsonBackup: vi.fn(async () => ({ canceled: true, reminderSettings: [] })),
}));

vi.mock('../services/notifications', () => ({
  cancelMealReminder: vi.fn(async () => {}),
  requestNotificationPermissions: vi.fn(async () => true),
  rescheduleAllEnabledReminders: vi.fn(async () => []),
  scheduleMealReminder: vi.fn(async () => 'notif-1'),
}));

vi.mock('../components/AiConsentModal', async () => {
  const actual = await vi.importActual<typeof import('../components/AiConsentModal')>(
    '../components/AiConsentModal'
  );
  return {
    AiConsentModal: (props: Parameters<typeof actual.AiConsentModal>[0]) => {
      capturedModalProps.push(props);
      return React.createElement(actual.AiConsentModal, props);
    },
  };
});

import { DatabaseSync } from 'node:sqlite';
import { openDatabaseAsync } from 'expo-sqlite';
import CaptureScreen from '../app/capture';
import { MealDetailScreenContent } from '../app/meal/[id]';
import ReviewScreen from '../app/review';
import SettingsScreen from '../app/(tabs)/settings';
import { openExpoDb, type DbClient, type SqlBindValue } from '../db/client';
import { runMigrations } from '../db/migrations';
import {
  createMeal,
  getMealById,
  getMealsByDate,
} from '../db/repositories/mealsRepo';
import {
  AI_CONSENT_META_KEY,
  AI_CONSENT_PENDING_META_KEY,
  loadAiConsent,
  parseAiConsentRecord,
  resolveAiPrivacyConfig,
} from '../services/ai-consent';
import { getAppMeta } from '../db/repositories/profileRepo';
import { InFlightRequestGuard } from '../services/capture-manual';
import {
  checkThumbnailExists,
  readThumbnailBase64,
} from '../services/image-service';
import { useAppStore } from '../store/useAppStore';
import { useReviewDraftStore } from '../store/useReviewDraftStore';
import { useToastStore } from '../store/useToastStore';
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

const VERIFIED_CONFIG_A = resolveAiPrivacyConfig({
  EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: BACKEND_A,
  EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
  EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
  EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
});

function createDelayedConsentWriteDb(base: DbClient) {
  let writeCount = 0;
  let commitWriteCount = 0;
  const pendingGrants: Array<() => void> = [];
  let holdGrantCount = 0;
  let readOnlyAfterNextPrepare = false;
  let forceReadOnly = false;
  let onAfterPrepareHook: (() => void) | null = null;

  const assertWritable = () => {
    if (forceReadOnly) {
      throw new Error('SQLITE_READONLY: attempt to write a readonly database');
    }
  };

  const wrapped: DbClient = {
    execAsync: (sql) => base.execAsync(sql),
    getAllAsync: (sql, params) => base.getAllAsync(sql, params),
    getFirstAsync: (sql, params) => base.getFirstAsync(sql, params),
    withTransactionAsync: (task) => base.withTransactionAsync(task),
    withTransactionSync: (task) => base.withTransactionSync(task),
    runSync: (sql, params) => {
      assertWritable();
      if (
        sql.includes('app_meta') &&
        Array.isArray(params) &&
        params[0] === AI_CONSENT_META_KEY &&
        String(params[1]).includes('"granted":true')
      ) {
        commitWriteCount += 1;
      }
      return base.runSync(sql, params);
    },
    runAsync: async (sql, params) => {
      const isConsentPrepare =
        sql.includes('app_meta') &&
        Array.isArray(params) &&
        params[0] === AI_CONSENT_PENDING_META_KEY;

      if (holdGrantCount > 0 && isConsentPrepare) {
        holdGrantCount -= 1;
        writeCount += 1;
        await new Promise<void>((resolve) => {
          pendingGrants.push(resolve);
        });
      }

      assertWritable();
      const result = await base.runAsync(sql, params);

      if (isConsentPrepare) {
        if (readOnlyAfterNextPrepare) {
          readOnlyAfterNextPrepare = false;
          forceReadOnly = true;
        }
        if (onAfterPrepareHook) {
          const hook = onAfterPrepareHook;
          onAfterPrepareHook = null;
          hook();
        }
      }

      return result;
    },
  };

  return {
    client: wrapped,
    holdNextGrant: (count = 1) => {
      holdGrantCount += count;
    },
    releaseGrant: () => {
      const next = pendingGrants.shift();
      next?.();
    },
    releaseAllGrants: () => {
      while (pendingGrants.length > 0) {
        pendingGrants.shift()?.();
      }
    },
    setReadOnly: (readonly: boolean) => {
      forceReadOnly = readonly;
    },
    flipReadOnlyAfterNextPrepare: () => {
      readOnlyAfterNextPrepare = true;
    },
    onAfterNextPrepare: (hook: () => void) => {
      onAfterPrepareHook = hook;
    },
    getGrantWriteCount: () => writeCount,
    getConsentCommitWriteCount: () => commitWriteCount,
  };
}

describe('Real screen component handlers: consent write races, double-tap, URL switch, global quota persistence, refine photo disclosure & single save', () => {
  let handle: TestDbHandle;

  async function renderAndOpenRefineDrawer(element: React.ReactElement): Promise<{
    closedHtml: string;
    openHtml: string;
  }> {
    class LocalNodeStub {
      nodeType: number;
      tagName: string;
      nodeName: string;
      childNodes: LocalNodeStub[] = [];
      parentNode: LocalNodeStub | null = null;
      style: Record<string, unknown> = {};
      attributes: Record<string, string> = {};
      ownerDocument: LocalNodeStub | null = null;
      nodeValue?: string;
      textContent = '';
      defaultView?: typeof globalThis;
      documentElement?: LocalNodeStub;
      body?: LocalNodeStub;
      createElement?: (tag: string) => LocalNodeStub;
      createElementNS?: (_ns: string, tag: string) => LocalNodeStub;
      createTextNode?: (txt: string) => LocalNodeStub;
      createComment?: (txt: string) => LocalNodeStub;
      constructor(nodeType: number, tagName: string) {
        this.nodeType = nodeType;
        this.tagName = tagName;
        this.nodeName = tagName;
      }
      get firstChild() { return this.childNodes[0] ?? null; }
      get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null; }
      get nextSibling(): LocalNodeStub | null {
        if (!this.parentNode) return null;
        const i = this.parentNode.childNodes.indexOf(this);
        return this.parentNode.childNodes[i + 1] ?? null;
      }
      appendChild(c: LocalNodeStub) {
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = this;
        this.childNodes.push(c);
        return c;
      }
      insertBefore(c: LocalNodeStub, ref: LocalNodeStub | null) {
        if (!ref) return this.appendChild(c);
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = this;
        const i = this.childNodes.indexOf(ref);
        if (i >= 0) this.childNodes.splice(i, 0, c);
        else this.childNodes.push(c);
        return c;
      }
      removeChild(c: LocalNodeStub) {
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
    class LocalIFrameStub extends LocalNodeStub {}
    const serialize = (n: LocalNodeStub): string => {
      if (n.nodeType === 3) return n.nodeValue ?? n.textContent;
      if (n.nodeType !== 1) return '';
      const inner =
        n.childNodes.length > 0
          ? n.childNodes.map(serialize).join('')
          : n.textContent;
      return `<${n.tagName.toLowerCase()}>${inner}</${n.tagName.toLowerCase()}>`;
    };
    const keys = ['window', 'document', 'Node', 'Element', 'HTMLElement', 'HTMLIFrameElement', 'IS_REACT_ACT_ENVIRONMENT'];
    const g = globalThis as Record<string, unknown>;
    const saved = Object.fromEntries(keys.map((k) => [k, g[k]]));
    const doc = new LocalNodeStub(9, '#document');
    doc.ownerDocument = doc;
    doc.defaultView = globalThis;
    doc.documentElement = new LocalNodeStub(1, 'HTML');
    doc.body = new LocalNodeStub(1, 'BODY');
    doc.createElement = (tag: string) => {
      const n = new LocalNodeStub(1, tag.toUpperCase());
      n.ownerDocument = doc;
      return n;
    };
    doc.createElementNS = (_ns: string, tag: string) => doc.createElement!(tag);
    doc.createTextNode = (txt: string) => {
      const n = new LocalNodeStub(3, '#text');
      n.nodeValue = String(txt);
      n.textContent = String(txt);
      n.ownerDocument = doc;
      return n;
    };
    doc.createComment = (txt: string) => {
      const n = new LocalNodeStub(8, '#comment');
      n.nodeValue = String(txt);
      n.ownerDocument = doc;
      return n;
    };
    g.window = globalThis;
    g.document = doc;
    g.Node = LocalNodeStub;
    g.Element = LocalNodeStub;
    g.HTMLElement = LocalNodeStub;
    g.HTMLIFrameElement = LocalIFrameStub;
    g.IS_REACT_ACT_ENVIRONMENT = true;
    const { createRoot } = await import('react-dom/client');
    const container = doc.createElement('div');
    const root = createRoot(container);
    try {
      capturedPressables.length = 0;
      await React.act(async () => {
        root.render(element);
        await new Promise((r) => setImmediate(r));
      });
      const closedHtml = serialize(container);
      const refineBtn = [...capturedPressables]
        .reverse()
        .find((p) => p.label === 'review.refineBtn');
      expect(refineBtn?.onPress).toBeTypeOf('function');
      await React.act(async () => {
        refineBtn!.onPress!();
        await new Promise((r) => setImmediate(r));
      });
      const openHtml = serialize(container);
      return { closedHtml, openHtml };
    } finally {
      await React.act(async () => {
        root.unmount();
        await new Promise((r) => setImmediate(r));
      });
      for (const k of keys) {
        if (saved[k] === undefined) delete g[k];
        else g[k] = saved[k];
      }
    }
  }

  beforeEach(async () => {
    capturedModalProps.length = 0;
    capturedPressables.length = 0;
    focusCallbacks.length = 0;
    focusCleanups.length = 0;
    routerPushSpy.mockReset();
    routerBackSpy.mockReset();
    routerReplaceSpy.mockReset();
    alertSpy.mockReset();
    linkingOpenUrlSpy.mockReset();
    linkingOpenUrlSpy.mockResolvedValue(undefined);

    handle = createInMemoryTestDb();
    await runMigrations(handle.client);
    useReviewDraftStore.getState().clearDraft();
    useToastStore.getState().dismissToast();
  });

  afterEach(() => {
    handle.close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('CaptureScreen real handlers: delayed consent write + double-tap + switch-to-manual cancels pending AI with zero fetch and navigates once', async () => {
    const delayed = createDelayedConsentWriteDb(handle.client);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    useAppStore.getState().initialize({
      db: delayed.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: null,
    });

    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CaptureScreen />
      </ThemeProvider>
    );

    const modal = capturedModalProps[capturedModalProps.length - 1]!;
    expect(modal).toBeDefined();
    expect(modal.isVerifiedConfig).toBe(true);

    // Hold the SQLite consent grant write, then double-tap Agree
    delayed.holdNextGrant();
    const firstAgree = Promise.resolve(modal.onAgree());
    const secondAgree = Promise.resolve(modal.onAgree());
    expect(delayed.getGrantWriteCount()).toBe(1);

    // Before the DB write completes, user switches to manual (and taps twice)
    modal.onManual();
    modal.onManual();
    expect(routerPushSpy).toHaveBeenCalledTimes(1);
    expect(routerPushSpy).toHaveBeenCalledWith('/review');
    expect(useReviewDraftStore.getState().sourceType).toBe('manual');

    // Now the delayed consent DB write resolves -> MUST NOT fire any AI fetch
    // AND must keep both memory and SQLite unconsented (no late consent leak).
    delayed.releaseGrant();
    await Promise.all([firstAgree, secondAgree]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(routerPushSpy).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect(useAppStore.getState().aiConsent).toBeNull();
    expect(await loadAiConsent(handle.client)).toBeNull();
    expect(await getAppMeta(handle.client, AI_CONSENT_META_KEY)).toBeNull();

    // Opening Settings right after late write completes -> zero /quota fetch, zero device ID sent
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 15));
    expect(fetchSpy).not.toHaveBeenCalled();

    // Simulated cold restart reading SQLite from scratch -> still unconsented, Settings sends zero requests
    const reloadedConsent = await loadAiConsent(handle.client);
    expect(reloadedConsent).toBeNull();
    useAppStore.getState().initialize({
      db: handle.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: reloadedConsent,
    });
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 15));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('CaptureScreen, ReviewScreen, and MealDetailScreen: dismissing or leaving during delayed first-consent write invalidates authorization across memory, SQLite, Settings, and restart', async () => {
    const delayed = createDelayedConsentWriteDb(handle.client);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const resetUnconsented = () => {
      useAppStore.getState().initialize({
        db: delayed.client,
        profile: TEST_PROFILE,
        deviceId: '11111111-1111-4111-8111-111111111111',
        apiBaseUrlOverride: BACKEND_A,
        aiPrivacyConfig: VERIFIED_CONFIG_A,
        aiConsent: null,
      });
    };

    const assertStillUnconsentedEverywhere = async () => {
      expect(useAppStore.getState().hasValidAiConsent).toBe(false);
      expect(useAppStore.getState().aiConsent).toBeNull();
      expect(await loadAiConsent(handle.client)).toBeNull();
      expect(await getAppMeta(handle.client, AI_CONSENT_META_KEY)).toBeNull();

      // Open Settings immediately -> zero /quota or device-ID transmission
      renderToStaticMarkup(
        <ThemeProvider themeMode="light">
          <SettingsScreen />
        </ThemeProvider>
      );
      runCapturedFocusEffects();
      await new Promise((r) => setTimeout(r, 15));
      expect(fetchSpy).not.toHaveBeenCalled();

      // Simulated cold restart re-reading SQLite -> still unconsented, Settings sends zero requests
      const reloaded = await loadAiConsent(handle.client);
      expect(reloaded).toBeNull();
      useAppStore.getState().initialize({
        db: handle.client,
        profile: TEST_PROFILE,
        deviceId: '11111111-1111-4111-8111-111111111111',
        apiBaseUrlOverride: BACKEND_A,
        aiPrivacyConfig: VERIFIED_CONFIG_A,
        aiConsent: reloaded,
      });
      expect(useAppStore.getState().hasValidAiConsent).toBe(false);
      renderToStaticMarkup(
        <ThemeProvider themeMode="light">
          <SettingsScreen />
        </ThemeProvider>
      );
      runCapturedFocusEffects();
      await new Promise((r) => setTimeout(r, 15));
      expect(fetchSpy).not.toHaveBeenCalled();
    };

    // 1) CaptureScreen: dismiss modal during delayed write
    resetUnconsented();
    capturedModalProps.length = 0;
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CaptureScreen />
      </ThemeProvider>
    );
    expect(capturedModalProps).toHaveLength(1);
    const captureModal = capturedModalProps[0]!;
    delayed.holdNextGrant();
    const captureAgree = Promise.resolve(captureModal.onAgree());
    captureModal.onDismiss?.();
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    delayed.releaseGrant();
    await captureAgree;
    await assertStillUnconsentedEverywhere();

    // 2) ReviewScreen: cancel/manual and leave page during delayed write
    useReviewDraftStore.getState().setDraft({
      mealTitle: '叉燒飯',
      mealType: 'lunch',
      dateKey: '2026-12-28',
      eatenAt: new Date(2026, 11, 28, 12, 30, 0).toISOString(),
      sourceType: 'manual',
      aiConfidence: null,
      userNote: '少飯',
      tempPhotoUri: null,
      aiImageBase64: null,
      aiImageMimeType: null,
      items: [
        {
          name: '叉燒飯',
          portionLabel: '1 碟',
          estimatedGrams: 350,
          quantityMultiplier: 1,
          baseCalories: 620,
          baseProteinG: 28,
          baseCarbsG: 75,
          baseFatG: 20,
          sortOrder: 0,
        },
      ],
    });
    resetUnconsented();
    capturedModalProps.length = 0;
    focusCallbacks.length = 0;
    focusCleanups.length = 0;
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <ReviewScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    expect(capturedModalProps).toHaveLength(1);
    const reviewModal = capturedModalProps[0]!;

    // 2a) Dismiss/manual on ReviewScreen during delayed write
    delayed.holdNextGrant();
    const reviewAgreeDismiss = Promise.resolve(reviewModal.onAgree());
    reviewModal.onManual();
    delayed.releaseGrant();
    await reviewAgreeDismiss;
    await assertStillUnconsentedEverywhere();

    // 2b) Leave page (useFocusEffect cleanup) on ReviewScreen during delayed write
    resetUnconsented();
    capturedModalProps.length = 0;
    focusCallbacks.length = 0;
    focusCleanups.length = 0;
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <ReviewScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    expect(capturedModalProps).toHaveLength(1);
    const reviewModalLeave = capturedModalProps[0]!;
    delayed.holdNextGrant();
    const reviewAgreeLeave = Promise.resolve(reviewModalLeave.onAgree());
    for (const cleanup of focusCleanups) {
      cleanup();
    }
    delayed.releaseGrant();
    await reviewAgreeLeave;
    await assertStillUnconsentedEverywhere();

    // 3) MealDetailScreen: persist a real meal in SQLite, render MealDetailScreenContent,
    //    and test both dismiss and leave-page during delayed first-consent write.
    await createMeal(handle.client, {
      id: 'meal-detail-test-1',
      dateKey: '2026-12-28',
      eatenAt: new Date(2026, 11, 28, 12, 30, 0).toISOString(),
      mealType: 'lunch',
      title: '燒味飯',
      sourceType: 'photo_food',
      aiConfidence: 'high',
      photoLocalUri: 'photos/meal-detail-test-1.jpg',
      userNote: '走薑蓉',
      items: [
        {
          name: '燒味飯',
          portionLabel: '1 盒',
          estimatedGrams: 380,
          quantityMultiplier: 1,
          baseCalories: 680,
          baseProteinG: 30,
          baseCarbsG: 78,
          baseFatG: 24,
          sortOrder: 0,
        },
      ],
    });
    const savedMeal = await getMealById(handle.client, 'meal-detail-test-1');
    expect(savedMeal).not.toBeNull();

    resetUnconsented();
    capturedModalProps.length = 0;
    focusCallbacks.length = 0;
    focusCleanups.length = 0;
    const mealDrawer = await renderAndOpenRefineDrawer(
      <ThemeProvider themeMode="light">
        <MealDetailScreenContent initialMeal={savedMeal} />
      </ThemeProvider>
    );
    expect(mealDrawer.closedHtml).not.toContain('review.refineSavedPhotoAttachNotice');
    expect(mealDrawer.openHtml).toContain('review.refineSavedPhotoAttachNotice');
    capturedModalProps.length = 0;
    focusCallbacks.length = 0;
    focusCleanups.length = 0;
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <MealDetailScreenContent initialMeal={savedMeal} />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    expect(capturedModalProps).toHaveLength(1);
    const mealModal = capturedModalProps[0]!;

    // 3a) Dismiss/manual on MealDetailScreen during delayed write
    delayed.holdNextGrant();
    const mealAgreeDismiss = Promise.resolve(mealModal.onAgree());
    mealModal.onDismiss?.();
    delayed.releaseGrant();
    await mealAgreeDismiss;
    await assertStillUnconsentedEverywhere();

    // 3b) Leave page (useFocusEffect cleanup) on MealDetailScreen during delayed write
    resetUnconsented();
    capturedModalProps.length = 0;
    focusCallbacks.length = 0;
    focusCleanups.length = 0;
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <MealDetailScreenContent initialMeal={savedMeal} />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    expect(capturedModalProps).toHaveLength(1);
    const mealModalLeave = capturedModalProps[0]!;
    delayed.holdNextGrant();
    const mealAgreeLeave = Promise.resolve(mealModalLeave.onAgree());
    for (const cleanup of focusCleanups) {
      cleanup();
    }
    delayed.releaseGrant();
    await mealAgreeLeave;
    await assertStillUnconsentedEverywhere();
  });

  it('preserves prior valid consent, prevents stale operations from overwriting newer grant or revocation, and keeps normal grant + revoke working', async () => {
    const delayed = createDelayedConsentWriteDb(handle.client);
    const fetchSpy = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            dailyLimit: 10,
            used: 2,
            remaining: 8,
            resetAt: new Date(Date.now() + 3_600_000).toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );
    vi.stubGlobal('fetch', fetchSpy);

    useAppStore.getState().initialize({
      db: delayed.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: null,
    });

    // 1) Stale cancelled grant #1 finishes AFTER a newer valid grant #2 -> MUST NOT overwrite #2!
    const guard1 = new InFlightRequestGuard();
    const guard2 = new InFlightRequestGuard();
    delayed.holdNextGrant(1);
    const staleGrant1 = guard1.runConsentThenAction({
      grantConsent: useAppStore.getState().grantAiConsent,
      isStillAllowed: () => useAppStore.getState().hasValidAiConsent,
      onApproved: () => undefined,
    });
    // Cancel #1 while delayed in flight
    guard1.cancel();
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);

    // Immediately issue a fresh grant #2 (not delayed) -> succeeds
    let approved2 = false;
    const freshGrant2 = await guard2.runConsentThenAction({
      grantConsent: useAppStore.getState().grantAiConsent,
      isStillAllowed: () => useAppStore.getState().hasValidAiConsent,
      onApproved: () => {
        approved2 = true;
      },
    });
    expect(freshGrant2).toBe(true);
    expect(approved2).toBe(true);
    expect(useAppStore.getState().hasValidAiConsent).toBe(true);
    const newerUpdatedAt = useAppStore.getState().aiConsent?.updatedAt;

    // Now release the older cancelled grant #1 -> must return false AND keep #2 intact in memory + SQLite
    delayed.releaseGrant();
    expect(await staleGrant1).toBe(false);
    expect(useAppStore.getState().hasValidAiConsent).toBe(true);
    expect(useAppStore.getState().aiConsent?.updatedAt).toBe(newerUpdatedAt);
    const persistedAfterStale1 = await loadAiConsent(handle.client);
    expect(persistedAfterStale1?.granted).toBe(true);
    expect(persistedAfterStale1?.updatedAt).toBe(newerUpdatedAt);

    // 2) Switching to manual or leaving CaptureScreen when prior valid consent already exists preserves that consent
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CaptureScreen />
      </ThemeProvider>
    );
    const capModal = capturedModalProps[capturedModalProps.length - 1]!;
    capModal.onManual();
    expect(useAppStore.getState().hasValidAiConsent).toBe(true);
    expect((await loadAiConsent(handle.client))?.granted).toBe(true);

    // 3) Revocation followed immediately by a newer valid grant -> synchronous revocation
    //    never finishes late out-of-order to overwrite the newer grant.
    const revokedOk = await useAppStore.getState().revokeAiConsent();
    expect(revokedOk).toBe(true);
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    const reGranted = await useAppStore.getState().grantAiConsent();
    expect(reGranted).toBe(true);
    expect(useAppStore.getState().hasValidAiConsent).toBe(true);
    const reGrantUpdatedAt = useAppStore.getState().aiConsent?.updatedAt;
    const persistedAfterReGrant = await loadAiConsent(handle.client);
    expect(persistedAfterReGrant?.granted).toBe(true);
    expect(persistedAfterReGrant?.updatedAt).toBe(reGrantUpdatedAt);

    // 4) Normal Settings quota check works with valid consent
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // 5) Normal revocation persists granted=false and stops subsequent Settings + post-restart quota checks
    await useAppStore.getState().revokeAiConsent();
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect((await loadAiConsent(handle.client))?.granted).toBe(false);

    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 15));
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Restart after normal revoke -> still revoked, zero new requests
    const reloadedRevoked = await loadAiConsent(handle.client);
    expect(reloadedRevoked?.granted).toBe(false);
    useAppStore.getState().initialize({
      db: handle.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: reloadedRevoked,
    });
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 15));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('CaptureScreen real handlers: leaving page or revoking consent during delayed consent write aborts analysis and never resurrects revoked consent', async () => {
    const delayed = createDelayedConsentWriteDb(handle.client);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    useAppStore.getState().initialize({
      db: delayed.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: null,
    });

    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CaptureScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    const modal = capturedModalProps[capturedModalProps.length - 1]!;

    // Scenario A: leave page (useFocusEffect cleanup) while consent write is in flight
    delayed.holdNextGrant();
    const agreeDuringLeave = Promise.resolve(modal.onAgree());
    for (const cleanup of focusCleanups) {
      cleanup();
    }
    delayed.releaseGrant();
    await agreeDuringLeave;
    expect(fetchSpy).not.toHaveBeenCalled();

    // Scenario B: revoke consent while delayed grant write is in flight -> stays revoked!
    await useAppStore.getState().revokeAiConsent();
    delayed.holdNextGrant();
    const agreeDuringRevoke = Promise.resolve(modal.onAgree());
    await useAppStore.getState().revokeAiConsent();
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);

    delayed.releaseGrant();
    await agreeDuringRevoke;

    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    const persisted = await loadAiConsent(handle.client);
    expect(persisted?.granted).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('ReviewScreen real render & save handler: shows explicit refine photo attachment notice before sending and saves strictly 1 meal on double-tap', async () => {
    useAppStore.getState().initialize({
      db: handle.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
    });

    // Draft WITH photo -> explicit photo re-send notice shown before refine button
    const withPhotoDraft = {
      mealTitle: '叉燒飯',
      mealType: 'lunch' as const,
      dateKey: '2026-12-28',
      eatenAt: new Date(2026, 11, 28, 12, 30, 0).toISOString(),
      sourceType: 'photo_food' as const,
      aiConfidence: 'high' as const,
      userNote: '少飯走汁',
      tempPhotoUri: null,
      aiImageBase64: '/9j/4AAQ==',
      aiImageMimeType: 'image/jpeg' as const,
      items: [
        {
          name: '叉燒飯',
          portionLabel: '1 碟',
          estimatedGrams: 350,
          quantityMultiplier: 1,
          baseCalories: 620,
          baseProteinG: 28,
          baseCarbsG: 75,
          baseFatG: 20,
          sortOrder: 0,
        },
      ],
    };
    useReviewDraftStore.getState().setDraft(withPhotoDraft);

    const withPhotoDrawer = await renderAndOpenRefineDrawer(
      <ThemeProvider themeMode="light">
        <ReviewScreen />
      </ThemeProvider>
    );
    expect(withPhotoDrawer.closedHtml).not.toContain('review.refinePhotoAttachNotice');
    expect(withPhotoDrawer.openHtml).toContain('review.refinePhotoAttachNotice');

    // Re-seed draft after unmount cleanup, then double-tap Save on real ReviewScreen -> strictly 1 meal in SQLite
    useReviewDraftStore.getState().setDraft(withPhotoDraft);
    capturedPressables.length = 0;
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <ReviewScreen />
      </ThemeProvider>
    );
    const saveBtn = capturedPressables.find((p) =>
      p.textContent.includes('review.saveMeal')
    );
    expect(saveBtn?.onPress).toBeTypeOf('function');
    saveBtn!.onPress!();
    saveBtn!.onPress!();
    await new Promise((r) => setTimeout(r, 20));
    const meals = await getMealsByDate(handle.client, '2026-12-28');
    expect(meals).toHaveLength(1);
    expect(meals[0]?.userNote).toBe('少飯走汁');

    // Draft WITHOUT photo -> text-only refine notice shown
    useReviewDraftStore.getState().setDraft({
      mealTitle: '凍檸茶',
      mealType: 'snack',
      dateKey: '2026-12-28',
      eatenAt: new Date(2026, 11, 28, 15, 0, 0).toISOString(),
      sourceType: 'manual',
      aiConfidence: null,
      userNote: '少甜',
      tempPhotoUri: null,
      aiImageBase64: null,
      aiImageMimeType: null,
      items: [
        {
          name: '凍檸茶',
          portionLabel: '1 杯',
          estimatedGrams: 300,
          quantityMultiplier: 1,
          baseCalories: 90,
          baseProteinG: 0,
          baseCarbsG: 22,
          baseFatG: 0,
          sortOrder: 0,
        },
      ],
    });
    const noPhotoDrawer = await renderAndOpenRefineDrawer(
      <ThemeProvider themeMode="light">
        <ReviewScreen />
      </ThemeProvider>
    );
    expect(noPhotoDrawer.openHtml).toContain('review.refineTextOnlyNotice');
    expect(noPhotoDrawer.openHtml).not.toContain('review.refinePhotoAttachNotice');
  });

  it('SettingsScreen real focus & quota check: does not call /quota before consent or after URL switch, and preserves global exhaustion', async () => {
    const fetchSpy = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            dailyLimit: 10,
            used: 1,
            remaining: 9,
            resetAt: new Date(Date.now() + 3_600_000).toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );
    vi.stubGlobal('fetch', fetchSpy);

    useAppStore.getState().initialize({
      db: handle.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: null,
    });

    // Render Settings BEFORE consent -> useFocusEffect fires -> ZERO /quota fetch
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 10));
    expect(fetchSpy).not.toHaveBeenCalled();

    // Grant consent and mark global quota exhausted -> focus check hits /quota on A,
    // receives device remaining=9 (device-only), and MUST keep global exhaustion active!
    await useAppStore.getState().grantAiConsent();
    const futureReset = new Date(Date.now() + 3_600_000).toISOString();
    useAppStore.getState().markGlobalQuotaExhausted(futureReset);

    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String((fetchSpy.mock.calls[0] as unknown as [string])[0])).toBe(
      `${BACKEND_A}/api/v1/quota`
    );
    expect(useAppStore.getState().globalQuotaExhaustedResetAt).toBe(futureReset);

    // Switch URL from A to B -> focus effect on Settings MUST NOT call B
    await useAppStore.getState().setApiBaseUrl(BACKEND_B);
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 10));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('disables google_gemini_api across CaptureScreen and SettingsScreen without showing OpenRouter terms, while preserving manual logging', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const geminiConfig = resolveAiPrivacyConfig({
      EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: BACKEND_A,
      EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'google_gemini_api',
      EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
      EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
    });

    useAppStore.getState().initialize({
      db: handle.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: geminiConfig,
      aiConsent: null,
    });

    expect(useAppStore.getState().isAiAvailableForCurrentBackend).toBe(false);
    expect(await useAppStore.getState().grantAiConsent()).toBe(false);
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);

    // CaptureScreen renders AiConsentModal in disabled state and manual fallback works
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CaptureScreen />
      </ThemeProvider>
    );
    const modal = capturedModalProps[capturedModalProps.length - 1]!;
    expect(modal.isVerifiedConfig).toBe(false);
    expect(modal.providerName).toBeNull();

    modal.onManual();
    expect(routerPushSpy).toHaveBeenCalledWith('/review');
    expect(useReviewDraftStore.getState().sourceType).toBe('manual');

    // SettingsScreen keeps AI off, never renders OpenRouter-specific terms, and sends zero requests
    const settingsHtml = renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 10));
    expect(settingsHtml).not.toContain('consent.detailRetentionVerified');
    expect(settingsHtml).not.toContain('consent.detailProviderKnown');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('SQLite read-only / cleanup-failure counterexample: cancelling during delayed first consent write leaves ZERO valid authorization on restart even when SQLite turns PRAGMA query_only=ON', async () => {
    const delayed = createDelayedConsentWriteDb(handle.client);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    useAppStore.getState().initialize({
      db: delayed.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: null,
    });

    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CaptureScreen />
      </ThemeProvider>
    );
    const modal = capturedModalProps[capturedModalProps.length - 1]!;

    // 1) Hold delayed preparation write, tap Agree, then cancel via Manual before write resolves.
    delayed.holdNextGrant(1);
    const agreePromise = Promise.resolve(modal.onAgree());
    expect(delayed.getGrantWriteCount()).toBe(1);
    expect(delayed.getConsentCommitWriteCount()).toBe(0);

    modal.onManual();
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);

    // 2) Flip the REAL SQLite engine to read-only (PRAGMA query_only = ON) right after the
    //    delayed preparation write lands, so any cleanup/delete attempt MUST fail at SQLite level.
    delayed.onAfterNextPrepare(() => {
      handle.raw.exec('PRAGMA query_only = ON;');
    });

    delayed.releaseGrant();
    await agreePromise;

    // Prove cleanup genuinely failed on read-only SQLite (non-authorizing staging key left behind),
    // yet active `ai_consent` was NEVER written and zero active commit ran!
    expect(delayed.getConsentCommitWriteCount()).toBe(0);
    const leftoverPending = await getAppMeta(
      handle.client,
      AI_CONSENT_PENDING_META_KEY
    );
    expect(leftoverPending).not.toBeNull();
    expect(parseAiConsentRecord(leftoverPending)).toBeNull();
    expect(await getAppMeta(handle.client, AI_CONSENT_META_KEY)).toBeNull();
    expect(await loadAiConsent(handle.client)).toBeNull();
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect(useAppStore.getState().aiConsent).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    // 3) Re-open Settings immediately -> zero /quota, zero X-Device-Id, zero analysis
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 15));
    expect(fetchSpy).not.toHaveBeenCalled();

    // 4) Simulated cold restart reading SQLite while still read-only -> still unconsented, zero requests
    const reloaded = await loadAiConsent(handle.client);
    expect(reloaded).toBeNull();
    useAppStore.getState().initialize({
      db: handle.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: reloaded,
    });
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 15));
    expect(fetchSpy).not.toHaveBeenCalled();

    // Re-enable writes for clean teardown / verify normal grant still persists cleanly afterward
    handle.raw.exec('PRAGMA query_only = OFF;');
    const normalGrant = await useAppStore.getState().grantAiConsent();
    expect(normalGrant).toBe(true);
    expect(useAppStore.getState().hasValidAiConsent).toBe(true);
    expect((await loadAiConsent(handle.client))?.granted).toBe(true);
    expect(await getAppMeta(handle.client, AI_CONSENT_PENDING_META_KEY)).toBeNull();
  });

  it('SQLite read-only failure during non-cancelled grant or revoke fails closed with zero transmission, no fake success, no unhandled exception, and preserves prior/newer consent', async () => {
    const delayed = createDelayedConsentWriteDb(handle.client);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    useAppStore.getState().initialize({
      db: delayed.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: null,
    });

    // A) Non-cancelled grant where SQLite turns read-only right between Phase 1 (prepare)
    //    and Phase 2 (atomic sync commit): stops transmission, shows warning toast, zero persisted consent.
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <CaptureScreen />
      </ThemeProvider>
    );
    const modal = capturedModalProps[capturedModalProps.length - 1]!;
    delayed.holdNextGrant(1);
    delayed.onAfterNextPrepare(() => {
      handle.raw.exec('PRAGMA query_only = ON;');
    });
    const commitFailAgree = Promise.resolve(modal.onAgree());
    delayed.releaseGrant();
    await commitFailAgree;

    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect(useAppStore.getState().aiConsent).toBeNull();
    expect(await loadAiConsent(handle.client)).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(useToastStore.getState().toast?.tone).toBe('warning');
    expect(useToastStore.getState().toast?.message).toBe('errors.generic');

    // Restart + Settings after commit failure -> still unconsented, zero /quota or device ID
    const reloadedAfterFail = await loadAiConsent(handle.client);
    expect(reloadedAfterFail).toBeNull();
    useAppStore.getState().initialize({
      db: delayed.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: reloadedAfterFail,
    });
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 15));
    expect(fetchSpy).not.toHaveBeenCalled();

    // B) Already read-only before Phase 1 starts -> also fails closed without unhandled rejection
    useToastStore.getState().dismissToast();
    expect(await useAppStore.getState().grantAiConsent()).toBe(false);
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect(await loadAiConsent(handle.client)).toBeNull();

    // C) Prior valid consent + newer consent + revocation are preserved when a stale cancelled
    //    preparation resolves right as SQLite turns read-only.
    handle.raw.exec('PRAGMA query_only = OFF;');
    expect(await useAppStore.getState().grantAiConsent()).toBe(true);
    const priorUpdatedAt = useAppStore.getState().aiConsent?.updatedAt;

    // C1) Stale cancelled attempt while prior valid consent exists -> SQLite turns read-only
    const staleGuard = new InFlightRequestGuard();
    delayed.holdNextGrant(1);
    const staleAttempt = staleGuard.runConsentThenAction({
      grantConsent: useAppStore.getState().grantAiConsent,
      isStillAllowed: () => useAppStore.getState().hasValidAiConsent,
      onApproved: () => undefined,
    });
    staleGuard.cancel();
    delayed.onAfterNextPrepare(() => {
      handle.raw.exec('PRAGMA query_only = ON;');
    });
    delayed.releaseGrant();
    expect(await staleAttempt).toBe(false);

    expect(useAppStore.getState().hasValidAiConsent).toBe(true);
    expect(useAppStore.getState().aiConsent?.updatedAt).toBe(priorUpdatedAt);
    expect((await loadAiConsent(handle.client))?.updatedAt).toBe(priorUpdatedAt);

    // C2) Stale cancelled grant #1 finishes AFTER newer grant #2 -> SQLite turns read-only
    handle.raw.exec('PRAGMA query_only = OFF;');
    useAppStore.getState().initialize({
      db: delayed.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: null,
    });
    const staleGuard2 = new InFlightRequestGuard();
    delayed.holdNextGrant(1);
    const staleAttempt2 = staleGuard2.runConsentThenAction({
      grantConsent: useAppStore.getState().grantAiConsent,
      isStillAllowed: () => useAppStore.getState().hasValidAiConsent,
      onApproved: () => undefined,
    });
    staleGuard2.cancel();
    expect(await useAppStore.getState().grantAiConsent()).toBe(true);
    const newerUpdatedAt = useAppStore.getState().aiConsent?.updatedAt;
    delayed.onAfterNextPrepare(() => {
      handle.raw.exec('PRAGMA query_only = ON;');
    });
    delayed.releaseGrant();
    expect(await staleAttempt2).toBe(false);
    expect(useAppStore.getState().hasValidAiConsent).toBe(true);
    expect(useAppStore.getState().aiConsent?.updatedAt).toBe(newerUpdatedAt);
    expect((await loadAiConsent(handle.client))?.updatedAt).toBe(newerUpdatedAt);

    // C3) Stale cancelled grant finishes AFTER revocation -> SQLite turns read-only
    handle.raw.exec('PRAGMA query_only = OFF;');
    const staleGuard3 = new InFlightRequestGuard();
    delayed.holdNextGrant(1);
    const staleAttempt3 = staleGuard3.runConsentThenAction({
      grantConsent: useAppStore.getState().grantAiConsent,
      isStillAllowed: () => useAppStore.getState().hasValidAiConsent,
      onApproved: () => undefined,
    });
    expect(await useAppStore.getState().revokeAiConsent()).toBe(true);
    delayed.onAfterNextPrepare(() => {
      handle.raw.exec('PRAGMA query_only = ON;');
    });
    delayed.releaseGrant();
    expect(await staleAttempt3).toBe(false);
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect((await loadAiConsent(handle.client))?.granted).toBe(false);

    // D) Revoking while SQLite is read-only immediately stops current transmissions,
    //    returns false (so SettingsScreen shows warning instead of fake withdrawn success),
    //    and throws no unhandled error.
    handle.raw.exec('PRAGMA query_only = OFF;');
    expect(await useAppStore.getState().grantAiConsent()).toBe(true);
    handle.raw.exec('PRAGMA query_only = ON;');
    useToastStore.getState().dismissToast();
    const revokePersisted = await useAppStore.getState().revokeAiConsent();
    expect(revokePersisted).toBe(false);
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();
    await new Promise((r) => setTimeout(r, 15));
    expect(fetchSpy).not.toHaveBeenCalled();

    // E) Fail-closed if a DbClient lacks synchronous transaction capability or db is null
    handle.raw.exec('PRAGMA query_only = OFF;');
    const asyncOnlyDb = {
      execAsync: handle.client.execAsync,
      runAsync: handle.client.runAsync,
      getFirstAsync: handle.client.getFirstAsync,
      getAllAsync: handle.client.getAllAsync,
      withTransactionAsync: handle.client.withTransactionAsync,
    } as unknown as DbClient;
    useAppStore.getState().initialize({
      db: asyncOnlyDb,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: null,
    });
    expect(await useAppStore.getState().grantAiConsent()).toBe(false);
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect(await useAppStore.getState().revokeAiConsent()).toBe(false);
    expect(useAppStore.getState().aiConsentRevokePendingSave).toBe(true);

    const runSyncWithoutTxDb = {
      execAsync: handle.client.execAsync,
      runAsync: handle.client.runAsync,
      runSync: handle.client.runSync,
      getFirstAsync: handle.client.getFirstAsync,
      getAllAsync: handle.client.getAllAsync,
      withTransactionAsync: handle.client.withTransactionAsync,
    } as unknown as DbClient;
    useAppStore.getState().initialize({
      db: runSyncWithoutTxDb,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: VERIFIED_CONFIG_A,
      aiConsent: null,
    });
    expect(await useAppStore.getState().grantAiConsent()).toBe(false);
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect(await useAppStore.getState().revokeAiConsent()).toBe(false);
    expect(useAppStore.getState().aiConsentRevokePendingSave).toBe(true);

    // Null db must never claim persistence for either grant or revoke
    useAppStore.setState({
      db: null,
      hasValidAiConsent: true,
      aiConsentRevokePendingSave: false,
    });
    expect(await useAppStore.getState().grantAiConsent()).toBe(false);
    expect(await useAppStore.getState().revokeAiConsent()).toBe(false);
    expect(useAppStore.getState().hasValidAiConsent).toBe(false);
    expect(useAppStore.getState().aiConsentRevokePendingSave).toBe(true);
  });

  it('real db/client.ts openExpoDb wrapper over Node SQLite: refuses nested sync commits during outer tx (rollback & commit), handles read-only + Settings retry + restart + first-time grant', async () => {
    const raw = new DatabaseSync(':memory:');
    let inTx = false;

    // Mimic real expo-sqlite SQLiteDatabase surface over Node's real SQLite engine
    const fakeNativeExpoDb = {
      isInTransactionSync: () => inTx,
      async execAsync(sql: string): Promise<void> {
        raw.exec(sql);
      },
      execSync(sql: string): void {
        raw.exec(sql);
      },
      async runAsync(sql: string, params: SqlBindValue[] = []) {
        const res = raw.prepare(sql).run(...params);
        return {
          lastInsertRowId: Number(res.lastInsertRowid ?? 0),
          changes: Number(res.changes ?? 0),
        };
      },
      runSync(sql: string, params: SqlBindValue[] = []) {
        const res = raw.prepare(sql).run(...params);
        return {
          lastInsertRowId: Number(res.lastInsertRowid ?? 0),
          changes: Number(res.changes ?? 0),
        };
      },
      async getFirstAsync<T>(sql: string, params: SqlBindValue[] = []): Promise<T | null> {
        const row = raw.prepare(sql).get(...params) as T | undefined;
        return row ?? null;
      },
      async getAllAsync<T>(sql: string, params: SqlBindValue[] = []): Promise<T[]> {
        return raw.prepare(sql).all(...params) as T[];
      },
      async withTransactionAsync(task: () => Promise<void>): Promise<void> {
        if (inTx) {
          throw new Error('cannot start a transaction within a transaction');
        }
        inTx = true;
        raw.exec('BEGIN;');
        try {
          await task();
          raw.exec('COMMIT;');
        } catch (err) {
          raw.exec('ROLLBACK;');
          throw err;
        } finally {
          inTx = false;
        }
      },
      withTransactionSync(task: () => void): void {
        if (inTx) {
          throw new Error('cannot start a transaction within a transaction');
        }
        inTx = true;
        raw.exec('BEGIN;');
        try {
          task();
          raw.exec('COMMIT;');
        } catch (err) {
          try {
            raw.exec('ROLLBACK;');
          } catch {
            // Preserve original error
          }
          throw err;
        } finally {
          inTx = false;
        }
      },
    };

    const fetchSpy = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            dailyLimit: 10,
            used: 1,
            remaining: 9,
            resetAt: new Date(Date.now() + 3_600_000).toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );
    vi.stubGlobal('fetch', fetchSpy);

    try {
      vi.mocked(openDatabaseAsync).mockResolvedValueOnce(
        fakeNativeExpoDb as unknown as Awaited<ReturnType<typeof openDatabaseAsync>>
      );
      const expoDb = await openExpoDb('calos-tx-test.db');
      await runMigrations(expoDb);

      useAppStore.getState().initialize({
        db: expoDb,
        profile: TEST_PROFILE,
        deviceId: '11111111-1111-4111-8111-111111111111',
        apiBaseUrlOverride: BACKEND_A,
        aiPrivacyConfig: VERIFIED_CONFIG_A,
        aiConsent: null,
      });

      // 1) First-time grant while an unrelated outer async transaction is open:
      //    must refuse without breaking the outer tx, leave zero persisted consent,
      //    and succeed cleanly once the outer tx finishes.
      let releaseFirstOuter!: () => void;
      const firstOuterGate = new Promise<void>((resolve) => {
        releaseFirstOuter = resolve;
      });
      const firstOuterTx = expoDb.withTransactionAsync(async () => {
        await expoDb.runAsync(
          'INSERT INTO app_meta (key, value) VALUES (?, ?);',
          ['outer_first_ok', '1']
        );
        await firstOuterGate;
      });
      await new Promise((r) => setTimeout(r, 5));

      expect(await useAppStore.getState().grantAiConsent()).toBe(false);
      expect(useAppStore.getState().hasValidAiConsent).toBe(false);
      expect(await loadAiConsent(expoDb)).toBeNull();
      expect(await getAppMeta(expoDb, AI_CONSENT_PENDING_META_KEY)).toBeNull();

      releaseFirstOuter();
      await firstOuterTx;
      expect(await getAppMeta(expoDb, 'outer_first_ok')).toBe('1');
      expect(await loadAiConsent(expoDb)).toBeNull();
      expect(await getAppMeta(expoDb, AI_CONSENT_PENDING_META_KEY)).toBeNull();

      // Now outer tx is closed -> first-time grant persists cleanly and survives restart
      expect(await useAppStore.getState().grantAiConsent()).toBe(true);
      expect(useAppStore.getState().hasValidAiConsent).toBe(true);
      expect((await loadAiConsent(expoDb))?.granted).toBe(true);
      expect(await getAppMeta(expoDb, AI_CONSENT_PENDING_META_KEY)).toBeNull();

      // 2) Revoke while outer async transaction is open -> outer tx hits duplicate key & ROLLS BACK:
      //    MUST NOT falsely report success! Current session stops immediately, Settings keeps retry
      //    button & unsaved warning even though hasValidAiConsent=false, and restart reflects DB reality.
      let releaseRollbackOuter!: () => void;
      const rollbackOuterGate = new Promise<void>((resolve) => {
        releaseRollbackOuter = resolve;
      });
      const rollbackOuterTx = expoDb.withTransactionAsync(async () => {
        await expoDb.runAsync(
          'INSERT INTO app_meta (key, value) VALUES (?, ?);',
          ['dup_key', 'first']
        );
        await rollbackOuterGate;
        // Force duplicate primary key rollback
        await expoDb.runAsync(
          'INSERT INTO app_meta (key, value) VALUES (?, ?);',
          ['dup_key', 'duplicate']
        );
      });
      await new Promise((r) => setTimeout(r, 5));

      const revokeDuringRollback = await useAppStore.getState().revokeAiConsent();
      expect(revokeDuringRollback).toBe(false);
      expect(useAppStore.getState().hasValidAiConsent).toBe(false);
      expect(useAppStore.getState().aiConsentRevokePendingSave).toBe(true);

      // Settings shows unsaved warning + persistent Retry button even with hasValidAiConsent=false,
      // and sends ZERO /quota calls while session is paused.
      capturedPressables.length = 0;
      const pendingHtml = renderToStaticMarkup(
        <ThemeProvider themeMode="light">
          <SettingsScreen />
        </ThemeProvider>
      );
      expect(pendingHtml).toContain('consent.withdrawSaveFailedBanner');
      expect(pendingHtml).toContain('consent.statusWithdrawPending');
      expect(pendingHtml).toContain('consent.retryWithdrawBtn');
      const retryWhileBusy = capturedPressables.find((p) =>
        p.textContent.includes('consent.retryWithdrawBtn')
      );
      expect(retryWhileBusy?.onPress).toBeTypeOf('function');
      useToastStore.getState().dismissToast();
      await Promise.resolve(retryWhileBusy!.onPress!());
      expect(useToastStore.getState().toast?.tone).toBe('warning');
      expect(useToastStore.getState().toast?.message).toBe(
        'consent.withdrawSaveFailedToast'
      );
      runCapturedFocusEffects();
      await new Promise((r) => setTimeout(r, 15));
      expect(fetchSpy).not.toHaveBeenCalled();

      releaseRollbackOuter();
      await expect(rollbackOuterTx).rejects.toThrow();
      expect(await getAppMeta(expoDb, 'dup_key')).toBeNull();
      // DB still holds old granted=true (matching our honest unsaved warning, never falsely claimed saved)
      expect((await loadAiConsent(expoDb))?.granted).toBe(true);

      // 3) Revoke while outer async transaction is open -> outer tx COMMITS cleanly -> Retry succeeds:
      useAppStore.getState().initialize({
        db: expoDb,
        profile: TEST_PROFILE,
        deviceId: '11111111-1111-4111-8111-111111111111',
        apiBaseUrlOverride: BACKEND_A,
        aiPrivacyConfig: VERIFIED_CONFIG_A,
        aiConsent: await loadAiConsent(expoDb),
      });
      expect(useAppStore.getState().hasValidAiConsent).toBe(true);

      let releaseCommitOuter!: () => void;
      const commitOuterGate = new Promise<void>((resolve) => {
        releaseCommitOuter = resolve;
      });
      const commitOuterTx = expoDb.withTransactionAsync(async () => {
        await expoDb.runAsync(
          'INSERT INTO app_meta (key, value) VALUES (?, ?);',
          ['outer_commit_ok', 'yes']
        );
        await commitOuterGate;
      });
      await new Promise((r) => setTimeout(r, 5));

      expect(await useAppStore.getState().revokeAiConsent()).toBe(false);
      expect(useAppStore.getState().hasValidAiConsent).toBe(false);
      expect(useAppStore.getState().aiConsentRevokePendingSave).toBe(true);

      // Outer transaction finishes undisturbed and commits its data intact
      releaseCommitOuter();
      await commitOuterTx;
      expect(await getAppMeta(expoDb, 'outer_commit_ok')).toBe('yes');

      // Now press Retry button on SettingsScreen -> persists granted=false, clears warning & retry CTA
      capturedPressables.length = 0;
      renderToStaticMarkup(
        <ThemeProvider themeMode="light">
          <SettingsScreen />
        </ThemeProvider>
      );
      const retryAfterCommit = capturedPressables.find((p) =>
        p.textContent.includes('consent.retryWithdrawBtn')
      );
      expect(retryAfterCommit?.onPress).toBeTypeOf('function');
      useToastStore.getState().dismissToast();
      await Promise.resolve(retryAfterCommit!.onPress!());
      expect(useAppStore.getState().hasValidAiConsent).toBe(false);
      expect(useAppStore.getState().aiConsentRevokePendingSave).toBe(false);
      expect(useToastStore.getState().toast?.message).toBe(
        'consent.withdrawnToast'
      );
      expect((await loadAiConsent(expoDb))?.granted).toBe(false);

      // After retry succeeds, retry banner disappears and cold restart sends zero /quota
      const clearedHtml = renderToStaticMarkup(
        <ThemeProvider themeMode="light">
          <SettingsScreen />
        </ThemeProvider>
      );
      expect(clearedHtml).not.toContain('consent.retryWithdrawBtn');
      expect(clearedHtml).not.toContain('consent.withdrawSaveFailedBanner');

      const reloadedRevoked = await loadAiConsent(expoDb);
      expect(reloadedRevoked?.granted).toBe(false);
      useAppStore.getState().initialize({
        db: expoDb,
        profile: TEST_PROFILE,
        deviceId: '11111111-1111-4111-8111-111111111111',
        apiBaseUrlOverride: BACKEND_A,
        aiPrivacyConfig: VERIFIED_CONFIG_A,
        aiConsent: reloadedRevoked,
      });
      renderToStaticMarkup(
        <ThemeProvider themeMode="light">
          <SettingsScreen />
        </ThemeProvider>
      );
      runCapturedFocusEffects();
      await new Promise((r) => setTimeout(r, 15));
      expect(fetchSpy).not.toHaveBeenCalled();

      // 4) Read-only SQLite (PRAGMA query_only=ON) during withdraw -> Settings keeps retry ->
      //    restore writable -> retry succeeds -> restart stays revoked with zero /quota
      expect(await useAppStore.getState().grantAiConsent()).toBe(true);
      raw.exec('PRAGMA query_only = ON;');
      expect(await useAppStore.getState().revokeAiConsent()).toBe(false);
      expect(useAppStore.getState().hasValidAiConsent).toBe(false);
      expect(useAppStore.getState().aiConsentRevokePendingSave).toBe(true);

      capturedPressables.length = 0;
      const roHtml = renderToStaticMarkup(
        <ThemeProvider themeMode="light">
          <SettingsScreen />
        </ThemeProvider>
      );
      expect(roHtml).toContain('consent.withdrawSaveFailedBanner');
      expect(roHtml).toContain('consent.retryWithdrawBtn');
      const retryAfterRo = capturedPressables.find((p) =>
        p.textContent.includes('consent.retryWithdrawBtn')
      );
      expect(retryAfterRo?.onPress).toBeTypeOf('function');

      raw.exec('PRAGMA query_only = OFF;');
      useToastStore.getState().dismissToast();
      await Promise.resolve(retryAfterRo!.onPress!());
      expect(useAppStore.getState().aiConsentRevokePendingSave).toBe(false);
      expect(useToastStore.getState().toast?.message).toBe(
        'consent.withdrawnToast'
      );
      const reloadedFinal = await loadAiConsent(expoDb);
      expect(reloadedFinal?.granted).toBe(false);
      useAppStore.getState().initialize({
        db: expoDb,
        profile: TEST_PROFILE,
        deviceId: '11111111-1111-4111-8111-111111111111',
        apiBaseUrlOverride: BACKEND_A,
        aiPrivacyConfig: VERIFIED_CONFIG_A,
        aiConsent: reloadedFinal,
      });
      renderToStaticMarkup(
        <ThemeProvider themeMode="light">
          <SettingsScreen />
        </ThemeProvider>
      );
      runCapturedFocusEffects();
      await new Promise((r) => setTimeout(r, 15));
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      raw.close();
    }
  });

  it('SettingsScreen exposes public privacy policy link even without AI consent, makes zero fetch calls, and alerts cleanly on open failure', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    useAppStore.getState().initialize({
      db: handle.client,
      profile: TEST_PROFILE,
      deviceId: '11111111-1111-4111-8111-111111111111',
      apiBaseUrlOverride: BACKEND_A,
      aiPrivacyConfig: resolveAiPrivacyConfig({
        EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: BACKEND_A,
        EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
        EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
        EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'false',
      }),
      aiConsent: null,
    });

    capturedPressables.length = 0;
    renderToStaticMarkup(
      <ThemeProvider themeMode="light">
        <SettingsScreen />
      </ThemeProvider>
    );
    runCapturedFocusEffects();

    const policyRow = capturedPressables.find(
      (p) => p.role === 'link' && p.textContent.includes('consent.privacyPolicyRowLabel')
    );
    expect(policyRow).toBeDefined();
    expect(policyRow?.label).toBeUndefined();
    expect(policyRow?.textContent).toContain('settings.statusView');
    expect(policyRow?.onPress).toBeTypeOf('function');

    const aiConsentRow = capturedPressables.find(
      (p) =>
        p.role === 'button' && p.textContent.includes('consent.settingsRowLabel')
    );
    expect(aiConsentRow).toBeDefined();
    expect(aiConsentRow?.label).toBeUndefined();
    expect(aiConsentRow?.textContent).toContain('consent.statusProviderUnknown');

    policyRow!.onPress!();
    await new Promise((r) => setTimeout(r, 0));
    expect(linkingOpenUrlSpy).toHaveBeenCalledWith(PUBLIC_PRIVACY_POLICY_URL);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();

    linkingOpenUrlSpy.mockRejectedValueOnce(new Error('No browser available'));
    policyRow!.onPress!();
    await new Promise((r) => setTimeout(r, 0));
    expect(alertSpy).toHaveBeenCalledWith(
      'consent.privacyPolicyLink',
      'consent.privacyPolicyOpenFailed'
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    useAppStore.setState({ profile: null });
    expect(
      renderToStaticMarkup(
        <ThemeProvider themeMode="light">
          <SettingsScreen />
        </ThemeProvider>
      )
    ).toBe('');
  });

  it('MealDetailScreen shows text-only disclosure and omits imageBase64 when saved photo thumbnail is missing', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        resultType: 'food',
        status: 'ok',
        sourceKind: 'text_ai',
        mealTitle: '燒味飯（少飯）',
        suggestedMealType: 'lunch',
        confidence: 'medium',
        category: 'rice_noodle',
        items: [
          {
            name: '燒味飯',
            portionLabel: '1 盒',
            estimatedGrams: 300,
            calories: 560,
            proteinG: 28,
            carbsG: 56,
            fatG: 22,
          },
        ],
        totalCalories: 560,
        totalProteinG: 28,
        totalCarbsG: 56,
        totalFatG: 22,
      }),
    }));
    vi.stubGlobal('fetch', fetchSpy);

    await createMeal(handle.client, {
      id: 'meal-detail-test-1',
      dateKey: '2026-12-28',
      eatenAt: new Date(2026, 11, 28, 12, 30, 0).toISOString(),
      mealType: 'lunch',
      title: '燒味飯',
      sourceType: 'photo_food',
      aiConfidence: 'high',
      photoLocalUri: 'photos/missing.jpg',
      userNote: null,
      items: [
        {
          name: '燒味飯',
          portionLabel: '1 盒',
          estimatedGrams: 380,
          quantityMultiplier: 1,
          baseCalories: 680,
          baseProteinG: 30,
          baseCarbsG: 78,
          baseFatG: 24,
          sortOrder: 0,
        },
      ],
    });
    const staleMeal = await getMealById(handle.client, 'meal-detail-test-1');
    expect(staleMeal).not.toBeNull();

    vi.mocked(checkThumbnailExists).mockResolvedValue(false);
    vi.mocked(readThumbnailBase64).mockResolvedValue(null);

    try {
      const privacyCfg = resolveAiPrivacyConfig({
        EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL: BACKEND_A,
        EXPO_PUBLIC_AI_PROVIDER_ROUTE: 'openrouter_qwen3_vl_235b',
        EXPO_PUBLIC_AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
        EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED: 'true',
      });
      useAppStore.getState().initialize({
        db: handle.client,
        profile: TEST_PROFILE,
        deviceId: '11111111-1111-4111-8111-111111111111',
        apiBaseUrlOverride: BACKEND_A,
        aiPrivacyConfig: privacyCfg,
        aiConsent: {
          granted: true,
          backendUrl: BACKEND_A,
          providerRouteId: privacyCfg.providerRouteId,
          disclosureVersion: privacyCfg.disclosureVersion,
          updatedAt: new Date().toISOString(),
        },
      });

      const drawer = await renderAndOpenRefineDrawer(
        <ThemeProvider themeMode="light">
          <MealDetailScreenContent initialMeal={staleMeal} />
        </ThemeProvider>
      );
      expect(drawer.openHtml).toContain('review.refineTextOnlyNotice');
      expect(drawer.openHtml).not.toContain('review.refineSavedPhotoAttachNotice');
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.mocked(checkThumbnailExists).mockResolvedValue(true);
      vi.mocked(readThumbnailBase64).mockResolvedValue('SAVED_PHOTO_BASE64');
    }
  });
});
