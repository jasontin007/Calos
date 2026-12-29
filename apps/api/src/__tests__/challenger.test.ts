import { describe, expect, it } from 'vitest';
import {
  FoodAnalysisResponseSchema,
  QuotaResponseSchema,
} from '@calos/shared';
import { createApp } from '../app.js';
import { MAX_BODY_BYTES } from '../middleware/payload-guard.js';
import {
  KvQuotaStore,
  getNextUtcMidnightIso,
  getUtcDateKey,
} from '../middleware/rate-limit.js';
import { extractInteractionText } from '../services/gemini.js';
import type { AppBindings } from '../types.js';

const DEVICE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DEVICE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function makeEnv(overrides?: Partial<AppBindings>): AppBindings {
  return {
    MOCK_AI: 'true',
    MOCK_DELAY_MS: '0',
    DAILY_QUOTA: '30',
    IP_BURST_LIMIT: '15',
    GEMINI_MODEL: 'gemini-4-hydrogen',
    ...overrides,
  };
}

function createMockKv() {
  const store = new Map<string, { value: string; expirationTtl?: number }>();
  const kv = {
    async get(key: string) {
      return store.get(key)?.value ?? null;
    },
    async put(key: string, value: string, options?: { expirationTtl?: number }) {
      store.set(key, { value, expirationTtl: options?.expirationTtl });
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list() {
      return { keys: [], list_complete: true, cacheStatus: null };
    },
    async getWithMetadata() {
      return { value: null, metadata: null, cacheStatus: null };
    },
  } as unknown as KVNamespace;
  return { kv, store };
}

function makeStreamingRequestWithoutContentLength(
  url: string,
  payload: string,
  deviceId: string
): Request {
  const bytes = new TextEncoder().encode(payload);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const chunkSize = 64 * 1024;
      for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
        controller.enqueue(bytes.subarray(offset, offset + chunkSize));
      }
      controller.close();
    },
  });

  const reqInit: RequestInit & { duplex: 'half' } = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Id': deviceId,
    },
    body: stream,
    duplex: 'half',
  };

  return new Request(url, reqInit);
}

