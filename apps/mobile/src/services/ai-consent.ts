import {
  CURRENT_AI_DISCLOSURE_VERSION,
  getAppDisclosedAiProviderRoute,
  isAppDisclosedAiProviderRouteId,
  normalizeBackendUrl,
  type AppDisclosedAiProviderRouteId,
  type Locale,
  type VerifiedAiProviderRouteId,
} from '@calos/shared';
import type { DbClient } from '../db/client';
import {
  deleteAppMetaIfValueSync,
  deleteAppMetaSync,
  getAppMeta,
  setAppMeta,
  setAppMetaSync,
} from '../db/repositories/profileRepo';

export const AI_CONSENT_META_KEY = 'ai_consent';
/**
 * Non-authorizing preparation staging key. Never read as consent by
 * `loadAiConsent` and never touches `AI_CONSENT_META_KEY`, so cancelled,
 * interrupted, or read-only failed preparations can never leave an active
 * authorization or overwrite prior valid consent, newer grants, or revocations.
 */
export const AI_CONSENT_PENDING_META_KEY = 'ai_consent_pending';

let pendingNonceCounter = 0;

export interface VerifiedAiPrivacyConfig {
  /** Exact normalized backend URL explicitly verified for this build. */
  verifiedBackendUrl: string | null;
  /** Registered provider route ID that has verified app-side disclosure. */
  providerRouteId: AppDisclosedAiProviderRouteId | null;
  providerDisplayNameZh: string | null;
  providerDisplayNameEn: string | null;
  /** Must match CURRENT_AI_DISCLOSURE_VERSION for real AI to be enabled. */
  disclosureVersion: string | null;
  /** Must be explicitly true after verifying OpenRouter/provider account toggles. */
  accountTermsVerified: boolean;
}

export interface AiConsentRecord {
  granted: boolean;
  backendUrl: string | null;
  providerRouteId: AppDisclosedAiProviderRouteId | null;
  disclosureVersion: string | null;
  updatedAt: string;
}

export interface AiPrivacyEnvInput {
  EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL?: string;
  EXPO_PUBLIC_AI_PROVIDER_ROUTE?: string;
  EXPO_PUBLIC_AI_DISCLOSURE_VERSION?: string;
  EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED?: string;
}

/**
 * Read build-time EXPO_PUBLIC_* variables using Expo's static
 * `process.env.EXPO_PUBLIC_*` dot-access syntax so `babel-preset-expo`
 * inlines them into iOS and Android production bundles.
 * Intentionally does NOT fall back to `EXPO_PUBLIC_API_BASE_URL`: an ordinary
 * API URL must never be auto-treated as a verified consent-bound backend URL.
 */
export function readBuildAiPrivacyEnv(): AiPrivacyEnvInput {
  return {
    EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL:
      process.env.EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL,
    EXPO_PUBLIC_AI_PROVIDER_ROUTE:
      process.env.EXPO_PUBLIC_AI_PROVIDER_ROUTE,
    EXPO_PUBLIC_AI_DISCLOSURE_VERSION:
      process.env.EXPO_PUBLIC_AI_DISCLOSURE_VERSION,
    EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED:
      process.env.EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED,
  };
}

/**
 * Resolve build-time AI privacy configuration strictly from app-disclosed
 * verified route IDs and explicit verification flags. Arbitrary non-empty
 * provider names, routes without verified app disclosure (e.g. google_gemini_api),
 * and unverified general API URLs are never accepted to unlock paid AI.
 */
export function resolveAiPrivacyConfig(
  env?: AiPrivacyEnvInput
): VerifiedAiPrivacyConfig {
  const source = env ?? readBuildAiPrivacyEnv();
  const route = getAppDisclosedAiProviderRoute(
    source.EXPO_PUBLIC_AI_PROVIDER_ROUTE
  );
  const verifiedBackendUrl = normalizeBackendUrl(
    source.EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL
  );
  const rawVersion = source.EXPO_PUBLIC_AI_DISCLOSURE_VERSION?.trim();
  const disclosureVersion =
    rawVersion && rawVersion.length > 0 ? rawVersion : null;
  const accountTermsVerified =
    source.EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED?.trim().toLowerCase() ===
    'true';

  return {
    verifiedBackendUrl,
    providerRouteId:
      route && isAppDisclosedAiProviderRouteId(route.routeId)
        ? route.routeId
        : null,
    providerDisplayNameZh: route?.displayNameZh ?? null,
    providerDisplayNameEn: route?.displayNameEn ?? null,
    disclosureVersion,
    accountTermsVerified,
  };
}

