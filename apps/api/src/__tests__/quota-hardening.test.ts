import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AI_CONSENT_ROUTE_HEADER,
  AI_DISCLOSURE_VERSION_HEADER,
  CURRENT_AI_DISCLOSURE_VERSION,
  DEFAULT_DAILY_QUOTA,
  MAX_DEVICE_DAILY_QUOTA,
  OPENROUTER_DISCLOSED_MODEL,
  OPENROUTER_PINNED_PROVIDER_ROUTING,
  PRIVACY_CONTACT_EMAIL,
  PUBLIC_PRIVACY_POLICY_URL,
  QuotaResponseSchema,
} from '@calos/shared';
import { createApp } from '../app.js';
import { FileQuotaStore } from '../middleware/file-quota-store.js';
import {
  InMemoryQuotaStore,
  KvQuotaStore,
  REDIS_ATOMIC_IP_BURST_LUA,
  REDIS_ATOMIC_QUOTA_LUA,
  RedisRestQuotaStore,
} from '../middleware/rate-limit.js';
import { resolveEnv, type AppBindings } from '../types.js';

const DEVICE_1 = '11111111-1111-4111-8111-111111111111';
const DEVICE_2 = '22222222-2222-4222-8222-222222222222';
const DEVICE_3 = '33333333-3333-4333-8333-333333333333';
const DEVICE_4 = '44444444-4444-4444-8444-444444444444';
const DEVICE_5 = '55555555-5555-4555-8555-555555555555';

const tempDirs: string[] = [];

async function makeTempStateFile(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'calos-quota-test-'));
  tempDirs.push(dir);
  return path.join(dir, 'quota-state.json');
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

function mockEnv(overrides?: Partial<AppBindings>): AppBindings {
  return {
    MOCK_AI: 'true',
    MOCK_DELAY_MS: '0',
    IP_BURST_LIMIT: '200',
    ...overrides,
  };
}

function verifiedOpenRouterPaidEnv(overrides?: Partial<AppBindings>): AppBindings {
  return {
    AI_PROVIDER: 'openai_compatible',
    OPENAI_BASE_URL: 'https://openrouter.ai/api/v1',
    OPENAI_API_KEY: 'sk-or-test-key',
    OPENAI_MODEL: OPENROUTER_DISCLOSED_MODEL,
    GLOBAL_DAILY_QUOTA: '10',
    AI_ACCOUNT_TERMS_VERIFIED: 'true',
    IP_BURST_LIMIT: '100',
    ...overrides,
  };
}

function paidConsentHeaders(
  routeId: string = 'openrouter_qwen3_vl_235b',
  version: string = CURRENT_AI_DISCLOSURE_VERSION
): Record<string, string> {
  return {
    [AI_CONSENT_ROUTE_HEADER]: routeId,
    [AI_DISCLOSURE_VERSION_HEADER]: version,
  };
}

function parseCanonicalNonNegSafeInt(raw: string): number | null {
  if (!/^(?:0|[1-9]\d*)$/.test(raw)) {
    return null;
  }
  if (raw.length > 16 || (raw.length === 16 && raw > '9007199254740991')) {
    return null;
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0 || String(n) !== raw) {
    return null;
  }
  return n;
}

