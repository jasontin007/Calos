import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { InMemoryQuotaStore } from './middleware/rate-limit.js';
import { resolveEnv, type AppBindings } from './types.js';

function loadDevVarsIfPresent(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), '.dev.vars'),
    path.resolve(currentDir, '..', '.dev.vars'),
  ];

  const varsPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!varsPath) {
    return;
  }

  const content = fs.readFileSync(varsPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadDevVarsIfPresent();

const sharedStore = new InMemoryQuotaStore();
const app = createApp({
  getQuotaStore: () => sharedStore,
});

const port = Number(process.env.PORT ?? 8787);
const resolved = resolveEnv(process.env as unknown as AppBindings);

serve(
  {
    fetch: (request) => app.fetch(request, process.env as unknown as AppBindings),
    hostname: '0.0.0.0',
    port,
  },
  (info) => {
    console.log(
      `[calos-api] Listening on http://0.0.0.0:${info.port} (mode=${resolved.mode}, model=${resolved.model})`
    );
  }
);