export function getProviderDisplayName(
  config: VerifiedAiPrivacyConfig,
  locale: Locale = 'zh-TW'
): string | null {
  if (!isAppDisclosedAiProviderRouteId(config.providerRouteId)) {
    return null;
  }
  return locale === 'en'
    ? config.providerDisplayNameEn
    : config.providerDisplayNameZh;
}

/**
 * Real AI is only eligible for consent and transmission when:
 * 1) Provider account privacy/ZDR terms are explicitly verified (`true`),
 * 2) A registered provider route ID with verified app-side disclosure is configured,
 * 3) Configured disclosure version matches both CURRENT_AI_DISCLOSURE_VERSION
 *    and the route's audited disclosure version, and
 * 4) The active backend URL exactly matches the explicitly verified backend URL.
 */
export function isAiPrivacyConfigVerifiedForBackend(
  config: VerifiedAiPrivacyConfig | null | undefined,
  currentApiBaseUrl: string | null | undefined
): boolean {
  if (!config || !config.accountTermsVerified) {
    return false;
  }
  const route = getAppDisclosedAiProviderRoute(config.providerRouteId);
  if (!route) {
    return false;
  }
  if (
    config.disclosureVersion !== CURRENT_AI_DISCLOSURE_VERSION ||
    config.disclosureVersion !== route.disclosureVersion
  ) {
    return false;
  }
  if (!config.verifiedBackendUrl) {
    return false;
  }
  const normalizedCurrent = normalizeBackendUrl(currentApiBaseUrl);
  if (!normalizedCurrent) {
    return false;
  }
  return normalizedCurrent === config.verifiedBackendUrl;
}

/**
 * Strictly parse stored consent JSON. Legacy records missing backendUrl,
 * app-disclosed providerRouteId, or disclosureVersion are rejected (returned
 * as null) so outdated or undisclosed consent never authorizes transmission.
 */
export function parseAiConsentRecord(
  raw: string | null | undefined
): AiConsentRecord | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<AiConsentRecord> & {
      status?: unknown;
      pending?: unknown;
    };
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.pending === true ||
      parsed.status === 'pending' ||
      typeof parsed.granted !== 'boolean' ||
      typeof parsed.updatedAt !== 'string' ||
      parsed.updatedAt.trim().length === 0
    ) {
      return null;
    }

    if (!parsed.granted) {
      return {
        granted: false,
        backendUrl: null,
        providerRouteId: null,
        disclosureVersion: null,
        updatedAt: parsed.updatedAt,
      };
    }

    const normalizedUrl = normalizeBackendUrl(parsed.backendUrl);
    if (
      !normalizedUrl ||
      !isAppDisclosedAiProviderRouteId(parsed.providerRouteId) ||
      typeof parsed.disclosureVersion !== 'string' ||
      parsed.disclosureVersion.trim().length === 0
    ) {
      return null;
    }

    return {
      granted: true,
      backendUrl: normalizedUrl,
      providerRouteId: parsed.providerRouteId,
      disclosureVersion: parsed.disclosureVersion.trim(),
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Consent is valid only when:
 * 1) The build config is verified for the active backend URL,
 * 2) The user explicitly granted consent (`granted === true`), and
 * 3) Stored backendUrl, app-disclosed providerRouteId, and disclosureVersion
 *    all exactly match the active backend URL, verified provider route, and
 *    current disclosure version.
 */