function createFakeRedisRestFetch() {
  const kv = new Map<string, string>();
  const ttls = new Map<string, number>();

  const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const cmd = JSON.parse(String(init?.body)) as string[];
    const op = cmd[0]?.toUpperCase();

    if (op === 'GET') {
      const key = cmd[1]!;
      const val = kv.has(key) ? kv.get(key)! : null;
      return new Response(JSON.stringify({ result: val }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (op === 'MGET') {
      const keys = cmd.slice(1);
      const vals = keys.map((k) => (kv.has(k) ? kv.get(k)! : null));
      return new Response(JSON.stringify({ result: vals }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (op === 'EVAL') {
      const numKeys = Number(cmd[2]);
      if (numKeys === 1) {
        const key = cmd[3]!;
        const limit = parseCanonicalNonNegSafeInt(String(cmd[4] ?? ''));
        const ttl = parseCanonicalNonNegSafeInt(String(cmd[5] ?? ''));
        if (limit === null || limit <= 0) {
          return new Response(JSON.stringify({ error: 'INVALID_IP_LIMIT' }), { status: 200 });
        }
        if (ttl === null || ttl <= 0) {
          return new Response(JSON.stringify({ error: 'INVALID_TTL' }), { status: 200 });
        }
        const raw = kv.get(key);
        let current = 0;
        if (raw !== undefined) {
          const parsed = parseCanonicalNonNegSafeInt(raw);
          if (parsed === null) {
            return new Response(JSON.stringify({ error: 'CORRUPT_IP_COUNTER' }), {
              status: 200,
            });
          }
          current = parsed;
        }
        if (current >= limit) {
          return new Response(JSON.stringify({ result: [0, current] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const next = current + 1;
        kv.set(key, String(next));
        if (next === 1 || (ttls.get(key) ?? -1) < 0) {
          ttls.set(key, ttl);
        }
        return new Response(JSON.stringify({ result: [1, next] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (numKeys === 2) {
        const dKey = cmd[3]!;
        const gKey = cmd[4]!;
        const dLimit = parseCanonicalNonNegSafeInt(String(cmd[5] ?? ''));
        const gLimit = parseCanonicalNonNegSafeInt(String(cmd[6] ?? ''));
        const ttl = parseCanonicalNonNegSafeInt(String(cmd[7] ?? ''));
        if (dLimit === null || dLimit <= 0) {
          return new Response(JSON.stringify({ error: 'INVALID_DEVICE_LIMIT' }), { status: 200 });
        }
        if (gLimit === null) {
          return new Response(JSON.stringify({ error: 'INVALID_GLOBAL_LIMIT' }), { status: 200 });
        }
        if (ttl === null || ttl <= 0) {
          return new Response(JSON.stringify({ error: 'INVALID_TTL' }), { status: 200 });
        }

        const rawD = kv.get(dKey);
        let dUsed = 0;
        if (rawD !== undefined) {
          const parsed = parseCanonicalNonNegSafeInt(rawD);
          if (parsed === null) {
            return new Response(JSON.stringify({ error: 'CORRUPT_DEVICE_COUNTER' }), {
              status: 200,
            });
          }
          dUsed = parsed;
        }

        const rawG = kv.get(gKey);
        let gUsed = 0;
        if (rawG !== undefined) {
          const parsed = parseCanonicalNonNegSafeInt(rawG);
          if (parsed === null) {
            return new Response(JSON.stringify({ error: 'CORRUPT_GLOBAL_COUNTER' }), {
              status: 200,
            });
          }
          gUsed = parsed;
        }

        if (gLimit > 0 && gUsed >= gLimit) {
          return new Response(JSON.stringify({ result: [0, 2, dUsed, gUsed] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (dUsed >= dLimit) {
          return new Response(JSON.stringify({ result: [0, 1, dUsed, gUsed] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const nextD = dUsed + 1;
        kv.set(dKey, String(nextD));
        if (nextD === 1 || (ttls.get(dKey) ?? -1) < 0) {
          ttls.set(dKey, ttl);
        }
        let nextG = gUsed;
        if (gLimit > 0) {
          nextG = gUsed + 1;
          kv.set(gKey, String(nextG));
          if (nextG === 1 || (ttls.get(gKey) ?? -1) < 0) {
            ttls.set(gKey, ttl);
          }
        }
        return new Response(JSON.stringify({ result: [1, 0, nextD, nextG] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    return new Response(JSON.stringify({ error: `Unsupported cmd: ${op}` }), {
      status: 400,
    });
  }) as unknown as typeof fetch;

  return { fetchFn, kv, ttls };
}

function makeAtomicStore() {
  const { fetchFn, kv, ttls } = createFakeRedisRestFetch();
  const store = new RedisRestQuotaStore({
    baseUrl: 'https://redis.example.test',
    token: 'secret-token',
    fetchFn,
  });
  return { store, fetchFn, kv, ttls };
}

describe('Blocker ①: Hard device cap 10 (blocks legacy DAILY_QUOTA=30) & strict 1-attempt global cap for both providers', () => {
  it('hard-caps DAILY_QUOTA at 10 even when legacy DAILY_QUOTA=30 is set, and allows lower limits like 5', async () => {
    expect(DEFAULT_DAILY_QUOTA).toBe(10);
    expect(MAX_DEVICE_DAILY_QUOTA).toBe(10);
    expect(resolveEnv({}).dailyQuota).toBe(10);
    expect(resolveEnv({ DAILY_QUOTA: '30' }).dailyQuota).toBe(10);
    expect(resolveEnv({ DAILY_QUOTA: '999' }).dailyQuota).toBe(10);
    expect(resolveEnv({ DAILY_QUOTA: '5' }).dailyQuota).toBe(5);

    const app = createApp();
    const envWithLegacy30 = mockEnv({ DAILY_QUOTA: '30' });

    for (let i = 0; i < 10; i++) {
      const res = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Device-Id': DEVICE_1 },
          body: JSON.stringify({ text: `meal ${i}`, locale: 'en' }),
        }),
        envWithLegacy30
      );
      expect(res.status).toBe(200);
    }

    const eleventh = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Id': DEVICE_1 },
        body: JSON.stringify({ text: 'meal 11', locale: 'en' }),
      }),
      envWithLegacy30
    );
    expect(eleventh.status).toBe(429);
    const err = (await eleventh.json()) as {
      error: { code: string; details: { dailyLimit: number; used: number } };
    };
    expect(err.error.code).toBe('QUOTA_EXCEEDED');
    expect(err.error.details.dailyLimit).toBe(10);
    expect(err.error.details.used).toBe(10);
  });

  it('sends strictly 1 upstream HTTP attempt with GLOBAL_DAILY_QUOTA=1 on OpenRouter 400 response_format error', async () => {
    const { store } = makeAtomicStore();
    const app = createApp({ getQuotaStore: () => store });
    const upstreamCalls: Array<{ url: string; body: any; headers: Record<string, string> }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        upstreamCalls.push({
          url: String(input),
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: JSON.parse(String(init?.body)),
        });
        return new Response(
          JSON.stringify({
            error: { message: 'response_format json_object is not supported' },
          }),
          { status: 400 }
        );
      })
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const env = verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '1' });

    const res1 = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: '叉燒飯', locale: 'zh-TW' }),
      }),
      env
    );
    expect(res1.status).toBe(502);
    expect(upstreamCalls).toHaveLength(1);
    expect(upstreamCalls[0]!.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(upstreamCalls[0]!.headers['X-Title']).toBe('Calos');
    expect(upstreamCalls[0]!.body.provider).toEqual(OPENROUTER_PINNED_PROVIDER_ROUTING);

    // Second request from another device is blocked by GLOBAL_DAILY_QUOTA=1 with 0 upstream calls
    const res2 = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_2,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: '燒鴨飯', locale: 'zh-TW' }),
      }),
      env
    );
    expect(res2.status).toBe(429);
    expect(((await res2.json()) as { error: { code: string } }).error.code).toBe(
      'GLOBAL_QUOTA_EXCEEDED'
    );
    expect(upstreamCalls).toHaveLength(1);
  });

  it('sends strictly 1 upstream HTTP attempt with GLOBAL_DAILY_QUOTA=1 on real GoogleGenAI SDK when upstream returns 503', async () => {
    const { store } = makeAtomicStore();
    const app = createApp({ getQuotaStore: () => store });
    let geminiHttpAttempts = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        geminiHttpAttempts += 1;
        if (geminiHttpAttempts === 1) {
          return new Response(JSON.stringify({ error: { message: 'Service Unavailable' } }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ error: { message: 'Bad Request' } }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const env: AppBindings = {
      AI_PROVIDER: 'gemini',
      GEMINI_API_KEY: 'AIza-test-key',
      GEMINI_MODEL: 'gemini-4-hydrogen',
      GLOBAL_DAILY_QUOTA: '1',
      AI_ACCOUNT_TERMS_VERIFIED: 'true',
      IP_BURST_LIMIT: '100',
    };

    const res1 = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders('google_gemini_api'),
        },
        body: JSON.stringify({ text: 'chicken rice', locale: 'en' }),
      }),
      env
    );

    expect(res1.status).toBe(502);
    expect(geminiHttpAttempts).toBe(1);

    // Second request blocked by global cap -> still strictly 1 total upstream attempt
    const res2 = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_2,
          ...paidConsentHeaders('google_gemini_api'),
        },
        body: JSON.stringify({ text: 'noodles', locale: 'en' }),
      }),
      env
    );
    expect(res2.status).toBe(429);
    expect(geminiHttpAttempts).toBe(1);
  });
});

describe('Blockers ② & ③: Paid route version enforcement, unverified terms fail-closed, and OpenRouter pinning', () => {
  it('rejects missing or mismatched consent route/disclosure headers on paid paths with 409 and 0 upstream / 0 quota consumed', async () => {
    const { store } = makeAtomicStore();
    const app = createApp({ getQuotaStore: () => store });
    const upstreamFetch = vi.fn();
    vi.stubGlobal('fetch', upstreamFetch);
    const env = verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '5' });

    const invalidHeaderSets: Array<Record<string, string>> = [
      {},
      { [AI_CONSENT_ROUTE_HEADER]: 'openrouter_qwen3_vl_235b' },
      { [AI_DISCLOSURE_VERSION_HEADER]: CURRENT_AI_DISCLOSURE_VERSION },
      paidConsentHeaders('google_gemini_api', CURRENT_AI_DISCLOSURE_VERSION),
      paidConsentHeaders('openrouter_qwen3_vl_235b', '2025-01-01-old'),
      paidConsentHeaders('arbitrary-non-empty-provider', CURRENT_AI_DISCLOSURE_VERSION),
    ];

    for (const headers of invalidHeaderSets) {
      const analyzeRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_1,
            ...headers,
          },
          body: JSON.stringify({ text: 'bento', locale: 'en' }),
        }),
        env
      );
      expect(analyzeRes.status).toBe(409);
      expect(((await analyzeRes.json()) as { error: { code: string } }).error.code).toBe(
        'AI_CONSENT_MISMATCH'
      );

      const quotaRes = await app.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: {
            'X-Device-Id': DEVICE_1,
            ...headers,
          },
        }),
        env
      );
      expect(quotaRes.status).toBe(409);
    }

    expect(upstreamFetch).not.toHaveBeenCalled();
    expect((await store.getDeviceQuota(DEVICE_1, 10)).used).toBe(0);
  });

  it('fails closed (503, 0 upstream) when AI_ACCOUNT_TERMS_VERIFIED is false/unset or paid host/model is undisclosed', async () => {
    const { store } = makeAtomicStore();
    const app = createApp({ getQuotaStore: () => store });
    const upstreamFetch = vi.fn();
    vi.stubGlobal('fetch', upstreamFetch);

    // Unverified account terms -> 503 AI_TERMS_UNVERIFIED
    const unverifiedRes = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: 'bento', locale: 'en' }),
      }),
      verifiedOpenRouterPaidEnv({ AI_ACCOUNT_TERMS_VERIFIED: 'false' })
    );
    expect(unverifiedRes.status).toBe(503);
    expect(((await unverifiedRes.json()) as { error: { code: string } }).error.code).toBe(
      'AI_TERMS_UNVERIFIED'
    );

    // Undisclosed model on OpenRouter -> 503 AI_ROUTE_UNVERIFIED
    const wrongModelRes = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: 'bento', locale: 'en' }),
      }),
      verifiedOpenRouterPaidEnv({ OPENAI_MODEL: 'qwen/qwen2.5-vl-72b-instruct' })
    );
    expect(wrongModelRes.status).toBe(503);
    expect(((await wrongModelRes.json()) as { error: { code: string } }).error.code).toBe(
      'AI_ROUTE_UNVERIFIED'
    );

    // Lookalike/undisclosed paid host -> 503 AI_ROUTE_UNVERIFIED
    const spoofHostRes = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: 'bento', locale: 'en' }),
      }),
      verifiedOpenRouterPaidEnv({ OPENAI_BASE_URL: 'https://openrouter.ai.evil.com/api/v1' })
    );
    expect(spoofHostRes.status).toBe(503);
    expect(((await spoofHostRes.json()) as { error: { code: string } }).error.code).toBe(
      'AI_ROUTE_UNVERIFIED'
    );

    expect(upstreamFetch).not.toHaveBeenCalled();
  });
});

