import type { Context, MiddlewareHandler } from 'hono';
import {
  AI_CONSENT_ROUTE_HEADER,
  AI_DISCLOSURE_VERSION_HEADER,
  CURRENT_AI_DISCLOSURE_VERSION,
  getVerifiedAiProviderRoute,
} from '@calos/shared';
import {
  ApiError,
  resolveEnv,
  type AppBindings,
  type AppVariables,
  type ResolvedEnv,
  type TrustedProxyMode,
} from '../types.js';

export const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type QuotaStoreDurability =
  | 'memory'
  | 'kv_eventual'
  | 'shared_file'
  | 'distributed_atomic';

export interface IpBurstResult {
  allowed: boolean;
  remaining: number;
  resetAt: string;
}

export interface DeviceQuotaResult {
  dailyLimit: number;
  used: number;
  remaining: number;
  resetAt: string;
  globalDailyLimit?: number | null;
  globalUsed?: number;
  globalRemaining?: number;
  globalExhausted?: boolean;
}

export interface DeviceQuotaIncrementResult extends DeviceQuotaResult {
  allowed: boolean;
}

export interface QuotaConsumeResult extends DeviceQuotaIncrementResult {
  deniedReason?: 'device' | 'global';
}

export interface QuotaStore {
  readonly durability: QuotaStoreDurability;
  checkIpBurst(
    ip: string,
    limit: number,
    windowSeconds: number,
    now?: Date
  ): Promise<IpBurstResult>;
  getDeviceQuota(
    deviceId: string,
    dailyLimit: number,
    now?: Date,
    globalDailyLimit?: number | null
  ): Promise<DeviceQuotaResult>;
  checkAndIncrementDeviceQuota(
    deviceId: string,
    dailyLimit: number,
    now?: Date
  ): Promise<DeviceQuotaIncrementResult>;
  /**
   * Atomically check and increment both per-device daily quota and optional
   * global daily hard cap. If either limit is reached, neither counter is
   * incremented.
   */
  checkAndIncrementQuota(
    deviceId: string,
    dailyLimit: number,
    globalDailyLimit: number | null,
    now?: Date
  ): Promise<QuotaConsumeResult>;
}

export function getUtcDateKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function getNextUtcMidnightIso(now: Date): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  ).toISOString();
}

export function getMinuteBucket(
  now: Date,
  windowSeconds: number
): { bucket: number; resetAt: string } {
  const windowMs = windowSeconds * 1000;
  const bucket = Math.floor(now.getTime() / windowMs);
  const resetAt = new Date((bucket + 1) * windowMs).toISOString();
  return { bucket, resetAt };
}

interface CounterEntry {
  count: number;
  expiresAt: number;
}

export class InMemoryQuotaStore implements QuotaStore {
  readonly durability: QuotaStoreDurability = 'memory';
  private readonly ipCounters = new Map<string, CounterEntry>();
  private readonly deviceCounters = new Map<string, CounterEntry>();
  private readonly globalCounters = new Map<string, CounterEntry>();

  private pruneExpired(map: Map<string, CounterEntry>, nowMs: number): void {
    for (const [key, entry] of map.entries()) {
      if (entry.expiresAt <= nowMs) {
        map.delete(key);
      }
    }
  }

  async checkIpBurst(
    ip: string,
    limit: number,
    windowSeconds: number,
    now: Date = new Date()
  ): Promise<IpBurstResult> {
    const nowMs = now.getTime();
    this.pruneExpired(this.ipCounters, nowMs);

    const { bucket, resetAt } = getMinuteBucket(now, windowSeconds);
    const key = `ip:${bucket}:${ip}`;
    const existing = this.ipCounters.get(key);
    const currentCount = existing && existing.expiresAt > nowMs ? existing.count : 0;

    if (currentCount >= limit) {
      return {
        allowed: false,
        remaining: 0,
        resetAt,
      };
    }

    const nextCount = currentCount + 1;
    this.ipCounters.set(key, {
      count: nextCount,
      expiresAt: (bucket + 1) * windowSeconds * 1000,
    });

    return {
      allowed: true,
      remaining: Math.max(0, limit - nextCount),
      resetAt,
    };
  }

