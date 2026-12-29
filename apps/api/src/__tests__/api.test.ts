import { describe, expect, it } from 'vitest';
import {
  FoodAnalysisResponseSchema,
  PhotoAnalysisResponseSchema,
  HealthResponseSchema,
  QuotaResponseSchema,
  type FoodAnalysisResponse,
} from '@calos/shared';
import { createApp } from '../app.js';
import { MAX_BODY_BYTES } from '../middleware/payload-guard.js';
import {
  getUtcDateKey,
  KvQuotaStore,
  normalizeIp,
} from '../middleware/rate-limit.js';
import {
  extractInteractionText,
  stripBase64DataUrl,
} from '../services/gemini.js';
import type { AppBindings } from '../types.js';

const DEVICE_ID_1 = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID_2 = '22222222-2222-4222-8222-222222222222';

function makeTestEnv(overrides?: Partial<AppBindings>): AppBindings {
  return {
    MOCK_AI: 'true',
    MOCK_DELAY_MS: '0',
    DAILY_QUOTA: '30',
    IP_BURST_LIMIT: '15',
    GEMINI_MODEL: 'gemini-4-hydrogen',
    ...overrides,
  };
}

function createMockKvNamespace() {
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

describe('Calos Hono API (@calos/api)', () => {
  describe('GET /api/v1/health', () => {
    it('returns mock mode and default gemini-4-hydrogen without X-Device-Id', async () => {
      const app = createApp();
      const res = await app.fetch(
        new Request('http://localhost/api/v1/health'),
        makeTestEnv()
      );

      expect(res.status).toBe(200);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');

      const body = HealthResponseSchema.parse(await res.json());
      expect(body).toEqual({
        status: 'ok',
        mode: 'mock',
        model: 'gemini-4-hydrogen',
      });
    });

    it('reports gemini mode and custom model when GEMINI_API_KEY is set and MOCK_AI=false', async () => {
      const app = createApp();
      const res = await app.fetch(
        new Request('http://localhost/api/v1/health'),
        makeTestEnv({
          GEMINI_API_KEY: 'test-key-placeholder',
          MOCK_AI: 'false',
          GEMINI_MODEL: 'gemini-3.5-flash-lite',
        })
      );

      expect(res.status).toBe(200);
      const body = HealthResponseSchema.parse(await res.json());
      expect(body).toEqual({
        status: 'ok',
        mode: 'gemini',
        model: 'gemini-3.5-flash-lite',
      });
    });
  });

  describe('GET /api/v1/quota', () => {
    it('rejects missing or invalid X-Device-Id with 400 INVALID_DEVICE_ID', async () => {
      const app = createApp();

      const missingRes = await app.fetch(
        new Request('http://localhost/api/v1/quota'),
        makeTestEnv()
      );
      expect(missingRes.status).toBe(400);
      const missingJson = (await missingRes.json()) as { error: { code: string } };
      expect(missingJson.error.code).toBe('INVALID_DEVICE_ID');

      const badRes = await app.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: { 'X-Device-Id': 'not-a-uuid-v4' },
        }),
        makeTestEnv()
      );
      expect(badRes.status).toBe(400);
      const badJson = (await badRes.json()) as { error: { code: string } };
      expect(badJson.error.code).toBe('INVALID_DEVICE_ID');
    });

    it('reads device quota without incrementing and tracks usage after analyze calls', async () => {
      const app = createApp();
      const env = makeTestEnv({ DAILY_QUOTA: '5' });

      const q1 = await app.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: { 'X-Device-Id': DEVICE_ID_1 },
        }),
        env
      );
      expect(q1.status).toBe(200);
      const q1Body = QuotaResponseSchema.parse(await q1.json());
      expect(q1Body.dailyLimit).toBe(5);
      expect(q1Body.used).toBe(0);
      expect(q1Body.remaining).toBe(5);
      expect(Date.parse(q1Body.resetAt)).toBeGreaterThan(Date.now());

      // Second read does not increment
      const q2 = await app.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: { 'X-Device-Id': DEVICE_ID_1 },
        }),
        env
      );
      const q2Body = QuotaResponseSchema.parse(await q2.json());
      expect(q2Body.used).toBe(0);

      // Perform one text analysis
      const analyzeRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({ text: '雞腿便當', locale: 'zh-TW' }),
        }),
        env
      );
      expect(analyzeRes.status).toBe(200);

      const q3 = await app.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: { 'X-Device-Id': DEVICE_ID_1 },
        }),
        env
      );
      const q3Body = QuotaResponseSchema.parse(await q3.json());
      expect(q3Body.used).toBe(1);
      expect(q3Body.remaining).toBe(4);
    });
  });

  describe('POST /api/v1/analyze/photo', () => {
    it('returns bilingual zh-TW and en food analyses and handles nutrition label + data URL prefix', async () => {
      const app = createApp();
      const env = makeTestEnv();

      const zhRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/photo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({
            imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
            mimeType: 'image/jpeg',
            note: '雞腿便當',
            locale: 'zh-TW',
          }),
        }),
        env
      );
      expect(zhRes.status).toBe(200);
      const zhData = FoodAnalysisResponseSchema.parse(await zhRes.json());
      expect(zhData.status).toBe('ok');
      expect(zhData.sourceKind).toBe('photo_food');
      expect(zhData.mealTitle).toContain('雞腿便當');
      expect(zhData.items.length).toBeGreaterThan(1);
      const zhSum = zhData.items.reduce((acc, item) => acc + item.calories, 0);
      expect(zhData.totalCalories).toBeCloseTo(zhSum, 1);

      const enLabelRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/photo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({
            imageBase64: 'iVBORw0KGgoAAAANSUhEUg==',
            mimeType: 'image/png',
            note: 'nutrition label',
            locale: 'en',
          }),
        }),
        env
      );
      expect(enLabelRes.status).toBe(200);
      const enLabelData = PhotoAnalysisResponseSchema.parse(await enLabelRes.json());
      expect(enLabelData.resultType).toBe('label');
      expect(enLabelData.status).toBe('ok');
      expect(enLabelData.sourceKind).toBe('photo_label');
      if (enLabelData.resultType === 'label') {
        expect(enLabelData.basis).toBe('per_100g');
        expect(enLabelData.productName).toBeTruthy();
      }
    });

    it('applies distinct portion and prep modifiers for photo notes (empty vs 吃一半 vs 飯減半 vs 不吃飯 vs 去皮, 飯減半)', async () => {
      const app = createApp();
      const env = makeTestEnv();

      async function analyzeWithNote(note?: string) {
        const res = await app.fetch(
          new Request('http://localhost/api/v1/analyze/photo', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Device-Id': DEVICE_ID_1,
            },
            body: JSON.stringify({
              imageBase64: '/9j/4AAQSkZJRg==',
              mimeType: 'image/jpeg',
              ...(note !== undefined ? { note } : {}),
              locale: 'zh-TW',
            }),
          }),
          env
        );
        expect(res.status).toBe(200);
        return FoodAnalysisResponseSchema.parse(await res.json());
      }

      const baseline = await analyzeWithNote();
      const ateHalf = await analyzeWithNote('吃一半');
      const halfRice = await analyzeWithNote('飯減半');
      const noRice = await analyzeWithNote('不吃飯');
      const skinlessHalfRice = await analyzeWithNote('去皮, 飯減半');

      const riceItem = baseline.items.find((i) => i.name.includes('飯'));
      expect(riceItem).toBeDefined();
      const fullRiceCal = riceItem!.calories;

      // 吃一半 halves every item -> totalCalories == half of baseline
      expect(ateHalf.totalCalories).toBeCloseTo(baseline.totalCalories * 0.5, 1);

      // 飯減半 halves ONLY rice -> totalCalories == baseline - half rice
      expect(halfRice.totalCalories).toBeCloseTo(baseline.totalCalories - fullRiceCal * 0.5, 1);
      expect(halfRice.items.find((i) => i.name.includes('雞腿'))?.calories).toBe(
        baseline.items.find((i) => i.name.includes('雞腿'))?.calories
      );

      // 不吃飯 removes rice -> totalCalories == baseline - full rice
      expect(noRice.items.some((i) => i.name.includes('飯'))).toBe(false);
      expect(noRice.totalCalories).toBeCloseTo(baseline.totalCalories - fullRiceCal, 1);

      // 去皮, 飯減半 applies BOTH skinless chicken reduction and half rice
      expect(skinlessHalfRice.totalCalories).toBeLessThan(halfRice.totalCalories);
      expect(skinlessHalfRice.items.find((i) => i.name.includes('雞腿'))?.name).toContain('去皮');
      expect(skinlessHalfRice.items.find((i) => i.name.includes('飯'))?.calories).toBeCloseTo(
        fullRiceCal * 0.5,
        1
      );

      // All five outcomes are distinct
      const totals = new Set([
        baseline.totalCalories,
        ateHalf.totalCalories,
        halfRice.totalCalories,
        noRice.totalCalories,
        skinlessHalfRice.totalCalories,
      ]);
      expect(totals.size).toBe(5);
    });

    it('returns not_food with empty items and zero totals when image is non-food', async () => {
      const app = createApp();
      const res = await app.fetch(
        new Request('http://localhost/api/v1/analyze/photo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({
            imageBase64: '/9j/4AAQSkZJRg==',
            mimeType: 'image/jpeg',
            note: '非食物測試',
            locale: 'zh-TW',
          }),
        }),
        makeTestEnv()
      );

      expect(res.status).toBe(200);
      const data = FoodAnalysisResponseSchema.parse(await res.json());
      expect(data.status).toBe('not_food');
      expect(data.items).toEqual([]);
      expect(data.totalCalories).toBe(0);
    });

    it('returns 400 INVALID_JSON on malformed JSON and 400 VALIDATION_ERROR on invalid schema', async () => {
      const app = createApp();
      const env = makeTestEnv();

      const badJsonRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/photo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: '{invalid-json',
        }),
        env
      );
      expect(badJsonRes.status).toBe(400);
      const badJson = (await badJsonRes.json()) as { error: { code: string } };
      expect(badJson.error.code).toBe('INVALID_JSON');

      const badSchemaRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/photo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({
            imageBase64: '',
            mimeType: 'image/gif',
            locale: 'fr',
          }),
        }),
        env
      );
      expect(badSchemaRes.status).toBe(400);
      const badSchema = (await badSchemaRes.json()) as { error: { code: string } };
      expect(badSchema.error.code).toBe('VALIDATION_ERROR');
    });

    it('enforces 2 MB payload limit with 413 PAYLOAD_TOO_LARGE', async () => {
      const app = createApp();
      const env = makeTestEnv();

      const oversizedString = 'A'.repeat(MAX_BODY_BYTES + 1024);
      const bodyPayload = JSON.stringify({
        imageBase64: oversizedString,
        mimeType: 'image/jpeg',
        locale: 'en',
      });

      const res = await app.fetch(
        new Request('http://localhost/api/v1/analyze/photo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: bodyPayload,
        }),
        env
      );

      expect(res.status).toBe(413);
      const errBody = (await res.json()) as { error: { code: string } };
      expect(errBody.error.code).toBe('PAYLOAD_TOO_LARGE');

      // Also verify Content-Length precheck
      const headerOnlyRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': String(MAX_BODY_BYTES + 1),
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({ text: 'apple', locale: 'en' }),
        }),
        env
      );
      expect(headerOnlyRes.status).toBe(413);
    });
  });

  describe('POST /api/v1/analyze/text & /refine', () => {
    it('analyzes text meal and refines it with one-sentence instruction', async () => {
      const app = createApp();
      const env = makeTestEnv();

      const textRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({
            text: 'Braised chicken drumstick bento',
            locale: 'en',
          }),
        }),
        env
      );
      expect(textRes.status).toBe(200);
      const meal = FoodAnalysisResponseSchema.parse(await textRes.json());
      expect(meal.sourceKind).toBe('text_ai');
      expect(meal.totalCalories).toBeGreaterThan(0);

      const refineRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/refine', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({
            currentMeal: meal,
            instruction: 'skinless chicken and half rice',
            locale: 'en',
          }),
        }),
        env
      );
      expect(refineRes.status).toBe(200);
      const refined: FoodAnalysisResponse = FoodAnalysisResponseSchema.parse(
        await refineRes.json()
      );
      expect(refined.totalCalories).toBeLessThan(meal.totalCalories);
    });

    it('rejects refine request when imageBase64 is provided without mimeType', async () => {
      const app = createApp();
      const env = makeTestEnv();

      const textRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({ text: 'iced latte', locale: 'en' }),
        }),
        env
      );
      const meal = await textRes.json();

      const badRefine = await app.fetch(
        new Request('http://localhost/api/v1/analyze/refine', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({
            currentMeal: meal,
            instruction: 'unsweetened',
            imageBase64: '/9j/4AAQSkZJRg==',
            locale: 'en',
          }),
        }),
        env
      );
      expect(badRefine.status).toBe(400);
      const body = (await badRefine.json()) as { error: { code: string } };
      expect(body.error.code).toBe('VALIDATION_ERROR');
    });

    it('applies portion modifiers on analyze/text and composes combined modifiers on analyze/refine', async () => {
      const app = createApp();
      const env = makeTestEnv();

      const baseTextRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({ text: '雞腿便當', locale: 'zh-TW' }),
        }),
        env
      );
      expect(baseTextRes.status).toBe(200);
      const baseMeal = FoodAnalysisResponseSchema.parse(await baseTextRes.json());

      const textHalfRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({ text: '雞腿便當 吃一半', locale: 'zh-TW' }),
        }),
        env
      );
      expect(textHalfRes.status).toBe(200);
      const textHalfMeal = FoodAnalysisResponseSchema.parse(await textHalfRes.json());

      const textHalfRiceRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({ text: '雞腿便當 飯減半', locale: 'zh-TW' }),
        }),
        env
      );
      expect(textHalfRiceRes.status).toBe(200);
      const textHalfRiceMeal = FoodAnalysisResponseSchema.parse(await textHalfRiceRes.json());

      expect(textHalfMeal.totalCalories).toBeCloseTo(baseMeal.totalCalories * 0.5, 1);
      expect(textHalfRiceMeal.totalCalories).toBeGreaterThan(textHalfMeal.totalCalories);
      expect(textHalfRiceMeal.totalCalories).toBeLessThan(baseMeal.totalCalories);

      // Refine with combined "去皮, 微糖" on a meal containing both chicken and tea
      const comboMeal: FoodAnalysisResponse = {
        ...baseMeal,
        items: [
          ...baseMeal.items,
          {
            name: '茉莉綠茶（含蔗糖）',
            portionLabel: '1 大杯 (700ml)',
            estimatedGrams: 700,
            calories: 160,
            proteinG: 0,
            carbsG: 40,
            fatG: 0,
            sugarG: null,
            sodiumMg: null,
          },
        ],
        totalCalories: baseMeal.totalCalories + 160,
        totalCarbsG: baseMeal.totalCarbsG + 40,
      };

      const refineComboRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/refine', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({
            currentMeal: comboMeal,
            instruction: '去皮, 微糖',
            locale: 'zh-TW',
          }),
        }),
        env
      );
      expect(refineComboRes.status).toBe(200);
      const refinedCombo = FoodAnalysisResponseSchema.parse(await refineComboRes.json());
      const refinedChicken = refinedCombo.items.find((i) => i.name.includes('雞腿'));
      const refinedTea = refinedCombo.items.find((i) => i.name.includes('綠茶'));
      const refinedRice = refinedCombo.items.find((i) => i.name.includes('白飯'));

      expect(refinedChicken?.name).toContain('去皮');
      expect(refinedChicken?.calories).toBeCloseTo(340 * 0.72, 1);
      expect(refinedTea?.name).toContain('微糖');
      expect(refinedTea?.carbsG).toBe(30);
      expect(refinedTea?.calories).toBe(120);
      // Rice untouched by "去皮, 微糖"
      expect(refinedRice?.calories).toBe(260);

      // Refine with "飯減半" halves only rice
      const refineHalfRiceRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/refine', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({
            currentMeal: baseMeal,
            instruction: '飯減半',
            locale: 'zh-TW',
          }),
        }),
        env
      );
      expect(refineHalfRiceRes.status).toBe(200);
      const refinedHalfRice = FoodAnalysisResponseSchema.parse(await refineHalfRiceRes.json());
      expect(refinedHalfRice.totalCalories).toBeCloseTo(baseMeal.totalCalories - 130, 1);
    });
  });

  describe('Rate Limiting & Daily Device Quota (429)', () => {
    it('enforces device daily quota limit and returns resetAt on 429 QUOTA_EXCEEDED', async () => {
      const app = createApp();
      const env = makeTestEnv({ DAILY_QUOTA: '2', IP_BURST_LIMIT: '50' });

      for (let i = 0; i < 2; i++) {
        const res = await app.fetch(
          new Request('http://localhost/api/v1/analyze/text', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Device-Id': DEVICE_ID_1,
            },
            body: JSON.stringify({ text: 'iced latte', locale: 'en' }),
          }),
          env
        );
        expect(res.status).toBe(200);
      }

      const exceededRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
          },
          body: JSON.stringify({ text: 'iced latte', locale: 'en' }),
        }),
        env
      );
      expect(exceededRes.status).toBe(429);
      const errBody = (await exceededRes.json()) as {
        error: { code: string; details: { resetAt: string; remaining: number } };
      };
      expect(errBody.error.code).toBe('QUOTA_EXCEEDED');
      expect(errBody.error.details.remaining).toBe(0);
      expect(Date.parse(errBody.error.details.resetAt)).toBeGreaterThan(Date.now());

      // A different device is unaffected
      const otherDeviceRes = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_2,
          },
          body: JSON.stringify({ text: 'iced latte', locale: 'en' }),
        }),
        env
      );
      expect(otherDeviceRes.status).toBe(200);
    });

    it('enforces per-IP burst rate limit with 429 RATE_LIMITED', async () => {
      const app = createApp();
      const env = makeTestEnv({
        DAILY_QUOTA: '100',
        IP_BURST_LIMIT: '3',
        TRUSTED_PROXY_MODE: 'cloudflare',
      });

      for (let i = 0; i < 3; i++) {
        const res = await app.fetch(
          new Request('http://localhost/api/v1/quota', {
            headers: {
              'X-Device-Id': DEVICE_ID_1,
              'CF-Connecting-IP': '203.0.113.10',
            },
          }),
          env
        );
        expect(res.status).toBe(200);
      }

      const limitedRes = await app.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: {
            'X-Device-Id': DEVICE_ID_1,
            'CF-Connecting-IP': '203.0.113.10',
          },
        }),
        env
      );
      expect(limitedRes.status).toBe(429);
      expect(limitedRes.headers.get('Retry-After')).toBeTruthy();
      const limitedBody = (await limitedRes.json()) as { error: { code: string } };
      expect(limitedBody.error.code).toBe('RATE_LIMITED');

      // Different IP is still allowed
      const otherIpRes = await app.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: {
            'X-Device-Id': DEVICE_ID_1,
            'CF-Connecting-IP': '203.0.113.11',
          },
        }),
        env
      );
      expect(otherIpRes.status).toBe(200);
    });
  });

  describe('KvQuotaStore & Gemini Helper Utilities', () => {
    it('persists device daily quota and IP burst counters in Cloudflare KV with expected keys and TTLs', async () => {
      const { kv, store } = createMockKvNamespace();
      const kvStore = new KvQuotaStore(kv);
      const fixedNow = new Date('2026-12-15T10:30:00.000Z');
      const dateKey = getUtcDateKey(fixedNow);

      const initial = await kvStore.getDeviceQuota(DEVICE_ID_1, 2, fixedNow);
      expect(initial.used).toBe(0);
      expect(initial.remaining).toBe(2);

      const inc1 = await kvStore.checkAndIncrementDeviceQuota(DEVICE_ID_1, 2, fixedNow);
      expect(inc1.allowed).toBe(true);
      expect(inc1.used).toBe(1);

      const quotaKey = `quota:${dateKey}:${DEVICE_ID_1}`;
      expect(store.get(quotaKey)).toEqual({ value: '1', expirationTtl: 90_000 });

      const inc2 = await kvStore.checkAndIncrementDeviceQuota(DEVICE_ID_1, 2, fixedNow);
      expect(inc2.allowed).toBe(true);
      expect(inc2.remaining).toBe(0);

      const inc3 = await kvStore.checkAndIncrementDeviceQuota(DEVICE_ID_1, 2, fixedNow);
      expect(inc3.allowed).toBe(false);

      const burst1 = await kvStore.checkIpBurst('198.51.100.5', 1, 60, fixedNow);
      expect(burst1.allowed).toBe(true);
      const ipEntry = Array.from(store.entries()).find(([k]) => k.startsWith('ip:'));
      expect(ipEntry?.[1].expirationTtl).toBe(120);

      const burst2 = await kvStore.checkIpBurst('198.51.100.5', 1, 60, fixedNow);
      expect(burst2.allowed).toBe(false);
    });

    it('uses KV store automatically via createApp when env.QUOTA_KV is bound', async () => {
      const { kv, store } = createMockKvNamespace();
      const app = createApp();
      const env = makeTestEnv({ QUOTA_KV: kv, DAILY_QUOTA: '2' });

      const res = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID_1,
            'CF-Connecting-IP': '198.51.100.8',
          },
          body: JSON.stringify({ text: '牛肉麵', locale: 'zh-TW' }),
        }),
        env
      );

      expect(res.status).toBe(200);
      expect(Array.from(store.keys()).some((k) => k.startsWith('quota:'))).toBe(true);
      expect(Array.from(store.keys()).some((k) => k.startsWith('ip:'))).toBe(true);
    });

    it('strips data URL prefixes and extracts text across output_text, steps, and legacy outputs', () => {
      expect(stripBase64DataUrl('  data:image/webp;base64,UklGRg==  ')).toBe('UklGRg==');
      expect(stripBase64DataUrl('rawBase64==')).toBe('rawBase64==');

      expect(extractInteractionText({ output_text: '{"status":"ok"}' })).toBe('{"status":"ok"}');
      expect(
        extractInteractionText({
          steps: [
            { type: 'thought', content: [{ type: 'text', text: 'thinking' }] },
            { type: 'model_output', content: [{ type: 'text', text: '{"a":1}' }] },
          ],
        })
      ).toBe('{"a":1}');
      expect(
        extractInteractionText({
          outputs: [{ type: 'text', text: '{"legacy":true}' }],
        })
      ).toBe('{"legacy":true}');
    });

    it('normalizes IPv4:port / [IPv6]:port and returns 404 for unknown /analyze/* methods or paths', async () => {
      expect(normalizeIp('203.0.113.10:54321')).toBe('203.0.113.10');
      expect(normalizeIp('[2001:DB8::1]:443')).toBe('2001:db8::1');
      expect(normalizeIp('2001:DB8::1')).toBe('2001:db8::1');

      const app = createApp();
      const env = makeTestEnv({ IP_BURST_LIMIT: '1' });

      // Same IP with and without port shares the burst bucket
      const first = await app.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: {
            'X-Device-Id': DEVICE_ID_1,
            'X-Forwarded-For': '198.51.100.77:1111',
          },
        }),
        env
      );
      expect(first.status).toBe(200);

      const second = await app.fetch(
        new Request('http://localhost/api/v1/quota', {
          headers: {
            'X-Device-Id': DEVICE_ID_1,
            'CF-Connecting-IP': '198.51.100.77',
          },
        }),
        env
      );
      expect(second.status).toBe(429);

      // Unknown method or path under /api/v1/analyze returns 404 NOT_FOUND instead of 400 INVALID_JSON
      const getPhoto = await app.fetch(
        new Request('http://localhost/api/v1/analyze/photo', { method: 'GET' }),
        env
      );
      expect(getPhoto.status).toBe(404);
      const getPhotoJson = (await getPhoto.json()) as { error: { code: string } };
      expect(getPhotoJson.error.code).toBe('NOT_FOUND');

      const postUnknown = await app.fetch(
        new Request('http://localhost/api/v1/analyze/unknown', { method: 'POST' }),
        env
      );
      expect(postUnknown.status).toBe(404);
    });
  });
});