describe('Calos API empirical challenger probes', () => {
  it('returns 400 INVALID_JSON on malformed, empty, or whitespace JSON bodies', async () => {
    const app = createApp();
    const env = makeEnv();

    for (const rawBody of ['{broken-json', '', '   \n\t  ', '{"a":']) {
      const res = await app.request(
        '/api/v1/analyze/text',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_A,
          },
          body: rawBody,
        },
        env
      );
      expect(res.status).toBe(400);
      const json = (await res.json()) as { error: { code: string } };
      expect(json.error.code).toBe('INVALID_JSON');
    }

    // Valid JSON non-object primitives map cleanly to 400 VALIDATION_ERROR
    for (const primitive of ['null', '[]', '123', '"hello"']) {
      const res = await app.request(
        '/api/v1/analyze/text',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_A,
          },
          body: primitive,
        },
        env
      );
      expect(res.status).toBe(400);
      const json = (await res.json()) as { error: { code: string } };
      expect(json.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('rejects > 2 MB streaming body WITHOUT Content-Length header with 413 PAYLOAD_TOO_LARGE', async () => {
    const app = createApp();
    const env = makeEnv();

    const oversized = JSON.stringify({
      imageBase64: 'A'.repeat(MAX_BODY_BYTES + 256),
      mimeType: 'image/jpeg',
      locale: 'en',
    });

    const req = makeStreamingRequestWithoutContentLength(
      'http://localhost/api/v1/analyze/photo',
      oversized,
      DEVICE_A
    );
    expect(req.headers.get('content-length')).toBeNull();

    const res = await app.request(req, undefined, env);
    expect(res.status).toBe(413);
    const err = (await res.json()) as { error: { code: string } };
    expect(err.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('enforces 2 MB byte limit on multi-byte UTF-8 payloads even when char length < 2 MB and Content-Length is spoofed small', async () => {
    const app = createApp();
    const env = makeEnv();

    // 750,000 Traditional Chinese chars -> 750k chars (< 2M), but 2.25 MB in UTF-8 (> 2 MB)
    const multiByteBody = JSON.stringify({
      imageBase64: 'A',
      mimeType: 'image/jpeg',
      note: '雞'.repeat(750_000),
      locale: 'zh-TW',
    });
    expect(multiByteBody.length).toBeLessThan(MAX_BODY_BYTES);
    expect(new TextEncoder().encode(multiByteBody).byteLength).toBeGreaterThan(
      MAX_BODY_BYTES
    );

    const req = new Request('http://localhost/api/v1/analyze/photo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': '100', // Spoofed small Content-Length
        'X-Device-Id': DEVICE_A,
      },
      body: multiByteBody,
    });

    const res = await app.request(req, undefined, env);
    expect(res.status).toBe(413);
    const err = (await res.json()) as { error: { code: string } };
    expect(err.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects AnalyzeRefineRequest with imageBase64 but missing mimeType with 400 VALIDATION_ERROR', async () => {
    const app = createApp();
    const env = makeEnv();

    const baseRes = await app.request(
      '/api/v1/analyze/text',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_A,
        },
        body: JSON.stringify({ text: '雞腿便當', locale: 'zh-TW' }),
      },
      env
    );
    expect(baseRes.status).toBe(200);
    const currentMeal = await baseRes.json();

    const refineRes = await app.request(
      '/api/v1/analyze/refine',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_A,
        },
        body: JSON.stringify({
          currentMeal,
          instruction: '去皮',
          imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
          locale: 'zh-TW',
        }),
      },
      env
    );
    expect(refineRes.status).toBe(400);
    const body = (await refineRes.json()) as {
      error: { code: string; details?: { fieldErrors?: Record<string, string[]> } };
    };
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details?.fieldErrors?.mimeType).toBeDefined();
  });

  it('returns compliant not_food responses in both zh-TW and en for photo and text endpoints', async () => {
    const app = createApp();
    const env = makeEnv();

    const photoNotFood = await app.request(
      '/api/v1/analyze/photo',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_A,
        },
        body: JSON.stringify({
          imageBase64: '/9j/4AAQSkZJRg==',
          mimeType: 'image/jpeg',
          note: 'not food laptop',
          locale: 'en',
        }),
      },
      env
    );
    expect(photoNotFood.status).toBe(200);
    const photoParsed = FoodAnalysisResponseSchema.parse(
      await photoNotFood.json()
    );
    expect(photoParsed.status).toBe('not_food');
    expect(photoParsed.items).toEqual([]);
    expect(photoParsed.totalCalories).toBe(0);

    const textNotFood = await app.request(
      '/api/v1/analyze/text',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_A,
        },
        body: JSON.stringify({
          text: '非食物 螺絲起子',
          locale: 'zh-TW',
        }),
      },
      env
    );
    expect(textNotFood.status).toBe(200);
    const textParsed = FoodAnalysisResponseSchema.parse(
      await textNotFood.json()
    );
    expect(textParsed.status).toBe('not_food');
    expect(textParsed.items).toEqual([]);
    expect(textParsed.totalCalories).toBe(0);
  });

  it('hard-caps device quota at 10/day even when legacy DAILY_QUOTA=30 is set under concurrent requests and rejects 11th+ with 429 QUOTA_EXCEEDED and resetAt', async () => {
    const app = createApp();
    const env = makeEnv({ DAILY_QUOTA: '30', IP_BURST_LIMIT: '100' });

    const requests = Array.from({ length: 15 }, (_, idx) =>
      app.request(
        '/api/v1/analyze/text',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_A,
            'CF-Connecting-IP': `198.51.100.${(idx % 50) + 1}`,
          },
          body: JSON.stringify({ text: `meal ${idx}`, locale: 'en' }),
        },
        env
      )
    );

    const responses = await Promise.all(requests);
    const statuses = responses.map((r) => r.status);
    const okCount = statuses.filter((s) => s === 200).length;
    const quotaExceeded = responses.filter((r) => r.status === 429);

    expect(okCount).toBe(10);
    expect(quotaExceeded).toHaveLength(5);

    const expectedResetAt = getNextUtcMidnightIso(new Date());
    for (const res of quotaExceeded) {
      const err = (await res.json()) as {
        error: {
          code: string;
          details: { dailyLimit: number; used: number; remaining: number; resetAt: string };
        };
      };
      expect(err.error.code).toBe('QUOTA_EXCEEDED');
      expect(err.error.details.dailyLimit).toBe(10);
      expect(err.error.details.used).toBe(10);
      expect(err.error.details.remaining).toBe(0);
      expect(err.error.details.resetAt).toBe(expectedResetAt);
    }

    // Quota endpoint reflects 10/10 used without incrementing
    const quotaRes = await app.request(
      '/api/v1/quota',
      { headers: { 'X-Device-Id': DEVICE_A } },
      env
    );
    expect(quotaRes.status).toBe(200);
    const quotaBody = QuotaResponseSchema.parse(await quotaRes.json());
    expect(quotaBody.used).toBe(10);
    expect(quotaBody.remaining).toBe(0);

    // Separate device still has full quota
    const deviceBRes = await app.request(
      '/api/v1/analyze/text',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_B,
        },
        body: JSON.stringify({ text: 'salad', locale: 'en' }),
      },
      env
    );
    expect(deviceBRes.status).toBe(200);
  });

  it('handles KvQuotaStore edge cases: corrupted values, boundary 30->31, clamped remaining, UTC rollover, and min TTL', async () => {
    const { kv, store } = createMockKv();
    const kvStore = new KvQuotaStore(kv);

    const beforeMidnight = new Date('2026-12-15T23:59:59.500Z');
    const afterMidnight = new Date('2026-12-16T00:00:00.500Z');
    const dateKey = getUtcDateKey(beforeMidnight);

    // Corrupted / negative KV values fail closed instead of resetting to 0
    store.set(`quota:${dateKey}:${DEVICE_A}`, { value: 'not-a-number' });
    await expect(
      kvStore.getDeviceQuota(DEVICE_A, 10, beforeMidnight)
    ).rejects.toThrow(/Corrupt KV quota counter/i);

    store.set(`quota:${dateKey}:${DEVICE_A}`, { value: '-12' });
    await expect(
      kvStore.getDeviceQuota(DEVICE_A, 10, beforeMidnight)
    ).rejects.toThrow(/Corrupt KV quota counter/i);

    // Stored value exceeding dailyLimit clamps remaining to 0 and denies increment
    store.set(`quota:${dateKey}:${DEVICE_A}`, { value: '35' });
    const overQuota = await kvStore.getDeviceQuota(DEVICE_A, 30, beforeMidnight);
    expect(overQuota.used).toBe(35);
    expect(overQuota.remaining).toBe(0);
    const blocked = await kvStore.checkAndIncrementDeviceQuota(
      DEVICE_A,
      30,
      beforeMidnight
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);

    // Exact 30 allowed -> 31st blocked on DEVICE_B
    for (let i = 1; i <= 30; i += 1) {
      const inc = await kvStore.checkAndIncrementDeviceQuota(
        DEVICE_B,
        30,
        beforeMidnight
      );
      expect(inc.allowed).toBe(true);
      expect(inc.used).toBe(i);
      expect(inc.remaining).toBe(30 - i);
    }
    const thirtyFirst = await kvStore.checkAndIncrementDeviceQuota(
      DEVICE_B,
      30,
      beforeMidnight
    );
    expect(thirtyFirst.allowed).toBe(false);
    expect(thirtyFirst.used).toBe(30);
    expect(thirtyFirst.remaining).toBe(0);
    expect(thirtyFirst.resetAt).toBe('2026-12-16T00:00:00.000Z');

    // UTC midnight rollover resets quota for new UTC date
    const nextDay = await kvStore.checkAndIncrementDeviceQuota(
      DEVICE_B,
      30,
      afterMidnight
    );
    expect(nextDay.allowed).toBe(true);
    expect(nextDay.used).toBe(1);
    expect(nextDay.remaining).toBe(29);
    expect(nextDay.resetAt).toBe('2026-12-17T00:00:00.000Z');

    // IP burst TTL enforces >= 120s even for short windowSeconds
    await kvStore.checkIpBurst('203.0.113.77', 5, 10, beforeMidnight);
    const ipEntry = Array.from(store.entries()).find(([k]) =>
      k.endsWith(':203.0.113.77')
    );
    expect(ipEntry?.[1].expirationTtl).toBe(120);
  });

  it('extractInteractionText handles output_text precedence, whitespace fallback, multi-part steps, and legacy outputs', () => {
    // 1. output_text takes precedence when non-empty
    expect(
      extractInteractionText({
        output_text: '{"winner":"output_text"}',
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'text', text: '{"winner":"steps"}' }],
          },
        ],
      })
    ).toBe('{"winner":"output_text"}');

    // 2. Whitespace-only output_text falls back to steps (model_output) and ignores thought/non-text parts
    expect(
      extractInteractionText({
        output_text: '   \n\t  ',
        steps: [
          { type: 'thought', content: [{ type: 'text', text: 'internal reasoning' }] },
          {
            type: 'model_output',
            content: [
              { type: 'image' },
              { type: 'text', text: '{"part1":' },
            ],
          },
          {
            type: 'model_output',
            content: [{ type: 'text', text: 'true}' }],
          },
        ],
        outputs: [{ type: 'text', text: '{"winner":"outputs"}' }],
      })
    ).toBe('{"part1":true}');

    // 3. Empty/whitespace steps fall back to legacy outputs
    expect(
      extractInteractionText({
        output_text: '',
        steps: [{ type: 'model_output', content: [{ type: 'text', text: '  ' }] }],
        outputs: [
          { type: 'text', text: '{"legacy":' },
          { type: 'text', text: '123}' },
        ],
      })
    ).toBe('{"legacy":123}');

    // 4. Empty interaction returns empty string
    expect(extractInteractionText({})).toBe('');
  });
});
