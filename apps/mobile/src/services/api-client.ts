import {
  AI_CONSENT_ROUTE_HEADER,
  AI_DISCLOSURE_VERSION_HEADER,
  ApiErrorResponseSchema,
  CURRENT_AI_DISCLOSURE_VERSION,
  FoodAnalysisResponseSchema,
  HealthResponseSchema,
  LabelAnalysisResponseSchema,
  PhotoAnalysisResponseSchema,
  QuotaResponseSchema,
  isAppDisclosedAiProviderRouteId,
  type AnalyzeLabelRequest,
  type AnalyzePhotoRequest,
  type AnalyzeRefineRequest,
  type AnalyzeTextRequest,
  type FoodAnalysisResponse,
  type HealthResponse,
  type LabelAnalysisResponse,
  type MealSourceType,
  type PhotoAnalysisResponse,
  type QuotaResponse,
  type SourceKind,
  type VerifiedAiProviderRouteId,
} from '@calos/shared';

export type ApiClientErrorCode =
  | 'CONSENT_REQUIRED'
  | 'CONSENT_MISMATCH'
  | 'OFFLINE'
  | 'TIMEOUT'
  | 'PAYLOAD_TOO_LARGE'
  | 'QUOTA_EXCEEDED'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'VALIDATION_ERROR';

export interface ApiClientErrorOptions {
  status?: number;
  resetAt?: string;
  details?: unknown;
  cause?: unknown;
}

export class ApiClientError extends Error {
  readonly code: ApiClientErrorCode;
  readonly status?: number;
  readonly resetAt?: string;
  readonly details?: unknown;

  constructor(
    code: ApiClientErrorCode,
    message: string,
    options?: ApiClientErrorOptions
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = options?.status;
    this.resetAt = options?.resetAt;
    this.details = options?.details;
    if (options?.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

export interface ApiClientConfig {
  apiBaseUrl: string;
  deviceId: string;
  /**
   * Must be explicitly `true` before sending any meal data or device ID
   * (photo, label, text, refine, or quota check). Fail-closed when false/omitted.
   */
  aiConsentGranted?: boolean;
  /** Verified provider route ID bound to the user's consent (required for remote backends). */
  aiProviderRouteId?: VerifiedAiProviderRouteId | null;
  /** Disclosure version bound to the user's consent (required for remote backends). */
  aiDisclosureVersion?: string | null;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
}

export const DEFAULT_API_TIMEOUT_MS = 30_000;

export function resolveRefineSourceKind(
  sourceType: MealSourceType,
  hasPhoto: boolean
): SourceKind {
  if (
    sourceType === 'photo_food' ||
    sourceType === 'photo_label' ||
    sourceType === 'text_ai'
  ) {
    return sourceType;
  }
  return hasPhoto ? 'photo_food' : 'text_ai';
}

function isLocalhostBaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  } catch {
    return false;
  }
}

function extractResetAt(details: unknown): string | undefined {
  if (
    details &&
    typeof details === 'object' &&
    'resetAt' in details &&
    typeof (details as { resetAt?: unknown }).resetAt === 'string'
  ) {
    return (details as { resetAt: string }).resetAt;
  }
  return undefined;
}

export function extractQuotaErrorScope(
  error: ApiClientError
): 'global' | 'device' {
  if (
    error.details &&
    typeof error.details === 'object' &&
    'scope' in error.details &&
    (error.details as { scope?: unknown }).scope === 'global'
  ) {
    return 'global';
  }
  return 'device';
}

export function mapHttpErrorToApiClientError(
  status: number,
  body?: unknown
): ApiClientError {
  const parsedBody = ApiErrorResponseSchema.safeParse(body);
  const apiError = parsedBody.success ? parsedBody.data.error : null;
  const serverCode = apiError?.code;
  const serverMessage = apiError?.message ?? `Request failed with HTTP ${status}`;
  const details = apiError?.details;
  const resetAt = extractResetAt(details);

  if (status === 409 && serverCode === 'AI_CONSENT_MISMATCH') {
    return new ApiClientError('CONSENT_MISMATCH', serverMessage, {
      status,
      details,
    });
  }

  if (status === 413 || serverCode === 'PAYLOAD_TOO_LARGE') {
    return new ApiClientError('PAYLOAD_TOO_LARGE', serverMessage, {
      status,
      details,
    });
  }

  if (status === 429) {
    if (serverCode === 'QUOTA_EXCEEDED' || serverCode === 'GLOBAL_QUOTA_EXCEEDED') {
      const normalizedDetails =
        serverCode === 'GLOBAL_QUOTA_EXCEEDED'
          ? {
              ...(details && typeof details === 'object' ? details : {}),
              scope: 'global',
            }
          : details;
      return new ApiClientError('QUOTA_EXCEEDED', serverMessage, {
        status,
        resetAt,
        details: normalizedDetails,
      });
    }
    return new ApiClientError('RATE_LIMITED', serverMessage, {
      status,
      resetAt,
      details,
    });
  }

  if (status === 400 || status === 422 || serverCode === 'VALIDATION_ERROR') {
    return new ApiClientError('VALIDATION_ERROR', serverMessage, {
      status,
      details,
    });
  }

  if (status === 504 || serverCode === 'UPSTREAM_TIMEOUT') {
    return new ApiClientError('TIMEOUT', serverMessage, {
      status,
      details,
    });
  }

  return new ApiClientError('SERVER_ERROR', serverMessage, {
    status,
    details,
  });
}

export function mapFetchExceptionToApiClientError(error: unknown): ApiClientError {
  if (error instanceof ApiClientError) {
    return error;
  }

  if (
    error &&
    typeof error === 'object' &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  ) {
    return new ApiClientError('TIMEOUT', 'Request timed out', {
      cause: error,
    });
  }

  if (error instanceof Error) {
    const lower = error.message.toLowerCase();
    if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('abort')) {
      return new ApiClientError('TIMEOUT', error.message, { cause: error });
    }
    return new ApiClientError('OFFLINE', error.message, { cause: error });
  }

