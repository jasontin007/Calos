import { create } from 'zustand';
import type { UserProfile } from '@calos/shared';
import type { DbClient } from '../db/client';
import {
  deleteAppMeta,
  getProfile,
  setAppMeta,
  upsertProfile,
  type UpsertProfilePatch,
} from '../db/repositories/profileRepo';
import { setAppLocale } from '../i18n';

export const DEFAULT_API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://calos-api-148075603139.asia-east1.run.app';

export function getLocalDateKey(date: Date = new Date()): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface AppState {
  db: DbClient | null;
  profile: UserProfile | null;
  deviceId: string | null;
  apiBaseUrl: string;
  selectedDateKey: string;
  dataVersion: number;
  isInitialized: boolean;

  initialize: (params: {
    db: DbClient;
    profile: UserProfile;
    deviceId: string;
    apiBaseUrlOverride?: string | null;
  }) => void;
  reloadProfile: () => Promise<UserProfile | null>;
  updateSettings: (patch: UpsertProfilePatch) => Promise<UserProfile | null>;
  setApiBaseUrl: (url: string | null) => Promise<void>;
  setSelectedDateKey: (dateKey: string) => void;
  bumpDataVersion: () => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  db: null,
  profile: null,
  deviceId: null,
  apiBaseUrl: DEFAULT_API_BASE_URL,
  selectedDateKey: getLocalDateKey(),
  dataVersion: 0,
  isInitialized: false,

  initialize: ({ db, profile, deviceId, apiBaseUrlOverride }) => {
    const resolvedApiUrl =
      apiBaseUrlOverride && apiBaseUrlOverride.trim().length > 0
        ? apiBaseUrlOverride.trim().replace(/\/+$/, '')
        : DEFAULT_API_BASE_URL;

    set({
      db,
      profile,
      deviceId,
      apiBaseUrl: resolvedApiUrl,
      isInitialized: true,
    });
  },

  reloadProfile: async () => {
    const { db } = get();
    if (!db) {
      return null;
    }
    const profile = await getProfile(db);
    await setAppLocale(profile.locale);
    set({ profile });
    return profile;
  },

  updateSettings: async (patch) => {
    const { db } = get();
    if (!db) {
      return null;
    }
    const updated = await upsertProfile(db, patch);
    if (patch.locale) {
      await setAppLocale(updated.locale);
    }
    set((state) => ({
      profile: updated,
      dataVersion: state.dataVersion + 1,
    }));
    return updated;
  },

  setApiBaseUrl: async (url) => {
    const { db } = get();
    const trimmed = url?.trim().replace(/\/+$/, '') ?? '';
    if (trimmed.length === 0) {
      if (db) {
        await deleteAppMeta(db, 'api_base_url');
      }
      set({ apiBaseUrl: DEFAULT_API_BASE_URL });
      return;
    }
    if (db) {
      await setAppMeta(db, 'api_base_url', trimmed);
    }
    set({ apiBaseUrl: trimmed });
  },

  setSelectedDateKey: (dateKey) => {
    set({ selectedDateKey: dateKey });
  },

  bumpDataVersion: () => {
    set((state) => ({ dataVersion: state.dataVersion + 1 }));
  },
}));
