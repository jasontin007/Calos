import { Hono } from 'hono';
import { QuotaResponseSchema } from '@calos/shared';
import {
  assertPaidConsentHeaders,
  assertPaidQuotaReady,
  ipBurstGuard,
  requireDeviceId,
  type DeviceQuotaResult,
  type QuotaStore,
} from '../middleware/rate-limit.js';
import { ApiError, resolveEnv, type AppBindings, type AppVariables } from '../types.js';

export function createQuotaRoute(getQuotaStore: (env: AppBindings) => QuotaStore) {
  const router = new Hono<{ Bindings: AppBindings; Variables: AppVariables }>();

  router.get('/', requireDeviceId(), ipBurstGuard(getQuotaStore), async (c) => {
    const resolved = resolveEnv(c.env);
    const deviceId = c.get('deviceId')!;
    const store = getQuotaStore(c.env ?? {});
    assertPaidQuotaReady(resolved, store);
    assertPaidConsentHeaders(c, resolved);

    let quota: DeviceQuotaResult;
    try {
      quota = await store.getDeviceQuota(
        deviceId,
        resolved.dailyQuota,
        undefined,
        resolved.globalDailyQuota
      );
    } catch {
      throw new ApiError(
        503,
        'QUOTA_STORE_UNAVAILABLE',
        'Shared quota service unavailable; request stopped safely'
      );
    }

    const payload = QuotaResponseSchema.parse(quota);
    return c.json(payload, 200);
  });

  return router;
}
