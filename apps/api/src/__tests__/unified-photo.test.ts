import { describe, expect, it } from 'vitest';
import { PhotoAnalysisResponseSchema } from '@calos/shared';
import { mockAnalyzePhoto } from '../services/mock-analyzer.js';
import {
  isLabelPhotoRaw,
  normalizePhotoResponse,
} from '../services/normalize-analysis.js';
import { getPhotoSystemInstruction } from '../services/prompts.js';

describe('normalizePhotoResponse routing', () => {
  it('routes a readable label to the label branch with transcribed numbers', () => {
    const res = normalizePhotoResponse(
      {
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
      },
      { locale: 'zh-TW' }
    );
    expect(res.resultType).toBe('label');
    if (res.resultType === 'label') {
      expect(res.basis).toBe('per_100g');
      expect(res.calories).toBe(450);
      expect(res.sugarG).toBe(18);
    }
    expect(PhotoAnalysisResponseSchema.safeParse(res).success).toBe(true);
  });

  it('routes food to the food branch with category and assumption', () => {
    const res = normalizePhotoResponse(
      {
        resultType: 'food',
        status: 'ok',
        sourceKind: 'photo_food',
        mealTitle: '珍珠奶茶',
        suggestedMealType: 'snack',
        confidence: 'high',
        category: 'drink',
        assumption: '按全糖、中杯、鮮奶、含珍珠估算',
        items: [
          {
            name: '珍珠奶茶',
            portionLabel: '1 中杯',
            estimatedGrams: 500,
            calories: 420,
            proteinG: 6,
            carbsG: 72,
            fatG: 11,
            sugarG: null,
            sodiumMg: null,
          },
        ],
      },
      { locale: 'zh-TW' }
    );
    expect(res.resultType).toBe('food');
    if (res.resultType === 'food') {
      expect(res.category).toBe('drink');
      expect(res.items).toHaveLength(1);
      expect(res.totalCalories).toBe(420);
    }
  });

  it('unreadable label becomes label unclear with every number stripped', () => {
    const res = normalizePhotoResponse(
      {
        resultType: 'label',
        status: 'unclear',
        sourceKind: 'photo_label',
        productName: '某餅乾',
        basis: null,
        calories: 999,
        proteinG: 99,
        notes: '反光讀唔清',
      },
      { locale: 'zh-TW' }
    );
    expect(res.resultType).toBe('label');
    if (res.resultType === 'label') {
      expect(res.status).toBe('unclear');
      expect(res.calories).toBeNull();
      expect(res.proteinG).toBeNull();
      expect(res.basis).toBeNull();
    }
  });

  it('label ok without basis/energy is downgraded to unclear, never estimated', () => {
    const res = normalizePhotoResponse(
      {
        resultType: 'label',
        status: 'ok',
        sourceKind: 'photo_label',
        calories: 450,
      },
      { locale: 'en' }
    );
    expect(res.resultType).toBe('label');
    if (res.resultType === 'label') {
      expect(res.status).toBe('unclear');
      expect(res.calories).toBeNull();
    }
  });

  it('falls back to label fields when resultType is omitted', () => {
    expect(isLabelPhotoRaw({ basis: 'per_100g', calories: 100 })).toBe(true);
    expect(isLabelPhotoRaw({ sourceKind: 'photo_label', calories: 100 })).toBe(true);
    expect(
      isLabelPhotoRaw({
        sourceKind: 'photo_label',
        mealTitle: 'Protein Bar',
        items: [],
        totalCalories: 210,
      })
    ).toBe(false);
    expect(isLabelPhotoRaw({ resultType: 'food', basis: 'per_100g' })).toBe(false);
    expect(isLabelPhotoRaw({ resultType: 'label' })).toBe(true);
  });
});

describe('mock unified photo', () => {
  const base = { imageBase64: 'aGVsbG8=', mimeType: 'image/jpeg' as const, locale: 'zh-TW' as const };

  it('label hint returns the label branch', async () => {
    const res = await mockAnalyzePhoto({ ...base, note: '營養標籤' }, 0);
    expect(res.resultType).toBe('label');
    if (res.resultType === 'label') {
      expect(res.status).toBe('ok');
      expect(res.basis).toBe('per_100g');
    }
  });

  it('unclear label hint returns label unclear with null numbers', async () => {
    const res = await mockAnalyzePhoto({ ...base, note: '標籤 模糊 unclear' }, 0);
    expect(res.resultType).toBe('label');
    if (res.resultType === 'label') {
      expect(res.status).toBe('unclear');
      expect(res.calories).toBeNull();
    }
  });

  it('food hint returns the food branch', async () => {
    const res = await mockAnalyzePhoto({ ...base, note: '雞腿便當' }, 0);
    expect(res.resultType).toBe('food');
    if (res.resultType === 'food') {
      expect(res.items.length).toBeGreaterThan(0);
    }
  });
});

describe('unified photo prompt', () => {
  it('instructs one-call classify then branch, label never estimated', () => {
    const sys = getPhotoSystemInstruction('zh-TW');
    expect(sys).toContain('resultType');
    expect(sys).toContain('"label"');
    expect(sys).toContain('"food"');
    expect(sys).toContain('unclear');
    expect(sys).toContain('NEVER fall back to estimating');
  });
});
