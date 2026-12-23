import { describe, expect, it } from 'vitest';
import {
  LabelAnalysisResponseSchema,
  QuotaResponseSchema,
} from '@calos/shared';
import { createApp } from '../app.js';
import { mockAnalyzeLabel } from '../services/mock-analyzer.js';
import {
  normalizeAnalysisResponse,
  normalizeLabelResponse,
} from '../services/normalize-analysis.js';
import { analyzeLabelPhotoWithOpenAICompatible } from '../services/openai-compatible.js';
import { getLabelSystemInstruction } from '../services/prompts.js';
import type { AppBindings } from '../types.js';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';

function makeTestEnv(overrides?: Partial<AppBindings>): AppBindings {
  return {
    MOCK_AI: 'true',
    MOCK_DELAY_MS: '0',
    DAILY_QUOTA: '30',
    IP_BURST_LIMIT: '15',
    ...overrides,
  };
}

describe('normalizeLabelResponse', () => {
  it('keeps every transcribed field (per_100g, sugar, sodium, net content)', () => {
    const label = normalizeLabelResponse(
      {
        status: 'ok',
        sourceKind: 'photo_label',
        productName: '燕麥餅乾',
        basis: 'per_100g',
        netContent: 200,
        netContentUnit: 'g',
        calories: 450,
        proteinG: 6,
        carbsG: 65,
        sugarG: 18,
        fatG: 18,
        sodiumMg: 320,
        suggestedMealType: 'snack',
        confidence: 'high',
      },
      { locale: 'zh-TW' }
    );
    expect(label).toMatchObject({
      status: 'ok',
      productName: '燕麥餅乾',
      basis: 'per_100g',
      netContent: 200,
      netContentUnit: 'g',
      calories: 450,
      sugarG: 18,
      sodiumMg: 320,
    });
    expect(LabelAnalysisResponseSchema.parse(label)).toEqual(label);
  });

  it('missing nutrients stay null, never 0', () => {
    const label = normalizeLabelResponse(
      { status: 'ok', basis: 'per_100ml', calories: 42, sugarG: 10.6 },
      { locale: 'en' }
    );
    expect(label.proteinG).toBeNull();
    expect(label.sodiumMg).toBeNull();
    expect(label.netContent).toBeNull();
    expect(label.sugarG).toBe(10.6);
  });

  it('accepts basis aliases and snake_case fields', () => {
    const label = normalizeLabelResponse(
      {
        status: 'ok',
        basis: '每份',
        serving_size: '30克',
        servings_per_package: 4,
        net_content: '120g',
        energy_kcal: 150,
        protein_g: 2,
        sugars: 5,
        sodium_mg: 90,
      },
      { locale: 'zh-TW' }
    );
    expect(label.basis).toBe('per_serving');
    expect(label.servingSize).toBe(30);
    expect(label.servingUnit).toBe('g');
    expect(label.servingsPerPackage).toBe(4);
    expect(label.netContent).toBe(120);
    expect(label.netContentUnit).toBe('g');
    expect(label.sugarG).toBe(5);
    expect(label.sodiumMg).toBe(90);
  });

  it('converts kJ-only energy to kcal', () => {
    const label = normalizeLabelResponse(
      { status: 'ok', basis: 'per_100g', calories: null, energyKj: 1883 },
      { locale: 'en' }
    );
    expect(label.status).toBe('ok');
    expect(label.calories).toBeCloseTo(450, 0);
  });

  it('converts sodium grams to milligrams', () => {
    const fromField = normalizeLabelResponse(
      { status: 'ok', basis: 'per_100g', calories: 100, sodium_g: 0.32 },
      { locale: 'en' }
    );
    expect(fromField.sodiumMg).toBe(320);
    const fromString = normalizeLabelResponse(
      { status: 'ok', basis: 'per_100g', calories: 100, sodium: '0.32g' },
      { locale: 'en' }
    );
    expect(fromString.sodiumMg).toBe(320);
  });

  it('unclear strips every number even if the model sent some', () => {
    const label = normalizeLabelResponse(
      {
        status: 'unclear',
        basis: 'per_100g',
        calories: 450,
        sugarG: 18,
        sodiumMg: 320,
        netContent: 200,
      },
      { locale: 'zh-TW' }
    );
    expect(label.status).toBe('unclear');
    expect(label.basis).toBeNull();
    expect(label.calories).toBeNull();
    expect(label.sugarG).toBeNull();
    expect(label.sodiumMg).toBeNull();
    expect(label.netContent).toBeNull();
    expect(label.notes).toBeTruthy();
  });

  it('ok without basis or energy is downgraded to unclear (no guessing)', () => {
    const noBasis = normalizeLabelResponse(
      { status: 'ok', calories: 450, sugarG: 18 },
      { locale: 'en' }
    );
    expect(noBasis.status).toBe('unclear');
    expect(noBasis.calories).toBeNull();

    const noEnergy = normalizeLabelResponse(
      { status: 'ok', basis: 'per_100g', sugarG: 18 },
      { locale: 'en' }
    );
    expect(noEnergy.status).toBe('unclear');
    expect(noEnergy.sugarG).toBeNull();
  });
});

