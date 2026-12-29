import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AI_CONSENT_ROUTE_HEADER,
  AI_DISCLOSURE_VERSION_HEADER,
  CURRENT_AI_DISCLOSURE_VERSION,
  FoodAnalysisResponseSchema,
  HealthResponseSchema,
  OPENROUTER_DISCLOSED_MODEL,
  OPENROUTER_PINNED_PROVIDER_ROUTING,
  isOpenRouterUrl,
  type FoodAnalysisResponse,
} from '@calos/shared';
import { createApp } from '../app.js';
import { InMemoryQuotaStore } from '../middleware/rate-limit.js';
import {
  analyzeFoodPhotoWithOpenAICompatible,
  analyzeFoodTextWithOpenAICompatible,
  extractOpenAICompatibleContent,
  refineMealWithOpenAICompatible,
  sanitizeUpstreamMessage,
} from '../services/openai-compatible.js';
import { isLocalhostUrl, resolveEnv } from '../types.js';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';

function sampleMeal(overrides?: Partial<FoodAnalysisResponse>): FoodAnalysisResponse {
  return {
    resultType: 'food',
    status: 'ok',
    sourceKind: 'photo_food',
    mealTitle: 'Braised Chicken Bento',
    suggestedMealType: 'lunch',
    confidence: 'high',
    category: 'other',
    items: [
      {
        name: 'Chicken Drumstick',
        portionLabel: '1 piece',
        estimatedGrams: 150,
        calories: 320,
        proteinG: 26,
        carbsG: 4,
        fatG: 22,
        sugarG: null,
        sodiumMg: null,
      },
      {
        name: 'Steamed Rice',
        portionLabel: '1 bowl',
        estimatedGrams: 200,
        calories: 260,
        proteinG: 5,
        carbsG: 57,
        fatG: 0.6,
        sugarG: null,
        sodiumMg: null,
      },
    ],
    totalCalories: 999, // Deliberately wrong to verify recomputeAnalysisTotals
    totalProteinG: 0,
    totalCarbsG: 0,
    totalFatG: 0,
    totalSugarG: null,
    totalSodiumMg: null,
    notes: 'Estimated from image',
    ...overrides,
  };
}

