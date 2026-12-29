import { createApp, createDefaultQuotaStoreResolver } from './app.js';
import { InMemoryQuotaStore } from './middleware/rate-limit.js';
import type { AppBindings } from './types.js';

const fallbackQuotaStore = new InMemoryQuotaStore();

const app = createApp({
  getQuotaStore: createDefaultQuotaStoreResolver(fallbackQuotaStore),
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