describe('Blockers ④ & ⑤: Authoritative global status on /quota, strict Redis validation (503, 0 upstream), and mock-only FileQuotaStore', () => {
  it('reports authoritative globalExhausted=true on GET /quota even when a second device still has device remaining=10', async () => {
    const { store } = makeAtomicStore();
    const app = createApp({ getQuotaStore: () => store });
    const env = mockEnv({ GLOBAL_DAILY_QUOTA: '1' });

    const ok = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Id': DEVICE_1 },
        body: JSON.stringify({ text: '叉燒飯', locale: 'zh-TW' }),
      }),
      env
    );
    expect(ok.status).toBe(200);

    const quotaRes = await app.fetch(
      new Request('http://localhost/api/v1/quota', {
        headers: { 'X-Device-Id': DEVICE_2 },
      }),
      env
    );
    expect(quotaRes.status).toBe(200);
    const parsed = QuotaResponseSchema.parse(await quotaRes.json());
    expect(parsed.remaining).toBe(10);
    expect(parsed.globalDailyLimit).toBe(1);
    expect(parsed.globalUsed).toBe(1);
    expect(parsed.globalRemaining).toBe(0);
    expect(parsed.globalExhausted).toBe(true);
  });

  it('rejects every anomalous/malformed Redis response with 503 QUOTA_STORE_UNAVAILABLE and 0 upstream calls', async () => {
    const anomalousEvalResults: Array<{ label: string; payload: unknown }> = [
      { label: 'null counters [1,0,null,null]', payload: { result: [1, 0, null, null] } },
      { label: 'zero used when allowed [1,0,0,0]', payload: { result: [1, 0, 0, 0] } },
      { label: 'out-of-range used [1,0,11,1]', payload: { result: [1, 0, 11, 1] } },
      { label: 'denied with denyCode 0 [0,0,10,1]', payload: { result: [0, 0, 10, 1] } },
      { label: 'global denied under limit [0,2,0,0]', payload: { result: [0, 2, 0, 0] } },
      { label: 'negative counter [1,0,-1,1]', payload: { result: [1, 0, -1, 1] } },
      { label: 'float counter [1,0,1.5,1]', payload: { result: [1, 0, 1.5, 1] } },
      { label: 'wrong length [1,0,1]', payload: { result: [1, 0, 1] } },
      { label: 'non-array string', payload: { result: 'OK' } },
      { label: 'missing result envelope', payload: {} },
      { label: 'redis error reply', payload: { error: 'CORRUPT_DEVICE_COUNTER' } },
    ];

    vi.spyOn(console, 'error').mockImplementation(() => {});

    for (const { payload } of anomalousEvalResults) {
      const upstreamFetch = vi.fn();
      vi.stubGlobal('fetch', upstreamFetch);

      const badRedisFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const cmd = JSON.parse(String(init?.body)) as string[];
        // Let IP burst succeed so we explicitly test checkAndIncrementQuota validation!
        if (cmd[0] === 'EVAL' && cmd[2] === '1') {
          return new Response(JSON.stringify({ result: [1, 1] }), { status: 200 });
        }
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as unknown as typeof fetch;

      const brokenStore = new RedisRestQuotaStore({
        baseUrl: 'https://redis.example.test',
        token: 'tok',
        fetchFn: badRedisFetch,
      });

      const app = createApp({ getQuotaStore: () => brokenStore });
      const res = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_1,
            ...paidConsentHeaders(),
          },
          body: JSON.stringify({ text: 'steak', locale: 'en' }),
        }),
        verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '5' })
      );

      expect(res.status).toBe(503);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
        'QUOTA_STORE_UNAVAILABLE'
      );
      expect(upstreamFetch).not.toHaveBeenCalled();
    }

    // Also verify malformed MGET / GET fails closed on /quota with 503
    const corruptGetStore = new RedisRestQuotaStore({
      baseUrl: 'https://redis.example.test',
      token: 'tok',
      fetchFn: vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const cmd = JSON.parse(String(init?.body)) as string[];
        if (cmd[0] === 'EVAL' && cmd[2] === '1') {
          return new Response(JSON.stringify({ result: [1, 1] }), { status: 200 });
        }
        return new Response(JSON.stringify({ result: ['corrupt', '0'] }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const appCorruptGet = createApp({ getQuotaStore: () => corruptGetStore });
    const quotaRes = await appCorruptGet.fetch(
      new Request('http://localhost/api/v1/quota', {
        headers: { 'X-Device-Id': DEVICE_1, ...paidConsentHeaders() },
      }),
      verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '5' })
    );
    expect(quotaRes.status).toBe(503);
  });

  it('hardens FileQuotaStore against corrupt counters and lock loss, and ALWAYS blocks FileQuotaStore/memory/KV on paid AI', async () => {
    const stateFile = await makeTempStateFile();
    const store = new FileQuotaStore(stateFile);

    // Write corrupted counter value -> must throw (never silently treat as 0)
    await fs.writeFile(
      stateFile,
      JSON.stringify({
        version: 1,
        ip: {},
        device: {
          'quota:2026-12-29:11111111-1111-4111-8111-111111111111': {
            count: 'corrupt',
            expiresAt: Date.now() + 60_000,
          },
        },
        global: {},
      }),
      'utf8'
    );
    await expect(
      store.checkAndIncrementQuota(DEVICE_1, 10, 10)
    ).rejects.toThrow(/Corrupted quota counter/i);

    // Negative counter also throws
    await fs.writeFile(
      stateFile,
      JSON.stringify({
        version: 1,
        ip: {},
        device: {},
        global: {
          'global:2026-12-29': {
            count: -3,
            expiresAt: Date.now() + 60_000,
          },
        },
      }),
      'utf8'
    );
    await expect(
      store.checkAndIncrementQuota(DEVICE_1, 10, 10)
    ).rejects.toThrow(/Corrupted quota counter/i);

    // Paid AI rejects FileQuotaStore even if legacy QUOTA_ALLOW_SHARED_FILE=true is passed
    const cleanFile = await makeTempStateFile();
    const providerFetch = vi.fn();
    vi.stubGlobal('fetch', providerFetch);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const paidFileApp = createApp({ getQuotaStore: () => new FileQuotaStore(cleanFile) });
    const resFilePaid = await paidFileApp.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: 'steak', locale: 'en' }),
      }),
      {
        ...verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '50' }),
        ...({ QUOTA_ALLOW_SHARED_FILE: 'true' } as Record<string, string>),
      }
    );
    expect(resFilePaid.status).toBe(503);
    expect(((await resFilePaid.json()) as { error: { code: string } }).error.code).toBe(
      'QUOTA_STORE_UNAVAILABLE'
    );

    // Memory and KV stores are also rejected on paid AI
    const paidMemApp = createApp({ getQuotaStore: () => new InMemoryQuotaStore() });
    const resMemPaid = await paidMemApp.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: 'steak', locale: 'en' }),
      }),
      verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '50' })
    );
    expect(resMemPaid.status).toBe(503);

    const mockKv = {
      get: async () => null,
      put: async () => undefined,
    } as unknown as KVNamespace;
    const paidKvApp = createApp({ getQuotaStore: () => new KvQuotaStore(mockKv) });
    const resKvPaid = await paidKvApp.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: 'steak', locale: 'en' }),
      }),
      verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '50' })
    );
    expect(resKvPaid.status).toBe(503);
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it('verifies hardened Redis Lua scripts strictly validate canonical non-negative safe integers before any write and heal missing TTLs', () => {
    expect(REDIS_ATOMIC_QUOTA_LUA).toContain("local MAX_SAFE_INT_STR = '9007199254740991'");
    expect(REDIS_ATOMIC_QUOTA_LUA).toContain("string.match(raw, '^[1-9]%d*$')");
    expect(REDIS_ATOMIC_QUOTA_LUA).toContain("redis.error_reply('CORRUPT_DEVICE_COUNTER')");
    expect(REDIS_ATOMIC_QUOTA_LUA).toContain("redis.error_reply('CORRUPT_GLOBAL_COUNTER')");
    expect(REDIS_ATOMIC_QUOTA_LUA).toContain("redis.call('TTL', dKey) < 0");
    expect(REDIS_ATOMIC_QUOTA_LUA).toContain("redis.call('TTL', gKey) < 0");
    // Ensure BOTH device and global validations occur strictly BEFORE the first INCR write
    const firstIncrIdx = REDIS_ATOMIC_QUOTA_LUA.indexOf("redis.call('INCR'");
    expect(firstIncrIdx).toBeGreaterThan(
      REDIS_ATOMIC_QUOTA_LUA.indexOf("CORRUPT_DEVICE_COUNTER")
    );
    expect(firstIncrIdx).toBeGreaterThan(
      REDIS_ATOMIC_QUOTA_LUA.indexOf("CORRUPT_GLOBAL_COUNTER")
    );

    expect(REDIS_ATOMIC_IP_BURST_LUA).toContain("local MAX_SAFE_INT_STR = '9007199254740991'");
    expect(REDIS_ATOMIC_IP_BURST_LUA).toContain("string.match(raw, '^[1-9]%d*$')");
    expect(REDIS_ATOMIC_IP_BURST_LUA).toContain("redis.error_reply('CORRUPT_IP_COUNTER')");
    expect(REDIS_ATOMIC_IP_BURST_LUA).toContain("redis.call('TTL', key) < 0");
  });

  it('rejects non-canonical or overflowing counter values (01, 00, spaces, overflow) in device, global, IP, and REST responses with 503, unchanged counters, and 0 upstream', async () => {
    const badValues = [
      '01',
      '00',
      '000',
      ' 1',
      '1 ',
      ' 0 ',
      '1\n',
      '+1',
      '-1',
      '1.5',
      '',
      'abc',
      '9007199254740992',
      '9223372036854775807',
      '99999999999999999999',
    ];
    const dateKey = new Date().toISOString().slice(0, 10);
    const deviceKey = `calos:quota:${dateKey}:${DEVICE_1}`;
    const globalKey = `calos:global:${dateKey}`;

    vi.spyOn(console, 'error').mockImplementation(() => {});

    for (const bad of badValues) {
      // Case A: bad value in GLOBAL counter, device counter initially absent or valid ('3')
      for (const initialDevice of [undefined, '3'] as const) {
        const { store, kv } = makeAtomicStore();
        if (initialDevice !== undefined) {
          kv.set(deviceKey, initialDevice);
        }
        kv.set(globalKey, bad);

        const upstreamFetch = vi.fn();
        vi.stubGlobal('fetch', upstreamFetch);

        const app = createApp({ getQuotaStore: () => store });
        const res = await app.fetch(
          new Request('http://localhost/api/v1/analyze/text', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Device-Id': DEVICE_1,
              ...paidConsentHeaders(),
            },
            body: JSON.stringify({ text: 'bento', locale: 'en' }),
          }),
          verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '10' })
        );

        expect(res.status).toBe(503);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
          'QUOTA_STORE_UNAVAILABLE'
        );
        expect(upstreamFetch).not.toHaveBeenCalled();
        // Neither counter may be modified!
        expect(kv.get(deviceKey)).toBe(initialDevice);
        expect(kv.get(globalKey)).toBe(bad);
      }

      // Case B: bad value in DEVICE counter, global counter initially absent or valid ('4')
      for (const initialGlobal of [undefined, '4'] as const) {
        const { store, kv } = makeAtomicStore();
        kv.set(deviceKey, bad);
        if (initialGlobal !== undefined) {
          kv.set(globalKey, initialGlobal);
        }

        const upstreamFetch = vi.fn();
        vi.stubGlobal('fetch', upstreamFetch);

        const app = createApp({ getQuotaStore: () => store });
        const res = await app.fetch(
          new Request('http://localhost/api/v1/analyze/text', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Device-Id': DEVICE_1,
              ...paidConsentHeaders(),
            },
            body: JSON.stringify({ text: 'bento', locale: 'en' }),
          }),
          verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '10' })
        );

        expect(res.status).toBe(503);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
          'QUOTA_STORE_UNAVAILABLE'
        );
        expect(upstreamFetch).not.toHaveBeenCalled();
        // Neither counter may be modified!
        expect(kv.get(deviceKey)).toBe(bad);
        expect(kv.get(globalKey)).toBe(initialGlobal);
      }

      // Case C: bad string returned directly by Redis REST on EVAL (quota), EVAL (IP), and MGET/GET (/quota)
      const upstreamFetch = vi.fn();
      vi.stubGlobal('fetch', upstreamFetch);

      // C1) Quota EVAL returns non-canonical/overflowing numeric string
      const badQuotaRestStore = new RedisRestQuotaStore({
        baseUrl: 'https://redis.example.test',
        token: 'tok',
        fetchFn: vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
          const cmd = JSON.parse(String(init?.body)) as string[];
          if (cmd[0] === 'EVAL' && cmd[2] === '1') {
            return new Response(JSON.stringify({ result: [1, 1] }), { status: 200 });
          }
          return new Response(JSON.stringify({ result: [1, 0, bad, 1] }), { status: 200 });
        }) as unknown as typeof fetch,
      });
      const appBadQuotaRest = createApp({ getQuotaStore: () => badQuotaRestStore });
      const badQuotaRestRes = await appBadQuotaRest.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_1,
            ...paidConsentHeaders(),
          },
          body: JSON.stringify({ text: 'bento', locale: 'en' }),
        }),
        verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '10' })
      );
      expect(badQuotaRestRes.status).toBe(503);
      expect(upstreamFetch).not.toHaveBeenCalled();

      // C2) IP burst EVAL returns non-canonical/overflowing numeric string
      const badIpRestStore = new RedisRestQuotaStore({
        baseUrl: 'https://redis.example.test',
        token: 'tok',
        fetchFn: vi.fn(async () =>
          new Response(JSON.stringify({ result: [1, bad] }), { status: 200 })
        ) as unknown as typeof fetch,
      });
      const appBadIpRest = createApp({ getQuotaStore: () => badIpRestStore });
      const badIpRestRes = await appBadIpRest.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_1,
            ...paidConsentHeaders(),
          },
          body: JSON.stringify({ text: 'bento', locale: 'en' }),
        }),
        verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '10' })
      );
      expect(badIpRestRes.status).toBe(503);
      expect(upstreamFetch).not.toHaveBeenCalled();

      // C3) GET /quota MGET returns non-canonical/overflowing string
      const badMgetStore = new RedisRestQuotaStore({
        baseUrl: 'https://redis.example.test',
        token: 'tok',
        fetchFn: vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
          const cmd = JSON.parse(String(init?.body)) as string[];
          if (cmd[0] === 'EVAL' && cmd[2] === '1') {
            return new Response(JSON.stringify({ result: [1, 1] }), { status: 200 });
          }
          return new Response(JSON.stringify({ result: ['0', bad] }), { status: 200 });
        }) as unknown as typeof fetch,
      });
      const appBadMget = createApp({ getQuotaStore: () => badMgetStore });
      const badMgetRes = await appBadMget.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: { 'X-Device-Id': DEVICE_1, ...paidConsentHeaders() },
        }),
        verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '10' })
      );
      expect(badMgetRes.status).toBe(503);

      // C4) KvQuotaStore also rejects non-canonical / overflowing values
      const badKv = new KvQuotaStore({
        get: async () => bad,
        put: async () => undefined,
      } as unknown as KVNamespace);
      await expect(badKv.getDeviceQuota(DEVICE_1, 10)).rejects.toThrow();
    }
  });
});

