import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyzePhoto } from '../services/api-client';

const here = dirname(fileURLToPath(import.meta.url));

function fetchReturning(body: unknown): typeof fetch {
  return (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;
}

const config = (body: unknown) => ({
  apiBaseUrl: 'http://localhost:8787',
  deviceId: 'device-1',
  aiConsentGranted: true,
  fetchFn: fetchReturning(body),
});
const payload = {
  imageBase64: 'aGVsbG8=',
  mimeType: 'image/jpeg' as const,
  locale: 'zh-TW' as const,
};

describe('analyzePhoto unified routing', () => {
  it('parses a label branch response for the label review page', async () => {
    const res = await analyzePhoto(
      config({
        resultType: 'label',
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
      }),
      payload
    );
    expect(res.resultType).toBe('label');
    if (res.resultType === 'label') {
      expect(res.basis).toBe('per_100g');
      expect(res.calories).toBe(450);
    }
  });

  it('parses a food branch response for the food review page', async () => {
    const res = await analyzePhoto(
      config({
        resultType: 'food',
        status: 'ok',
        sourceKind: 'photo_food',
        mealTitle: '兩餸飯',
        suggestedMealType: 'lunch',
        confidence: 'medium',
        category: 'two_dish',
        assumption: '按正常飯量、一般油量及汁量估算',
        items: [
          {
            name: '兩餸飯',
            portionLabel: '1 盒',
            estimatedGrams: 550,
            calories: 800,
            proteinG: 35,
            carbsG: 95,
            fatG: 28,
            sugarG: null,
            sodiumMg: null,
          },
        ],
        totalCalories: 800,
        totalProteinG: 35,
        totalCarbsG: 95,
        totalFatG: 28,
        totalSugarG: null,
        totalSodiumMg: null,
      }),
      payload
    );
    expect(res.resultType).toBe('food');
    if (res.resultType === 'food') {
      expect(res.category).toBe('two_dish');
      expect(res.items).toHaveLength(1);
    }
  });

  it('parses label unclear so capture can prompt a retake', async () => {
    const res = await analyzePhoto(
      config({
        resultType: 'label',
        status: 'unclear',
        sourceKind: 'photo_label',
        productName: null,
        basis: null,
        calories: null,
        notes: '讀唔清',
      }),
      payload
    );
    expect(res.resultType).toBe('label');
    expect(res.status).toBe('unclear');
  });

  it('capture screen has only photo and text modes and routes by resultType', () => {
    const source = readFileSync(join(here, '../app/capture.tsx'), 'utf8');
    expect(source).toContain("type CaptureMode = 'photo' | 'text'");
    expect(source).toContain("const CAPTURE_MODES: readonly CaptureMode[] = ['photo', 'text']");
    expect(source).toContain("response.resultType === 'label'");
    expect(source).toContain('navigateToReviewWithLabel');
    expect(source).toContain('navigateToReviewWithAnalysis');
    expect(source).toContain("kind: 'label_unclear'");
    expect(source).not.toContain('analyzeLabel');
    expect(source).not.toContain('modeLabel');
  });
});
