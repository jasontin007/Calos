import { describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  analyzeText,
  fetchHealth,
  fetchQuota,
  mapFetchExceptionToApiClientError,
  mapHttpErrorToApiClientError,
} from '../services/api-client';
import {
  buildThumbnailRelativePath,
  joinThumbnailUri,
  resolveThumbnailUri,
} from '../services/image-path';

describe('image-path relative thumbnail resolution', () => {
  it('builds relative thumbnail paths without container prefixes', () => {
    expect(buildThumbnailRelativePath('meal-abc-123')).toBe(
      'thumbnails/meal-abc-123.jpg'
    );
  });

  it('joins documentDirectory with or without trailing slashes and strips leading slashes on relativePath', () => {
    expect(
      joinThumbnailUri('file:///var/mobile/Containers/Data/Application/UUID-1/Documents/', 'thumbnails/m1.jpg')
    ).toBe('file:///var/mobile/Containers/Data/Application/UUID-1/Documents/thumbnails/m1.jpg');

    expect(
      joinThumbnailUri('file:///data/user/0/com.calos/files', 'thumbnails/m1.jpg')
    ).toBe('file:///data/user/0/com.calos/files/thumbnails/m1.jpg');

    expect(
      resolveThumbnailUri('/thumbnails/m1.jpg', 'file:///docs///')
    ).toBe('file:///docs/thumbnails/m1.jpg');
  });

  it('returns null on null, undefined, or whitespace-only inputs', () => {
    expect(joinThumbnailUri('file:///docs/', null)).toBeNull();
    expect(joinThumbnailUri('file:///docs/', undefined)).toBeNull();
    expect(joinThumbnailUri('file:///docs/', '')).toBeNull();
    expect(joinThumbnailUri('file:///docs/', '   ')).toBeNull();

    expect(resolveThumbnailUri('thumbnails/m1.jpg', null)).toBeNull();
    expect(resolveThumbnailUri('thumbnails/m1.jpg', undefined)).toBeNull();
    expect(resolveThumbnailUri('thumbnails/m1.jpg', '')).toBeNull();
    expect(resolveThumbnailUri('thumbnails/m1.jpg', '   ')).toBeNull();
  });

  it('preserves absolute URIs and adapts relative paths across container UUID changes', () => {
    const rel = buildThumbnailRelativePath('meal-99');
    const iosContainerV1 = 'file:///var/mobile/Containers/Data/Application/11111111-AAAA-BBBB-CCCC-111111111111/Documents/';
    const iosContainerV2 = 'file:///var/mobile/Containers/Data/Application/22222222-DDDD-EEEE-FFFF-222222222222/Documents/';

    expect(resolveThumbnailUri(rel, iosContainerV1)).toBe(`${iosContainerV1}thumbnails/meal-99.jpg`);
    expect(resolveThumbnailUri(rel, iosContainerV2)).toBe(`${iosContainerV2}thumbnails/meal-99.jpg`);

    expect(resolveThumbnailUri('file:///tmp/preview.jpg', iosContainerV2)).toBe('file:///tmp/preview.jpg');
    expect(resolveThumbnailUri('content://media/external/images/1', null)).toBe('content://media/external/images/1');
    expect(resolveThumbnailUri('https://example.com/a.jpg', null)).toBe('https://example.com/a.jpg');
  });
});

