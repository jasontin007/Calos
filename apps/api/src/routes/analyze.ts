import { Hono, type Context } from 'hono';
import {
  AnalyzeLabelRequestSchema,
  AnalyzePhotoRequestSchema,
  AnalyzeRefineRequestSchema,
  AnalyzeTextRequestSchema,
} from '@calos/shared';
import { payloadGuard } from '../middleware/payload-guard.js';
import {
  ipBurstGuard,
  requireDeviceId,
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
import { resolveEnv, type AppBindings, type AppVariables } from '../types.js';

type AnalyzeContext = Context<{
  Bindings: AppBindings;
  Variables: AppVariables;
}>;

export function createAnalyzeRoutes(getQuotaStore: (env: AppBindings) => QuotaStore) {
  const router = new Hono<{ Bindings: AppBindings; Variables: AppVariables }>();

  const guard = [payloadGuard(), requireDeviceId(), ipBurstGuard(getQuotaStore)] as const;

  /**
   * Shared daily device quota for every analyze mode (photo / label /
   * text / refine all draw from the same 30/day pool).
   * Returns a 429 response when exceeded, otherwise null.
   */
  async function checkQuota(c: AnalyzeContext) {
    const resolved = resolveEnv(c.env);
    const deviceId = c.get('deviceId')!;
    const store = getQuotaStore(c.env ?? {});
    const quota = await store.checkAndIncrementDeviceQuota(deviceId, resolved.dailyQuota);

    if (!quota.allowed) {
      return {
        resolved,
        exceeded: c.json(
          {
            error: {
              code: 'QUOTA_EXCEEDED',
              message: 'Daily AI analysis quota exceeded for this device',
              details: {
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
