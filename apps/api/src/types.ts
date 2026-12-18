export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
export type AiProviderSetting = 'auto' | 'gemini' | 'openai_compatible' | 'mock';
export type AiMode = 'gemini' | 'openai_compatible' | 'mock';

export interface AppBindings {
  AI_PROVIDER?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_THINKING_LEVEL?: string;
  OPENAI_BASE_URL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  MOCK_AI?: string;
  MOCK_DELAY_MS?: string;
  DAILY_QUOTA?: string;
  IP_BURST_LIMIT?: string;
  PORT?: string;
  QUOTA_KV?: KVNamespace;
}

export interface AppVariables {
  parsedBody?: unknown;
  deviceId?: string;
  clientIp?: string;
}

export interface ResolvedEnv {
  mode: AiMode;
  aiProvider: AiProviderSetting;
  isMock: boolean;
  model: string;
  geminiApiKey: string | undefined;
  geminiModel: string;
  thinkingLevel: ThinkingLevel;
  openaiBaseUrl: string;
  openaiApiKey: string | undefined;
  openaiModel: string;
  mockDelayMs: number;
  dailyQuota: number;
  ipBurstLimit: number;
}

const VALID_THINKING_LEVELS: ReadonlySet<ThinkingLevel> = new Set([
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
]);

const VALID_AI_PROVIDERS: ReadonlySet<AiProviderSetting> = new Set([
  'auto',
  'gemini',
  'openai_compatible',
  'mock',
]);

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  } catch {
    return false;
  }
}

export function resolveEnv(env?: Partial<AppBindings>): ResolvedEnv {
  const rawProvider = env?.AI_PROVIDER?.trim().toLowerCase() as
    | AiProviderSetting
    | undefined;
  const aiProvider: AiProviderSetting =
    rawProvider && VALID_AI_PROVIDERS.has(rawProvider) ? rawProvider : 'auto';

  const mockAiFlag = env?.MOCK_AI?.trim().toLowerCase() === 'true';

  const geminiApiKey = env?.GEMINI_API_KEY?.trim() || undefined;
  const geminiModel = env?.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';

  const openaiBaseUrl = env?.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1';
  const openaiApiKey = env?.OPENAI_API_KEY?.trim() || undefined;
  const openaiModel = env?.OPENAI_MODEL?.trim() || 'gpt-4o-mini';

  let mode: AiMode;
  if (mockAiFlag || aiProvider === 'mock') {
    mode = 'mock';
  } else if (aiProvider === 'openai_compatible') {
    mode = openaiApiKey || isLocalhostUrl(openaiBaseUrl) ? 'openai_compatible' : 'mock';
  } else if (aiProvider === 'gemini') {
    mode = geminiApiKey ? 'gemini' : 'mock';
  } else {
    // 'auto'
    if (openaiApiKey) {
      mode = 'openai_compatible';
    } else if (geminiApiKey) {
      mode = 'gemini';
    } else {
      mode = 'mock';
    }
  }

  const rawThinking = env?.GEMINI_THINKING_LEVEL?.trim().toLowerCase() as
    | ThinkingLevel
    | undefined;
  const thinkingLevel: ThinkingLevel =
    rawThinking && VALID_THINKING_LEVELS.has(rawThinking) ? rawThinking : 'low';

  return {
    mode,
    aiProvider,
    isMock: mode === 'mock',
    model: mode === 'openai_compatible' ? openaiModel : geminiModel,
    geminiApiKey,
    geminiModel,
    thinkingLevel,
    openaiBaseUrl,
    openaiApiKey,
    openaiModel,
    mockDelayMs: parseNonNegativeInt(env?.MOCK_DELAY_MS, 600),
    dailyQuota: parsePositiveInt(env?.DAILY_QUOTA, 30),
    ipBurstLimit: parsePositiveInt(env?.IP_BURST_LIMIT, 15),
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