  async getDeviceQuota(
    deviceId: string,
    dailyLimit: number,
    now: Date = new Date(),
    globalDailyLimit: number | null = null
  ): Promise<DeviceQuotaResult> {
    const nowMs = now.getTime();
    this.pruneExpired(this.deviceCounters, nowMs);
    this.pruneExpired(this.globalCounters, nowMs);

    const dateKey = getUtcDateKey(now);
    const resetAt = getNextUtcMidnightIso(now);
    const key = `quota:${dateKey}:${deviceId}`;
    const existing = this.deviceCounters.get(key);
    const used = existing && existing.expiresAt > nowMs ? existing.count : 0;

    if (globalDailyLimit !== null) {
      const globalKey = `global:${dateKey}`;
      const existingGlobal = this.globalCounters.get(globalKey);
      const globalUsed =
        existingGlobal && existingGlobal.expiresAt > nowMs ? existingGlobal.count : 0;
      const globalRemaining = Math.max(0, globalDailyLimit - globalUsed);
      return {
        dailyLimit,
        used,
        remaining: Math.max(0, dailyLimit - used),
        resetAt,
        globalDailyLimit,
        globalUsed,
        globalRemaining,
        globalExhausted: globalUsed >= globalDailyLimit,
      };
    }

    return {
      dailyLimit,
      used,
      remaining: Math.max(0, dailyLimit - used),
      resetAt,
    };
  }

  async checkAndIncrementDeviceQuota(
    deviceId: string,
    dailyLimit: number,
    now: Date = new Date()
  ): Promise<DeviceQuotaIncrementResult> {
    return this.checkAndIncrementQuota(deviceId, dailyLimit, null, now);
  }

  async checkAndIncrementQuota(
    deviceId: string,
    dailyLimit: number,
    globalDailyLimit: number | null,
    now: Date = new Date()
  ): Promise<QuotaConsumeResult> {
    const nowMs = now.getTime();
    this.pruneExpired(this.deviceCounters, nowMs);
    this.pruneExpired(this.globalCounters, nowMs);

    const dateKey = getUtcDateKey(now);
    const resetAt = getNextUtcMidnightIso(now);
    const deviceKey = `quota:${dateKey}:${deviceId}`;
    const globalKey = `global:${dateKey}`;

    const existingDevice = this.deviceCounters.get(deviceKey);
    const used = existingDevice && existingDevice.expiresAt > nowMs ? existingDevice.count : 0;

    const existingGlobal = this.globalCounters.get(globalKey);
    const globalUsed =
      existingGlobal && existingGlobal.expiresAt > nowMs ? existingGlobal.count : 0;

    if (globalDailyLimit !== null && globalUsed >= globalDailyLimit) {
      return {
        allowed: false,
        deniedReason: 'global',
        dailyLimit,
        used,
        remaining: Math.max(0, dailyLimit - used),
        resetAt,
        globalDailyLimit,
        globalUsed,
        globalRemaining: 0,
        globalExhausted: true,
      };
    }

    if (used >= dailyLimit) {
      return {
        allowed: false,
        deniedReason: 'device',
        dailyLimit,
        used,
        remaining: 0,
        resetAt,
        ...(globalDailyLimit !== null
          ? {
              globalDailyLimit,
              globalUsed,
              globalRemaining: Math.max(0, globalDailyLimit - globalUsed),
              globalExhausted: globalUsed >= globalDailyLimit,
            }
          : {}),
      };
    }

    const expiresAt = Date.parse(resetAt) + 3_600_000; // 25h retention buffer
    const nextUsed = used + 1;
    this.deviceCounters.set(deviceKey, {
      count: nextUsed,
      expiresAt,
    });

    let nextGlobalUsed = globalUsed;
    if (globalDailyLimit !== null) {
      nextGlobalUsed = globalUsed + 1;
      this.globalCounters.set(globalKey, {
        count: nextGlobalUsed,
        expiresAt,
      });
    }

    return {
      allowed: true,
      dailyLimit,
      used: nextUsed,
      remaining: Math.max(0, dailyLimit - nextUsed),
      resetAt,
      ...(globalDailyLimit !== null
        ? {
            globalDailyLimit,
            globalUsed: nextGlobalUsed,
            globalRemaining: Math.max(0, globalDailyLimit - nextGlobalUsed),
            globalExhausted: nextGlobalUsed >= globalDailyLimit,
          }
        : {}),
    };
  }
}

