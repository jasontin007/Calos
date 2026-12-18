import { createApp } from './app.js';
import { InMemoryQuotaStore, KvQuotaStore } from './middleware/rate-limit.js';
import type { AppBindings } from './types.js';

const fallbackQuotaStore = new InMemoryQuotaStore();

const app = createApp({
  getQuotaStore: (env) => (env.QUOTA_KV ? new KvQuotaStore(env.QUOTA_KV) : fallbackQuotaStore),
});

export default {
  fetch(
    request: Request,
    env: AppBindings,
    ctx: ExecutionContext
  ): Response | Promise<Response> {
    return app.fetch(request, env, ctx);
  },
};