describe('Existing quota hardening invariants (shared 4 modes, multi-device global cap, mock FileQuotaStore restart/concurrency, IP spoofing)', () => {
  it('enforces 10 allowed / 11th rejected across photo, label, text, and refine', async () => {
    const app = createApp();
    const env = mockEnv();

    const firstRes = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Id': DEVICE_1 },
        body: JSON.stringify({ text: '叉燒飯', locale: 'zh-TW' }),
      }),
      env
    );
    expect(firstRes.status).toBe(200);
    const mealPayload = await firstRes.json();

    const calls: Array<{ path: string; body: unknown }> = [
      { path: '/api/v1/analyze/photo', body: { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'zh-TW' } },
      { path: '/api/v1/analyze/label', body: { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'zh-TW' } },
      { path: '/api/v1/analyze/refine', body: { currentMeal: mealPayload, instruction: '少飯', locale: 'zh-TW' } },
      { path: '/api/v1/analyze/photo', body: { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'en' } },
      { path: '/api/v1/analyze/label', body: { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'en' } },
      { path: '/api/v1/analyze/refine', body: { currentMeal: mealPayload, instruction: '去皮', locale: 'zh-TW' } },
      { path: '/api/v1/analyze/photo', body: { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'zh-TW' } },
      { path: '/api/v1/analyze/label', body: { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'zh-TW' } },
      { path: '/api/v1/analyze/text', body: { text: '凍檸茶走甜', locale: 'zh-TW' } },
    ];

    for (const call of calls) {
      const res = await app.fetch(
        new Request(`http://localhost${call.path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Device-Id': DEVICE_1 },
          body: JSON.stringify(call.body),
        }),
        env
      );
      expect(res.status).toBe(200);
    }

    for (const blockedPath of [
      '/api/v1/analyze/text',
      '/api/v1/analyze/photo',
      '/api/v1/analyze/label',
      '/api/v1/analyze/refine',
    ]) {
      const body =
        blockedPath.endsWith('/text')
          ? { text: '第11次', locale: 'zh-TW' }
          : blockedPath.endsWith('/refine')
            ? { currentMeal: mealPayload, instruction: '少油', locale: 'zh-TW' }
            : { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'zh-TW' };
      const res = await app.fetch(
        new Request(`http://localhost${blockedPath}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Device-Id': DEVICE_1 },
          body: JSON.stringify(body),
        }),
        env
      );
      expect(res.status).toBe(429);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
        'QUOTA_EXCEEDED'
      );
    }
  });

  it('enforces multi-device shared GLOBAL_DAILY_QUOTA even when rotating UUIDs and spoofing IP headers', async () => {
    const app = createApp();
    const env = mockEnv({ GLOBAL_DAILY_QUOTA: '12' });

    for (let i = 0; i < 7; i++) {
      const res = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_1,
            'CF-Connecting-IP': `10.0.0.${i + 1}`,
            'X-Forwarded-For': `192.0.2.${i + 1}`,
          },
          body: JSON.stringify({ text: `meal ${i}`, locale: 'en' }),
        }),
        env
      );
      expect(res.status).toBe(200);
    }

    for (let i = 0; i < 5; i++) {
      const res = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_2,
            'CF-Connecting-IP': `10.1.0.${i + 1}`,
            'X-Forwarded-For': `198.51.100.${i + 1}`,
          },
          body: JSON.stringify({ text: `meal ${i}`, locale: 'en' }),
        }),
        env
      );
      expect(res.status).toBe(200);
    }

    const blocked = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_3,
          'CF-Connecting-IP': '203.0.113.99',
          'X-Forwarded-For': '203.0.113.99',
        },
        body: JSON.stringify({ text: 'new device meal', locale: 'en' }),
      }),
      env
    );
    expect(blocked.status).toBe(429);
    expect(((await blocked.json()) as { error: { code: string } }).error.code).toBe(
      'GLOBAL_QUOTA_EXCEEDED'
    );

    const q3 = await app.fetch(
      new Request('http://localhost/api/v1/quota', {
        headers: { 'X-Device-Id': DEVICE_3 },
      }),
      env
    );
    const q3Parsed = QuotaResponseSchema.parse(await q3.json());
    expect(q3Parsed.used).toBe(0);
    expect(q3Parsed.globalExhausted).toBe(true);
  });

  it('is restart-safe and concurrency-safe in local mock mode via FileQuotaStore and distributed RedisRestQuotaStore', async () => {
    const stateFile = await makeTempStateFile();
    const env = mockEnv({ GLOBAL_DAILY_QUOTA: '10', IP_BURST_LIMIT: '500' });

    const serverA = createApp({ getQuotaStore: () => new FileQuotaStore(stateFile) });
    const serverB = createApp({ getQuotaStore: () => new FileQuotaStore(stateFile) });
    const devices = [DEVICE_1, DEVICE_2, DEVICE_3, DEVICE_4, DEVICE_5];

    const responses = await Promise.all(
      Array.from({ length: 24 }, (_, idx) => {
        const target = idx % 2 === 0 ? serverA : serverB;
        const dev = devices[idx % devices.length]!;
        return target.fetch(
          new Request('http://localhost/api/v1/analyze/text', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Device-Id': dev },
            body: JSON.stringify({ text: `concurrent ${idx}`, locale: 'en' }),
          }),
          env
        );
      })
    );
    expect(responses.filter((r) => r.status === 200)).toHaveLength(10);
    expect(responses.filter((r) => r.status === 429)).toHaveLength(14);

    // Simulated restart still sees exhausted global cap
    const serverAfterRestart = createApp({ getQuotaStore: () => new FileQuotaStore(stateFile) });
    const blockedAfterRestart = await serverAfterRestart.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Id': DEVICE_3 },
        body: JSON.stringify({ text: 'after restart', locale: 'en' }),
      }),
      env
    );
    expect(blockedAfterRestart.status).toBe(429);

    // RedisRestQuotaStore multi-instance concurrency
    const { fetchFn } = createFakeRedisRestFetch();
    const store1 = new RedisRestQuotaStore({
      baseUrl: 'https://redis.example.test',
      token: 'secret',
      fetchFn,
    });
    const store2 = new RedisRestQuotaStore({
      baseUrl: 'https://redis.example.test',
      token: 'secret',
      fetchFn,
    });
    const rSrv1 = createApp({ getQuotaStore: () => store1 });
    const rSrv2 = createApp({ getQuotaStore: () => store2 });
    const redisBatch = await Promise.all(
      Array.from({ length: 12 }, (_, idx) =>
        (idx % 2 === 0 ? rSrv1 : rSrv2).fetch(
          new Request('http://localhost/api/v1/analyze/text', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Device-Id': idx % 2 === 0 ? DEVICE_1 : DEVICE_2,
            },
            body: JSON.stringify({ text: `redis ${idx}`, locale: 'en' }),
          }),
          mockEnv({ GLOBAL_DAILY_QUOTA: '6', IP_BURST_LIMIT: '100' })
        )
      )
    );
    expect(redisBatch.filter((r) => r.status === 200)).toHaveLength(6);
    expect(redisBatch.filter((r) => r.status === 429)).toHaveLength(6);
  });

  it('ignores spoofed IP headers by default and uses rightmost X-Forwarded-For under cloud_run mode', async () => {
    const appDefault = createApp();
    const envDefault = mockEnv({ IP_BURST_LIMIT: '2' });

    for (let i = 0; i < 2; i++) {
      const res = await appDefault.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: {
            'X-Device-Id': DEVICE_1,
            'CF-Connecting-IP': `203.0.113.${i + 1}`,
            'X-Forwarded-For': `198.51.100.${i + 1}`,
            'X-Real-IP': `192.0.2.${i + 1}`,
          },
        }),
        envDefault
      );
      expect(res.status).toBe(200);
    }

    const spoofBlocked = await appDefault.fetch(
      new Request('http://localhost/api/v1/quota', {
        headers: {
          'X-Device-Id': DEVICE_1,
          'CF-Connecting-IP': '203.0.113.250',
          'X-Forwarded-For': '198.51.100.250',
        },
      }),
      envDefault
    );
    expect(spoofBlocked.status).toBe(429);

    const appCloudRun = createApp();
    const envCloudRun = mockEnv({
      TRUSTED_PROXY_MODE: 'cloud_run',
      IP_BURST_LIMIT: '2',
    });

    for (let i = 0; i < 2; i++) {
      const res = await appCloudRun.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: {
            'X-Device-Id': DEVICE_1,
            'CF-Connecting-IP': `1.1.1.${i}`,
            'X-Forwarded-For': `10.0.0.${i}, 198.51.100.77`,
          },
        }),
        envCloudRun
      );
      expect(res.status).toBe(200);
    }

    const cloudRunBlocked = await appCloudRun.fetch(
      new Request('http://localhost/api/v1/quota', {
        headers: {
          'X-Device-Id': DEVICE_1,
          'CF-Connecting-IP': '9.9.9.9',
          'X-Forwarded-For': '10.9.9.9, 198.51.100.77',
        },
      }),
      envCloudRun
    );
    expect(cloudRunBlocked.status).toBe(429);
  });

  it('does not charge quota on validation errors, but charges device+global on upstream failures', async () => {
    const { store } = makeAtomicStore();
    const app = createApp({ getQuotaStore: () => store });
    const paidEnv = verifiedOpenRouterPaidEnv({ GLOBAL_DAILY_QUOTA: '5' });

    const invalidRes = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: '   ', locale: 'en' }),
      }),
      paidEnv
    );
    expect(invalidRes.status).toBe(400);
    expect((await store.getDeviceQuota(DEVICE_1, 10)).used).toBe(0);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('upstream boom', { status: 500 }))
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const failedRes = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: 'chicken rice', locale: 'en' }),
      }),
      paidEnv
    );
    expect(failedRes.status).toBe(502);
    const afterFail = await store.getDeviceQuota(DEVICE_1, 10, undefined, 5);
    expect(afterFail.used).toBe(1);
    expect(afterFail.globalUsed).toBe(1);
  });

  it('fails closed (503 AI_DISCLOSURE_VERSION_MISMATCH, 0 upstream, 0 quota) when backend AI_DISCLOSURE_VERSION is stale or empty on either paid route', async () => {
    const { store } = makeAtomicStore();
    const app = createApp({ getQuotaStore: () => store });
    const upstreamFetch = vi.fn();
    vi.stubGlobal('fetch', upstreamFetch);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const staleCases: Array<{
      env: AppBindings;
      routeId: string;
      headerVersion: string;
    }> = [
      {
        env: verifiedOpenRouterPaidEnv({ AI_DISCLOSURE_VERSION: '2025-12-01-stale' }),
        routeId: 'openrouter_qwen3_vl_235b',
        // Even if a stale client matches the stale backend env, backend MUST reject!
        headerVersion: '2025-12-01-stale',
      },
      {
        env: verifiedOpenRouterPaidEnv({ AI_DISCLOSURE_VERSION: '' }),
        routeId: 'openrouter_qwen3_vl_235b',
        headerVersion: CURRENT_AI_DISCLOSURE_VERSION,
      },
      {
        env: {
          AI_PROVIDER: 'gemini',
          GEMINI_API_KEY: 'AIza-test-key',
          GEMINI_MODEL: 'gemini-4-hydrogen',
          GLOBAL_DAILY_QUOTA: '5',
          AI_ACCOUNT_TERMS_VERIFIED: 'true',
          AI_DISCLOSURE_VERSION: '2025-12-01-stale',
          IP_BURST_LIMIT: '100',
        },
        routeId: 'google_gemini_api',
        headerVersion: '2025-12-01-stale',
      },
    ];

    for (const tc of staleCases) {
      const analyzeRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_1,
            ...paidConsentHeaders(tc.routeId, tc.headerVersion),
          },
          body: JSON.stringify({ text: 'bento', locale: 'en' }),
        }),
        tc.env
      );
      expect(analyzeRes.status).toBe(503);
      expect(((await analyzeRes.json()) as { error: { code: string } }).error.code).toBe(
        'AI_DISCLOSURE_VERSION_MISMATCH'
      );

      const quotaRes = await app.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: {
            'X-Device-Id': DEVICE_1,
            ...paidConsentHeaders(tc.routeId, tc.headerVersion),
          },
        }),
        tc.env
      );
      expect(quotaRes.status).toBe(503);
    }

    expect(upstreamFetch).not.toHaveBeenCalled();
    expect((await store.getDeviceQuota(DEVICE_1, 10)).used).toBe(0);
  });

  it('keeps deployment config templates and privacy draft aligned with CURRENT_AI_DISCLOSURE_VERSION', async () => {
    const repoRoot = path.resolve(import.meta.dirname, '../../../..');
    const wranglerToml = await fs.readFile(
      path.join(repoRoot, 'apps/api/wrangler.toml'),
      'utf8'
    );
    const devVarsExample = await fs.readFile(
      path.join(repoRoot, 'apps/api/.dev.vars.example'),
      'utf8'
    );
    const mobileEnvExample = await fs.readFile(
      path.join(repoRoot, 'apps/mobile/.env.example'),
      'utf8'
    );
    const privacyDraft = await fs.readFile(
      path.join(repoRoot, 'docs/PRIVACY_POLICY_DRAFT.md'),
      'utf8'
    );
    const privacyHtml = await fs.readFile(
      path.join(repoRoot, 'docs/privacy/index.html'),
      'utf8'
    );
    const docsIndexHtml = await fs.readFile(
      path.join(repoRoot, 'docs/index.html'),
      'utf8'
    );

    expect(wranglerToml).toContain(
      `AI_DISCLOSURE_VERSION = "${CURRENT_AI_DISCLOSURE_VERSION}"`
    );
    expect(devVarsExample).toContain(
      `AI_DISCLOSURE_VERSION=${CURRENT_AI_DISCLOSURE_VERSION}`
    );
    expect(mobileEnvExample).toContain(
      `EXPO_PUBLIC_AI_DISCLOSURE_VERSION=${CURRENT_AI_DISCLOSURE_VERSION}`
    );
    expect(privacyDraft).toContain(
      `Disclosure version: \`${CURRENT_AI_DISCLOSURE_VERSION}\``
    );

    for (const doc of [privacyDraft, privacyHtml]) {
      expect(doc).toContain(CURRENT_AI_DISCLOSURE_VERSION);
      expect(doc).toContain(PUBLIC_PRIVACY_POLICY_URL);
      expect(doc).toContain(PRIVACY_CONTACT_EMAIL);
      expect(doc).toContain('Upstash');
      expect(doc).toContain('OpenRouter');
      expect(doc).toContain('DeepInfra');
      expect(doc).toContain('Parasail');
      expect(doc).toContain(OPENROUTER_DISCLOSED_MODEL);
      expect(doc).toContain('CSAM');
      expect(doc).not.toContain('illegal-content');
      expect(doc).not.toContain('illegal content');
      expect(doc).not.toContain('違法內容');
      expect(doc).not.toContain('TODO');
      expect(doc).not.toContain('Verification status notice');
    }
    expect(docsIndexHtml).toContain('./privacy/');
  });
});