export class KvQuotaStore implements QuotaStore {
  readonly durability: QuotaStoreDurability = 'kv_eventual';
  private readonly kv: KVNamespace;

  constructor(kv: KVNamespace) {
    this.kv = kv;
  }

  private async readInt(key: string): Promise<number> {
    const raw = await this.kv.get(key);
    if (raw === null) return 0;
    try {
      return parseStrictNonNegativeInt(raw, `kv.${key}`);
    } catch {
      throw new Error(`Corrupt KV quota counter for ${key}`);
    }
  }

  async checkIpBurst(
    ip: string,
    limit: number,
    windowSeconds: number,
    now: Date = new Date()
  ): Promise<IpBurstResult> {
    const { bucket, resetAt } = getMinuteBucket(now, windowSeconds);
    const key = `ip:${bucket}:${ip}`;
    const current = await this.readInt(key);

    if (current >= limit) {
      return {
        allowed: false,
        remaining: 0,
        resetAt,
      };
    }

    const nextCount = current + 1;
    await this.kv.put(key, String(nextCount), {
      expirationTtl: Math.max(120, windowSeconds * 2),
    });

    return {
      allowed: true,
      remaining: Math.max(0, limit - nextCount),
      resetAt,
    };
  }

  async getDeviceQuota(
    deviceId: string,
    dailyLimit: number,
    now: Date = new Date(),
    globalDailyLimit: number | null = null
  ): Promise<DeviceQuotaResult> {
    const dateKey = getUtcDateKey(now);
    const resetAt = getNextUtcMidnightIso(now);
    const key = `quota:${dateKey}:${deviceId}`;
    const used = await this.readInt(key);

    if (globalDailyLimit !== null) {
      const globalUsed = await this.readInt(`global:${dateKey}`);
      return {
        dailyLimit,
        used,
        remaining: Math.max(0, dailyLimit - used),
        resetAt,
        globalDailyLimit,
        globalUsed,
        globalRemaining: Math.max(0, globalDailyLimit - globalUsed),
        globalExhausted: globalUsed >= globalDailyLimit,
      };
    }

    return {
      dailyLimit,
      used,
      remaining: Math.max(0, dailyLimit - used),
      resetAt,
    };
  }

  async checkAndIncrementDeviceQuota(
    deviceId: string,
    dailyLimit: number,
    now: Date = new Date()
  ): Promise<DeviceQuotaIncrementResult> {
    return this.checkAndIncrementQuota(deviceId, dailyLimit, null, now);
  }

  async checkAndIncrementQuota(
    deviceId: string,
    dailyLimit: number,
    globalDailyLimit: number | null,
    now: Date = new Date()
  ): Promise<QuotaConsumeResult> {
    const dateKey = getUtcDateKey(now);
    const resetAt = getNextUtcMidnightIso(now);
    const deviceKey = `quota:${dateKey}:${deviceId}`;
    const globalKey = `global:${dateKey}`;

    const [used, globalUsed] = await Promise.all([
      this.readInt(deviceKey),
      globalDailyLimit !== null ? this.readInt(globalKey) : Promise.resolve(0),
    ]);

    if (globalDailyLimit !== null && globalUsed >= globalDailyLimit) {
      return {
        allowed: false,
        deniedReason: 'global',
        dailyLimit,
        used,
        remaining: Math.max(0, dailyLimit - used),
        resetAt,
        globalDailyLimit,
        globalUsed,
        globalRemaining: 0,
        globalExhausted: true,
      };
    }

    if (used >= dailyLimit) {
      return {
        allowed: false,
        deniedReason: 'device',
        dailyLimit,
        used,
        remaining: 0,
        resetAt,
        ...(globalDailyLimit !== null
          ? {
              globalDailyLimit,
              globalUsed,
              globalRemaining: Math.max(0, globalDailyLimit - globalUsed),
              globalExhausted: globalUsed >= globalDailyLimit,
            }
          : {}),
      };
    }

    const nextUsed = used + 1;
    await this.kv.put(deviceKey, String(nextUsed), {
      expirationTtl: 90_000, // 25 hours
    });

    let nextGlobalUsed = globalUsed;
    if (globalDailyLimit !== null) {
      nextGlobalUsed = globalUsed + 1;
      await this.kv.put(globalKey, String(nextGlobalUsed), {
        expirationTtl: 90_000,
      });
    }

    return {
      allowed: true,
      dailyLimit,
      used: nextUsed,
      remaining: Math.max(0, dailyLimit - nextUsed),
      resetAt,
      ...(globalDailyLimit !== null
        ? {
            globalDailyLimit,
            globalUsed: nextGlobalUsed,
            globalRemaining: Math.max(0, globalDailyLimit - nextGlobalUsed),
            globalExhausted: nextGlobalUsed >= globalDailyLimit,
          }
        : {}),
    };
  }
}

