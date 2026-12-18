import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  InMemoryQuotaStore,
  KvQuotaStore,
  type QuotaStore,
} from './middleware/rate-limit.js';
import { createAnalyzeRoutes } from './routes/analyze.js';
import { createHealthRoute } from './routes/health.js';
import { createQuotaRoute } from './routes/quota.js';
import { ApiError, type AppBindings, type AppVariables } from './types.js';

export interface CreateAppOptions {
  getQuotaStore?: (env: AppBindings) => QuotaStore;
}

export function createApp(options?: CreateAppOptions) {
  const defaultStore = new InMemoryQuotaStore();
  const getQuotaStore =
    options?.getQuotaStore ??
    ((env: AppBindings) => (env.QUOTA_KV ? new KvQuotaStore(env.QUOTA_KV) : defaultStore));

  const app = new Hono<{ Bindings: AppBindings; Variables: AppVariables }>();

  app.use(
    '/api/v1/*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'X-Device-Id'],
    })
  );

  app.route('/api/v1/health', createHealthRoute());
  app.route('/api/v1/quota', createQuotaRoute(getQuotaStore));
  app.route('/api/v1/analyze', createAnalyzeRoutes(getQuotaStore));

  app.notFound((c) => {
    return c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: `Route ${c.req.method} ${c.req.path} not found`,
        },
      },
      404
    );
  });

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      if (err.status >= 500 || err.code.startsWith('UPSTREAM_')) {
        console.error('[calos-api] ApiError:', {
          status: err.status,
          code: err.code,
          message: err.message,
        });
      }
      return c.json(
        {
          error: {
            code: err.code,
            message: err.message,
            ...(err.details !== undefined ? { details: err.details } : {}),
          },
        },
        err.status as ContentfulStatusCode
      );
    }

    console.error('[calos-api] Unhandled error:', err);
    return c.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected internal error occurred',
        },
      },
      500
    );
  });

  return app;
}