  return new ApiClientError('OFFLINE', 'Network request failed', {
    cause: error,
  });
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function requestJson<T>(
  config: ApiClientConfig,
  path: string,
  init: {
    method: 'GET' | 'POST';
    body?: unknown;
    includeDeviceId?: boolean;
    requiresConsent?: boolean;
  },
  parseResponse: (data: unknown) => T
): Promise<T> {
  if (init.requiresConsent !== false) {
    if (config.aiConsentGranted !== true) {
      throw new ApiClientError(
        'CONSENT_REQUIRED',
        'User consent is required before sending meal data or device ID to the AI service'
      );
    }
    if (!isLocalhostBaseUrl(config.apiBaseUrl)) {
      if (
        !isAppDisclosedAiProviderRouteId(config.aiProviderRouteId) ||
        config.aiDisclosureVersion?.trim() !== CURRENT_AI_DISCLOSURE_VERSION
      ) {
        throw new ApiClientError(
          'CONSENT_REQUIRED',
          'Verified app-disclosed AI provider route and current disclosure version are required before sending data to a remote backend'
        );
      }
    }
  }

  const timeoutMs = config.timeoutMs ?? DEFAULT_API_TIMEOUT_MS;
  const fetchFn = config.fetchFn ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (config.signal) {
    if (config.signal.aborted) {
      clearTimeout(timer);
      throw new ApiClientError('TIMEOUT', 'Request was cancelled');
    }
    config.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const headers: Record<string, string> = {};
  if (init.includeDeviceId !== false) {
    headers['X-Device-Id'] = config.deviceId;
  }
  if (init.requiresConsent !== false) {
    if (isAppDisclosedAiProviderRouteId(config.aiProviderRouteId)) {
      headers[AI_CONSENT_ROUTE_HEADER] = config.aiProviderRouteId;
    }
    if (config.aiDisclosureVersion?.trim()) {
      headers[AI_DISCLOSURE_VERSION_HEADER] = config.aiDisclosureVersion.trim();
    }
  }
  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    const response = await fetchFn(`${normalizeBaseUrl(config.apiBaseUrl)}${path}`, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });

    let json: unknown = undefined;
    try {
      json = await response.json();
    } catch {
      json = undefined;
    }

    if (!response.ok) {
      throw mapHttpErrorToApiClientError(response.status, json);
    }

    try {
      return parseResponse(json);
    } catch (parseError) {
      throw new ApiClientError(
        'SERVER_ERROR',
        'Invalid response format from server',
        { status: response.status, cause: parseError }
      );
    }
  } catch (error) {
    throw mapFetchExceptionToApiClientError(error);
  } finally {
    clearTimeout(timer);
    if (config.signal) {
      config.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function analyzePhoto(
  config: ApiClientConfig,
  payload: AnalyzePhotoRequest
): Promise<PhotoAnalysisResponse> {
  return requestJson(
    config,
    '/api/v1/analyze/photo',
    { method: 'POST', body: payload },
    (data) => PhotoAnalysisResponseSchema.parse(data)
  );
}

export async function analyzeLabel(
  config: ApiClientConfig,
  payload: AnalyzeLabelRequest
): Promise<LabelAnalysisResponse> {
  return requestJson(
    config,
    '/api/v1/analyze/label',
    { method: 'POST', body: payload },
    (data) => LabelAnalysisResponseSchema.parse(data)
  );
}

export async function analyzeText(
  config: ApiClientConfig,
  payload: AnalyzeTextRequest
): Promise<FoodAnalysisResponse> {
  return requestJson(
    config,
    '/api/v1/analyze/text',
    { method: 'POST', body: payload },
    (data) => FoodAnalysisResponseSchema.parse(data)
  );
}

export async function analyzeRefine(
  config: ApiClientConfig,
  payload: AnalyzeRefineRequest
): Promise<FoodAnalysisResponse> {
  return requestJson(
    config,
    '/api/v1/analyze/refine',
    { method: 'POST', body: payload },
    (data) => FoodAnalysisResponseSchema.parse(data)
  );
}

export async function fetchQuota(
  config: ApiClientConfig
): Promise<QuotaResponse> {
  return requestJson(
    config,
    '/api/v1/quota',
    { method: 'GET' },
    (data) => QuotaResponseSchema.parse(data)
  );
}

export async function fetchHealth(
  apiBaseUrl: string,
  options?: { timeoutMs?: number; fetchFn?: typeof fetch }
): Promise<HealthResponse> {
  return requestJson(
    {
      apiBaseUrl,
      deviceId: '',
      timeoutMs: options?.timeoutMs ?? 8_000,
      fetchFn: options?.fetchFn,
    },
    '/api/v1/health',
    { method: 'GET', includeDeviceId: false, requiresConsent: false },
    (data) => HealthResponseSchema.parse(data)
  );
}