describe('OpenAI-Compatible Provider & Env Resolution', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('resolveEnv & isLocalhostUrl', () => {
    it('detects localhost, 127.0.0.1, and [::1] URLs safely', () => {
      expect(isLocalhostUrl('http://localhost:11434/v1')).toBe(true);
      expect(isLocalhostUrl('http://127.0.0.1:11434/v1')).toBe(true);
      expect(isLocalhostUrl('http://[::1]:11434/v1')).toBe(true);
      expect(isLocalhostUrl('https://api.openai.com/v1')).toBe(false);
      expect(isLocalhostUrl('not-a-url')).toBe(false);
    });

    it('resolves provider precedence across auto, openai_compatible, gemini, localhost, and mock', () => {
      // MOCK_AI=true or AI_PROVIDER=mock always wins
      expect(
        resolveEnv({
          MOCK_AI: 'true',
          OPENAI_API_KEY: 'sk-test',
          GEMINI_API_KEY: 'gem-test',
        }).mode
      ).toBe('mock');

      expect(
        resolveEnv({
          AI_PROVIDER: 'mock',
          MOCK_AI: 'false',
          OPENAI_API_KEY: 'sk-test',
        }).mode
      ).toBe('mock');

      // auto prefers OPENAI_API_KEY over GEMINI_API_KEY
      const autoOpenAi = resolveEnv({
        AI_PROVIDER: 'auto',
        OPENAI_API_KEY: 'sk-test',
        GEMINI_API_KEY: 'gem-test',
        OPENAI_MODEL: 'qwen-vl-plus',
      });
      expect(autoOpenAi.mode).toBe('openai_compatible');
      expect(autoOpenAi.isMock).toBe(false);
      expect(autoOpenAi.model).toBe('qwen-vl-plus');

      // auto falls back to gemini if only GEMINI_API_KEY is present
      const autoGemini = resolveEnv({
        GEMINI_API_KEY: 'gem-test',
      });
      expect(autoGemini.mode).toBe('gemini');
      expect(autoGemini.model).toBe('gemini-4-hydrogen');

      // auto falls back to mock if neither key is present
      expect(resolveEnv({}).mode).toBe('mock');

      // explicit openai_compatible requires key unless targeting localhost Ollama
      expect(
        resolveEnv({
          AI_PROVIDER: 'openai_compatible',
          OPENAI_BASE_URL: 'https://api.openai.com/v1',
        }).mode
      ).toBe('mock');

      const ollamaEnv = resolveEnv({
        AI_PROVIDER: 'openai_compatible',
        OPENAI_BASE_URL: 'http://127.0.0.1:11434/v1',
        OPENAI_MODEL: 'qwen2.5vl:7b',
      });
      expect(ollamaEnv.mode).toBe('openai_compatible');
      expect(ollamaEnv.model).toBe('qwen2.5vl:7b');

      // explicit gemini requires GEMINI_API_KEY
      expect(
        resolveEnv({
          AI_PROVIDER: 'gemini',
          OPENAI_API_KEY: 'sk-test',
        }).mode
      ).toBe('mock');

      const explicitGemini = resolveEnv({
        AI_PROVIDER: 'gemini',
        OPENAI_API_KEY: 'sk-test',
        GEMINI_API_KEY: 'gem-test',
        GEMINI_MODEL: 'gemini-3.5-flash-lite',
      });
      expect(explicitGemini.mode).toBe('gemini');
      expect(explicitGemini.model).toBe('gemini-3.5-flash-lite');
    });
  });

  describe('analyzeFoodPhoto / Text / Refine with OpenAI-compatible fetch', () => {
    it('detects exact OpenRouter HTTPS host and rejects lookalike/HTTP/path-spoofed URLs', () => {
      expect(isOpenRouterUrl('https://openrouter.ai/api/v1')).toBe(true);
      expect(isOpenRouterUrl('https://OPENROUTER.AI/api/v1/')).toBe(true);
      expect(isOpenRouterUrl('http://openrouter.ai/api/v1')).toBe(false);
      expect(isOpenRouterUrl('https://openrouter.ai.evil.com/api/v1')).toBe(false);
      expect(isOpenRouterUrl('https://evil-openrouter.ai/api/v1')).toBe(false);
      expect(isOpenRouterUrl('https://example.com/openrouter.ai/v1')).toBe(false);
      expect(isOpenRouterUrl('https://api.openai.com/v1')).toBe(false);
      expect(isOpenRouterUrl('not-a-url')).toBe(false);
    });

    it('sends OpenRouter X-Title header, pins DeepInfra/Parasail ZDR no-fallback provider routing, strips duplicate data URL prefix, and recomputes totals', async () => {
      const captured: Array<{ url: string; headers: Record<string, string>; body: any }> = [];
      const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.push({
          url: String(input),
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: JSON.parse(String(init?.body)),
        });
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify(sampleMeal()),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as unknown as typeof fetch;

      const result = await analyzeFoodPhotoWithOpenAICompatible({
        baseUrl: 'https://openrouter.ai/api/v1/',
        apiKey: 'sk-or-test-key',
        model: OPENROUTER_DISCLOSED_MODEL,
        fetchFn: mockFetch,
        request: {
          imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
          mimeType: 'image/jpeg',
          note: 'half rice',
          locale: 'en',
        },
      });

      expect(captured).toHaveLength(1);
      expect(captured[0].url).toBe('https://openrouter.ai/api/v1/chat/completions');
      expect(captured[0].headers['Authorization']).toBe('Bearer sk-or-test-key');
      expect(captured[0].headers['X-Title']).toBe('Calos');
      expect(captured[0].body.response_format).toEqual({ type: 'json_object' });
      expect(captured[0].body.provider).toEqual(OPENROUTER_PINNED_PROVIDER_ROUTING);
      expect(captured[0].body.provider).toEqual({
        only: ['deepinfra', 'parasail'],
        zdr: true,
        data_collection: 'deny',
        allow_fallbacks: false,
      });

      // Lookalike host containing "openrouter.ai" must NOT receive OpenRouter headers or provider block
      await analyzeFoodTextWithOpenAICompatible({
        baseUrl: 'https://openrouter.ai.evil.example/v1',
        apiKey: 'sk-other',
        model: OPENROUTER_DISCLOSED_MODEL,
        fetchFn: mockFetch,
        request: { text: 'apple', locale: 'en' },
      });
      expect(captured).toHaveLength(2);
      expect(captured[1].headers['X-Title']).toBeUndefined();
      expect(captured[1].body.provider).toBeUndefined();

      const userParts = captured[0].body.messages[1].content;
      expect(userParts[1]).toEqual({
        type: 'image_url',
        image_url: { url: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' },
      });

      expect(result.resultType).toBe('food');
      if (result.resultType === 'food') {
        expect(result.totalCalories).toBe(580);
        expect(result.totalProteinG).toBe(31);
        expect(result.totalCarbsG).toBe(61);
        expect(result.totalFatG).toBe(22.6);
      }
    });

    it('parses markdown-fenced JSON and array content parts for text and refine', async () => {
      const textMeal = sampleMeal({ sourceKind: 'text_ai', mealTitle: 'Beef Noodle Soup' });
      const arrayContentFetch = (async () => {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: [
                    { type: 'text', text: 'Here is the JSON:\n```json\n' },
                    { type: 'text', text: JSON.stringify(textMeal) },
                    { type: 'text', text: '\n```' },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }) as unknown as typeof fetch;

      const textRes = await analyzeFoodTextWithOpenAICompatible({
        baseUrl: 'http://127.0.0.1:11434/v1',
        model: 'qwen2.5vl:7b',
        fetchFn: arrayContentFetch,
        request: { text: 'Beef noodle soup', locale: 'en' },
      });

      expect(textRes.mealTitle).toBe('Beef Noodle Soup');
      expect(textRes.totalCalories).toBe(580);

      const refinedRes = await refineMealWithOpenAICompatible({
        baseUrl: 'http://127.0.0.1:11434/v1',
        model: 'qwen2.5vl:7b',
        fetchFn: arrayContentFetch,
        request: {
          currentMeal: textRes,
          instruction: 'half noodles',
          imageBase64: '/9j/4AAQSkZJRg==',
          mimeType: 'image/jpeg',
          locale: 'en',
        },
      });
      expect(FoodAnalysisResponseSchema.safeParse(refinedRes).success).toBe(true);

      // Verify balanced JSON extraction from prose
      expect(
        extractOpenAICompatibleContent('Sure! {"status":"ok","items":[]} hope that helps')
      ).toBe('{"status":"ok","items":[]}');

      // Verify <think>...</think>, dangling </think>, and multi-object prose extraction
      const reasoned = [
        '<think>Let me consider {"note": "toy example"} first.</think>',
        'Here is a note {"foo": 1} and the actual result:',
        '```json',
        JSON.stringify(textMeal),
        '```',
      ].join('\n');
      const extractedReasoned = JSON.parse(extractOpenAICompatibleContent(reasoned));
      expect(extractedReasoned.status).toBe('ok');
      expect(extractedReasoned.mealTitle).toBe('Beef Noodle Soup');

      const danglingThink = `Internal reasoning {"draft": true}\n</think>\n${JSON.stringify(textMeal)}`;
      const extractedDangling = JSON.parse(extractOpenAICompatibleContent(danglingThink));
      expect(extractedDangling.mealTitle).toBe('Beef Noodle Soup');
    });

    it('reports truncation cleanly when finish_reason=length leaves empty or broken JSON', async () => {
      const truncatedFetch = (async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'length',
                message: { content: '{"status":"ok","mealTitle":"Half' },
              },
            ],
          }),
          { status: 200 }
        )) as unknown as typeof fetch;

      await expect(
        analyzeFoodTextWithOpenAICompatible({
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-test',
          model: 'gpt-4o-mini',
          fetchFn: truncatedFetch,
          request: { text: 'bento', locale: 'en' },
        })
      ).rejects.toMatchObject({
        status: 502,
        code: 'UPSTREAM_ERROR',
        message: 'Upstream AI response was truncated (finish_reason=length)',
      });
    });

    it('does NOT auto-retry when upstream rejects response_format with HTTP 400 (strictly 1 upstream attempt)', async () => {
      let attempt = 0;

      const noRetryFetch = (async () => {
        attempt++;
        return new Response(
          JSON.stringify({
            error: { message: 'Invalid parameter: response_format json_object is not supported' },
          }),
          { status: 400 }
        );
      }) as unknown as typeof fetch;

      await expect(
        analyzeFoodTextWithOpenAICompatible({
          baseUrl: 'https://openrouter.ai/api/v1',
          apiKey: 'sk-or-test',
          model: OPENROUTER_DISCLOSED_MODEL,
          fetchFn: noRetryFetch,
          request: { text: '雞腿便當', locale: 'zh-TW' },
        })
      ).rejects.toMatchObject({
        status: 502,
        code: 'UPSTREAM_ERROR',
      });

      expect(attempt).toBe(1);
    });

    it('maps request timeout to 504 UPSTREAM_TIMEOUT', async () => {
      const slowFetch = ((_url: RequestInfo | URL, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        });
      }) as unknown as typeof fetch;

      await expect(
        analyzeFoodTextWithOpenAICompatible({
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-test',
          model: 'gpt-4o-mini',
          timeoutMs: 15,
          fetchFn: slowFetch,
          request: { text: 'chicken salad', locale: 'en' },
        })
      ).rejects.toMatchObject({
        status: 504,
        code: 'UPSTREAM_TIMEOUT',
      });
    });

    it('maps upstream HTTP errors and thrown errors to 502 UPSTREAM_ERROR without leaking secrets or base64', async () => {
      const errorFetch = (async () => {
        return new Response(
          JSON.stringify({
            error: {
              message:
                'Incorrect API key provided: sk-secret1234567890 for payload data:image/jpeg;base64,/9j/4AAQSkZJRg==',
            },
          }),
          { status: 401 }
        );
      }) as unknown as typeof fetch;

      vi.stubGlobal('fetch', errorFetch);
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const mockAtomicStore = new InMemoryQuotaStore();
      Object.defineProperty(mockAtomicStore, 'durability', {
        value: 'distributed_atomic',
      });
      const app = createApp({ getQuotaStore: () => mockAtomicStore });
      const res = await app.fetch(
        new Request('http://localhost/api/v1/analyze/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': DEVICE_ID,
            [AI_CONSENT_ROUTE_HEADER]: 'openrouter_qwen3_vl_235b',
            [AI_DISCLOSURE_VERSION_HEADER]: CURRENT_AI_DISCLOSURE_VERSION,
          },
          body: JSON.stringify({ text: 'latte', locale: 'en' }),
        }),
        {
          AI_PROVIDER: 'openai_compatible',
          OPENAI_BASE_URL: 'https://openrouter.ai/api/v1',
          OPENAI_API_KEY: 'sk-secret1234567890',
          OPENAI_MODEL: OPENROUTER_DISCLOSED_MODEL,
          GLOBAL_DAILY_QUOTA: '100',
          AI_ACCOUNT_TERMS_VERIFIED: 'true',
        }
      );

      expect(res.status).toBe(502);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe('UPSTREAM_ERROR');
      expect(body.error.message).not.toContain('sk-secret1234567890');
      expect(body.error.message).not.toContain('/9j/4AAQSkZJRg==');
      expect(body.error.message).toContain('[REDACTED]');
      expect(body.error.message).toContain('[REDACTED_BASE64]');

      expect(errorSpy).toHaveBeenCalledWith(
        '[calos-api] ApiError:',
        expect.objectContaining({
          status: 502,
          code: 'UPSTREAM_ERROR',
        })
      );

      // Also verify thrown network/fetch error messages redact base64 & keys
      const throwingFetch = (async () => {
        throw new Error(
          'Request failed with Bearer tok_abc.123 and image data:image/jpeg;base64,/9j/4AAQSkZJRg=='
        );
      }) as unknown as typeof fetch;

      await expect(
        analyzeFoodTextWithOpenAICompatible({
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-test',
          model: 'gpt-4o-mini',
          fetchFn: throwingFetch,
          request: { text: 'latte', locale: 'en' },
        })
      ).rejects.toMatchObject({
        status: 502,
        code: 'UPSTREAM_ERROR',
        message: 'Request failed with Bearer [REDACTED] and image [REDACTED_BASE64]',
      });

      // Verify Google AIza keys and ?key= query params are redacted in both sanitizeUpstreamMessage and gemini.ts
      const googleErr =
        'POST https://generativelanguage.googleapis.com/v1/interactions?key=AIzaSyDummyGoogleKey1234567890abcd failed with AIzaSyDummyGoogleKey1234567890abcd';
      const sanitizedGoogle = sanitizeUpstreamMessage(googleErr);
      expect(sanitizedGoogle).not.toContain('AIzaSyDummyGoogleKey1234567890abcd');
      expect(sanitizedGoogle).toContain('?key=[REDACTED]');

      vi.resetModules();
      vi.doMock('@google/genai', () => ({
        GoogleGenAI: class {
          interactions = {
            create: async () => {
              throw new Error(googleErr);
            },
          };
        },
      }));
      const { analyzeFoodTextWithGemini } = await import('../services/gemini.js');
      await expect(
        analyzeFoodTextWithGemini({
          apiKey: 'AIzaSyDummyGoogleKey1234567890abcd',
          model: 'gemini-4-hydrogen',
          thinkingLevel: 'low',
          request: { text: 'apple', locale: 'en' },
        })
      ).rejects.toMatchObject({
        status: 502,
        code: 'UPSTREAM_ERROR',
        message: expect.not.stringContaining('AIzaSyDummyGoogleKey1234567890abcd'),
      });
      vi.doUnmock('@google/genai');
      vi.resetModules();
    });
  });

  describe('/api/v1/health & route wiring', () => {
    it('reports openai_compatible mode and OPENAI_MODEL on /api/v1/health', async () => {
      const app = createApp();
      const res = await app.fetch(new Request('http://localhost/api/v1/health'), {
        AI_PROVIDER: 'auto',
        OPENAI_API_KEY: 'sk-test',
        OPENAI_MODEL: 'qwen-vl-plus',
      });

      expect(res.status).toBe(200);
      const parsed = HealthResponseSchema.parse(await res.json());
      expect(parsed).toEqual({
        status: 'ok',
        mode: 'openai_compatible',
        model: 'qwen-vl-plus',
      });
    });
  });
});