export function isConsentValidForTarget(
  record: AiConsentRecord | null | undefined,
  config: VerifiedAiPrivacyConfig | null | undefined,
  currentApiBaseUrl: string | null | undefined
): boolean {
  if (!isAiPrivacyConfigVerifiedForBackend(config, currentApiBaseUrl)) {
    return false;
  }
  if (!record || record.granted !== true || !config) {
    return false;
  }
  if (!isAppDisclosedAiProviderRouteId(record.providerRouteId)) {
    return false;
  }
  const normalizedCurrent = normalizeBackendUrl(currentApiBaseUrl);
  return (
    record.backendUrl === normalizedCurrent &&
    record.providerRouteId === config.providerRouteId &&
    record.disclosureVersion === CURRENT_AI_DISCLOSURE_VERSION
  );
}

export async function loadAiConsent(db: DbClient): Promise<AiConsentRecord | null> {
  const raw = await getAppMeta(db, AI_CONSENT_META_KEY);
  return parseAiConsentRecord(raw);
}

export interface PreparedAiConsentGrant {
  pendingPayload: string;
  backendUrl: string;
  providerRouteId: AppDisclosedAiProviderRouteId;
  disclosureVersion: typeof CURRENT_AI_DISCLOSURE_VERSION;
}

function validateGrantParams(params: {
  backendUrl: string;
  providerRouteId: VerifiedAiProviderRouteId;
  disclosureVersion: string;
}): {
  normalizedUrl: string;
  providerRouteId: AppDisclosedAiProviderRouteId;
} {
  const normalizedUrl = normalizeBackendUrl(params.backendUrl);
  if (!normalizedUrl) {
    throw new Error('Cannot grant AI consent without a valid backend URL');
  }
  if (!isAppDisclosedAiProviderRouteId(params.providerRouteId)) {
    throw new Error(
      'Cannot grant AI consent for a provider route without verified app disclosure'
    );
  }
  if (params.disclosureVersion.trim() !== CURRENT_AI_DISCLOSURE_VERSION) {
    throw new Error('Cannot grant AI consent for an outdated disclosure version');
  }
  return {
    normalizedUrl,
    providerRouteId: params.providerRouteId,
  };
}

/**
 * Phase 1 (async, strictly non-authorizing): stage grant intent under
 * `ai_consent_pending` without touching `ai_consent`. Even if this write is
 * delayed, cancelled, interrupted, or followed by a read-only database failure,
 * `loadAiConsent` never treats this staging key as valid authorization.
 */
export async function prepareAiConsentGrant(
  db: DbClient,
  params: {
    backendUrl: string;
    providerRouteId: VerifiedAiProviderRouteId;
    disclosureVersion: string;
  },
  now: Date = new Date()
): Promise<PreparedAiConsentGrant> {
  const { normalizedUrl, providerRouteId } = validateGrantParams(params);
  const nonce = `${now.getTime()}-${++pendingNonceCounter}-${Math.random().toString(36).slice(2, 10)}`;
  const pendingPayload = JSON.stringify({
    status: 'pending',
    granted: false,
    backendUrl: normalizedUrl,
    providerRouteId,
    disclosureVersion: CURRENT_AI_DISCLOSURE_VERSION,
    nonce,
    updatedAt: now.toISOString(),
  });
  await setAppMeta(db, AI_CONSENT_PENDING_META_KEY, pendingPayload);
  return {
    pendingPayload,
    backendUrl: normalizedUrl,
    providerRouteId,
    disclosureVersion: CURRENT_AI_DISCLOSURE_VERSION,
  };
}

/**
 * Best-effort synchronous cleanup of a non-authorizing pending staging entry.
 * Only deletes if the exact payload matches so an older cancelled grant never
 * removes a newer in-flight preparation; ignores read-only/storage errors
 * because the staging key has zero authorizing power.
 */
export function cleanupAiConsentPendingSync(
  db: DbClient,
  pendingPayload: string
): void {
  if (
    typeof db.runSync !== 'function' ||
    typeof db.withTransactionSync !== 'function'
  ) {
    return;
  }
  try {
    db.withTransactionSync(() => {
      deleteAppMetaIfValueSync(db, AI_CONSENT_PENDING_META_KEY, pendingPayload);
    });
  } catch {
    // Pending staging key is non-authorizing; skipping cleanup on read-only or
    // active outer transaction is safe and never interferes with other work.
  }
}