describe('api-client error mapping and request helpers', () => {
  it.each([
    {
      name: '413 payload too large',
      status: 413,
      body: { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Image exceeds 2MB' } },
      expectedCode: 'PAYLOAD_TOO_LARGE',
      expectedResetAt: undefined,
    },
    {
      name: '429 QUOTA_EXCEEDED with resetAt',
      status: 429,
      body: {
        error: {
          code: 'QUOTA_EXCEEDED',
          message: 'Daily limit reached',
          details: { resetAt: '2026-12-16T00:00:00.000Z' },
        },
      },
      expectedCode: 'QUOTA_EXCEEDED',
      expectedResetAt: '2026-12-16T00:00:00.000Z',
    },
    {
      name: '429 RATE_LIMITED',
      status: 429,
      body: {
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests',
          details: { resetAt: '2026-12-15T23:01:00.000Z' },
        },
      },
      expectedCode: 'RATE_LIMITED',
      expectedResetAt: '2026-12-15T23:01:00.000Z',
    },
    {
      name: '500 internal server error',
      status: 500,
      body: { error: { code: 'INTERNAL_ERROR', message: 'Boom' } },
      expectedCode: 'SERVER_ERROR',
      expectedResetAt: undefined,
    },
    {
      name: '502 non-JSON upstream error',
      status: 502,
      body: undefined,
      expectedCode: 'SERVER_ERROR',
      expectedResetAt: undefined,
    },
    {
      name: '504 upstream timeout',
      status: 504,
      body: { error: { code: 'UPSTREAM_TIMEOUT', message: 'Gemini timed out' } },
      expectedCode: 'TIMEOUT',
      expectedResetAt: undefined,
    },
    {
      name: '400 validation error',
      status: 400,
      body: { error: { code: 'VALIDATION_ERROR', message: 'Bad input' } },
      expectedCode: 'VALIDATION_ERROR',
      expectedResetAt: undefined,
    },
  ])('maps HTTP $name', ({ status, body, expectedCode, expectedResetAt }) => {
    const err = mapHttpErrorToApiClientError(status, body);
    expect(err).toBeInstanceOf(ApiClientError);
    expect(err.code).toBe(expectedCode);
    expect(err.status).toBe(status);
    expect(err.resetAt).toBe(expectedResetAt);
  });

  it('maps fetch exceptions to TIMEOUT, OFFLINE, or preserves ApiClientError', () => {
    const abortErr = Object.assign(new Error('The operation was aborted'), {
      name: 'AbortError',
    });
    expect(mapFetchExceptionToApiClientError(abortErr).code).toBe('TIMEOUT');

    const networkErr = new TypeError('Network request failed');
    expect(mapFetchExceptionToApiClientError(networkErr).code).toBe('OFFLINE');

    const existing = new ApiClientError('QUOTA_EXCEEDED', 'limit', {
      status: 429,
      resetAt: '2026-12-16T00:00:00.000Z',
    });
    expect(mapFetchExceptionToApiClientError(existing)).toBe(existing);
  });

  it('attaches X-Device-Id on protected routes, omits it on health, and validates responses', async () => {
    const fetchMockImpl = async (
      input: RequestInfo | URL,
      init?: RequestInit
    ): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/api/v1/health')) {
        expect((init?.headers as Record<string, string>)['X-Device-Id']).toBeUndefined();
        return new Response(
          JSON.stringify({ status: 'ok', mode: 'mock', model: 'gemini-4-hydrogen' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/api/v1/quota')) {
        expect((init?.headers as Record<string, string>)['X-Device-Id']).toBe('dev-uuid-1');
        return new Response(
          JSON.stringify({
            dailyLimit: 30,
            used: 2,
            remaining: 28,
            resetAt: '2026-12-16T00:00:00.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          error: {
            code: 'QUOTA_EXCEEDED',
            message: 'Daily quota exhausted',
            details: { resetAt: '2026-12-16T00:00:00.000Z' },
          },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    };
    const fetchMock = vi.fn(fetchMockImpl) as unknown as typeof fetch;

    const health = await fetchHealth('http://127.0.0.1:8787/', { fetchFn: fetchMock });
    expect(health.status).toBe('ok');

    const quota = await fetchQuota({
      apiBaseUrl: 'http://127.0.0.1:8787',
      deviceId: 'dev-uuid-1',
      aiConsentGranted: true,
      fetchFn: fetchMock,
    });
    expect(quota.remaining).toBe(28);

    await expect(
      analyzeText(
        {
          apiBaseUrl: 'http://127.0.0.1:8787',
          deviceId: 'dev-uuid-1',
          aiConsentGranted: true,
          fetchFn: fetchMock,
        },
        { text: 'chicken bento', locale: 'en' }
      )
    ).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
      status: 429,
      resetAt: '2026-12-16T00:00:00.000Z',
    });
  });
});