describe('Test-period GLOBAL_DAILY_QUOTA=50 & DAILY_QUOTA=10 config and boundary verification', () => {
  function parseEnvLines(raw: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      out[key] = val;
    }
    return out;
  }

  function parseWranglerVars(raw: string): Record<string, string> {
    const out: Record<string, string> = {};
    let inVars = false;
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.startsWith('[')) {
        inVars = line === '[vars]';
        continue;
      }
      if (!inVars) continue;
      const match = line.match(/^([A-Z0-9_]+)\s*=\s*"([^"]*)"$/);
      if (match) {
        out[match[1]!] = match[2]!;
      }
    }
    return out;
  }

  it('aligns .dev.vars.example, wrangler.toml, and TESTFLIGHT_CHECKLIST.md to GLOBAL_DAILY_QUOTA=50 while keeping paid AI fail-closed', async () => {
    const repoRoot = path.resolve(import.meta.dirname, '../../../..');
    const devVarsExampleRaw = await fs.readFile(
      path.join(repoRoot, 'apps/api/.dev.vars.example'),
      'utf8'
    );
    const wranglerRaw = await fs.readFile(
      path.join(repoRoot, 'apps/api/wrangler.toml'),
      'utf8'
    );
    const checklistRaw = await fs.readFile(
      path.join(repoRoot, 'docs/TESTFLIGHT_CHECKLIST.md'),
      'utf8'
    );

    expect(devVarsExampleRaw).toContain('Cloud Run');
    const exampleEnv = parseEnvLines(devVarsExampleRaw);
    const resolvedExample = resolveEnv(exampleEnv as AppBindings);
    expect(resolvedExample.mode).toBe('mock');
    expect(resolvedExample.isMock).toBe(true);
    expect(resolvedExample.isPaidAi).toBe(false);
    expect(resolvedExample.dailyQuota).toBe(10);
    expect(resolvedExample.globalDailyQuota).toBe(50);
    expect(resolvedExample.aiAccountTermsVerified).toBe(false);
    expect(resolvedExample.expectedDisclosureVersion).toBe(CURRENT_AI_DISCLOSURE_VERSION);
    expect(resolvedExample.openaiApiKey).toBeUndefined();
    expect(resolvedExample.geminiApiKey).toBeUndefined();
    expect(resolvedExample.quotaRedisRestUrl).toBeUndefined();
    expect(resolvedExample.quotaRedisRestToken).toBeUndefined();

    expect(wranglerRaw).toContain('Cloud Run 待部署');
    const wranglerVars = parseWranglerVars(wranglerRaw);
    expect(wranglerVars.DAILY_QUOTA).toBe('10');
    expect(wranglerVars.GLOBAL_DAILY_QUOTA).toBe('50');
    expect(wranglerVars.AI_ACCOUNT_TERMS_VERIFIED).toBe('false');
    expect(wranglerVars.AI_DISCLOSURE_VERSION).toBe(CURRENT_AI_DISCLOSURE_VERSION);
    expect(wranglerVars.MOCK_AI).toBe('false');

    const upstreamFetch = vi.fn();
    vi.stubGlobal('fetch', upstreamFetch);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const app = createApp();
    // Even if a fake API key is supplied alongside wrangler.toml [vars], unverified terms fail closed with 503
    const unverifiedRes = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: '叉燒飯', locale: 'zh-TW' }),
      }),
      {
        ...(wranglerVars as AppBindings),
        OPENAI_API_KEY: 'sk-or-fake-local-test',
      }
    );
    expect(unverifiedRes.status).toBe(503);
    expect(((await unverifiedRes.json()) as { error: { code: string } }).error.code).toBe(
      'AI_TERMS_UNVERIFIED'
    );
    expect(upstreamFetch).not.toHaveBeenCalled();

    // Even if terms are flipped to true without Redis REST, missing atomic store fails closed with 503
    const noRedisRes = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_1,
          ...paidConsentHeaders(),
        },
        body: JSON.stringify({ text: '叉燒飯', locale: 'zh-TW' }),
      }),
      {
        ...(wranglerVars as AppBindings),
        OPENAI_API_KEY: 'sk-or-fake-local-test',
        AI_ACCOUNT_TERMS_VERIFIED: 'true',
      }
    );
    expect(noRedisRes.status).toBe(503);
    expect(((await noRedisRes.json()) as { error: { code: string } }).error.code).toBe(
      'QUOTA_STORE_UNAVAILABLE'
    );
    expect(upstreamFetch).not.toHaveBeenCalled();

    expect(checklistRaw).toContain('GLOBAL_DAILY_QUOTA=50');
    expect(checklistRaw).toMatch(/^- \[ \].*Cloud Run.*待部署/m);
  });

  it('blocks 11th per-device request and 51st cross-device global request without IP burst interference across memory, file, and simulated Redis stores', async () => {
    const DEVICE_6 = '66666666-6666-4666-8666-666666666666';
    const devices = [
      { id: DEVICE_1, ip: '10.50.0.1' },
      { id: DEVICE_2, ip: '10.50.0.2' },
      { id: DEVICE_3, ip: '10.50.0.3' },
      { id: DEVICE_4, ip: '10.50.0.4' },
      { id: DEVICE_5, ip: '10.50.0.5' },
      { id: DEVICE_6, ip: '10.50.0.6' },
    ] as const;

    const env: AppBindings = {
      AI_PROVIDER: 'mock',
      MOCK_AI: 'true',
      MOCK_DELAY_MS: '0',
      DAILY_QUOTA: '10',
      GLOBAL_DAILY_QUOTA: '50',
      AI_ACCOUNT_TERMS_VERIFIED: 'false',
      AI_DISCLOSURE_VERSION: CURRENT_AI_DISCLOSURE_VERSION,
      TRUSTED_PROXY_MODE: 'none',
      IP_BURST_LIMIT: '15',
    };

    const storeFactories = [
      {
        name: 'InMemoryQuotaStore',
        create: async () => new InMemoryQuotaStore(),
      },
      {
        name: 'FileQuotaStore',
        create: async () => new FileQuotaStore(await makeTempStateFile()),
      },
      {
        name: 'RedisRestQuotaStore (local fake)',
        create: async () => makeAtomicStore().store,
      },
    ];

    const externalFetch = vi.fn();
    vi.stubGlobal('fetch', externalFetch);

    for (const factory of storeFactories) {
      const store = await factory.create();
      const reqIpMap = new WeakMap<Request, string>();
      const app = createApp({
        getQuotaStore: () => store,
        getRemoteAddress: (req) => reqIpMap.get(req),
      });

      const send = (req: Request, ip: string) => {
        reqIpMap.set(req, ip);
        return app.fetch(req, env);
      };

      // 1) Health and initial quota check consume 0 quota
      const healthRes = await send(
        new Request('http://localhost/api/v1/health'),
        devices[0].ip
      );
      expect(healthRes.status).toBe(200);
      expect(((await healthRes.json()) as { mode: string }).mode).toBe('mock');

      const initQuotaRes = await send(
        new Request('http://localhost/api/v1/quota', {
          headers: { 'X-Device-Id': devices[0].id },
        }),
        devices[0].ip
      );
      expect(initQuotaRes.status).toBe(200);
      const initQuota = QuotaResponseSchema.parse(await initQuotaRes.json());
      expect(initQuota.dailyLimit).toBe(10);
      expect(initQuota.used).toBe(0);
      expect(initQuota.remaining).toBe(10);
      expect(initQuota.globalDailyLimit).toBe(50);
      expect(initQuota.globalUsed).toBe(0);
      expect(initQuota.globalRemaining).toBe(50);
      expect(initQuota.globalExhausted).toBe(false);

      // 2) Device 1 sends 10 requests across all 4 AI endpoints -> all 200
      const firstTextRes = await send(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Device-Id': devices[0].id },
          body: JSON.stringify({ text: '叉燒飯', locale: 'zh-TW' }),
        }),
        devices[0].ip
      );
      expect(firstTextRes.status).toBe(200);
      const mealPayload = await firstTextRes.json();

      const remainingDevice1Calls: Array<{ path: string; body: unknown }> = [
        {
          path: '/api/v1/analyze/photo',
          body: { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'zh-TW' },
        },
        {
          path: '/api/v1/analyze/label',
          body: { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'zh-TW' },
        },
        {
          path: '/api/v1/analyze/refine',
          body: { currentMeal: mealPayload, instruction: '少飯', locale: 'zh-TW' },
        },
        { path: '/api/v1/analyze/text', body: { text: '雞蛋仔', locale: 'zh-TW' } },
        {
          path: '/api/v1/analyze/photo',
          body: { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'en' },
        },
        {
          path: '/api/v1/analyze/label',
          body: { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'en' },
        },
        {
          path: '/api/v1/analyze/refine',
          body: { currentMeal: mealPayload, instruction: '去皮', locale: 'zh-TW' },
        },
        { path: '/api/v1/analyze/text', body: { text: '凍檸茶走甜', locale: 'zh-TW' } },
        {
          path: '/api/v1/analyze/photo',
          body: { imageBase64: '/9j/4AAQ==', mimeType: 'image/jpeg', locale: 'zh-TW' },
        },
      ];

      for (const call of remainingDevice1Calls) {
        const res = await send(
          new Request(`http://localhost${call.path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Device-Id': devices[0].id },
            body: JSON.stringify(call.body),
          }),
          devices[0].ip
        );
        expect(res.status, `${factory.name} device1 ${call.path}`).toBe(200);
      }

      // 3) Device 1's 11th request is blocked by QUOTA_EXCEEDED (not RATE_LIMITED / not GLOBAL_QUOTA_EXCEEDED)
      const eleventhRes = await send(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Device-Id': devices[0].id },
          body: JSON.stringify({ text: '第11次', locale: 'zh-TW' }),
        }),
        devices[0].ip
      );
      expect(eleventhRes.status, `${factory.name} device1 11th`).toBe(429);
      const eleventhBody = (await eleventhRes.json()) as {
        error: {
          code: string;
          details: { scope: string; dailyLimit: number; used: number; remaining: number; resetAt: string };
        };
      };
      expect(eleventhBody.error.code).toBe('QUOTA_EXCEEDED');
      expect(eleventhBody.error.code).not.toBe('RATE_LIMITED');
      expect(eleventhBody.error.code).not.toBe('GLOBAL_QUOTA_EXCEEDED');
      expect(eleventhBody.error.details.scope).toBe('device');
      expect(eleventhBody.error.details.dailyLimit).toBe(10);
      expect(eleventhBody.error.details.used).toBe(10);
      expect(eleventhBody.error.details.remaining).toBe(0);
      expect(Number.isNaN(Date.parse(eleventhBody.error.details.resetAt))).toBe(false);

      // 4) Device 1 quota check shows globalUsed=10 (rejected 11th did NOT deduct global quota)
      const d1AfterRes = await send(
        new Request('http://localhost/api/v1/quota', {
          headers: { 'X-Device-Id': devices[0].id },
        }),
        devices[0].ip
      );
      expect(d1AfterRes.status).toBe(200);
      const d1After = QuotaResponseSchema.parse(await d1AfterRes.json());
      expect(d1After.used).toBe(10);
      expect(d1After.remaining).toBe(0);
      expect(d1After.globalDailyLimit).toBe(50);
      expect(d1After.globalUsed).toBe(10);
      expect(d1After.globalRemaining).toBe(40);
      expect(d1After.globalExhausted).toBe(false);

      // 5) Devices 2..5 each send 10 requests -> 40 more 200s (total 50/50)
      for (const dev of devices.slice(1, 5)) {
        for (let i = 0; i < 10; i++) {
          const res = await send(
            new Request('http://localhost/api/v1/analyze/text', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Device-Id': dev.id },
              body: JSON.stringify({ text: `${dev.id} meal ${i + 1}`, locale: 'en' }),
            }),
            dev.ip
          );
          expect(res.status, `${factory.name} ${dev.id} #${i + 1}`).toBe(200);
        }
      }

      // 6) Device 6's first request (overall 51st) is blocked by GLOBAL_QUOTA_EXCEEDED (not RATE_LIMITED)
      const fiftyFirstRes = await send(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Device-Id': devices[5].id },
          body: JSON.stringify({ text: '第51次', locale: 'zh-TW' }),
        }),
        devices[5].ip
      );
      expect(fiftyFirstRes.status, `${factory.name} global 51st`).toBe(429);
      const fiftyFirstBody = (await fiftyFirstRes.json()) as {
        error: {
          code: string;
          details: {
            scope: string;
            globalDailyLimit: number;
            globalUsed: number;
            globalRemaining: number;
            resetAt: string;
          };
        };
      };
      expect(fiftyFirstBody.error.code).toBe('GLOBAL_QUOTA_EXCEEDED');
      expect(fiftyFirstBody.error.code).not.toBe('RATE_LIMITED');
      expect(fiftyFirstBody.error.details.scope).toBe('global');
      expect(fiftyFirstBody.error.details.globalDailyLimit).toBe(50);
      expect(fiftyFirstBody.error.details.globalUsed).toBe(50);
      expect(fiftyFirstBody.error.details.globalRemaining).toBe(0);
      expect(Number.isNaN(Date.parse(fiftyFirstBody.error.details.resetAt))).toBe(false);

      // 7) Device 6 quota check confirms device quota untouched (used=0, remaining=10) & globalExhausted=true
      const d6QuotaRes = await send(
        new Request('http://localhost/api/v1/quota', {
          headers: { 'X-Device-Id': devices[5].id },
        }),
        devices[5].ip
      );
      expect(d6QuotaRes.status).toBe(200);
      const d6Quota = QuotaResponseSchema.parse(await d6QuotaRes.json());
      expect(d6Quota.dailyLimit).toBe(10);
      expect(d6Quota.used).toBe(0);
      expect(d6Quota.remaining).toBe(10);
      expect(d6Quota.globalDailyLimit).toBe(50);
      expect(d6Quota.globalUsed).toBe(50);
      expect(d6Quota.globalRemaining).toBe(0);
      expect(d6Quota.globalExhausted).toBe(true);
    }

    expect(externalFetch).not.toHaveBeenCalled();
  });
});
