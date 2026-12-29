import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  getMinuteBucket,
  getNextUtcMidnightIso,
  getUtcDateKey,
  type DeviceQuotaIncrementResult,
  type DeviceQuotaResult,
  type IpBurstResult,
  type QuotaConsumeResult,
  type QuotaStore,
  type QuotaStoreDurability,
} from './rate-limit.js';

interface CounterEntry {
  count: number;
  expiresAt: number;
}

interface PersistedQuotaState {
  version: 1;
  ip: Record<string, CounterEntry>;
  device: Record<string, CounterEntry>;
  global: Record<string, CounterEntry>;
}

const LOCK_RETRY_MS = 10;
const LOCK_TIMEOUT_MS = 5_000;
const STALE_LOCK_MS = 15_000;

/** Per-path intra-process queue so multiple instances in one process serialize cleanly. */
const processQueues = new Map<string, Promise<unknown>>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function emptyState(): PersistedQuotaState {
  return { version: 1, ip: {}, device: {}, global: {} };
}

function assertValidCounterEntry(entry: unknown, key: string): CounterEntry {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new Error(`Corrupted quota counter entry for ${key}`);
  }
  const candidate = entry as Partial<CounterEntry>;
  if (
    typeof candidate.expiresAt !== 'number' ||
    !Number.isFinite(candidate.expiresAt) ||
    typeof candidate.count !== 'number' ||
    !Number.isSafeInteger(candidate.count) ||
    candidate.count < 0
  ) {
    throw new Error(`Corrupted quota counter values for ${key}`);
  }
  return { count: candidate.count, expiresAt: candidate.expiresAt };
}

function pruneRecord(record: Record<string, CounterEntry>, nowMs: number): void {
  for (const [key, entry] of Object.entries(record)) {
    const valid = assertValidCounterEntry(entry, key);
    if (valid.expiresAt <= nowMs) {
      delete record[key];
    }
  }
}

function readValidCount(
  entry: CounterEntry | undefined,
  key: string,
  nowMs: number
): number {
  if (entry === undefined) {
    return 0;
  }
  const valid = assertValidCounterEntry(entry, key);
  if (valid.expiresAt <= nowMs) {
    return 0;
  }
  return valid.count;
}

/**
 * Local-simulation / mock-only file-backed QuotaStore for Node.js.
 * Restricted strictly to non-paid mock/local simulation (`assertPaidQuotaReady`
 * rejects `shared_file` on all paid AI paths). Uses an in-process promise queue,
 * cross-process lockfile with ownership token verification before write/unlink,
 * and fail-closed validation on corrupted counters.
 */
