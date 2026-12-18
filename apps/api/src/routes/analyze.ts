import { Hono } from 'hono';
import {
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
  refineMealWithGemini,
} from '../services/gemini.js';
import {
  mockAnalyzePhoto,
  mockAnalyzeText,
  mockRefineMeal,
} from '../services/mock-analyzer.js';
import {
  analyzeFoodPhotoWithOpenAICompatible,
  analyzeFoodTextWithOpenAICompatible,
  refineMealWithOpenAICompatible,
} from '../services/openai-compatible.js';
import { resolveEnv, type AppBindings, type AppVariables } from '../types.js';

export function createAnalyzeRoutes(getQuotaStore: (env: AppBindings) => QuotaStore) {
  const router = new Hono<{ Bindings: AppBindings; Variables: AppVariables }>();

  const guard = [payloadGuard(), requireDeviceId(), ipBurstGuard(getQuotaStore)] as const;

  router.post('/photo', ...guard, async (c) => {
    const parsedBody = c.get('parsedBody');
    const validation = AnalyzePhotoRequestSchema.safeParse(parsedBody);
    if (!validation.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid photo analysis request payload',
            details: validation.error.flatten(),
          },
        },
        400
      );
    }

    const resolved = resolveEnv(c.env);
    const deviceId = c.get('deviceId')!;
    const store = getQuotaStore(c.env ?? {});
    const quota = await store.checkAndIncrementDeviceQuota(deviceId, resolved.dailyQuota);

    if (!quota.allowed) {
      return c.json(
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
      );
    }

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

  router.post('/text', ...guard, async (c) => {
    const parsedBody = c.get('parsedBody');
    const validation = AnalyzeTextRequestSchema.safeParse(parsedBody);
    if (!validation.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid text analysis request payload',
            details: validation.error.flatten(),
          },
        },
        400
      );
    }

    const resolved = resolveEnv(c.env);
    const deviceId = c.get('deviceId')!;
    const store = getQuotaStore(c.env ?? {});
    const quota = await store.checkAndIncrementDeviceQuota(deviceId, resolved.dailyQuota);

    if (!quota.allowed) {
      return c.json(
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
      );
    }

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
    const parsedBody = c.get('parsedBody');
    const validation = AnalyzeRefineRequestSchema.safeParse(parsedBody);
    if (!validation.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid refine analysis request payload',
            details: validation.error.flatten(),
          },
        },
        400
      );
    }

    const resolved = resolveEnv(c.env);
    const deviceId = c.get('deviceId')!;
    const store = getQuotaStore(c.env ?? {});
    const quota = await store.checkAndIncrementDeviceQuota(deviceId, resolved.dailyQuota);

    if (!quota.allowed) {
      return c.json(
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
      );
    }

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