describe('normalizeAnalysisResponse sugar/sodium carry-through', () => {
  it('keeps item sugar/sodium and totals; absent stays null', () => {
    const withLabelValues = normalizeAnalysisResponse(
      {
        status: 'ok',
        sourceKind: 'photo_label',
        mealTitle: '燕麥餅乾',
        suggestedMealType: 'snack',
        confidence: 'high',
        category: 'packaged',
        items: [
          {
            name: '燕麥餅乾',
            portionLabel: '100g',
            estimatedGrams: 100,
            calories: 450,
            proteinG: 6,
            carbsG: 65,
            fatG: 18,
            sugarG: 18,
            sodiumMg: 320,
          },
        ],
      },
      { locale: 'zh-TW' }
    );
    expect(withLabelValues.items[0].sugarG).toBe(18);
    expect(withLabelValues.items[0].sodiumMg).toBe(320);
    expect(withLabelValues.totalSugarG).toBe(18);
    expect(withLabelValues.totalSodiumMg).toBe(320);

    const without = normalizeAnalysisResponse(
      {
        status: 'ok',
        sourceKind: 'photo_food',
        mealTitle: '雞腿便當',
        suggestedMealType: 'lunch',
        confidence: 'medium',
        category: 'two_dish',
        items: [
          {
            name: '雞腿',
            portionLabel: '1 支',
            estimatedGrams: 160,
            calories: 340,
            proteinG: 26,
            carbsG: 4.5,
            fatG: 24,
          },
        ],
      },
      { locale: 'zh-TW' }
    );
    expect(without.items[0].sugarG).toBeNull();
    expect(without.totalSugarG).toBeNull();
    expect(without.totalSodiumMg).toBeNull();
  });
});

describe('mock label analyzer + prompt', () => {
  it('mock returns a per-100g label with net content, sugar and sodium', async () => {
    const label = await mockAnalyzeLabel(
      { imageBase64: 'aGVsbG8=', mimeType: 'image/jpeg', locale: 'zh-TW' },
      0
    );
    expect(label.status).toBe('ok');
    expect(label.basis).toBe('per_100g');
    expect(label.netContent).toBe(200);
    expect(label.sugarG).toBe(18);
    expect(label.sodiumMg).toBe(320);
    expect(LabelAnalysisResponseSchema.parse(label)).toEqual(label);
  });

  it('mock unclear note returns all-null numbers', async () => {
    const label = await mockAnalyzeLabel(
      {
        imageBase64: 'aGVsbG8=',
        mimeType: 'image/jpeg',
        note: '模糊',
        locale: 'zh-TW',
      },
      0
    );
    expect(label.status).toBe('unclear');
    expect(label.calories).toBeNull();
    expect(label.basis).toBeNull();
  });

  it('label prompt forbids estimating and requires basis + unclear handling', () => {
    const instruction = getLabelSystemInstruction('zh-TW');
    expect(instruction).toContain('never estimate');
    expect(instruction).toContain('per_100g');
    expect(instruction).toContain('per_serving');
    expect(instruction).toContain('"unclear"');
    expect(instruction).toContain('sodiumMg');
    expect(instruction).toContain('energyKj');
  });
});