/**
 * Phase 2 (synchronous standalone transaction commit): persist active consent
 * with zero async yield points so no cancellation, revocation, or URL switch
 * can interleave between final verification and SQLite durability. Requires
 * standalone `withTransactionSync` and refuses to commit inside an outer
 * transaction so rollback of unrelated work can never undo a reported commit.
 */
export function commitAiConsentGrantedSync(
  db: DbClient,
  params: {
    backendUrl: string;
    providerRouteId: VerifiedAiProviderRouteId;
    disclosureVersion: string;
  },
  options?: {
    pendingPayload?: string;
    now?: Date;
  }
): AiConsentRecord {
  if (
    typeof db.runSync !== 'function' ||
    typeof db.withTransactionSync !== 'function'
  ) {
    throw new Error(
      'Independent synchronous SQLite transaction support is required to grant AI consent'
    );
  }
  const { normalizedUrl, providerRouteId } = validateGrantParams(params);
  const record: AiConsentRecord = {
    granted: true,
    backendUrl: normalizedUrl,
    providerRouteId,
    disclosureVersion: CURRENT_AI_DISCLOSURE_VERSION,
    updatedAt: (options?.now ?? new Date()).toISOString(),
  };

  db.withTransactionSync(() => {
    setAppMetaSync(db, AI_CONSENT_META_KEY, JSON.stringify(record));
    if (options?.pendingPayload) {
      deleteAppMetaIfValueSync(
        db,
        AI_CONSENT_PENDING_META_KEY,
        options.pendingPayload
      );
    } else {
      deleteAppMetaSync(db, AI_CONSENT_PENDING_META_KEY);
    }
  });

  return record;
}

export async function saveAiConsentGranted(
  db: DbClient,
  params: {
    backendUrl: string;
    providerRouteId: VerifiedAiProviderRouteId;
    disclosureVersion: string;
  },
  now: Date = new Date()
): Promise<AiConsentRecord> {
  return commitAiConsentGrantedSync(db, params, { now });
}

export function commitAiConsentRevokedSync(
  db: DbClient,
  now: Date = new Date()
): AiConsentRecord {
  if (
    typeof db.runSync !== 'function' ||
    typeof db.withTransactionSync !== 'function'
  ) {
    throw new Error(
      'Independent synchronous SQLite transaction support is required to revoke AI consent'
    );
  }
  const record: AiConsentRecord = {
    granted: false,
    backendUrl: null,
    providerRouteId: null,
    disclosureVersion: null,
    updatedAt: now.toISOString(),
  };
  db.withTransactionSync(() => {
    setAppMetaSync(db, AI_CONSENT_META_KEY, JSON.stringify(record));
    deleteAppMetaSync(db, AI_CONSENT_PENDING_META_KEY);
  });
  return record;
}

export async function saveAiConsentRevoked(
  db: DbClient,
  now: Date = new Date()
): Promise<AiConsentRecord> {
  return commitAiConsentRevokedSync(db, now);
}

/**
 * Returns true while a quota exhaustion window is still active
 * (until resetAt passes, or for the session if resetAt was not supplied).
 */
export function isQuotaExhaustedActive(
  quotaExhaustedResetAt: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!quotaExhaustedResetAt) {
    return false;
  }
  if (quotaExhaustedResetAt === 'unknown') {
    return true;
  }
  const parsed = Date.parse(quotaExhaustedResetAt);
  if (!Number.isFinite(parsed)) {
    return true;
  }
  return nowMs < parsed;
}

export type ActiveQuotaBlockScope = 'global' | 'device' | null;

export function getActiveQuotaBlock(
  deviceQuotaResetAt: string | null | undefined,
  globalQuotaResetAt: string | null | undefined,
  nowMs: number = Date.now()
): ActiveQuotaBlockScope {
  if (isQuotaExhaustedActive(globalQuotaResetAt, nowMs)) {
    return 'global';
  }
  if (isQuotaExhaustedActive(deviceQuotaResetAt, nowMs)) {
    return 'device';
  }
  return null;
}

export function isAnyQuotaExhausted(
  deviceQuotaResetAt: string | null | undefined,
  globalQuotaResetAt: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  return getActiveQuotaBlock(deviceQuotaResetAt, globalQuotaResetAt, nowMs) !== null;
}