const MAX_SAFE_INT_STR = '9007199254740991';
const CANONICAL_NON_NEG_INT_REGEX = /^(?:0|[1-9]\d*)$/;

const LUA_PARSE_STRICT_SAFE_NON_NEG_INT = `
local MAX_SAFE_INT_STR = '${MAX_SAFE_INT_STR}'
local function parseStrictSafeNonNegInt(raw)
  if type(raw) ~= 'string' then
    return nil
  end
  if raw ~= '0' and not string.match(raw, '^[1-9]%d*$') then
    return nil
  end
  if #raw > #MAX_SAFE_INT_STR or (#raw == #MAX_SAFE_INT_STR and raw > MAX_SAFE_INT_STR) then
    return nil
  end
  local n = tonumber(raw)
  if not n or n < 0 or math.floor(n) ~= n then
    return nil
  end
  return n
end
`.trim();

export const REDIS_ATOMIC_QUOTA_LUA = `
${LUA_PARSE_STRICT_SAFE_NON_NEG_INT}

local dKey = KEYS[1]
local gKey = KEYS[2]
local dLimit = parseStrictSafeNonNegInt(ARGV[1])
local gLimit = parseStrictSafeNonNegInt(ARGV[2])
local ttl = parseStrictSafeNonNegInt(ARGV[3])

if not dLimit or dLimit <= 0 then
  return redis.error_reply('INVALID_DEVICE_LIMIT')
end
if not gLimit then
  return redis.error_reply('INVALID_GLOBAL_LIMIT')
end
if not ttl or ttl <= 0 then
  return redis.error_reply('INVALID_TTL')
end

local rawD = redis.call('GET', dKey)
local dUsed = 0
if rawD ~= false then
  dUsed = parseStrictSafeNonNegInt(rawD)
  if dUsed == nil then
    return redis.error_reply('CORRUPT_DEVICE_COUNTER')
  end
end

local rawG = redis.call('GET', gKey)
local gUsed = 0
if rawG ~= false then
  gUsed = parseStrictSafeNonNegInt(rawG)
  if gUsed == nil then
    return redis.error_reply('CORRUPT_GLOBAL_COUNTER')
  end
end

if gLimit > 0 and gUsed >= gLimit then
  return {0, 2, dUsed, gUsed}
end
if dUsed >= dLimit then
  return {0, 1, dUsed, gUsed}
end

dUsed = redis.call('INCR', dKey)
if dUsed == 1 or redis.call('TTL', dKey) < 0 then
  redis.call('EXPIRE', dKey, ttl)
end
if gLimit > 0 then
  gUsed = redis.call('INCR', gKey)
  if gUsed == 1 or redis.call('TTL', gKey) < 0 then
    redis.call('EXPIRE', gKey, ttl)
  end
end
return {1, 0, dUsed, gUsed}
`.trim();

export const REDIS_ATOMIC_IP_BURST_LUA = `
${LUA_PARSE_STRICT_SAFE_NON_NEG_INT}

local key = KEYS[1]
local limit = parseStrictSafeNonNegInt(ARGV[1])
local ttl = parseStrictSafeNonNegInt(ARGV[2])

if not limit or limit <= 0 then
  return redis.error_reply('INVALID_IP_LIMIT')
end
if not ttl or ttl <= 0 then
  return redis.error_reply('INVALID_TTL')
end

local raw = redis.call('GET', key)
local current = 0
if raw ~= false then
  current = parseStrictSafeNonNegInt(raw)
  if current == nil then
    return redis.error_reply('CORRUPT_IP_COUNTER')
  end
end

if current >= limit then
  return {0, current}
end
local nextCount = redis.call('INCR', key)
if nextCount == 1 or redis.call('TTL', key) < 0 then
  redis.call('EXPIRE', key, ttl)
end
return {1, nextCount}
`.trim();