describe('POST /api/v1/analyze/label', () => {
  it('returns the mock label and draws from the shared daily quota', async () => {
    const app = createApp();
    const env = makeTestEnv({ DAILY_QUOTA: '2' });

    const labelRes = await app.fetch(
      new Request('http://localhost/api/v1/analyze/label', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_ID,
        },
        body: JSON.stringify({
          imageBase64: 'aGVsbG8=',
          mimeType: 'image/jpeg',
          locale: 'zh-TW',
        }),
      }),
      env
    );
    expect(labelRes.status).toBe(200);
    const label = LabelAnalysisResponseSchema.parse(await labelRes.json());
    expect(label.status).toBe('ok');
    expect(label.basis).toBe('per_100g');

    // One label call + one text call exhaust the shared quota of 2.
    const textRes = await app.fetch(
      new Request('http://localhost/api/v1/analyze/text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_ID,
        },
        body: JSON.stringify({ text: '雞腿便當', locale: 'zh-TW' }),
      }),
      env
    );
    expect(textRes.status).toBe(200);

    const quotaRes = await app.fetch(
      new Request('http://localhost/api/v1/quota', {
        headers: { 'X-Device-Id': DEVICE_ID },
      }),
      env
    );
    const quota = QuotaResponseSchema.parse(await quotaRes.json());
    expect(quota.used).toBe(2);
    expect(quota.remaining).toBe(0);

    const thirdRes = await app.fetch(
      new Request('http://localhost/api/v1/analyze/label', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_ID,
        },
        body: JSON.stringify({
          imageBase64: 'aGVsbG8=',
          mimeType: 'image/jpeg',
          locale: 'zh-TW',
        }),
      }),
      env
    );
    expect(thirdRes.status).toBe(429);
  });

  it('validates the label payload', async () => {
    const app = createApp();
    const res = await app.fetch(
      new Request('http://localhost/api/v1/analyze/label', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': DEVICE_ID,
        },
        body: JSON.stringify({ locale: 'zh-TW' }),
      }),
      makeTestEnv()
    );
    expect(res.status).toBe(400);
  });
});