export class FileQuotaStore implements QuotaStore {
  readonly durability: QuotaStoreDurability = 'shared_file';
  private readonly filePath: string;
  private readonly lockPath: string;

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
    this.lockPath = `${this.filePath}.lock`;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const prev = processQueues.get(this.filePath) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const tail = next.then(
      () => undefined,
      () => undefined
    );
    processQueues.set(this.filePath, tail);
    void tail.finally(() => {
      if (processQueues.get(this.filePath) === tail) {
        processQueues.delete(this.filePath);
      }
    });
    return next;
  }

  private async acquireCrossProcessLock(): Promise<string> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const deadline = Date.now() + LOCK_TIMEOUT_MS;
    const token = `${process.pid}:${Date.now()}:${crypto.randomBytes(8).toString('hex')}`;

    while (true) {
      try {
        const handle = await fs.open(this.lockPath, 'wx');
        try {
          await handle.writeFile(token, 'utf8');
        } finally {
          await handle.close();
        }
        return token;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== 'EEXIST' && code !== 'EPERM' && code !== 'EACCES') {
          throw err;
        }

        if (code === 'EEXIST') {
          try {
            const stat = await fs.stat(this.lockPath);
            if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
              await fs.unlink(this.lockPath).catch(() => undefined);
              continue;
            }
          } catch {
            continue;
          }
        }

        if (Date.now() >= deadline) {
          throw new Error(`Timed out waiting for quota lock: ${this.lockPath}`);
        }
        await sleep(LOCK_RETRY_MS);
      }
    }
  }

  private async isLockStillOwned(token: string): Promise<boolean> {
    try {
      const current = await fs.readFile(this.lockPath, 'utf8');
      return current === token;
    } catch {
      return false;
    }
  }

  private async releaseCrossProcessLock(token: string): Promise<void> {
    if (await this.isLockStillOwned(token)) {
      await fs.unlink(this.lockPath).catch(() => undefined);
    }
  }

  private async readState(): Promise<PersistedQuotaState> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedQuotaState>;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        parsed.version !== 1 ||
        typeof parsed.ip !== 'object' ||
        parsed.ip === null ||
        Array.isArray(parsed.ip) ||
        typeof parsed.device !== 'object' ||
        parsed.device === null ||
        Array.isArray(parsed.device) ||
        typeof parsed.global !== 'object' ||
        parsed.global === null ||
        Array.isArray(parsed.global)
      ) {
        throw new Error('Corrupted quota state file format');
      }

      // Fail closed immediately if any persisted counter entry is corrupt.
      for (const [k, v] of Object.entries(parsed.ip)) {
        assertValidCounterEntry(v, `ip.${k}`);
      }
      for (const [k, v] of Object.entries(parsed.device)) {
        assertValidCounterEntry(v, `device.${k}`);
      }
      for (const [k, v] of Object.entries(parsed.global)) {
        assertValidCounterEntry(v, `global.${k}`);
      }

      return {
        version: 1,
        ip: { ...parsed.ip },
        device: { ...parsed.device },
        global: { ...parsed.global },
      };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        return emptyState();
      }
      throw err;
    }
  }

  private async writeState(state: PersistedQuotaState, lockToken: string): Promise<void> {
    const tmpPath = `${this.filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(state), 'utf8');

    // Never overwrite newer state if our lock was stolen after a long pause.
    if (!(await this.isLockStillOwned(lockToken))) {
      await fs.unlink(tmpPath).catch(() => undefined);
      throw new Error('Quota lock ownership lost before atomic write');
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await fs.rename(tmpPath, this.filePath);
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if ((code === 'EPERM' || code === 'EACCES') && attempt < 4) {
          await sleep(15 * (attempt + 1));
          continue;
        }
        await fs.unlink(tmpPath).catch(() => undefined);
        throw err;
      }
    }
  }

  private async withLockedState<T>(
    mutate: boolean,
    fn: (state: PersistedQuotaState) => T
  ): Promise<T> {
    return this.enqueue(async () => {
      const lockToken = await this.acquireCrossProcessLock();
      try {
        const state = await this.readState();
        const result = fn(state);
        if (mutate) {
          await this.writeState(state, lockToken);
        }
        return result;
      } finally {
        await this.releaseCrossProcessLock(lockToken);
      }
    });
  }

  async checkIpBurst(
    ip: string,
    limit: number,
    windowSeconds: number,
    now: Date = new Date()
  ): Promise<IpBurstResult> {
    return this.withLockedState(true, (state) => {
      const nowMs = now.getTime();
      pruneRecord(state.ip, nowMs);

      const { bucket, resetAt } = getMinuteBucket(now, windowSeconds);
      const key = `ip:${bucket}:${ip}`;
      const currentCount = readValidCount(state.ip[key], key, nowMs);

      if (currentCount >= limit) {
        return {
          allowed: false,
          remaining: 0,
          resetAt,
        };
      }

      const nextCount = currentCount + 1;
      state.ip[key] = {
        count: nextCount,
        expiresAt: (bucket + 1) * windowSeconds * 1000,
      };

      return {
        allowed: true,
        remaining: Math.max(0, limit - nextCount),
        resetAt,
      };
    });
  }

  async getDeviceQuota(
    deviceId: string,
    dailyLimit: number,
    now: Date = new Date(),
    globalDailyLimit: number | null = null
  ): Promise<DeviceQuotaResult> {
    return this.withLockedState(false, (state) => {
      const nowMs = now.getTime();
      const dateKey = getUtcDateKey(now);
      const resetAt = getNextUtcMidnightIso(now);
      const key = `quota:${dateKey}:${deviceId}`;
      const used = readValidCount(state.device[key], key, nowMs);

      if (globalDailyLimit !== null) {
        const globalKey = `global:${dateKey}`;
        const globalUsed = readValidCount(state.global[globalKey], globalKey, nowMs);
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
    });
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
    return this.withLockedState(true, (state) => {
      const nowMs = now.getTime();
      pruneRecord(state.device, nowMs);
      pruneRecord(state.global, nowMs);

      const dateKey = getUtcDateKey(now);
      const resetAt = getNextUtcMidnightIso(now);
      const deviceKey = `quota:${dateKey}:${deviceId}`;
      const globalKey = `global:${dateKey}`;

      const used = readValidCount(state.device[deviceKey], deviceKey, nowMs);
      const globalUsed = readValidCount(state.global[globalKey], globalKey, nowMs);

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

      const expiresAt = Date.parse(resetAt) + 3_600_000;
      const nextUsed = used + 1;
      state.device[deviceKey] = {
        count: nextUsed,
        expiresAt,
      };

      let nextGlobalUsed = globalUsed;
      if (globalDailyLimit !== null) {
        nextGlobalUsed = globalUsed + 1;
        state.global[globalKey] = {
          count: nextGlobalUsed,
          expiresAt,
        };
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
    });
  }
}
