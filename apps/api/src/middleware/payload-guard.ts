import type { MiddlewareHandler } from 'hono';
import type { AppBindings, AppVariables } from '../types.js';

export const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

export function payloadGuard(): MiddlewareHandler<{
  Bindings: AppBindings;
  Variables: AppVariables;
}> {
  return async (c, next) => {
    const contentLengthHeader = c.req.header('Content-Length');
    if (contentLengthHeader) {
      const declaredLength = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
        return c.json(
          {
            error: {
              code: 'PAYLOAD_TOO_LARGE',
              message: `Request body exceeds maximum allowed size of ${MAX_BODY_BYTES} bytes`,
            },
          },
          413
        );
      }
    }

    const buffer = await c.req.arrayBuffer();
    if (buffer.byteLength > MAX_BODY_BYTES) {
      return c.json(
        {
          error: {
            code: 'PAYLOAD_TOO_LARGE',
            message: `Request body exceeds maximum allowed size of ${MAX_BODY_BYTES} bytes`,
          },
        },
        413
      );
    }

    const rawText = new TextDecoder('utf-8').decode(buffer);
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (error) {
      if (error instanceof SyntaxError) {
        return c.json(
          {
            error: {
              code: 'INVALID_JSON',
              message: 'Request body must be valid JSON',
            },
          },
          400
        );
      }
      throw error;
    }

    c.set('parsedBody', parsed);
    await next();
  };
}
