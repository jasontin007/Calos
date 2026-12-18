import type { Context, MiddlewareHandler } from 'hono';
import { resolveEnv, type AppBindings, type AppVariables } from '../types.js';

export const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
}

export interface DeviceQuotaIncrementResult extends DeviceQuotaResult {
  allowed: boolean;
}

export interface QuotaStore {
  checkIpBurst(
    ip: string,
    limit: number,
    windowSeconds: number,
    now?: Date
  ): Promise<IpBurstResult>;
  getDeviceQuota(
    deviceId: string,
    dailyLimit: number,
    now?: Date
  ): Promise<DeviceQuotaResult>;
  checkAndIncrementDeviceQuota(
    deviceId: string,
    dailyLimit: number,
    now?: Date
  ): Promise<DeviceQuotaIncrementResult>;
}

export function getUtcDateKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function getNextUtcMidnightIso(now: Date): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  ).toISOString();
}

function getMinuteBucket(now: Date, windowSeconds: number): { bucket: number; resetAt: string } {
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
  private readonly ipCounters = new Map<string, CounterEntry>();
  private readonly deviceCounters = new Map<string, CounterEntry>();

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
    now: Date = new Date()
  ): Promise<DeviceQuotaResult> {
    const nowMs = now.getTime();
    this.pruneExpired(this.deviceCounters, nowMs);

    const dateKey = getUtcDateKey(now);
    const resetAt = getNextUtcMidnightIso(now);
    const key = `quota:${dateKey}:${deviceId}`;
    const existing = this.deviceCounters.get(key);
    const used = existing && existing.expiresAt > nowMs ? existing.count : 0;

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
    const nowMs = now.getTime();
    this.pruneExpired(this.deviceCounters, nowMs);

    const dateKey = getUtcDateKey(now);
    const resetAt = getNextUtcMidnightIso(now);
    const key = `quota:${dateKey}:${deviceId}`;
    const existing = this.deviceCounters.get(key);
    const used = existing && existing.expiresAt > nowMs ? existing.count : 0;

    if (used >= dailyLimit) {
      return {
        allowed: false,
        dailyLimit,
        used,
        remaining: 0,
        resetAt,
      };
    }

    const nextUsed = used + 1;
    this.deviceCounters.set(key, {
      count: nextUsed,
      expiresAt: Date.parse(resetAt) + 3_600_000, // 25h retention buffer
    });

    return {
      allowed: true,
      dailyLimit,
      used: nextUsed,
      remaining: Math.max(0, dailyLimit - nextUsed),
      resetAt,
    };
  }
}

export class KvQuotaStore implements QuotaStore {
  private readonly kv: KVNamespace;

  constructor(kv: KVNamespace) {
    this.kv = kv;
  }

  private async readInt(key: string): Promise<number> {
    const raw = await this.kv.get(key);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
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
    now: Date = new Date()
  ): Promise<DeviceQuotaResult> {
    const dateKey = getUtcDateKey(now);
    const resetAt = getNextUtcMidnightIso(now);
    const key = `quota:${dateKey}:${deviceId}`;
    const used = await this.readInt(key);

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
    const dateKey = getUtcDateKey(now);
    const resetAt = getNextUtcMidnightIso(now);
    const key = `quota:${dateKey}:${deviceId}`;
    const used = await this.readInt(key);

    if (used >= dailyLimit) {
      return {
        allowed: false,
        dailyLimit,
        used,
        remaining: 0,
        resetAt,
      };
    }

    const nextUsed = used + 1;
    await this.kv.put(key, String(nextUsed), {
      expirationTtl: 90_000, // 25 hours
    });

    return {
      allowed: true,
      dailyLimit,
      used: nextUsed,
      remaining: Math.max(0, dailyLimit - nextUsed),
      resetAt,
    };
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

export function extractClientIp(
  c: Context<{ Bindings: AppBindings; Variables: AppVariables }>
): string {
  const cfIp = c.req.header('CF-Connecting-IP');
  if (cfIp?.trim()) return normalizeIp(cfIp);

  const forwardedFor = c.req.header('X-Forwarded-For')?.split(',')[0];
  if (forwardedFor?.trim()) return normalizeIp(forwardedFor);

  const realIp = c.req.header('X-Real-IP');
  if (realIp?.trim()) return normalizeIp(realIp);

  return 'unknown';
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
    const ip = extractClientIp(c);
    c.set('clientIp', ip);

    const store = getQuotaStore(c.env ?? {});
    const burst = await store.checkIpBurst(ip, env.ipBurstLimit, 60);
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