function parseStrictNonNegativeInt(value: unknown, label: string): number {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0 || Object.is(value, -0)) {
      throw new Error(`Invalid Redis integer for ${label}: ${String(value)}`);
    }
    return value;
  }
  if (typeof value === 'string') {
    if (!CANONICAL_NON_NEG_INT_REGEX.test(value)) {
      throw new Error(`Invalid Redis numeric string for ${label}: ${value}`);
    }
    if (
      value.length > MAX_SAFE_INT_STR.length ||
      (value.length === MAX_SAFE_INT_STR.length && value > MAX_SAFE_INT_STR)
    ) {
      throw new Error(`Out-of-range Redis integer for ${label}: ${value}`);
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 0 || String(parsed) !== value) {
      throw new Error(`Out-of-range Redis integer for ${label}: ${value}`);
    }
    return parsed;
  }
  throw new Error(`Unexpected Redis type for ${label}: ${typeof value}`);
}

function parseStrictOptionalNonNegativeInt(value: unknown, label: string): number {
  if (value === null) {
    return 0;
  }
  return parseStrictNonNegativeInt(value, label);
}

export interface RedisRestQuotaStoreOptions {
  baseUrl: string;
  token: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

/**
 * Concurrency-safe, cross-server, cross-restart quota store using Redis REST
 * (e.g. Upstash Redis REST API) with atomic Lua EVAL scripts and strict
 * fail-closed validation of every returned field.
 */
export class RedisRestQuotaStore implements QuotaStore {
  readonly durability: QuotaStoreDurability = 'distributed_atomic';
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: RedisRestQuotaStoreOptions) {
    this.baseUrl = options.baseUrl.trim().replace(/\/+$/, '');
    this.token = options.token.trim();
    this.timeoutMs = options.timeoutMs ?? 5_000;
    this.fetchFn = options.fetchFn ?? globalThis.fetch;
  }

