import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  AI_CONSENT_ROUTE_HEADER,
  AI_DISCLOSURE_VERSION_HEADER,
} from '@calos/shared';
import {
  InMemoryQuotaStore,
  KvQuotaStore,
  RedisRestQuotaStore,
  type QuotaStore,
} from './middleware/rate-limit.js';
import { createAnalyzeRoutes } from './routes/analyze.js';
import { createHealthRoute } from './routes/health.js';
import { createQuotaRoute } from './routes/quota.js';
import { ApiError, resolveEnv, type AppBindings, type AppVariables } from './types.js';

export interface CreateAppOptions {
  getQuotaStore?: (env: AppBindings) => QuotaStore;
  getRemoteAddress?: (request: Request) => string | undefined;
}

export function createDefaultQuotaStoreResolver(fallbackStore: QuotaStore) {
  let cachedRedisKey: string | null = null;
  let cachedRedisStore: RedisRestQuotaStore | null = null;

  return (env: AppBindings): QuotaStore => {
    const resolved = resolveEnv(env);
    if (resolved.quotaRedisRestUrl && resolved.quotaRedisRestToken) {
      const cacheKey = `${resolved.quotaRedisRestUrl}\0${resolved.quotaRedisRestToken}`;
      if (!cachedRedisStore || cachedRedisKey !== cacheKey) {
        cachedRedisKey = cacheKey;
        cachedRedisStore = new RedisRestQuotaStore({
          baseUrl: resolved.quotaRedisRestUrl,
          token: resolved.quotaRedisRestToken,
        });
      }
      return cachedRedisStore;
    }

    if (env.QUOTA_KV) {
      return new KvQuotaStore(env.QUOTA_KV);
    }

    return fallbackStore;
  };
}

export function createApp(options?: CreateAppOptions) {
  const defaultStore = new InMemoryQuotaStore();
  const getQuotaStore =
    options?.getQuotaStore ?? createDefaultQuotaStoreResolver(defaultStore);

  const app = new Hono<{ Bindings: AppBindings; Variables: AppVariables }>();

  if (options?.getRemoteAddress) {
    const getRemoteAddress = options.getRemoteAddress;
    app.use('/api/v1/*', async (c, next) => {
      const remote = getRemoteAddress(c.req.raw);
      if (remote) {
        c.set('remoteAddress', remote);
      }
      await next();
    });
  }

  app.use(
    '/api/v1/*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: [
        'Content-Type',
        'X-Device-Id',
        AI_CONSENT_ROUTE_HEADER,
        AI_DISCLOSURE_VERSION_HEADER,
      ],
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
