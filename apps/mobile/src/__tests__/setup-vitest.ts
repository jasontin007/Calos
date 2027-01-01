import React from 'react';
import { vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: {
    OS: 'ios',
    select: <T>(spec: { ios?: T; android?: T; default?: T }): T | undefined =>
      spec.ios ?? spec.default,
  },
}));

vi.mock('expo-notifications', () => ({
  AndroidImportance: {
    DEFAULT: 3,
  },
  SchedulableTriggerInputTypes: {
    DAILY: 'daily',
  },
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(async () => null),
  getPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  cancelScheduledNotificationAsync: vi.fn(async () => {}),
  cancelAllScheduledNotificationsAsync: vi.fn(async () => {}),
  scheduleNotificationAsync: vi.fn(async () => 'mock-notif-id'),
}));

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: vi.fn(async () => {
    throw new Error('expo-sqlite is mocked in Node Vitest environment');
  }),
}));

vi.mock('expo-crypto', () => ({
  randomUUID: () => globalThis.crypto.randomUUID(),
}));

vi.mock('expo-file-system', () => {
  class MockFile {
    uri: string;
    constructor(...uris: Array<string | { uri: string }>) {
      const parts = uris.map((u) => (typeof u === 'string' ? u : u.uri));
      this.uri = parts.join('/');
    }
    create() {}
    async write() {}
    async text() {
      return '';
    }
  }

  return {
    Paths: {
      cache: { uri: 'file:///mock-cache' },
      document: { uri: 'file:///mock-document' },
    },
    File: MockFile,
  };
});

vi.mock('expo-sharing', () => ({
  isAvailableAsync: vi.fn(async () => false),
  shareAsync: vi.fn(async () => {}),
}));

vi.mock('expo-document-picker', () => ({
  getDocumentAsync: vi.fn(async () => ({ canceled: true, assets: null })),
}));

vi.mock('@react-native-community/datetimepicker', () => ({
  default: () => null,
}));

vi.mock('expo-glass-effect', () => ({
  GlassView: ({
    children,
    style,
  }: {
    children?: React.ReactNode;
    style?: unknown;
  }) => {
    void style;
    return React.createElement('div', { 'data-expo': 'GlassView' }, children);
  },
  GlassContainer: ({
    children,
    style,
  }: {
    children?: React.ReactNode;
    style?: unknown;
  }) => {
    void style;
    return React.createElement(
      'div',
      { 'data-expo': 'GlassContainer' },
      children
    );
  },
  isLiquidGlassAvailable: () => false,
  isGlassEffectAPIAvailable: () => false,
}));