  private async runCommand(command: string[]): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchFn(this.baseUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(command),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Redis REST HTTP ${response.status}`);
      }

      const body = (await response.json()) as unknown;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error('Malformed Redis REST JSON envelope');
      }
      const envelope = body as { result?: unknown; error?: unknown };
      if (envelope.error !== undefined && envelope.error !== null) {
        throw new Error(`Redis REST error: ${String(envelope.error)}`);
      }
      if (!('result' in envelope)) {
        throw new Error('Redis REST response missing result field');
      }
      return envelope.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async checkIpBurst(
    ip: string,
    limit: number,
    windowSeconds: number,
    now: Date = new Date()
  ): Promise<IpBurstResult> {
    const { bucket, resetAt } = getMinuteBucket(now, windowSeconds);
    const key = `calos:ip:${bucket}:${ip}`;
    const ttl = Math.max(120, windowSeconds * 2);

    const raw = await this.runCommand([
      'EVAL',
      REDIS_ATOMIC_IP_BURST_LUA,
      '1',
      key,
      String(limit),
      String(ttl),
    ]);

    if (!Array.isArray(raw) || raw.length !== 2) {
      throw new Error('Unexpected Redis REST response shape for checkIpBurst');
    }

    const allowedFlag = parseStrictNonNegativeInt(raw[0], 'ipBurst.allowed');
    if (allowedFlag !== 0 && allowedFlag !== 1) {
      throw new Error(`Invalid ipBurst.allowed flag: ${allowedFlag}`);
    }
    const count = parseStrictNonNegativeInt(raw[1], 'ipBurst.count');

    if (allowedFlag === 1) {
      if (count < 1 || count > limit) {
        throw new Error(`Inconsistent ipBurst count when allowed: ${count}/${limit}`);
      }
      return {
        allowed: true,
        remaining: limit - count,
        resetAt,
      };
    }

    if (count < limit) {
      throw new Error(`Inconsistent ipBurst count when denied: ${count}/${limit}`);
    }
    return {
      allowed: false,
      remaining: 0,
      resetAt,
    };
  }

  async getDeviceQuota(
    deviceId: string,
    dailyLimit: number,
    now: Date = new Date(),
    globalDailyLimit: number | null = null
  ): Promise<DeviceQuotaResult> {
    const dateKey = getUtcDateKey(now);
    const resetAt = getNextUtcMidnightIso(now);
    const deviceKey = `calos:quota:${dateKey}:${deviceId}`;

    if (globalDailyLimit !== null) {
      const globalKey = `calos:global:${dateKey}`;
      const raw = await this.runCommand(['MGET', deviceKey, globalKey]);
      if (!Array.isArray(raw) || raw.length !== 2) {
        throw new Error('Unexpected Redis REST response shape for MGET quota');
      }
      const used = parseStrictOptionalNonNegativeInt(raw[0], 'quota.deviceUsed');
      const globalUsed = parseStrictOptionalNonNegativeInt(raw[1], 'quota.globalUsed');
      return {
        dailyLimit,
        used,
        remaining: Math.max(0, dailyLimit - used),
        resetAt,
        globalDailyLimit,
        globalUsed,
        globalRemaining: Math.max(0, globalDailyLimit - globalUsed),
        globalExhausted: globalUsed >= globalDailyLimit,
      };
    }

    const raw = await this.runCommand(['GET', deviceKey]);
    const used = parseStrictOptionalNonNegativeInt(raw, 'quota.deviceUsed');

    return {
      dailyLimit,
      used,
      remaining: Math.max(0, dailyLimit - used),
      resetAt,
    };
  }

  async checkAndIncrementDeviceQuota(
    deviceId: string,
    dailyLimit: number,
    now: Date = new Date()
  ): Promise<DeviceQuotaIncrementResult> {
    return this.checkAndIncrementQuota(deviceId, dailyLimit, null, now);
  }

  async checkAndIncrementQuota(
    deviceId: string,
    dailyLimit: number,
    globalDailyLimit: number | null,
    now: Date = new Date()
  ): Promise<QuotaConsumeResult> {
    const dateKey = getUtcDateKey(now);
    const resetAt = getNextUtcMidnightIso(now);
    const deviceKey = `calos:quota:${dateKey}:${deviceId}`;
    const globalKey = `calos:global:${dateKey}`;

    const raw = await this.runCommand([
      'EVAL',
      REDIS_ATOMIC_QUOTA_LUA,
      '2',
      deviceKey,
      globalKey,
      String(dailyLimit),
      String(globalDailyLimit ?? 0),
      '90000',
    ]);

    if (!Array.isArray(raw) || raw.length !== 4) {
      throw new Error('Unexpected Redis REST response shape for checkAndIncrementQuota');
    }

    const allowedFlag = parseStrictNonNegativeInt(raw[0], 'quota.allowed');
    const denyCode = parseStrictNonNegativeInt(raw[1], 'quota.denyCode');
    const used = parseStrictNonNegativeInt(raw[2], 'quota.deviceUsed');
    const globalUsed = parseStrictNonNegativeInt(raw[3], 'quota.globalUsed');

    if (allowedFlag !== 0 && allowedFlag !== 1) {
      throw new Error(`Invalid quota.allowed flag: ${allowedFlag}`);
    }

    if (allowedFlag === 1) {
      if (denyCode !== 0) {
        throw new Error(`Inconsistent quota.denyCode=${denyCode} when allowed=1`);
      }
      if (used < 1 || used > dailyLimit) {
        throw new Error(`Out-of-range quota.deviceUsed=${used} for limit=${dailyLimit}`);
      }
      if (globalDailyLimit !== null && (globalUsed < 1 || globalUsed > globalDailyLimit)) {
        throw new Error(
          `Out-of-range quota.globalUsed=${globalUsed} for globalLimit=${globalDailyLimit}`
        );
      }

      return {
        allowed: true,
        dailyLimit,
        used,
        remaining: dailyLimit - used,
        resetAt,
        ...(globalDailyLimit !== null
          ? {
              globalDailyLimit,
              globalUsed,
              globalRemaining: globalDailyLimit - globalUsed,
              globalExhausted: globalUsed >= globalDailyLimit,
            }
          : {}),
      };
    }

    // allowedFlag === 0: verify denyCode matches actual counter state
    if (denyCode === 2) {
      if (globalDailyLimit === null || globalUsed < globalDailyLimit) {
        throw new Error(
          `Inconsistent global denial: globalUsed=${globalUsed}, globalLimit=${String(globalDailyLimit)}`
        );
      }
      return {
        allowed: false,
        deniedReason: 'global',
        dailyLimit,
        used,
        remaining: Math.max(0, dailyLimit - used),
        resetAt,
        globalDailyLimit,
        globalUsed,
        globalRemaining: 0,
        globalExhausted: true,
      };
    }

    if (denyCode === 1) {
      if (used < dailyLimit) {
        throw new Error(
          `Inconsistent device denial: deviceUsed=${used}, dailyLimit=${dailyLimit}`
        );
      }
      return {
        allowed: false,
        deniedReason: 'device',
        dailyLimit,
        used,
        remaining: 0,
        resetAt,
        ...(globalDailyLimit !== null
          ? {
              globalDailyLimit,
              globalUsed,
              globalRemaining: Math.max(0, globalDailyLimit - globalUsed),
              globalExhausted: globalUsed >= globalDailyLimit,
            }
          : {}),
      };
    }

    throw new Error(`Invalid quota.denyCode=${denyCode} when allowed=0`);
  }
}

/**
 * Fail-closed guard for real paid AI paths.
 * Refuses to execute paid AI requests unless:
 * 1) Active paid route is a disclosed/verified route (never arbitrary host/model),
 * 2) Account privacy/ZDR terms are explicitly verified (`AI_ACCOUNT_TERMS_VERIFIED=true`),
 * 3) `GLOBAL_DAILY_QUOTA` is explicitly configured (no invented default budget), and
 * 4) A verified distributed atomic shared store is active (`distributed_atomic` only;
 *    file, memory, and eventual KV stores are strictly disallowed for paid AI).
 */
export function assertPaidQuotaReady(resolved: ResolvedEnv, store: QuotaStore): void {
  if (!resolved.isPaidAi) {
    return;
  }

  if (!resolved.verifiedPaidRouteId) {
    throw new ApiError(
      503,
      'AI_ROUTE_UNVERIFIED',
      'Paid AI is disabled because the configured provider host/model is not a disclosed verified route'
    );
  }

  const routeMeta = getVerifiedAiProviderRoute(resolved.verifiedPaidRouteId);
  if (!routeMeta) {
    throw new ApiError(
      503,
      'AI_ROUTE_UNVERIFIED',
      'Paid AI is disabled because the configured provider route is not registered'
    );
  }

  if (
    resolved.expectedDisclosureVersion !== CURRENT_AI_DISCLOSURE_VERSION ||
    (routeMeta.disclosureVersion !== null &&
      routeMeta.disclosureVersion !== CURRENT_AI_DISCLOSURE_VERSION)
  ) {
    throw new ApiError(
      503,
      'AI_DISCLOSURE_VERSION_MISMATCH',
      'Paid AI is disabled because configured AI_DISCLOSURE_VERSION does not match the current disclosure version'
    );
  }

  if (!resolved.aiAccountTermsVerified) {
    throw new ApiError(
      503,
      'AI_TERMS_UNVERIFIED',
      'Paid AI is disabled until provider account privacy and ZDR terms are verified (AI_ACCOUNT_TERMS_VERIFIED=true)'
    );
  }

  if (resolved.globalDailyQuota === null) {
    throw new ApiError(
      503,
      'QUOTA_CONFIG_MISSING',
      'Paid AI is disabled until GLOBAL_DAILY_QUOTA is explicitly configured'
    );
  }

  if (store.durability !== 'distributed_atomic') {
    throw new ApiError(
      503,
      'QUOTA_STORE_UNAVAILABLE',
      'Paid AI requires a verified shared atomic quota store (configure QUOTA_REDIS_REST_URL and QUOTA_REDIS_REST_TOKEN)'
    );
  }
}

/**
 * Enforces that paid AI requests carry exact consent headers matching the
 * backend's active verified provider route and disclosure version. Rejects
 * missing or mismatched headers before consuming quota or calling upstream.
 */
export function assertPaidConsentHeaders(
  c: Context<{ Bindings: AppBindings; Variables: AppVariables }>,
  resolved: ResolvedEnv
): void {
  if (!resolved.isPaidAi) {
    return;
  }
  const routeHeader = c.req.header(AI_CONSENT_ROUTE_HEADER)?.trim();
  const versionHeader = c.req.header(AI_DISCLOSURE_VERSION_HEADER)?.trim();

  if (
    !routeHeader ||
    !versionHeader ||
    routeHeader !== resolved.verifiedPaidRouteId ||
    versionHeader !== resolved.expectedDisclosureVersion ||
    versionHeader !== CURRENT_AI_DISCLOSURE_VERSION
  ) {
    throw new ApiError(
      409,
      'AI_CONSENT_MISMATCH',
      'Missing or mismatched AI consent route or disclosure version for the active backend provider'
    );
  }
}

export function normalizeIp(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'unknown';

  const bracketMatch = trimmed.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketMatch) {
    return bracketMatch[1].toLowerCase();
  }

  const ipv4PortMatch = trimmed.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (ipv4PortMatch) {
    return ipv4PortMatch[1];
  }

  return trimmed.toLowerCase();
}

/**
 * Extract client IP without trusting self-reported headers by default.
 * - 'none' (default): ignores X-Forwarded-For / CF-Connecting-IP / X-Real-IP,
 *   using only the server-observed socket remoteAddress if present.
 * - 'cloudflare': trusts CF-Connecting-IP set by Cloudflare Edge.
 * - 'cloud_run': trusts the RIGHTMOST entry of X-Forwarded-For appended by
 *   Google Front End / Cloud Run (never leftmost client-supplied values, and
 *   never CF-Connecting-IP or X-Real-IP).
 */
export function extractClientIp(
  c: Context<{ Bindings: AppBindings; Variables: AppVariables }>,
  trustedProxyMode?: TrustedProxyMode
): string {
  const mode = trustedProxyMode ?? resolveEnv(c.env).trustedProxyMode;

  if (mode === 'cloudflare') {
    const cfIp = c.req.header('CF-Connecting-IP');
    if (cfIp?.trim()) return normalizeIp(cfIp);
    return 'unknown';
  }

  if (mode === 'cloud_run') {
    const rawXff = c.req.header('X-Forwarded-For');
    if (rawXff) {
      const parts = rawXff
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      if (parts.length > 0) {
        return normalizeIp(parts[parts.length - 1]);
      }
    }
    const remote = c.get('remoteAddress');
    if (remote?.trim()) return normalizeIp(remote);
    return 'unknown';
  }

  const remote = c.get('remoteAddress');
  if (remote?.trim()) return normalizeIp(remote);
  return 'untrusted';
}

export function requireDeviceId(): MiddlewareHandler<{
  Bindings: AppBindings;
  Variables: AppVariables;
}> {
  return async (c, next) => {
    const deviceId = c.req.header('X-Device-Id')?.trim();
    if (!deviceId || !UUID_V4_REGEX.test(deviceId)) {
      return c.json(
        {
          error: {
            code: 'INVALID_DEVICE_ID',
            message: 'X-Device-Id header must be a valid UUID v4',
          },
        },
        400
      );
    }

    c.set('deviceId', deviceId.toLowerCase());
    await next();
  };
}

export function ipBurstGuard(
  getQuotaStore: (env: AppBindings) => QuotaStore
): MiddlewareHandler<{
  Bindings: AppBindings;
  Variables: AppVariables;
}> {
  return async (c, next) => {
    const env = resolveEnv(c.env);
    const ip = extractClientIp(c, env.trustedProxyMode);
    c.set('clientIp', ip);

    const store = getQuotaStore(c.env ?? {});
    assertPaidQuotaReady(env, store);
    assertPaidConsentHeaders(c, env);

    let burst: IpBurstResult;
    try {
      burst = await store.checkIpBurst(ip, env.ipBurstLimit, 60);
    } catch {
      throw new ApiError(
        503,
        'QUOTA_STORE_UNAVAILABLE',
        'Shared quota service unavailable; request stopped safely'
      );
    }

    if (!burst.allowed) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((Date.parse(burst.resetAt) - Date.now()) / 1000)
      );
      c.header('Retry-After', String(retryAfterSeconds));
      return c.json(
        {
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many requests from this IP. Please slow down and try again.',
            details: {
              resetAt: burst.resetAt,
            },
          },
        },
        429
      );
    }

    await next();
  };
}
