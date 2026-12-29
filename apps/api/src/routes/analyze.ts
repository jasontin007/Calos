import { Hono, type Context } from 'hono';
import {
  AnalyzeLabelRequestSchema,
  AnalyzePhotoRequestSchema,
  AnalyzeRefineRequestSchema,
  AnalyzeTextRequestSchema,
} from '@calos/shared';
import { payloadGuard } from '../middleware/payload-guard.js';
import {
  assertPaidConsentHeaders,
  assertPaidQuotaReady,
  ipBurstGuard,
  requireDeviceId,
  type QuotaConsumeResult,
  type QuotaStore,
} from '../middleware/rate-limit.js';
import {
  analyzeFoodPhotoWithGemini,
  analyzeFoodTextWithGemini,
  analyzeLabelPhotoWithGemini,
  refineMealWithGemini,
} from '../services/gemini.js';
import {
  mockAnalyzeLabel,
  mockAnalyzePhoto,
  mockAnalyzeText,
  mockRefineMeal,
} from '../services/mock-analyzer.js';
import {
  analyzeFoodPhotoWithOpenAICompatible,
  analyzeFoodTextWithOpenAICompatible,
  analyzeLabelPhotoWithOpenAICompatible,
  refineMealWithOpenAICompatible,
} from '../services/openai-compatible.js';
import { ApiError, resolveEnv, type AppBindings, type AppVariables } from '../types.js';

type AnalyzeContext = Context<{
  Bindings: AppBindings;
  Variables: AppVariables;
}>;

