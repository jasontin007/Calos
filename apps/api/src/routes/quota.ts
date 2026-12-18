import { Hono } from 'hono';
import { QuotaResponseSchema } from '@calos/shared';
import {
  ipBurstGuard,
  requireDeviceId,
  type QuotaStore,
} from '../middleware/rate-limit.js';
import { resolveEnv, type AppBindings, type AppVariables } from '../types.js';

export function createQuotaRoute(getQuotaStore: (env: AppBindings) => QuotaStore) {
  const router = new Hono<{ Bindings: AppBindings; Variables: AppVariables }>();

  router.get('/', requireDeviceId(), ipBurstGuard(getQuotaStore), async (c) => {
    const resolved = resolveEnv(c.env);
    const deviceId = c.get('deviceId')!;
    const store = getQuotaStore(c.env ?? {});
    const quota = await store.getDeviceQuota(deviceId, resolved.dailyQuota);

    const payload = QuotaResponseSchema.parse(quota);
    return c.json(payload, 200);
  });

  return router;
}
