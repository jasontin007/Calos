import { create } from 'zustand';
import {
  CURRENT_AI_DISCLOSURE_VERSION,
  normalizeBackendUrl,
  type QuotaResponse,
  type UserProfile,
} from '@calos/shared';
import type { DbClient } from '../db/client';
import {
  deleteAppMeta,
  getProfile,
  setAppMeta,
  upsertProfile,
  type UpsertProfilePatch,
} from '../db/repositories/profileRepo';
import { setAppLocale } from '../i18n';
import {
  cleanupAiConsentPendingSync,
  commitAiConsentGrantedSync,
  commitAiConsentRevokedSync,
  isAiPrivacyConfigVerifiedForBackend,
  isConsentValidForTarget,
  prepareAiConsentGrant,
  resolveAiPrivacyConfig,
  type AiConsentRecord,
  type VerifiedAiPrivacyConfig,
} from '../services/ai-consent';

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
  aiPrivacyConfig: VerifiedAiPrivacyConfig;
  aiConsent: AiConsentRecord | null;
  hasValidAiConsent: boolean;
  /** True when revocation stopped current-session AI but failed to persist to SQLite (retry needed). */
  aiConsentRevokePendingSave: boolean;
  isAiAvailableForCurrentBackend: boolean;
  /** Separate per-device and global quota exhaustion windows so device checks never clear global caps. */
  deviceQuotaExhaustedResetAt: string | null;
  globalQuotaExhaustedResetAt: string | null;
  selectedDateKey: string;
  dataVersion: number;
  isInitialized: boolean;

  initialize: (params: {
    db: DbClient;
    profile: UserProfile;
    deviceId: string;
    apiBaseUrlOverride?: string | null;
    aiConsent?: AiConsentRecord | null;
    aiPrivacyConfig?: VerifiedAiPrivacyConfig;
  }) => void;
  reloadProfile: () => Promise<UserProfile | null>;
  updateSettings: (patch: UpsertProfilePatch) => Promise<UserProfile | null>;
  setApiBaseUrl: (url: string | null) => Promise<void>;
  grantAiConsent: (options?: { signal?: AbortSignal }) => Promise<boolean>;
  revokeAiConsent: () => Promise<boolean>;
  markDeviceQuotaExhausted: (resetAt?: string | null) => void;
  markGlobalQuotaExhausted: (resetAt?: string | null) => void;
  clearDeviceQuotaExhausted: () => void;
  clearGlobalQuotaExhausted: () => void;
  syncQuotaFromResponse: (quota: QuotaResponse) => void;
  setSelectedDateKey: (dateKey: string) => void;
  bumpDataVersion: () => void;
}

let consentMutationEpoch = 0;

