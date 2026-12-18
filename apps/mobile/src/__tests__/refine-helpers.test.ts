import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFileState = vi.hoisted(() => ({
  existsMap: new Map<string, boolean>(),
  base64Map: new Map<string, string>(),
  throwOnBase64Uris: new Set<string>(),
}));

vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' },
  ImageManipulator: {
    manipulate: vi.fn(),
  },
}));

vi.mock('expo-file-system', () => {
  class MockFile {
    uri: string;

    constructor(...uris: Array<string | { uri: string }>) {
      const parts = uris.map((u) => (typeof u === 'string' ? u : u.uri));
      this.uri = parts.join('/');
    }

    get exists(): boolean {
      return mockFileState.existsMap.get(this.uri) ?? false;
    }

    async base64(): Promise<string> {
      if (mockFileState.throwOnBase64Uris.has(this.uri)) {
        throw new Error('Failed to read file as base64');
      }
      return mockFileState.base64Map.get(this.uri) ?? '';
    }

    create() {}
    async write() {}
    async text() {
      return '';
    }
    async copy() {}
    delete() {}
  }

  return {
    Paths: {
      cache: { uri: 'file:///mock-cache' },
      document: { uri: 'file:///mock-document' },
    },
    File: MockFile,
    Directory: class {
      uri: string;
      constructor(...uris: Array<string | { uri: string }>) {
        const parts = uris.map((u) => (typeof u === 'string' ? u : u.uri));
        this.uri = parts.join('/');
      }
      create() {}
    },
  };
});

import { resolveRefineSourceKind } from '../services/api-client';
import { readThumbnailBase64 } from '../services/image-service';

describe('resolveRefineSourceKind', () => {
  it('preserves AI source types regardless of hasPhoto', () => {
    expect(resolveRefineSourceKind('photo_food', true)).toBe('photo_food');
    expect(resolveRefineSourceKind('photo_food', false)).toBe('photo_food');
    expect(resolveRefineSourceKind('photo_label', true)).toBe('photo_label');
    expect(resolveRefineSourceKind('photo_label', false)).toBe('photo_label');
    expect(resolveRefineSourceKind('text_ai', true)).toBe('text_ai');
    expect(resolveRefineSourceKind('text_ai', false)).toBe('text_ai');
  });

  it('maps favorite_clone and manual based on hasPhoto', () => {
    expect(resolveRefineSourceKind('favorite_clone', true)).toBe('photo_food');
    expect(resolveRefineSourceKind('favorite_clone', false)).toBe('text_ai');
    expect(resolveRefineSourceKind('manual', true)).toBe('photo_food');
    expect(resolveRefineSourceKind('manual', false)).toBe('text_ai');
  });
});

describe('readThumbnailBase64', () => {
  beforeEach(() => {
    mockFileState.existsMap.clear();
    mockFileState.base64Map.clear();
    mockFileState.throwOnBase64Uris.clear();
  });

  it('returns null for null, undefined, or blank relative paths', async () => {
    expect(await readThumbnailBase64(null)).toBeNull();
    expect(await readThumbnailBase64(undefined)).toBeNull();
    expect(await readThumbnailBase64('')).toBeNull();
    expect(await readThumbnailBase64('   ')).toBeNull();
  });

  it('returns null when thumbnail file does not exist on disk', async () => {
    mockFileState.existsMap.set('file:///mock-document/thumbnails/missing.jpg', false);
    expect(await readThumbnailBase64('thumbnails/missing.jpg')).toBeNull();
  });

  it('returns base64 string when thumbnail file exists and is non-empty', async () => {
    const uri = 'file:///mock-document/thumbnails/meal-1.jpg';
    mockFileState.existsMap.set(uri, true);
    mockFileState.base64Map.set(uri, '/9j/4AAQSkZJRgABAQAAAQABAAD');

    expect(await readThumbnailBase64('thumbnails/meal-1.jpg')).toBe(
      '/9j/4AAQSkZJRgABAQAAAQABAAD'
    );
  });

  it('returns null when base64 content is empty or reading throws', async () => {
    const emptyUri = 'file:///mock-document/thumbnails/empty.jpg';
    mockFileState.existsMap.set(emptyUri, true);
    mockFileState.base64Map.set(emptyUri, '');
    expect(await readThumbnailBase64('thumbnails/empty.jpg')).toBeNull();

    const errUri = 'file:///mock-document/thumbnails/error.jpg';
    mockFileState.existsMap.set(errUri, true);
    mockFileState.throwOnBase64Uris.add(errUri);
    expect(await readThumbnailBase64('thumbnails/error.jpg')).toBeNull();
  });
});