export function createAnalyzeRoutes(getQuotaStore: (env: AppBindings) => QuotaStore) {
  const router = new Hono<{ Bindings: AppBindings; Variables: AppVariables }>();

  const guard = [payloadGuard(), requireDeviceId(), ipBurstGuard(getQuotaStore)] as const;

  /**
   * Shared daily device quota (default 10/day) and optional global daily hard
   * cap for every analyze mode (photo / label / text / refine all draw from
   * the same pool). Paid AI paths fail closed if GLOBAL_DAILY_QUOTA or a
   * shared concurrency-safe store is missing or unavailable.
   * Returns a 429 response when exceeded, otherwise null.
   */
  async function checkQuota(c: AnalyzeContext) {
    const resolved = resolveEnv(c.env);
    const deviceId = c.get('deviceId')!;
    const store = getQuotaStore(c.env ?? {});
    assertPaidQuotaReady(resolved, store);
    assertPaidConsentHeaders(c, resolved);

    let quota: QuotaConsumeResult;
    try {
      quota = await store.checkAndIncrementQuota(
        deviceId,
        resolved.dailyQuota,
        resolved.globalDailyQuota
      );
    } catch {
      throw new ApiError(
        503,
        'QUOTA_STORE_UNAVAILABLE',
        'Shared quota service unavailable; request stopped safely'
      );
    }

    if (!quota.allowed) {
      if (quota.deniedReason === 'global') {
        return {
          resolved,
          exceeded: c.json(
            {
              error: {
                code: 'GLOBAL_QUOTA_EXCEEDED',
                message: 'Global daily AI analysis quota exceeded',
                details: {
                  scope: 'global',
                  globalDailyLimit: quota.globalDailyLimit,
                  globalUsed: quota.globalUsed,
                  globalRemaining: 0,
                  resetAt: quota.resetAt,
                },
              },
            },
            429
          ),
        };
      }

      return {
        resolved,
        exceeded: c.json(
          {
            error: {
              code: 'QUOTA_EXCEEDED',
              message: 'Daily AI analysis quota exceeded for this device',
              details: {
                scope: 'device',
                dailyLimit: quota.dailyLimit,
                used: quota.used,
                remaining: quota.remaining,
                resetAt: quota.resetAt,
              },
            },
          },
          429
        ),
      };
    }
    return { resolved, exceeded: null };
  }

  function validationError(c: AnalyzeContext, message: string, details: unknown) {
    return c.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message,
          details,
        },
      },
      400
    );
  }

  router.post('/photo', ...guard, async (c) => {
    const validation = AnalyzePhotoRequestSchema.safeParse(c.get('parsedBody'));
    if (!validation.success) {
      return validationError(
        c,
        'Invalid photo analysis request payload',
        validation.error.flatten()
      );
    }

    const { resolved, exceeded } = await checkQuota(c);
    if (exceeded) return exceeded;

    let result;
    if (resolved.mode === 'mock') {
      result = await mockAnalyzePhoto(validation.data, resolved.mockDelayMs);
    } else if (resolved.mode === 'openai_compatible') {
      result = await analyzeFoodPhotoWithOpenAICompatible({
        baseUrl: resolved.openaiBaseUrl,
        apiKey: resolved.openaiApiKey,
        model: resolved.openaiModel,
        request: validation.data,
      });
    } else {
      result = await analyzeFoodPhotoWithGemini({
        apiKey: resolved.geminiApiKey!,
        model: resolved.geminiModel,
        thinkingLevel: resolved.thinkingLevel,
        request: validation.data,
      });
    }

    return c.json(result, 200);
  });

  router.post('/label', ...guard, async (c) => {
    const validation = AnalyzeLabelRequestSchema.safeParse(c.get('parsedBody'));
    if (!validation.success) {
      return validationError(
        c,
        'Invalid label analysis request payload',
        validation.error.flatten()
      );
    }

    const { resolved, exceeded } = await checkQuota(c);
    if (exceeded) return exceeded;

    let result;
    if (resolved.mode === 'mock') {
      result = await mockAnalyzeLabel(validation.data, resolved.mockDelayMs);
    } else if (resolved.mode === 'openai_compatible') {
      result = await analyzeLabelPhotoWithOpenAICompatible({
        baseUrl: resolved.openaiBaseUrl,
        apiKey: resolved.openaiApiKey,
        model: resolved.openaiModel,
        request: validation.data,
      });
    } else {
      result = await analyzeLabelPhotoWithGemini({
        apiKey: resolved.geminiApiKey!,
        model: resolved.geminiModel,
        thinkingLevel: resolved.thinkingLevel,
        request: validation.data,
      });
    }

    return c.json(result, 200);
  });

  router.post('/text', ...guard, async (c) => {
    const validation = AnalyzeTextRequestSchema.safeParse(c.get('parsedBody'));
    if (!validation.success) {
      return validationError(
        c,
        'Invalid text analysis request payload',
        validation.error.flatten()
      );
    }

    const { resolved, exceeded } = await checkQuota(c);
    if (exceeded) return exceeded;

    let result;
    if (resolved.mode === 'mock') {
      result = await mockAnalyzeText(validation.data, resolved.mockDelayMs);
    } else if (resolved.mode === 'openai_compatible') {
      result = await analyzeFoodTextWithOpenAICompatible({
        baseUrl: resolved.openaiBaseUrl,
        apiKey: resolved.openaiApiKey,
        model: resolved.openaiModel,
        request: validation.data,
      });
    } else {
      result = await analyzeFoodTextWithGemini({
        apiKey: resolved.geminiApiKey!,
        model: resolved.geminiModel,
        thinkingLevel: resolved.thinkingLevel,
        request: validation.data,
      });
    }

    return c.json(result, 200);
  });

  router.post('/refine', ...guard, async (c) => {
    const validation = AnalyzeRefineRequestSchema.safeParse(c.get('parsedBody'));
    if (!validation.success) {
      return validationError(
        c,
        'Invalid refine analysis request payload',
        validation.error.flatten()
      );
    }

    const { resolved, exceeded } = await checkQuota(c);
    if (exceeded) return exceeded;

    let result;
    if (resolved.mode === 'mock') {
      result = await mockRefineMeal(validation.data, resolved.mockDelayMs);
    } else if (resolved.mode === 'openai_compatible') {
      result = await refineMealWithOpenAICompatible({
        baseUrl: resolved.openaiBaseUrl,
        apiKey: resolved.openaiApiKey,
        model: resolved.openaiModel,
        request: validation.data,
      });
    } else {
      result = await refineMealWithGemini({
        apiKey: resolved.geminiApiKey!,
        model: resolved.geminiModel,
        thinkingLevel: resolved.thinkingLevel,
        request: validation.data,
      });
    }

    return c.json(result, 200);
  });

  return router;
}
