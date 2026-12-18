import { Hono } from 'hono';
import { HealthResponseSchema } from '@calos/shared';
import { resolveEnv, type AppBindings, type AppVariables } from '../types.js';

export function createHealthRoute() {
  const router = new Hono<{ Bindings: AppBindings; Variables: AppVariables }>();

  router.get('/', (c) => {
    const resolved = resolveEnv(c.env);
    const payload = HealthResponseSchema.parse({
      status: 'ok',
      mode: resolved.mode,
      model: resolved.model,
    });
    return c.json(payload, 200);
  });

  return router;
}
