import { describe, expect, it } from 'vitest';
import {
  AnalyzePhotoRequestSchema,
  AnalyzeRefineRequestSchema,
  AnalyzeTextRequestSchema,
  BackupPayloadSchema,
  CURRENT_AI_DISCLOSURE_VERSION,
  CreateMealInputSchema,
  FOOD_ANALYSIS_JSON_SCHEMA,
  FoodAnalysisResponseSchema,
  HealthResponseSchema,
  MealSchema,
  PRIVACY_CONTACT_EMAIL,
  PUBLIC_PRIVACY_POLICY_URL,
  QuotaResponseSchema,
  ReminderSettingSchema,
  UpdateMealInputSchema,
  UserProfileSchema,
  VERIFIED_AI_PROVIDER_ROUTES,
  WeightLogSchema,
  getAppDisclosedAiProviderRoute,
  getVerifiedAiProviderRoute,
  isAppDisclosedAiProviderRouteId,
  isVerifiedAiProviderRouteId,
} from '../index.js';

describe('Zod schemas and contracts', () => {
  it('validates FoodAnalysisResponseSchema rules for ok, not_food, unclear, and defaults', () => {
    const okParsed = FoodAnalysisResponseSchema.parse({
      status: 'ok',
      sourceKind: 'photo_food',
      mealTitle: 'Chicken Bento',
      suggestedMealType: 'lunch',
      confidence: 'high',
      items: [
        {
          name: 'Chicken Thigh',
          portionLabel: '1 piece',
          estimatedGrams: 150,
          calories: 300,
          proteinG: 25,
          carbsG: 5,
          fatG: 20,
        },
      ],
    });
    expect(okParsed.totalCalories).toBe(0);
    expect(okParsed.totalProteinG).toBe(0);

    // ok with blank mealTitle should fail
    expect(() =>
      FoodAnalysisResponseSchema.parse({
        status: 'ok',
        sourceKind: 'photo_food',
        mealTitle: '   ',
        suggestedMealType: 'lunch',
        confidence: 'high',
        items: [],
      })
    ).toThrow();

    // not_food allows blank mealTitle
    const notFoodParsed = FoodAnalysisResponseSchema.parse({
      status: 'not_food',
      sourceKind: 'photo_food',
      mealTitle: '',
      suggestedMealType: 'snack',
      confidence: 'high',
      items: [],
    });
    expect(notFoodParsed.mealTitle).toBe('');

    // unclear allows blank mealTitle
    expect(() =>
      FoodAnalysisResponseSchema.parse({
        status: 'unclear',
        sourceKind: 'photo_food',
        mealTitle: '',
        suggestedMealType: 'snack',
        confidence: 'low',
        items: [],
      })
    ).not.toThrow();
  });

  it('validates AnalyzePhotoRequestSchema, AnalyzeTextRequestSchema, and AnalyzeRefineRequestSchema', () => {
    const photo = AnalyzePhotoRequestSchema.parse({
      imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      mimeType: 'image/jpeg',
      note: 'half rice',
      locale: 'zh-TW',
    });
    expect(photo.imageBase64).toBe('/9j/4AAQSkZJRg==');

    expect(() =>
      AnalyzePhotoRequestSchema.parse({
        imageBase64: 'data:image/jpeg;base64,',
        mimeType: 'image/jpeg',
        locale: 'en',
      })
    ).toThrow();

    expect(() =>
      AnalyzeTextRequestSchema.parse({ text: '   ', locale: 'en' })
    ).toThrow();

    const currentMeal = FoodAnalysisResponseSchema.parse({
      status: 'ok',
      sourceKind: 'text_ai',
      mealTitle: 'Iced Latte',
      suggestedMealType: 'snack',
      confidence: 'medium',
      items: [
        {
          name: 'Iced Latte',
          portionLabel: '1 cup',
          estimatedGrams: 350,
          calories: 140,
          proteinG: 7,
          carbsG: 12,
          fatG: 7,
        },
      ],
    });

    // refine without image is valid
    expect(() =>
      AnalyzeRefineRequestSchema.parse({
        currentMeal,
        instruction: 'Make it unsweetened oat milk',
        locale: 'en',
      })
    ).not.toThrow();

    // refine with imageBase64 but missing mimeType must fail
    const missingMimeResult = AnalyzeRefineRequestSchema.safeParse({
      currentMeal,
      instruction: 'Remove skin',
      imageBase64: '/9j/4AAQSkZJRg==',
      locale: 'en',
    });
    expect(missingMimeResult.success).toBe(false);
    if (!missingMimeResult.success) {
      expect(missingMimeResult.error.issues[0]?.path).toEqual(['mimeType']);
    }

    // refine with imageBase64 and mimeType succeeds and strips prefix
    const validRefineWithImage = AnalyzeRefineRequestSchema.parse({
      currentMeal,
      instruction: 'Remove skin',
      imageBase64: 'data:image/png;base64,iVBORw0KGgo=',
      mimeType: 'image/png',
      locale: 'zh-TW',
    });
    expect(validRefineWithImage.imageBase64).toBe('iVBORw0KGgo=');
  });

  it('validates Health, Quota, Meal, Profile, WeightLog, ReminderSetting, and BackupPayload schemas', () => {
    expect(
      HealthResponseSchema.parse({
        status: 'ok',
        mode: 'mock',
        model: 'gemini-4-hydrogen',
      }).mode
    ).toBe('mock');

    expect(
      HealthResponseSchema.parse({
        status: 'ok',
        mode: 'gemini',
        model: 'gemini-4-hydrogen',
      }).mode
    ).toBe('gemini');

    expect(
      HealthResponseSchema.parse({
        status: 'ok',
        mode: 'openai_compatible',
        model: 'gpt-4o-mini',
      }).mode
    ).toBe('openai_compatible');

    expect(
      QuotaResponseSchema.parse({
        dailyLimit: 30,
        used: 3,
        remaining: 27,
        resetAt: '2026-12-16T00:00:00.000Z',
      }).remaining
    ).toBe(27);

    const profile = UserProfileSchema.parse({
      id: 1,
      gender: 'male',
      age: 28,
      heightCm: 170,
      weightKg: 68,
      targetWeightKg: 65,
      activityLevel: 'moderate',
      goalType: 'lose',
      weeklyRateKg: 0.5,
      targetCalories: 1950,
      targetProteinG: 146,
      targetCarbsG: 195,
      targetFatG: 65,
      isManualOverride: false,
      locale: 'zh-TW',
      unitSystem: 'metric',
      themeMode: 'system',
      onboardingCompleted: true,
      updatedAt: '2026-12-15T10:00:00.000Z',
    });

    const meal = MealSchema.parse({
      id: 'meal-1',
      dateKey: '2026-12-15',
      eatenAt: '2026-12-15T12:15:00.000Z',
      mealType: 'lunch',
      sourceType: 'photo_food',
      title: 'Chicken Bento',
      userNote: null,
      photoLocalUri: 'thumbnails/meal-1.jpg',
      totalCalories: 580,
      totalProteinG: 34,
      totalCarbsG: 61,
      totalFatG: 21,
      aiConfidence: 'high',
      isFavorite: true,
      createdAt: '2026-12-15T12:15:00.000Z',
      updatedAt: '2026-12-15T12:15:00.000Z',
      items: [
        {
          id: 'item-1',
          mealId: 'meal-1',
          name: 'Chicken Thigh',
          portionLabel: '1 piece',
          estimatedGrams: 160,
          quantityMultiplier: 1,
          baseCalories: 320,
          baseProteinG: 28,
          baseCarbsG: 4,
          baseFatG: 20,
          sortOrder: 0,
        },
      ],
    });

    const weightLog = WeightLogSchema.parse({
      id: 'w-1',
      dateKey: '2026-12-15',
      weightKg: 67.8,
      note: 'Morning',
      recordedAt: '2026-12-15T07:30:00.000Z',
    });

    const reminder = ReminderSettingSchema.parse({
      mealType: 'breakfast',
      enabled: true,
      hour: 8,
      minute: 30,
      notificationId: 'notif-1',
    });

    expect(() =>
      CreateMealInputSchema.parse({
        dateKey: '2026-12-15',
        eatenAt: '2026-12-15T12:00:00.000Z',
        mealType: 'lunch',
        sourceType: 'manual',
        title: 'Salad',
        items: [
          {
            name: 'Green Salad',
            portionLabel: '1 bowl',
            estimatedGrams: 200,
            baseCalories: 120,
            baseProteinG: 4,
            baseCarbsG: 12,
            baseFatG: 6,
          },
        ],
      })
    ).not.toThrow();

    expect(() =>
      UpdateMealInputSchema.parse({
        id: 'meal-1',
        isFavorite: false,
      })
    ).not.toThrow();

    const backup = BackupPayloadSchema.parse({
      schemaVersion: 1,
      exportedAt: '2026-12-15T13:00:00.000Z',
      profile,
      meals: [meal],
      weightLogs: [weightLog],
      reminderSettings: [reminder],
    });
    expect(backup.schemaVersion).toBe(1);

    expect(() =>
      BackupPayloadSchema.parse({
        schemaVersion: 2,
        exportedAt: '2026-12-15T13:00:00.000Z',
        profile,
        meals: [],
        weightLogs: [],
        reminderSettings: [],
      })
    ).toThrow();

    expect(FOOD_ANALYSIS_JSON_SCHEMA.properties.items.maxItems).toBe(20);
  });

  it('keeps app-disclosed AI provider routes aligned with CURRENT_AI_DISCLOSURE_VERSION and excludes google_gemini_api from app disclosure', () => {
    expect(isVerifiedAiProviderRouteId('openrouter_qwen3_vl_235b')).toBe(true);
    expect(isVerifiedAiProviderRouteId('google_gemini_api')).toBe(true);
    expect(getVerifiedAiProviderRoute('google_gemini_api')?.hasVerifiedAppDisclosure).toBe(false);
    expect(getVerifiedAiProviderRoute('google_gemini_api')?.disclosureVersion).toBeNull();

    expect(isAppDisclosedAiProviderRouteId('openrouter_qwen3_vl_235b')).toBe(true);
    expect(getAppDisclosedAiProviderRoute('openrouter_qwen3_vl_235b')?.disclosureVersion).toBe(
      CURRENT_AI_DISCLOSURE_VERSION
    );

    expect(isAppDisclosedAiProviderRouteId('google_gemini_api')).toBe(false);
    expect(getAppDisclosedAiProviderRoute('google_gemini_api')).toBeNull();

    for (const meta of Object.values(VERIFIED_AI_PROVIDER_ROUTES)) {
      if (meta.hasVerifiedAppDisclosure) {
        expect(meta.disclosureVersion).toBe(CURRENT_AI_DISCLOSURE_VERSION);
      } else {
        expect(meta.disclosureVersion).toBeNull();
      }
    }
  });

  it('publishes valid disclosure version, public HTTPS privacy policy URL, and contact email constants', () => {
    expect(CURRENT_AI_DISCLOSURE_VERSION).toBe('2026-12-30-v3');

    const parsedUrl = new URL(PUBLIC_PRIVACY_POLICY_URL);
    expect(parsedUrl.protocol).toBe('https:');
    expect(parsedUrl.hostname).toBe('jasontin007.github.io');
    expect(parsedUrl.pathname).toBe('/Calos/privacy/');

    expect(PRIVACY_CONTACT_EMAIL).toBe('jasonfan0311@gmail.com');
    expect(PRIVACY_CONTACT_EMAIL).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
  });
});
