import { describe, expect, it } from 'vitest';
import { FoodAnalysisResponseSchema } from '@calos/shared';
import { normalizeAnalysisResponse } from '../services/normalize-analysis.js';
import { analyzeFoodPhotoWithOpenAICompatible } from '../services/openai-compatible.js';
import { buildPhotoUserPrompt, getPhotoSystemInstruction } from '../services/prompts.js';

describe('normalizeAnalysisResponse & Nutrition Label Recovery', () => {
  it('synthesizes 1 item when status=ok, items=[], and top-level totals are present (photo_label)', () => {
    const normalized = normalizeAnalysisResponse(
      {
        status: 'ok',
        sourceKind: 'photo_label',
        mealTitle: '高纖豆漿',
        suggestedMealType: 'breakfast',
        confidence: 'high',
        servingSize: '1 瓶 (330ml)',
        items: [],
        totalCalories: 210,
        totalProteinG: 8.5,
        totalCarbsG: 26,
        totalFatG: 7.2,
      },
      { locale: 'zh-TW', defaultSourceKind: 'photo_food' }
    );

    expect(FoodAnalysisResponseSchema.safeParse(normalized).success).toBe(true);
    expect(normalized.status).toBe('ok');
    expect(normalized.sourceKind).toBe('photo_label');
    expect(normalized.items).toHaveLength(1);
    expect(normalized.items[0]).toEqual({
      name: '高纖豆漿',
      portionLabel: '1 瓶 (330ml)',
      estimatedGrams: 330,
      calories: 210,
      proteinG: 8.5,
      carbsG: 26,
      fatG: 7.2,
      sugarG: null,
      sodiumMg: null,
    });
    expect(normalized.totalCalories).toBe(210);
    expect(normalized.totalProteinG).toBe(8.5);
    expect(normalized.totalCarbsG).toBe(26);
    expect(normalized.totalFatG).toBe(7.2);
  });

  it('recovers photo_label with empty items through analyzeFoodPhotoWithOpenAICompatible', async () => {
    const mockFetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  status: 'ok',
                  sourceKind: 'photo_label',
                  mealTitle: 'Protein Bar',
                  suggestedMealType: 'snack',
                  confidence: 'high',
                  items: [],
                  totalCalories: 210,
                  totalProteinG: 8.5,
                  totalCarbsG: 26,
                  totalFatG: 7.2,
                }),
              },
            },
          ],
        }),
        { status: 200 }
      )) as unknown as typeof fetch;

    const result = await analyzeFoodPhotoWithOpenAICompatible({
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'sk-test',
      model: 'qwen/qwen2.5-vl-72b-instruct',
      fetchFn: mockFetch,
      request: {
        imageBase64: '/9j/4AAQSkZJRg==',
        mimeType: 'image/jpeg',
        locale: 'en',
      },
    });

    expect(result.resultType).toBe('food');
    expect(result.status).toBe('ok');
    if (result.resultType === 'food') {
      expect(result.items).toHaveLength(1);
      expect(result.totalCalories).toBe(210);
    }
  });

  it('coerces stringified numbers, unit suffixes, kJ strings, and snake_case aliases', () => {
    const normalized = normalizeAnalysisResponse(
      {
        status: 'ok',
        source_kind: 'photo_label',
        meal_title: '燕麥飲',
        suggested_meal_type: 'snack',
        confidence: 'medium',
        items: [
          {
            item_name: '燕麥奶',
            portion_label: '每份 250ml',
            estimated_grams: '250g',
            calories: '210 kcal',
            protein_g: '4.5g',
            carbs_g: '32.0 g',
            fat_g: '6.2g',
          },
          {
            name: '脆片',
            portion: '1 包 (30g)',
            calories: '160',
            protein: '2.5',
            carbohydrates: '1,000',
            fat: '3.0',
          },
        ],
      },
      { locale: 'zh-TW' }
    );

    expect(normalized.sourceKind).toBe('photo_label');
    expect(normalized.items[0]).toEqual({
      name: '燕麥奶',
      portionLabel: '每份 250ml',
      estimatedGrams: 250,
      calories: 210,
      proteinG: 4.5,
      carbsG: 32,
      fatG: 6.2,
      sugarG: null,
      sodiumMg: null,
    });
    expect(normalized.items[1]).toEqual({
      name: '脆片',
      portionLabel: '1 包 (30g)',
      estimatedGrams: 30,
      calories: 160,
      proteinG: 2.5,
      carbsG: 1000,
      fatG: 3,
      sugarG: null,
      sodiumMg: null,
    });
    expect(normalized.totalCalories).toBe(370);

    // kJ string conversion (with and without space, plus mixed kJ/kcal) and Chinese units (克/毫升)
    const kjNoSpace = normalizeAnalysisResponse(
      {
        status: 'ok',
        sourceKind: 'photo_label',
        mealTitle: 'Sparkling Juice',
        servingSize: '每份 330毫升',
        items: [],
        calories: '837kJ',
        protein_g: '0g',
        carbs_g: '48g',
        fat_g: '0g',
      },
      { locale: 'zh-TW' }
    );
    expect(kjNoSpace.items).toHaveLength(1);
    expect(kjNoSpace.items[0].estimatedGrams).toBe(330);
    expect(kjNoSpace.totalCalories).toBeCloseTo(200, 0);

    const kjMixedAndChineseGrams = normalizeAnalysisResponse(
      {
        status: 'ok',
        sourceKind: 'photo_label',
        mealTitle: '堅果棒',
        items: [
          {
            name: '堅果棒',
            portion_label: '1 份 (100克)',
            calories: '837kJ (200kcal)',
            protein_g: '6g',
            carbs_g: '20g',
            fat_g: '10g',
          },
        ],
      },
      { locale: 'zh-TW' }
    );
    expect(kjMixedAndChineseGrams.items[0].estimatedGrams).toBe(100);
    expect(kjMixedAndChineseGrams.totalCalories).toBe(200);
  });

  it('downgrades status=ok with empty items and all-zero totals to status=unclear with localized notes', () => {
    const zh = normalizeAnalysisResponse(
      {
        status: 'ok',
        sourceKind: 'photo_label',
        mealTitle: '',
        suggestedMealType: 'snack',
        confidence: 'low',
        items: [],
        totalCalories: 0,
        totalProteinG: 0,
        totalCarbsG: 0,
        totalFatG: 0,
      },
      { locale: 'zh-TW' }
    );
    expect(zh.status).toBe('unclear');
    expect(zh.items).toEqual([]);
    expect(zh.notes).toBeTruthy();
    expect(zh.mealTitle).toBe('無法清晰辨識');

    const en = normalizeAnalysisResponse(
      {
        status: 'ok',
        sourceKind: 'photo_food',
        mealTitle: '',
        items: [],
      },
      { locale: 'en' }
    );
    expect(en.status).toBe('unclear');
    expect(en.notes).toBeTruthy();
    expect(en.mealTitle).toBe('Unclear image');
  });

  it('preserves not_food and rejects non-object payloads with 502 UPSTREAM_ERROR', () => {
    const notFood = normalizeAnalysisResponse(
      {
        status: 'not_food',
        sourceKind: 'photo_food',
        mealTitle: '',
        suggestedMealType: 'snack',
        confidence: 'high',
        items: [],
      },
      { locale: 'en' }
    );
    expect(notFood.status).toBe('not_food');
    expect(notFood.items).toEqual([]);

    expect(() => normalizeAnalysisResponse('bad', { locale: 'en' })).toThrowError(
      /not a JSON object/
    );
  });

  it('includes explicit items[] and kJ / 4.184 instructions in photo prompts', () => {
    const sysZh = getPhotoSystemInstruction('zh-TW');
    const sysEn = getPhotoSystemInstruction('en');
    const userPrompt = buildPhotoUserPrompt({ locale: 'zh-TW' });

    for (const text of [sysZh, sysEn, userPrompt]) {
      expect(text).toContain('items[]');
      expect(text).toContain('photo_label');
      expect(text).toContain('kJ / 4.184');
    }
  });

  it('synthesizes mealTitle when items.length > 0, maps foods/dishes aliases, numeric confidence, sourceKind shorthand, and energy_kj', () => {
    const normalized = normalizeAnalysisResponse(
      {
        status: 'ok',
        sourceKind: 'label',
        mealTitle: '   ',
        confidence: 0.85,
        foods: [
          {
            name: '燕麥飲',
            portionLabel: '1 瓶 (300ml)',
            energy_kj: 627.6,
            protein_g: 4,
            carbs_g: 25,
            fat_g: 3,
          },
          {
            name: '茶葉蛋',
            portionLabel: '1 顆',
            energy: 313.8,
            energyUnit: 'kJ',
            protein_g: 6.5,
            carbs_g: 1,
            fat_g: 5,
          },
        ],
      },
      { locale: 'zh-TW' }
    );

    expect(normalized.status).toBe('ok');
    expect(normalized.sourceKind).toBe('photo_label');
    expect(normalized.confidence).toBe('high');
    expect(normalized.mealTitle).toBe('燕麥飲、茶葉蛋');
    expect(normalized.items).toHaveLength(2);
    expect(normalized.items[0].calories).toBeCloseTo(150, 0);
    expect(normalized.items[1].calories).toBeCloseTo(75, 0);
    expect(normalized.totalCalories).toBeCloseTo(225, 0);

    const dishesMedium = normalizeAnalysisResponse(
      {
        status: 'ok',
        sourceKind: 'food',
        confidence: '0.5',
        dishes: [
          {
            name: 'Grilled Salmon',
            portion: '150g',
            calories: 310,
            protein: 32,
            carbs: 0,
            fat: 19,
          },
        ],
      },
      { locale: 'en' }
    );
    expect(dishesMedium.sourceKind).toBe('photo_food');
    expect(dishesMedium.confidence).toBe('medium');
    expect(dishesMedium.mealTitle).toBe('Grilled Salmon');
  });
});