describe('OpenAI-compatible label provider', () => {
  it('sends the label contract and normalizes the transcription', async () => {
    let sentBody: { messages?: Array<{ role: string; content: unknown }> } = {};
    const fetchFn = async (_url: unknown, init?: { body?: string }) => {
      sentBody = JSON.parse(init?.body ?? '{}');
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  status: 'ok',
                  sourceKind: 'photo_label',
                  productName: 'Oat Biscuits',
                  basis: 'per_100g',
                  netContent: 200,
                  netContentUnit: 'g',
                  calories: 450,
                  proteinG: 6,
                  carbsG: 65,
                  sugarG: 18,
                  fatG: 18,
                  sodiumMg: 320,
                  suggestedMealType: 'snack',
                  confidence: 'high',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const label = await analyzeLabelPhotoWithOpenAICompatible({
      baseUrl: 'http://localhost:11434/v1',
      model: 'test-model',
      fetchFn: fetchFn as typeof fetch,
      request: {
        imageBase64: 'aGVsbG8=',
        mimeType: 'image/jpeg',
        locale: 'en',
      },
    });

    expect(label.basis).toBe('per_100g');
    expect(label.sugarG).toBe(18);
    expect(label.sodiumMg).toBe(320);
    const system = String(sentBody.messages?.[0]?.content ?? '');
    expect(system).toContain('"basis"');
    expect(system).toContain('never estimate');
  });
});

describe('normalizeLabelResponse unit handling (review fixes)', () => {
  const base = { status: 'ok', basis: 'per_100g', calories: 100 };

  it('sodium: explicit unit string wins over the field name', () => {
    expect(
      normalizeLabelResponse({ ...base, sodiumMg: '0.42g' }, { locale: 'en' }).sodiumMg
    ).toBe(420);
    expect(
      normalizeLabelResponse({ ...base, sodium: '420mg' }, { locale: 'en' }).sodiumMg
    ).toBe(420);
    expect(
      normalizeLabelResponse({ ...base, sodium_g: '420mg' }, { locale: 'en' }).sodiumMg
    ).toBe(420);
    expect(
      normalizeLabelResponse({ ...base, sodium: '0.42 克' }, { locale: 'zh-TW' }).sodiumMg
    ).toBe(420);
  });

  it('sodium: bare small number stays milligrams, never guessed as grams', () => {
    // A low-sodium label can legitimately print 5mg; the prompt requires
    // the model to report mg, so normalize must not invent 5000mg.
    expect(
      normalizeLabelResponse({ ...base, sodiumMg: 5 }, { locale: 'en' }).sodiumMg
    ).toBe(5);
    expect(
      normalizeLabelResponse({ ...base, sodium: 0.42 }, { locale: 'en' }).sodiumMg
    ).toBe(0);
  });

  it('net content: kg and litres convert to g/ml', () => {
    const kg = normalizeLabelResponse(
      { ...base, netContent: '1.5kg' },
      { locale: 'en' }
    );
    expect(kg.netContent).toBe(1500);
    expect(kg.netContentUnit).toBe('g');

    const kgField = normalizeLabelResponse(
      { ...base, netContent: 1.5, netContentUnit: 'kg' },
      { locale: 'en' }
    );
    expect(kgField.netContent).toBe(1500);
    expect(kgField.netContentUnit).toBe('g');

    const litre = normalizeLabelResponse(
      { status: 'ok', basis: 'per_100ml', calories: 42, netContent: '1L' },
      { locale: 'en' }
    );
    expect(litre.netContent).toBe(1000);
    expect(litre.netContentUnit).toBe('ml');

    const litreField = normalizeLabelResponse(
      { status: 'ok', basis: 'per_100ml', calories: 42, netContent: 0.5, netContentUnit: 'litre' },
      { locale: 'en' }
    );
    expect(litreField.netContent).toBe(500);
    expect(litreField.netContentUnit).toBe('ml');

    const zh = normalizeLabelResponse(
      { ...base, netContent: '1公斤' },
      { locale: 'zh-TW' }
    );
    expect(zh.netContent).toBe(1000);
    expect(zh.netContentUnit).toBe('g');
  });

  it('serving size: kg/litre strings convert too', () => {
    const label = normalizeLabelResponse(
      { status: 'ok', basis: 'per_serving', calories: 110, servingSize: '0.25L' },
      { locale: 'en' }
    );
    expect(label.servingSize).toBe(250);
    expect(label.servingUnit).toBe('ml');
  });

  it('net content unit is not inferred from the basis', () => {
    const label = normalizeLabelResponse(
      { ...base, netContent: 200 },
      { locale: 'en' }
    );
    expect(label.netContent).toBe(200);
    expect(label.netContentUnit).toBeNull();
  });

  it('explicit net unit is kept even when it mismatches the basis', () => {
    const label = normalizeLabelResponse(
      { status: 'ok', basis: 'per_100ml', calories: 42, netContent: '500g' },
      { locale: 'en' }
    );
    expect(label.netContent).toBe(500);
    expect(label.netContentUnit).toBe('g');
  });
});