export const useAppStore = create<AppState>((set, get) => ({
  db: null,
  profile: null,
  deviceId: null,
  apiBaseUrl: DEFAULT_API_BASE_URL,
  aiPrivacyConfig: resolveAiPrivacyConfig(),
  aiConsent: null,
  hasValidAiConsent: false,
  aiConsentRevokePendingSave: false,
  isAiAvailableForCurrentBackend: false,
  deviceQuotaExhaustedResetAt: null,
  globalQuotaExhaustedResetAt: null,
  selectedDateKey: getLocalDateKey(),
  dataVersion: 0,
  isInitialized: false,

  initialize: ({
    db,
    profile,
    deviceId,
    apiBaseUrlOverride,
    aiConsent = null,
    aiPrivacyConfig,
  }) => {
    consentMutationEpoch += 1;
    const resolvedApiUrl =
      apiBaseUrlOverride && apiBaseUrlOverride.trim().length > 0
        ? apiBaseUrlOverride.trim().replace(/\/+$/, '')
        : DEFAULT_API_BASE_URL;
    const resolvedConfig = aiPrivacyConfig ?? resolveAiPrivacyConfig();

    set({
      db,
      profile,
      deviceId,
      apiBaseUrl: resolvedApiUrl,
      aiPrivacyConfig: resolvedConfig,
      aiConsent,
      hasValidAiConsent: isConsentValidForTarget(
        aiConsent,
        resolvedConfig,
        resolvedApiUrl
      ),
      aiConsentRevokePendingSave: false,
      isAiAvailableForCurrentBackend: isAiPrivacyConfigVerifiedForBackend(
        resolvedConfig,
        resolvedApiUrl
      ),
      deviceQuotaExhaustedResetAt: null,
      globalQuotaExhaustedResetAt: null,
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
    consentMutationEpoch += 1;
    const { db, aiConsent, aiPrivacyConfig } = get();
    const trimmed = url?.trim().replace(/\/+$/, '') ?? '';
    const nextUrl = trimmed.length === 0 ? DEFAULT_API_BASE_URL : trimmed;

    // Immediately re-evaluate consent against the new backend URL before any
    // async persistence completes so no request can slip out under old consent.
    const nextAvailable = isAiPrivacyConfigVerifiedForBackend(
      aiPrivacyConfig,
      nextUrl
    );
    const nextHasValidConsent = isConsentValidForTarget(
      aiConsent,
      aiPrivacyConfig,
      nextUrl
    );

    set({
      apiBaseUrl: nextUrl,
      isAiAvailableForCurrentBackend: nextAvailable,
      hasValidAiConsent: nextHasValidConsent,
    });

    if (db) {
      if (trimmed.length === 0) {
        await deleteAppMeta(db, 'api_base_url');
      } else {
        await setAppMeta(db, 'api_base_url', trimmed);
      }
    }
  },

  grantAiConsent: async (options) => {
    if (options?.signal?.aborted) {
      return false;
    }
    const { db, aiPrivacyConfig, apiBaseUrl } = get();
    if (!isAiPrivacyConfigVerifiedForBackend(aiPrivacyConfig, apiBaseUrl)) {
      return false;
    }
    const normalizedUrl = normalizeBackendUrl(apiBaseUrl);
    const providerRouteId = aiPrivacyConfig.providerRouteId;
    if (!normalizedUrl || !providerRouteId) {
      return false;
    }

    const myEpoch = ++consentMutationEpoch;
    let aborted = false;
    const onAbort = () => {
      aborted = true;
      // Only bump the epoch if this grant is still the latest mutation;
      // never invalidate a newer consent grant or revocation.
      if (consentMutationEpoch === myEpoch) {
        consentMutationEpoch += 1;
      }
    };
    options?.signal?.addEventListener('abort', onAbort, { once: true });

    let pendingPayload: string | undefined;
    try {
      // Never claim persisted consent without a database that supports
      // independent synchronous transaction commits, and never start a grant
      // inside an already-active unrelated transaction.
      if (
        !db ||
        typeof db.runSync !== 'function' ||
        typeof db.withTransactionSync !== 'function' ||
        db.isInTransactionSync?.() === true
      ) {
        return false;
      }

      // Phase 1 (async, strictly non-authorizing): stage intent under a
      // separate pending key without touching `ai_consent`. Even if cancelled,
      // interrupted, or followed by a read-only database failure, no valid
      // authorization is ever written to disk and prior valid consent, newer
      // grants, or revocations remain untouched.
      const prepared = await prepareAiConsentGrant(db, {
        backendUrl: normalizedUrl,
        providerRouteId,
        disclosureVersion: CURRENT_AI_DISCLOSURE_VERSION,
      });
      pendingPayload = prepared.pendingPayload;

      // Phase 2 (single synchronous JS turn — zero await between final checks,
      // standalone SQLite transaction commit, and in-memory commit):
      if (
        aborted ||
        options?.signal?.aborted ||
        myEpoch !== consentMutationEpoch
      ) {
        cleanupAiConsentPendingSync(db, pendingPayload);
        return false;
      }

      const latest = get();
      const latestNormalizedUrl = normalizeBackendUrl(latest.apiBaseUrl);
      const stillVerifiedForExactTarget =
        latest.db === db &&
        isAiPrivacyConfigVerifiedForBackend(
          latest.aiPrivacyConfig,
          latest.apiBaseUrl
        ) &&
        latestNormalizedUrl === normalizedUrl &&
        latest.aiPrivacyConfig.providerRouteId === providerRouteId &&
        latest.aiPrivacyConfig.disclosureVersion ===
          CURRENT_AI_DISCLOSURE_VERSION;

      if (!stillVerifiedForExactTarget) {
        cleanupAiConsentPendingSync(db, pendingPayload);
        return false;
      }

      const record = commitAiConsentGrantedSync(
        db,
        {
          backendUrl: normalizedUrl,
          providerRouteId,
          disclosureVersion: CURRENT_AI_DISCLOSURE_VERSION,
        },
        { pendingPayload }
      );

      const valid = isConsentValidForTarget(
        record,
        latest.aiPrivacyConfig,
        latest.apiBaseUrl
      );
      if (!valid) {
        return false;
      }

      set({
        aiConsent: record,
        hasValidAiConsent: true,
        aiConsentRevokePendingSave: false,
      });
      return true;
    } catch {
      // Fail closed on any SQLite failure (e.g. read-only database or active
      // outer transaction during preparation or final commit): leave memory
      // unconsented, never write active authorization, and avoid unhandled rejections.
      if (db && pendingPayload) {
        cleanupAiConsentPendingSync(db, pendingPayload);
      }
      return false;
    } finally {
      options?.signal?.removeEventListener('abort', onAbort);
    }
  },

  revokeAiConsent: async () => {
    const myEpoch = ++consentMutationEpoch;
    const { db } = get();
    const now = new Date();
    const revokedRecord: AiConsentRecord = {
      granted: false,
      backendUrl: null,
      providerRouteId: null,
      disclosureVersion: null,
      updatedAt: now.toISOString(),
    };
    // Update in-memory state immediately so concurrent pending consent grants
    // or in-flight screen guards observe revocation right away.
    // Intentionally preserve device/global quota exhaustion windows so
    // withdrawing and re-granting consent cannot unblock an active quota limit.
    set({
      aiConsent: revokedRecord,
      hasValidAiConsent: false,
    });

    if (
      !db ||
      typeof db.runSync !== 'function' ||
      typeof db.withTransactionSync !== 'function'
    ) {
      if (myEpoch === consentMutationEpoch && get().hasValidAiConsent === false) {
        set({ aiConsentRevokePendingSave: true });
      }
      return false;
    }

    try {
      const persisted = commitAiConsentRevokedSync(db, now);
      if (myEpoch === consentMutationEpoch && get().hasValidAiConsent === false) {
        set({
          aiConsent: persisted,
          aiConsentRevokePendingSave: false,
        });
      }
      return true;
    } catch {
      // Keep in-memory state revoked so current session stops all AI requests,
      // flag unsaved persistence so Settings keeps a clear warning + retry CTA,
      // and return false cleanly without throwing unhandled errors.
      if (myEpoch === consentMutationEpoch && get().hasValidAiConsent === false) {
        set({ aiConsentRevokePendingSave: true });
      }
      return false;
    }
  },

  markDeviceQuotaExhausted: (resetAt) => {
    set({ deviceQuotaExhaustedResetAt: resetAt?.trim() || 'unknown' });
  },

  markGlobalQuotaExhausted: (resetAt) => {
    set({ globalQuotaExhaustedResetAt: resetAt?.trim() || 'unknown' });
  },

  clearDeviceQuotaExhausted: () => {
    set({ deviceQuotaExhaustedResetAt: null });
  },

  clearGlobalQuotaExhausted: () => {
    set({ globalQuotaExhaustedResetAt: null });
  },

  syncQuotaFromResponse: (quota) => {
    set((state) => {
      const nextDeviceResetAt =
        quota.remaining > 0 ? null : quota.resetAt?.trim() || 'unknown';

      // Only touch globalQuotaExhaustedResetAt when the response includes
      // authoritative global quota status; device-only responses must never
      // clear an active global exhaustion block.
      const hasAuthoritativeGlobal =
        quota.globalExhausted !== undefined ||
        quota.globalRemaining !== undefined;
      let nextGlobalResetAt = state.globalQuotaExhaustedResetAt;
      if (hasAuthoritativeGlobal) {
        const isGlobalExhausted =
          quota.globalExhausted === true || quota.globalRemaining === 0;
        nextGlobalResetAt = isGlobalExhausted
          ? quota.resetAt?.trim() || 'unknown'
          : null;
      }

      return {
        deviceQuotaExhaustedResetAt: nextDeviceResetAt,
        globalQuotaExhaustedResetAt: nextGlobalResetAt,
      };
    });
  },

  setSelectedDateKey: (dateKey) => {
    set({ selectedDateKey: dateKey });
  },

  bumpDataVersion: () => {
    set((state) => ({ dataVersion: state.dataVersion + 1 }));
  },
}));