describe('category fallback inference', () => {
  function baseRaw(mealTitle: string, extra: Record<string, unknown> = {}) {
    return {
      status: 'ok',
      sourceKind: 'text_ai',
      mealTitle,
      suggestedMealType: 'lunch',
      confidence: 'high',
      items: [
        { name: mealTitle, portionLabel: '1 份', estimatedGrams: 500, calories: 600, proteinG: 20, carbsG: 80, fatG: 20 },
      ],
      totalCalories: 600,
      totalProteinG: 20,
      totalCarbsG: 80,
      totalFatG: 20,
      ...extra,
    };
  }

  it('infers drink for 珍珠奶茶 when model returns other and no assumption', () => {
    const n = normalizeAnalysisResponse(baseRaw('珍珠奶茶', { category: 'other' }), { locale: 'zh-TW' });
    expect(n.category).toBe('drink');
    expect(n.assumption).toBe('按全糖、中杯、鮮奶估算');
  });

  it('infers two_dish for 兩餸飯 ahead of generic rice keywords', () => {
    const n = normalizeAnalysisResponse(baseRaw('兩餸飯'), { locale: 'zh-TW' });
    expect(n.category).toBe('two_dish');
    expect(n.assumption).toContain('正常飯量');
  });

  it('infers rice_noodle for 炒飯 and soup_noodle for 湯麵', () => {
    expect(normalizeAnalysisResponse(baseRaw('揚州炒飯'), { locale: 'zh-TW' }).category).toBe('rice_noodle');
    expect(normalizeAnalysisResponse(baseRaw('雲吞湯麵'), { locale: 'zh-TW' }).category).toBe('soup_noodle');
  });

  it('stays other for unrecognised meals', () => {
    const n = normalizeAnalysisResponse(baseRaw('神秘料理'), { locale: 'zh-TW' });
    expect(n.category).toBe('other');
    expect(n.assumption).toBe('按一般一人份量估算');
  });

  it('keeps a correct model category and assumption untouched', () => {
    const n = normalizeAnalysisResponse(
      baseRaw('珍珠奶茶', { category: 'drink', assumption: '按微糖、大杯估算' }),
      { locale: 'zh-TW' }
    );
    expect(n.category).toBe('drink');
    expect(n.assumption).toBe('按微糖、大杯估算');
  });

  it('uses English default assumption for en locale', () => {
    const n = normalizeAnalysisResponse(baseRaw('Bubble Tea'), { locale: 'en' });
    expect(n.category).toBe('drink');
    expect(n.assumption).toContain('full sugar');
  });
});
